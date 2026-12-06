import { create } from "zustand";
import {
  api,
  type AlertRaisedPayload,
  type ConfigManifest,
  type FeasibilityResult,
  type MissionCard,
  type NfzZone,
  type OperatorIntent,
  type TelemetryAlert,
  type TelemetrySnapshot,
  type Vehicle,
  type VehicleTelemetry,
  type Waypoint,
} from "../lib/ipc";

export type WorkspaceTab = "tactical" | "parameters" | "replay" | "setup";
export type MapTool = "select" | "waypoint" | "survey" | "fly_here" | "measure";
export type BasemapMode = "dark" | "offline" | "satellite" | "grid";

export interface TelemetryHistoryPoint {
  alt: number;
  bat: number;
  vibe: number;
}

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
      mission_seq: 0,
      mission_reached: 0,
    },
  },
];

interface GcsState {
  activeTab: WorkspaceTab;
  mapTool: MapTool;
  basemapMode: BasemapMode;
  dbVehicles: Vehicle[];
  dbLoaded: boolean;
  mockVehicles: MockVehicleMarker[];
  liveVehicles: VehicleTelemetry[];
  missions: MissionCard[];
  selectedCardIds: string[];
  activeMissionId: string | null;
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
  emconActive: boolean;
  configManifest: ConfigManifest | null;
  criticalAlerts: AlertRaisedPayload[];
  warningToasts: AlertRaisedPayload[];
  nfzZones: NfzZone[];
  vehicleTrails: Record<number, [number, number][]>;
  telemetryHistory: Record<number, TelemetryHistoryPoint[]>;
  defaultAltitudeM: number;
  missionUploadProgress: {
    uploading: boolean;
    systemId: number | null;
    missionId: string | null;
    current: number;
    total: number;
    uploadedMissionId: string | null;
    error: string | null;
  };
  setActiveTab: (tab: WorkspaceTab) => void;
  setMapTool: (tool: MapTool) => void;
  setBasemapMode: (mode: BasemapMode) => void;
  setActiveMissionId: (id: string | null) => void;
  setDefaultAltitudeM: (alt: number) => void;
  initFromBackend: () => Promise<void>;
  selectVehicle: (id: number) => void;
  setDrawerOpen: (open: boolean) => void;
  setConnectionModalOpen: (open: boolean) => void;
  connectLink: (linkType: string, address: string) => Promise<void>;
  disconnectLink: (address?: string) => Promise<void>;
  toggleCardSelection: (id: string) => void;
  clearCardSelection: () => void;
  createMission: (name: string, assignedVehicleId: number) => Promise<void>;
  deleteMission: (id: string) => Promise<void>;
  addWaypointToActiveMission: (lat: number, lon: number) => Promise<void>;
  generateSurveyGridAt: (centerLat: number, centerLon: number) => Promise<void>;
  clearMissionWaypoints: (missionId: string) => Promise<void>;
  uploadMissionToVehicle: (systemId: number, missionId: string) => Promise<void>;
  downloadMissionFromVehicle: (systemId: number, missionId: string) => Promise<void>;
  setMissionUploadProgress: (progress: { systemId: number; current: number; total: number }) => void;
  executeMissionIntent: (intent: OperatorIntent) => Promise<void>;
  forceExecutePending: () => Promise<void>;
  cancelConsequence: () => void;
  setRtlPreviewActive: (active: boolean) => void;
  toggleEmcon: () => Promise<void>;
  generateConfigBaseline: (systemId?: number) => Promise<ConfigManifest>;
  armWithFeasibilityCheck: () => Promise<void>;
  pushRaisedAlert: (alert: AlertRaisedPayload) => void;
  dismissCriticalAlert: (id: string) => void;
  dismissWarningToast: (id: string) => void;
  applyTelemetrySnapshot: (snapshot: TelemetrySnapshot) => void;
  tickDemoMode: (tSec: number) => void;
}

export const useGcsStore = create<GcsState>((set, get) => ({
  activeTab: "tactical",
  mapTool: "select",
  basemapMode: "dark",
  dbVehicles: [],
  dbLoaded: false,
  mockVehicles: INITIAL_MOCK_MARKERS,
  liveVehicles: [],
  missions: [],
  selectedCardIds: [],
  activeMissionId: null,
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
  emconActive: false,
  configManifest: null,
  criticalAlerts: [],
  warningToasts: [],
  nfzZones: [],
  vehicleTrails: {},
  telemetryHistory: {},
  defaultAltitudeM: 30,
  missionUploadProgress: {
    uploading: false,
    systemId: null,
    missionId: null,
    current: 0,
    total: 0,
    uploadedMissionId: null,
    error: null,
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  setMapTool: (tool) => set({ mapTool: tool }),
  setBasemapMode: (mode) => set({ basemapMode: mode }),
  setActiveMissionId: (id) => set({ activeMissionId: id }),
  setDefaultAltitudeM: (alt) => set({ defaultAltitudeM: Math.max(5, Math.min(400, alt)) }),

  initFromBackend: async () => {
    try {
      const [vehicles, loadedMissions, emcon, manifest, zones] = await Promise.all([
        api.getVehicles(),
        api.loadMissions(),
        api.getEmconStatus(),
        api.getManifest(),
        api.getNfzZones(),
      ]);
      set({
        dbVehicles: vehicles,
        missions: loadedMissions,
        activeMissionId: loadedMissions[0]?.id ?? null,
        emconActive: emcon,
        configManifest: manifest,
        nfzZones: zones,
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
        connectionLabel: next.length > 1 ? `${next.length} LINKS` : address,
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
          next.length === 0 ? "OFFLINE" : next.length === 1 ? next[0] : `${next.length} LINKS`,
        linkQuality: next.length === 0 ? 0 : state.linkQuality,
      };
    });
  },

  toggleCardSelection: (id) =>
    set((state) => {
      const exists = state.selectedCardIds.includes(id);
      return {
        activeMissionId: id,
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
    set((state) => ({
      missions: [mission, ...state.missions],
      activeMissionId: mission.id,
    }));
  },

  deleteMission: async (id) => {
    await api.deleteMission(id);
    set((state) => {
      const next = state.missions.filter((m) => m.id !== id);
      return {
        missions: next,
        selectedCardIds: state.selectedCardIds.filter((c) => c !== id),
        activeMissionId: state.activeMissionId === id ? (next[0]?.id ?? null) : state.activeMissionId,
      };
    });
  },

  addWaypointToActiveMission: async (lat, lon) => {
    let target = get().missions.find((m) => m.id === get().activeMissionId);
    if (!target) {
      await get().createMission(`Flight Plan #${get().missions.length + 1}`, get().selectedVehicleId);
      target = get().missions[0];
    }
    if (!target) return;

    const nextWp: Waypoint = {
      seq: target.waypoints.length,
      lat,
      lon,
      alt_relative: get().defaultAltitudeM,
      speed_ms: 8,
      loiter_sec: 0,
    };
    const updated: MissionCard = {
      ...target,
      waypoints: [...target.waypoints, nextWp],
    };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
    }));
  },

  generateSurveyGridAt: async (centerLat, centerLon) => {
    let target = get().missions.find((m) => m.id === get().activeMissionId);
    if (!target) {
      await get().createMission(`Survey Grid #${get().missions.length + 1}`, get().selectedVehicleId);
      target = get().missions[0];
    }
    if (!target) return;

    const dLat = 0.0008; // ~90m
    const dLon = 0.001; // ~90m
    const alt = get().defaultAltitudeM;
    const gridOffsets: [number, number][] = [
      [-dLat, -dLon],
      [-dLat, dLon],
      [0, dLon],
      [0, -dLon],
      [dLat, -dLon],
      [dLat, dLon],
    ];
    const wps: Waypoint[] = gridOffsets.map(([la, lo], idx) => ({
      seq: idx,
      lat: centerLat + la,
      lon: centerLon + lo,
      alt_relative: alt,
      speed_ms: 8,
      loiter_sec: 0,
    }));
    const updated: MissionCard = { ...target, task: "Survey", waypoints: wps };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
    }));
  },

  clearMissionWaypoints: async (missionId) => {
    const target = get().missions.find((m) => m.id === missionId);
    if (!target) return;
    const updated: MissionCard = { ...target, waypoints: [] };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
    }));
  },

  setMissionUploadProgress: (progress) =>
    set((state) => ({
      missionUploadProgress: {
        ...state.missionUploadProgress,
        systemId: progress.systemId,
        current: progress.current,
        total: progress.total,
      },
    })),

  uploadMissionToVehicle: async (systemId, missionId) => {
    const target = get().missions.find((m) => m.id === missionId);
    if (!target || target.waypoints.length === 0) {
      throw new Error("Add at least 1 waypoint before uploading.");
    }
    set({
      missionUploadProgress: {
        uploading: true,
        systemId,
        missionId,
        current: 0,
        total: target.waypoints.length + 3,
        uploadedMissionId: null,
        error: null,
      },
    });
    try {
      await api.uploadMission(systemId, target.waypoints);
      set((state) => ({
        missionUploadProgress: {
          ...state.missionUploadProgress,
          uploading: false,
          uploadedMissionId: missionId,
          error: null,
        },
      }));
    } catch (e) {
      set((state) => ({
        missionUploadProgress: {
          ...state.missionUploadProgress,
          uploading: false,
          error: String(e),
        },
      }));
      throw e;
    }
  },

  downloadMissionFromVehicle: async (systemId, missionId) => {
    const waypoints = await api.downloadMission(systemId);
    const target = get().missions.find((m) => m.id === missionId);
    if (!target) return;
    const updated: MissionCard = { ...target, waypoints };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
    }));
  },

  executeMissionIntent: async (intent) => {
    const cardIds = get().selectedCardIds;
    if (cardIds.length === 0) return;
    if (intent === "ReturnToLaunch") {
      set({ rtlPreviewActive: true });
    }
    const result = await api.executeIntent(intent, cardIds);
    if (!result.feasible) {
      set({ pendingConsequence: { result, cardIds } });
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

  cancelConsequence: () => set({ pendingConsequence: null, rtlPreviewActive: false }),
  setRtlPreviewActive: (active) => set({ rtlPreviewActive: active }),

  toggleEmcon: async () => {
    const next = !get().emconActive;
    const confirmed = await api.toggleEmcon(next);
    set({ emconActive: confirmed });
  },

  generateConfigBaseline: async (systemId) => {
    const manifest = await api.generateCurrentManifest(systemId);
    set({ configManifest: manifest });
    return manifest;
  },

  armWithFeasibilityCheck: async () => {
    const result = await api.executeIntent("Arm", []);
    if (!result.feasible) {
      set({ pendingConsequence: { result, cardIds: [] } });
    }
  },

  pushRaisedAlert: (alert) => {
    if (alert.severity === "Critical") {
      set((state) => ({
        criticalAlerts: [
          alert,
          ...state.criticalAlerts.filter((a) => a.message !== alert.message),
        ].slice(0, 5),
      }));
    } else if (alert.severity === "Warning") {
      set((state) => ({
        warningToasts: [
          alert,
          ...state.warningToasts.filter((a) => a.message !== alert.message),
        ].slice(0, 4),
      }));
      window.setTimeout(() => {
        get().dismissWarningToast(alert.id);
      }, 6000);
    }
  },

  dismissCriticalAlert: (id) =>
    set((state) => ({
      criticalAlerts: state.criticalAlerts.filter((a) => a.id !== id),
    })),

  dismissWarningToast: (id) =>
    set((state) => ({
      warningToasts: state.warningToasts.filter((a) => a.id !== id),
    })),

  applyTelemetrySnapshot: (snapshot) =>
    set((state) => {
      const nextTrails = { ...state.vehicleTrails };
      const nextHistory = { ...state.telemetryHistory };

      for (const v of snapshot.vehicles) {
        if (v.lat !== 0 && v.lon !== 0) {
          const prev = nextTrails[v.id] ?? [];
          const last = prev[prev.length - 1];
          if (!last || Math.abs(last[0] - v.lon) > 1e-6 || Math.abs(last[1] - v.lat) > 1e-6) {
            nextTrails[v.id] = [...prev.slice(-119), [v.lon, v.lat]];
          }
        }
        const hPrev = nextHistory[v.id] ?? [];
        const vibeMag = Math.hypot(v.vibe_x, v.vibe_y, v.vibe_z);
        nextHistory[v.id] = [
          ...hPrev.slice(-59),
          { alt: v.alt_relative, bat: v.battery_voltage, vibe: vibeMag },
        ];
      }

      const nextMissions = state.missions.map((m) => {
        if (m.waypoints.length === 0) return m;
        const assigned = snapshot.vehicles.find((v) =>
          m.assigned_vehicles.includes(v.id)
        );
        if (!assigned) return m;
        const reachedWp = Math.max(0, assigned.mission_reached - 1);
        if (reachedWp === 0 && assigned.mission_seq <= 1) return m;
        const effective = Math.max(
          reachedWp,
          assigned.mission_seq > 2 ? assigned.mission_seq - 2 : 0
        );
        const pct = Math.min(
          100,
          Math.round((effective / m.waypoints.length) * 100)
        );
        if (pct === m.completion_percent) return m;
        return { ...m, completion_percent: pct };
      });

      return {
        lastTelemetry: snapshot,
        liveVehicles: snapshot.vehicles,
        missions: nextMissions,
        linkQuality: snapshot.link_quality,
        activeAlerts: snapshot.active_alerts,
        vehicleTrails: nextTrails,
        telemetryHistory: nextHistory,
        selectedVehicleId:
          snapshot.vehicles.length > 0 &&
          !snapshot.vehicles.some((v) => v.id === state.selectedVehicleId)
            ? snapshot.vehicles[0].id
            : state.selectedVehicleId,
      };
    }),

  tickDemoMode: (tSec) =>
    set((state) => {
      if (state.connected || state.liveVehicles.length > 0) return state;

      const baseLat = 37.6218;
      const baseLon = -122.3785;
      const omega = 0.22;
      const angle = tSec * omega;
      const radius = 0.0018;
      const lat = baseLat + Math.sin(angle) * radius;
      const lon = baseLon + Math.cos(angle) * radius * 1.25;
      const yaw = (((-angle * 180) / Math.PI) % 360 + 360) % 360;
      const roll = Math.sin(tSec * 0.9) * 14.5;
      const pitch = Math.cos(tSec * 0.7) * 4.2;
      const altRel = 42.0 + Math.sin(tSec * 0.6) * 3.5;
      const groundspeed = 11.4 + Math.cos(tSec * 0.8) * 1.4;
      const vibe = 0.12 + Math.abs(Math.sin(tSec * 2.1)) * 0.06;
      const pwmBase = 1520;
      const motorOutputs: [number, number, number, number, number, number, number, number] = [
        Math.round(pwmBase + Math.sin(tSec * 3.1) * 45),
        Math.round(pwmBase + Math.cos(tSec * 2.7) * 45),
        Math.round(pwmBase - Math.sin(tSec * 3.1) * 40),
        Math.round(pwmBase - Math.cos(tSec * 2.7) * 40),
        0,
        0,
        0,
        0,
      ];

      const demoTelemetry: VehicleTelemetry = {
        ...state.mockVehicles[0].telemetry,
        lat,
        lon,
        home_lat: baseLat,
        home_lon: baseLon,
        alt_msl: altRel + 12,
        alt_relative: altRel,
        roll,
        pitch,
        yaw,
        groundspeed,
        battery_voltage: 15.6,
        battery_remaining: 87,
        satellites: 14,
        fix_type: 3,
        flight_mode: "AUTO (DEMO)",
        armed: true,
        motor_outputs: motorOutputs,
        ekf_healthy: true,
        vibe_x: vibe,
        vibe_y: vibe * 0.8,
        vibe_z: vibe * 0.6,
      };

      const prevTrail = state.vehicleTrails[1] ?? [];
      const lastPt = prevTrail[prevTrail.length - 1];
      const nextTrail =
        !lastPt || Math.abs(lastPt[0] - lon) > 1e-6 || Math.abs(lastPt[1] - lat) > 1e-6
          ? [...prevTrail.slice(-119), [lon, lat] as [number, number]]
          : prevTrail;

      const prevHist = state.telemetryHistory[1] ?? [];
      const nextHist = [
        ...prevHist.slice(-59),
        { alt: altRel, bat: 15.6, vibe },
      ];

      return {
        mockVehicles: state.mockVehicles.map((mv, idx) =>
          idx === 0 ? { ...mv, telemetry: demoTelemetry } : mv
        ),
        vehicleTrails: { ...state.vehicleTrails, 1: nextTrail },
        telemetryHistory: { ...state.telemetryHistory, 1: nextHist },
      };
    }),
}));
