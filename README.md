# Aperture GCS PRO (`v1.2.1`)

Native desktop Ground Control Station built with **Tauri v2**, **Rust**, and **React + TypeScript**.

## Download (Windows x64)
Pre-built standalone installers (with YOLOv8 ONNX, sample MBTiles, and GStreamer bundled) are available on [GitHub Releases v1.2.1](https://github.com/Davood121/aperture-gcs/releases/tag/v1.2.1):
- [`aperture-gcs_1.2.1_x64-setup.exe`](https://github.com/Davood121/aperture-gcs/releases/download/v1.2.1/aperture-gcs_1.2.1_x64-setup.exe) (NSIS installer)
- [`aperture-gcs_1.2.1_x64_en-US.msi`](https://github.com/Davood121/aperture-gcs/releases/download/v1.2.1/aperture-gcs_1.2.1_x64_en-US.msi) (MSI installer)

## Key Capabilities
- **Tactical Situation Map:** Hybrid, Satellite, Dark, Grid & Offline `.mbtiles` modes, GCS/Laptop live location + Drone tracking, Geofence & NFZ checks.
- **Mission Planning & Execution:** Interactive waypoint drawing, **Survey Grid Pro** (custom spacing, angle, speed), live **Altitude Profile SVG**, estimated flight time, **QGC WPL 110 (`.waypoints`)** import/export, and full MAVLink `MISSION_COUNT` / `MISSION_ITEM_INT` / `MISSION_ACK` handshake.
- **Live FC Sensor Monitor:** Real-time `SYS_STATUS` health matrix, IMU (Accel/Gyro/Mag), Barometer, LiDAR/Optical Flow, EKF variances, Vibration & Clipping, RC CH1–CH8, ESC M1–M8, FC CPU load & `MEMINFO`.
- **Video & AI:** Built-in GStreamer UDP H.264 receiver (`pt=96`, port `5600`) with DJI + Backup-Camera Landing Guide HUD (10m/5m/2m trajectory corridor, artificial horizon, `3x3` grid, `NVG`/`IR` vision modes, `1x/2x/4x` zoom, fullscreen FPV), local ONNX **YOLOv8** object detection, Snapshot & Rec controls, plus 1-line **Raspberry Pi 4 (`setup_pi_stream.sh` + `aperture-cam.service`)** auto-setup.
- **Operator Controls:** **USB Gamepad / Joystick Flight Control** (`MAVLink RC_CHANNELS_OVERRIDE`), **Voice Flight Callouts (TTS)**, **Multi-Drone Fleet Switcher**, and IST clock (`UTC+05:30`).
- **Replay & Client Reports:** Telemetry scrubber, `.tlog` replay, and CSV / HTML Client Mission Report exports.

## Keyboard Shortcuts
- `1`–`5`: Switch tabs (`Tactical`, `Sensors`, `Params`, `Replay`, `Setup & Cal`)
- `V`: Toggle Voice Flight Callouts
- `I`: Toggle Inspection Drawer

## Architecture
- **Rust Backend (`src-tauri/src/`):** Owns all hardware, protocol, persistence, video, and AI inference (`mavlink 0.18`, `tokio`, `serialport`, `rusqlite`, `gstreamer`, `ort` ONNX Runtime).
- **React Frontend (`src/`):** Pure UI layer communicating via typed Tauri IPC wrappers in `src/lib/ipc.ts` (`MapLibre GL JS`, `Tailwind CSS v4`, `Zustand`, SVG HUD).

## Development & Build (Windows)
Prerequisites: Visual Studio 2022 Build Tools (`VCTools`), Rust (`rustup`), Node.js v20+, and GStreamer MSVC x86_64.

```powershell
.\setup.ps1
npm.cmd install
npm.cmd run tauri dev
```

For production installers (`npm.cmd run tauri build`), output bundles are written to `src-tauri/target/release/bundle/`.
