import { useGcsStore } from "../store/gcsStore";

function PrimaryFlightDisplay({
  roll,
  pitch,
  yaw,
  altRel,
  groundspeed,
}: {
  roll: number;
  pitch: number;
  yaw: number;
  altRel: number;
  groundspeed: number;
}) {
  const pitchOffset = pitch * 2;

  return (
    <div className="rounded-xl bg-slate-900/75 border border-slate-800/90 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          Primary Flight Display
        </span>
        <span className="text-[10px] font-mono text-cyan-300">
          HDG {Math.round(yaw)}°
        </span>
      </div>

      <svg
        viewBox="0 0 240 140"
        className="w-full h-36 rounded-lg border border-slate-800 bg-slate-950 overflow-hidden"
      >
        <defs>
          <clipPath id="pfd-clip">
            <rect x="0" y="0" width="240" height="140" rx="6" />
          </clipPath>
        </defs>

        <g clipPath="url(#pfd-clip)">
          <g transform={`translate(120, 70) rotate(${-roll}) translate(0, ${pitchOffset})`}>
            {/* Sky */}
            <rect x="-200" y="-200" width="400" height="200" fill="#0c2d48" />
            {/* Ground */}
            <rect x="-200" y="0" width="400" height="200" fill="#2b1e16" />
            {/* Horizon line */}
            <line x1="-200" y1="0" x2="200" y2="0" stroke="#e2e8f0" strokeWidth="1.5" />
            {/* Pitch ladder */}
            <line x1="-28" y1="-20" x2="28" y2="-20" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-18" y1="-10" x2="18" y2="-10" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-18" y1="10" x2="18" y2="10" stroke="#94a3b8" strokeWidth="1" />
            <line x1="-28" y1="20" x2="28" y2="20" stroke="#94a3b8" strokeWidth="1" />
          </g>

          {/* Fixed Aircraft Reference */}
          <path
            d="M96 70 H112 L116 75 M144 70 H128 L124 75"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="120" cy="70" r="2" fill="#22d3ee" />

          {/* Speed & Altitude Tapes */}
          <rect x="6" y="48" width="42" height="24" rx="4" fill="rgba(2,6,23,0.8)" stroke="#334155" />
          <text x="27" y="64" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="monospace">
            {groundspeed.toFixed(1)}m/s
          </text>

          <rect x="192" y="48" width="42" height="24" rx="4" fill="rgba(2,6,23,0.8)" stroke="#334155" />
          <text x="213" y="64" textAnchor="middle" fill="#22d3ee" fontSize="10" fontFamily="monospace">
            {altRel.toFixed(1)}m
          </text>
        </g>
      </svg>
    </div>
  );
}

export function InspectionDrawer() {
  const { mockVehicles, selectedVehicleId, drawerOpen, setDrawerOpen } =
    useGcsStore();
  const vehicle =
    mockVehicles.find((v) => v.id === selectedVehicleId) ?? mockVehicles[0];

  if (!drawerOpen || !vehicle) return null;

  const { telemetry } = vehicle;

  return (
    <aside className="w-84 shrink-0 border-l border-cyan-500/20 bg-slate-950/75 backdrop-blur-xl p-4 flex flex-col gap-4 z-20 overflow-y-auto">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-100">
              {vehicle.callsign}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {telemetry.flight_mode}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {vehicle.role} · SYSID {vehicle.id}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="text-xs text-slate-400 hover:text-slate-100 px-2 py-1 rounded bg-slate-900 border border-slate-800 cursor-pointer"
        >
          ✕
        </button>
      </div>

      <PrimaryFlightDisplay
        roll={telemetry.roll}
        pitch={telemetry.pitch}
        yaw={telemetry.yaw}
        altRel={telemetry.alt_relative}
        groundspeed={telemetry.groundspeed}
      />

      {/* Quick Telemetry Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
          <div className="text-[10px] uppercase text-slate-400">Battery</div>
          <div className="text-sm font-mono font-semibold text-amber-300 mt-0.5">
            {telemetry.battery_voltage.toFixed(1)}V · {telemetry.battery_remaining}%
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
          <div className="text-[10px] uppercase text-slate-400">EKF / Vibe</div>
          <div className="text-sm font-mono font-semibold text-emerald-300 mt-0.5">
            {telemetry.ekf_healthy ? "NOMINAL" : "DEGRADED"}
          </div>
        </div>
      </div>

      {/* ESC / Motor Output Bars */}
      <div className="rounded-xl bg-slate-900/75 border border-slate-800/90 p-3">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            ESC / Motor Outputs
          </span>
          <span className="text-[10px] font-mono text-slate-500">PWM µs</span>
        </div>

        <div className="space-y-2">
          {telemetry.motor_outputs.map((pwm, idx) => {
            const pct = pwm === 0 ? 0 : Math.min(100, Math.max(0, ((pwm - 1000) / 1000) * 100));
            return (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-7 text-[10px] font-mono text-slate-400">
                  M{idx + 1}
                </span>
                <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-10 text-right text-[10px] font-mono text-slate-300">
                  {pwm}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
