use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum VehicleRole {
    Scout,
    Mapper,
    Relay,
    Payload,
    Responder,
    Custom(String),
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum LinkType {
    Serial,
    Udp,
    Tcp,
    Sim,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Vehicle {
    pub id: u8,
    pub component_id: u8,
    pub role: VehicleRole,
    pub callsign: String,
    pub link_type: LinkType,
    pub link_address: String,
    pub health_score: f32,
    pub last_heartbeat: Option<DateTime<Utc>>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum MissionTask {
    Survey,
    Patrol,
    Inspect,
    Relay,
    Delivery,
    SearchAndRescue,
    Custom(String),
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Waypoint {
    pub seq: u16,
    pub lat: f64,
    pub lon: f64,
    pub alt_relative: f32,
    pub speed_ms: Option<f32>,
    pub loiter_sec: Option<f32>,
    #[serde(default)]
    pub command: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MissionConstraints {
    pub min_battery_reserve: f32,
    pub max_link_latency_ms: u32,
    pub airspace_authorization: String,
    pub geofence_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MissionCard {
    pub id: Uuid,
    pub name: String,
    pub assigned_vehicles: Vec<u8>,
    pub task: MissionTask,
    pub waypoints: Vec<Waypoint>,
    pub completion_percent: f32,
    pub constraints: MissionConstraints,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum OperatorIntent {
    Hold,
    Resume,
    Reroute,
    Investigate,
    ReturnToLaunch,
    Arm,
    Takeoff,
    Land,
    SetMode,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct VehicleFeasibility {
    pub vehicle_id: u8,
    pub can_comply: bool,
    pub blockers: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FeasibilityResult {
    pub intent: OperatorIntent,
    pub feasible: bool,
    pub vehicle_checks: Vec<VehicleFeasibility>,
    pub global_warnings: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum AlertSeverity {
    Info,
    Warning,
    Critical,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TelemetryAlert {
    pub id: Uuid,
    pub vehicle_id: Option<u8>,
    pub severity: AlertSeverity,
    pub message: String,
    pub timestamp: DateTime<Utc>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct SensorSuite {
    pub sensors_present: u32,
    pub sensors_enabled: u32,
    pub sensors_health: u32,
    pub cpu_load_pct: f32,
    pub battery_current_a: f32,
    pub drop_rate_comm_pct: f32,
    pub accel_x_mg: f32,
    pub accel_y_mg: f32,
    pub accel_z_mg: f32,
    pub gyro_x_mrad: f32,
    pub gyro_y_mrad: f32,
    pub gyro_z_mrad: f32,
    pub mag_x_mgauss: f32,
    pub mag_y_mgauss: f32,
    pub mag_z_mgauss: f32,
    pub imu_temp_c: f32,
    pub press_abs_hpa: f32,
    pub press_diff_hpa: f32,
    pub baro_temp_c: f32,
    pub airspeed_ms: f32,
    pub climb_ms: f32,
    pub throttle_pct: u16,
    pub gps_hdop: f32,
    pub gps_vdop: f32,
    pub rangefinder_m: f32,
    pub flow_x: f32,
    pub flow_y: f32,
    pub flow_quality: u8,
    pub ekf_vel_var: f32,
    pub ekf_pos_h_var: f32,
    pub ekf_pos_v_var: f32,
    pub ekf_compass_var: f32,
    pub vibe_clipping: [u32; 3],
    pub rc_channels: [u16; 8],
    pub speed_3d_ms: f32,
    pub baro_alt_m: f32,
    pub agl_height_m: f32,
    pub fc_freemem_kb: f32,
    pub fc_brkval_kb: f32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct VehicleTelemetry {
    pub id: u8,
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
    pub mission_seq: u16,
    pub mission_reached: u16,
    pub sensors: SensorSuite,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TelemetrySnapshot {
    pub timestamp: DateTime<Utc>,
    pub vehicles: Vec<VehicleTelemetry>,
    pub link_quality: f32,
    pub active_alerts: Vec<TelemetryAlert>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ConfigManifest {
    pub id: Uuid,
    pub firmware_version: String,
    pub parameter_hash: String,
    pub map_version: String,
    pub ai_model_version: String,
    pub signature: String,
}
