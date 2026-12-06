import { useEffect, useRef, useState } from "react";
import { events, type Detection } from "../lib/ipc";

export function VideoViewport({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [resolution, setResolution] = useState<string>("WAITING RTP :5600");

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
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          EO/IR Video + AI Overlay
        </span>
        <span className="text-[10px] font-mono text-emerald-300">
          {resolution} · {detections.length} OBJ
        </span>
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
