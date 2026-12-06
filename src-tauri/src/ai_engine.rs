use std::path::PathBuf;
use std::sync::Arc;

use ort::session::Session;
use ort::value::Tensor;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::sync::watch;

use crate::video_engine::RawVideoFrame;

#[derive(Debug, Clone, Serialize)]
pub struct Detection {
    pub class: String,
    pub bbox: [f32; 4], // normalized [x1, y1, x2, y2] in 0.0..1.0
    pub confidence: f32,
}

pub fn resolve_model_path() -> PathBuf {
    let mut candidates = vec![
        PathBuf::from("resources/models/yolov8n.onnx"),
        PathBuf::from("src-tauri/resources/models/yolov8n.onnx"),
    ];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.insert(0, dir.join("resources/models/yolov8n.onnx"));
        }
    }
    for p in candidates {
        if p.exists() {
            return p;
        }
    }
    PathBuf::from("resources/models/yolov8n.onnx")
}

pub fn start_ai_engine(
    app: AppHandle,
    mut frame_rx: watch::Receiver<Option<Arc<RawVideoFrame>>>,
) {
    tauri::async_runtime::spawn(async move {
        let model_path = resolve_model_path();
        let session_res = tauri::async_runtime::spawn_blocking(move || -> Result<Session, String> {
            let env = ort::init()
                .with_name("aperture-gcs")
                .build()
                .map_err(|e| e.to_string())?;
            let mut builder = Session::builder(&env).map_err(|e| e.to_string())?;
            builder = builder.with_intra_threads(2).map_err(|e| e.to_string())?;
            builder.commit_from_file(&model_path).map_err(|e| e.to_string())
        })
        .await;

        let mut session = match session_res {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                eprintln!("[ai_engine] failed to load yolov8n.onnx: {e}");
                return;
            }
            Err(e) => {
                eprintln!("[ai_engine] spawn_blocking failed: {e}");
                return;
            }
        };

        let mut frame_counter: u64 = 0;

        while frame_rx.changed().await.is_ok() {
            let maybe_frame = frame_rx.borrow_and_update().clone();
            let Some(frame) = maybe_frame else {
                continue;
            };

            frame_counter = frame_counter.wrapping_add(1);
            if frame_counter % 3 != 0 {
                continue;
            }

            let input_data = preprocess_rgba_to_nchw(&frame.rgba, frame.width, frame.height);
            let run_res = tauri::async_runtime::spawn_blocking(move || {
                let detections = run_yolov8_inference(&mut session, input_data);
                (session, detections)
            })
            .await;

            match run_res {
                Ok((returned_session, Ok(detections))) => {
                    session = returned_session;
                    let _ = app.emit("ai_detections", &detections);
                }
                Ok((returned_session, Err(e))) => {
                    session = returned_session;
                    eprintln!("[ai_engine] inference error: {e}");
                }
                Err(e) => {
                    eprintln!("[ai_engine] inference task panicked: {e}");
                    break;
                }
            }
        }
    });
}

pub fn preprocess_rgba_to_nchw(rgba: &[u8], src_w: u32, src_h: u32) -> Vec<f32> {
    const DST: usize = 640;
    let plane_size = DST * DST;
    let mut out = vec![0.0f32; 3 * plane_size];

    if src_w == 0 || src_h == 0 || rgba.len() < (src_w as usize * src_h as usize * 4) {
        return out;
    }

    let sw = src_w as usize;
    let sh = src_h as usize;

    for dy in 0..DST {
        let sy = (dy * sh) / DST;
        let row_off = sy * sw;
        let dst_row = dy * DST;
        for dx in 0..DST {
            let sx = (dx * sw) / DST;
            let idx = (row_off + sx) * 4;
            let dst_idx = dst_row + dx;
            out[dst_idx] = rgba[idx] as f32 / 255.0;
            out[plane_size + dst_idx] = rgba[idx + 1] as f32 / 255.0;
            out[2 * plane_size + dst_idx] = rgba[idx + 2] as f32 / 255.0;
        }
    }

    out
}

pub fn run_yolov8_inference(
    session: &mut Session,
    input_data: Vec<f32>,
) -> Result<Vec<Detection>, String> {
    let input_tensor = Tensor::from_array(([1usize, 3, 640, 640], input_data))
        .map_err(|e| format!("failed to build input tensor: {e}"))?;

    let outputs = session
        .run(ort::inputs![input_tensor])
        .map_err(|e| format!("ONNX run failed: {e}"))?;

    let (shape, data) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("failed to extract output tensor: {e}"))?;

    if shape.len() != 3 || shape[1] < 84 {
        return Ok(Vec::new());
    }

    let num_boxes = shape[2] as usize;
    let mut candidates: Vec<Detection> = Vec::new();

    for i in 0..num_boxes {
        let person_score = data[4 * num_boxes + i];
        let car_score = data[(4 + 2) * num_boxes + i];

        let (class_label, conf) = if person_score >= car_score {
            ("PERSON", person_score)
        } else {
            ("CAR", car_score)
        };

        if conf <= 0.5 {
            continue;
        }

        let cx = data[i] / 640.0;
        let cy = data[num_boxes + i] / 640.0;
        let w = data[2 * num_boxes + i] / 640.0;
        let h = data[3 * num_boxes + i] / 640.0;

        let x1 = (cx - w * 0.5).clamp(0.0, 1.0);
        let y1 = (cy - h * 0.5).clamp(0.0, 1.0);
        let x2 = (cx + w * 0.5).clamp(0.0, 1.0);
        let y2 = (cy + h * 0.5).clamp(0.0, 1.0);

        candidates.push(Detection {
            class: class_label.to_string(),
            bbox: [x1, y1, x2, y2],
            confidence: conf,
        });
    }

    Ok(nms(candidates, 0.45))
}

fn nms(mut boxes: Vec<Detection>, iou_thresh: f32) -> Vec<Detection> {
    boxes.sort_by(|a, b| {
        b.confidence
            .partial_cmp(&a.confidence)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut kept: Vec<Detection> = Vec::new();
    for cand in boxes {
        let suppressed = kept
            .iter()
            .any(|k| k.class == cand.class && iou(&k.bbox, &cand.bbox) > iou_thresh);
        if !suppressed {
            kept.push(cand);
        }
    }
    kept
}

fn iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let x1 = a[0].max(b[0]);
    let y1 = a[1].max(b[1]);
    let x2 = a[2].min(b[2]);
    let y2 = a[3].min(b[3]);

    let inter_w = (x2 - x1).max(0.0);
    let inter_h = (y2 - y1).max(0.0);
    let inter = inter_w * inter_h;

    let area_a = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0);
    let area_b = (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0);
    let union = area_a + area_b - inter;
    if union <= 0.0 {
        0.0
    } else {
        inter / union
    }
}
