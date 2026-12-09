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
import {
  analyzeVehicleTelemetry,
  formatIstNow,
  type AiHeadsUp,
  type AiReportEntry,
} from "../lib/aiFlightAnalyst";

export type WorkspaceTab = "tactical" | "sensors" | "ai" | "parameters" | "replay" | "setup";
export type MapTool = "select" | "waypoint" | "survey" | "fly_here" | "measure" | "set_gcs" | "geofence";
export type BasemapMode = "hybrid" | "dark" | "satellite" | "offline" | "grid";
export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "timed_out";

export interface TelemetryHistoryPoint {
  alt: number;
  bat: number;
  vibe: number;
}

export function speakCallout(text: string, enabled: boolean) {
  if (!enabled) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors in restricted environments
  }
}

interface GcsState {
  activeTab: WorkspaceTab;
  mapTool: MapTool;
  basemapMode: BasemapMode;
  dbVehicles: Vehicle[];
  dbLoaded: boolean;
  liveVehicles: VehicleTelemetry[];
  missions: MissionCard[];
  selectedCardIds: string[];
  activeMissionId: string | null;
  selectedVehicleId: number;
  drawerOpen: boolean;
  connectionModalOpen: boolean;
  activeConnections: string[];
  connected: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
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
  selectedWaypointSeq: number | null;
  geofencePoints: [number, number][];
  aiDetectionLog: { timestamp: string; label: string; confidence: number }[];
  voiceEnabled: boolean;
  surveySpacingM: number;
  surveyAngleDeg: number;
  surveySpeedMs: number;
  aiMonitoring: boolean;
  aiLiveSummary: string;
  aiHealthScore: number;
  aiHeadsUps: AiHeadsUp[];
  aiReportEntries: AiReportEntry[];
  aiLastEvalMs: number;
  aiLastCodeMs: Record<string, number>;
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
  toggleVoice: () => void;
  toggleAiMonitoring: () => void;
  clearAiReport: () => void;
  saveGeneratedMission: (name: string, task: "Survey", waypoints: Waypoint[]) => Promise<void>;
  setSurveyConfig: (cfg: { spacingM?: number; angleDeg?: number; speedMs?: number }) => void;
  importWplMission: (name: string, text: string) => Promise<void>;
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
  updateWaypointInActiveMission: (seq: number, patch: Partial<Waypoint>) => Promise<void>;
  removeWaypointFromActiveMission: (seq: number) => Promise<void>;
  setSelectedWaypointSeq: (seq: number | null) => void;
  addGeofencePoint: (lat: number, lon: number) => void;
  clearGeofencePoints: () => void;
  appendAiDetections: (dets: { class: string; confidence: number }[]) => void;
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
}

export const useGcsStore = create<GcsState>((set, get) => ({
  activeTab: "tactical",
  mapTool: "select",
  basemapMode: "hybrid",
  dbVehicles: [],
  dbLoaded: false,
  liveVehicles: [],
  missions: [],
  selectedCardIds: [],
  activeMissionId: null,
  selectedVehicleId: 1,
  drawerOpen: true,
  connectionModalOpen: false,
  activeConnections: [],
  connected: false,
  connectionStatus: "disconnected",
  connectionError: null,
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
  selectedWaypointSeq: null,
  geofencePoints: [],
  aiDetectionLog: [],
  voiceEnabled: false,
  surveySpacingM: 35,
  surveyAngleDeg: 0,
  surveySpeedMs: 8,
  aiMonitoring: true,
  aiLiveSummary: "Waiting for telemetry link...",
  aiHealthScore: 100,
  aiHeadsUps: [],
  aiReportEntries: [],
  aiLastEvalMs: 0,
  aiLastCodeMs: {},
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
  toggleVoice: () =>
    set((state) => {
      const next = !state.voiceEnabled;
      if (next) speakCallout("Voice callouts enabled", true);
      return { voiceEnabled: next };
    }),
  toggleAiMonitoring: () =>
    set((state) => ({ aiMonitoring: !state.aiMonitoring })),
  clearAiReport: () =>
    set({ aiHeadsUps: [], aiReportEntries: [], aiLastCodeMs: {} }),
  saveGeneratedMission: async (name, task, waypoints) => {
    const mission: MissionCard = {
      id: crypto.randomUUID(),
      name,
      assigned_vehicles: [get().selectedVehicleId],
      task,
      waypoints,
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
  setSurveyConfig: (cfg) =>
    set((state) => ({
      surveySpacingM:
        cfg.spacingM !== undefined ? Math.max(5, Math.min(300, cfg.spacingM)) : state.surveySpacingM,
      surveyAngleDeg:
        cfg.angleDeg !== undefined ? ((cfg.angleDeg % 360) + 360) % 360 : state.surveyAngleDeg,
      surveySpeedMs:
        cfg.speedMs !== undefined ? Math.max(1, Math.min(30, cfg.speedMs)) : state.surveySpeedMs,
    })),

  importWplMission: async (name, text) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("QGC WPL"));
    const parsed: { idx: number; lat: number; lon: number; alt: number; loiter: number }[] = [];
    for (const line of lines) {
      const cols = line.split(/\s+/);
      if (cols.length < 11) continue;
      const idx = Number.parseInt(cols[0], 10);
      const loiter = Number.parseFloat(cols[4]);
      const lat = Number.parseFloat(cols[8]);
      const lon = Number.parseFloat(cols[9]);
      const alt = Number.parseFloat(cols[10]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(alt)) continue;
      if (lat === 0 && lon === 0) continue;
      parsed.push({
        idx: Number.isFinite(idx) ? idx : parsed.length,
        lat,
        lon,
        alt: alt > 0 ? alt : get().defaultAltitudeM,
        loiter: Number.isFinite(loiter) && loiter > 0 ? loiter : 0,
      });
    }
    const filtered = parsed.length > 1 && parsed[0].idx === 0 ? parsed.slice(1) : parsed;
    const waypoints: Waypoint[] = filtered.map((p, seq) => ({
      seq,
      lat: p.lat,
      lon: p.lon,
      alt_relative: p.alt,
      speed_ms: get().surveySpeedMs,
      loiter_sec: p.loiter,
    }));
    const mission: MissionCard = {
      id: crypto.randomUUID(),
      name: name.trim() || `Imported WPL (${waypoints.length} WPs)`,
      assigned_vehicles: [get().selectedVehicleId],
      task: "Survey",
      waypoints,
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
    set({ connectionStatus: "connecting", connectionError: null });
    try {
      await api.startMavlinkConnection(linkType, address);
      set((state) => {
        const next = state.activeConnections.includes(address)
          ? state.activeConnections
          : [...state.activeConnections, address];
        return {
          activeConnections: next,
          connected: next.length > 0,
          connectionStatus: "connected",
          connectionError: null,
          connectionLabel: next.length > 1 ? `${next.length} LINKS` : address,
          connectionModalOpen: false,
        };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ connectionStatus: "disconnected", connectionError: message });
      throw error;
    }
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
      selectedWaypointSeq: nextWp.seq,
    }));
  },

  updateWaypointInActiveMission: async (seq, patch) => {
    const target = get().missions.find((m) => m.id === get().activeMissionId) ?? get().missions[0];
    if (!target) return;
    const updated: MissionCard = {
      ...target,
      waypoints: target.waypoints.map((w) => (w.seq === seq ? { ...w, ...patch } : w)),
    };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
    }));
  },

  removeWaypointFromActiveMission: async (seq) => {
    const target = get().missions.find((m) => m.id === get().activeMissionId) ?? get().missions[0];
    if (!target) return;
    const nextWps = target.waypoints
      .filter((w) => w.seq !== seq)
      .map((w, idx) => ({ ...w, seq: idx }));
    const updated: MissionCard = { ...target, waypoints: nextWps };
    await api.saveMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === updated.id ? updated : m)),
      selectedWaypointSeq: null,
    }));
  },

  setSelectedWaypointSeq: (seq) => set({ selectedWaypointSeq: seq }),

  addGeofencePoint: (lat, lon) =>
    set((state) => ({ geofencePoints: [...state.geofencePoints, [lat, lon]] })),

  clearGeofencePoints: () => set({ geofencePoints: [] }),

  appendAiDetections: (dets) => {
    if (dets.length === 0) return;
    const timestamp = new Date().toISOString().slice(11, 19);
    set((state) => ({
      aiDetectionLog: [
        ...dets.map((d) => ({
          timestamp,
          label: d.class,
          confidence: d.confidence,
        })),
        ...state.aiDetectionLog,
      ].slice(0, 200),
    }));
  },

  generateSurveyGridAt: async (centerLat, centerLon) => {
    let target = get().missions.find((m) => m.id === get().activeMissionId);
    if (!target) {
      await get().createMission(`Survey Grid #${get().missions.length + 1}`, get().selectedVehicleId);
      target = get().missions[0];
    }
    if (!target) return;

    const spacing = get().surveySpacingM;
    const angleRad = (get().surveyAngleDeg * Math.PI) / 180;
    const speed = get().surveySpeedMs;
    const alt = get().defaultAltitudeM;
    const halfWidthM = Math.max(60, spacing * 2);
    const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));

    const localPts: [number, number][] = [];
    const laneOffsets = [-1.5, -0.5, 0.5, 1.5];
    laneOffsets.forEach((lane, i) => {
      const yM = lane * spacing;
      if (i % 2 === 0) {
        localPts.push([-halfWidthM, yM], [halfWidthM, yM]);
      } else {
        localPts.push([halfWidthM, yM], [-halfWidthM, yM]);
      }
    });

    const wps: Waypoint[] = localPts.map(([xM, yM], idx) => {
      const eastM = xM * Math.cos(angleRad) - yM * Math.sin(angleRad);
      const northM = xM * Math.sin(angleRad) + yM * Math.cos(angleRad);
      return {
        seq: idx,
        lat: centerLat + northM / 111111,
        lon: centerLon + eastM / (111111 * cosLat),
        alt_relative: alt,
        speed_ms: speed,
        loiter_sec: 0,
      };
    });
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
      speakCallout(alert.message, get().voiceEnabled);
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
      const prevV = state.liveVehicles.find((v) => v.id === state.selectedVehicleId);
      const currV =
        snapshot.vehicles.find((v) => v.id === state.selectedVehicleId) ??
        snapshot.vehicles[0];

      if (state.voiceEnabled && prevV && currV) {
        if (prevV.armed !== currV.armed) {
          speakCallout(currV.armed ? "Vehicle armed" : "Vehicle disarmed", true);
        } else if (prevV.flight_mode !== currV.flight_mode) {
          speakCallout(`Mode ${currV.flight_mode}`, true);
        }
      }

      let nextAiSummary = state.aiLiveSummary;
      let nextAiHealth = state.aiHealthScore;
      let nextAiHeadsUps = state.aiHeadsUps;
      let nextAiReport = state.aiReportEntries;
      let nextAiLastEval = state.aiLastEvalMs;
      let nextAiCodeMs = state.aiLastCodeMs;
      let nextWarningToasts = state.warningToasts;
      let nextCriticalAlerts = state.criticalAlerts;

      if (state.aiMonitoring && currV) {
        const nowMs = Date.now();
        const analysis = analyzeVehicleTelemetry(currV, prevV);
        nextAiSummary = analysis.situationSummary;
        nextAiHealth = analysis.healthScore;

        const istNow = formatIstNow();
        if (analysis.phaseChanged || nowMs - state.aiLastEvalMs >= 10_000) {
          nextAiLastEval = nowMs;
          const entry: AiReportEntry = {
            id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
            timestampIst: istNow,
            sysId: currV.id,
            lat: currV.lat,
            lon: currV.lon,
            altM: currV.alt_relative,
            speedMs: currV.groundspeed,
            mode: currV.flight_mode,
            armed: currV.armed,
            summary: analysis.situationSummary,
            kind: analysis.phaseChanged ? "phase" : "location",
          };
          nextAiReport = [entry, ...nextAiReport].slice(0, 200);
        }

        if (analysis.headsUps.length > 0) {
          const updatedCodeMap = { ...nextAiCodeMs };
          const newAlerts: AiHeadsUp[] = [];
          for (const h of analysis.headsUps) {
            const lastSeen = updatedCodeMap[h.code] ?? 0;
            if (nowMs - lastSeen >= 20_000) {
              updatedCodeMap[h.code] = nowMs;
              const hu: AiHeadsUp = {
                ...h,
                id: `${nowMs}-${h.code}`,
                timestampIst: istNow,
              };
              newAlerts.push(hu);
            }
          }
          if (newAlerts.length > 0) {
            nextAiCodeMs = updatedCodeMap;
            nextAiHeadsUps = [...newAlerts, ...nextAiHeadsUps].slice(0, 50);
            const huReportEntries: AiReportEntry[] = newAlerts.map((h) => ({
              id: `rep-${h.id}`,
              timestampIst: h.timestampIst,
              sysId: h.sysId,
              lat: currV.lat,
              lon: currV.lon,
              altM: currV.alt_relative,
              speedMs: currV.groundspeed,
              mode: currV.flight_mode,
              armed: currV.armed,
              summary: `HEADS UP [${h.severity.toUpperCase()}]: ${h.title} — ${h.action}`,
              kind: "heads_up",
            }));
            nextAiReport = [...huReportEntries, ...nextAiReport].slice(0, 200);

            const top = newAlerts[0];
            if (state.voiceEnabled) {
              speakCallout(`Heads up. ${top.title}`, true);
            }
            const alertPayload: AlertRaisedPayload = {
              id: top.id,
              timestamp: istNow,
              severity: top.severity === "critical" ? "Critical" : "Warning",
              message: `AI HEADS UP: ${top.title} — ${top.action}`,
            };
            if (top.severity === "critical") {
              nextCriticalAlerts = [
                alertPayload,
                ...nextCriticalAlerts.filter((a) => a.message !== alertPayload.message),
              ].slice(0, 5);
            } else {
              nextWarningToasts = [
                alertPayload,
                ...nextWarningToasts.filter((a) => a.message !== alertPayload.message),
              ].slice(0, 4);
            }
          }
        }
      }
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
        const effective = Math.max(reachedWp, assigned.mission_seq);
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
        aiLiveSummary: nextAiSummary,
        aiHealthScore: nextAiHealth,
        aiHeadsUps: nextAiHeadsUps,
        aiReportEntries: nextAiReport,
        aiLastEvalMs: nextAiLastEval,
        aiLastCodeMs: nextAiCodeMs,
        warningToasts: nextWarningToasts,
        criticalAlerts: nextCriticalAlerts,
        connectionStatus:
          snapshot.vehicles.length === 0
            ? (state.activeConnections.length > 0 ? "timed_out" : state.connectionStatus)
            : "connected",
        selectedVehicleId:
          snapshot.vehicles.length > 0 &&
          !snapshot.vehicles.some((v) => v.id === state.selectedVehicleId)
            ? snapshot.vehicles[0].id
            : state.selectedVehicleId,
      };
    }),
}));
