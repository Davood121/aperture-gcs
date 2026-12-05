import { create } from "zustand";
import {
  api,
  type MissionCard,
  type TelemetrySnapshot,
  type Vehicle,
  type VehicleTelemetry,
} from "../lib/ipc";

export interface MockVehicleMarker {
  id: number;
  callsign: string;
  role: string;
  telemetry: VehicleTelemetry;
}

const INITIAL_MOCK_MARKERS: MockVehicleMarker[] = [
  {
    id: 1,
    callsign: "APER-01",
    role: "Scout",
    telemetry: {
      id: 1,
      lat: 37.6213,
      lon: -122.379,
      alt_msl: 142.5,
      alt_relative: 68.2,
      roll: -4.2,
      pitch: 2.8,
      yaw: 48,
      groundspeed: 14.6,
      battery_voltage: 23.4,
      battery_remaining: 84,
      satellites: 18,
      fix_type: 3,
      flight_mode: "AUTO",
      armed: true,
      motor_outputs: [1520, 1540, 1510, 1535, 0, 0, 0, 0],
      ekf_healthy: true,
      vibe_x: 1.2,
      vibe_y: 1.4,
      vibe_z: 2.1,
    },
  },
  {
    id: 2,
    callsign: "APER-02",
    role: "Mapper",
    telemetry: {
      id: 2,
      lat: 37.6258,
      lon: -122.3712,
      alt_msl: 165.0,
      alt_relative: 90.7,
      roll: 1.5,
      pitch: -1.1,
      yaw: 132,
      groundspeed: 11.2,
      battery_voltage: 22.8,
      battery_remaining: 76,
      satellites: 16,
      fix_type: 3,
      flight_mode: "GUIDED",
      armed: true,
      motor_outputs: [1480, 1495, 1475, 1490, 0, 0, 0, 0],
      ekf_healthy: true,
      vibe_x: 0.9,
      vibe_y: 1.1,
      vibe_z: 1.8,
    },
  },
  {
    id: 3,
    callsign: "APER-03",
    role: "Relay",
    telemetry: {
      id: 3,
      lat: 37.6182,
      lon: -122.3854,
      alt_msl: 190.4,
      alt_relative: 116.1,
      roll: 0.4,
      pitch: 0.7,
      yaw: 275,
      groundspeed: 4.8,
      battery_voltage: 24.1,
      battery_remaining: 91,
      satellites: 19,
      fix_type: 3,
      flight_mode: "LOITER",
      armed: true,
      motor_outputs: [1410, 1415, 1408, 1412, 1390, 1395, 0, 0],
      ekf_healthy: true,
      vibe_x: 0.7,
      vibe_y: 0.8,
      vibe_z: 1.3,
    },
  },
];

const INITIAL_MOCK_MISSIONS: MissionCard[] = [
  {
    id: "m-101",
    name: "Perimeter Recon Alpha",
    assigned_vehicles: [1],
    task: "Survey",
    waypoints: [],
    completion_percent: 68,
    constraints: {
      min_battery_reserve: 25,
      max_link_latency_ms: 180,
      airspace_authorization: "CLASS-G-CLEAR",
      geofence_id: null,
    },
  },
  {
    id: "m-102",
    name: "Thermal Grid Sweep",
    assigned_vehicles: [2],
    task: "Inspect",
    waypoints: [],
    completion_percent: 42,
    constraints: {
      min_battery_reserve: 20,
      max_link_latency_ms: 200,
      airspace_authorization: "LAANC-400FT",
      geofence_id: null,
    },
  },
  {
    id: "m-103",
    name: "Comms Relay Orbit",
    assigned_vehicles: [3],
    task: "Relay",
    waypoints: [],
    completion_percent: 91,
    constraints: {
      min_battery_reserve: 30,
      max_link_latency_ms: 120,
      airspace_authorization: "CLASS-G-CLEAR",
      geofence_id: null,
    },
  },
];

interface GcsState {
  dbVehicles: Vehicle[];
  dbLoaded: boolean;
  mockVehicles: MockVehicleMarker[];
  mockMissions: MissionCard[];
  selectedVehicleId: number;
  drawerOpen: boolean;
  linkQuality: number;
  alertsCount: number;
  lastTelemetry: TelemetrySnapshot | null;
  initFromBackend: () => Promise<void>;
  selectVehicle: (id: number) => void;
  setDrawerOpen: (open: boolean) => void;
  createMockMission: () => void;
  applyTelemetrySnapshot: (snapshot: TelemetrySnapshot) => void;
}

export const useGcsStore = create<GcsState>((set, get) => ({
  dbVehicles: [],
  dbLoaded: false,
  mockVehicles: INITIAL_MOCK_MARKERS,
  mockMissions: INITIAL_MOCK_MISSIONS,
  selectedVehicleId: 1,
  drawerOpen: true,
  linkQuality: 96,
  alertsCount: 0,
  lastTelemetry: null,

  initFromBackend: async () => {
    try {
      const vehicles = await api.getVehicles();
      set({ dbVehicles: vehicles, dbLoaded: true });
    } catch (err) {
      console.error("Failed to load vehicles from backend:", err);
      set({ dbLoaded: true });
    }
  },

  selectVehicle: (id) => set({ selectedVehicleId: id, drawerOpen: true }),

  setDrawerOpen: (open) => set({ drawerOpen: open }),

  createMockMission: () => {
    const count = get().mockMissions.length + 1;
    const nextMission: MissionCard = {
      id: `m-${100 + count}`,
      name: `Sector Patrol #${count}`,
      assigned_vehicles: [((count - 1) % 3) + 1],
      task: "Patrol",
      waypoints: [],
      completion_percent: 0,
      constraints: {
        min_battery_reserve: 20,
        max_link_latency_ms: 250,
        airspace_authorization: "PENDING",
        geofence_id: null,
      },
    };
    set((state) => ({ mockMissions: [...state.mockMissions, nextMission] }));
  },

  applyTelemetrySnapshot: (snapshot) =>
    set({
      lastTelemetry: snapshot,
      linkQuality: snapshot.link_quality,
      alertsCount: snapshot.active_alerts.length,
    }),
}));
