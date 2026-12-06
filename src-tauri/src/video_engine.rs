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
             ! rtpjitterbuffer latency=100 ! rtph264depay ! h264parse ! avdec_h264 \
             ! videoconvert ! video/x-raw,format=RGBA \
             ! appsink name=sink sync=false drop=true max-buffers=2"
        );

        let element = gst::parse::launch(&pipeline_str)
            .map_err(|e| format!("failed to create GStreamer pipeline: {e}"))?;
        let pipeline = element
            .dynamic_cast::<gst::Pipeline>()
            .map_err(|_| "parsed element is not a GstPipeline".to_string())?;

        let sink_el = pipeline
            .by_name("sink")
            .ok_or_else(|| "appsink 'sink' not found in pipeline".to_string())?;
        let appsink = sink_el
            .dynamic_cast::<gst_app::AppSink>()
            .map_err(|_| "sink element is not an AppSink".to_string())?;

        pipeline
            .set_state(gst::State::Playing)
            .map_err(|e| format!("failed to start GStreamer pipeline: {e:?}"))?;

        let stop_flag = Arc::new(AtomicBool::new(false));
        {
            let mut guard = self.stop_flag.lock().await;
            *guard = Some(stop_flag.clone());
        }

        let frame_tx = self.frame_tx.clone();
        std::thread::spawn(move || {
            let mut last_emit = Instant::now() - Duration::from_millis(100);
            let min_frame_interval = Duration::from_millis(33); // ~30 FPS cap

            while !stop_flag.load(Ordering::Relaxed) {
                match appsink.try_pull_sample(gst::ClockTime::from_mseconds(50)) {
                    Some(sample) => {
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

                        let width = info.width();
                        let height = info.height();
                        let rgba = map.as_slice().to_vec();

                        let raw = Arc::new(RawVideoFrame {
                            width,
                            height,
                            rgba,
                        });
                        let _ = frame_tx.send(Some(raw.clone()));

                        if last_emit.elapsed() >= min_frame_interval {
                            last_emit = Instant::now();
                            let encoded =
                                base64::engine::general_purpose::STANDARD.encode(&raw.rgba);
                            let payload = VideoFramePayload {
                                width,
                                height,
                                data: encoded,
                            };
                            let _ = app.emit("video_frame", &payload);
                        }
                    }
                    None => {
                        if appsink.is_eos() {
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
