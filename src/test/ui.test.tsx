import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TopRibbon } from "../components/TopRibbon";
import { MissionRail } from "../components/MissionRail";
import { InspectionDrawer } from "../components/InspectionDrawer";
import { SituationMap } from "../components/SituationMap";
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
    expect(screen.getByText(/LINK 0 Hz/i)).toBeInTheDocument();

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

  it("renders InspectionDrawer with PFD HUD, 6 telemetry readouts, Flight Mode selector, and Gimbal slider", () => {
    render(<InspectionDrawer />);
    expect(screen.getByText(/PFD HUD/i)).toBeInTheDocument();
    expect(screen.getByText("ALT (REL)")).toBeInTheDocument();
    expect(screen.getByText("GND SPD")).toBeInTheDocument();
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
      "Set GCS",
      "My Location",
      "Drone",
      "Follow Me",
      "Sync→Drone",
      "GO",
      "3D",
    ]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Draw Mission" }));
    expect(useGcsStore.getState().mapTool).toBe("waypoint");

    fireEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(useGcsStore.getState().basemapMode).toBe("dark");
  });
});
