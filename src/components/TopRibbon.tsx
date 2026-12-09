import { useEffect, useState } from "react";
import {
  Activity,
  BatteryCharging,
  Bell,
  Bot,
  Clock,
  Compass,
  Cpu,
  Link2,
  PanelRightClose,
  PanelRightOpen,
  Radar,
  Radio,
  Satellite,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useGcsStore, type WorkspaceTab } from "../store/gcsStore";

function formatIstClock(date: Date): string {
  const ist = new Date(date.getTime() + 5.5 * 3_600_000);
  return ist.toISOString().slice(11, 19) + " IST";
}

function fixTypeLabel(fixType: number): string {
  switch (fixType) {
    case 0:
    case 1:
      return "NO FIX";
    case 2:
      return "2D";
    case 3:
      return "3D";
    case 4:
      return "DGPS";
    case 5:
      return "RTK FLT";
    case 6:
      return "RTK FIX";
    default:
      return `FIX ${fixType}`;
  }
}

export function TopRibbon() {
  const {
    liveVehicles,
    selectedVehicleId,
    linkQuality,
    activeAlerts,
    connected,
    connectionStatus,
    connectionError,
    connectionLabel,
    drawerOpen,
    emconActive,
    voiceEnabled,
    aiHeadsUpsCount,
    activeTab,
    selectVehicle,
    setDrawerOpen,
    setConnectionModalOpen,
    disconnectLink,
    toggleEmcon,
    toggleVoice,
    setActiveTab,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      selectedVehicleId: s.selectedVehicleId,
      linkQuality: s.linkQuality,
      activeAlerts: s.activeAlerts,
      connected: s.connected,
      connectionStatus: s.connectionStatus,
      connectionError: s.connectionError,
      connectionLabel: s.connectionLabel,
      drawerOpen: s.drawerOpen,
      emconActive: s.emconActive,
      voiceEnabled: s.voiceEnabled,
      aiHeadsUpsCount: s.aiHeadsUps.length,
      activeTab: s.activeTab,
      selectVehicle: s.selectVehicle,
      setDrawerOpen: s.setDrawerOpen,
      setConnectionModalOpen: s.setConnectionModalOpen,
      disconnectLink: s.disconnectLink,
      toggleEmcon: s.toggleEmcon,
      toggleVoice: s.toggleVoice,
      setActiveTab: s.setActiveTab,
    }))
  );

  const [istTime, setIstTime] = useState(() => formatIstClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIstTime(formatIstClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeVehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0];

  const criticalAlert = activeAlerts.find((a) => a.severity === "Critical");
  const readiness = activeVehicle
    ? Math.round(
        (activeVehicle.ekf_healthy ? 40 : 0) +
          (activeVehicle.fix_type >= 3 ? 30 : 0) +
          Math.min(30, activeVehicle.battery_remaining * 0.3)
      )
    : 0;

  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (readiness / 100) * circumference;

  const batteryPct = activeVehicle
    ? Math.round(activeVehicle.battery_remaining)
    : 0;
  const batteryVolts = activeVehicle
    ? activeVehicle.battery_voltage.toFixed(1)
    : "0.0";
  const sats = activeVehicle?.satellites ?? 0;
  const fixLabel = activeVehicle ? fixTypeLabel(activeVehicle.fix_type) : "NO FIX";

  return (
    <header className="h-14 shrink-0 border-b border-cyan-500/20 bg-gradient-to-r from-[#050a14] via-[#081224] to-[#050a14] backdrop-blur-xl px-3 flex items-center justify-between gap-2 z-20 shadow-[0_4px_24px_rgba(0,0,0,0.45)] overflow-hidden">
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/40 shadow-[0_0_12px_rgba(34,211,238,0.22)]">
            <Radar className="w-4 h-4 text-cyan-300" />
            <span
              className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ${
                linkQuality > 0
                  ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                  : criticalAlert
                    ? "bg-rose-500 shadow-[0_0_8px_#f43f5e]"
                    : "bg-slate-500"
              }`}
            />
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-xs font-bold tracking-[0.2em] text-slate-100 uppercase">
              Aperture GCS
            </span>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("aperture-open-license"))}
              title="License & Software Updates (v1.0.0)"
              className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 cursor-pointer"
            >
              PRO
            </button>
          </div>
        </div>

        <div className="h-5 w-px bg-slate-800 shrink-0" />

        {/* Workspace Mode Tabs */}
        <nav className="flex items-center gap-0.5 bg-slate-900/90 border border-slate-800 rounded-lg p-0.5 shrink-0">
          {(
            [
              { id: "tactical", label: "Tactical", Icon: Compass },
              { id: "sensors", label: "Sensors", Icon: Cpu },
              { id: "ai", label: aiHeadsUpsCount > 0 ? `AI (${aiHeadsUpsCount})` : "AI", Icon: Bot },
              { id: "parameters", label: "Params", Icon: Sliders },
              { id: "replay", label: "Replay & Logs", Icon: Activity },
              { id: "setup", label: "Setup & Cal", Icon: Wrench },
            ] as { id: WorkspaceTab; label: string; Icon: typeof Compass }[]
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === id
                  ? "bg-gradient-to-r from-cyan-500 to-sky-400 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.35)]"
                  : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </nav>

        {/* Mission-Readiness Ring (shown on >=1750px screens to prevent laptop clipping) */}
        <div className="hidden min-[1750px]:flex items-center gap-2 bg-slate-900/75 border border-slate-800 rounded-full pl-1.5 pr-3 py-0.5 shrink-0">
          <svg width="30" height="30" viewBox="0 0 36 36" className="-rotate-90">
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke="rgba(30,41,59,0.9)"
              strokeWidth="3.5"
            />
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke={readiness >= 70 ? "#22d3ee" : "#f59e0b"}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <div className="leading-tight whitespace-nowrap">
            <div className="text-[9px] uppercase tracking-wider text-slate-400">
              Readiness
            </div>
            <div className="text-[11px] font-semibold text-cyan-300">
              {activeVehicle ? `${readiness}% READY` : "STANDBY"}
            </div>
          </div>
        </div>
      </div>

      {/* Live Telemetry Badges */}
      <div className="flex items-center gap-1.5 shrink-0">
        <span
          className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border flex items-center gap-1.5 whitespace-nowrap ${
            connectionStatus === "connected" && linkQuality > 0
              ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/50 shadow-[0_0_10px_rgba(16,185,129,0.22)]"
              : connectionStatus === "connecting"
                ? "bg-amber-500/15 text-amber-200 border-amber-400/40"
                : connectionStatus === "timed_out"
                  ? "bg-rose-500/15 text-rose-200 border-rose-400/40"
                  : "bg-slate-800/80 text-slate-400 border-slate-700"
          }`}
          title={connectionError ?? connectionStatus.replace("_", " ").toUpperCase()}
        >
          <Radio className="w-3.5 h-3.5" />
          {connectionStatus === "connecting"
            ? "LINK CONNECTING"
            : connectionStatus === "timed_out"
              ? "LINK TIMED OUT"
              : connectionStatus === "connected"
                ? `LINK ${Math.round(linkQuality)} Hz`
                : "LINK OFFLINE"}
        </span>
        <span className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-400/40 flex items-center gap-1.5 whitespace-nowrap">
          <Satellite className="w-3.5 h-3.5" />
          {fixLabel} · {sats} SAT
        </span>
        <span className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold bg-amber-500/15 text-amber-200 border border-amber-400/40 flex items-center gap-1.5 whitespace-nowrap">
          <BatteryCharging className="w-3.5 h-3.5" />
          {batteryPct}% ({batteryVolts}V)
        </span>
        <span
          className={`hidden min-[1750px]:flex px-2 py-1 rounded-md text-[11px] font-mono font-semibold border items-center gap-1.5 whitespace-nowrap ${
            linkQuality > 0
              ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/40"
              : "bg-slate-900/90 text-cyan-300 border-cyan-500/30"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {linkQuality > 0 ? "RID OK" : "RID STBY"}
        </span>
        <span
          title={activeAlerts.map((a) => a.message).join("\n")}
          className={`px-2 py-1 rounded-md text-[11px] font-mono font-medium border flex items-center gap-1.5 whitespace-nowrap ${
            criticalAlert
              ? "bg-rose-500/20 text-rose-200 border-rose-500/50 animate-pulse"
              : activeAlerts.length > 0
                ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                : "bg-slate-900 text-slate-400 border-slate-800"
          }`}
        >
          <Bell className="w-3.5 h-3.5" />
          {criticalAlert ? criticalAlert.message : `${activeAlerts.length}`}
        </span>
      </div>

      {/* Right Controls & IST Clock */}
      <div className="flex items-center gap-1.5 shrink-0">
        {liveVehicles.length > 0 && (
          <select
            aria-label="Active Vehicle Switcher"
            value={selectedVehicleId}
            onChange={(e) => selectVehicle(Number(e.target.value))}
            className="px-2 py-1.5 rounded-md text-[11px] font-mono font-semibold bg-slate-900 text-cyan-200 border border-cyan-500/40 focus:outline-none focus:border-cyan-400 cursor-pointer"
          >
            {liveVehicles.map((v) => (
              <option key={v.id} value={v.id}>
                SYSID {v.id} ({v.flight_mode})
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={toggleVoice}
          title={voiceEnabled ? "Mute Voice Callouts" : "Enable Voice Callouts"}
          className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
            voiceEnabled
              ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/40"
              : "bg-slate-900 hover:bg-slate-800 text-slate-400 border-slate-700"
          }`}
        >
          {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-300" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span className="hidden min-[1650px]:inline">Voice</span>
        </button>
        <button
          type="button"
          onClick={() => void toggleEmcon()}
          className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold tracking-wider border flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
            emconActive
              ? "bg-rose-600 text-white border-rose-400 animate-pulse"
              : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          EMCON {emconActive ? "ON" : "OFF"}
        </button>
        <button
          type="button"
          onClick={() => setConnectionModalOpen(true)}
          className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer shadow-[0_0_12px_rgba(34,211,238,0.18)]"
        >
          <Link2 className="w-3.5 h-3.5" />
          {connected ? connectionLabel.replace(/^serial:/, "") : "Connect Link"}
        </button>
        {connected && (
          <button
            type="button"
            onClick={() => void disconnectLink()}
            className="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 whitespace-nowrap transition-colors cursor-pointer"
          >
            Drop All
          </button>
        )}
        <button
          type="button"
          onClick={() => setDrawerOpen(!drawerOpen)}
          title={drawerOpen ? "Hide Inspector" : "Show Inspector"}
          className="px-2 py-1.5 rounded-md text-[11px] font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          {drawerOpen ? (
            <PanelRightClose className="w-3.5 h-3.5 text-cyan-300" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5 text-cyan-300" />
          )}
          <span className="hidden min-[1650px]:inline">Inspector</span>
        </button>
        <div
          title="Indian Standard Time (UTC+05:30)"
          className="font-mono text-[11px] tracking-wider text-cyan-200 bg-slate-900/90 border border-slate-800 px-2.5 py-1.5 rounded-md flex items-center gap-1.5 whitespace-nowrap"
        >
          <Clock className="w-3.5 h-3.5 text-cyan-400" />
          {istTime}
        </div>
      </div>
    </header>
  );
}
