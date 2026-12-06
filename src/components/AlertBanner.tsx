import { useShallow } from "zustand/react/shallow";
import { useGcsStore } from "../store/gcsStore";

export function AlertBanner() {
  const {
    emconActive,
    criticalAlerts,
    warningToasts,
    dismissCriticalAlert,
    dismissWarningToast,
  } = useGcsStore(
    useShallow((s) => ({
      emconActive: s.emconActive,
      criticalAlerts: s.criticalAlerts,
      warningToasts: s.warningToasts,
      dismissCriticalAlert: s.dismissCriticalAlert,
      dismissWarningToast: s.dismissWarningToast,
    }))
  );

  return (
    <>
      {emconActive && (
        <div className="shrink-0 bg-rose-700 border-b-2 border-rose-400 px-4 py-2 flex items-center justify-center gap-3 animate-pulse z-30">
          <span className="h-2.5 w-2.5 rounded-full bg-white" />
          <span className="text-sm font-extrabold tracking-[0.25em] uppercase text-white">
            RADIO SILENCE (EMCON) — ALL OUTGOING RF TRANSMISSIONS BLOCKED
          </span>
          <span className="h-2.5 w-2.5 rounded-full bg-white" />
        </div>
      )}

      {criticalAlerts.length > 0 && (
        <div className="shrink-0 bg-rose-950/95 border-b border-rose-500/60 px-4 py-2 space-y-1 z-30">
          {criticalAlerts.map((alert) => (
            <div
              key={alert.id}
              className="flex items-center justify-between text-xs font-mono text-rose-100"
            >
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]">
                  CRITICAL
                </span>
                <span>{alert.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissCriticalAlert(alert.id)}
                className="text-[10px] px-2 py-0.5 rounded bg-rose-900/80 hover:bg-rose-800 text-rose-200 border border-rose-500/40 cursor-pointer"
              >
                ACK
              </button>
            </div>
          ))}
        </div>
      )}

      {warningToasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 pointer-events-none">
          {warningToasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto rounded-xl bg-amber-950/95 border border-amber-500/60 shadow-xl px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs text-amber-100"
            >
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                  Warning
                </div>
                <div className="mt-0.5 font-mono text-[11px]">{toast.message}</div>
              </div>
              <button
                type="button"
                onClick={() => dismissWarningToast(toast.id)}
                className="text-amber-300 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
