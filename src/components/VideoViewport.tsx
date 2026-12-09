import { useEffect, useRef, useState } from "react";
import { Camera, Circle, Square } from "lucide-react";
import { api, events, type Detection } from "../lib/ipc";
import { useGcsStore } from "../store/gcsStore";

export function VideoViewport({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const appendAiDetections = useGcsStore((s) => s.appendAiDetections);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [resolution, setResolution] = useState<string>("WAITING RTP :5600");
  const [reconnecting, setReconnecting] = useState(false);
  const [recording, setRecording] = useState(false);

  const handleToggleRecord = () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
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
  }, [active]);

  return (
    <div className="rounded-xl bg-slate-900/75 border border-slate-800/90 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          EO/IR Video + AI Overlay
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-emerald-300">
            {resolution} · {detections.length} OBJ
          </span>
          <button
            type="button"
            onClick={handleToggleRecord}
            title={recording ? "Stop & save .webm recording" : "Record live video (.webm)"}
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border flex items-center gap-1 cursor-pointer ${
              recording
                ? "bg-rose-600/90 text-white border-rose-400 animate-pulse"
                : "bg-slate-800 hover:bg-slate-700 text-rose-300 border-rose-500/30"
            }`}
          >
            {recording ? <Square className="w-2.5 h-2.5" /> : <Circle className="w-2.5 h-2.5 fill-current" />}
            {recording ? "Stop Rec" : "Rec"}
          </button>
          <button
            type="button"
            onClick={handleSnapshot}
            title="Save PNG snapshot from live video canvas"
            className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer"
          >
            <Camera className="w-3 h-3" />
            Snapshot
          </button>
          <button
            type="button"
            disabled={reconnecting}
            onClick={() => void handleReconnect()}
            className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 disabled:opacity-50 cursor-pointer"
          >
            {reconnecting ? "..." : "Reconnect"}
          </button>
        </div>
      </div>

      <div className="relative w-full aspect-video rounded-lg border border-slate-800 bg-black overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-full object-contain block"
        />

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
      </div>
    </div>
  );
}
