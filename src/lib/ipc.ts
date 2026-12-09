import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type VehicleRole =
  | "Scout"
  | "Mapper"
  | "Relay"
  | "Payload"
  | "Responder"
  | { Custom: string };

export type LinkType = "Serial" | "Udp" | "Tcp" | "Sim";

export interface Vehicle {
  id: number;
  component_id: number;
  role: VehicleRole;
  callsign: string;
  link_type: LinkType;
  link_address: string;
  health_score: number;
  last_heartbeat: string | null;
}

export type MissionTask =
  | "Survey"
  | "Patrol"
  | "Inspect"
  | "Relay"
  | "Delivery"
  | "SearchAndRescue"
  | { Custom: string };

export interface Waypoint {
  seq: number;
  lat: number;
  lon: number;
  alt_relative: number;
  speed_ms: number | null;
  loiter_sec: number | null;
  command?: string | null;
}

export interface MissionConstraints {
  min_battery_reserve: number;
  max_link_latency_ms: number;
  airspace_authorization: string;
  geofence_id: string | null;
}

export interface MissionCard {
  id: string;
  name: string;
  assigned_vehicles: number[];
  task: MissionTask;
  waypoints: Waypoint[];
  completion_percent: number;
  constraints: MissionConstraints;
}

export type OperatorIntent =
  | "Hold"
  | "Resume"
  | "Reroute"
  | "Investigate"
  | "ReturnToLaunch"
  | "Arm"
  | "Takeoff"
  | "Land"
  | "SetMode";

export interface VehicleFeasibility {
  vehicle_id: number;
  can_comply: boolean;
  blockers: string[];
}

export interface FeasibilityResult {
  intent: OperatorIntent;
  feasible: boolean;
  vehicle_checks: VehicleFeasibility[];
  global_warnings: string[];
}

export type AlertSeverity = "Info" | "Warning" | "Critical";

export interface TelemetryAlert {
  id: string;
  vehicle_id: number | null;
  severity: AlertSeverity;
  message: string;
  timestamp: string;
}

export interface SensorSuite {
  sensors_present: number;
  sensors_enabled: number;
  sensors_health: number;
  cpu_load_pct: number;
  battery_current_a: number;
  drop_rate_comm_pct: number;
  accel_x_mg: number;
  accel_y_mg: number;
  accel_z_mg: number;
  gyro_x_mrad: number;
  gyro_y_mrad: number;
  gyro_z_mrad: number;
  mag_x_mgauss: number;
  mag_y_mgauss: number;
  mag_z_mgauss: number;
  imu_temp_c: number;
  press_abs_hpa: number;
  press_diff_hpa: number;
  baro_temp_c: number;
  airspeed_ms: number;
  climb_ms: number;
  throttle_pct: number;
  gps_hdop: number;
  gps_vdop: number;
  rangefinder_m: number;
  flow_x: number;
  flow_y: number;
  flow_quality: number;
  ekf_vel_var: number;
  ekf_pos_h_var: number;
  ekf_pos_v_var: number;
  ekf_compass_var: number;
  vibe_clipping: [number, number, number];
  rc_channels: [number, number, number, number, number, number, number, number];
  speed_3d_ms: number;
  baro_alt_m: number;
  agl_height_m: number;
  fc_freemem_kb: number;
  fc_brkval_kb: number;
}

export interface VehicleTelemetry {
  id: number;
  lat: number;
  lon: number;
  home_lat: number;
  home_lon: number;
  alt_msl: number;
  alt_relative: number;
  roll: number;
  pitch: number;
  yaw: number;
  groundspeed: number;
  battery_voltage: number;
  battery_remaining: number;
  satellites: number;
  fix_type: number;
  flight_mode: string;
  armed: boolean;
  motor_outputs: [number, number, number, number, number, number, number, number];
  ekf_healthy: boolean;
  vibe_x: number;
  vibe_y: number;
  vibe_z: number;
  mission_seq: number;
  mission_reached: number;
  sensors?: SensorSuite;
}

export interface TelemetrySnapshot {
  timestamp: string;
  vehicles: VehicleTelemetry[];
  link_quality: number;
  active_alerts: TelemetryAlert[];
}

export interface ConfigManifest {
  id: string;
  firmware_version: string;
  parameter_hash: string;
  map_version: string;
  ai_model_version: string;
  signature: string;
}

export interface VideoFramePayload {
  width: number;
  height: number;
  format?: "jpeg" | "rgba";
  data: string;
}

export interface MissionUploadProgress {
  systemId: number;
  current: number;
  total: number;
}

export interface Detection {
  class: string;
  bbox: [number, number, number, number];
  confidence: number;
}

export interface AlertRaisedPayload {
  id: string;
  severity: AlertSeverity;
  message: string;
  timestamp: string;
}

export interface RemoteIdStatus {
  transmitting: boolean;
  label: string;
  active_transmitters: number;
}

export interface NfzZone {
  name: string;
  lat: number;
  lon: number;
  radius_m: number;
}

export interface TlogFileEntry {
  name: string;
  path: string;
  size_bytes: number;
}

export interface StatusLogEntry {
  timestamp: string;
  severity: string;
  text: string;
}

export const api = {
  getVehicles: (): Promise<Vehicle[]> => invoke<Vehicle[]>("get_vehicles"),
  saveMission: (mission: MissionCard): Promise<void> =>
    invoke<void>("save_mission", { mission }),
  loadMissions: (): Promise<MissionCard[]> =>
    invoke<MissionCard[]>("load_missions"),
  getManifest: (): Promise<ConfigManifest | null> =>
    invoke<ConfigManifest | null>("get_manifest"),
  startMavlinkConnection: (
    linkType: string,
    address: string
  ): Promise<void> =>
    invoke<void>("start_mavlink_connection", { linkType, address }),
  stopMavlinkConnection: (address?: string): Promise<void> =>
    invoke<void>("stop_mavlink_connection", { address: address ?? null }),
  listSerialPorts: (): Promise<string[]> =>
    invoke<string[]>("list_serial_ports"),
  armVehicle: (systemId: number): Promise<void> =>
    invoke<void>("arm_vehicle", { systemId }),
  setFlightMode: (systemId: number, mode: string): Promise<void> =>
    invoke<void>("set_flight_mode", { systemId, mode }),
  takeoff: (systemId: number, altitudeM: number): Promise<void> =>
    invoke<void>("takeoff", { systemId, altitudeM }),
  land: (systemId: number): Promise<void> =>
    invoke<void>("land", { systemId }),
  returnToLaunch: (systemId: number): Promise<void> =>
    invoke<void>("return_to_launch", { systemId }),
  replayTlog: (path: string, speedMultiplier: number): Promise<void> =>
    invoke<void>("replay_tlog", { path, speedMultiplier }),
  executeIntent: (
    intent: OperatorIntent,
    cardIds: string[]
  ): Promise<FeasibilityResult> =>
    invoke<FeasibilityResult>("execute_intent", { intent, cardIds }),
  forceExecuteIntent: (
    intent: OperatorIntent,
    cardIds: string[]
  ): Promise<FeasibilityResult> =>
    invoke<FeasibilityResult>("force_execute_intent", { intent, cardIds }),
  startVideoStream: (port: number): Promise<void> =>
    invoke<void>("start_video_stream", { port }),
  stopVideoStream: (): Promise<void> =>
    invoke<void>("stop_video_stream"),
  getLocalIps: (): Promise<string[]> => invoke<string[]>("get_local_ips"),
  saveOfflineTile: (z: number, x: number, y: number, bytes: number[]): Promise<void> =>
    invoke<void>("save_offline_tile", { z, x, y, bytes }),
  toggleEmcon: (active: boolean): Promise<boolean> =>
    invoke<boolean>("toggle_emcon", { active }),
  getEmconStatus: (): Promise<boolean> =>
    invoke<boolean>("get_emcon_status"),
  getRemoteIdStatus: (): Promise<RemoteIdStatus> =>
    invoke<RemoteIdStatus>("get_remote_id_status"),
  generateCurrentManifest: (systemId?: number): Promise<ConfigManifest> =>
    invoke<ConfigManifest>("generate_current_manifest", {
      systemId: systemId ?? null,
    }),
  deleteMission: (id: string): Promise<void> =>
    invoke<void>("delete_mission", { id }),
  getNfzZones: (): Promise<NfzZone[]> => invoke<NfzZone[]>("get_nfz_zones"),
  listTlogFiles: (): Promise<TlogFileEntry[]> =>
    invoke<TlogFileEntry[]>("list_tlog_files"),
  getVehicleParameters: (systemId: number): Promise<[string, number][]> =>
    invoke<[string, number][]>("get_vehicle_parameters", { systemId }),
  requestVehicleParameters: (systemId: number): Promise<void> =>
    invoke<void>("request_vehicle_parameters", { systemId }),
  setVehicleParameter: (
    systemId: number,
    paramId: string,
    paramValue: number
  ): Promise<void> =>
    invoke<void>("set_vehicle_parameter", { systemId, paramId, paramValue }),
  getStatusLogs: (systemId: number): Promise<StatusLogEntry[]> =>
    invoke<StatusLogEntry[]>("get_status_logs", { systemId }),
  getRcChannels: (systemId: number): Promise<number[]> =>
    invoke<number[]>("get_rc_channels", { systemId }),
  uploadMission: (systemId: number, waypoints: Waypoint[]): Promise<void> =>
    invoke<void>("upload_mission", { systemId, waypoints }),
  uploadGeofence: (systemId: number, points: [number, number][]): Promise<void> =>
    invoke<void>("upload_geofence", { systemId, points }),
  sendRcOverride: (systemId: number, channels: number[]): Promise<void> =>
    invoke<void>("send_rc_override", { systemId, channels }),
  downloadMission: (systemId: number): Promise<Waypoint[]> =>
    invoke<Waypoint[]>("download_mission", { systemId }),
  uploadMissionToVehicle: (
    systemId: number,
    waypoints: Waypoint[]
  ): Promise<void> =>
    invoke<void>("upload_mission_to_vehicle", { systemId, waypoints }),
  flyToPoint: (
    systemId: number,
    lat: number,
    lon: number,
    altRel: number
  ): Promise<void> =>
    invoke<void>("fly_to_point", { systemId, lat, lon, altRel }),
  calibrateVehicle: (systemId: number, sensor: string): Promise<void> =>
    invoke<void>("calibrate_vehicle", { systemId, sensor }),
  runMotorTest: (
    systemId: number,
    motorIndex: number,
    throttlePct: number,
    durationSec: number
  ): Promise<void> =>
    invoke<void>("run_motor_test", {
      systemId,
      motorIndex,
      throttlePct,
      durationSec,
    }),
};

export const events = {
  onTelemetry: (
    handler: (snapshot: TelemetrySnapshot) => void
  ): Promise<UnlistenFn> =>
    listen<TelemetrySnapshot>("telemetry_update", (event) => {
      handler(event.payload);
    }),
  onTelemetrySnapshot: (
    handler: (snapshot: TelemetrySnapshot) => void
  ): Promise<UnlistenFn> =>
    listen<TelemetrySnapshot>("telemetry_update", (event) => {
      handler(event.payload);
    }),
  onVideoFrame: (
    handler: (frame: VideoFramePayload) => void
  ): Promise<UnlistenFn> =>
    listen<VideoFramePayload>("video_frame", (event) => {
      handler(event.payload);
    }),
  onAiDetections: (
    handler: (detections: Detection[]) => void
  ): Promise<UnlistenFn> =>
    listen<Detection[]>("ai_detections", (event) => {
      handler(event.payload);
    }),
  onAlertRaised: (
    handler: (alert: AlertRaisedPayload) => void
  ): Promise<UnlistenFn> =>
    listen<AlertRaisedPayload>("alert_raised", (event) => {
      handler(event.payload);
    }),
  onMissionUploadProgress: (
    handler: (progress: MissionUploadProgress) => void
  ): Promise<UnlistenFn> =>
    listen<MissionUploadProgress>("mission-upload-progress", (event) => {
      handler(event.payload);
    }),
};
