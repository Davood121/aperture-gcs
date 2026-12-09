import { useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  MapPin,
  Pause,
  Play,
  Send,
  Trash2,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  answerAiQuestion,
  buildLiveAiReportHtml,
  generateAiMissionWaypoints,
} from "../lib/aiFlightAnalyst";
import { useGcsStore } from "../store/gcsStore";

export function AiAnalystView() {
  const {
    liveVehicles,
    selectedVehicleId,
    aiMonitoring,
    aiLiveSummary,
    aiHealthScore,
    aiHeadsUps,
    aiReportEntries,
    toggleAiMonitoring,
    clearAiReport,
    saveGeneratedMission,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      selectedVehicleId: s.selectedVehicleId,
      aiMonitoring: s.aiMonitoring,
      aiLiveSummary: s.aiLiveSummary,
      aiHealthScore: s.aiHealthScore,
      aiHeadsUps: s.aiHeadsUps,
      aiReportEntries: s.aiReportEntries,
      toggleAiMonitoring: s.toggleAiMonitoring,
      clearAiReport: s.clearAiReport,
      saveGeneratedMission: s.saveGeneratedMission,
    }))
  );

  const vehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0];
  const [question, setQuestion] = useState("");
  const [missionPrompt, setMissionPrompt] = useState("Fly a 60m survey grid at 35m altitude");
  const [missionStatus, setMissionStatus] = useState<string | null>(null);
  const [geminiKey, setGeminiKey] = useState<string>(() => {
    try {
      return localStorage.getItem("aperture_gemini_key") ?? "";
    } catch {
      return "";
    }
  });
  const [answer, setAnswer] = useState<string>(() =>
    answerAiQuestion("status", vehicle, aiHeadsUps, aiReportEntries)
  );

  const ask = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const localAns = answerAiQuestion(trimmed, vehicle, aiHeadsUps, aiReportEntries);
    setAnswer(localAns);
    setQuestion("");

    if (geminiKey.trim().length > 10 && typeof fetch === "function") {
      const ctx = `Telemetry Summary: ${aiLiveSummary}. Heads-Ups: ${aiHeadsUps.map((h) => h.title).join("; ") || "None"}. User question: ${trimmed}`;
      void fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `You are Aperture GCS Flight AI. Be concise. ${ctx}` }] }],
          }),
        }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const cloudText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof cloudText === "string" && cloudText.trim()) {
            setAnswer(`${cloudText.trim()}\n\n[Local Telemetry]: ${localAns}`);
          }
        })
        .catch(() => {
          // Keep local offline answer
        });
    }
  };

  const handleGenerateMission = () => {
    const lat = vehicle && Math.abs(vehicle.lat) > 0.001 ? vehicle.lat : 14.0416;
    const lon = vehicle && Math.abs(vehicle.lon) > 0.001 ? vehicle.lon : 80.0491;
    const plan = generateAiMissionWaypoints(missionPrompt, lat, lon);
    void saveGeneratedMission(plan.name, plan.task, plan.waypoints)
      .then(() =>
        setMissionStatus(
          `Generated "${plan.name}" with ${plan.waypoints.length} waypoints in Mission Rail.`
        )
      )
      .catch((e) => setMissionStatus(String(e)));
  };

  const handleExportReport = () => {
    const html = buildLiveAiReportHtml(vehicle, aiReportEntries, aiHeadsUps);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aperture-ai-flight-report-${Date.now()}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#060b14] p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center">
            <Bot className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.16em] text-slate-100">
              AI Flight Guardian &amp; Live Diagnostic Report
            </h2>
            <p className="text-xs text-slate-400">
              Continuous sensor analysis, live location narrative &amp; mid-way error heads-ups
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold border ${
              aiHealthScore >= 85
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                : aiHealthScore >= 60
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                  : "bg-rose-500/20 text-rose-300 border-rose-500/45"
            }`}
          >
            AI HEALTH {aiHealthScore}%
          </span>

          <button
            type="button"
            onClick={toggleAiMonitoring}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
              aiMonitoring
                ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/40"
                : "bg-slate-800 text-slate-300 border-slate-700"
            }`}
          >
            {aiMonitoring ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {aiMonitoring ? "Monitoring Active" : "Resume Monitor"}
          </button>

          <button
            type="button"
            onClick={handleExportReport}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-500/35 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Live AI Report
          </button>

          <button
            type="button"
            onClick={clearAiReport}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Live Situation & Location Summary */}
      <div className="rounded-xl bg-slate-900/80 border border-cyan-500/30 p-4 space-y-2 shadow-[0_0_16px_rgba(34,211,238,0.1)]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold uppercase tracking-[0.14em] text-cyan-300 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" />
            Live Situation — Where It Is &amp; What It Is Doing
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            {vehicle ? `SYSID ${vehicle.id} · ${vehicle.flight_mode}` : "OFFLINE"}
          </span>
        </div>
        <p className="text-sm font-mono text-slate-100">{aiLiveSummary}</p>
      </div>

      {/* Interactive Ask AI Bar */}
      <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            Ask AI Analyst:
          </span>
          {[
            "Where is the drone?",
            "Any Mid-Way Errors?",
            "Full Sensor Check",
            "Battery & Motor Health",
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => ask(preset)}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-950 hover:bg-slate-800 text-cyan-200 border border-cyan-500/25 cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") ask(question);
            }}
            placeholder="Ask about sensors, vibration, EKF, battery, location, or mid-way errors..."
            className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={() => ask(question)}
            className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Analyze
          </button>
        </div>
        <div className="rounded-lg bg-slate-950/85 border border-slate-800 p-3 text-xs font-mono text-emerald-200 whitespace-pre-wrap">
          {answer}
        </div>
      </div>

      {/* AI Mission Generator & Optional Cloud LLM Key */}
      <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            AI Natural-Language Mission Generator (Offline + Optional Gemini)
          </span>
          <input
            type="password"
            value={geminiKey}
            onChange={(e) => {
              setGeminiKey(e.target.value);
              try {
                localStorage.setItem("aperture_gemini_key", e.target.value);
              } catch {
                // ignore
              }
            }}
            placeholder="Optional Gemini API Key (offline AI works without key)"
            className="w-72 px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
          />
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={missionPrompt}
            onChange={(e) => setMissionPrompt(e.target.value)}
            placeholder='e.g. "Fly a 60m survey grid at 35m altitude" or "80m orbit at 25m"'
            className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={handleGenerateMission}
            className="px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 text-xs font-semibold cursor-pointer"
          >
            Generate Mission
          </button>
        </div>
        {missionStatus && (
          <div className="text-[11px] font-mono text-cyan-200">{missionStatus}</div>
        )}
      </div>

      {/* Heads-Up Alerts + Live Report Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Mid-Way Heads-Up Alerts */}
        <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Mid-Way Error &amp; Anomaly Heads-Ups ({aiHeadsUps.length})
            </h3>
          </div>
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {aiHeadsUps.length === 0 ? (
              <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 text-xs text-slate-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                No mid-way anomalies detected. AI is continuously watching all sensors.
              </div>
            ) : (
              aiHeadsUps.map((h) => (
                <div
                  key={h.id}
                  className={`rounded-lg p-3 border text-xs space-y-1 ${
                    h.severity === "critical"
                      ? "bg-rose-950/40 border-rose-500/45 text-rose-100"
                      : "bg-amber-950/35 border-amber-500/40 text-amber-100"
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="font-bold uppercase">
                      {h.severity} · SYSID {h.sysId}
                    </span>
                    <span>{h.timestampIst}</span>
                  </div>
                  <div className="font-semibold">{h.title}</div>
                  <div className="text-[11px] opacity-85">{h.detail}</div>
                  <div className="text-[11px] font-mono text-cyan-200">
                    Recommended Action: {h.action}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Live Report Timeline */}
        <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan-300">
            Live Flight Narrative Log ({aiReportEntries.length})
          </h3>
          <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1 font-mono text-[11px]">
            {aiReportEntries.length === 0 ? (
              <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 text-xs text-slate-400">
                Flight log entries appear automatically as telemetry arrives.
              </div>
            ) : (
              aiReportEntries.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-lg px-2.5 py-2 border ${
                    r.kind === "heads_up"
                      ? "bg-rose-950/30 border-rose-500/35 text-rose-200"
                      : r.kind === "phase"
                        ? "bg-cyan-950/30 border-cyan-500/30 text-cyan-100"
                        : "bg-slate-950/70 border-slate-800/80 text-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>
                      {r.timestampIst} · {r.kind.toUpperCase()}
                    </span>
                    <span>
                      {r.altM.toFixed(1)}m · {r.speedMs.toFixed(1)} m/s
                    </span>
                  </div>
                  <div>{r.summary}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
