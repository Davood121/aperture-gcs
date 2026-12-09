use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use gstreamer as gst;
use gstreamer::prelude::*;
use gstreamer_app as gst_app;
use gstreamer_video as gst_video;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{Mutex, watch};

#[derive(Debug, Clone)]
pub struct RawVideoFrame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VideoFramePayload {
    pub width: u32,
    pub height: u32,
    pub format: &'static str,
    pub data: String,
}

pub struct VideoEngineState {
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
    pub frame_tx: watch::Sender<Option<Arc<RawVideoFrame>>>,
}

impl VideoEngineState {
    pub fn new(frame_tx: watch::Sender<Option<Arc<RawVideoFrame>>>) -> Self {
        Self {
            stop_flag: Mutex::new(None),
            frame_tx,
        }
    }

    pub async fn start(&self, app: AppHandle, port: u16) -> Result<(), String> {
        self.stop().await;

        let mut plugin_candidates = Vec::new();
        if let Ok(res_dir) = app.path().resource_dir() {
            plugin_candidates.push(
                res_dir
                    .join("resources")
                    .join("gstreamer")
                    .join("lib")
                    .join("gstreamer-1.0"),
            );
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                plugin_candidates.push(
                    dir.join("resources")
                        .join("gstreamer")
                        .join("lib")
                        .join("gstreamer-1.0"),
                );
            }
        }
        plugin_candidates.push(std::path::PathBuf::from(
            "resources/gstreamer/lib/gstreamer-1.0",
        ));
        plugin_candidates.push(std::path::PathBuf::from(
            "src-tauri/resources/gstreamer/lib/gstreamer-1.0",
        ));

        for plugin_dir in plugin_candidates {
            if plugin_dir.exists() {
                unsafe {
                    std::env::set_var("GST_PLUGIN_PATH", &plugin_dir);
                    std::env::set_var("GST_PLUGIN_SYSTEM_PATH", &plugin_dir);
                }
                break;
            }
        }

        gst::init().map_err(|e| format!("failed to initialize GStreamer: {e}"))?;

        let pipeline_str = format!(
            "udpsrc port={port} ! application/x-rtp,media=video,clock-rate=90000,encoding-name=H264,payload=96 \
             ! rtpjitterbuffer latency=15 drop-on-latency=true ! rtph264depay ! h264parse ! avdec_h264 max-threads=2 ! tee name=t \
             t. ! queue leaky=downstream max-size-buffers=1 ! videoconvert ! videoscale ! video/x-raw,width=800,height=600 ! jpegenc quality=72 ! appsink name=ui_sink sync=false drop=true max-buffers=1 \
             t. ! queue leaky=downstream max-size-buffers=1 ! videoconvert ! videoscale ! video/x-raw,format=RGBA,width=640,height=480 ! appsink name=ai_sink sync=false drop=true max-buffers=1"
        );

        let element = gst::parse::launch(&pipeline_str)
            .map_err(|e| format!("failed to create GStreamer pipeline: {e}"))?;
        let pipeline = element
            .dynamic_cast::<gst::Pipeline>()
            .map_err(|_| "parsed element is not a GstPipeline".to_string())?;

        let ui_sink = pipeline
            .by_name("ui_sink")
            .ok_or_else(|| "appsink 'ui_sink' not found in pipeline".to_string())?
            .dynamic_cast::<gst_app::AppSink>()
            .map_err(|_| "ui_sink element is not an AppSink".to_string())?;
        let ai_sink = pipeline
            .by_name("ai_sink")
            .ok_or_else(|| "appsink 'ai_sink' not found in pipeline".to_string())?
            .dynamic_cast::<gst_app::AppSink>()
            .map_err(|_| "ai_sink element is not an AppSink".to_string())?;

        pipeline
            .set_state(gst::State::Playing)
            .map_err(|e| format!("failed to start GStreamer pipeline: {e:?}"))?;

        let stop_flag = Arc::new(AtomicBool::new(false));
        {
            let mut guard = self.stop_flag.lock().await;
            *guard = Some(stop_flag.clone());
        }

        let frame_tx = self.frame_tx.clone();
        let ai_stop = stop_flag.clone();
        std::thread::spawn(move || {
            while !ai_stop.load(Ordering::Relaxed) {
                if let Some(sample) = ai_sink.try_pull_sample(gst::ClockTime::from_mseconds(80)) {
                    let Some(caps) = sample.caps() else { continue };
                    let Ok(info) = gst_video::VideoInfo::from_caps(caps) else {
                        continue;
                    };
                    let Some(buffer) = sample.buffer() else {
                        continue;
                    };
                    let Ok(map) = buffer.map_readable() else {
                        continue;
                    };
                    let raw = Arc::new(RawVideoFrame {
                        width: info.width(),
                        height: info.height(),
                        rgba: map.as_slice().to_vec(),
                    });
                    let _ = frame_tx.send(Some(raw));
                } else if ai_sink.is_eos() {
                    break;
                }
            }
        });

        std::thread::spawn(move || {
            let mut last_emit = Instant::now() - Duration::from_millis(100);
            let min_frame_interval = Duration::from_millis(33); // ~30 FPS UI cap

            while !stop_flag.load(Ordering::Relaxed) {
                match ui_sink.try_pull_sample(gst::ClockTime::from_mseconds(50)) {
                    Some(sample) => {
                        if last_emit.elapsed() < min_frame_interval {
                            continue;
                        }
                        let Some(buffer) = sample.buffer() else {
                            continue;
                        };
                        let Ok(map) = buffer.map_readable() else {
                            continue;
                        };
                        let mut width = 800u32;
                        let mut height = 600u32;
                        if let Some(caps) = sample.caps() {
                            if let Some(s) = caps.structure(0) {
                                width = s.get::<i32>("width").unwrap_or(800) as u32;
                                height = s.get::<i32>("height").unwrap_or(600) as u32;
                            }
                        }

                        last_emit = Instant::now();
                        let encoded =
                            base64::engine::general_purpose::STANDARD.encode(map.as_slice());
                        let payload = VideoFramePayload {
                            width,
                            height,
                            format: "jpeg",
                            data: encoded,
                        };
                        let _ = app.emit("video_frame", &payload);
                    }
                    None => {
                        if ui_sink.is_eos() {
                            break;
                        }
                    }
                }
            }

            let _ = pipeline.set_state(gst::State::Null);
        });

        Ok(())
    }

    pub async fn stop(&self) {
        let mut guard = self.stop_flag.lock().await;
        if let Some(flag) = guard.take() {
            flag.store(true, Ordering::Relaxed);
        }
    }
}
