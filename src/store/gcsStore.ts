import { create } from "zustand";
import {
  api,
  type MissionCard,
  type TelemetryAlert,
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
      alt_msl: 0,
      alt_relative: 0,
      roll: 0,
      pitch: 0,
      yaw: 0,
      groundspeed: 0,
      battery_voltage: 0,
      battery_remaining: 0,
      satellites: 0,
      fix_type: 0,
      flight_mode: "DISCONNECTED",
      armed: false,
      motor_outputs: [0, 0, 0, 0, 0, 0, 0, 0],
      ekf_healthy: true,
      vibe_x: 0,
      vibe_y: 0,
      vibe_z: 0,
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
  liveVehicles: VehicleTelemetry[];
  mockMissions: MissionCard[];
  selectedVehicleId: number;
  drawerOpen: boolean;
  connectionModalOpen: boolean;
  connected: boolean;
  connectionLabel: string;
  linkQuality: number;
  activeAlerts: TelemetryAlert[];
  lastTelemetry: TelemetrySnapshot | null;
  initFromBackend: () => Promise<void>;
  selectVehicle: (id: number) => void;
  setDrawerOpen: (open: boolean) => void;
  setConnectionModalOpen: (open: boolean) => void;
  connectLink: (linkType: string, address: string) => Promise<void>;
  disconnectLink: () => Promise<void>;
  createMockMission: () => void;
  applyTelemetrySnapshot: (snapshot: TelemetrySnapshot) => void;
}

export const useGcsStore = create<GcsState>((set, get) => ({
  dbVehicles: [],
  dbLoaded: false,
  mockVehicles: INITIAL_MOCK_MARKERS,
  liveVehicles: [],
  mockMissions: INITIAL_MOCK_MISSIONS,
  selectedVehicleId: 1,
  drawerOpen: true,
  connectionModalOpen: false,
  connected: false,
  connectionLabel: "OFFLINE",
  linkQuality: 0,
  activeAlerts: [],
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

  setConnectionModalOpen: (open) => set({ connectionModalOpen: open }),

  connectLink: async (linkType, address) => {
    await api.startMavlinkConnection(linkType, address);
    set({
      connected: true,
      connectionLabel: `${linkType.toUpperCase()} ${address}`,
      connectionModalOpen: false,
    });
  },

  disconnectLink: async () => {
    await api.stopMavlinkConnection();
    set({
      connected: false,
      connectionLabel: "OFFLINE",
      linkQuality: 0,
    });
  },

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
    set((state) => ({
      lastTelemetry: snapshot,
      liveVehicles: snapshot.vehicles,
      linkQuality: snapshot.link_quality,
      activeAlerts: snapshot.active_alerts,
      selectedVehicleId:
        snapshot.vehicles.length > 0 &&
        !snapshot.vehicles.some((v) => v.id === state.selectedVehicleId)
          ? snapshot.vehicles[0].id
          : state.selectedVehicleId,
    })),
}));
