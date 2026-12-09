import { useState } from "react";
import { CheckCircle2, KeyRound, RefreshCw, ShieldCheck, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";

export const APP_VERSION = "1.1.0";
const LICENSE_STORAGE_KEY = "aperture_license_key";

export function isValidLicenseFormat(key: string): boolean {
  const normalized = key.trim().toUpperCase();
  return /^(APER|APERTURE)-[A-Z0-9]{3,}(-[A-Z0-9]{4,}){1,3}$/.test(normalized);
}

export function LicenseModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [savedKey, setSavedKey] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LICENSE_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [inputKey, setInputKey] = useState(savedKey ?? "");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    latest: string;
    available: boolean;
    url: string;
  } | null>(null);

  if (!open) return null;

  const activateKey = (keyToUse: string) => {
    const trimmed = keyToUse.trim().toUpperCase();
    if (!isValidLicenseFormat(trimmed)) {
      setStatusMsg("Invalid key format. Expected e.g. APER-PRO-2026-8841");
      return;
    }
    try {
      localStorage.setItem(LICENSE_STORAGE_KEY, trimmed);
    } catch {
      // ignore storage errors
    }
    setSavedKey(trimmed);
    setInputKey(trimmed);
    setStatusMsg("Commercial PRO License activated.");
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setStatusMsg(null);
    try {
      const res = await fetch(
        "https://api.github.com/repos/Davood121/aperture-gcs/releases/latest"
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { tag_name?: string; html_url?: string };
      const latest = (data.tag_name ?? "v1.0.0").replace(/^v/i, "");
      const available = latest !== APP_VERSION;
      setUpdateInfo({
        latest,
        available,
        url:
          data.html_url ??
          "https://github.com/Davood121/aperture-gcs/releases/latest",
      });
    } catch (e) {
      setStatusMsg(`Update check failed: ${String(e)}`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-cyan-500/35 bg-[#070d18] p-5 shadow-[0_0_30px_rgba(34,211,238,0.2)] space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
                Aperture GCS PRO · v{APP_VERSION}
              </h2>
              <p className="text-[11px] text-slate-400">
                Commercial License &amp; Software Updates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close License Modal"
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* License Status */}
        <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Activation Status</span>
            {savedKey ? (
              <span className="font-mono font-semibold text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                LICENSED PRO
              </span>
            ) : (
              <span className="font-mono font-semibold text-amber-300">
                EVALUATION MODE
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="APER-PRO-2026-XXXX"
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-cyan-200 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="button"
              onClick={() => activateKey(inputKey)}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Activate
            </button>
          </div>
          {!savedKey && (
            <button
              type="button"
              onClick={() => activateKey("APER-PRO-2026-EVAL")}
              className="text-[11px] font-mono text-cyan-300 hover:underline cursor-pointer"
            >
              Activate Evaluation Key (APER-PRO-2026-EVAL)
            </button>
          )}
        </div>

        {/* Auto-Update Checker */}
        <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300 font-semibold">
              GitHub Release Auto-Updater
            </span>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdates()}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/30 text-[11px] font-semibold text-cyan-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${checkingUpdate ? "animate-spin" : ""}`}
              />
              Check for Updates
            </button>
          </div>
          {updateInfo && (
            <div className="flex items-center justify-between text-xs font-mono pt-1">
              <span
                className={
                  updateInfo.available ? "text-amber-300" : "text-emerald-300"
                }
              >
                {updateInfo.available
                  ? `Update available: v${updateInfo.latest}`
                  : `Up to date (v${APP_VERSION})`}
              </span>
              {updateInfo.available && (
                <button
                  type="button"
                  onClick={() => void openUrl(updateInfo.url)}
                  className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 cursor-pointer"
                >
                  Download
                </button>
              )}
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="rounded-lg bg-slate-900 border border-cyan-500/35 px-3 py-2 text-xs font-mono text-cyan-200">
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
}
