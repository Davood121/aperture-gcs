use std::collections::{BTreeSet, HashMap};

use tauri::State;

use crate::airspace::{AirspaceStatus, check_airspace};
use crate::database::DbState;
use crate::emcon::EmconState;
use crate::mavlink_engine::{OutboundCommand, VehicleRawState, compute_parameters_hash};
use crate::models::{
    ConfigManifest, FeasibilityResult, MissionCard, MissionConstraints, MissionTask,
    OperatorIntent, VehicleFeasibility,
};
use crate::MavlinkRuntime;

pub struct FeasibilityEngine;

impl FeasibilityEngine {
    pub fn pre_arm_check(
        system_id: u8,
        manifest: Option<&ConfigManifest>,
        vehicles: &HashMap<u8, VehicleRawState>,
    ) -> Vec<String> {
        let mut blockers = Vec::new();
        let Some(state) = vehicles.get(&system_id) else {
            blockers.push(format!("Vehicle {system_id} is not connected."));
            return blockers;
        };

        if let Some(baseline) = manifest {
            let current_hash = compute_parameters_hash(&state.parameters);
            if current_hash != baseline.parameter_hash {
                blockers.push(
                    "Config Drift Detected: Parameters do not match the signed baseline."
                        .to_string(),
                );
            }
        }
        blockers
    }

    pub fn evaluate(
        intent: &OperatorIntent,
        cards: &[MissionCard],
        vehicles: &HashMap<u8, VehicleRawState>,
    ) -> FeasibilityResult {
        Self::evaluate_with_manifest(intent, cards, vehicles, None)
    }

    pub fn evaluate_with_manifest(
        intent: &OperatorIntent,
        cards: &[MissionCard],
        vehicles: &HashMap<u8, VehicleRawState>,
        manifest: Option<&ConfigManifest>,
    ) -> FeasibilityResult {
        let mut target_vehicles: BTreeSet<u8> = BTreeSet::new();
        let mut vehicle_constraints: HashMap<u8, MissionConstraints> = HashMap::new();

        for card in cards {
            for &vid in &card.assigned_vehicles {
                target_vehicles.insert(vid);
                vehicle_constraints
                    .entry(vid)
                    .and_modify(|existing| {
                        existing.min_battery_reserve = existing
                            .min_battery_reserve
                            .max(card.constraints.min_battery_reserve);
                        existing.max_link_latency_ms = existing
                            .max_link_latency_ms
                            .min(card.constraints.max_link_latency_ms);
                    })
                    .or_insert_with(|| card.constraints.clone());
            }
        }

        if target_vehicles.is_empty() {
            for &vid in vehicles.keys() {
                target_vehicles.insert(vid);
                vehicle_constraints.insert(
                    vid,
                    MissionConstraints {
                        min_battery_reserve: 20.0,
                        max_link_latency_ms: 500,
                        airspace_authorization: "APPROVED".to_string(),
                        geofence_id: None,
                    },
                );
            }
        }

        let mut global_warnings = Vec::new();
        if target_vehicles.is_empty() {
            global_warnings.push("No assigned or connected vehicles found.".to_string());
            return FeasibilityResult {
                intent: intent.clone(),
                feasible: false,
                vehicle_checks: Vec::new(),
                global_warnings,
            };
        }

        let enforce_checks = matches!(
            intent,
            OperatorIntent::Takeoff
                | OperatorIntent::ReturnToLaunch
                | OperatorIntent::Hold
                | OperatorIntent::Resume
        );

        let mut vehicle_checks = Vec::with_capacity(target_vehicles.len());
        let mut all_feasible = true;

        for vid in target_vehicles {
            let constraints = vehicle_constraints.get(&vid).cloned().unwrap_or(MissionConstraints {
                min_battery_reserve: 20.0,
                max_link_latency_ms: 500,
                airspace_authorization: "APPROVED".to_string(),
                geofence_id: None,
            });

            let mut blockers = Vec::new();
            match vehicles.get(&vid) {
                None => {
                    blockers.push(format!("Vehicle {vid} is not connected or has no telemetry."));
                }
                Some(state) if enforce_checks => {
                    // 1. Battery remaining >= min_battery_reserve + estimated RTL energy
                    let rtl_est = estimate_rtl_energy_pct(
                        state.lat,
                        state.lon,
                        state.home_lat,
                        state.home_lon,
                    );
                    let required_battery = constraints.min_battery_reserve + rtl_est;
                    if state.battery_remaining < required_battery {
                        blockers.push(format!(
                            "Battery ({:.0}%) is below reserve ({:.0}%) + RTL estimate ({:.0}%).",
                            state.battery_remaining, constraints.min_battery_reserve, rtl_est
                        ));
                    }

                    // 2. Link latency < max_link_latency_ms
                    let latency_ms = state.last_seen.elapsed().as_millis() as u32;
                    if state.timed_out || latency_ms >= constraints.max_link_latency_ms {
                        blockers.push(format!(
                            "Link latency ({} ms) exceeds limit ({} ms).",
                            latency_ms, constraints.max_link_latency_ms
                        ));
                    }

                    // 3. No active failsafe (EKF unhealthy or link lost)
                    if !state.ekf_healthy {
                        blockers.push("Active failsafe: EKF unhealthy.".to_string());
                    }
                    if state.timed_out {
                        blockers.push("Active failsafe: Link lost (>3s timeout).".to_string());
                    }

                    // 4. Airspace authorization via mock UTM NFZ check
                    if let AirspaceStatus::Denied { reason } = check_airspace(state.lat, state.lon) {
                        blockers.push(reason);
                    }
                    for card in cards.iter().filter(|c| c.assigned_vehicles.contains(&vid)) {
                        for wp in &card.waypoints {
                            if let AirspaceStatus::Denied { reason } = check_airspace(wp.lat, wp.lon) {
                                blockers.push(format!("Waypoint #{}: {}", wp.seq, reason));
                            }
                        }
                    }
                }
                Some(_) => {
                    if matches!(intent, OperatorIntent::Arm) {
                        let drift_blockers = Self::pre_arm_check(vid, manifest, vehicles);
                        blockers.extend(drift_blockers);
                    }
                }
            }

            let can_comply = blockers.is_empty();
            if !can_comply {
                all_feasible = false;
            }
            vehicle_checks.push(VehicleFeasibility {
                vehicle_id: vid,
                can_comply,
                blockers,
            });
        }

        if !all_feasible {
            global_warnings.push(
                "Atomic group command aborted: one or more vehicles failed feasibility checks."
                    .to_string(),
            );
        }

        FeasibilityResult {
            intent: intent.clone(),
            feasible: all_feasible,
            vehicle_checks,
            global_warnings,
        }
    }
}

pub fn estimate_rtl_energy_pct(lat: f64, lon: f64, home_lat: f64, home_lon: f64) -> f32 {
    if lat == 0.0 || lon == 0.0 || home_lat == 0.0 || home_lon == 0.0 {
        return 5.0;
    }
    let dist_m = haversine_m(lat, lon, home_lat, home_lon);
    // ~1% per 250m + 5% landing/approach reserve
    ((dist_m as f32 / 250.0) + 5.0).clamp(5.0, 40.0)
}

fn haversine_m(lat1: f64, lon1: f64, lat2: f64, home_lon: f64) -> f64 {
    let r = 6_371_000.0_f64;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lon = (home_lon - lon1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lon / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().asin()
}

fn load_target_cards(db: &State<'_, DbState>, card_ids: &[String]) -> Result<Vec<MissionCard>, String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, assigned_vehicles_json, task_json, waypoints_json, completion_percent, constraints_json
             FROM missions",
        )
        .map_err(|e| format!("failed to prepare mission lookup: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let id_raw: String = row.get(0)?;
            let assigned_raw: String = row.get(2)?;
            let task_raw: String = row.get(3)?;
            let waypoints_raw: String = row.get(4)?;
            let constraints_raw: String = row.get(6)?;

            Ok(MissionCard {
                id: uuid::Uuid::parse_str(&id_raw).unwrap_or_else(|_| uuid::Uuid::nil()),
                name: row.get(1)?,
                assigned_vehicles: serde_json::from_str(&assigned_raw).unwrap_or_default(),
                task: serde_json::from_str(&task_raw)
                    .unwrap_or(MissionTask::Custom("Unknown".to_string())),
                waypoints: serde_json::from_str(&waypoints_raw).unwrap_or_default(),
                completion_percent: row.get(5)?,
                constraints: serde_json::from_str(&constraints_raw).unwrap_or(MissionConstraints {
                    min_battery_reserve: 20.0,
                    max_link_latency_ms: 500,
                    airspace_authorization: "APPROVED".to_string(),
                    geofence_id: None,
                }),
            })
        })
        .map_err(|e| format!("failed to query missions: {e}"))?;

    let mut matched = Vec::new();
    for row in rows {
        let card = row.map_err(|e| format!("failed to decode mission row: {e}"))?;
        if card_ids.is_empty() || card_ids.iter().any(|id| id == &card.id.to_string()) {
            matched.push(card);
        }
    }
    Ok(matched)
}

async fn dispatch_intent_to_vehicles(
    runtime: &MavlinkRuntime,
    intent: &OperatorIntent,
    vehicle_ids: &[u8],
) -> Result<(), String> {
    for &sys_id in vehicle_ids {
        let cmd = match intent {
            OperatorIntent::Hold => OutboundCommand::SetMode {
                system_id: sys_id,
                mode: "LOITER".to_string(),
            },
            OperatorIntent::Resume => OutboundCommand::SetMode {
                system_id: sys_id,
                mode: "AUTO".to_string(),
            },
            OperatorIntent::ReturnToLaunch => OutboundCommand::ReturnToLaunch { system_id: sys_id },
            OperatorIntent::Takeoff => OutboundCommand::Takeoff {
                system_id: sys_id,
                altitude_m: 10.0,
            },
            OperatorIntent::Land => OutboundCommand::Land { system_id: sys_id },
            OperatorIntent::Arm => OutboundCommand::Arm {
                system_id: sys_id,
                arm: true,
            },
            OperatorIntent::SetMode | OperatorIntent::Reroute | OperatorIntent::Investigate => {
                OutboundCommand::SetMode {
                    system_id: sys_id,
                    mode: "GUIDED".to_string(),
                }
            }
        };
        runtime.send_to_vehicle(sys_id, cmd).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn execute_intent(
    db: State<'_, DbState>,
    runtime: State<'_, MavlinkRuntime>,
    emcon: State<'_, EmconState>,
    intent: OperatorIntent,
    card_ids: Option<Vec<String>>,
) -> Result<FeasibilityResult, String> {
    if emcon.is_active() {
        return Ok(FeasibilityResult {
            intent,
            feasible: false,
            vehicle_checks: vec![VehicleFeasibility {
                vehicle_id: 0,
                can_comply: false,
                blockers: vec!["EMCON Active: Radio Silence engaged.".to_string()],
            }],
            global_warnings: vec!["EMCON Active: all outgoing RF/MAVLink commands blocked.".to_string()],
        });
    }

    let ids = card_ids.unwrap_or_default();
    let cards = load_target_cards(&db, &ids)?;
    let manifest = db.load_latest_manifest()?;
    let vehicles_snapshot = runtime.vehicles.read().await.clone();

    let result = FeasibilityEngine::evaluate_with_manifest(
        &intent,
        &cards,
        &vehicles_snapshot,
        manifest.as_ref(),
    );
    if !result.feasible {
        return Ok(result);
    }

    let target_ids: Vec<u8> = result.vehicle_checks.iter().map(|c| c.vehicle_id).collect();
    dispatch_intent_to_vehicles(&runtime, &intent, &target_ids).await?;
    Ok(result)
}

#[tauri::command]
pub async fn force_execute_intent(
    db: State<'_, DbState>,
    runtime: State<'_, MavlinkRuntime>,
    intent: OperatorIntent,
    card_ids: Option<Vec<String>>,
) -> Result<FeasibilityResult, String> {
    let ids = card_ids.unwrap_or_default();
    let cards = load_target_cards(&db, &ids)?;
    let vehicles_snapshot = runtime.vehicles.read().await.clone();

    let mut result = FeasibilityEngine::evaluate(&intent, &cards, &vehicles_snapshot);
    let target_ids: Vec<u8> = result.vehicle_checks.iter().map(|c| c.vehicle_id).collect();

    dispatch_intent_to_vehicles(&runtime, &intent, &target_ids).await?;
    result.feasible = true;
    result
        .global_warnings
        .push("OPERATOR OVERRIDE: Command force-executed despite feasibility blockers.".to_string());
    Ok(result)
}

#[tauri::command]
pub async fn generate_current_manifest(
    db: State<'_, DbState>,
    runtime: State<'_, MavlinkRuntime>,
    system_id: Option<u8>,
) -> Result<ConfigManifest, String> {
    let target_id = {
        let map = runtime.vehicles.read().await;
        system_id.unwrap_or_else(|| map.keys().copied().min().unwrap_or(1))
    };

    let needs_params = {
        let map = runtime.vehicles.read().await;
        map.get(&target_id)
            .map(|v| v.parameters.is_empty())
            .unwrap_or(true)
    };

    if needs_params {
        let _ = runtime
            .send_to_vehicle(
                target_id,
                OutboundCommand::RequestParamList {
                    system_id: target_id,
                },
            )
            .await;
        for _ in 0..15 {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            let count = runtime
                .vehicles
                .read()
                .await
                .get(&target_id)
                .map(|v| v.parameters.len())
                .unwrap_or(0);
            if count > 10 {
                break;
            }
        }
    }

    let (firmware_version, parameter_hash) = {
        let map = runtime.vehicles.read().await;
        let state = map
            .get(&target_id)
            .ok_or_else(|| format!("Vehicle {target_id} is not connected"))?;
        (
            state.firmware_version.clone(),
            compute_parameters_hash(&state.parameters),
        )
    };

    let manifest = ConfigManifest {
        id: uuid::Uuid::new_v4(),
        firmware_version,
        parameter_hash: parameter_hash.clone(),
        map_version: "sample.mbtiles-1.0".to_string(),
        ai_model_version: "yolov8n.onnx".to_string(),
        signature: format!("sha256:{}", &parameter_hash[..16.min(parameter_hash.len())]),
    };

    db.save_manifest(&manifest)?;
    Ok(manifest)
}
