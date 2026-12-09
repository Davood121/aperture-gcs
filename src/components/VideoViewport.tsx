import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BatteryCharging,
  Camera,
  Circle,
  Compass,
  Maximize2,
  Minimize2,
  Navigation,
  Radio,
  RefreshCw,
  Satellite,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { api, events, type Detection } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

type VisionFilter = "STD" | "NVG" | "IR";
type GridMode = "3x3" | "CROSS" | "OFF";

function formatRecDuration(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function haversineDistM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(a));
}

export function VideoViewport({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const { appendAiDetections, liveVehicles, selectedVehicleId, connected, linkQuality } =
    useGcsStore(
      useShallow((s) => ({
        appendAiDetections: s.appendAiDetections,
        liveVehicles: s.liveVehicles,
        selectedVehicleId: s.selectedVehicleId,
        connected: s.connected,
        linkQuality: s.linkQuality,
      }))
    );

  const vehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0];
  const sysId = vehicle?.id ?? selectedVehicleId;

  const [detections, setDetections] = useState<Detection[]>([]);
  const [resolution, setResolution] = useState<string>("WAITING RTP :5600");
  const [reconnecting, setReconnecting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [captureMode, setCaptureMode] = useState<"photo" | "video">("photo");
  const [showGuide, setShowGuide] = useState(true);
  const [gridMode, setGridMode] = useState<GridMode>("3x3");
  const [visionFilter, setVisionFilter] = useState<VisionFilter>("STD");
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
  const [fullscreenFpv, setFullscreenFpv] = useState(false);

  useEffect(() => {
    if (!recording) {
      setRecSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const handleToggleRecord = () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    const canvas = canvasRef.current;
    if (
      !canvas ||
      typeof canvas.captureStream !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      return;
    }
    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType: mime });
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aperture-video-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      chunksRef.current = [];
    };
    rec.start();
    recorderRef.current = rec;
    setRecording(true);
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `aperture-snapshot-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.png`;
    a.click();
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    setDetections([]);
    setResolution("RECONNECTING :5600...");
    try {
      await api.stopVideoStream();
      await api.startVideoStream(5600);
      setResolution("WAITING RTP :5600");
    } catch (e) {
      setResolution(`ERR: ${String(e)}`);
    } finally {
      setReconnecting(false);
    }
  };

  useEffect(() => {
    if (!active) {
      setDetections([]);
      return;
    }

    let unlistenFrame: (() => void) | undefined;
    let unlistenDet: (() => void) | undefined;
    let decoding = false;

    void events
      .onVideoFrame((frame) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (canvas.width !== frame.width || canvas.height !== frame.height) {
          canvas.width = frame.width;
          canvas.height = frame.height;
          setResolution(`${frame.width}×${frame.height}`);
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        if (frame.format === "jpeg") {
          if (decoding) return;
          decoding = true;
          const img = new Image();
          img.onload = () => {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            decoding = false;
          };
          img.onerror = () => {
            decoding = false;
          };
          img.src = `data:image/jpeg;base64,${frame.data}`;
          return;
        }

        const binary = atob(frame.data);
        const bytes = new Uint8ClampedArray(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const imageData = new ImageData(bytes, frame.width, frame.height);
        ctx.putImageData(imageData, 0, 0);
      })
      .then((fn) => {
        unlistenFrame = fn;
      });

    void events
      .onAiDetections((dets) => {
        setDetections(dets);
        if (dets.length > 0) {
          appendAiDetections(dets);
        }
      })
      .then((fn) => {
        unlistenDet = fn;
      });

    return () => {
      if (unlistenFrame) unlistenFrame();
      if (unlistenDet) unlistenDet();
    };
  }, [active, appendAiDetections]);

  const rollDeg = vehicle?.roll ?? 0;
  const pitchOffset = Math.max(-28, Math.min(28, (vehicle?.pitch ?? 0) * 1.1));
  const steerOffset = Math.max(-36, Math.min(36, rollDeg * 1.4));
  const filterStyle =
    visionFilter === "NVG"
      ? "sepia(1) hue-rotate(82deg) saturate(2.8) contrast(1.2)"
      : visionFilter === "IR"
        ? "contrast(1.45) saturate(2.2) hue-rotate(190deg) invert(0.12)"
        : "none";

  const batPct = Math.round(vehicle?.battery_remaining ?? 0);
  const sats = vehicle?.satellites ?? 0;
  const safeToFly = Boolean(vehicle && vehicle.ekf_healthy && vehicle.fix_type >= 3);
  const statusBannerText = !vehicle
    ? "Standby · Video Link Ready"
    : safeToFly
      ? "Safe to fly (GPS)"
      : vehicle.ekf_healthy
        ? "Attitude Mode (No 3D GPS)"
        : "Check EKF / Pre-Arm";
  const distHomeM = vehicle
    ? Math.round(
        haversineDistM(vehicle.home_lat, vehicle.home_lon, vehicle.lat, vehicle.lon)
      )
    : 0;
  const vsMs = vehicle?.sensors?.climb_ms ?? 0;
  const hsMs = vehicle?.groundspeed ?? 0;
  const altM = vehicle?.alt_relative ?? 0;

  return (
    <div
      className={
        fullscreenFpv
          ? "fixed inset-3 z-50 rounded-2xl bg-[#070b12] border border-cyan-500/45 p-2 flex flex-col shadow-[0_0_60px_rgba(0,0,0,0.9)]"
          : "rounded-xl bg-slate-900/75 border border-cyan-500/25 p-2"
      }
    >
      {/* Compact External Control Strip (keeps quick controls always reachable) */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap mb-1.5 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
            FPV Cam HUD
          </span>
          <span className="text-[10px] font-mono text-emerald-300">
            {resolution} · {detections.length} OBJ
          </span>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setShowGuide((g) => !g)}
            title="Toggle Backup/Landing Trajectory Guide"
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
              showGuide
                ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                : "bg-slate-800 text-slate-400 border-slate-700"
            }`}
          >
            Guide
          </button>
          <button
            type="button"
            onClick={() =>
              setGridMode((m) =>
                m === "3x3" ? "CROSS" : m === "CROSS" ? "OFF" : "3x3"
              )
            }
            title="Cycle Camera Grid Overlay"
            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            {gridMode}
          </button>
          <button
            type="button"
            onClick={() =>
              setVisionFilter((f) =>
                f === "STD" ? "NVG" : f === "NVG" ? "IR" : "STD"
              )
            }
            title="Cycle Optical / NVG / Thermal Vision Mode"
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
              visionFilter !== "STD"
                ? "bg-amber-500/20 text-amber-200 border-amber-500/45"
                : "bg-slate-800 text-slate-300 border-slate-700"
            }`}
          >
            {visionFilter}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => (z === 1 ? 2 : z === 2 ? 4 : 1))}
            title="Digital Zoom"
            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-slate-700 cursor-pointer"
          >
            {zoom}x
          </button>
          <button
            type="button"
            onClick={handleToggleRecord}
            title={
              recording ? "Stop & save .webm recording" : "Record live video (.webm)"
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border flex items-center gap-1 cursor-pointer ${
              recording
                ? "bg-rose-600/90 text-white border-rose-400 animate-pulse"
                : "bg-slate-800 hover:bg-slate-700 text-rose-300 border-rose-500/30"
            }`}
          >
            {recording ? (
              <Square className="w-2.5 h-2.5" />
            ) : (
              <Circle className="w-2.5 h-2.5 fill-current" />
            )}
            {recording ? "Stop Rec" : "Rec"}
          </button>
          <button
            type="button"
            onClick={handleSnapshot}
            title="Save PNG snapshot from live video canvas"
            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer"
          >
            <Camera className="w-3 h-3" />
            Snapshot
          </button>
          <button
            type="button"
            disabled={reconnecting}
            onClick={() => void handleReconnect()}
            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 disabled:opacity-50 cursor-pointer"
          >
            {reconnecting ? "..." : "Reconnect"}
          </button>
          <button
            type="button"
            onClick={() => setFullscreenFpv((f) => !f)}
            title={fullscreenFpv ? "Exit Fullscreen FPV" : "Expand DJI Fullscreen FPV"}
            className="p-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 cursor-pointer"
          >
            {fullscreenFpv ? (
              <Minimize2 className="w-3 h-3" />
            ) : (
              <Maximize2 className="w-3 h-3" />
            )}
          </button>
        </div>
      </div>

      {/* Main Video Frame with DJI GO 4 / Pilot-style Overlay */}
      <div
        className={`relative w-full rounded-lg border border-slate-800 bg-black overflow-hidden select-none ${
          fullscreenFpv ? "flex-1 min-h-0" : "aspect-video"
        }`}
      >
        <canvas
          ref={canvasRef}
          style={{
            filter: filterStyle,
            transform: `scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className="w-full h-full object-contain block transition-transform duration-150"
        />

        {/* 1. DJI Top Status Header + Battery Bar */}
        <div className="pointer-events-none absolute top-0 inset-x-0 z-10">
          <div className="h-7 bg-slate-950/85 backdrop-blur-md border-b border-white/10 flex items-center justify-between px-2 text-[10px] font-mono text-white">
            {/* Left: Mode & GPS */}
            <div className="flex items-center gap-2">
              <span className="px-1 py-0.5 rounded bg-white/10 text-[9px] text-slate-200">
                MODE
              </span>
              <span className="font-bold text-slate-100">
                {vehicle ? vehicle.flight_mode : "STANDBY"}
              </span>
              <span className="flex items-center gap-0.5 text-slate-300">
                <Satellite className="w-3 h-3 text-cyan-300" />
                {sats}
              </span>
            </div>

            {/* Center: Green / Amber Status Banner */}
            <div
              className={`px-3 py-0.5 rounded-sm font-sans font-semibold text-[11px] tracking-wide ${
                !vehicle
                  ? "bg-slate-800/90 text-slate-200"
                  : safeToFly
                    ? "bg-[#558b2f] text-white shadow-[0_0_10px_rgba(85,139,47,0.5)]"
                    : "bg-amber-600/90 text-white"
              }`}
            >
              {statusBannerText}
            </div>

            {/* Right: RC, HD Link, Battery */}
            <div className="flex items-center gap-2.5">
              <span className="hidden sm:flex items-center gap-0.5 text-slate-300">
                <Radio className="w-3 h-3 text-emerald-300" />
                {connected ? `${linkQuality}%` : "0%"}
              </span>
              <span className="hidden sm:inline px-1 rounded border border-white/25 text-[9px] text-cyan-200">
                HD
              </span>
              <span className="flex items-center gap-1 font-bold text-emerald-300">
                <BatteryCharging className="w-3.5 h-3.5" />
                {batPct}%
              </span>
            </div>
          </div>

          {/* Thin Battery Timeline Bar with H marker */}
          <div className="relative h-1 w-full bg-slate-800/90">
            <div
              className="h-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-400 transition-all"
              style={{ width: `${Math.max(8, Math.min(100, batPct || 100))}%` }}
            />
            <span className="absolute top-0 left-1/3 -translate-y-0.5 w-3 h-3 rounded-full bg-amber-400 text-[7px] font-bold text-slate-950 flex items-center justify-center shadow">
              H
            </span>
          </div>

          {/* Upper-Left Translucent Camera Exposure / Stats Pill */}
          <div className="mt-1.5 ml-2 inline-flex items-center gap-2.5 px-2 py-0.5 rounded bg-black/55 backdrop-blur-sm text-[9px] font-mono text-slate-200">
            <span>JPEG</span>
            <span className={recording ? "text-rose-400 font-bold" : ""}>
              {recording ? `● ${formatRecDuration(recSeconds)}` : "00:00"}
            </span>
            <span>{resolution}</span>
            <span className="text-emerald-300">AI {detections.length}</span>
          </div>
        </div>

        {/* 2. Center Horizon + Crosshair + Backup-Camera Trajectory Guide */}
        <svg
          viewBox="0 0 400 225"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          {gridMode === "3x3" && (
            <g stroke="rgba(255,255,255,0.16)" strokeWidth="0.7">
              <line x1="133.3" y1="0" x2="133.3" y2="225" />
              <line x1="266.6" y1="0" x2="266.6" y2="225" />
              <line x1="0" y1="75" x2="400" y2="75" />
              <line x1="0" y1="150" x2="400" y2="150" />
            </g>
          )}

          {/* Artificial Horizon Line */}
          <g transform={`translate(200 ${112.5 + pitchOffset}) rotate(${-rollDeg})`}>
            <line
              x1="-66"
              y1="0"
              x2="-22"
              y2="0"
              stroke="rgba(34,211,238,0.65)"
              strokeWidth="1.2"
            />
            <line
              x1="22"
              y1="0"
              x2="66"
              y2="0"
              stroke="rgba(34,211,238,0.65)"
              strokeWidth="1.2"
            />
          </g>

          {gridMode !== "OFF" && (
            <g stroke="rgba(34,211,238,0.85)" strokeWidth="1.2" fill="none">
              <circle cx="200" cy="112.5" r="7" strokeOpacity="0.6" />
              <line x1="186" y1="112.5" x2="195" y2="112.5" />
              <line x1="205" y1="112.5" x2="214" y2="112.5" />
              <line x1="200" y1="98.5" x2="200" y2="107.5" />
              <line x1="200" y1="117.5" x2="200" y2="126.5" />
            </g>
          )}

          {/* Automotive Backup-Camera / Landing Perspective Trajectory Guide */}
          {showGuide && (
            <g fill="none" strokeLinecap="round">
              <path
                d={`M ${135 + steerOffset * 0.35} 135 L ${108 + steerOffset * 0.2} 165`}
                stroke="#22c55e"
                strokeWidth="2"
                strokeOpacity="0.85"
              />
              <path
                d={`M ${265 + steerOffset * 0.35} 135 L ${292 + steerOffset * 0.2} 165`}
                stroke="#22c55e"
                strokeWidth="2"
                strokeOpacity="0.85"
              />
              <line
                x1={135 + steerOffset * 0.35}
                y1="135"
                x2={265 + steerOffset * 0.35}
                y2="135"
                stroke="#22c55e"
                strokeWidth="1.4"
                strokeDasharray="4 4"
                strokeOpacity="0.75"
              />
              <text
                x={270 + steerOffset * 0.35}
                y="138"
                fill="#4ade80"
                fontSize="8"
                fontFamily="monospace"
              >
                10m
              </text>

              <path
                d={`M ${108 + steerOffset * 0.2} 165 L ${84 + steerOffset * 0.1} 192`}
                stroke="#f59e0b"
                strokeWidth="2.2"
                strokeOpacity="0.9"
              />
              <path
                d={`M ${292 + steerOffset * 0.2} 165 L ${316 + steerOffset * 0.1} 192`}
                stroke="#f59e0b"
                strokeWidth="2.2"
                strokeOpacity="0.9"
              />
              <line
                x1={108 + steerOffset * 0.2}
                y1="165"
                x2={292 + steerOffset * 0.2}
                y2="165"
                stroke="#f59e0b"
                strokeWidth="1.4"
                strokeDasharray="5 4"
                strokeOpacity="0.8"
              />
              <text
                x={297 + steerOffset * 0.2}
                y="168"
                fill="#fbbf24"
                fontSize="8"
                fontFamily="monospace"
              >
                5m
              </text>

              <path
                d={`M ${84 + steerOffset * 0.1} 192 L 66 214`}
                stroke="#ef4444"
                strokeWidth="2.5"
                strokeOpacity="0.95"
              />
              <path
                d={`M ${316 + steerOffset * 0.1} 192 L 334 214`}
                stroke="#ef4444"
                strokeWidth="2.5"
                strokeOpacity="0.95"
              />
              <line
                x1="66"
                y1="214"
                x2="334"
                y2="214"
                stroke="#ef4444"
                strokeWidth="2"
                strokeOpacity="0.9"
              />
              <text
                x="339"
                y="216"
                fill="#f87171"
                fontSize="8"
                fontFamily="monospace"
              >
                2m
              </text>
            </g>
          )}
        </svg>

        {/* 3. Left Circular DJI Flight Action Buttons (Fullscreen or roomy view) */}
        <div
          className={`absolute left-2 top-16 z-10 flex-col gap-2 ${
            fullscreenFpv ? "flex" : "hidden sm:flex"
          }`}
        >
          <button
            type="button"
            onClick={() => void api.takeoff(sysId, 10)}
            title="Auto Takeoff 10m"
            className="w-7 h-7 rounded-full bg-black/55 hover:bg-cyan-500/35 border border-white/25 flex items-center justify-center text-white cursor-pointer backdrop-blur-sm"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void api.returnToLaunch(sysId)}
            title="Return To Home (RTL)"
            className="w-7 h-7 rounded-full bg-black/55 hover:bg-rose-500/45 border border-white/25 flex items-center justify-center text-white cursor-pointer backdrop-blur-sm"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4. Right Vertical DJI Camera Dock */}
        <div className="absolute right-2 top-12 z-10 w-10 rounded-xl bg-black/60 backdrop-blur-md border border-white/15 py-2 flex flex-col items-center gap-2 text-white">
          <button
            type="button"
            onClick={() =>
              setVisionFilter((f) =>
                f === "STD" ? "NVG" : f === "NVG" ? "IR" : "STD"
              )
            }
            className="text-[8px] font-mono font-bold px-1 py-0.5 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            {visionFilter}
          </button>

          {/* Photo / Video Mode Pill */}
          <button
            type="button"
            onClick={() =>
              setCaptureMode((m) => (m === "photo" ? "video" : "photo"))
            }
            title="Switch Photo / Video Shutter Mode"
            className="w-7 h-3.5 rounded-full bg-slate-800 border border-white/25 flex items-center px-0.5 cursor-pointer"
          >
            <span
              className={`w-2.5 h-2.5 rounded-full bg-white transition-transform ${
                captureMode === "video" ? "translate-x-3 bg-rose-400" : ""
              }`}
            />
          </button>

          {/* Main DJI Circular Shutter / Record Button */}
          <button
            type="button"
            onClick={
              captureMode === "photo" ? handleSnapshot : handleToggleRecord
            }
            title={
              captureMode === "photo" ? "Capture Photo" : "Start/Stop Recording"
            }
            className="w-8 h-8 rounded-full border-2 border-white flex items-center justify-center bg-black/30 hover:scale-105 transition-transform cursor-pointer"
          >
            {captureMode === "photo" ? (
              <span className="w-6 h-6 rounded-full bg-white" />
            ) : recording ? (
              <span className="w-3.5 h-3.5 rounded-sm bg-rose-500 animate-pulse" />
            ) : (
              <span className="w-5 h-5 rounded-full bg-rose-500" />
            )}
          </button>

          <button
            type="button"
            disabled={reconnecting}
            onClick={() => void handleReconnect()}
            title="Reconnect Camera Stream"
            className="p-1 rounded hover:bg-white/15 text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${reconnecting ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowGuide((g) => !g)}
            title="Toggle Landing Guide"
            className={`p-1 rounded hover:bg-white/15 cursor-pointer ${
              showGuide ? "text-emerald-400" : "text-slate-400"
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
          </button>
        </div>

        {/* 5. YOLOv8 AI Bounding Boxes */}
        <div className="pointer-events-none absolute inset-0">
          {detections.map((det, idx) => {
            const [x1, y1, x2, y2] = det.bbox;
            const left = `${(x1 * 100).toFixed(2)}%`;
            const top = `${(y1 * 100).toFixed(2)}%`;
            const width = `${((x2 - x1) * 100).toFixed(2)}%`;
            const height = `${((y2 - y1) * 100).toFixed(2)}%`;

            return (
              <div
                key={`${det.class}-${idx}`}
                style={{ left, top, width, height }}
                className="absolute border-2 border-[#39ff14] shadow-[0_0_8px_rgba(57,255,20,0.45)]"
              >
                <span className="inline-block -translate-y-full bg-black/90 text-[#39ff14] text-[10px] font-mono font-bold px-1 py-0.5 leading-none">
                  {det.class} {det.confidence.toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>

        {/* 6. Bottom-Left DJI Attitude Radar & Flight Readouts */}
        <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 z-10 flex items-end justify-between gap-2">
          <div className="flex items-end gap-2">
            {/* Circular Attitude Radar */}
            <div className="relative w-11 h-11 rounded-full bg-cyan-950/75 border border-cyan-400/50 backdrop-blur-md flex items-center justify-center shadow-[0_0_12px_rgba(34,211,238,0.25)] shrink-0">
              <div className="w-7 h-7 rounded-full border border-cyan-400/30 flex items-center justify-center">
                <Navigation
                  className="w-3.5 h-3.5 text-emerald-400"
                  style={{ transform: `rotate(${vehicle?.yaw ?? 0}deg)` }}
                />
              </div>
              <span className="absolute -bottom-0.5 text-[7px] font-mono text-cyan-200 bg-black/80 px-1 rounded">
                {Math.round(vehicle?.yaw ?? 0)}°
              </span>
            </div>

            {/* V.S / H.S / H / D Readout Strip */}
            <div className="px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-sm border border-white/10 flex items-center gap-3 text-[10px] font-mono text-white">
              <span>
                V.S <strong className="text-cyan-300">{vsMs.toFixed(1)}M/S</strong>
              </span>
              <span>
                H.S <strong className="text-emerald-300">{hsMs.toFixed(1)}M/S</strong>
              </span>
              <span>
                H <strong className="text-amber-300">{altM.toFixed(1)}M</strong>
              </span>
              <span>
                D <strong className="text-sky-300">{distHomeM}M</strong>
              </span>
            </div>
          </div>

          {/* Bottom-Right Compact Radar/Home Card (when Fullscreen FPV) */}
          {fullscreenFpv && (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-cyan-500/35 backdrop-blur-md flex items-center gap-2 text-[10px] font-mono text-slate-200">
              <Compass className="w-3.5 h-3.5 text-cyan-400" />
              <span>HOME {distHomeM}m</span>
              <span className="text-amber-300">H</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
