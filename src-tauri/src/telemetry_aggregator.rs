use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use mavlink::dialects::ardupilotmega::MavMessage;
use tauri::{AppHandle, Emitter};
use tokio::sync::{RwLock, mpsc};
use uuid::Uuid;

use crate::alerts::AlertManager;
use crate::mavlink_engine::VehicleStateMap;
use crate::models::{AlertSeverity, TelemetryAlert, TelemetrySnapshot, VehicleTelemetry};

pub type LatestSnapshot = Arc<RwLock<TelemetrySnapshot>>;

pub fn create_snapshot_store() -> LatestSnapshot {
    Arc::new(RwLock::new(TelemetrySnapshot {
        timestamp: Utc::now(),
        vehicles: Vec::new(),
        link_quality: 0.0,
        active_alerts: Vec::new(),
    }))
}

pub fn start_telemetry_aggregator(
    app: AppHandle,
    vehicles: VehicleStateMap,
    mut rx: mpsc::Receiver<MavMessage>,
    latest_snapshot: LatestSnapshot,
) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_micros(33_333)); // 30 Hz
        let mut prev_battery: HashMap<u8, f32> = HashMap::new();
        let mut battery_trend: HashMap<u8, f32> = HashMap::new();
        let mut link_hz_ema: f32 = 0.0;
        let mut tick_count: u64 = 0;
        let mut alert_manager = AlertManager::new();

        loop {
            tokio::select! {
                // Drain incoming MAVLink messages; intermediate messages are discarded
                // because state is already updated in VehicleStateMap.
                maybe_msg = rx.recv() => {
                    if maybe_msg.is_none() {
                        break;
                    }
                    while rx.try_recv().is_ok() {}
                }
                _ = interval.tick() => {
                    while rx.try_recv().is_ok() {}
                    tick_count = tick_count.wrapping_add(1);

                    let mut map = vehicles.write().await;
                    let mut vehicle_list = Vec::with_capacity(map.len());
                    let mut alerts = Vec::new();
                    let mut total_packets_tick: u32 = 0;
                    let mut connected_count: u32 = 0;

                    for state in map.values_mut() {
                        total_packets_tick = total_packets_tick.saturating_add(state.packets_last_window);
                        state.packets_last_window = 0;

                        if !state.timed_out {
                            connected_count += 1;
                        } else {
                            alerts.push(TelemetryAlert {
                                id: Uuid::new_v4(),
                                vehicle_id: Some(state.system_id),
                                severity: AlertSeverity::Critical,
                                message: format!("LINK LOST: SYSID {} (>3s timeout)", state.system_id),
                                timestamp: Utc::now(),
                            });
                        }

                        if let Some(prev) = prev_battery.get(&state.system_id) {
                            let delta = state.battery_remaining - *prev;
                            let prev_t = battery_trend.get(&state.system_id).copied().unwrap_or(0.0);
                            battery_trend.insert(state.system_id, prev_t * 0.9 + delta * 0.1);
                        }
                        prev_battery.insert(state.system_id, state.battery_remaining);

                        let _health_score = compute_health_score(
                            state.timed_out,
                            state.ekf_healthy,
                            state.battery_remaining,
                            state.fix_type,
                        );

                        if let Some(ref st) = state.last_status_text {
                            alerts.push(TelemetryAlert {
                                id: Uuid::new_v4(),
                                vehicle_id: Some(state.system_id),
                                severity: AlertSeverity::Info,
                                message: st.clone(),
                                timestamp: Utc::now(),
                            });
                        }

                        vehicle_list.push(VehicleTelemetry {
                            id: state.system_id,
                            lat: state.lat,
                            lon: state.lon,
                            home_lat: state.home_lat,
                            home_lon: state.home_lon,
                            alt_msl: state.alt_msl,
                            alt_relative: state.alt_relative,
                            roll: state.roll,
                            pitch: state.pitch,
                            yaw: state.yaw,
                            groundspeed: state.groundspeed,
                            battery_voltage: state.battery_voltage,
                            battery_remaining: state.battery_remaining,
                            satellites: state.satellites,
                            fix_type: state.fix_type,
                            flight_mode: state.flight_mode.clone(),
                            armed: state.armed,
                            motor_outputs: state.motor_outputs,
                            ekf_healthy: state.ekf_healthy,
                            vibe_x: state.vibe_x,
                            vibe_y: state.vibe_y,
                            vibe_z: state.vibe_z,
                            mission_seq: state.mission_seq,
                            mission_reached: state.mission_reached,
                            sensors: state.sensors.clone(),
                        });
                    }
                    drop(map);

                    let inst_hz = total_packets_tick as f32 * 30.0;
                    link_hz_ema = link_hz_ema * 0.92 + inst_hz * 0.08;
                    let link_quality = if connected_count == 0 {
                        0.0
                    } else {
                        (link_hz_ema.clamp(0.0, 100.0)).max(if total_packets_tick > 0 { 10.0 } else { link_hz_ema })
                    };

                    let snapshot = TelemetrySnapshot {
                        timestamp: Utc::now(),
                        vehicles: vehicle_list,
                        link_quality,
                        active_alerts: alerts,
                    };

                    {
                        let mut guard = latest_snapshot.write().await;
                        *guard = snapshot.clone();
                    }

                    alert_manager.evaluate_snapshot(&app, &snapshot);
                    let _ = app.emit("telemetry_update", &snapshot);
                }
            }
        }
    });
}

fn compute_health_score(
    timed_out: bool,
    ekf_healthy: bool,
    battery_remaining: f32,
    fix_type: u8,
) -> f32 {
    if timed_out {
        return 0.0;
    }
    let mut score: f32 = 100.0;
    if !ekf_healthy {
        score -= 35.0;
    }
    if battery_remaining < 20.0 {
        score -= 25.0;
    }
    if fix_type < 3 {
        score -= 20.0;
    }
    score.max(0.0)
}
