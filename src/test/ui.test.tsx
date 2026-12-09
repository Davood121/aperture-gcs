import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { TopRibbon } from "../components/TopRibbon";
import { MissionRail } from "../components/MissionRail";
import { InspectionDrawer } from "../components/InspectionDrawer";
import { SituationMap } from "../components/SituationMap";
import { SensorsView } from "../components/SensorsView";
import { ReplayConsoleView } from "../components/ReplayConsoleView";
import { SetupCalibrationView } from "../components/SetupCalibrationView";
import { LicenseModal } from "../components/LicenseModal";
import { AiAnalystView } from "../components/AiAnalystView";
import { useGcsStore } from "../store/gcsStore";

describe("Aperture GCS Commercial UI Suite", () => {
  beforeEach(() => {
    cleanup();
    useGcsStore.setState({
      activeTab: "tactical",
      drawerOpen: true,
      mapTool: "select",
      basemapMode: "hybrid",
      missions: [],
      liveVehicles: [],
      connected: false,
      linkQuality: 0,
    });
  });

  it("renders TopRibbon with PRO badge, workspace tabs, telemetry pills, and switches tabs", () => {
    render(<TopRibbon />);
    expect(screen.getByText(/Aperture GCS/i)).toBeInTheDocument();
    expect(screen.getByText("PRO")).toBeInTheDocument();
    expect(screen.getByText(/IST$/)).toBeInTheDocument();
    expect(screen.getByText(/LINK OFFLINE/i)).toBeInTheDocument();

    const paramsTab = screen.getByRole("button", { name: /Params/i });
    fireEvent.click(paramsTab);
    expect(useGcsStore.getState().activeTab).toBe("parameters");
  });

  it("renders MissionRail with Fleet Overview, Pre-Flight Checks, and Quick Templates", () => {
    render(<MissionRail />);
    expect(screen.getByText(/Fleet Overview/i)).toBeInTheDocument();
    expect(screen.getByText(/Pre-Flight Checks/i)).toBeInTheDocument();
    expect(screen.getByText("0/4 PASS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Box Recon/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Grid Survey/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Orbit POI/i })).toBeInTheDocument();
  });

  it("shows Speed & Altitude panel in the Inspector even when no drone is connected", () => {
    render(<InspectionDrawer />);
    expect(screen.getByText(/Speed & Altitude/i)).toBeInTheDocument();
    expect(screen.getByText("Height (REL)")).toBeInTheDocument();
    expect(screen.getByText("Ground Speed")).toBeInTheDocument();
    expect(screen.getByText("NO LINK")).toBeInTheDocument();
  });

  it("renders InspectionDrawer with PFD HUD, 6 telemetry readouts, Flight Mode selector, and Gimbal slider", () => {
    useGcsStore.setState({
      liveVehicles: [
        {
          id: 1,
          lat: 37.6213,
          lon: -122.379,
          home_lat: 37.62,
          home_lon: -122.38,
          alt_msl: 120,
          alt_relative: 30,
          roll: 0,
          pitch: 0,
          yaw: 90,
          groundspeed: 4,
          battery_voltage: 24.2,
          battery_remaining: 82,
          satellites: 12,
          fix_type: 6,
          flight_mode: "GUIDED",
          armed: true,
          motor_outputs: [1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200],
          ekf_healthy: true,
          vibe_x: 0.1,
          vibe_y: 0.1,
          vibe_z: 0.1,
          mission_seq: 0,
          mission_reached: 0,
        },
      ],
    });
    render(<InspectionDrawer />);
    expect(screen.getByText(/PFD HUD/i)).toBeInTheDocument();
    expect(screen.getByText("ALT / AGL")).toBeInTheDocument();
    expect(screen.getByText("SPD / 3D")).toBeInTheDocument();
    expect(screen.getByText("DIST WP")).toBeInTheDocument();
    expect(screen.getByText("V/S")).toBeInTheDocument();
    expect(screen.getByText("HEADING")).toBeInTheDocument();
    expect(screen.getByText("YAW")).toBeInTheDocument();
    expect(screen.getByLabelText("Flight Mode")).toBeInTheDocument();
    expect(screen.getByLabelText("Gimbal Pitch")).toBeInTheDocument();
    expect(screen.getByText("YOLOv8")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Close Inspector/i }));
    expect(useGcsStore.getState().drawerOpen).toBe(false);
  });

  it("renders SituationMap with all advanced map tools, basemaps, 3D toggle, and updates active tool", () => {
    render(<SituationMap />);
    for (const label of [
      "Select",
      "Draw Mission",
      "Survey Grid",
      "Fly Here",
      "Measure",
      "Geofence",
      "Set GCS",
      "My Location",
      "Drone",
      "Follow Me",
      "Sync→Drone",
      "GO",
      "3D",
      "Cache",
    ]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Draw Mission" }));
    expect(useGcsStore.getState().mapTool).toBe("waypoint");

    fireEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(useGcsStore.getState().basemapMode).toBe("dark");
  });

  it("renders SensorsView with Onboard Sensor Health Matrix, IMU, Baro, GPS/EKF, RC, and ESC cards", () => {
    render(<SensorsView />);
    expect(screen.getByText(/Flight Controller Live Sensor Monitor/i)).toBeInTheDocument();
    expect(screen.getByText(/Onboard Sensor Health Matrix/i)).toBeInTheDocument();
    expect(screen.getByText("3D Gyro")).toBeInTheDocument();
    expect(screen.getByText("3D Accel")).toBeInTheDocument();
    expect(screen.getByText("Barometer")).toBeInTheDocument();
    expect(screen.getByText("Rangefinder / LiDAR")).toBeInTheDocument();
    expect(screen.getByText(/RC Receiver Inputs/i)).toBeInTheDocument();
    expect(screen.getByText(/ESC \/ Motor Outputs/i)).toBeInTheDocument();
    expect(screen.getByText(/FC CPU LOAD/i)).toBeInTheDocument();
    expect(screen.getByText(/FC MEMORY \(MEMINFO\)/i)).toBeInTheDocument();
  });

  it("renders ReplayConsoleView with Scrubber, .tlog Replay, and CSV/HTML Client Report Exports", async () => {
    render(<ReplayConsoleView />);
    await waitFor(() => {
      expect(screen.getByText(/Flight Replay, Scrubber & Client Reports/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Replay Scrubber")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export HTML Report/i })).toBeInTheDocument();
  });

  it("renders SetupCalibrationView with built-in Raspberry Pi 4 Camera Link and 1-line auto-setup", async () => {
    render(<SetupCalibrationView />);
    await waitFor(() => {
      expect(screen.getByText(/Raspberry Pi 4 Camera Link/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Pi Sensor FOV")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy 1-Line Pi Auto-Setup/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Snapshot/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Rec$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Arm ESC Calibration/i })).toBeInTheDocument();
    expect(screen.getByText(/FPV Cam HUD/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Guide$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1x/i })).toBeInTheDocument();
    expect(screen.getByText(/USB Gamepad \/ Joystick Flight Control/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enable Joystick Override/i })).toBeInTheDocument();
  });

  it("renders LicenseModal v1.2.1 and activates evaluation key", () => {
    render(<LicenseModal open={true} onClose={() => {}} />);
    expect(screen.getByText(/Aperture GCS PRO · v1\.2\.1/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Activate Evaluation Key/i }));
    expect(screen.getByText(/LICENSED PRO/i)).toBeInTheDocument();
  });

  it("supports Voice Callout toggle and Multi-Drone Fleet Switcher in TopRibbon", () => {
    useGcsStore.setState({
      liveVehicles: [
        {
          id: 1,
          name: "APER-01",
          flight_mode: "LOITER",
          armed: false,
          alt_relative: 12,
          alt_msl: 45,
          lat: 14.04,
          lon: 80.04,
          groundspeed: 0,
          airspeed: 0,
          climb: 0,
          heading: 90,
          roll: 0,
          pitch: 0,
          yaw: 0,
          battery_voltage: 12.2,
          battery_remaining: 88,
          fix_type: 3,
          satellites_visible: 10,
          hdop: 1.0,
          vdop: 1.2,
          ekf_healthy: true,
          vibe_x: 0,
          vibe_y: 0,
          vibe_z: 0,
          esc_rpm: [1000, 1000, 1000, 1000],
          mission_seq: 0,
          mission_reached: 0,
          cpu_load_pct: 20,
          free_ram_kb: 64,
        },
        {
          id: 2,
          name: "APER-02",
          flight_mode: "AUTO",
          armed: true,
          alt_relative: 30,
          alt_msl: 63,
          lat: 14.05,
          lon: 80.05,
          groundspeed: 8,
          airspeed: 8,
          climb: 0,
          heading: 180,
          roll: 0,
          pitch: 0,
          yaw: 0,
          battery_voltage: 11.8,
          battery_remaining: 75,
          fix_type: 3,
          satellites_visible: 12,
          hdop: 0.9,
          vdop: 1.1,
          ekf_healthy: true,
          vibe_x: 0,
          vibe_y: 0,
          vibe_z: 0,
          esc_rpm: [1500, 1500, 1500, 1500],
          mission_seq: 1,
          mission_reached: 1,
          cpu_load_pct: 25,
          free_ram_kb: 60,
        },
      ] as never,
      selectedVehicleId: 1,
      voiceEnabled: false,
    });
    render(<TopRibbon />);
    const switcher = screen.getByLabelText("Active Vehicle Switcher") as HTMLSelectElement;
    expect(switcher.value).toBe("1");
    fireEvent.change(switcher, { target: { value: "2" } });
    expect(useGcsStore.getState().selectedVehicleId).toBe(2);

    const voiceBtn = screen.getByTitle(/Enable Voice Callouts/i);
    fireEvent.click(voiceBtn);
    expect(useGcsStore.getState().voiceEnabled).toBe(true);
  });

  it("renders Survey Grid Pro and parses QGC WPL 110 waypoints in MissionRail", async () => {
    useGcsStore.setState({ missions: [], activeMissionId: null });
    render(<MissionRail />);
    expect(screen.getByText(/Survey Grid Pro/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /\.wpl/i })).toBeInTheDocument();

    const wplSample = [
      "QGC WPL 110",
      "0\t1\t0\t16\t0\t0\t0\t0\t14.041600\t80.049090\t0.00\t1",
      "1\t0\t3\t16\t2\t0\t0\t0\t14.042000\t80.050000\t35.00\t1",
      "2\t0\t3\t16\t0\t0\t0\t0\t14.043000\t80.051000\t45.00\t1",
    ].join("\n");
    await useGcsStore.getState().importWplMission("Test WPL", wplSample);
    const imported = useGcsStore.getState().missions[0];
    expect(imported.name).toBe("Test WPL");
    expect(imported.waypoints.length).toBe(2);
    expect(imported.waypoints[0].alt_relative).toBe(35);
    expect(imported.waypoints[1].alt_relative).toBe(45);
  });

  it("runs continuous AI Flight Guardian diagnostics and raises mid-way error heads-ups", () => {
    useGcsStore.setState({
      aiMonitoring: true,
      aiHeadsUps: [],
      aiReportEntries: [],
      aiLastCodeMs: {},
      aiLastEvalMs: 0,
    });
    useGcsStore.getState().applyTelemetrySnapshot({
      timestamp: new Date().toISOString(),
      link_quality: 95,
      active_alerts: [],
      vehicles: [
        {
          id: 1,
          flight_mode: "AUTO",
          armed: true,
          alt_relative: 28.5,
          alt_msl: 60.0,
          lat: 14.042,
          lon: 80.049,
          home_lat: 14.041,
          home_lon: 80.048,
          groundspeed: 7.4,
          roll: 2,
          pitch: -1,
          yaw: 120,
          battery_voltage: 10.6,
          battery_remaining: 14,
          fix_type: 3,
          satellites: 11,
          ekf_healthy: true,
          vibe_x: 12,
          vibe_y: 14,
          vibe_z: 68,
          motor_outputs: [1520, 1510, 1530, 1500, 0, 0, 0, 0],
          mission_seq: 3,
          mission_reached: 2,
          sensors: {
            sensors_present: 0,
            sensors_enabled: 0,
            sensors_health: 0,
            cpu_load_pct: 32,
            battery_current_a: 12,
            drop_rate_comm_pct: 0,
            accel_x_mg: 0,
            accel_y_mg: 0,
            accel_z_mg: -1000,
            gyro_x_mrad: 0,
            gyro_y_mrad: 0,
            gyro_z_mrad: 0,
            mag_x_mgauss: 300,
            mag_y_mgauss: 0,
            mag_z_mgauss: 100,
            imu_temp_c: 40,
            press_abs_hpa: 1013,
            press_diff_hpa: 0,
            baro_temp_c: 42,
            airspeed_ms: 7.5,
            climb_ms: 0.2,
            throttle_pct: 55,
            gps_hdop: 1.0,
            gps_vdop: 1.2,
            rangefinder_m: 28.5,
            flow_x: 0,
            flow_y: 0,
            flow_quality: 0,
            ekf_vel_var: 0.01,
            ekf_pos_h_var: 0.01,
            ekf_pos_v_var: 0.01,
            ekf_compass_var: 0.01,
            vibe_clipping: [0, 0, 12],
            rc_channels: [1500, 1500, 1500, 1500, 1000, 1000, 1000, 1000],
            speed_3d_ms: 7.4,
            baro_alt_m: 28.5,
            agl_height_m: 28.5,
            fc_freemem_kb: 54,
            fc_brkval_kb: 0,
          },
        },
      ] as never,
    });

    const st = useGcsStore.getState();
    expect(st.aiHeadsUps.length).toBeGreaterThanOrEqual(2);
    expect(st.aiHealthScore).toBeLessThan(60);
    expect(st.aiReportEntries.length).toBeGreaterThanOrEqual(1);
    expect(st.aiLiveSummary).toContain("Executing AUTO mission (WP #3)");

    render(<AiAnalystView />);
    expect(screen.getByText(/AI Flight Guardian/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export Live AI Report/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Any Mid-Way Errors\?/i }));
    expect(screen.getByText(/Detected .* mid-way heads-up/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Generate Mission/i })).toBeInTheDocument();
  });

  it("renders v1.2.0 Calibration Wizards, STATUSTEXT console, and Multi-Series Telemetry Plot", async () => {
    render(<SetupCalibrationView />);
    expect(screen.getByRole("button", { name: /Calibrate Radio Sticks/i })).toBeInTheDocument();
    expect(screen.getByText(/Stick Mode/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Calibrate Accelerometer/i }));
    expect(screen.getByText(/6-Axis Accel Wizard · Step 1\/6/i)).toBeInTheDocument();

    cleanup();
    render(<InspectionDrawer />);
    expect(screen.getByText(/FC Messages \/ Pre-Arm \(STATUSTEXT\)/i)).toBeInTheDocument();

    cleanup();
    render(<SensorsView />);
    expect(screen.getByText(/Live Multi-Series Telemetry & PID Tuning Plot/i)).toBeInTheDocument();
  });
});
