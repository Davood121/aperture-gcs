import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api, type MissionCard } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

function CompletionRing({ percent }: { percent: number }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const offset =
    circumference - (Math.max(0, Math.min(100, percent)) / 100) * circumference;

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

function MissionCardComponent({
  mission,
  selected,
  activeForEdit,
  uploadingThis,
  uploadLabel,
  uploadedOk,
  onToggle,
  onUpload,
  onStartAuto,
  onClearWps,
  onDelete,
}: {
  mission: MissionCard;
  selected: boolean;
  activeForEdit: boolean;
  uploadingThis: boolean;
  uploadLabel: string;
  uploadedOk: boolean;
  onToggle: () => void;
  onUpload: () => void;
  onStartAuto: () => void;
  onClearWps: () => void;
  onDelete: () => void;
}) {
  const taskLabel =
    typeof mission.task === "string" ? mission.task : mission.task.Custom;

  return (
    <div
      onClick={onToggle}
      className={`w-full text-left rounded-xl p-3 transition-colors border cursor-pointer ${
        selected
          ? "bg-cyan-950/45 border-cyan-400/70 shadow-[0_0_16px_rgba(34,211,238,0.18)]"
          : activeForEdit
            ? "bg-slate-900/95 border-amber-500/45"
            : "bg-slate-900/80 border-slate-800/90 hover:border-cyan-500/40"
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] font-bold shrink-0 ${
                selected
                  ? "bg-cyan-400 border-cyan-300 text-slate-950"
                  : "border-slate-600 bg-slate-950"
              }`}
            >
              {selected ? "✓" : ""}
            </span>
            <span className="text-xs font-semibold text-slate-100 truncate">
              {mission.name}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
              {taskLabel}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              SYSID {mission.assigned_vehicles.join(", ")}
            </span>
            <span className="text-[10px] font-mono text-amber-300">
              {mission.waypoints.length} WPs
            </span>
          </div>
        </div>
        <CompletionRing percent={mission.completion_percent} />
      </div>

      <div
        className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1.5 flex-wrap"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onUpload}
          disabled={mission.waypoints.length === 0 || uploadingThis}
          className="px-2 py-1 rounded text-[10px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 disabled:opacity-40 cursor-pointer"
        >
          {uploadingThis ? uploadLabel : "Upload to Drone"}
        </button>
        {uploadedOk && (
          <button
            type="button"
            onClick={onStartAuto}
            className="px-2 py-1 rounded text-[10px] font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/50 cursor-pointer"
          >
            Start Mission (AUTO)
          </button>
        )}
        <button
          type="button"
          onClick={onClearWps}
          disabled={mission.waypoints.length === 0}
          className="px-2 py-1 rounded text-[10px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 cursor-pointer"
        >
          Clear WPs
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="px-2 py-1 rounded text-[10px] font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/25 cursor-pointer"
        >
          Del
        </button>
      </div>
    </div>
  );
}

export function MissionRail() {
  const {
    missions,
    selectedCardIds,
    activeMissionId,
    toggleCardSelection,
    clearCardSelection,
    createMission,
    deleteMission,
    clearMissionWaypoints,
    uploadMissionToVehicle,
    missionUploadProgress,
    liveVehicles,
    mockVehicles,
    connected,
    executeMissionIntent,
    setRtlPreviewActive,
  } = useGcsStore(
    useShallow((s) => ({
      missions: s.missions,
      selectedCardIds: s.selectedCardIds,
      activeMissionId: s.activeMissionId,
      toggleCardSelection: s.toggleCardSelection,
      clearCardSelection: s.clearCardSelection,
      createMission: s.createMission,
      deleteMission: s.deleteMission,
      clearMissionWaypoints: s.clearMissionWaypoints,
      uploadMissionToVehicle: s.uploadMissionToVehicle,
      missionUploadProgress: s.missionUploadProgress,
      liveVehicles: s.liveVehicles,
      mockVehicles: s.mockVehicles,
      connected: s.connected,
      executeMissionIntent: s.executeMissionIntent,
      setRtlPreviewActive: s.setRtlPreviewActive,
    }))
  );

  const [showCreator, setShowCreator] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSysId, setNewSysId] = useState("1");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleCreate = async () => {
    const vid = Math.max(1, Number.parseInt(newSysId, 10) || 1);
    const label = newName.trim() || `Recon Asset #${vid}`;
    await createMission(label, vid);
    setNewName("");
    setNewSysId(String(vid === 1 ? 2 : 1));
    setShowCreator(false);
  };

  const runGroupIntent = async (
    intent: "Hold" | "Resume" | "ReturnToLaunch"
  ) => {
    setStatusMsg(null);
    try {
      await executeMissionIntent(intent);
    } catch (e) {
      setStatusMsg(String(e));
    }
  };

  return (
    <aside className="relative w-76 shrink-0 border-r border-cyan-500/25 bg-slate-950/85 backdrop-blur-md flex flex-col z-10 shadow-[0_0_10px_rgba(0,255,255,0.15)]">
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-300">
            Mission Rail
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {missions.length} taskings · {selectedCardIds.length} selected
          </p>
        </div>
        {selectedCardIds.length > 0 ? (
          <button
            type="button"
            onClick={clearCardSelection}
            className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            CLEAR
          </button>
        ) : (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
            FLEET
          </span>
        )}
      </div>

      {/* Fleet Overview Summary Panel */}
      {(() => {
        const assets = liveVehicles.length > 0 ? liveVehicles : mockVehicles.map((m) => m.telemetry);
        const totalAssets = assets.length;
        const activeLinks = connected ? liveVehicles.length : 0;
        const avgReadiness =
          assets.length === 0
            ? 0
            : Math.round(
                assets.reduce((acc, v) => {
                  let s = 40;
                  if (v.ekf_healthy) s += 25;
                  if (v.fix_type >= 3) s += 20;
                  if (v.battery_remaining > 20) s += 15;
                  return acc + s;
                }, 0) / assets.length
              );
        return (
          <div className="mx-3 mt-3 rounded-xl bg-slate-900/80 border border-cyan-500/25 p-2.5 shadow-[0_0_10px_rgba(0,255,255,0.12)]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-300">
                Fleet Overview
              </span>
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/30">
                {connected ? "LIVE LINK" : "DEMO SIM"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-1.5 px-1">
                <div className="text-[9px] uppercase text-slate-400">Assets</div>
                <div className="text-xs font-mono font-bold text-slate-100">{totalAssets}</div>
              </div>
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-1.5 px-1">
                <div className="text-[9px] uppercase text-slate-400">Links</div>
                <div className="text-xs font-mono font-bold text-emerald-300">{activeLinks}</div>
              </div>
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 py-1.5 px-1">
                <div className="text-[9px] uppercase text-slate-400">Readiness</div>
                <div className="text-xs font-mono font-bold text-cyan-300">{avgReadiness}%</div>
              </div>
            </div>
          </div>
        );
      })()}

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {missions.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            Create a Mission Card or use <span className="text-cyan-300">Draw Mission</span> on the map.
          </div>
        )}
        {missions.map((mission) => {
          const uploadingThis =
            missionUploadProgress.uploading &&
            missionUploadProgress.missionId === mission.id;
          const uploadLabel =
            missionUploadProgress.total > 0
              ? `Uploading WP ${missionUploadProgress.current}/${missionUploadProgress.total}...`
              : "Uploading...";
          const uploadedOk =
            missionUploadProgress.uploadedMissionId === mission.id;
          const targetSys = mission.assigned_vehicles[0] ?? 1;

          return (
            <MissionCardComponent
              key={mission.id}
              mission={mission}
              selected={selectedCardIds.includes(mission.id)}
              activeForEdit={activeMissionId === mission.id}
              uploadingThis={uploadingThis}
              uploadLabel={uploadLabel}
              uploadedOk={uploadedOk}
              onToggle={() => toggleCardSelection(mission.id)}
              onUpload={() => {
                setStatusMsg(null);
                void uploadMissionToVehicle(targetSys, mission.id)
                  .then(() =>
                    setStatusMsg(
                      `MAVLink ACK: Uploaded ${mission.waypoints.length} WPs to SYSID ${targetSys}`
                    )
                  )
                  .catch((e) => setStatusMsg(String(e)));
              }}
              onStartAuto={() => {
                setStatusMsg(null);
                const live = liveVehicles.find((v) => v.id === targetSys);
                void (async () => {
                  if (live && !live.armed) {
                    await api.armVehicle(targetSys);
                  }
                  await api.setFlightMode(targetSys, "AUTO");
                  setStatusMsg(`Mission started (AUTO) on SYSID ${targetSys}`);
                })().catch((e) => setStatusMsg(String(e)));
              }}
              onClearWps={() => void clearMissionWaypoints(mission.id)}
              onDelete={() => void deleteMission(mission.id)}
            />
          );
        })}
      </div>

      {statusMsg && (
        <div className="mx-3 mb-2 rounded-lg bg-slate-900 border border-cyan-500/35 px-2.5 py-1.5 text-[11px] font-mono text-cyan-200">
          {statusMsg}
        </div>
      )}

      {selectedCardIds.length > 0 && (
        <div className="mx-3 mb-2 rounded-xl bg-slate-900/95 border border-cyan-500/40 shadow-xl p-2 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => void runGroupIntent("Hold")}
            className="py-2 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 cursor-pointer"
          >
            Hold All
          </button>
          <button
            type="button"
            onClick={() => void runGroupIntent("Resume")}
            className="py-2 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-500/35 cursor-pointer"
          >
            Resume All
          </button>
          <button
            type="button"
            onMouseEnter={() => setRtlPreviewActive(true)}
            onMouseLeave={() => setRtlPreviewActive(false)}
            onClick={() => void runGroupIntent("ReturnToLaunch")}
            className="py-2 rounded-lg text-[11px] font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 cursor-pointer"
          >
            RTL All
          </button>
        </div>
      )}

      <div className="p-3 border-t border-slate-800/80 space-y-2">
        {showCreator && (
          <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5 space-y-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Mission name (e.g. Sector Alpha)"
              className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-slate-400">SYSID</label>
              <input
                type="number"
                min={1}
                max={254}
                value={newSysId}
                onChange={(e) => setNewSysId(e.target.value)}
                className="w-20 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={() => void handleCreate()}
                className="flex-1 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowCreator(!showCreator)}
          className="w-full py-2.5 px-3 rounded-lg text-xs font-semibold tracking-wide bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 transition-colors cursor-pointer"
        >
          {showCreator ? "Close Creator" : "+ Create Mission"}
        </button>
      </div>
    </aside>
  );
}
