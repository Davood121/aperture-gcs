import type { SensorSuite, VehicleTelemetry, Waypoint } from "./ipc";

export interface AiHeadsUp {
  id: string;
  timestampIst: string;
  code: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  action: string;
  sysId: number;
}

export interface AiReportEntry {
  id: string;
  timestampIst: string;
  sysId: number;
  lat: number;
  lon: number;
  altM: number;
  speedMs: number;
  mode: string;
  armed: boolean;
  summary: string;
  kind: "phase" | "heads_up" | "location";
}

const SENSOR_NAMES: { bit: number; name: string }[] = [
  { bit: 1 << 0, name: "3D Gyro" },
  { bit: 1 << 1, name: "3D Accel" },
  { bit: 1 << 2, name: "Compass" },
  { bit: 1 << 3, name: "Barometer" },
  { bit: 1 << 4, name: "Airspeed" },
  { bit: 1 << 5, name: "GPS" },
  { bit: 1 << 6, name: "Optical Flow" },
  { bit: 1 << 8, name: "Rangefinder" },
  { bit: 1 << 15, name: "Motor Outputs" },
  { bit: 1 << 16, name: "RC Receiver" },
  { bit: 1 << 21, name: "AHRS / EKF" },
  { bit: 1 << 24, name: "Geofence" },
];

export function formatIstNow(date = new Date()): string {
  const ist = new Date(date.getTime() + 5.5 * 3_600_000);
  return ist.toISOString().slice(11, 19) + " IST";
}

export function analyzeVehicleTelemetry(
  v: VehicleTelemetry,
  prev?: VehicleTelemetry
): {
  situationSummary: string;
  healthScore: number;
  headsUps: Omit<AiHeadsUp, "id" | "timestampIst">[];
  phaseChanged: boolean;
} {
  const s: SensorSuite | undefined = v.sensors;
  const headsUps: Omit<AiHeadsUp, "id" | "timestampIst">[] = [];
  let healthScore = 100;

  const hasCoords = Math.abs(v.lat) > 0.0001 || Math.abs(v.lon) > 0.0001;
  const posText = hasCoords
    ? `${v.lat.toFixed(5)}°N, ${v.lon.toFixed(5)}°E`
    : "No GPS lock (bench/indoor)";
  const activity = !v.armed
    ? `Standby on ground (${v.flight_mode})`
    : v.flight_mode === "AUTO"
      ? `Executing AUTO mission (WP #${v.mission_seq})`
      : v.flight_mode === "RTL"
        ? "Returning to launch (RTL)"
        : v.groundspeed > 0.8
          ? `Flying ${v.flight_mode} at ${v.groundspeed.toFixed(1)} m/s`
          : `Hovering / Holding in ${v.flight_mode}`;

  const situationSummary = `SYSID ${v.id}: ${activity} · ${posText} · ALT ${v.alt_relative.toFixed(1)}m AGL · BAT ${v.battery_remaining}% (${v.battery_voltage.toFixed(1)}V)`;

  // 1. SYS_STATUS Sensor Matrix faults
  if (s && s.sensors_present > 0) {
    const faulted = SENSOR_NAMES.filter(
      (item) => (s.sensors_present & item.bit) !== 0 && (s.sensors_health & item.bit) === 0
    );
    if (faulted.length > 0) {
      healthScore -= 25;
      headsUps.push({
        code: `SENSOR_FAULT_${faulted.map((f) => f.name).join("_")}`,
        severity: v.armed ? "critical" : "warning",
        title: `Sensor Fault: ${faulted.map((f) => f.name).join(", ")}`,
        detail: `Flight controller reports unhealthy bit(s) in SYS_STATUS while in ${v.flight_mode}.`,
        action: v.armed
          ? "Hold position or switch to ALT_HOLD/LAND immediately."
          : "Inspect sensor wiring/calibration before arming.",
        sysId: v.id,
      });
    }
  }

  // 2. Vibration & Clipping
  const maxVibe = Math.max(v.vibe_x, v.vibe_y, v.vibe_z);
  const clipTotal = s ? s.vibe_clipping[0] + s.vibe_clipping[1] + s.vibe_clipping[2] : 0;
  if (maxVibe > 60 || clipTotal > 10) {
    healthScore -= 25;
    headsUps.push({
      code: "HIGH_VIBE_CRIT",
      severity: "critical",
      title: `Severe Vibration (${maxVibe.toFixed(1)} m/s², clips ${clipTotal})`,
      detail: `High mechanical vibration can cause IMU clipping and EKF altitude/attitude divergence.`,
      action: "Land as soon as safe; balance propellers and check FC foam mounts.",
      sysId: v.id,
    });
  } else if (maxVibe > 30 || clipTotal > 0) {
    healthScore -= 10;
    headsUps.push({
      code: "HIGH_VIBE_WARN",
      severity: "warning",
      title: `Elevated Vibration (${maxVibe.toFixed(1)} m/s²)`,
      detail: `Vibration X/Y/Z = ${v.vibe_x.toFixed(1)} / ${v.vibe_y.toFixed(1)} / ${v.vibe_z.toFixed(1)} m/s².`,
      action: "Monitor altitude hold stability; inspect props after landing.",
      sysId: v.id,
    });
  }

  // 3. EKF & GPS mid-flight degradation
  if (!v.ekf_healthy) {
    healthScore -= 25;
    headsUps.push({
      code: "EKF_UNHEALTHY",
      severity: v.armed ? "critical" : "warning",
      title: "EKF Navigation Unhealthy",
      detail: `EKF flags failed at ${posText} (${v.alt_relative.toFixed(1)}m AGL).`,
      action: v.armed
        ? "Switch to STABILIZE or ALT_HOLD and land manually if drift occurs."
        : "Wait for EKF convergence or recalibrate compass/IMU.",
      sysId: v.id,
    });
  } else if (
    s &&
    (s.ekf_pos_h_var > 0.8 || s.ekf_vel_var > 0.8 || s.ekf_compass_var > 0.8)
  ) {
    healthScore -= 12;
    headsUps.push({
      code: "EKF_HIGH_VAR",
      severity: "warning",
      title: "High EKF / Compass Variance",
      detail: `Vel=${s.ekf_vel_var.toFixed(2)} PosH=${s.ekf_pos_h_var.toFixed(2)} Mag=${s.ekf_compass_var.toFixed(2)}.`,
      action: "Check for nearby magnetic interference or GPS multipath.",
      sysId: v.id,
    });
  }

  if (v.armed && (v.fix_type < 3 || v.satellites < 6 || (s && s.gps_hdop > 2.2))) {
    healthScore -= 20;
    headsUps.push({
      code: "GPS_DEGRADED_AIR",
      severity: "critical",
      title: `Mid-Flight GPS Degraded (Fix ${v.fix_type}, ${v.satellites} sats)`,
      detail: `HDOP=${s ? s.gps_hdop.toFixed(2) : "N/A"} while airborne in ${v.flight_mode}.`,
      action: "Do not rely on LOITER/AUTO; switch to ALT_HOLD and bring aircraft home.",
      sysId: v.id,
    });
  }

  // 4. Battery Reserve
  if (v.battery_voltage > 0.5 && v.battery_remaining <= 15) {
    healthScore -= 25;
    headsUps.push({
      code: "BAT_CRITICAL",
      severity: "critical",
      title: `Critical Battery ${v.battery_remaining}% (${v.battery_voltage.toFixed(1)}V)`,
      detail: `Immediate power exhaustion risk at ${v.alt_relative.toFixed(1)}m AGL.`,
      action: "Initiate RTL or LAND immediately.",
      sysId: v.id,
    });
  } else if (v.battery_voltage > 0.5 && v.battery_remaining <= 25) {
    healthScore -= 12;
    headsUps.push({
      code: "BAT_LOW",
      severity: "warning",
      title: `Low Battery ${v.battery_remaining}% (${v.battery_voltage.toFixed(1)}V)`,
      detail: `Reserve below 25% threshold.`,
      action: "Plan return to launch soon.",
      sysId: v.id,
    });
  }

  // 5. FC CPU Load, RAM & Telemetry Link Drops
  const cpuLoad = s?.cpu_load_pct ?? 0;
  const freeRam = s?.fc_freemem_kb ?? 0;
  if (cpuLoad > 80) {
    healthScore -= 10;
    headsUps.push({
      code: "FC_CPU_HIGH",
      severity: "warning",
      title: `Flight Controller CPU Overload (${cpuLoad.toFixed(0)}%)`,
      detail: `High CPU load can cause MAVLink stream or loop rate jitter.`,
      action: "Disable unused logging/scripts if load stays above 85%.",
      sysId: v.id,
    });
  }
  if (freeRam > 0 && freeRam < 12) {
    healthScore -= 8;
    headsUps.push({
      code: "FC_RAM_LOW",
      severity: "warning",
      title: `Low FC Memory (${freeRam.toFixed(1)} KB free)`,
      detail: `Flight controller heap headroom is tight.`,
      action: "Avoid enabling extra Lua scripts or high-rate streams mid-flight.",
      sysId: v.id,
    });
  }
  if (s && s.drop_rate_comm_pct > 5) {
    healthScore -= 10;
    headsUps.push({
      code: "LINK_DROPS",
      severity: "warning",
      title: `MAVLink Packet Loss (${s.drop_rate_comm_pct.toFixed(1)}%)`,
      detail: `Telemetry link drop rate elevated.`,
      action: "Check antenna orientation or reduce range.",
      sysId: v.id,
    });
  }

  // 6. Motor / ESC Imbalance while armed
  if (v.armed) {
    const activeMotors = v.motor_outputs.slice(0, 4).filter((pwm) => pwm > 1050);
    if (activeMotors.length >= 4) {
      const spread = Math.max(...activeMotors) - Math.min(...activeMotors);
      if (spread > 320) {
        healthScore -= 12;
        headsUps.push({
          code: "ESC_IMBALANCE",
          severity: "warning",
          title: `Motor Output Imbalance (${spread} µs spread)`,
          detail: `M1–M4 PWM = [${activeMotors.join(", ")}].`,
          action: "Check center of gravity, bent prop, or ESC calibration.",
          sysId: v.id,
        });
      }
    }
  }

  const phaseChanged =
    !prev ||
    prev.armed !== v.armed ||
    prev.flight_mode !== v.flight_mode ||
    prev.mission_seq !== v.mission_seq;

  return {
    situationSummary,
    healthScore: Math.max(0, Math.min(100, healthScore)),
    headsUps,
    phaseChanged,
  };
}

export function answerAiQuestion(
  question: string,
  v?: VehicleTelemetry,
  headsUps: AiHeadsUp[] = [],
  report: AiReportEntry[] = []
): string {
  if (!v) {
    return "No live flight controller telemetry is connected yet. Connect a MAVLink UDP or Serial link and I will continuously monitor all sensors, track aircraft location, and raise mid-way heads-up alerts.";
  }
  const q = question.toLowerCase();
  const s = v.sensors;
  const maxVibe = Math.max(v.vibe_x, v.vibe_y, v.vibe_z);

  if (q.includes("where") || q.includes("location") || q.includes("doing")) {
    return `SYSID ${v.id} is currently ${v.armed ? "ARMED" : "DISARMED"} in ${v.flight_mode} mode at ${v.lat.toFixed(5)}°N, ${v.lon.toFixed(5)}°E, altitude ${v.alt_relative.toFixed(1)}m AGL (${v.alt_msl.toFixed(1)}m MSL), groundspeed ${v.groundspeed.toFixed(1)} m/s, yaw ${Math.round(v.yaw)}°.`;
  }

  if (q.includes("error") || q.includes("heads") || q.includes("issue") || q.includes("fault")) {
    if (headsUps.length === 0) {
      return `No mid-way errors or anomalies detected so far across ${report.length} logged report checkpoints. All present sensors and EKF look clean.`;
    }
    const latest = headsUps.slice(0, 3).map((h) => `[${h.timestampIst}] ${h.title} -> ${h.action}`);
    return `Detected ${headsUps.length} mid-way heads-up(s). Most recent:\n` + latest.join("\n");
  }

  if (q.includes("bat") || q.includes("motor") || q.includes("esc") || q.includes("vibe")) {
    return `Power: ${v.battery_remaining}% (${v.battery_voltage.toFixed(2)}V, ${s?.battery_current_a?.toFixed(1) ?? "0.0"}A). Motors M1-M4: [${v.motor_outputs.slice(0, 4).join(", ")}] µs. Max vibration: ${maxVibe.toFixed(2)} m/s² (clips: ${s ? s.vibe_clipping.join("/") : "0/0/0"}).`;
  }

  if (q.includes("sensor") || q.includes("ekf") || q.includes("gps") || q.includes("cpu")) {
    return `GPS: Fix ${v.fix_type}, ${v.satellites} sats, HDOP ${s?.gps_hdop?.toFixed(2) ?? "N/A"}. EKF: ${v.ekf_healthy ? "HEALTHY" : "UNHEALTHY"} (velVar=${s?.ekf_vel_var?.toFixed(3) ?? "0"}, posH=${s?.ekf_pos_h_var?.toFixed(3) ?? "0"}). Baro: ${s?.press_abs_hpa?.toFixed(1) ?? "0"} hPa (${s?.baro_temp_c?.toFixed(1) ?? "0"}°C). FC CPU: ${(s?.cpu_load_pct ?? 0).toFixed(1)}%, Free RAM: ${(s?.fc_freemem_kb ?? 0).toFixed(1)} KB.`;
  }

  const analysis = analyzeVehicleTelemetry(v);
  return `${analysis.situationSummary}. Overall AI Health Score: ${analysis.healthScore}/100. Active mid-way alerts: ${headsUps.length}. Ask about sensors, errors, battery/motors, or current location.`;
}

export function buildLiveAiReportHtml(
  v: VehicleTelemetry | undefined,
  report: AiReportEntry[],
  headsUps: AiHeadsUp[]
): string {
  const rows = report
    .map(
      (r) =>
        `<tr><td>${r.timestampIst}</td><td>${r.kind.toUpperCase()}</td><td>${r.mode} (${r.armed ? "ARMED" : "SAFE"})</td><td>${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</td><td>${r.altM.toFixed(1)}m / ${r.speedMs.toFixed(1)}m/s</td><td>${r.summary}</td></tr>`
    )
    .join("");
  const alertsHtml =
    headsUps.length === 0
      ? "<p>No mid-way errors detected.</p>"
      : `<ul>${headsUps
          .map(
            (h) =>
              `<li><strong>[${h.timestampIst}] [${h.severity.toUpperCase()}] ${h.title}</strong> — ${h.detail} <em>Action: ${h.action}</em></li>`
          )
          .join("")}</ul>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Aperture GCS PRO — Live AI Flight Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 28px; color: #0f172a; }
    h1 { color: #0369a1; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; }
  </style>
</head>
<body>
  <h1>Aperture GCS PRO — Live AI Diagnostic &amp; Flight Report</h1>
  <p>Generated: ${formatIstNow()} · Active Vehicle: ${v ? `SYSID ${v.id} (${v.flight_mode})` : "Disconnected"}</p>
  <h2>Mid-Way Heads-Up Alerts (${headsUps.length})</h2>
  ${alertsHtml}
  <h2>Flight Timeline (${report.length} entries)</h2>
  <table>
    <thead><tr><th>Time (IST)</th><th>Type</th><th>Mode</th><th>Location</th><th>Alt / Spd</th><th>AI Observation</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}

export function generateAiMissionWaypoints(
  prompt: string,
  centerLat: number,
  centerLon: number
): { name: string; task: "Survey"; waypoints: Waypoint[] } {
  const lower = prompt.toLowerCase();
  const altMatch = lower.match(/(?:at|alt|altitude)\s*(\d+)\s*m|(\d+)\s*m\s*alt/);
  const alt = Math.max(5, Math.min(200, Number(altMatch?.[1] ?? altMatch?.[2] ?? 30)));
  const sizeMatch = lower.match(/(\d+)\s*m\s*(?:box|square|survey|grid|orbit|circle|radius|area)?/);
  const spanM = Math.max(20, Math.min(500, Number(sizeMatch?.[1] ?? 60)));
  const halfM = spanM / 2;
  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));

  const toWps = (offsets: [number, number][], cmds?: string[]): Waypoint[] =>
    offsets.map(([northM, eastM], idx) => ({
      seq: idx,
      lat: centerLat + northM / 111111,
      lon: centerLon + eastM / (111111 * cosLat),
      alt_relative: alt,
      speed_ms: 8,
      loiter_sec: 0,
      command: cmds?.[idx] ?? "WAYPOINT",
    }));

  if (lower.includes("orbit") || lower.includes("circle")) {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const th = (i / 8) * Math.PI * 2;
      pts.push([Math.sin(th) * spanM, Math.cos(th) * spanM]);
    }
    return {
      name: `AI Orbit ${spanM}m @ ${alt}m`,
      task: "Survey",
      waypoints: toWps(pts),
    };
  }

  if (lower.includes("survey") || lower.includes("grid")) {
    const step = spanM / 3;
    const pts: [number, number][] = [
      [-halfM, -halfM],
      [halfM, -halfM],
      [halfM, -halfM + step],
      [-halfM, -halfM + step],
      [-halfM, halfM - step],
      [halfM, halfM - step],
      [halfM, halfM],
      [-halfM, halfM],
    ];
    return {
      name: `AI Survey ${spanM}m @ ${alt}m`,
      task: "Survey",
      waypoints: toWps(pts),
    };
  }

  return {
    name: `AI Box Recon ${spanM}m @ ${alt}m`,
    task: "Survey",
    waypoints: toWps(
      [
        [-halfM, -halfM],
        [halfM, -halfM],
        [halfM, halfM],
        [-halfM, halfM],
        [0, 0],
      ],
      ["TAKEOFF", "WAYPOINT", "WAYPOINT", "WAYPOINT", "RTL"]
    ),
  };
}
