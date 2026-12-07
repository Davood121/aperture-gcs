use std::collections::HashMap;
use std::sync::mpsc as std_mpsc;
use std::time::{Duration, Instant};

use chrono::Utc;
use rodio::source::{SineWave, Source};
use rodio::{DeviceSinkBuilder, MixerDeviceSink};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::models::{AlertSeverity, TelemetrySnapshot};

#[derive(Debug, Clone, Serialize)]
pub struct AlertRaisedPayload {
    pub id: String,
    pub severity: AlertSeverity,
    pub message: String,
    pub timestamp: String,
}

pub struct AlertManager {
    last_fired: HashMap<String, Instant>,
    audio_tx: std_mpsc::Sender<()>,
}

impl AlertManager {
    pub fn new() -> Self {
        let (audio_tx, audio_rx) = std_mpsc::channel::<()>();

        std::thread::spawn(move || {
            let mut sink_handle: Option<MixerDeviceSink> =
                DeviceSinkBuilder::open_default_sink().ok();

            while audio_rx.recv().is_ok() {
                if sink_handle.is_none() {
                    sink_handle = DeviceSinkBuilder::open_default_sink().ok();
                }
                if let Some(ref handle) = sink_handle {
                    let tone = SineWave::new(880.0)
                        .take_duration(Duration::from_millis(220))
                        .amplify(0.22);
                    handle.mixer().add(tone);
                }
                std::thread::sleep(Duration::from_millis(260));
                while audio_rx.try_recv().is_ok() {}
            }
        });

        Self {
            last_fired: HashMap::new(),
            audio_tx,
        }
    }

    pub fn evaluate_snapshot(&mut self, app: &AppHandle, snapshot: &TelemetrySnapshot) {
        let now = Instant::now();

        for v in &snapshot.vehicles {
            // 1. Low Battery (< 10% Critical, < 20% Warning)
            if v.battery_remaining < 10.0 {
                self.emit_with_cooldown(
                    app,
                    now,
                    format!("bat-crit-{}", v.id),
                    Duration::from_secs(10),
                    AlertSeverity::Critical,
                    format!(
                        "CRITICAL LOW BATTERY: SYSID {} at {:.0}% ({:.1}V)",
                        v.id, v.battery_remaining, v.battery_voltage
                    ),
                    true,
                );
            } else if v.battery_remaining < 20.0 {
                self.emit_with_cooldown(
                    app,
                    now,
                    format!("bat-warn-{}", v.id),
                    Duration::from_secs(15),
                    AlertSeverity::Warning,
                    format!(
                        "Low Battery Warning: SYSID {} at {:.0}% ({:.1}V)",
                        v.id, v.battery_remaining, v.battery_voltage
                    ),
                    false,
                );
            }

            // 2. GPS Loss (fix_type < 3) — only warn if a GPS sensor is actually present
            let gps_present = (v.sensors.sensors_present & (1 << 5)) != 0;
            if gps_present && v.fix_type < 3 {
                self.emit_with_cooldown(
                    app,
                    now,
                    format!("gps-warn-{}", v.id),
                    Duration::from_secs(120),
                    AlertSeverity::Warning,
                    format!(
                        "GPS Fix Degraded: SYSID {} (fix_type={}, sats={})",
                        v.id, v.fix_type, v.satellites
                    ),
                    false,
                );
            }
        }

        // 3. Link Lost alerts from snapshot.active_alerts
        for alert in &snapshot.active_alerts {
            if matches!(alert.severity, AlertSeverity::Critical)
                && alert.message.starts_with("LINK LOST")
            {
                let key = format!("link-lost-{}", alert.vehicle_id.unwrap_or(0));
                self.emit_with_cooldown(
                    app,
                    now,
                    key,
                    Duration::from_secs(8),
                    AlertSeverity::Critical,
                    alert.message.clone(),
                    true,
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn emit_with_cooldown(
        &mut self,
        app: &AppHandle,
        now: Instant,
        key: String,
        cooldown: Duration,
        severity: AlertSeverity,
        message: String,
        play_audio: bool,
    ) {
        if let Some(prev) = self.last_fired.get(&key) {
            if now.duration_since(*prev) < cooldown {
                return;
            }
        }
        self.last_fired.insert(key, now);

        if play_audio {
            let _ = self.audio_tx.send(());
        }

        let payload = AlertRaisedPayload {
            id: uuid::Uuid::new_v4().to_string(),
            severity,
            message,
            timestamp: Utc::now().to_rfc3339(),
        };
        let _ = app.emit("alert_raised", &payload);
    }
}
