import { useCallback, useEffect, useState } from "react";
import { api, type StatusLogEntry, type TlogFileEntry } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

export function ReplayConsoleView() {
  const sysId = useGcsStore((s) => s.selectedVehicleId);
  const setActiveTab = useGcsStore((s) => s.setActiveTab);

  const [logs, setLogs] = useState<TlogFileEntry[]>([]);
  const [speed, setSpeed] = useState(1);
  const [statusMsgs, setStatusMsgs] = useState<StatusLogEntry[]>([]);
  const [replayMsg, setReplayMsg] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const [tlogs, msgs] = await Promise.all([
      api.listTlogFiles(),
      api.getStatusLogs(sysId),
    ]);
    setLogs(tlogs);
    setStatusMsgs(msgs);
  }, [sysId]);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      void api.getStatusLogs(sysId).then(setStatusMsgs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refreshAll, sysId]);

  const handlePlay = async (entry: TlogFileEntry) => {
    setReplayMsg(null);
    try {
      await api.replayTlog(entry.path, speed);
      setReplayMsg(`Replaying ${entry.name} at ${speed}x — switch to Tactical to watch HUD/Map.`);
    } catch (e) {
      setReplayMsg(String(e));
    }
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-2 gap-4 bg-[#080f1c] p-6 overflow-hidden">
      {/* .tlog Replay Browser */}
      <div className="flex flex-col min-h-0 rounded-2xl border border-slate-800 bg-slate-950/85 p-4 gap-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
              .tlog Flight Log Replay
            </h2>
            <p className="text-xs text-slate-400">
              Documents/ApertureGCS/Logs
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-cyan-200"
            >
              <option value={1}>1x Speed</option>
              <option value={2}>2x Speed</option>
              <option value={5}>5x Speed</option>
              <option value={10}>10x Speed</option>
            </select>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </div>

        {replayMsg && (
          <div className="rounded-lg bg-cyan-950/50 border border-cyan-500/40 px-3 py-2 text-xs font-mono text-cyan-200 flex items-center justify-between">
            <span>{replayMsg}</span>
            <button
              type="button"
              onClick={() => setActiveTab("tactical")}
              className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 font-sans font-semibold cursor-pointer"
            >
              View Tactical
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2">
          {logs.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center">
              No .tlog files recorded yet. Connect to a vehicle to record telemetry.
            </div>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.path}
                className="flex items-center justify-between rounded-xl bg-slate-900/80 border border-slate-800 p-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-slate-100 truncate">
                    {entry.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {(entry.size_bytes / 1024).toFixed(1)} KB
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePlay(entry)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 cursor-pointer"
                >
                  ▶ Play
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* MAVLink STATUSTEXT Console */}
      <div className="flex flex-col min-h-0 rounded-2xl border border-slate-800 bg-slate-950/85 p-4 gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
            MAVLink Console (STATUSTEXT) · SYSID {sysId}
          </h2>
          <p className="text-xs text-slate-400">
            Live autopilot diagnostic and pre-arm messages
          </p>
        </div>

        <div className="flex-1 overflow-y-auto rounded-xl bg-black/60 border border-slate-800 p-3 font-mono text-xs space-y-1.5">
          {statusMsgs.length === 0 ? (
            <div className="text-slate-600">Waiting for STATUSTEXT messages...</div>
          ) : (
            statusMsgs.map((m, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className="text-slate-500 shrink-0">[{m.timestamp}]</span>
                <span className="text-cyan-300">{m.text}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
