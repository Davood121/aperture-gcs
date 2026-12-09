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
  });

  it("renders LicenseModal v1.0.0 and activates evaluation key", () => {
    render(<LicenseModal open={true} onClose={() => {}} />);
    expect(screen.getByText(/Aperture GCS PRO · v1\.0\.0/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Activate Evaluation Key/i }));
    expect(screen.getByText(/LICENSED PRO/i)).toBeInTheDocument();
  });
});
