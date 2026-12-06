import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

export function ParametersView() {
  const sysId = useGcsStore((s) => s.selectedVehicleId);
  const [params, setParams] = useState<[string, number][]>([]);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<string | null>(null);

  const loadParams = useCallback(async () => {
    const list = await api.getVehicleParameters(sysId);
    setParams(list);
  }, [sysId]);

  useEffect(() => {
    void loadParams();
  }, [loadParams]);

  const handleRefreshFromUav = async () => {
    setStatus("Requesting PARAM_REQUEST_LIST...");
    try {
      await api.requestVehicleParameters(sysId);
      window.setTimeout(() => {
        void loadParams().then(() => setStatus("Parameters refreshed."));
      }, 1500);
    } catch (e) {
      setStatus(String(e));
    }
  };

  const handleWriteParam = async (name: string) => {
    const raw = editing[name];
    if (raw === undefined) return;
    const val = Number.parseFloat(raw);
    if (Number.isNaN(val)) {
      setStatus(`Invalid number for ${name}`);
      return;
    }
    try {
      await api.setVehicleParameter(sysId, name, val);
      setStatus(`PARAM_SET ${name} = ${val} sent to SYSID ${sysId}`);
      await loadParams();
    } catch (e) {
      setStatus(String(e));
    }
  };

  const filtered = params.filter(([name]) =>
    name.toLowerCase().includes(filter.trim().toLowerCase())
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#080f1c] p-6 gap-4 overflow-hidden">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-base font-semibold tracking-wider uppercase text-slate-100">
            Parameter Editor · SYSID {sysId}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {params.length} parameters cached · Write changes directly via MAVLink PARAM_SET
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search (e.g. WPNAV_SPEED, BATT)..."
            className="w-72 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={() => void handleRefreshFromUav()}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 cursor-pointer"
          >
            Fetch from UAV
          </button>
        </div>
      </div>

      {status && (
        <div className="rounded-lg bg-slate-900 border border-cyan-500/30 px-3 py-2 text-xs font-mono text-cyan-200">
          {status}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/80">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2.5 px-4">Parameter</th>
              <th className="py-2.5 px-4">Current Value</th>
              <th className="py-2.5 px-4">New Value</th>
              <th className="py-2.5 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs font-mono">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-500">
                  No parameters loaded. Connect to a vehicle and click &quot;Fetch from UAV&quot;.
                </td>
              </tr>
            ) : (
              filtered.map(([name, val]) => (
                <tr key={name} className="hover:bg-slate-900/50">
                  <td className="py-2 px-4 text-slate-200 font-semibold">{name}</td>
                  <td className="py-2 px-4 text-cyan-300">{val}</td>
                  <td className="py-2 px-4">
                    <input
                      type="text"
                      value={editing[name] ?? String(val)}
                      onChange={(e) =>
                        setEditing((prev) => ({ ...prev, [name]: e.target.value }))
                      }
                      className="w-32 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  </td>
                  <td className="py-2 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => void handleWriteParam(name)}
                      className="px-3 py-1 rounded text-[11px] font-sans font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer"
                    >
                      Write
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
