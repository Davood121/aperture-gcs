use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
#[allow(deprecated)]
#[allow(deprecated)]
use mavlink::dialects::ardupilotmega::{MISSION_ITEM_DATA, MISSION_REQUEST_DATA};
use mavlink::dialects::ardupilotmega::{
    COMMAND_LONG_DATA, FENCE_POINT_DATA, HEARTBEAT_DATA, MISSION_ACK_DATA, MISSION_COUNT_DATA,
    MISSION_ITEM_INT_DATA, MISSION_REQUEST_INT_DATA,
    MISSION_REQUEST_LIST_DATA, MavAutopilot, MavCmd, MavFrame as MavCoordFrame, MavMessage,
    MavMissionResult, MavModeFlag, MavParamType, MavState, MavType, PARAM_REQUEST_LIST_DATA,
    PARAM_SET_DATA, PositionTargetTypemask, RC_CHANNELS_OVERRIDE_DATA,
    SET_POSITION_TARGET_GLOBAL_INT_DATA,
};
use mavlink::{AsyncMavConnection, MavFrame, MavHeader, MavlinkVersion, SigningConfig};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use tokio::sync::{RwLock, broadcast, mpsc, watch};

use crate::models::{SensorSuite, Waypoint};
use crate::tlog_recorder::TlogRecorder;

#[derive(Debug, Clone, Serialize)]
pub struct StatusLogEntry {
    pub timestamp: String,
    pub severity: String,
    pub text: String,
}

#[derive(Debug, Clone)]
pub enum OutboundCommand {
    Arm { system_id: u8, arm: bool },
    SetMode { system_id: u8, mode: String },
    Takeoff { system_id: u8, altitude_m: f32 },
    Land { system_id: u8 },
    ReturnToLaunch { system_id: u8 },
    RequestParamList { system_id: u8 },
    SetParam { system_id: u8, param_id: String, param_value: f32 },
    UploadMission { system_id: u8, waypoints: Vec<Waypoint> },
    FlyHere { system_id: u8, lat: f64, lon: f64, alt_rel: f32 },
    CalibrateSensors { system_id: u8, sensor: String },
    MotorTest { system_id: u8, motor_index: u8, throttle_pct: f32, duration_sec: f32 },
    SendRaw(MavMessage),
}

#[derive(Debug, Clone)]
pub struct VehicleRawState {
    pub system_id: u8,
    pub component_id: u8,
    pub connection_id: String,
    pub last_seen: Instant,
    pub timed_out: bool,
    pub lat: f64,
    pub lon: f64,
    pub home_lat: f64,
    pub home_lon: f64,
    pub alt_msl: f32,
    pub alt_relative: f32,
    pub roll: f32,
    pub pitch: f32,
    pub yaw: f32,
    pub groundspeed: f32,
    pub battery_voltage: f32,
    pub battery_remaining: f32,
    pub satellites: u8,
    pub fix_type: u8,
    pub flight_mode: String,
    pub armed: bool,
    pub motor_outputs: [u16; 8],
    pub ekf_healthy: bool,
    pub vibe_x: f32,
    pub vibe_y: f32,
    pub vibe_z: f32,
    pub packets_last_window: u32,
    pub last_status_text: Option<String>,
    pub firmware_version: String,
    pub parameters: HashMap<String, f32>,
    pub rc_channels: [u16; 8],
    pub status_logs: Vec<StatusLogEntry>,
    pub pending_mission: Vec<Waypoint>,
    pub mission_seq: u16,
    pub mission_reached: u16,
    pub sensors: SensorSuite,
}

impl VehicleRawState {
    pub fn new(system_id: u8, component_id: u8) -> Self {
        Self {
            system_id,
            component_id,
            connection_id: String::new(),
            last_seen: Instant::now(),
            timed_out: false,
            lat: 0.0,
            lon: 0.0,
            home_lat: 0.0,
            home_lon: 0.0,
            alt_msl: 0.0,
            alt_relative: 0.0,
            roll: 0.0,
            pitch: 0.0,
            yaw: 0.0,
            groundspeed: 0.0,
            battery_voltage: 0.0,
            battery_remaining: 100.0,
            satellites: 0,
            fix_type: 0,
            flight_mode: "UNKNOWN".to_string(),
            armed: false,
            motor_outputs: [0; 8],
            ekf_healthy: true,
            vibe_x: 0.0,
            vibe_y: 0.0,
            vibe_z: 0.0,
            packets_last_window: 0,
            last_status_text: None,
            firmware_version: "ArduCopter-SITL".to_string(),
            parameters: HashMap::new(),
            rc_channels: [1500; 8],
            status_logs: Vec::new(),
            pending_mission: Vec::new(),
            mission_seq: 0,
            mission_reached: 0,
            sensors: SensorSuite {
                rc_channels: [1500; 8],
                ..SensorSuite::default()
            },
        }
    }
}

pub fn compute_parameters_hash(params: &HashMap<String, f32>) -> String {
    let mut keys: Vec<&String> = params.keys().collect();
    keys.sort();
    let mut hasher = Sha256::new();
    for k in keys {
        hasher.update(k.as_bytes());
        hasher.update(b"=");
        if let Some(val) = params.get(k) {
            hasher.update(val.to_bits().to_le_bytes());
        }
        hasher.update(b";");
    }
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub type VehicleStateMap = Arc<RwLock<HashMap<u8, VehicleRawState>>>;

pub struct MavlinkEngineHandle {
    pub cmd_tx: mpsc::Sender<OutboundCommand>,
    stop_tx: watch::Sender<bool>,
}

impl MavlinkEngineHandle {
    pub fn stop(&self) {
        let _ = self.stop_tx.send(true);
    }
}

pub fn list_available_serial_ports() -> Result<Vec<String>, String> {
    let ports = serialport::available_ports()
        .map_err(|e| format!("failed to enumerate serial ports: {e}"))?;
    Ok(ports.into_iter().map(|p| p.port_name).collect())
}

pub fn start_mavlink_engine(
    link_type: String,
    address: String,
    vehicles: VehicleStateMap,
    agg_tx: mpsc::Sender<MavMessage>,
    mission_tx: broadcast::Sender<(u8, MavMessage)>,
    tlog: Arc<TlogRecorder>,
    emcon_active: Arc<AtomicBool>,
    signing_key: Option<[u8; 32]>,
) -> MavlinkEngineHandle {
    let (cmd_tx, cmd_rx) = mpsc::channel::<OutboundCommand>(64);
    let (stop_tx, stop_rx) = watch::channel(false);

    let normalized_addr = normalize_address(&link_type, &address);
    let is_serial = link_type.eq_ignore_ascii_case("serial");

    tokio::spawn(async move {
        run_connection_loop(
            normalized_addr,
            is_serial,
            vehicles,
            agg_tx,
            mission_tx,
            cmd_rx,
            stop_rx,
            tlog,
            emcon_active,
            signing_key,
        )
        .await;
    });

    MavlinkEngineHandle { cmd_tx, stop_tx }
}

pub fn normalize_address(link_type: &str, address: &str) -> String {
    let trimmed = address.trim();
    if link_type.eq_ignore_ascii_case("serial") {
        if trimmed.starts_with("serial:") {
            trimmed.to_string()
        } else if trimmed.contains(':') {
            format!("serial:{trimmed}")
        } else {
            format!("serial:{trimmed}:57600")
        }
    } else if trimmed.starts_with("udpin:")
        || trimmed.starts_with("udpout:")
        || trimmed.starts_with("tcpin:")
        || trimmed.starts_with("tcpout:")
    {
        trimmed.to_string()
    } else if let Ok(port) = trimmed.parse::<u16>() {
        format!("udpin:0.0.0.0:{port}")
    } else if trimmed.is_empty() {
        "udpin:0.0.0.0:14550".to_string()
    } else {
        format!("udpin:{trimmed}")
    }
}

async fn run_connection_loop(
    address: String,
    is_serial: bool,
    vehicles: VehicleStateMap,
    agg_tx: mpsc::Sender<MavMessage>,
    mission_tx: broadcast::Sender<(u8, MavMessage)>,
    mut cmd_rx: mpsc::Receiver<OutboundCommand>,
    mut stop_rx: watch::Receiver<bool>,
    tlog: Arc<TlogRecorder>,
    emcon_active: Arc<AtomicBool>,
    signing_key: Option<[u8; 32]>,
) {
    let mut backoff_secs = 1u64;

    loop {
        if *stop_rx.borrow() {
            break;
        }

        match mavlink::connect_async::<MavMessage>(&address).await {
            Ok(mut conn) => {
                conn.set_allow_recv_any_version(true);
                if let Some(key) = signing_key {
                    conn.setup_signing(Some(SigningConfig::new(key, 0, true, true)));
                }
                backoff_secs = 1;
                let conn: Arc<Box<dyn AsyncMavConnection<MavMessage> + Sync + Send>> =
                    Arc::new(conn);

                let gcs_header = MavHeader {
                    system_id: 255,
                    component_id: 190,
                    sequence: 0,
                };

                let mut hb_interval = tokio::time::interval(Duration::from_secs(1));
                let mut timeout_interval = tokio::time::interval(Duration::from_millis(500));

                let (pkt_tx, mut pkt_rx) = mpsc::channel::<Result<(MavHeader, MavMessage), String>>(256);
                let recv_conn = conn.clone();
                let recv_addr = address.clone();
                let recv_task = tokio::spawn(async move {
                    loop {
                        match recv_conn.recv().await {
                            Ok((header, msg)) => {
                                if pkt_tx.send(Ok((header, msg))).await.is_err() {
                                    break;
                                }
                            }
                            Err(e) => {
                                let is_io = matches!(e, mavlink::error::MessageReadError::Io(_));
                                let _ = pkt_tx.send(Err(format!("[MAVLINK RECV ERR] {recv_addr}: {e:?}"))).await;
                                if is_io {
                                    break;
                                }
                            }
                        }
                    }
                });

                loop {
                    tokio::select! {
                        _ = stop_rx.changed() => {
                            if *stop_rx.borrow() {
                                recv_task.abort();
                                return;
                            }
                        }
                        _ = hb_interval.tick() => {
                            if !emcon_active.load(Ordering::Relaxed) {
                                let hb = MavMessage::HEARTBEAT(HEARTBEAT_DATA {
                                    custom_mode: 0,
                                    mavtype: MavType::MAV_TYPE_GCS,
                                    autopilot: MavAutopilot::MAV_AUTOPILOT_INVALID,
                                    base_mode: MavModeFlag::empty(),
                                    system_status: MavState::MAV_STATE_ACTIVE,
                                    mavlink_version: 3,
                                });
                                let _ = conn.send(&gcs_header, &hb).await;
                            }
                        }
                        _ = timeout_interval.tick() => {
                            let mut map = vehicles.write().await;
                            for state in map.values_mut() {
                                if state.last_seen.elapsed() > Duration::from_secs(3) {
                                    state.timed_out = true;
                                }
                            }
                        }
                        Some(cmd) = cmd_rx.recv() => {
                            if !emcon_active.load(Ordering::Relaxed) {
                                match cmd {
                                    OutboundCommand::UploadMission { system_id, waypoints } => {
                                        let count = waypoints.len() as u16;
                                        {
                                            let mut map = vehicles.write().await;
                                            if let Some(v) = map.get_mut(&system_id) {
                                                v.pending_mission = waypoints;
                                            }
                                        }
                                        let mc = MavMessage::MISSION_COUNT(MISSION_COUNT_DATA {
                                            target_system: system_id,
                                            target_component: 1,
                                            count,
                                        });
                                        let _ = conn.send(&gcs_header, &mc).await;
                                    }
                                    OutboundCommand::SendRaw(msg) => {
                                        let _ = conn.send(&gcs_header, &msg).await;
                                    }
                                    other => {
                                        let msg = build_command_message(other);
                                        let _ = conn.send(&gcs_header, &msg).await;
                                    }
                                }
                            }
                        }
                        maybe_pkt = pkt_rx.recv() => {
                            match maybe_pkt {
                                Some(Ok((header, msg))) => {
                                    if header.system_id == 255 {
                                        continue;
                                    }
                                    let is_new_vehicle = {
                                        let map = vehicles.read().await;
                                        !map.contains_key(&header.system_id)
                                    };
                                    if is_new_vehicle && !emcon_active.load(Ordering::Relaxed) {
                                        for message_id in [0.0, 30.0, 33.0, 24.0] {
                                            let req = MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
                                                target_system: header.system_id,
                                                target_component: header.component_id,
                                                command: MavCmd::MAV_CMD_SET_MESSAGE_INTERVAL,
                                                confirmation: 0,
                                                param1: message_id,
                                                param2: 100_000.0,
                                                param3: 0.0,
                                                param4: 0.0,
                                                param5: 0.0,
                                                param6: 0.0,
                                                param7: 0.0,
                                            });
                                            let _ = conn.send(&gcs_header, &req).await;
                                        }
                                    }
                                    let raw_bytes = serialize_frame(header, &msg);
                                    tlog.record_packet(&raw_bytes).await;
                                    #[allow(deprecated)]
                                    if matches!(
                                        &msg,
                                        MavMessage::MISSION_REQUEST_INT(_)
                                            | MavMessage::MISSION_REQUEST(_)
                                            | MavMessage::MISSION_ACK(_)
                                            | MavMessage::MISSION_COUNT(_)
                                            | MavMessage::MISSION_ITEM_INT(_)
                                            | MavMessage::MISSION_ITEM(_)
                                    ) {
                                        let _ = mission_tx.send((header.system_id, msg.clone()));
                                    }
                                    update_vehicle_state(&vehicles, &address, header, &msg, &tlog).await;
                                    let _ = agg_tx.try_send(msg);
                                }
                                Some(Err(err_msg)) => {
                                    eprintln!("{err_msg}");
                                }
                                None => {
                                    break;
                                }
                            }
                        }
                    }
                }
                recv_task.abort();
            }
            Err(e) => {
                eprintln!("[MAVLINK CONNECT ERR] {address}: {e:?}");
                if !is_serial {
                    // For UDP bind failure, still retry with short backoff
                }
            }
        }

        if *stop_rx.borrow() {
            break;
        }

        let sleep_dur = Duration::from_secs(backoff_secs);
        tokio::select! {
            _ = tokio::time::sleep(sleep_dur) => {}
            _ = stop_rx.changed() => {
                if *stop_rx.borrow() {
                    break;
                }
            }
        }
        backoff_secs = (backoff_secs * 2).min(30);
    }
}

fn serialize_frame(header: MavHeader, msg: &MavMessage) -> Vec<u8> {
    let frame = MavFrame {
        header,
        msg: msg.clone(),
        protocol_version: MavlinkVersion::V2,
    };
    let mut buf = [0u8; 280];
    let len = frame.ser(&mut buf);
    buf[..len].to_vec()
}

async fn update_vehicle_state(
    vehicles: &VehicleStateMap,
    connection_id: &str,
    header: MavHeader,
    msg: &MavMessage,
    tlog: &Arc<TlogRecorder>,
) {
    let mut map = vehicles.write().await;
    let entry = map
        .entry(header.system_id)
        .or_insert_with(|| VehicleRawState::new(header.system_id, header.component_id));

    entry.component_id = header.component_id;
    entry.connection_id = connection_id.to_string();
    entry.last_seen = Instant::now();
    entry.timed_out = false;
    entry.packets_last_window = entry.packets_last_window.saturating_add(1);

    match msg {
        MavMessage::HEARTBEAT(hb) => {
            let was_armed = entry.armed;
            let now_armed = hb
                .base_mode
                .contains(MavModeFlag::MAV_MODE_FLAG_SAFETY_ARMED);
            entry.armed = now_armed;
            entry.flight_mode = copter_mode_name(hb.custom_mode);
            if was_armed && !now_armed {
                tlog.flush().await;
            }
        }
        MavMessage::ATTITUDE(att) => {
            entry.roll = att.roll.to_degrees();
            entry.pitch = att.pitch.to_degrees();
            let yaw_deg = att.yaw.to_degrees();
            entry.yaw = if yaw_deg < 0.0 {
                yaw_deg + 360.0
            } else {
                yaw_deg
            };
        }
        MavMessage::GLOBAL_POSITION_INT(pos) => {
            entry.lat = pos.lat as f64 / 1e7;
            entry.lon = pos.lon as f64 / 1e7;
            if entry.home_lat == 0.0 && entry.home_lon == 0.0 && (pos.lat != 0 || pos.lon != 0) {
                entry.home_lat = entry.lat;
                entry.home_lon = entry.lon;
            }
            entry.alt_msl = pos.alt as f32 / 1000.0;
            entry.alt_relative = pos.relative_alt as f32 / 1000.0;

            let vx = pos.vx as f32 / 100.0;
            let vy = pos.vy as f32 / 100.0;
            let vz = pos.vz as f32 / 100.0;
            let (horiz, total_3d, climb) = compute_kinematic_speeds(vx, vy, vz);
            if horiz > 0.0 || entry.groundspeed == 0.0 {
                entry.groundspeed = horiz;
            }
            entry.sensors.speed_3d_ms = total_3d;
            entry.sensors.climb_ms = climb;
            if entry.sensors.rangefinder_m <= 0.05 {
                entry.sensors.agl_height_m = entry.alt_relative;
            }
        }
        MavMessage::HOME_POSITION(home) => {
            if home.latitude != 0 || home.longitude != 0 {
                entry.home_lat = home.latitude as f64 / 1e7;
                entry.home_lon = home.longitude as f64 / 1e7;
            }
        }
        MavMessage::SYS_STATUS(sys) => {
            if sys.voltage_battery != u16::MAX {
                entry.battery_voltage = sys.voltage_battery as f32 / 1000.0;
            }
            if sys.battery_remaining >= 0 {
                entry.battery_remaining = sys.battery_remaining as f32;
            }
            entry.sensors.sensors_present = sys.onboard_control_sensors_present.bits();
            entry.sensors.sensors_enabled = sys.onboard_control_sensors_enabled.bits();
            entry.sensors.sensors_health = sys.onboard_control_sensors_health.bits();
            entry.sensors.cpu_load_pct = sys.load as f32 / 10.0;
            if sys.current_battery >= 0 {
                entry.sensors.battery_current_a = sys.current_battery as f32 / 100.0;
            }
            entry.sensors.drop_rate_comm_pct = sys.drop_rate_comm as f32 / 100.0;
        }
        MavMessage::VFR_HUD(hud) => {
            if hud.groundspeed > 0.0 {
                entry.groundspeed = hud.groundspeed;
            }
            entry.sensors.airspeed_ms = hud.airspeed;
            if hud.climb != 0.0 {
                entry.sensors.climb_ms = hud.climb;
            }
            entry.sensors.throttle_pct = hud.throttle;
        }
        MavMessage::SERVO_OUTPUT_RAW(servo) => {
            entry.motor_outputs = [
                servo.servo1_raw,
                servo.servo2_raw,
                servo.servo3_raw,
                servo.servo4_raw,
                servo.servo5_raw,
                servo.servo6_raw,
                servo.servo7_raw,
                servo.servo8_raw,
            ];
        }
        MavMessage::GPS_RAW_INT(gps) => {
            entry.satellites = gps.satellites_visible;
            entry.fix_type = gps.fix_type as u8;
            if gps.eph != u16::MAX {
                entry.sensors.gps_hdop = gps.eph as f32 / 100.0;
            }
            if gps.epv != u16::MAX {
                entry.sensors.gps_vdop = gps.epv as f32 / 100.0;
            }
        }
        MavMessage::EKF_STATUS_REPORT(ekf) => {
            entry.ekf_healthy = ekf.velocity_variance < 1.0
                && ekf.pos_horiz_variance < 1.0
                && ekf.pos_vert_variance < 1.0;
            entry.sensors.ekf_vel_var = ekf.velocity_variance;
            entry.sensors.ekf_pos_h_var = ekf.pos_horiz_variance;
            entry.sensors.ekf_pos_v_var = ekf.pos_vert_variance;
            entry.sensors.ekf_compass_var = ekf.compass_variance;
        }
        MavMessage::VIBRATION(vibe) => {
            entry.vibe_x = vibe.vibration_x;
            entry.vibe_y = vibe.vibration_y;
            entry.vibe_z = vibe.vibration_z;
            entry.sensors.vibe_clipping = [vibe.clipping_0, vibe.clipping_1, vibe.clipping_2];
        }
        MavMessage::RAW_IMU(imu) => {
            entry.sensors.accel_x_mg = imu.xacc as f32;
            entry.sensors.accel_y_mg = imu.yacc as f32;
            entry.sensors.accel_z_mg = imu.zacc as f32;
            entry.sensors.gyro_x_mrad = imu.xgyro as f32;
            entry.sensors.gyro_y_mrad = imu.ygyro as f32;
            entry.sensors.gyro_z_mrad = imu.zgyro as f32;
            entry.sensors.mag_x_mgauss = imu.xmag as f32;
            entry.sensors.mag_y_mgauss = imu.ymag as f32;
            entry.sensors.mag_z_mgauss = imu.zmag as f32;
        }
        MavMessage::SCALED_IMU(imu) => {
            entry.sensors.accel_x_mg = imu.xacc as f32;
            entry.sensors.accel_y_mg = imu.yacc as f32;
            entry.sensors.accel_z_mg = imu.zacc as f32;
            entry.sensors.gyro_x_mrad = imu.xgyro as f32;
            entry.sensors.gyro_y_mrad = imu.ygyro as f32;
            entry.sensors.gyro_z_mrad = imu.zgyro as f32;
            entry.sensors.mag_x_mgauss = imu.xmag as f32;
            entry.sensors.mag_y_mgauss = imu.ymag as f32;
            entry.sensors.mag_z_mgauss = imu.zmag as f32;
        }
        MavMessage::SCALED_PRESSURE(baro) => {
            entry.sensors.press_abs_hpa = baro.press_abs;
            entry.sensors.press_diff_hpa = baro.press_diff;
            entry.sensors.baro_temp_c = baro.temperature as f32 / 100.0;
            entry.sensors.baro_alt_m = pressure_hpa_to_alt_m(baro.press_abs);
        }
        MavMessage::DISTANCE_SENSOR(ds) => {
            let dist_m = ds.current_distance as f32 / 100.0;
            entry.sensors.rangefinder_m = dist_m;
            if dist_m > 0.05 && dist_m < 60.0 {
                entry.sensors.agl_height_m = dist_m;
            }
        }
        MavMessage::RANGEFINDER(rf) => {
            entry.sensors.rangefinder_m = rf.distance;
            if rf.distance > 0.05 && rf.distance < 60.0 {
                entry.sensors.agl_height_m = rf.distance;
            }
        }
        MavMessage::OPTICAL_FLOW(flow) => {
            entry.sensors.flow_x = flow.flow_comp_m_x;
            entry.sensors.flow_y = flow.flow_comp_m_y;
            entry.sensors.flow_quality = flow.quality;
        }
        MavMessage::MEMINFO(mem) => {
            entry.sensors.fc_freemem_kb = mem.freemem as f32 / 1024.0;
            entry.sensors.fc_brkval_kb = mem.brkval as f32 / 1024.0;
        }
        MavMessage::STATUSTEXT(st) => {
            let text = st
                .text
                .to_str()
                .unwrap_or("")
                .trim_end_matches('\0')
                .to_string();
            if !text.is_empty() {
                entry.last_status_text = Some(text.clone());
                entry.status_logs.push(StatusLogEntry {
                    timestamp: Utc::now().format("%H:%M:%S").to_string(),
                    severity: format!("{:?}", st.severity),
                    text,
                });
                if entry.status_logs.len() > 200 {
                    entry.status_logs.remove(0);
                }
            }
        }
        MavMessage::RC_CHANNELS(rc) => {
            entry.rc_channels = [
                rc.chan1_raw,
                rc.chan2_raw,
                rc.chan3_raw,
                rc.chan4_raw,
                rc.chan5_raw,
                rc.chan6_raw,
                rc.chan7_raw,
                rc.chan8_raw,
            ];
            entry.sensors.rc_channels = entry.rc_channels;
        }
        MavMessage::PARAM_VALUE(pv) => {
            let name = pv
                .param_id
                .to_str()
                .unwrap_or("")
                .trim_end_matches('\0')
                .to_string();
            if !name.is_empty() {
                entry.parameters.insert(name, pv.param_value);
            }
        }
        MavMessage::MISSION_CURRENT(mc) => {
            entry.mission_seq = mc.seq;
        }
        MavMessage::MISSION_ITEM_REACHED(mr) => {
            entry.mission_reached = mr.seq;
        }
        MavMessage::AUTOPILOT_VERSION(av) => {
            let major = (av.flight_sw_version >> 24) & 0xFF;
            let minor = (av.flight_sw_version >> 16) & 0xFF;
            let patch = (av.flight_sw_version >> 8) & 0xFF;
            entry.firmware_version = format!("ArduPilot-{major}.{minor}.{patch}");
        }
        _ => {}
    }
}

fn build_command_message(cmd: OutboundCommand) -> MavMessage {
    match cmd {
        OutboundCommand::Arm { system_id, arm } => MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
            target_system: system_id,
            target_component: 1,
            command: MavCmd::MAV_CMD_COMPONENT_ARM_DISARM,
            confirmation: 0,
            param1: if arm { 1.0 } else { 0.0 },
            param2: 0.0,
            param3: 0.0,
            param4: 0.0,
            param5: 0.0,
            param6: 0.0,
            param7: 0.0,
        }),
        OutboundCommand::SetMode { system_id, mode } => {
            let custom_mode = copter_mode_id(&mode) as f32;
            MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
                target_system: system_id,
                target_component: 1,
                command: MavCmd::MAV_CMD_DO_SET_MODE,
                confirmation: 0,
                param1: MavModeFlag::MAV_MODE_FLAG_CUSTOM_MODE_ENABLED.bits() as f32,
                param2: custom_mode,
                param3: 0.0,
                param4: 0.0,
                param5: 0.0,
                param6: 0.0,
                param7: 0.0,
            })
        }
        OutboundCommand::Takeoff {
            system_id,
            altitude_m,
        } => MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
            target_system: system_id,
            target_component: 1,
            command: MavCmd::MAV_CMD_NAV_TAKEOFF,
            confirmation: 0,
            param1: 0.0,
            param2: 0.0,
            param3: 0.0,
            param4: 0.0,
            param5: 0.0,
            param6: 0.0,
            param7: altitude_m,
        }),
        OutboundCommand::Land { system_id } => MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
            target_system: system_id,
            target_component: 1,
            command: MavCmd::MAV_CMD_NAV_LAND,
            confirmation: 0,
            param1: 0.0,
            param2: 0.0,
            param3: 0.0,
            param4: 0.0,
            param5: 0.0,
            param6: 0.0,
            param7: 0.0,
        }),
        OutboundCommand::ReturnToLaunch { system_id } => {
            MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
                target_system: system_id,
                target_component: 1,
                command: MavCmd::MAV_CMD_NAV_RETURN_TO_LAUNCH,
                confirmation: 0,
                param1: 0.0,
                param2: 0.0,
                param3: 0.0,
                param4: 0.0,
                param5: 0.0,
                param6: 0.0,
                param7: 0.0,
            })
        }
        OutboundCommand::RequestParamList { system_id } => {
            MavMessage::PARAM_REQUEST_LIST(PARAM_REQUEST_LIST_DATA {
                target_system: system_id,
                target_component: 1,
            })
        }
        OutboundCommand::SetParam {
            system_id,
            param_id,
            param_value,
        } => {
            let mut bytes = [0u8; 16];
            let src = param_id.as_bytes();
            let n = src.len().min(16);
            bytes[..n].copy_from_slice(&src[..n]);
            MavMessage::PARAM_SET(PARAM_SET_DATA {
                target_system: system_id,
                target_component: 1,
                param_id: bytes.into(),
                param_value,
                param_type: MavParamType::MAV_PARAM_TYPE_REAL32,
            })
        }
        OutboundCommand::FlyHere {
            system_id,
            lat,
            lon,
            alt_rel,
        } => MavMessage::SET_POSITION_TARGET_GLOBAL_INT(SET_POSITION_TARGET_GLOBAL_INT_DATA {
            time_boot_ms: 0,
            target_system: system_id,
            target_component: 1,
            coordinate_frame: MavCoordFrame::MAV_FRAME_GLOBAL_RELATIVE_ALT,
            type_mask: PositionTargetTypemask::POSITION_TARGET_TYPEMASK_VX_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_VY_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_VZ_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_AX_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_AY_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_AZ_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_YAW_IGNORE
                | PositionTargetTypemask::POSITION_TARGET_TYPEMASK_YAW_RATE_IGNORE,
            lat_int: (lat * 1e7) as i32,
            lon_int: (lon * 1e7) as i32,
            alt: alt_rel,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            afx: 0.0,
            afy: 0.0,
            afz: 0.0,
            yaw: 0.0,
            yaw_rate: 0.0,
        }),
        OutboundCommand::CalibrateSensors { system_id, sensor } => {
            let (gyro, mag, accel) = match sensor.as_str() {
                "gyro" => (1.0, 0.0, 0.0),
                "mag" => (0.0, 1.0, 0.0),
                "accel" => (0.0, 0.0, 1.0),
                "level" => (0.0, 0.0, 2.0),
                _ => (0.0, 0.0, 2.0),
            };
            MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
                target_system: system_id,
                target_component: 1,
                command: MavCmd::MAV_CMD_PREFLIGHT_CALIBRATION,
                confirmation: 0,
                param1: gyro,
                param2: mag,
                param3: 0.0,
                param4: 0.0,
                param5: accel,
                param6: 0.0,
                param7: 0.0,
            })
        }
        OutboundCommand::MotorTest {
            system_id,
            motor_index,
            throttle_pct,
            duration_sec,
        } => MavMessage::COMMAND_LONG(COMMAND_LONG_DATA {
            target_system: system_id,
            target_component: 1,
            command: MavCmd::MAV_CMD_DO_MOTOR_TEST,
            confirmation: 0,
            param1: motor_index as f32,
            param2: 0.0, // throttle percentage
            param3: throttle_pct,
            param4: duration_sec,
            param5: 0.0,
            param6: 0.0,
            param7: 0.0,
        }),
        OutboundCommand::UploadMission { .. } | OutboundCommand::SendRaw(_) => unreachable!(),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissionUploadProgress {
    pub system_id: u8,
    pub current: u16,
    pub total: u16,
}

fn build_mavlink_mission_items(
    system_id: u8,
    _home_lat: f64,
    _home_lon: f64,
    waypoints: &[Waypoint],
) -> Vec<MISSION_ITEM_INT_DATA> {
    waypoints
        .iter()
        .enumerate()
        .map(|(idx, wp)| {
            let cmd = match wp.command.as_deref() {
                Some("TAKEOFF") => MavCmd::MAV_CMD_NAV_TAKEOFF,
                Some("LOITER_TURNS") => MavCmd::MAV_CMD_NAV_LOITER_TURNS,
                Some("LOITER_TIME") => MavCmd::MAV_CMD_NAV_LOITER_TIME,
                Some("ROI") => MavCmd::MAV_CMD_DO_SET_ROI_LOCATION,
                Some("LAND") => MavCmd::MAV_CMD_NAV_LAND,
                Some("RTL") => MavCmd::MAV_CMD_NAV_RETURN_TO_LAUNCH,
                _ => MavCmd::MAV_CMD_NAV_WAYPOINT,
            };
            MISSION_ITEM_INT_DATA {
                target_system: system_id,
                target_component: 1,
                seq: idx as u16,
                frame: MavCoordFrame::MAV_FRAME_GLOBAL_RELATIVE_ALT,
                command: cmd,
                current: if idx == 0 { 1 } else { 0 },
                autocontinue: 1,
                param1: wp.loiter_sec.unwrap_or(0.0),
                param2: 2.0,
                param3: 0.0,
                param4: 0.0,
                x: (wp.lat * 1e7) as i32,
                y: (wp.lon * 1e7) as i32,
                z: wp.alt_relative,
            }
        })
        .collect()
}

pub async fn upload_mission_handshake(
    app: &AppHandle,
    cmd_tx: &mpsc::Sender<OutboundCommand>,
    mission_tx: &broadcast::Sender<(u8, MavMessage)>,
    system_id: u8,
    home_lat: f64,
    home_lon: f64,
    waypoints: Vec<Waypoint>,
) -> Result<(), String> {
    upload_mission_core(
        cmd_tx,
        mission_tx,
        system_id,
        home_lat,
        home_lon,
        waypoints,
        |current, total| {
            let _ = app.emit(
                "mission-upload-progress",
                MissionUploadProgress {
                    system_id,
                    current,
                    total,
                },
            );
        },
    )
    .await
}

pub async fn upload_mission_core<F: Fn(u16, u16)>(
    cmd_tx: &mpsc::Sender<OutboundCommand>,
    mission_tx: &broadcast::Sender<(u8, MavMessage)>,
    system_id: u8,
    home_lat: f64,
    home_lon: f64,
    waypoints: Vec<Waypoint>,
    on_progress: F,
) -> Result<(), String> {
    if waypoints.is_empty() {
        return Err("Mission has no waypoints".to_string());
    }
    for wp in &waypoints {
        if !(-90.0..=90.0).contains(&wp.lat)
            || !(-180.0..=180.0).contains(&wp.lon)
            || !(0.0..=400.0).contains(&wp.alt_relative)
        {
            return Err(format!(
                "Invalid waypoint seq {}: lat/lon/alt out of range",
                wp.seq
            ));
        }
    }

    let items = build_mavlink_mission_items(system_id, home_lat, home_lon, &waypoints);
    let count = items.len() as u16;
    let mut rx = mission_tx.subscribe();
    let mut retries = 0u8;
    let mut got_request = false;

    cmd_tx
        .send(OutboundCommand::SendRaw(MavMessage::MISSION_COUNT(
            MISSION_COUNT_DATA {
                target_system: system_id,
                target_component: 1,
                count,
            },
        )))
        .await
        .map_err(|e| format!("failed to send MISSION_COUNT: {e}"))?;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err("Mission upload timed out".to_string());
        }
        let step_wait = remaining.min(Duration::from_millis(2500));
        let recv_msg = match tokio::time::timeout(step_wait, rx.recv()).await {
            Ok(res) => res.map_err(|e| format!("Mission channel closed: {e}"))?,
            Err(_) => {
                if !got_request && retries < 3 {
                    retries += 1;
                    cmd_tx
                        .send(OutboundCommand::SendRaw(MavMessage::MISSION_COUNT(
                            MISSION_COUNT_DATA {
                                target_system: system_id,
                                target_component: 1,
                                count,
                            },
                        )))
                        .await
                        .map_err(|e| format!("failed to resend MISSION_COUNT: {e}"))?;
                    continue;
                }
                return Err("Timed out waiting for vehicle MISSION_REQUEST/ACK".to_string());
            }
        };

        if recv_msg.0 != system_id {
            continue;
        }
        got_request = true;

        #[allow(deprecated)]
        match recv_msg.1 {
            MavMessage::MISSION_REQUEST_INT(req) => {
                if let Some(item) = items.get(req.seq as usize) {
                    on_progress(req.seq + 1, count);
                    cmd_tx
                        .send(OutboundCommand::SendRaw(MavMessage::MISSION_ITEM_INT(
                            item.clone(),
                        )))
                        .await
                        .map_err(|e| format!("failed to send MISSION_ITEM_INT: {e}"))?;
                }
            }
            MavMessage::MISSION_REQUEST(req) => {
                if let Some(item) = items.get(req.seq as usize) {
                    on_progress(req.seq + 1, count);
                    let legacy_item = MISSION_ITEM_DATA {
                        target_system: item.target_system,
                        target_component: item.target_component,
                        seq: item.seq,
                        frame: item.frame,
                        command: item.command,
                        current: item.current,
                        autocontinue: item.autocontinue,
                        param1: item.param1,
                        param2: item.param2,
                        param3: item.param3,
                        param4: item.param4,
                        x: item.x as f32 / 1e7,
                        y: item.y as f32 / 1e7,
                        z: item.z,
                    };
                    cmd_tx
                        .send(OutboundCommand::SendRaw(MavMessage::MISSION_ITEM(
                            legacy_item,
                        )))
                        .await
                        .map_err(|e| format!("failed to send MISSION_ITEM: {e}"))?;
                }
            }
            MavMessage::MISSION_ACK(ack) => {
                if ack.mavtype == MavMissionResult::MAV_MISSION_ACCEPTED {
                    on_progress(count, count);
                    return Ok(());
                } else {
                    return Err(format!("Vehicle rejected mission: {:?}", ack.mavtype));
                }
            }
            _ => {}
        }
    }
}

pub async fn download_mission_handshake(
    cmd_tx: &mpsc::Sender<OutboundCommand>,
    mission_tx: &broadcast::Sender<(u8, MavMessage)>,
    system_id: u8,
) -> Result<Vec<Waypoint>, String> {
    let mut rx = mission_tx.subscribe();

    cmd_tx
        .send(OutboundCommand::SendRaw(MavMessage::MISSION_REQUEST_LIST(
            MISSION_REQUEST_LIST_DATA {
                target_system: system_id,
                target_component: 1,
            },
        )))
        .await
        .map_err(|e| format!("failed to send MISSION_REQUEST_LIST: {e}"))?;

    let count = loop {
        let recv_msg = tokio::time::timeout(Duration::from_secs(5), rx.recv())
            .await
            .map_err(|_| "Timed out waiting for MISSION_COUNT".to_string())?
            .map_err(|e| format!("Mission channel closed: {e}"))?;
        if recv_msg.0 != system_id {
            continue;
        }
        if let MavMessage::MISSION_COUNT(mc) = recv_msg.1 {
            break mc.count;
        }
    };

    let mut waypoints = Vec::new();
    for seq in 0..count {
        let req_msg = MavMessage::MISSION_REQUEST_INT(MISSION_REQUEST_INT_DATA {
            target_system: system_id,
            target_component: 1,
            seq,
        });
        #[allow(deprecated)]
        let legacy_req_msg = MavMessage::MISSION_REQUEST(MISSION_REQUEST_DATA {
            target_system: system_id,
            target_component: 1,
            seq,
        });
        cmd_tx
            .send(OutboundCommand::SendRaw(req_msg.clone()))
            .await
            .map_err(|e| format!("failed to send MISSION_REQUEST: {e}"))?;

        let mut attempts = 0u8;
        loop {
            let wait_ms = 1500;
            let recv_res = tokio::time::timeout(Duration::from_millis(wait_ms), rx.recv()).await;
            let recv_msg = match recv_res {
                Ok(Ok(m)) => m,
                Ok(Err(e)) => return Err(format!("Mission channel closed: {e}")),
                Err(_) => {
                    attempts += 1;
                    if attempts <= 3 {
                        let fallback = if attempts % 2 == 1 {
                            legacy_req_msg.clone()
                        } else {
                            req_msg.clone()
                        };
                        cmd_tx
                            .send(OutboundCommand::SendRaw(fallback))
                            .await
                            .map_err(|e| format!("failed to send MISSION_REQUEST: {e}"))?;
                        continue;
                    }
                    return Err(format!("Timed out waiting for MISSION_ITEM seq {seq}"));
                }
            };
            if recv_msg.0 != system_id {
                continue;
            }
            #[allow(deprecated)]
            match recv_msg.1 {
                MavMessage::MISSION_ITEM_INT(item) if item.seq == seq => {
                    if item.command == MavCmd::MAV_CMD_NAV_WAYPOINT {
                        waypoints.push(Waypoint {
                            seq: waypoints.len() as u16,
                            lat: item.x as f64 / 1e7,
                            lon: item.y as f64 / 1e7,
                            alt_relative: item.z,
                            speed_ms: None,
                            loiter_sec: if item.param1 > 0.0 {
                                Some(item.param1)
                            } else {
                                None
                            },
                            command: Some(match item.command {
                                MavCmd::MAV_CMD_NAV_TAKEOFF => "TAKEOFF",
                                MavCmd::MAV_CMD_NAV_LOITER_TURNS => "LOITER_TURNS",
                                MavCmd::MAV_CMD_NAV_LOITER_TIME => "LOITER_TIME",
                                MavCmd::MAV_CMD_DO_SET_ROI_LOCATION => "ROI",
                                MavCmd::MAV_CMD_NAV_LAND => "LAND",
                                MavCmd::MAV_CMD_NAV_RETURN_TO_LAUNCH => "RTL",
                                _ => "WAYPOINT",
                            }.to_string()),
                        });
                    }
                    break;
                }
                MavMessage::MISSION_ITEM(item) if item.seq == seq => {
                    if item.command == MavCmd::MAV_CMD_NAV_WAYPOINT {
                        waypoints.push(Waypoint {
                            seq: waypoints.len() as u16,
                            lat: f64::from(item.x),
                            lon: f64::from(item.y),
                            alt_relative: item.z,
                            speed_ms: None,
                            loiter_sec: if item.param1 > 0.0 {
                                Some(item.param1)
                            } else {
                                None
                            },
                            command: Some(match item.command {
                                MavCmd::MAV_CMD_NAV_TAKEOFF => "TAKEOFF",
                                MavCmd::MAV_CMD_NAV_LOITER_TURNS => "LOITER_TURNS",
                                MavCmd::MAV_CMD_NAV_LOITER_TIME => "LOITER_TIME",
                                MavCmd::MAV_CMD_DO_SET_ROI_LOCATION => "ROI",
                                MavCmd::MAV_CMD_NAV_LAND => "LAND",
                                MavCmd::MAV_CMD_NAV_RETURN_TO_LAUNCH => "RTL",
                                _ => "WAYPOINT",
                            }.to_string()),
                        });
                    }
                    break;
                }
                _ => {}
            }
        }
    }

    let _ = cmd_tx
        .send(OutboundCommand::SendRaw(MavMessage::MISSION_ACK(
            MISSION_ACK_DATA {
                target_system: system_id,
                target_component: 1,
                mavtype: MavMissionResult::MAV_MISSION_ACCEPTED,
            },
        )))
        .await;

    Ok(waypoints)
}

/// Uploads an inclusion polygon geofence via ArduPilot FENCE_POINT + FENCE_TOTAL/FENCE_ENABLE.
pub async fn upload_geofence_core(
    cmd_tx: &mpsc::Sender<OutboundCommand>,
    system_id: u8,
    points: &[[f64; 2]],
) -> Result<(), String> {
    if points.len() < 3 {
        return Err("Geofence polygon requires at least 3 vertices".to_string());
    }
    // Vertex 0 is return point (centroid); vertices 1..=N are polygon boundary; vertex N+1 closes loop
    let n = points.len();
    let avg_lat = points.iter().map(|p| p[0]).sum::<f64>() / n as f64;
    let avg_lon = points.iter().map(|p| p[1]).sum::<f64>() / n as f64;

    let mut ring: Vec<[f64; 2]> = Vec::with_capacity(n + 2);
    ring.push([avg_lat, avg_lon]);
    ring.extend_from_slice(points);
    ring.push(points[0]);

    let count = ring.len() as u8;
    cmd_tx
        .send(OutboundCommand::SetParam {
            system_id,
            param_id: "FENCE_TOTAL".to_string(),
            param_value: count as f32,
        })
        .await
        .map_err(|e| format!("failed to set FENCE_TOTAL: {e}"))?;

    for (idx, pt) in ring.iter().enumerate() {
        cmd_tx
            .send(OutboundCommand::SendRaw(MavMessage::FENCE_POINT(
                FENCE_POINT_DATA {
                    target_system: system_id,
                    target_component: 1,
                    idx: idx as u8,
                    count,
                    lat: pt[0] as f32,
                    lng: pt[1] as f32,
                },
            )))
            .await
            .map_err(|e| format!("failed to send FENCE_POINT {idx}: {e}"))?;
        tokio::time::sleep(Duration::from_millis(35)).await;
    }

    cmd_tx
        .send(OutboundCommand::SetParam {
            system_id,
            param_id: "FENCE_ENABLE".to_string(),
            param_value: 1.0,
        })
        .await
        .map_err(|e| format!("failed to enable FENCE_ENABLE: {e}"))?;

    Ok(())
}

/// Sends live RC_CHANNELS_OVERRIDE (1000-2000 us, or 0 to release) for USB gamepad flight control.
pub async fn send_rc_override_core(
    cmd_tx: &mpsc::Sender<OutboundCommand>,
    system_id: u8,
    ch: [u16; 8],
) -> Result<(), String> {
    cmd_tx
        .send(OutboundCommand::SendRaw(MavMessage::RC_CHANNELS_OVERRIDE(
            RC_CHANNELS_OVERRIDE_DATA {
                target_system: system_id,
                target_component: 1,
                chan1_raw: ch[0],
                chan2_raw: ch[1],
                chan3_raw: ch[2],
                chan4_raw: ch[3],
                chan5_raw: ch[4],
                chan6_raw: ch[5],
                chan7_raw: ch[6],
                chan8_raw: ch[7],
            },
        )))
        .await
        .map_err(|e| format!("failed to send RC_CHANNELS_OVERRIDE: {e}"))
}

fn copter_mode_id(mode: &str) -> u32 {
    match mode.trim().to_uppercase().as_str() {
        "STABILIZE" => 0,
        "ACRO" => 1,
        "ALT_HOLD" => 2,
        "AUTO" => 3,
        "GUIDED" => 4,
        "LOITER" => 5,
        "RTL" => 6,
        "CIRCLE" => 7,
        "LAND" => 9,
        "POSHOLD" => 16,
        "BRAKE" => 17,
        _ => 4,
    }
}

fn copter_mode_name(custom_mode: u32) -> String {
    match custom_mode {
        0 => "STABILIZE",
        1 => "ACRO",
        2 => "ALT_HOLD",
        3 => "AUTO",
        4 => "GUIDED",
        5 => "LOITER",
        6 => "RTL",
        7 => "CIRCLE",
        9 => "LAND",
        16 => "POSHOLD",
        17 => "BRAKE",
        _ => "CUSTOM",
    }
    .to_string()
}

/// Computes (horizontal_speed_ms, speed_3d_ms, climb_rate_ms) from NED velocities (m/s).
pub fn compute_kinematic_speeds(vx: f32, vy: f32, vz: f32) -> (f32, f32, f32) {
    let horiz = (vx * vx + vy * vy).sqrt();
    let total_3d = (vx * vx + vy * vy + vz * vz).sqrt();
    let climb = -vz;
    (horiz, total_3d, climb)
}

/// ISA standard atmosphere hypsometric conversion from absolute pressure (hPa) to altitude (m).
pub fn pressure_hpa_to_alt_m(press_hpa: f32) -> f32 {
    if press_hpa <= 0.0 {
        return 0.0;
    }
    44_330.0 * (1.0 - (press_hpa / 1013.25).powf(0.190_294_95))
}

#[cfg(test)]
mod kinematics_tests {
    use super::*;

    #[test]
    fn kinematic_speeds_3d_and_climb() {
        let (h, s3d, climb) = compute_kinematic_speeds(3.0, 4.0, -12.0);
        assert!((h - 5.0).abs() < 1e-4);
        assert!((s3d - 13.0).abs() < 1e-4);
        assert!((climb - 12.0).abs() < 1e-4);
    }

    #[test]
    fn baro_hypsometric_altitude_matches_isa() {
        assert!(pressure_hpa_to_alt_m(1013.25).abs() < 0.01);
        let alt_1km = pressure_hpa_to_alt_m(898.75);
        assert!((alt_1km - 1000.0).abs() < 5.0, "expected ~1000m, got {alt_1km}");
    }
}
