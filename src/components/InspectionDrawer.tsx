import { useEffect, useRef, useState } from "react";
import { Camera, Cpu, Gauge, Video, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { api, events, type StatusLogEntry, type VehicleTelemetry } from "../lib/ipc";
import { useGcsStore, type TelemetryHistoryPoint } from "../store/gcsStore";
import { VideoViewport } from "./VideoViewport";

// Shown when no drone is connected so all readouts stay visible (zeros, not fake data).
const OFFLINE_TELEMETRY: VehicleTelemetry = {
  id: 1,
  lat: 0,
  lon: 0,
  home_lat: 0,
  home_lon: 0,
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
  ekf_healthy: false,
  vibe_x: 0,
  vibe_y: 0,
  vibe_z: 0,
  mission_seq: 0,
  mission_reached: 0,
};

export function PfdHud({
  roll,
  pitch,
  yaw,
  altRel,
  groundspeed,
}: {
  roll: number;
  pitch: number;
  yaw: number;
  altRel: number;
  groundspeed: number;
}) {
  const pitchOffset = pitch * 2;

  return (
    <div className="rounded-xl bg-slate-900/85 backdrop-blur-md border border-cyan-500/30 p-3 shadow-[0_0_12px_rgba(0,255,255,0.16)]">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300 flex items-center gap-1.5 whitespace-nowrap">
          <Gauge className="w-3.5 h-3.5 text-cyan-400" />
          PFD HUD
        </span>
        <span className="text-[10px] font-mono text-cyan-200 whitespace-nowrap">
          HDG {Math.round(yaw)}° · R {roll.toFixed(1)}° · P {pitch.toFixed(1)}°
        </span>
      </div>

      <svg
        viewBox="0 0 240 140"
        className="w-full h-28 rounded-lg border border-cyan-500/30 bg-slate-950 overflow-hidden shadow-inner"
      >
        <defs>
          <clipPath id="pfd-clip">
            <rect x="0" y="0" width="240" height="140" rx="6" />
          </clipPath>
          <linearGradient id="pfd-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#021024" />
            <stop offset="65%" stopColor="#072b54" />
            <stop offset="100%" stopColor="#0e4a82" />
          </linearGradient>
          <linearGradient id="pfd-ground" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#351d0e" />
            <stop offset="55%" stopColor="#1b0f08" />
            <stop offset="100%" stopColor="#070504" />
          </linearGradient>
          <filter id="horizon-glow" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g clipPath="url(#pfd-clip)">
          <g
            transform={`translate(120, 70) rotate(${-roll}) translate(0, ${pitchOffset})`}
          >
            <rect x="-220" y="-220" width="440" height="220" fill="url(#pfd-sky)" />
            <rect x="-220" y="0" width="440" height="220" fill="url(#pfd-ground)" />
            <line
              x1="-220"
              y1="0"
              x2="220"
              y2="0"
              stroke="#38bdf8"
              strokeWidth="2.2"
              filter="url(#horizon-glow)"
            />
            <line x1="-220" y1="0" x2="220" y2="0" stroke="#e0f2fe" strokeWidth="1" />
            <line x1="-28" y1="-20" x2="28" y2="-20" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-18" y1="-10" x2="18" y2="-10" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-18" y1="10" x2="18" y2="10" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-28" y1="20" x2="28" y2="20" stroke="#94a3b8" strokeWidth="1" />
          </g>

          <path
            d="M84 28 A 42 42 0 0 1 156 28"
            fill="none"
            stroke="rgba(56,189,248,0.45)"
            strokeWidth="1.2"
          />
          <polygon points="120,16 116,22 124,22" fill="#38bdf8" />
          <rect
            x="98"
            y="4"
            width="44"
            height="14"
            rx="3"
            fill="rgba(2,6,23,0.85)"
            stroke="rgba(34,211,238,0.4)"
          />
          <text
            x="120"
            y="14"
            textAnchor="middle"
            fill="#67e8f9"
            fontSize="8.5"
            fontFamily="monospace"
          >
            {String(((Math.round(yaw) % 360) + 360) % 360).padStart(3, "0")}°
          </text>

          <path
            d="M96 70 H112 L116 75 M144 70 H128 L124 75"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="120" cy="70" r="2" fill="#22d3ee" />

          <rect
            x="6"
            y="48"
            width="46"
            height="24"
            rx="4"
            fill="rgba(2,6,23,0.8)"
            stroke="#334155"
          />
          <text
            x="29"
            y="64"
            textAnchor="middle"
            fill="#e2e8f0"
            fontSize="10"
            fontFamily="monospace"
          >
            {groundspeed.toFixed(1)}m/s
          </text>

          <rect
            x="188"
            y="48"
            width="46"
            height="24"
            rx="4"
            fill="rgba(2,6,23,0.8)"
            stroke="#334155"
          />
          <text
            x="211"
            y="64"
            textAnchor="middle"
            fill="#22d3ee"
            fontSize="10"
            fontFamily="monospace"
          >
            {altRel.toFixed(1)}m
          </text>
        </g>
      </svg>
    </div>
  );
}

function Sparkline({
  label,
  values,
  unit,
  color,
}: {
  label: string;
  values: number[];
  unit: string;
  color: string;
}) {
  const latest = values[values.length - 1] ?? 0;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, min + 1);
  const pts =
    values.length < 2
      ? "0,18 100,18"
      : values
          .map((v, i) => {
            const x = (i / (values.length - 1)) * 100;
            const y = 22 - ((v - min) / (max - min)) * 18;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ");

  return (
    <div className="rounded-lg bg-slate-900/80 backdrop-blur-md border border-cyan-500/25 p-2 shadow-[0_0_10px_rgba(0,255,255,0.12)]">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-slate-400 uppercase">{label}</span>
        <span className="font-mono font-semibold" style={{ color }}>
          {latest.toFixed(1)}
          {unit}
        </span>
      </div>
      <svg viewBox="0 0 100 24" className="w-full h-6 mt-1 overflow-visible">
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="1.8"
          strokeLinejoin="round"
          points={pts}
        />
      </svg>
    </div>
  );
}

export function EscBars({
  motorOutputs,
}: {
  motorOutputs: [number, number, number, number, number, number, number, number];
}) {
  return (
      <div className="rounded-xl bg-slate-900/80 backdrop-blur-md border border-cyan-500/30 p-3 shadow-[0_0_10px_rgba(0,255,255,0.2)]">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-300">
            ESC / Motor Outputs
          </span>
        <span className="text-[10px] font-mono text-slate-500">PWM µs</span>
      </div>

      <div className="space-y-1.5">
        {motorOutputs.map((pwm, idx) => {
          const pct =
            pwm <= 1000
              ? 0
              : Math.min(100, Math.max(0, ((pwm - 1000) / 1000) * 100));
          return (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-7 text-[10px] font-mono text-slate-400">
                M{idx + 1}
              </span>
              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-10 text-right text-[10px] font-mono text-slate-300">
                {pwm}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function haversineDistM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(a));
}

function plainModeLabel(rawMode: string): string {
  switch (rawMode.toUpperCase()) {
    case "GUIDED":
      return "Taking Commands";
    case "LOITER":
      return "Holding Position";
    case "AUTO":
      return "Flying Mission";
    case "RTL":
      return "Returning Home";
    case "LAND":
      return "Landing";
    case "STABILIZE":
      return "Manual Stabilize";
    case "DISCONNECTED":
      return "Offline";
    default:
      return rawMode;
  }
}

export function InspectionDrawer() {
  const {
    liveVehicles,
    missions,
    activeMissionId,
    selectedVehicleId,
    selectedWaypointSeq,
    drawerOpen,
    configManifest,
    telemetryHistory,
    setDrawerOpen,
    generateConfigBaseline,
    armWithFeasibilityCheck,
    updateWaypointInActiveMission,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      missions: s.missions,
      activeMissionId: s.activeMissionId,
      selectedVehicleId: s.selectedVehicleId,
      selectedWaypointSeq: s.selectedWaypointSeq,
      drawerOpen: s.drawerOpen,
      configManifest: s.configManifest,
      telemetryHistory: s.telemetryHistory,
      setDrawerOpen: s.setDrawerOpen,
      generateConfigBaseline: s.generateConfigBaseline,
      armWithFeasibilityCheck: s.armWithFeasibilityCheck,
      updateWaypointInActiveMission: s.updateWaypointInActiveMission,
    }))
  );

  const [cmdError, setCmdError] = useState<string | null>(null);
  const [cameraFeedOn, setCameraFeedOn] = useState(false);
  const userToggledOffRef = useRef(false);
  const [gimbalPitch, setGimbalPitch] = useState(-30);
  const [selectedMode, setSelectedMode] = useState("GUIDED");
  const [statusLogs, setStatusLogs] = useState<StatusLogEntry[]>([]);

  useEffect(() => {
    let cancelled = false;
    const pollLogs = () => {
      void api.getStatusLogs(selectedVehicleId).then((logs) => {
        if (!cancelled && Array.isArray(logs)) {
          setStatusLogs(logs.slice(-8).reverse());
        }
      });
    };
    pollLogs();
    const timer = window.setInterval(pollLogs, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedVehicleId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void events
      .onVideoFrame(() => {
        if (!userToggledOffRef.current) {
          setCameraFeedOn(true);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const live =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0];
  if (!drawerOpen) return null;
  const telemetry: VehicleTelemetry = live ?? {
    ...OFFLINE_TELEMETRY,
    id: selectedVehicleId,
  };

  const sysId = telemetry.id;
  const history: TelemetryHistoryPoint[] = telemetryHistory[sysId] ?? [];
  const activeMission =
    missions.find((m) => m.id === activeMissionId) ?? missions[0] ?? null;
  const wpIdx =
    telemetry.mission_seq >= 2
      ? Math.min(
          Math.max(0, (activeMission?.waypoints.length ?? 1) - 1),
          telemetry.mission_seq - 2
        )
      : 0;
  const targetWp = activeMission?.waypoints[wpIdx];
  const distToWpM =
    targetWp && telemetry.lat !== 0 && telemetry.lon !== 0
      ? haversineDistM(telemetry.lat, telemetry.lon, targetWp.lat, targetWp.lon)
      : telemetry.lat !== 0 && telemetry.home_lat !== 0
        ? haversineDistM(
            telemetry.lat,
            telemetry.lon,
            telemetry.home_lat,
            telemetry.home_lon
          )
        : 0;
  const vertSpeed = telemetry.sensors?.climb_ms ?? (
    history.length >= 2
      ? (history[history.length - 1].alt - history[history.length - 2].alt) * 5
      : 0
  );
  const speed3d = telemetry.sensors?.speed_3d_ms ?? telemetry.groundspeed;
  const aglHeight = telemetry.sensors?.agl_height_m ?? telemetry.alt_relative;
  const headingDeg = ((Math.round(telemetry.yaw) % 360) + 360) % 360;

  const runCmd = async (fn: () => Promise<void>) => {
    setCmdError(null);
    try {
      await fn();
    } catch (e) {
      setCmdError(String(e));
    }
  };

  return (
    <aside className="w-88 shrink-0 border-l border-cyan-500/20 bg-slate-950/80 backdrop-blur-xl p-3 flex flex-col gap-2.5 z-20 overflow-y-auto">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-100">
              {live ? `SYSID ${sysId}` : "APER-01 (OFFLINE)"}
            </span>
            {!live && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-slate-800 text-slate-300 border-slate-600">
                NO LINK
              </span>
            )}
            {telemetry.armed && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-rose-500/15 text-rose-300 border-rose-500/35">
                ARMED
              </span>
            )}
          </div>
          <div className="mt-1">
            <div className="text-xs font-semibold text-cyan-200">
              {plainModeLabel(telemetry.flight_mode)}
            </div>
            <div className="text-[10px] font-mono text-slate-500">
              {telemetry.flight_mode} · ALT {telemetry.alt_relative.toFixed(1)}m ·{" "}
              {telemetry.groundspeed.toFixed(1)} m/s
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close Inspector"
          className="text-xs text-slate-400 hover:text-slate-100 p-1.5 rounded bg-slate-900 border border-slate-800 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Split PFD + Camera Feed Toggle */}
      <button
        type="button"
        onClick={() =>
          void runCmd(async () => {
            if (cameraFeedOn) {
              userToggledOffRef.current = true;
              await api.stopVideoStream();
              setCameraFeedOn(false);
            } else {
              userToggledOffRef.current = false;
              await api.startVideoStream(5600);
              setCameraFeedOn(true);
            }
          })
        }
        className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-2 transition-colors cursor-pointer ${
          cameraFeedOn
            ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
            : "bg-slate-900 hover:bg-slate-800 text-slate-200 border-cyan-500/25"
        }`}
      >
        <Video className="w-3.5 h-3.5 text-cyan-400" />
        Camera Feed (Split View): {cameraFeedOn ? "ON (UDP 5600)" : "OFF"}
      </button>

      {cameraFeedOn && <VideoViewport active={cameraFeedOn} />}

      <PfdHud
        roll={telemetry.roll}
        pitch={telemetry.pitch}
        yaw={telemetry.yaw}
        altRel={telemetry.alt_relative}
        groundspeed={telemetry.groundspeed}
      />

      {/* Speed & Altitude Panel (real kinematic math from MAVLink) */}
      <div className="rounded-xl bg-slate-900/85 border border-cyan-500/30 p-3 shadow-[0_0_12px_rgba(0,255,255,0.14)]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
            Speed &amp; Altitude
          </span>
          <span className="text-[9px] font-mono text-slate-500">
            {live ? "LIVE MAVLINK" : "WAITING FOR DRONE"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
            <div className="text-[9px] uppercase text-slate-400">Height (REL)</div>
            <div className="text-xl font-mono font-bold text-cyan-300 leading-tight">
              {telemetry.alt_relative.toFixed(1)}
              <span className="text-xs text-slate-400 ml-1">m</span>
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              AGL {aglHeight.toFixed(1)}m · MSL {telemetry.alt_msl.toFixed(1)}m
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
            <div className="text-[9px] uppercase text-slate-400">Ground Speed</div>
            <div className="text-xl font-mono font-bold text-emerald-300 leading-tight">
              {telemetry.groundspeed.toFixed(1)}
              <span className="text-xs text-slate-400 ml-1">m/s</span>
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {(telemetry.groundspeed * 3.6).toFixed(1)} km/h · 3D {speed3d.toFixed(1)} m/s
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between text-[10px] font-mono">
          <span className="text-slate-400">CLIMB RATE</span>
          <span className={vertSpeed >= 0 ? "text-sky-300" : "text-amber-300"}>
            {vertSpeed >= 0 ? "▲ +" : "▼ "}
            {vertSpeed.toFixed(2)} m/s
          </span>
        </div>
      </div>

      {/* Tactical HUD Readout Grid (6 parameters) */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">ALT / AGL</div>
          <div className="text-[11px] font-mono font-bold text-cyan-300 mt-0.5 whitespace-nowrap">
            {telemetry.alt_relative.toFixed(1)} / {aglHeight.toFixed(1)} m
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">SPD / 3D</div>
          <div className="text-[11px] font-mono font-bold text-emerald-300 mt-0.5 whitespace-nowrap">
            {telemetry.groundspeed.toFixed(1)} / {speed3d.toFixed(1)} m/s
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2.5 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">DIST WP</div>
          <div className="text-xs font-mono font-bold text-amber-300 mt-0.5">
            {distToWpM >= 1000
              ? `${(distToWpM / 1000).toFixed(2)} km`
              : `${Math.round(distToWpM)} m`}
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2.5 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">V/S</div>
          <div className="text-xs font-mono font-bold text-sky-300 mt-0.5">
            {vertSpeed >= 0 ? "+" : ""}
            {vertSpeed.toFixed(1)} m/s
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2.5 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">HEADING</div>
          <div className="text-xs font-mono font-bold text-cyan-200 mt-0.5">
            {String(headingDeg).padStart(3, "0")}°
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-cyan-500/25 px-2.5 py-1.5 shadow-[0_0_10px_rgba(0,255,255,0.1)]">
          <div className="text-[9px] uppercase tracking-wider text-slate-400">YAW</div>
          <div className="text-xs font-mono font-bold text-slate-200 mt-0.5">
            {telemetry.yaw.toFixed(1)}°
          </div>
        </div>
      </div>

      {/* Quick Flight Command Bar */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={() => void runCmd(() => api.setFlightMode(sysId, "GUIDED"))}
          className="py-1.5 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
        >
          GUIDED
        </button>
        <button
          type="button"
          onClick={() => void runCmd(() => armWithFeasibilityCheck())}
          className="py-1.5 rounded text-[10px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 cursor-pointer"
        >
          ARM
        </button>
        <button
          type="button"
          onClick={() => void runCmd(() => api.takeoff(sysId, 10))}
          className="py-1.5 rounded text-[10px] font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/35 cursor-pointer"
        >
          T/O 10m
        </button>
        <button
          type="button"
          onClick={() => void runCmd(() => api.land(sysId))}
          className="py-1.5 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
        >
          LAND
        </button>
        <button
          type="button"
          onClick={() => void runCmd(() => api.returnToLaunch(sysId))}
          className="py-1.5 rounded text-[10px] font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/35 cursor-pointer"
        >
          RTL
        </button>
      </div>

      {/* Flight Mode Selector + Payload / Gimbal Strip */}
      <div className="rounded-xl bg-slate-900/75 border border-slate-800/90 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Flight Mode"
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value)}
            className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] font-mono text-cyan-200 focus:outline-none focus:border-cyan-500"
          >
            {["GUIDED", "AUTO", "LOITER", "ALT_HOLD", "STABILIZE", "RTL", "LAND"].map(
              (m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              )
            )}
          </select>
          <button
            type="button"
            onClick={() => void runCmd(() => api.setFlightMode(sysId, selectedMode))}
            className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/35 text-[10px] font-semibold cursor-pointer"
          >
            Set Mode
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap">
            <Camera className="w-3 h-3 text-cyan-400" />
            GIMBAL {gimbalPitch}°
          </div>
          <input
            type="range"
            aria-label="Gimbal Pitch"
            min={-90}
            max={15}
            value={gimbalPitch}
            onChange={(e) => setGimbalPitch(Number(e.target.value))}
            className="flex-1 accent-cyan-400 cursor-pointer"
          />
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/25 flex items-center gap-1 whitespace-nowrap">
            <Cpu className="w-3 h-3" />
            YOLOv8
          </span>
        </div>
      </div>

      {cmdError && (
        <div className="text-[11px] font-mono text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded px-2.5 py-1.5">
          {cmdError}
        </div>
      )}

      {/* Live Telemetry Sparklines */}
      <div className="grid grid-cols-3 gap-1.5">
        <Sparkline
          label="ALT"
          values={history.map((h) => h.alt)}
          unit="m"
          color="#22d3ee"
        />
        <Sparkline
          label="BAT"
          values={history.map((h) => h.bat)}
          unit="V"
          color="#fbbf24"
        />
        <Sparkline
          label="VIBE"
          values={history.map((h) => h.vibe)}
          unit=""
          color="#34d399"
        />
      </div>

      <EscBars motorOutputs={telemetry.motor_outputs} />

      {/* Selected Waypoint Command Editor */}
      {(() => {
        const activeMission = missions.find((m) => m.id === activeMissionId) ?? missions[0];
        const wp = activeMission?.waypoints.find((w) => w.seq === selectedWaypointSeq);
        if (!wp) return null;
        return (
          <div className="rounded-xl bg-slate-900/80 border border-cyan-500/35 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                WP #{wp.seq + 1} Command &amp; Params
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {wp.lat.toFixed(5)}, {wp.lon.toFixed(5)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
              <label className="flex flex-col gap-0.5 text-slate-400">
                <span>Action</span>
                <select
                  aria-label="Waypoint Command"
                  value={wp.command ?? "WAYPOINT"}
                  onChange={(e) =>
                    void updateWaypointInActiveMission(wp.seq, { command: e.target.value })
                  }
                  className="px-1.5 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-cyan-200"
                >
                  {["WAYPOINT", "TAKEOFF", "LOITER_TURNS", "LOITER_TIME", "ROI", "LAND", "RTL"].map(
                    (c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    )
                  )}
                </select>
              </label>
              <label className="flex flex-col gap-0.5 text-slate-400">
                <span>Alt (m)</span>
                <input
                  type="number"
                  value={wp.alt_relative}
                  onChange={(e) =>
                    void updateWaypointInActiveMission(wp.seq, {
                      alt_relative: Number.parseFloat(e.target.value) || 20,
                    })
                  }
                  className="px-1.5 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-slate-100"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-slate-400">
                <span>Loiter / Param1</span>
                <input
                  type="number"
                  value={wp.loiter_sec ?? 0}
                  onChange={(e) =>
                    void updateWaypointInActiveMission(wp.seq, {
                      loiter_sec: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="px-1.5 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-slate-100"
                />
              </label>
            </div>
          </div>
        );
      })()}

      {/* Live FC STATUSTEXT & Pre-Arm Blocker Console */}
      <div className="rounded-xl bg-slate-900/80 border border-cyan-500/25 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300">
            FC Messages / Pre-Arm (STATUSTEXT)
          </span>
          <span className="text-[9px] font-mono text-slate-500">{statusLogs.length}</span>
        </div>
        <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[10px]">
          {statusLogs.length === 0 ? (
            <div className="text-slate-500">No STATUSTEXT messages received yet.</div>
          ) : (
            statusLogs.map((l, idx) => (
              <div
                key={`${l.timestamp}-${idx}`}
                className={`px-2 py-1 rounded border ${
                  l.text.toLowerCase().includes("prearm") ||
                  l.severity.includes("ERROR") ||
                  l.severity.includes("CRITICAL")
                    ? "bg-rose-950/40 border-rose-500/35 text-rose-200"
                    : "bg-slate-950/70 border-slate-800 text-slate-300"
                }`}
              >
                <span className="text-slate-500 mr-1.5">[{l.timestamp}]</span>
                {l.text}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded-xl bg-slate-900/80 backdrop-blur-md border border-cyan-500/30 p-3 space-y-2 shadow-[0_0_10px_rgba(0,255,255,0.2)]">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Config Baseline
          </span>
          <span className="text-[10px] font-mono text-cyan-300">
            {configManifest ? configManifest.signature : "NONE"}
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            void runCmd(async () => {
              await generateConfigBaseline(sysId);
            })
          }
          className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 cursor-pointer"
        >
          Generate Config Baseline
        </button>
      </div>
    </aside>
  );
}
