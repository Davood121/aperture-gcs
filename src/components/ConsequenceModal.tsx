import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGcsStore } from "../store/gcsStore";

export function ConsequenceModal() {
  const { pendingConsequence, cancelConsequence, forceExecutePending } =
    useGcsStore(
      useShallow((s) => ({
        pendingConsequence: s.pendingConsequence,
        cancelConsequence: s.cancelConsequence,
        forceExecutePending: s.forceExecutePending,
      }))
    );

  const [forcing, setForcing] = useState(false);

  if (!pendingConsequence) return null;

  const { result } = pendingConsequence;
  const blockedVehicles = result.vehicle_checks.filter((v) => !v.can_comply);

  const handleForce = async () => {
    setForcing(true);
    try {
      await forceExecutePending();
    } finally {
      setForcing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-[460px] rounded-2xl bg-slate-950 border border-rose-500/50 shadow-[0_0_40px_rgba(244,63,94,0.2)] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-rose-400">
              Atomic Fleet Gate · {result.intent}
            </div>
            <h3 className="text-base font-semibold text-rose-100 mt-0.5">
              Command Blocked: Feasibility Check Failed
            </h3>
          </div>
        </div>

        {result.global_warnings.length > 0 && (
          <div className="rounded-lg bg-rose-950/40 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {result.global_warnings.join(" ")}
          </div>
        )}

        <div className="space-y-2 max-h-60 overflow-y-auto">
          {blockedVehicles.map((vc) => (
            <div
              key={vc.vehicle_id}
              className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-1"
            >
              <div className="text-xs font-semibold text-slate-100">
                Vehicle {vc.vehicle_id} cannot comply:
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-xs text-rose-300 font-mono">
                {vc.blockers.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={cancelConsequence}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={forcing}
            onClick={() => void handleForce()}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/25 cursor-pointer disabled:opacity-50"
          >
            {forcing
              ? "Executing..."
              : result.intent === "Arm"
                ? "Override & Arm"
                : "Force Execute"}
          </button>
        </div>
      </div>
    </div>
  );
}
