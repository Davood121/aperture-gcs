import { useCallback, useEffect, useState } from "react";
import { Download, FileText, Play, RefreshCw, Terminal } from "lucide-react";
import { api, type StatusLogEntry, type TlogFileEntry } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReplayConsoleView() {
  const sysId = useGcsStore((s) => s.selectedVehicleId);
  const setActiveTab = useGcsStore((s) => s.setActiveTab);
  const telemetryHistory = useGcsStore((s) => s.telemetryHistory);
  const liveVehicles = useGcsStore((s) => s.liveVehicles);
  const activeAlerts = useGcsStore((s) => s.activeAlerts);
  const aiDetectionLog = useGcsStore((s) => s.aiDetectionLog);

  const [logs, setLogs] = useState<TlogFileEntry[]>([]);
  const [speed, setSpeed] = useState(1);
  const [statusMsgs, setStatusMsgs] = useState<StatusLogEntry[]>([]);
  const [replayMsg, setReplayMsg] = useState<string | null>(null);
  const [scrubIdx, setScrubIdx] = useState(0);

  const history = telemetryHistory[sysId] ?? [];
  const vehicle = liveVehicles.find((v) => v.id === sysId) ?? liveVehicles[0] ?? null;

  useEffect(() => {
    if (history.length > 0) {
      setScrubIdx(history.length - 1);
    }
  }, [history.length]);

  const refreshAll = useCallback(async () => {
    const [tlogs, msgs] = await Promise.all([
      api.listTlogFiles(),
      api.getStatusLogs(sysId),
    ]);
    setLogs(Array.isArray(tlogs) ? tlogs : []);
    setStatusMsgs(Array.isArray(msgs) ? msgs : []);
  }, [sysId]);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      void api.getStatusLogs(sysId).then((msgs) => {
        setStatusMsgs(Array.isArray(msgs) ? msgs : []);
      });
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

  const handleExportCsv = () => {
    const rows = ["sample_index,alt_m,battery_v,vibe_ms2"];
    history.forEach((pt, idx) => {
      rows.push(`${idx},${pt.alt.toFixed(2)},${pt.bat.toFixed(2)},${pt.vibe.toFixed(2)}`);
    });
    rows.push("");
    rows.push("timestamp,severity,message");
    statusMsgs.forEach((m) => {
      rows.push(`"${m.timestamp}","${m.severity}","${m.text.replace(/"/g, '""')}"`);
    });
    if (aiDetectionLog.length > 0) {
      rows.push("");
      rows.push("ai_timestamp,class,confidence");
      aiDetectionLog.forEach((d) => {
        rows.push(`"${d.timestamp}","${d.label}",${d.confidence.toFixed(3)}`);
      });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    triggerDownload(`aperture-flight-report-${stamp}.csv`, rows.join("\n"), "text/csv");
    setReplayMsg(`Exported CSV report (${history.length} telemetry samples, ${statusMsgs.length} logs).`);
  };

  const handleExportHtml = () => {
    const maxAlt = history.length ? Math.max(...history.map((h) => h.alt)) : vehicle?.alt_relative ?? 0;
    const minBat = history.length ? Math.min(...history.map((h) => h.bat)) : vehicle?.battery_voltage ?? 0;
    const maxVibe = history.length ? Math.max(...history.map((h) => h.vibe)) : vehicle?.vibe_x ?? 0;
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Aperture GCS Flight Report</title>
<style>body{font-family:system-ui,sans-serif;background:#070b12;color:#e2e8f0;padding:32px}
h1{color:#22d3ee;margin-bottom:4px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}
.card{background:#0f172a;border:1px solid #1e293b;border-radius:10px;padding:12px}
.k{font-size:11px;color:#94a3b8;text-transform:uppercase}.v{font-size:20px;font-weight:700;color:#67e8f9}
table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}
th,td{border-bottom:1px solid #1e293b;padding:8px;text-align:left}</style></head>
<body><h1>Aperture GCS PRO — Flight Operations Report</h1>
<p>Generated: ${new Date().toISOString()} · SYSID ${sysId} · Mode: ${vehicle?.flight_mode ?? "OFFLINE"}</p>
<div class="grid">
<div class="card"><div class="k">Telemetry Samples</div><div class="v">${history.length}</div></div>
<div class="card"><div class="k">Max Altitude</div><div class="v">${maxAlt.toFixed(1)} m</div></div>
<div class="card"><div class="k">Min Battery</div><div class="v">${minBat.toFixed(2)} V</div></div>
<div class="card"><div class="k">Peak Vibration</div><div class="v">${maxVibe.toFixed(2)} m/s²</div></div>
</div>
<h2>Active Alerts (${activeAlerts.length})</h2>
<ul>${activeAlerts.map((a) => `<li>[${a.severity}] ${a.message}</li>`).join("") || "<li>None</li>"}</ul>
<h2>AI Detections (${aiDetectionLog.length})</h2>
<ul>${aiDetectionLog.slice(0, 30).map((d) => `<li>[${d.timestamp}] ${d.label} (${(d.confidence * 100).toFixed(0)}%)</li>`).join("") || "<li>None</li>"}</ul>
<h2>Autopilot Event Log (${statusMsgs.length})</h2>
<table><thead><tr><th>Time</th><th>Severity</th><th>Message</th></tr></thead><tbody>
${statusMsgs.map((m) => `<tr><td>${m.timestamp}</td><td>${m.severity}</td><td>${m.text}</td></tr>`).join("")}
</tbody></table></body></html>`;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    triggerDownload(`aperture-flight-report-${stamp}.html`, html, "text/html");
    setReplayMsg("Exported HTML Flight Operations Report.");
  };

  const scrubbedPoint = history[scrubIdx] ?? null;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#060b14] p-5 gap-4 overflow-hidden">
      {/* Top Action & Export Strip */}
      <div className="flex items-center justify-between flex-wrap gap-3 rounded-2xl border border-cyan-500/25 bg-slate-950/85 px-4 py-3">
        <div>
          <h1 className="text-sm font-bold uppercase tracking-[0.16em] text-slate-100">
            Flight Replay, Scrubber & Client Reports
          </h1>
          <p className="text-xs text-slate-400">
            Session Samples: {history.length} · Logs: {statusMsgs.length} · AI Detections: {aiDetectionLog.length} · Alerts: {activeAlerts.length}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-200 border border-cyan-500/35 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportHtml}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Export HTML Report
          </button>
        </div>
      </div>

      {/* Session Telemetry Scrubber */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/85 px-4 py-3 flex items-center gap-4">
        <span className="text-xs font-mono text-cyan-300 whitespace-nowrap">
          TIMELINE SCRUBBER
        </span>
        <input
          type="range"
          aria-label="Replay Scrubber"
          min={0}
          max={Math.max(0, history.length - 1)}
          value={scrubIdx}
          disabled={history.length === 0}
          onChange={(e) => setScrubIdx(Number(e.target.value))}
          className="flex-1 accent-cyan-400 cursor-pointer"
        />
        <div className="text-xs font-mono text-slate-300 whitespace-nowrap">
          {scrubbedPoint
            ? `PT ${scrubIdx + 1}/${history.length} · ALT ${scrubbedPoint.alt.toFixed(1)}m · BAT ${scrubbedPoint.bat.toFixed(1)}V · VIBE ${scrubbedPoint.vibe.toFixed(1)}`
            : "No live session samples yet"}
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4 overflow-hidden">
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
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          {replayMsg && (
            <div className="rounded-lg bg-cyan-950/50 border border-cyan-500/40 px-3 py-2 text-xs font-mono text-cyan-200 flex items-center justify-between gap-2">
              <span className="truncate">{replayMsg}</span>
              <button
                type="button"
                onClick={() => setActiveTab("tactical")}
                className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 font-sans font-semibold shrink-0 cursor-pointer"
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
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Play
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* MAVLink STATUSTEXT Console */}
        <div className="flex flex-col min-h-0 rounded-2xl border border-slate-800 bg-slate-950/85 p-4 gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
                MAVLink Console (STATUSTEXT) · SYSID {sysId}
              </h2>
              <p className="text-xs text-slate-400">
                Live autopilot diagnostic and pre-arm messages
              </p>
            </div>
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
    </div>
  );
}
