import { create } from "zustand";
import {
  api,
  type FeasibilityResult,
  type MissionCard,
  type OperatorIntent,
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
      home_lat: 37.62,
      home_lon: -122.38,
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

interface GcsState {
  dbVehicles: Vehicle[];
  dbLoaded: boolean;
  mockVehicles: MockVehicleMarker[];
  liveVehicles: VehicleTelemetry[];
  missions: MissionCard[];
  selectedCardIds: string[];
  selectedVehicleId: number;
  drawerOpen: boolean;
  connectionModalOpen: boolean;
  activeConnections: string[];
  connected: boolean;
  connectionLabel: string;
  linkQuality: number;
  activeAlerts: TelemetryAlert[];
  lastTelemetry: TelemetrySnapshot | null;
  pendingConsequence: {
    result: FeasibilityResult;
    cardIds: string[];
  } | null;
  rtlPreviewActive: boolean;
  initFromBackend: () => Promise<void>;
  selectVehicle: (id: number) => void;
  setDrawerOpen: (open: boolean) => void;
  setConnectionModalOpen: (open: boolean) => void;
  connectLink: (linkType: string, address: string) => Promise<void>;
  disconnectLink: (address?: string) => Promise<void>;
  toggleCardSelection: (id: string) => void;
  clearCardSelection: () => void;
  createMission: (name: string, assignedVehicleId: number) => Promise<void>;
  executeMissionIntent: (intent: OperatorIntent) => Promise<void>;
  forceExecutePending: () => Promise<void>;
  cancelConsequence: () => void;
  setRtlPreviewActive: (active: boolean) => void;
  applyTelemetrySnapshot: (snapshot: TelemetrySnapshot) => void;
}

export const useGcsStore = create<GcsState>((set, get) => ({
  dbVehicles: [],
  dbLoaded: false,
  mockVehicles: INITIAL_MOCK_MARKERS,
  liveVehicles: [],
  missions: [],
  selectedCardIds: [],
  selectedVehicleId: 1,
  drawerOpen: true,
  connectionModalOpen: false,
  activeConnections: [],
  connected: false,
  connectionLabel: "OFFLINE",
  linkQuality: 0,
  activeAlerts: [],
  lastTelemetry: null,
  pendingConsequence: null,
  rtlPreviewActive: false,

  initFromBackend: async () => {
    try {
      const [vehicles, loadedMissions] = await Promise.all([
        api.getVehicles(),
        api.loadMissions(),
      ]);
      set({
        dbVehicles: vehicles,
        missions: loadedMissions,
        dbLoaded: true,
      });
    } catch (err) {
      console.error("Failed to load backend state:", err);
      set({ dbLoaded: true });
    }
  },

  selectVehicle: (id) => set({ selectedVehicleId: id, drawerOpen: true }),

  setDrawerOpen: (open) => set({ drawerOpen: open }),

  setConnectionModalOpen: (open) => set({ connectionModalOpen: open }),

  connectLink: async (linkType, address) => {
    await api.startMavlinkConnection(linkType, address);
    set((state) => {
      const next = state.activeConnections.includes(address)
        ? state.activeConnections
        : [...state.activeConnections, address];
      return {
        activeConnections: next,
        connected: next.length > 0,
        connectionLabel:
          next.length > 1 ? `${next.length} LINKS` : address,
        connectionModalOpen: false,
      };
    });
  },

  disconnectLink: async (address) => {
    await api.stopMavlinkConnection(address);
    set((state) => {
      const next = address
        ? state.activeConnections.filter((c) => c !== address)
        : [];
      return {
        activeConnections: next,
        connected: next.length > 0,
        connectionLabel:
          next.length === 0
            ? "OFFLINE"
            : next.length === 1
              ? next[0]
              : `${next.length} LINKS`,
        linkQuality: next.length === 0 ? 0 : state.linkQuality,
      };
    });
  },

  toggleCardSelection: (id) =>
    set((state) => {
      const exists = state.selectedCardIds.includes(id);
      return {
        selectedCardIds: exists
          ? state.selectedCardIds.filter((c) => c !== id)
          : [...state.selectedCardIds, id],
      };
    }),

  clearCardSelection: () => set({ selectedCardIds: [], rtlPreviewActive: false }),

  createMission: async (name, assignedVehicleId) => {
    const mission: MissionCard = {
      id: crypto.randomUUID(),
      name: name.trim() || `Mission SYSID ${assignedVehicleId}`,
      assigned_vehicles: [assignedVehicleId],
      task: "Survey",
      waypoints: [],
      completion_percent: 0,
      constraints: {
        min_battery_reserve: 20,
        max_link_latency_ms: 500,
        airspace_authorization: "APPROVED",
        geofence_id: null,
      },
    };
    await api.saveMission(mission);
    set((state) => ({ missions: [mission, ...state.missions] }));
  },

  executeMissionIntent: async (intent) => {
    const cardIds = get().selectedCardIds;
    if (cardIds.length === 0) return;

    if (intent === "ReturnToLaunch") {
      set({ rtlPreviewActive: true });
    }

    const result = await api.executeIntent(intent, cardIds);
    if (!result.feasible) {
      set({
        pendingConsequence: { result, cardIds },
      });
    } else {
      set({
        pendingConsequence: null,
        rtlPreviewActive: intent === "ReturnToLaunch",
      });
    }
  },

  forceExecutePending: async () => {
    const pending = get().pendingConsequence;
    if (!pending) return;
    await api.forceExecuteIntent(pending.result.intent, pending.cardIds);
    set({
      pendingConsequence: null,
      rtlPreviewActive: pending.result.intent === "ReturnToLaunch",
    });
  },

  cancelConsequence: () =>
    set({
      pendingConsequence: null,
      rtlPreviewActive: false,
    }),

  setRtlPreviewActive: (active) => set({ rtlPreviewActive: active }),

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
