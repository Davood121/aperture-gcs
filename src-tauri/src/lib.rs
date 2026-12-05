mod database;
mod mavlink_engine;
mod models;
mod telemetry_aggregator;
mod tlog_recorder;

use std::collections::HashMap;
use std::sync::Arc;

use mavlink::dialects::ardupilotmega::MavMessage;
use tauri::{Manager, State};
use tokio::sync::{Mutex, RwLock, mpsc};

use crate::mavlink_engine::{
    MavlinkEngineHandle, OutboundCommand, VehicleStateMap, list_available_serial_ports,
    start_mavlink_engine,
};
use crate::telemetry_aggregator::{
    LatestSnapshot, create_snapshot_store, start_telemetry_aggregator,
};
use crate::tlog_recorder::{TlogRecorder, spawn_tlog_replay};

pub struct MavlinkRuntime {
    pub vehicles: VehicleStateMap,
    pub agg_tx: mpsc::Sender<MavMessage>,
    pub tlog: Arc<TlogRecorder>,
    pub latest_snapshot: LatestSnapshot,
    pub active_handle: Mutex<Option<MavlinkEngineHandle>>,
}

#[tauri::command]
async fn start_mavlink_connection(
    runtime: State<'_, MavlinkRuntime>,
    link_type: String,
    address: String,
) -> Result<(), String> {
    let mut guard = runtime.active_handle.lock().await;
    if let Some(prev) = guard.take() {
        prev.stop();
    }
    let handle = start_mavlink_engine(
        link_type,
        address,
        runtime.vehicles.clone(),
        runtime.agg_tx.clone(),
        runtime.tlog.clone(),
    );
    *guard = Some(handle);
    Ok(())
}

#[tauri::command]
async fn stop_mavlink_connection(runtime: State<'_, MavlinkRuntime>) -> Result<(), String> {
    let mut guard = runtime.active_handle.lock().await;
    if let Some(prev) = guard.take() {
        prev.stop();
    }
    runtime.tlog.flush().await;
    Ok(())
}

#[tauri::command]
fn list_serial_ports() -> Result<Vec<String>, String> {
    list_available_serial_ports()
}

async fn send_outbound(
    runtime: &State<'_, MavlinkRuntime>,
    cmd: OutboundCommand,
) -> Result<(), String> {
    let guard = runtime.active_handle.lock().await;
    let handle = guard
        .as_ref()
        .ok_or_else(|| "no active MAVLink connection".to_string())?;
    handle
        .cmd_tx
        .send(cmd)
        .await
        .map_err(|e| format!("failed to queue MAVLink command: {e}"))
}

#[tauri::command]
async fn arm_vehicle(runtime: State<'_, MavlinkRuntime>, system_id: u8) -> Result<(), String> {
    send_outbound(&runtime, OutboundCommand::Arm { system_id, arm: true }).await
}

#[tauri::command]
async fn set_flight_mode(
    runtime: State<'_, MavlinkRuntime>,
    system_id: u8,
    mode: String,
) -> Result<(), String> {
    send_outbound(&runtime, OutboundCommand::SetMode { system_id, mode }).await
}

#[tauri::command]
async fn takeoff(
    runtime: State<'_, MavlinkRuntime>,
    system_id: u8,
    altitude_m: f32,
) -> Result<(), String> {
    send_outbound(
        &runtime,
        OutboundCommand::Takeoff {
            system_id,
            altitude_m,
        },
    )
    .await
}

#[tauri::command]
async fn land(runtime: State<'_, MavlinkRuntime>, system_id: u8) -> Result<(), String> {
    send_outbound(&runtime, OutboundCommand::Land { system_id }).await
}

#[tauri::command]
async fn return_to_launch(
    runtime: State<'_, MavlinkRuntime>,
    system_id: u8,
) -> Result<(), String> {
    send_outbound(&runtime, OutboundCommand::ReturnToLaunch { system_id }).await
}

#[tauri::command]
async fn replay_tlog(
    runtime: State<'_, MavlinkRuntime>,
    path: String,
    speed_multiplier: f32,
) -> Result<(), String> {
    spawn_tlog_replay(
        path,
        speed_multiplier,
        runtime.vehicles.clone(),
        runtime.agg_tx.clone(),
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_serialplugin::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("failed to resolve app data dir: {e}"))?;
            let db_state = database::init_db(&app_data_dir)?;
            app.manage(db_state);

            let vehicles: VehicleStateMap = Arc::new(RwLock::new(HashMap::new()));
            let (agg_tx, agg_rx) = mpsc::channel::<MavMessage>(512);
            let tlog = Arc::new(TlogRecorder::new());
            let latest_snapshot = create_snapshot_store();

            start_telemetry_aggregator(
                app.handle().clone(),
                vehicles.clone(),
                agg_rx,
                latest_snapshot.clone(),
            );

            app.manage(MavlinkRuntime {
                vehicles,
                agg_tx,
                tlog,
                latest_snapshot,
                active_handle: Mutex::new(None),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            database::get_vehicles,
            database::save_mission,
            database::load_missions,
            database::get_manifest,
            start_mavlink_connection,
            stop_mavlink_connection,
            list_serial_ports,
            arm_vehicle,
            set_flight_mode,
            takeoff,
            land,
            return_to_launch,
            replay_tlog,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
