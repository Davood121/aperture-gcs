use std::path::Path;
use std::sync::Mutex;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;
use uuid::Uuid;

use crate::models::{
    ConfigManifest, LinkType, MissionCard, MissionConstraints, MissionTask, Vehicle, VehicleRole,
    Waypoint,
};

pub struct DbState(pub Mutex<Connection>);

pub fn init_db(app_data_dir: &Path) -> Result<DbState, String> {
    std::fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("failed to create app data directory: {e}"))?;

    let db_path = app_data_dir.join("aperture_gcs.db");
    let conn =
        Connection::open(&db_path).map_err(|e| format!("failed to open SQLite database: {e}"))?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        ",
    )
    .map_err(|e| format!("failed to configure SQLite pragmas: {e}"))?;

    run_migrations(&conn)?;
    Ok(DbState(Mutex::new(conn)))
}

fn run_migrations(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS vehicles (
            id INTEGER PRIMARY KEY,
            component_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            callsign TEXT NOT NULL,
            link_type TEXT NOT NULL,
            link_address TEXT NOT NULL,
            health_score REAL NOT NULL,
            last_heartbeat TEXT
        );

        CREATE TABLE IF NOT EXISTS missions (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            assigned_vehicles_json TEXT NOT NULL,
            task_json TEXT NOT NULL,
            waypoints_json TEXT NOT NULL,
            completion_percent REAL NOT NULL,
            constraints_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS manifests (
            id TEXT PRIMARY KEY,
            firmware_version TEXT NOT NULL,
            parameter_hash TEXT NOT NULL,
            map_version TEXT NOT NULL,
            ai_model_version TEXT NOT NULL,
            signature TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS flight_logs (
            id TEXT PRIMARY KEY,
            vehicle_id INTEGER,
            file_path TEXT NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            notes TEXT
        );

        CREATE TABLE IF NOT EXISTS parameters (
            vehicle_id INTEGER NOT NULL,
            param_name TEXT NOT NULL,
            param_value REAL NOT NULL,
            param_type TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (vehicle_id, param_name)
        );

        CREATE TABLE IF NOT EXISTS signing_keys (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            secret_hex TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        ",
    )
    .map_err(|e| format!("failed to run SQLite migrations: {e}"))?;

    Ok(())
}

impl DbState {
    pub fn save_manifest(&self, manifest: &ConfigManifest) -> Result<(), String> {
        let conn = self
            .0
            .lock()
            .map_err(|e| format!("database lock poisoned: {e}"))?;

        conn.execute(
            "INSERT INTO manifests (id, firmware_version, parameter_hash, map_version, ai_model_version, signature, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                manifest.id.to_string(),
                manifest.firmware_version,
                manifest.parameter_hash,
                manifest.map_version,
                manifest.ai_model_version,
                manifest.signature,
                Utc::now().to_rfc3339(),
            ],
        )
        .map_err(|e| format!("failed to save manifest: {e}"))?;

        Ok(())
    }

    pub fn load_latest_manifest(&self) -> Result<Option<ConfigManifest>, String> {
        let conn = self
            .0
            .lock()
            .map_err(|e| format!("database lock poisoned: {e}"))?;

        let mut stmt = conn
            .prepare(
                "SELECT id, firmware_version, parameter_hash, map_version, ai_model_version, signature
                 FROM manifests
                 ORDER BY created_at DESC
                 LIMIT 1",
            )
            .map_err(|e| format!("failed to prepare manifest query: {e}"))?;

        stmt.query_row([], |row| {
            let id_raw: String = row.get(0)?;
            let id = Uuid::parse_str(&id_raw).unwrap_or_else(|_| Uuid::nil());
            Ok(ConfigManifest {
                id,
                firmware_version: row.get(1)?,
                parameter_hash: row.get(2)?,
                map_version: row.get(3)?,
                ai_model_version: row.get(4)?,
                signature: row.get(5)?,
            })
        })
        .optional()
        .map_err(|e| format!("failed to query manifest: {e}"))
    }

    pub fn get_or_create_signing_key(&self) -> Result<[u8; 32], String> {
        let conn = self
            .0
            .lock()
            .map_err(|e| format!("database lock poisoned: {e}"))?;

        let existing: Option<String> = conn
            .query_row("SELECT secret_hex FROM signing_keys WHERE id = 1", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|e| format!("failed to query signing key: {e}"))?;

        if let Some(hex_str) = existing {
            if let Some(key) = decode_hex_32(&hex_str) {
                return Ok(key);
            }
        }

        let mut key = [0u8; 32];
        let a = Uuid::new_v4();
        let b = Uuid::new_v4();
        key[..16].copy_from_slice(a.as_bytes());
        key[16..].copy_from_slice(b.as_bytes());

        let hex_str: String = key.iter().map(|b| format!("{b:02x}")).collect();
        conn.execute(
            "INSERT OR REPLACE INTO signing_keys (id, secret_hex, created_at) VALUES (1, ?1, ?2)",
            params![hex_str, Utc::now().to_rfc3339()],
        )
        .map_err(|e| format!("failed to store signing key: {e}"))?;

        Ok(key)
    }
}

fn decode_hex_32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, chunk) in s.as_bytes().chunks(2).enumerate() {
        let str_byte = std::str::from_utf8(chunk).ok()?;
        out[i] = u8::from_str_radix(str_byte, 16).ok()?;
    }
    Some(out)
}

#[tauri::command]
pub fn get_vehicles(db: State<'_, DbState>) -> Result<Vec<Vehicle>, String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, component_id, role, callsign, link_type, link_address, health_score, last_heartbeat
             FROM vehicles
             ORDER BY id ASC",
        )
        .map_err(|e| format!("failed to prepare get_vehicles query: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let role_raw: String = row.get(2)?;
            let link_type_raw: String = row.get(4)?;
            let heartbeat_raw: Option<String> = row.get(7)?;

            let role: VehicleRole =
                serde_json::from_str(&role_raw).unwrap_or(VehicleRole::Custom(role_raw));
            let link_type: LinkType =
                serde_json::from_str(&link_type_raw).unwrap_or(LinkType::Udp);
            let last_heartbeat = heartbeat_raw
                .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                .map(|dt| dt.with_timezone(&Utc));

            Ok(Vehicle {
                id: row.get::<_, u8>(0)?,
                component_id: row.get::<_, u8>(1)?,
                role,
                callsign: row.get(3)?,
                link_type,
                link_address: row.get(5)?,
                health_score: row.get(6)?,
                last_heartbeat,
            })
        })
        .map_err(|e| format!("failed to query vehicles: {e}"))?;

    let mut vehicles = Vec::new();
    for row in rows {
        vehicles.push(row.map_err(|e| format!("failed to decode vehicle row: {e}"))?);
    }

    Ok(vehicles)
}

#[tauri::command]
pub fn save_mission(db: State<'_, DbState>, mission: MissionCard) -> Result<(), String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;

    let assigned_vehicles_json = serde_json::to_string(&mission.assigned_vehicles)
        .map_err(|e| format!("failed to serialize assigned_vehicles: {e}"))?;
    let task_json = serde_json::to_string(&mission.task)
        .map_err(|e| format!("failed to serialize mission task: {e}"))?;
    let waypoints_json = serde_json::to_string(&mission.waypoints)
        .map_err(|e| format!("failed to serialize waypoints: {e}"))?;
    let constraints_json = serde_json::to_string(&mission.constraints)
        .map_err(|e| format!("failed to serialize constraints: {e}"))?;

    conn.execute(
        "INSERT INTO missions (id, name, assigned_vehicles_json, task_json, waypoints_json, completion_percent, constraints_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            assigned_vehicles_json = excluded.assigned_vehicles_json,
            task_json = excluded.task_json,
            waypoints_json = excluded.waypoints_json,
            completion_percent = excluded.completion_percent,
            constraints_json = excluded.constraints_json,
            updated_at = excluded.updated_at",
        params![
            mission.id.to_string(),
            mission.name,
            assigned_vehicles_json,
            task_json,
            waypoints_json,
            mission.completion_percent,
            constraints_json,
            Utc::now().to_rfc3339(),
        ],
    )
    .map_err(|e| format!("failed to save mission: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn load_missions(db: State<'_, DbState>) -> Result<Vec<MissionCard>, String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, assigned_vehicles_json, task_json, waypoints_json, completion_percent, constraints_json
             FROM missions
             ORDER BY updated_at DESC",
        )
        .map_err(|e| format!("failed to prepare load_missions query: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let id_raw: String = row.get(0)?;
            let assigned_raw: String = row.get(2)?;
            let task_raw: String = row.get(3)?;
            let waypoints_raw: String = row.get(4)?;
            let constraints_raw: String = row.get(6)?;

            let id = Uuid::parse_str(&id_raw).unwrap_or_else(|_| Uuid::nil());
            let assigned_vehicles: Vec<u8> =
                serde_json::from_str(&assigned_raw).unwrap_or_default();
            let task: MissionTask = serde_json::from_str(&task_raw)
                .unwrap_or(MissionTask::Custom("Unknown".to_string()));
            let waypoints: Vec<Waypoint> =
                serde_json::from_str(&waypoints_raw).unwrap_or_default();
            let constraints: MissionConstraints = serde_json::from_str(&constraints_raw)
                .unwrap_or(MissionConstraints {
                    min_battery_reserve: 20.0,
                    max_link_latency_ms: 250,
                    airspace_authorization: "UNSPECIFIED".to_string(),
                    geofence_id: None,
                });

            Ok(MissionCard {
                id,
                name: row.get(1)?,
                assigned_vehicles,
                task,
                waypoints,
                completion_percent: row.get(5)?,
                constraints,
            })
        })
        .map_err(|e| format!("failed to query missions: {e}"))?;

    let mut missions = Vec::new();
    for row in rows {
        missions.push(row.map_err(|e| format!("failed to decode mission row: {e}"))?);
    }

    Ok(missions)
}

#[tauri::command]
pub fn delete_mission(db: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;
    conn.execute("DELETE FROM missions WHERE id = ?1", params![id])
        .map_err(|e| format!("failed to delete mission: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn get_manifest(db: State<'_, DbState>) -> Result<Option<ConfigManifest>, String> {
    let conn = db
        .0
        .lock()
        .map_err(|e| format!("database lock poisoned: {e}"))?;

    let mut stmt = conn
        .prepare(
            "SELECT id, firmware_version, parameter_hash, map_version, ai_model_version, signature
             FROM manifests
             ORDER BY created_at DESC
             LIMIT 1",
        )
        .map_err(|e| format!("failed to prepare get_manifest query: {e}"))?;

    let manifest = stmt
        .query_row([], |row| {
            let id_raw: String = row.get(0)?;
            let id = Uuid::parse_str(&id_raw).unwrap_or_else(|_| Uuid::nil());

            Ok(ConfigManifest {
                id,
                firmware_version: row.get(1)?,
                parameter_hash: row.get(2)?,
                map_version: row.get(3)?,
                ai_model_version: row.get(4)?,
                signature: row.get(5)?,
            })
        })
        .optional()
        .map_err(|e| format!("failed to query manifest: {e}"))?;

    Ok(manifest)
}
