import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

export function ConnectionModal() {
  const {
    connectionModalOpen,
    activeConnections,
    setConnectionModalOpen,
    connectLink,
    disconnectLink,
  } = useGcsStore(
    useShallow((s) => ({
      connectionModalOpen: s.connectionModalOpen,
      activeConnections: s.activeConnections,
      setConnectionModalOpen: s.setConnectionModalOpen,
      connectLink: s.connectLink,
      disconnectLink: s.disconnectLink,
    }))
  );

  const [linkType, setLinkType] = useState<"udp" | "serial">("udp");
  const [udpPort, setUdpPort] = useState("14550");
  const [serialPorts, setSerialPorts] = useState<string[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [baudRate, setBaudRate] = useState("57600");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!connectionModalOpen || linkType !== "serial") return;
    void api
      .listSerialPorts()
      .then((ports) => {
        setSerialPorts(ports);
        if (ports.length > 0 && !selectedPort) {
          setSelectedPort(ports[0]);
        }
      })
      .catch((err) => setError(String(err)));
  }, [connectionModalOpen, linkType, selectedPort]);

  if (!connectionModalOpen) return null;

  const handleConnect = async () => {
    setError(null);
    setSubmitting(true);
    try {
      if (linkType === "udp") {
        await connectLink("udp", `udpin:0.0.0.0:${udpPort.trim() || "14550"}`);
      } else {
        if (!selectedPort) {
          throw new Error("Select a serial COM port first.");
        }
        await connectLink("serial", `serial:${selectedPort}:${baudRate}`);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="w-[420px] rounded-2xl bg-slate-950 border border-cyan-500/30 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold tracking-wider uppercase text-slate-100">
            MAVLink Links ({activeConnections.length} Active)
          </h3>
          <button
            type="button"
            onClick={() => setConnectionModalOpen(false)}
            className="text-xs text-slate-400 hover:text-slate-100 px-2 py-1 rounded bg-slate-900 border border-slate-800 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {activeConnections.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Active Connections
            </div>
            {activeConnections.map((addr) => (
              <div
                key={addr}
                className="flex items-center justify-between rounded-lg bg-slate-900/90 border border-slate-800 px-3 py-1.5 text-xs font-mono text-emerald-300"
              >
                <span>{addr}</span>
                <button
                  type="button"
                  onClick={() => void disconnectLink(addr)}
                  className="text-[10px] text-rose-300 hover:text-rose-200 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 cursor-pointer"
                >
                  Drop
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setLinkType("udp")}
            className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              linkType === "udp"
                ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/50"
                : "bg-slate-900 text-slate-400 border-slate-800"
            }`}
          >
            UDP (SITL / Telemetry)
          </button>
          <button
            type="button"
            onClick={() => setLinkType("serial")}
            className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              linkType === "serial"
                ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/50"
                : "bg-slate-900 text-slate-400 border-slate-800"
            }`}
          >
            Serial COM
          </button>
        </div>

        {linkType === "udp" ? (
          <div className="space-y-1.5">
            <label className="block text-[11px] uppercase tracking-wider text-slate-400">
              UDP Listen Port (udpin:0.0.0.0)
            </label>
            <input
              type="text"
              value={udpPort}
              onChange={(e) => setUdpPort(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              placeholder="14550 or 14560"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] uppercase tracking-wider text-slate-400">
                Serial Port
              </label>
              <select
                value={selectedPort}
                onChange={(e) => setSelectedPort(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                {serialPorts.length === 0 ? (
                  <option value="">No serial ports detected</option>
                ) : (
                  serialPorts.map((port) => (
                    <option key={port} value={port}>
                      {port}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] uppercase tracking-wider text-slate-400">
                Baud Rate
              </label>
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                <option value="57600">57600</option>
                <option value="115200">115200</option>
                <option value="921600">921600</option>
              </select>
            </div>
          </div>
        )}

        {error && (
          <div className="text-xs font-mono text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-lg p-2.5">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setConnectionModalOpen(false)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConnect()}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors cursor-pointer disabled:opacity-50"
          >
            {submitting ? "Connecting..." : "Add Link"}
          </button>
        </div>
      </div>
    </div>
  );
}
