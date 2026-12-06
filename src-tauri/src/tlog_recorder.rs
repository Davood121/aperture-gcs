use std::fs::{File, OpenOptions};
use std::io::{BufWriter, Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::Local;
use mavlink::dialects::ardupilotmega::MavMessage;
use mavlink::{MavlinkVersion, Message};
use serde::Serialize;
use tokio::sync::mpsc;

use crate::mavlink_engine::VehicleStateMap;

#[derive(Debug, Clone, Serialize)]
pub struct TlogFileEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

pub fn list_tlog_files_in_dir() -> Result<Vec<TlogFileEntry>, String> {
    let dir = logs_directory();
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    let rd = std::fs::read_dir(&dir)
        .map_err(|e| format!("failed to read logs directory {:?}: {e}", dir))?;
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("tlog") {
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("flight.tlog")
                .to_string();
            entries.push(TlogFileEntry {
                name,
                path: path.to_string_lossy().to_string(),
                size_bytes,
            });
        }
    }
    entries.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(entries)
}

pub struct TlogRecorder {
    writer: Mutex<Option<BufWriter<File>>>,
    current_path: Mutex<Option<PathBuf>>,
}

impl TlogRecorder {
    pub fn new() -> Self {
        Self {
            writer: Mutex::new(None),
            current_path: Mutex::new(None),
        }
    }

    pub async fn record_packet(&self, raw_bytes: &[u8]) {
        if raw_bytes.is_empty() {
            return;
        }
        let timestamp_us = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_micros() as u64)
            .unwrap_or(0);

        let mut guard = match self.writer.lock() {
            Ok(g) => g,
            Err(_) => return,
        };

        if guard.is_none() {
            if let Ok((file, path)) = open_new_tlog_file() {
                *guard = Some(BufWriter::new(file));
                if let Ok(mut p) = self.current_path.lock() {
                    *p = Some(path);
                }
            }
        }

        if let Some(ref mut w) = *guard {
            let _ = w.write_all(&timestamp_us.to_be_bytes());
            let _ = w.write_all(raw_bytes);
        }
    }

    pub async fn flush(&self) {
        if let Ok(mut guard) = self.writer.lock() {
            if let Some(ref mut w) = *guard {
                let _ = w.flush();
            }
        }
    }

    pub fn current_log_path(&self) -> Option<String> {
        self.current_path
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|p| p.to_string_lossy().to_string()))
    }
}

impl Drop for TlogRecorder {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.writer.lock() {
            if let Some(ref mut w) = *guard {
                let _ = w.flush();
            }
        }
    }
}

fn logs_directory() -> PathBuf {
    let base = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("Documents").join("ApertureGCS").join("Logs")
}

fn open_new_tlog_file() -> Result<(File, PathBuf), String> {
    let dir = logs_directory();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("failed to create logs directory {:?}: {e}", dir))?;

    let filename = format!("flight_{}.tlog", Local::now().format("%Y-%m-%d_%H-%M-%S"));
    let path = dir.join(filename);
    let file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&path)
        .map_err(|e| format!("failed to open tlog file {:?}: {e}", path))?;
    Ok((file, path))
}

pub fn spawn_tlog_replay(
    path: String,
    speed_multiplier: f32,
    vehicles: VehicleStateMap,
    agg_tx: mpsc::Sender<MavMessage>,
) -> Result<(), String> {
    let mut file =
        File::open(&path).map_err(|e| format!("failed to open tlog '{path}': {e}"))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)
        .map_err(|e| format!("failed to read tlog '{path}': {e}"))?;

    let speed = if speed_multiplier <= 0.0 {
        1.0
    } else {
        speed_multiplier
    };

    tokio::spawn(async move {
        let mut cursor = 0usize;
        let mut prev_ts: Option<u64> = None;

        while cursor + 8 < bytes.len() {
            let ts = u64::from_be_bytes(bytes[cursor..cursor + 8].try_into().unwrap());
            cursor += 8;

            let Some((pkt_len, version, sys_id, comp_id, msg_id, payload_slice)) =
                parse_packet_slice(&bytes[cursor..])
            else {
                break;
            };
            cursor += pkt_len;

            if let Some(last) = prev_ts {
                if ts > last {
                    let delta_us = ((ts - last) as f64 / speed as f64).min(2_000_000.0) as u64;
                    if delta_us > 0 {
                        tokio::time::sleep(Duration::from_micros(delta_us)).await;
                    }
                }
            }
            prev_ts = Some(ts);

            if let Ok(msg) = MavMessage::parse(version, msg_id, payload_slice) {
                let mut map = vehicles.write().await;
                let entry = map.entry(sys_id).or_insert_with(|| {
                    crate::mavlink_engine::VehicleRawState::new(sys_id, comp_id)
                });
                entry.last_seen = std::time::Instant::now();
                entry.timed_out = false;
                entry.packets_last_window = entry.packets_last_window.saturating_add(1);
                apply_msg_to_state(entry, &msg);
                drop(map);
                let _ = agg_tx.try_send(msg);
            }
        }
    });

    Ok(())
}

fn parse_packet_slice(
    buf: &[u8],
) -> Option<(usize, MavlinkVersion, u8, u8, u32, &[u8])> {
    let magic = *buf.first()?;
    match magic {
        0xFD => {
            if buf.len() < 12 {
                return None;
            }
            let payload_len = buf[1] as usize;
            let incompat = buf[2];
            let sys_id = buf[5];
            let comp_id = buf[6];
            let msg_id = u32::from_le_bytes([buf[7], buf[8], buf[9], 0]);
            let sig_len = if (incompat & 0x01) != 0 { 13 } else { 0 };
            let total_len = 10 + payload_len + 2 + sig_len;
            if buf.len() < total_len {
                return None;
            }
            let payload = &buf[10..10 + payload_len];
            Some((total_len, MavlinkVersion::V2, sys_id, comp_id, msg_id, payload))
        }
        0xFE => {
            if buf.len() < 8 {
                return None;
            }
            let payload_len = buf[1] as usize;
            let sys_id = buf[3];
            let comp_id = buf[4];
            let msg_id = buf[5] as u32;
            let total_len = 6 + payload_len + 2;
            if buf.len() < total_len {
                return None;
            }
            let payload = &buf[6..6 + payload_len];
            Some((total_len, MavlinkVersion::V1, sys_id, comp_id, msg_id, payload))
        }
        _ => None,
    }
}

fn apply_msg_to_state(entry: &mut crate::mavlink_engine::VehicleRawState, msg: &MavMessage) {
    match msg {
        MavMessage::ATTITUDE(att) => {
            entry.roll = att.roll.to_degrees();
            entry.pitch = att.pitch.to_degrees();
            let yaw_deg = att.yaw.to_degrees();
            entry.yaw = if yaw_deg < 0.0 { yaw_deg + 360.0 } else { yaw_deg };
        }
        MavMessage::GLOBAL_POSITION_INT(pos) => {
            entry.lat = pos.lat as f64 / 1e7;
            entry.lon = pos.lon as f64 / 1e7;
            entry.alt_msl = pos.alt as f32 / 1000.0;
            entry.alt_relative = pos.relative_alt as f32 / 1000.0;
        }
        MavMessage::SYS_STATUS(sys) => {
            if sys.voltage_battery != u16::MAX {
                entry.battery_voltage = sys.voltage_battery as f32 / 1000.0;
            }
            if sys.battery_remaining >= 0 {
                entry.battery_remaining = sys.battery_remaining as f32;
            }
        }
        MavMessage::VFR_HUD(hud) => {
            entry.groundspeed = hud.groundspeed;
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
        }
        _ => {}
    }
}
