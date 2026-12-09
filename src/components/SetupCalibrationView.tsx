import { useEffect, useState } from "react";
import { Copy, Gamepad2, Video } from "lucide-react";
import { api } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";
import { VideoViewport } from "./VideoViewport";

export function SetupCalibrationView() {
  const sysId = useGcsStore((s) => s.selectedVehicleId);
  const liveVehicles = useGcsStore((s) => s.liveVehicles);
  const configManifest = useGcsStore((s) => s.configManifest);
  const emconActive = useGcsStore((s) => s.emconActive);

  const vehicle = liveVehicles.find((v) => v.id === sysId) ?? liveVehicles[0];
  const [rcChannels, setRcChannels] = useState<number[]>([
    1500, 1500, 1000, 1500, 1000, 1000, 1000, 1000,
  ]);
  const [motorIdx, setMotorIdx] = useState(1);
  const [throttlePct, setThrottlePct] = useState(8);
  const [propsRemoved, setPropsRemoved] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [gcsIp, setGcsIp] = useState("192.168.137.1");
  const [fovMode, setFovMode] = useState<"4:3" | "16:9">("4:3");
  const [copiedPiCmd, setCopiedPiCmd] = useState(false);
  const [gamepadEnabled, setGamepadEnabled] = useState(false);
  const [gamepadName, setGamepadName] = useState<string | null>(null);
  const [gamepadSticks, setGamepadSticks] = useState<[number, number, number, number]>([
    1500, 1500, 1000, 1500,
  ]);
  const [joyMode, setJoyMode] = useState<"Mode2" | "Mode1">("Mode2");
  const [joyDeadzonePct, setJoyDeadzonePct] = useState(6);
  const [joyReverse, setJoyReverse] = useState<[boolean, boolean, boolean, boolean]>([
    false,
    false,
    false,
    false,
  ]);
  const [accelStep, setAccelStep] = useState<number | null>(null);
  const [rcCalActive, setRcCalActive] = useState(false);
  const [rcMin, setRcMin] = useState<number[]>([1500, 1500, 1500, 1500]);
  const [rcMax, setRcMax] = useState<number[]>([1500, 1500, 1500, 1500]);

  useEffect(() => {
    void api.getLocalIps().then((ips) => {
      if (Array.isArray(ips) && ips.length > 0) {
        setGcsIp(ips[0]);
      }
    });
  }, []);

  const piWidth = 1280;
  const piHeight = fovMode === "4:3" ? 960 : 720;
  const piInstallCmd = `curl -sSL https://raw.githubusercontent.com/Davood121/aperture-gcs/master/setup_pi_stream.sh | bash -s -- ${gcsIp} 5600 ${piWidth} ${piHeight} 30 2500000`;

  const handleCopyPiCmd = () => {
    void navigator.clipboard?.writeText(piInstallCmd).then(() => {
      setCopiedPiCmd(true);
      window.setTimeout(() => setCopiedPiCmd(false), 2000);
    });
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      void api.getRcChannels(sysId).then((chs) => {
        setRcChannels(chs);
        if (rcCalActive) {
          setRcMin((prev) => prev.map((v, i) => Math.min(v, chs[i] ?? v)));
          setRcMax((prev) => prev.map((v, i) => Math.max(v, chs[i] ?? v)));
        }
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [sysId, rcCalActive]);

  useEffect(() => {
    if (!gamepadEnabled) {
      setGamepadName(null);
      return;
    }
    const dz = joyDeadzonePct / 100;
    const shapeAxis = (raw: number, rev: boolean) => {
      const signed = rev ? -raw : raw;
      const dead = Math.abs(signed) < dz ? 0 : signed;
      return Math.max(1000, Math.min(2000, Math.round(1500 + dead * 500)));
    };
    let lastBtns = [false, false, false, false];
    const btnModes = ["LOITER", "ALT_HOLD", "LAND", "RTL"] as const;

    const poll = window.setInterval(() => {
      const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
      const gp = Array.from(pads ?? []).find((p): p is Gamepad => Boolean(p && p.connected));
      if (!gp) {
        setGamepadName(null);
        return;
      }
      setGamepadName(gp.id.slice(0, 42));
      const ch1 = shapeAxis(gp.axes[0] ?? 0, joyReverse[0]);
      const ch2Raw = joyMode === "Mode2" ? -(gp.axes[1] ?? 0) : -(gp.axes[3] ?? 0);
      const ch3Raw = joyMode === "Mode2" ? -(gp.axes[3] ?? gp.axes[2] ?? 1) : -(gp.axes[1] ?? 1);
      const ch2 = shapeAxis(ch2Raw, joyReverse[1]);
      const ch3 = shapeAxis(ch3Raw, joyReverse[2]);
      const ch4 = shapeAxis(gp.axes[2] ?? 0, joyReverse[3]);
      setGamepadSticks([ch1, ch2, ch3, ch4]);
      void api.sendRcOverride(sysId, [ch1, ch2, ch3, ch4, 0, 0, 0, 0]);

      btnModes.forEach((modeName, idx) => {
        const pressed = Boolean(gp.buttons[idx]?.pressed);
        if (pressed && !lastBtns[idx]) {
          void api.setFlightMode(sysId, modeName);
          setFeedback(`Joystick Button ${idx + 1} triggered ${modeName} mode`);
        }
        lastBtns[idx] = pressed;
      });
    }, 50);

    return () => {
      window.clearInterval(poll);
      void api.sendRcOverride(sysId, [0, 0, 0, 0, 0, 0, 0, 0]);
    };
  }, [gamepadEnabled, sysId, joyDeadzonePct, joyMode, joyReverse]);

  const runCal = async (sensor: string) => {
    setFeedback(null);
    try {
      await api.calibrateVehicle(sysId, sensor);
      setFeedback(`Calibration command (${sensor.toUpperCase()}) sent to SYSID ${sysId}.`);
    } catch (e) {
      setFeedback(String(e));
    }
  };

  const handleMotorTest = async () => {
    if (!propsRemoved) {
      setFeedback("Confirm propellers are removed before running Motor Test.");
      return;
    }
    setFeedback(null);
    try {
      await api.runMotorTest(sysId, motorIdx, throttlePct, 2.0);
      setFeedback(`Motor ${motorIdx} test (${throttlePct}% for 2s) dispatched.`);
    } catch (e) {
      setFeedback(String(e));
    }
  };

  const checklist = [
    {
      label: "MAVLink Telemetry Active",
      ok: Boolean(vehicle),
    },
    {
      label: "3D GPS Fix (>= 6 Sats)",
      ok: Boolean(vehicle && vehicle.fix_type >= 3 && vehicle.satellites >= 6),
    },
    {
      label: "EKF3 Attitude & Position Healthy",
      ok: Boolean(vehicle && vehicle.ekf_healthy),
    },
    {
      label: "Battery Above Reserve (>= 20%)",
      ok: Boolean(vehicle && vehicle.battery_remaining >= 20),
    },
    {
      label: "Config Baseline Manifest Saved",
      ok: Boolean(configManifest),
    },
    {
      label: "RF Emission Clear (EMCON OFF)",
      ok: !emconActive,
    },
  ];

  const handleEscCalibration = async () => {
    if (!propsRemoved) {
      setFeedback("Confirm propellers are removed before arming ESC Calibration.");
      return;
    }
    setFeedback(null);
    try {
      await api.setVehicleParameter(sysId, "ESC_CALIBRATION", 3);
      setFeedback(
        "ESC_CALIBRATION=3 set on FC. Now unplug USB + LiPo, reconnect LiPo with full throttle (or follow ArduPilot safety switch tones) to calibrate ESCs."
      );
    } catch (e) {
      setFeedback(String(e));
    }
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-2 gap-4 bg-[#080f1c] p-6 overflow-y-auto">
      {/* Pre-Flight Checklist & Calibration */}
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
            Automated Pre-Flight Checklist · SYSID {sysId}
          </h2>
          <div className="space-y-2">
            {checklist.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 text-xs"
              >
                <span className="text-slate-200">{item.label}</span>
                <span
                  className={`font-mono font-bold ${
                    item.ok ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {item.ok ? "PASS" : "CHECK"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
            Sensor Calibration
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "level", label: "Calibrate Level Horizon" },
              { id: "gyro", label: "Calibrate Gyroscope" },
              { id: "accel", label: "Calibrate Accelerometer" },
              { id: "mag", label: "Calibrate Compass (Mag)" },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  if (c.id === "accel") setAccelStep(0);
                  void runCal(c.id);
                }}
                className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 cursor-pointer"
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* 6-Axis Accelerometer Wizard */}
          {accelStep !== null && (
            <div className="rounded-xl bg-slate-900 border border-cyan-500/35 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between font-semibold text-cyan-300">
                <span>
                  6-Axis Accel Wizard · Step {accelStep + 1}/6
                </span>
                <button
                  type="button"
                  onClick={() => setAccelStep(null)}
                  className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-slate-200 font-mono">
                {
                  [
                    "Place vehicle LEVEL on flat surface",
                    "Place vehicle on its LEFT side",
                    "Place vehicle on its RIGHT side",
                    "Point vehicle NOSE DOWN",
                    "Point vehicle NOSE UP",
                    "Place vehicle UPSIDE DOWN (Back)",
                  ][accelStep]
                }
              </p>
              <button
                type="button"
                onClick={() => {
                  if (accelStep < 5) setAccelStep(accelStep + 1);
                  else {
                    setAccelStep(null);
                    setFeedback("6-Axis Accelerometer Calibration Wizard completed.");
                  }
                }}
                className="w-full py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold cursor-pointer"
              >
                {accelStep < 5 ? "Confirm Orientation & Next Step" : "Finish Accel Calibration"}
              </button>
            </div>
          )}

          {/* Radio Stick Min/Max Calibration */}
          <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">RC Radio Range Wizard</span>
            <button
              type="button"
              onClick={() => {
                if (!rcCalActive) {
                  setRcMin(rcChannels.slice(0, 4));
                  setRcMax(rcChannels.slice(0, 4));
                  setRcCalActive(true);
                  setFeedback("Move all RC sticks to extreme corners, then click Save RC Calibration.");
                } else {
                  setRcCalActive(false);
                  void Promise.all([
                    api.setVehicleParameter(sysId, "RC1_MIN", rcMin[0]),
                    api.setVehicleParameter(sysId, "RC1_MAX", rcMax[0]),
                    api.setVehicleParameter(sysId, "RC2_MIN", rcMin[1]),
                    api.setVehicleParameter(sysId, "RC2_MAX", rcMax[1]),
                    api.setVehicleParameter(sysId, "RC3_MIN", rcMin[2]),
                    api.setVehicleParameter(sysId, "RC3_MAX", rcMax[2]),
                    api.setVehicleParameter(sysId, "RC4_MIN", rcMin[3]),
                    api.setVehicleParameter(sysId, "RC4_MAX", rcMax[3]),
                  ])
                    .then(() =>
                      setFeedback(
                        `Saved RC1–4 Min [${rcMin.join(",")}] / Max [${rcMax.join(",")}] to SYSID ${sysId}.`
                      )
                    )
                    .catch((e) => setFeedback(String(e)));
                }
              }}
              className={`px-3 py-1 rounded-lg font-semibold border cursor-pointer ${
                rcCalActive
                  ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
              }`}
            >
              {rcCalActive ? "Save RC Calibration" : "Calibrate Radio Sticks"}
            </button>
          </div>

          {feedback && (
            <div className="rounded-lg bg-slate-900 border border-cyan-500/35 px-3 py-2 text-xs font-mono text-cyan-200">
              {feedback}
            </div>
          )}
        </div>
      </div>

      {/* RC Monitor & Motor Test Bench */}
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
            RC Input Channels (PWM)
          </h2>
          <div className="space-y-2">
            {rcChannels.map((pwm, i) => {
              const pct = Math.min(100, Math.max(0, ((pwm - 1000) / 1000) * 100));
              return (
                <div key={i} className="flex items-center gap-2.5 text-xs font-mono">
                  <span className="w-10 text-slate-400">CH{i + 1}</span>
                  <div className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-slate-200">{pwm}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-rose-500/30 bg-slate-950/85 p-4 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-rose-200">
            Motor Test Bench
          </h2>
          <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={propsRemoved}
              onChange={(e) => setPropsRemoved(e.target.checked)}
            />
            I confirm propellers are removed (safety interlock)
          </label>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Motor Index (1-8)</label>
              <input
                type="number"
                min={1}
                max={8}
                value={motorIdx}
                onChange={(e) => setMotorIdx(Number(e.target.value) || 1)}
                className="w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">
                Throttle ({throttlePct}%, max 25%)
              </label>
              <input
                type="range"
                min={5}
                max={25}
                value={throttlePct}
                onChange={(e) => setThrottlePct(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleMotorTest()}
            className="w-full py-2 rounded-lg text-xs font-semibold bg-rose-600/80 hover:bg-rose-500 text-white cursor-pointer"
          >
            Run 2s Motor Test
          </button>
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="text-[11px] text-slate-300 font-semibold">
              All-at-Once ESC Calibration (Fixes Uneven M1–M4 PWM)
            </div>
            <p className="text-[10px] text-slate-400">
              1. Remove propellers · 2. Click below (`ESC_CALIBRATION=3`) · 3. Unplug USB &amp; LiPo, then power LiPo to run ESC tones.
            </p>
            <button
              type="button"
              onClick={() => void handleEscCalibration()}
              className="w-full py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 cursor-pointer"
            >
              Arm ESC Calibration (ESC_CALIBRATION=3)
            </button>
          </div>
        </div>

        {/* Built-In Raspberry Pi 4 Camera Link & Live Video Preview */}
        <div className="rounded-2xl border border-cyan-500/30 bg-slate-950/85 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-200 flex items-center gap-2">
              <Video className="w-4 h-4 text-cyan-400" />
              Raspberry Pi 4 Camera Link (Auto UDP :5600)
            </h2>
            <select
              aria-label="Pi Sensor FOV"
              value={fovMode}
              onChange={(e) => setFovMode(e.target.value as "4:3" | "16:9")}
              className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-cyan-200"
            >
              <option value="4:3">4:3 Native (1280×960 · v1/v2/HQ)</option>
              <option value="16:9">16:9 Native (1280×720 · v3)</option>
            </select>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-400 whitespace-nowrap">GCS IP:</label>
            <input
              type="text"
              value={gcsIp}
              onChange={(e) => setGcsIp(e.target.value)}
              className="w-36 px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-cyan-200"
            />
            <button
              type="button"
              onClick={handleCopyPiCmd}
              className="flex-1 py-1.5 px-3 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedPiCmd ? "Copied Pi Setup Command!" : "Copy 1-Line Pi Auto-Setup"}
            </button>
          </div>
          <div className="rounded bg-black/70 border border-slate-800 px-2.5 py-1.5 text-[10px] font-mono text-slate-300 overflow-x-auto whitespace-nowrap">
            {piInstallCmd}
          </div>
          <VideoViewport active={true} />
        </div>

        {/* USB Gamepad / Joystick RC Override */}
        <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-4 space-y-3 md:col-span-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan-300 flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5" />
              USB Gamepad / Joystick Flight Control (RC_CHANNELS_OVERRIDE)
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-400">
                {gamepadName ?? (gamepadEnabled ? "Waiting for USB controller..." : "Standby")}
              </span>
              <button
                type="button"
                onClick={() => setGamepadEnabled((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  gamepadEnabled
                    ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
                }`}
              >
                {gamepadEnabled ? "Disable Joystick Override" : "Enable Joystick Override"}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-4 flex-wrap text-[11px] bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Stick Mode</span>
              <select
                value={joyMode}
                onChange={(e) => setJoyMode(e.target.value as "Mode2" | "Mode1")}
                className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-200 font-mono"
              >
                <option value="Mode2">Mode 2 (USA/IN)</option>
                <option value="Mode1">Mode 1</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Deadzone {joyDeadzonePct}%</span>
              <input
                type="range"
                min={0}
                max={20}
                value={joyDeadzonePct}
                onChange={(e) => setJoyDeadzonePct(Number(e.target.value))}
                className="w-24 accent-cyan-400"
              />
            </label>
            <div className="flex items-center gap-2 text-slate-300">
              {["Rev Roll", "Rev Pitch", "Rev Thr", "Rev Yaw"].map((lbl, idx) => (
                <label key={lbl} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={joyReverse[idx]}
                    onChange={() =>
                      setJoyReverse((prev) => {
                        const next = [...prev] as [boolean, boolean, boolean, boolean];
                        next[idx] = !next[idx];
                        return next;
                      })
                    }
                    className="accent-cyan-400"
                  />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>
            <span className="font-mono text-slate-400 ml-auto">
              Btns: A=LOITER · B=ALT_HOLD · X=LAND · Y=RTL
            </span>
          </div>

          <div className="grid grid-cols-4 gap-3 text-xs">
            {[
              { label: "CH1 Roll", val: gamepadSticks[0] },
              { label: "CH2 Pitch", val: gamepadSticks[1] },
              { label: "CH3 Throttle", val: gamepadSticks[2] },
              { label: "CH4 Yaw", val: gamepadSticks[3] },
            ].map((st) => {
              const pct = Math.max(0, Math.min(100, ((st.val - 1000) / 1000) * 100));
              return (
                <div key={st.label} className="rounded-lg bg-slate-950/75 border border-slate-800 p-2">
                  <div className="flex justify-between font-mono text-[11px] text-slate-300 mb-1">
                    <span>{st.label}</span>
                    <span className="text-cyan-300">{st.val} µs</span>
                  </div>
                  <div className="h-2 rounded bg-slate-900 overflow-hidden">
                    <div className="h-full bg-cyan-400 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
