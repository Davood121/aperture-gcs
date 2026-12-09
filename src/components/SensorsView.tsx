import { useState } from "react";
import {
  BatteryCharging,
  Compass,
  Cpu,
  Gauge,
  Radio,
  Satellite,
  ShieldCheck,
  Waves,
  Wind,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { SensorSuite } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

const EMPTY_SENSORS: SensorSuite = {
  sensors_present: 0,
  sensors_enabled: 0,
  sensors_health: 0,
  cpu_load_pct: 0,
  battery_current_a: 0,
  drop_rate_comm_pct: 0,
  accel_x_mg: 0,
  accel_y_mg: 0,
  accel_z_mg: 0,
  gyro_x_mrad: 0,
  gyro_y_mrad: 0,
  gyro_z_mrad: 0,
  mag_x_mgauss: 0,
  mag_y_mgauss: 0,
  mag_z_mgauss: 0,
  imu_temp_c: 0,
  press_abs_hpa: 0,
  press_diff_hpa: 0,
  baro_temp_c: 0,
  airspeed_ms: 0,
  climb_ms: 0,
  throttle_pct: 0,
  gps_hdop: 0,
  gps_vdop: 0,
  rangefinder_m: 0,
  flow_x: 0,
  flow_y: 0,
  flow_quality: 0,
  ekf_vel_var: 0,
  ekf_pos_h_var: 0,
  ekf_pos_v_var: 0,
  ekf_compass_var: 0,
  vibe_clipping: [0, 0, 0],
  rc_channels: [1500, 1500, 1000, 1500, 1000, 1000, 1000, 1000],
  speed_3d_ms: 0,
  baro_alt_m: 0,
  agl_height_m: 0,
  fc_freemem_kb: 0,
  fc_brkval_kb: 0,
};

const MAV_SENSOR_BITS: { bit: number; name: string }[] = [
  { bit: 1 << 0, name: "3D Gyro" },
  { bit: 1 << 1, name: "3D Accel" },
  { bit: 1 << 2, name: "3D Mag / Compass" },
  { bit: 1 << 3, name: "Barometer" },
  { bit: 1 << 4, name: "Airspeed" },
  { bit: 1 << 5, name: "GPS" },
  { bit: 1 << 6, name: "Optical Flow" },
  { bit: 1 << 8, name: "Rangefinder / LiDAR" },
  { bit: 1 << 15, name: "Motor Outputs" },
  { bit: 1 << 16, name: "RC Receiver" },
  { bit: 1 << 21, name: "AHRS / EKF" },
  { bit: 1 << 24, name: "Geofence" },
];

function sensorStatus(
  bit: number,
  present: number,
  enabled: number,
  health: number
): { label: string; cls: string } {
  if ((present & bit) === 0) {
    return {
      label: "NOT PRESENT",
      cls: "bg-slate-950/70 border-slate-800 text-slate-500",
    };
  }
  if ((enabled & bit) === 0) {
    return {
      label: "DISABLED",
      cls: "bg-amber-500/10 border-amber-500/30 text-amber-300",
    };
  }
  if ((health & bit) !== 0) {
    return {
      label: "HEALTHY",
      cls: "bg-emerald-500/10 border-emerald-500/35 text-emerald-300",
    };
  }
  return {
    label: "FAULT",
    cls: "bg-rose-500/15 border-rose-500/45 text-rose-300",
  };
}

export function SensorsView() {
  const { liveVehicles, selectedVehicleId, connected, linkQuality, telemetryHistory } =
    useGcsStore(
      useShallow((s) => ({
        liveVehicles: s.liveVehicles,
        selectedVehicleId: s.selectedVehicleId,
        connected: s.connected,
        linkQuality: s.linkQuality,
        telemetryHistory: s.telemetryHistory,
      }))
    );

  const [showSeries, setShowSeries] = useState({ alt: true, bat: true, vibe: true });
  const vehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0] ?? null;
  const s = vehicle?.sensors ?? EMPTY_SENSORS;
  const hist = telemetryHistory[vehicle?.id ?? selectedVehicleId] ?? [];

  return (
    <div className="flex-1 min-w-0 h-full overflow-y-auto bg-[#060b14] p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-cyan-500/20 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/35">
            <Cpu className="w-4 h-4 text-cyan-300" />
          </div>
          <div>
            <h1 className="text-sm font-bold uppercase tracking-[0.18em] text-slate-100">
              Flight Controller Live Sensor Monitor
            </h1>
            <p className="text-xs text-slate-400">
              {vehicle
                ? `SYSID ${vehicle.id} · ${vehicle.flight_mode} · Real-Time MAVLink Sensor Telemetry`
                : "Connect a flight controller (USB/Radio/SITL) to stream live sensor data"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span
            className={`px-2.5 py-1 rounded-md border ${
              connected && vehicle
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
          >
            {connected && vehicle ? `LIVE ${Math.round(linkQuality)} Hz` : "STANDBY"}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-cyan-300">
            FC CPU {s.cpu_load_pct.toFixed(1)}%
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-emerald-300">
            FREE RAM {s.fc_freemem_kb.toFixed(1)} KB
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-amber-300">
            DROP {s.drop_rate_comm_pct.toFixed(2)}%
          </span>
        </div>
      </div>

      {/* 1. Onboard Sensor Health Matrix */}
      <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 shadow-[0_0_12px_rgba(0,255,255,0.08)]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            Onboard Sensor Health Matrix (SYS_STATUS)
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            PRESENT 0x{s.sensors_present.toString(16).toUpperCase().padStart(8, "0")}
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
          {MAV_SENSOR_BITS.map((item) => {
            const st = sensorStatus(
              item.bit,
              s.sensors_present,
              s.sensors_enabled,
              s.sensors_health
            );
            return (
              <div
                key={item.name}
                className={`rounded-lg border px-3 py-2 flex flex-col justify-between ${st.cls}`}
              >
                <span className="text-[11px] font-semibold truncate">{item.name}</span>
                <span className="text-[10px] font-mono mt-1">{st.label}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. IMU, Vibration, Baro/Airdata, GPS/EKF */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* IMU */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <Compass className="w-4 h-4" />
            IMU (Accel / Gyro / Mag)
          </h2>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">ACCEL X (mG)</div>
              <div className="text-cyan-200 font-bold mt-0.5">{s.accel_x_mg.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">ACCEL Y (mG)</div>
              <div className="text-cyan-200 font-bold mt-0.5">{s.accel_y_mg.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">ACCEL Z (mG)</div>
              <div className="text-cyan-200 font-bold mt-0.5">{s.accel_z_mg.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">GYRO X (mrad/s)</div>
              <div className="text-emerald-200 font-bold mt-0.5">{s.gyro_x_mrad.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">GYRO Y (mrad/s)</div>
              <div className="text-emerald-200 font-bold mt-0.5">{s.gyro_y_mrad.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">GYRO Z (mrad/s)</div>
              <div className="text-emerald-200 font-bold mt-0.5">{s.gyro_z_mrad.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">MAG X (mGa)</div>
              <div className="text-amber-200 font-bold mt-0.5">{s.mag_x_mgauss.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">MAG Y (mGa)</div>
              <div className="text-amber-200 font-bold mt-0.5">{s.mag_y_mgauss.toFixed(0)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">MAG Z (mGa)</div>
              <div className="text-amber-200 font-bold mt-0.5">{s.mag_z_mgauss.toFixed(0)}</div>
            </div>
          </div>
        </section>

        {/* Barometer & Airdata */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <Wind className="w-4 h-4" />
            Barometer, Airspeed & Rangefinder
          </h2>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">BARO ABS</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {s.press_abs_hpa.toFixed(1)} hPa
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">BARO DIFF</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {s.press_diff_hpa.toFixed(2)} hPa
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">BARO TEMP</div>
              <div className="text-amber-200 font-bold mt-0.5">
                {s.baro_temp_c.toFixed(1)} °C
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">AIRSPEED</div>
              <div className="text-emerald-200 font-bold mt-0.5">
                {s.airspeed_ms.toFixed(1)} m/s
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">CLIMB RATE</div>
              <div className="text-sky-200 font-bold mt-0.5">
                {s.climb_ms >= 0 ? "+" : ""}
                {s.climb_ms.toFixed(1)} m/s
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">LIDAR / RNG</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {s.rangefinder_m.toFixed(2)} m
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">OPT FLOW X</div>
              <div className="text-slate-200 font-bold mt-0.5">{s.flow_x.toFixed(2)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">OPT FLOW Y</div>
              <div className="text-slate-200 font-bold mt-0.5">{s.flow_y.toFixed(2)}</div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">FLOW QUAL</div>
              <div className="text-emerald-200 font-bold mt-0.5">{s.flow_quality}/255</div>
            </div>
          </div>
        </section>

        {/* GPS & EKF Variances */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <Satellite className="w-4 h-4" />
            GPS Precision & EKF Variances
          </h2>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">GPS SATS</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {vehicle?.satellites ?? 0}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">HDOP</div>
              <div className="text-emerald-200 font-bold mt-0.5">
                {s.gps_hdop.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">VDOP</div>
              <div className="text-emerald-200 font-bold mt-0.5">
                {s.gps_vdop.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">EKF VEL VAR</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {s.ekf_vel_var.toFixed(3)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">EKF POS H</div>
              <div className="text-cyan-200 font-bold mt-0.5">
                {s.ekf_pos_h_var.toFixed(3)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[10px] text-slate-400">EKF COMPASS</div>
              <div className="text-amber-200 font-bold mt-0.5">
                {s.ekf_compass_var.toFixed(3)}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1 text-[11px] font-mono">
            <span className="text-slate-400">3D SPD / BARO / AGL</span>
            <span className="text-cyan-200">
              {s.speed_3d_ms.toFixed(1)}m/s · {s.baro_alt_m.toFixed(1)}m · AGL{" "}
              {s.agl_height_m.toFixed(1)}m
            </span>
          </div>
        </section>
      </div>

      {/* 3. Vibration, Power, RC & ESC */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Vibration & Clipping */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <Waves className="w-4 h-4" />
            Vibration & Clipping
          </h2>
          {(
            [
              { axis: "VIBE X", val: vehicle?.vibe_x ?? 0, clip: s.vibe_clipping[0] },
              { axis: "VIBE Y", val: vehicle?.vibe_y ?? 0, clip: s.vibe_clipping[1] },
              { axis: "VIBE Z", val: vehicle?.vibe_z ?? 0, clip: s.vibe_clipping[2] },
            ] as const
          ).map((v) => {
            const pct = Math.min(100, (v.val / 60) * 100);
            const barCls =
              v.val > 45 ? "bg-rose-400" : v.val > 25 ? "bg-amber-400" : "bg-emerald-400";
            return (
              <div key={v.axis} className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-slate-300">{v.axis}</span>
                  <span className="text-slate-200">
                    {v.val.toFixed(2)} m/s² · CLIP {v.clip}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                  <div className={`h-full ${barCls}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs font-mono">
            <span className="text-slate-400 flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5 text-amber-400" />
              POWER
            </span>
            <span className="text-amber-200">
              {(vehicle?.battery_voltage ?? 0).toFixed(2)}V · {s.battery_current_a.toFixed(1)}A ·{" "}
              {Math.round(vehicle?.battery_remaining ?? 0)}%
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800 space-y-1.5">
            <div className="flex justify-between text-[11px] font-mono">
              <span className="text-slate-400">FC CPU LOAD</span>
              <span className="text-cyan-300">{s.cpu_load_pct.toFixed(1)}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
              <div
                className={`h-full ${
                  s.cpu_load_pct > 80
                    ? "bg-rose-400"
                    : s.cpu_load_pct > 60
                      ? "bg-amber-400"
                      : "bg-cyan-400"
                }`}
                style={{ width: `${Math.min(100, s.cpu_load_pct)}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-mono">
              <span className="text-slate-400">FC MEMORY (MEMINFO)</span>
              <span className="text-emerald-300">
                FREE {s.fc_freemem_kb.toFixed(1)} KB · BRK {s.fc_brkval_kb.toFixed(1)} KB
              </span>
            </div>
          </div>
        </section>

        {/* RC Channels CH1-CH8 */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
            <Radio className="w-4 h-4" />
            RC Receiver Inputs (CH1–CH8)
          </h2>
          {s.rc_channels.map((pwm, idx) => {
            const pct = Math.max(0, Math.min(100, ((pwm - 900) / 1200) * 100));
            return (
              <div key={idx} className="flex items-center gap-2 text-[11px] font-mono">
                <span className="w-8 text-slate-400">CH{idx + 1}</span>
                <div className="flex-1 h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                  <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-12 text-right text-slate-200">{pwm}</span>
              </div>
            );
          })}
        </section>

        {/* ESC / Motor Outputs M1-M8 */}
        <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-2">
          {(() => {
            const motors = vehicle?.motor_outputs ?? [0, 0, 0, 0, 0, 0, 0, 0];
            const active = motors.filter((m) => m >= 900);
            const spread = active.length >= 2 ? Math.max(...active) - Math.min(...active) : 0;
            return (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-2">
                    <Gauge className="w-4 h-4" />
                    ESC / Motor Outputs (M1–M8)
                  </h2>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                      spread > 100
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    }`}
                  >
                    SPREAD {spread} µs
                  </span>
                </div>
                {motors.map((pwm, idx) => {
                  const pct = pwm <= 900 ? 0 : Math.min(100, ((pwm - 1000) / 1000) * 100);
                  return (
                    <div key={idx} className="flex items-center gap-2 text-[11px] font-mono">
                      <span className="w-8 text-slate-400">M{idx + 1}</span>
                      <div className="flex-1 h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                        <div className="h-full bg-cyan-400" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-12 text-right text-slate-200">{pwm}</span>
                    </div>
                  );
                })}
                {spread > 100 && (
                  <div className="text-[10px] font-mono text-amber-300/90 pt-1">
                    Uneven motor PWM ({spread} µs spread) — check Level Horizon / bench tilt PID I-term or ESC calibration.
                  </div>
                )}
              </>
            );
          })()}
        </section>
      </div>

      {/* Live Multi-Series Telemetry & PID Tuning Oscilloscope */}
      <section className="rounded-xl bg-slate-900/75 border border-cyan-500/25 p-4 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-300 flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5" />
            Live Multi-Series Telemetry &amp; PID Tuning Plot ({hist.length} samples)
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono">
            {(
              [
                { key: "alt", label: "ALT (m)", color: "#22d3ee" },
                { key: "bat", label: "BAT (V)", color: "#fbbf24" },
                { key: "vibe", label: "VIBE (m/s²)", color: "#34d399" },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSeries[item.key]}
                  onChange={() =>
                    setShowSeries((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  className="accent-cyan-400"
                />
                <span style={{ color: item.color }}>{item.label}</span>
              </label>
            ))}
          </div>
        </div>
        <svg viewBox="0 0 600 110" className="w-full h-28 bg-slate-950/85 rounded-lg border border-slate-800">
          {[27, 55, 82].map((y) => (
            <line key={y} x1="0" y1={y} x2="600" y2={y} stroke="rgba(148,163,184,0.12)" />
          ))}
          {(["alt", "bat", "vibe"] as const).map((k) => {
            if (!showSeries[k] || hist.length < 2) return null;
            const vals = hist.map((pt) => pt[k]);
            const min = Math.min(...vals);
            const max = Math.max(...vals);
            const span = Math.max(0.5, max - min);
            const pts = vals
              .map((v, i) => {
                const x = (i / (vals.length - 1)) * 592 + 4;
                const y = 100 - ((v - min) / span) * 86;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(" ");
            const color = k === "alt" ? "#22d3ee" : k === "bat" ? "#fbbf24" : "#34d399";
            return <polyline key={k} fill="none" stroke={color} strokeWidth="2" points={pts} />;
          })}
        </svg>
      </section>
    </div>
  );
}
