import { useEffect, useRef, useState } from "react";
import { Camera, Circle, Maximize2, Minimize2, Square } from "lucide-react";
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

export function VideoViewport({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const { appendAiDetections, liveVehicles, selectedVehicleId } = useGcsStore(
    useShallow((s) => ({
      appendAiDetections: s.appendAiDetections,
      liveVehicles: s.liveVehicles,
      selectedVehicleId: s.selectedVehicleId,
    }))
  );

  const vehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId) ?? liveVehicles[0];

  const [detections, setDetections] = useState<Detection[]>([]);
  const [resolution, setResolution] = useState<string>("WAITING RTP :5600");
  const [reconnecting, setReconnecting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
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

  return (
    <div
      className={
        fullscreenFpv
          ? "fixed inset-4 z-50 rounded-2xl bg-[#050a14]/98 border border-cyan-500/45 p-4 flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.85)]"
          : "rounded-xl bg-slate-900/75 border border-cyan-500/25 p-2.5"
      }
    >
      {/* Top Camera Control Strip */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap mb-2">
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
            title={fullscreenFpv ? "Exit Fullscreen FPV" : "Expand Fullscreen FPV"}
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 cursor-pointer"
          >
            {fullscreenFpv ? (
              <Minimize2 className="w-3 h-3" />
            ) : (
              <Maximize2 className="w-3 h-3" />
            )}
          </button>
        </div>
      </div>

      {/* Main Video Frame + DJI / Backup-Camera HUD Overlay */}
      <div
        className={`relative w-full rounded-xl border border-cyan-500/30 bg-black overflow-hidden ${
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

        {/* Top DJI Translucent OSD Telemetry Ribbon */}
        <div className="pointer-events-none absolute top-0 inset-x-0 px-2.5 py-1.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between text-[10px] font-mono">
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/25 border border-cyan-400/50 text-cyan-100 font-bold">
              {vehicle ? vehicle.flight_mode : "STANDBY"}
            </span>
            {vehicle?.armed && (
              <span className="px-1.5 py-0.5 rounded bg-rose-600/80 text-white font-bold">
                ARMED
              </span>
            )}
            <span className="text-slate-200">
              GPS {vehicle?.satellites ?? 0} SAT
            </span>
          </div>
          <div className="flex items-center gap-2">
            {recording && (
              <span className="px-1.5 py-0.5 rounded bg-rose-600/90 text-white font-bold">
                ● REC {formatRecDuration(recSeconds)}
              </span>
            )}
            <span className="text-amber-300 font-semibold">
              BAT {vehicle ? `${Math.round(vehicle.battery_remaining)}% (${vehicle.battery_voltage.toFixed(1)}V)` : "--"}
            </span>
          </div>
        </div>

        {/* Center Horizon + Rule-of-Thirds + Crosshair Reticle */}
        <svg
          viewBox="0 0 400 225"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          {/* Rule-of-Thirds Grid */}
          {gridMode === "3x3" && (
            <g stroke="rgba(255,255,255,0.16)" strokeWidth="0.7">
              <line x1="133.3" y1="0" x2="133.3" y2="225" />
              <line x1="266.6" y1="0" x2="266.6" y2="225" />
              <line x1="0" y1="75" x2="400" y2="75" />
              <line x1="0" y1="150" x2="400" y2="150" />
            </g>
          )}

          {/* Artificial Horizon Line */}
          <g
            transform={`translate(200 ${112.5 + pitchOffset}) rotate(${-rollDeg})`}
          >
            <line
              x1="-70"
              y1="0"
              x2="-24"
              y2="0"
              stroke="rgba(34,211,238,0.65)"
              strokeWidth="1.2"
            />
            <line
              x1="24"
              y1="0"
              x2="70"
              y2="0"
              stroke="rgba(34,211,238,0.65)"
              strokeWidth="1.2"
            />
          </g>

          {/* Center Precision Reticle */}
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
              {/* Green Safe Far Corridor (10m -> 5m) */}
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
                strokeWidth="1.5"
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

              {/* Amber Approach Zone (5m -> 2m) */}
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
                strokeWidth="1.5"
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

              {/* Red Touchdown / Caution Zone (2m -> Ground) */}
              <path
                d={`M ${84 + steerOffset * 0.1} 192 L 66 214`}
                stroke="#ef4444"
                strokeWidth="2.6"
                strokeOpacity="0.95"
              />
              <path
                d={`M ${316 + steerOffset * 0.1} 192 L 334 214`}
                stroke="#ef4444"
                strokeWidth="2.6"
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

        {/* AI Bounding Box Overlay */}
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

        {/* Bottom DJI Translucent Telemetry Bar */}
        <div className="pointer-events-none absolute bottom-0 inset-x-0 px-2.5 py-1 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between text-[10px] font-mono text-slate-200">
          <div className="flex items-center gap-3">
            <span>
              H <strong className="text-cyan-300">{(vehicle?.alt_relative ?? 0).toFixed(1)}m</strong>
            </span>
            <span>
              SPD <strong className="text-emerald-300">{(vehicle?.groundspeed ?? 0).toFixed(1)}m/s</strong>
            </span>
            <span>
              V.S <strong className="text-sky-300">{(vehicle?.sensors?.climb_ms ?? 0).toFixed(1)}m/s</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <span>HDG {Math.round(vehicle?.yaw ?? 0)}°</span>
            <span className="text-cyan-400">YOLOv8</span>
          </div>
        </div>
      </div>
    </div>
  );
}
