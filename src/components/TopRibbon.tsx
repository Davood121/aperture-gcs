import { useEffect, useState } from "react";
import { useGcsStore } from "../store/gcsStore";

function formatUtcClock(date: Date): string {
  return date.toISOString().slice(11, 19) + " UTC";
}

export function TopRibbon() {
  const { dbVehicles, dbLoaded, mockVehicles, linkQuality, alertsCount, drawerOpen, setDrawerOpen } =
    useGcsStore();
  const [utcTime, setUtcTime] = useState(() => formatUtcClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUtcTime(formatUtcClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const readiness = 92;
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (readiness / 100) * circumference;

  const avgBattery = Math.round(
    mockVehicles.reduce((acc, v) => acc + v.telemetry.battery_remaining, 0) /
      Math.max(1, mockVehicles.length)
  );
  const totalSats = mockVehicles[0]?.telemetry.satellites ?? 0;

  return (
    <header className="h-14 shrink-0 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md px-4 flex items-center justify-between z-20">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div className="h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]" />
          <span className="text-sm font-semibold tracking-[0.18em] text-slate-100 uppercase">
            Aperture GCS
          </span>
        </div>

        <div className="h-5 w-px bg-slate-800" />

        {/* Mission-Readiness Ring Placeholder */}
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
              stroke="#22d3ee"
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
              {readiness}% READY
            </div>
          </div>
        </div>
      </div>

      {/* Status Badges */}
      <div className="flex items-center gap-2.5">
        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
          LINK {linkQuality}%
        </span>
        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
          GPS 3D · {totalSats} SAT
        </span>
        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/25">
          BAT {avgBattery}%
        </span>
        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800/80 text-slate-300 border border-slate-700">
          DB VEHICLES: {dbLoaded ? dbVehicles.length : "…"}
        </span>
        <span
          className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
            alertsCount > 0
              ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
              : "bg-slate-900 text-slate-400 border-slate-800"
          }`}
        >
          ALERTS {alertsCount}
        </span>
      </div>

      {/* Right Controls & UTC Clock */}
      <div className="flex items-center gap-3">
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
