import type { MissionCard } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

function CompletionRing({ percent }: { percent: number }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, percent)) / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center w-10 h-10 shrink-0">
      <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke="rgba(30,41,59,0.9)"
          strokeWidth="3.5"
        />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke={percent >= 80 ? "#34d399" : "#22d3ee"}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute text-[10px] font-mono font-semibold text-slate-200">
        {Math.round(percent)}%
      </span>
    </div>
  );
}

function MissionCardComponent({ mission }: { mission: MissionCard }) {
  const taskLabel =
    typeof mission.task === "string" ? mission.task : mission.task.Custom;

  return (
    <div className="rounded-xl bg-slate-900/80 border border-slate-800/90 hover:border-cyan-500/40 p-3 transition-colors">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-100 truncate">
            {mission.name}
          </div>
          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
              {taskLabel}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              UAV {mission.assigned_vehicles.map((id) => `#${id}`).join(", ")}
            </span>
          </div>
        </div>
        <CompletionRing percent={mission.completion_percent} />
      </div>

      <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-mono">
        <span>BAT ≥ {mission.constraints.min_battery_reserve}%</span>
        <span>{mission.constraints.airspace_authorization}</span>
      </div>
    </div>
  );
}

export function MissionRail() {
  const { mockMissions, createMockMission } = useGcsStore();

  return (
    <aside className="w-76 shrink-0 border-r border-slate-800/80 bg-slate-950/85 backdrop-blur-md flex flex-col z-10">
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-300">
            Mission Rail
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {mockMissions.length} active taskings
          </p>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
          PHASE 0
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {mockMissions.map((mission) => (
          <MissionCardComponent key={mission.id} mission={mission} />
        ))}
      </div>

      <div className="p-3 border-t border-slate-800/80">
        <button
          type="button"
          onClick={createMockMission}
          className="w-full py-2.5 px-3 rounded-lg text-xs font-semibold tracking-wide bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 transition-colors cursor-pointer"
        >
          + Create Mission
        </button>
      </div>
    </aside>
  );
}
