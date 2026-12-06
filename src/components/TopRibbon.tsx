import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGcsStore, type WorkspaceTab } from "../store/gcsStore";

function formatUtcClock(date: Date): string {
  return date.toISOString().slice(11, 19) + " UTC";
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
    mockVehicles,
    selectedVehicleId,
    linkQuality,
    activeAlerts,
    connected,
    connectionLabel,
    drawerOpen,
    emconActive,
    activeTab,
    setDrawerOpen,
    setConnectionModalOpen,
    disconnectLink,
    toggleEmcon,
    setActiveTab,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      mockVehicles: s.mockVehicles,
      selectedVehicleId: s.selectedVehicleId,
      linkQuality: s.linkQuality,
      activeAlerts: s.activeAlerts,
      connected: s.connected,
      connectionLabel: s.connectionLabel,
      drawerOpen: s.drawerOpen,
      emconActive: s.emconActive,
      activeTab: s.activeTab,
      setDrawerOpen: s.setDrawerOpen,
      setConnectionModalOpen: s.setConnectionModalOpen,
      disconnectLink: s.disconnectLink,
      toggleEmcon: s.toggleEmcon,
      setActiveTab: s.setActiveTab,
    }))
  );

  const [utcTime, setUtcTime] = useState(() => formatUtcClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUtcTime(formatUtcClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeVehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ??
    liveVehicles[0] ??
    mockVehicles[0]?.telemetry;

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
    <header className="h-14 shrink-0 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md px-4 flex items-center justify-between z-20">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div
            className={`h-2.5 w-2.5 rounded-full ${
              linkQuality > 0
                ? "bg-emerald-400 shadow-[0_0_10px_#34d399]"
                : criticalAlert
                  ? "bg-rose-500 shadow-[0_0_10px_#f43f5e]"
                  : "bg-slate-600"
            }`}
          />
          <span className="text-sm font-semibold tracking-[0.18em] text-slate-100 uppercase">
            Aperture GCS
          </span>
        </div>

        <div className="h-5 w-px bg-slate-800" />

        {/* Workspace Mode Tabs */}
        <nav className="flex items-center gap-1 bg-slate-900/80 border border-slate-800 rounded-lg p-0.5">
          {(
            [
              { id: "tactical", label: "Tactical" },
              { id: "parameters", label: "Params" },
              { id: "replay", label: "Replay & Logs" },
              { id: "setup", label: "Setup & Cal" },
            ] as { id: WorkspaceTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? "bg-cyan-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* Mission-Readiness Ring */}
        <div className="flex items-center gap-2.5 bg-slate-900/70 border border-slate-800 rounded-full pl-2 pr-3 py-1">
          <svg width="34" height="34" viewBox="0 0 36 36" className="-rotate-90">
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
          <div className="leading-tight">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Readiness
            </div>
            <div className="text-xs font-semibold text-cyan-300">
              {activeVehicle ? `${readiness}% READY` : "STANDBY"}
            </div>
          </div>
        </div>
      </div>

      {/* Live Telemetry Badges */}
      <div className="flex items-center gap-2">
        <span
          className={`px-2.5 py-1 rounded-md text-xs font-semibold border shadow-[0_0_10px_rgba(0,255,255,0.18)] ${
            linkQuality > 0
              ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/50 shadow-[0_0_10px_rgba(16,185,129,0.28)]"
              : "bg-rose-500/20 text-rose-200 border-rose-400/50 shadow-[0_0_10px_rgba(244,63,94,0.25)]"
          }`}
        >
          LINK {Math.round(linkQuality)} Hz
        </span>
        <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 shadow-[0_0_10px_rgba(0,255,255,0.22)]">
          GPS {fixLabel} · {sats} SAT
        </span>
        <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/50 shadow-[0_0_10px_rgba(245,158,11,0.22)]">
          BAT {batteryPct}% ({batteryVolts}V)
        </span>
        <span
          className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
            linkQuality > 0
              ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/50"
              : "bg-slate-900/90 text-cyan-300 border-cyan-500/30"
          }`}
        >
          {linkQuality > 0 ? "RID: OK" : "RID: DEMO"}
        </span>
        <span
          title={activeAlerts.map((a) => a.message).join("\n")}
          className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
            criticalAlert
              ? "bg-rose-500/20 text-rose-200 border-rose-500/50 animate-pulse"
              : activeAlerts.length > 0
                ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                : "bg-slate-900 text-slate-400 border-slate-800"
          }`}
        >
          {criticalAlert ? criticalAlert.message : `ALERTS ${activeAlerts.length}`}
        </span>
      </div>

      {/* Right Controls & UTC Clock */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleEmcon()}
          className={`px-2.5 py-1.5 rounded-md text-xs font-bold tracking-wider border transition-colors cursor-pointer ${
            emconActive
              ? "bg-rose-600 text-white border-rose-400 animate-pulse"
              : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
          }`}
        >
          EMCON: {emconActive ? "ON" : "OFF"}
        </button>
        <button
          type="button"
          onClick={() => setConnectionModalOpen(true)}
          className="px-3 py-1.5 rounded-md text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 transition-colors cursor-pointer"
        >
          {connected ? `Links (${connectionLabel})` : "Connect Link"}
        </button>
        {connected && (
          <button
            type="button"
            onClick={() => void disconnectLink()}
            className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 transition-colors cursor-pointer"
          >
            Drop All
          </button>
        )}
        <button
          type="button"
          onClick={() => setDrawerOpen(!drawerOpen)}
          className="px-3 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
        >
          {drawerOpen ? "Hide Inspector" : "Show Inspector"}
        </button>
        <div className="font-mono text-xs tracking-wider text-cyan-200 bg-slate-900/90 border border-slate-800 px-3 py-1.5 rounded-md">
          {utcTime}
        </div>
      </div>
    </header>
  );
}
