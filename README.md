# Aperture GCS

Native desktop Ground Control Station built with **Tauri v2**, **Rust**, and **React + TypeScript**.

## Architecture
- **Rust Backend (`src-tauri/src/`):** Owns all hardware, protocol, persistence, video, and AI inference (`mavlink 0.18`, `tokio`, `serialport`, `rusqlite`, `gstreamer`, `ort` ONNX Runtime, `rodio`).
- **React Frontend (`src/`):** Pure UI layer communicating strictly via typed Tauri IPC wrappers in `src/lib/ipc.ts` (`MapLibre GL JS`, `Tailwind CSS`, `Zustand`, SVG HUD).

## Prerequisites (Windows)
1. **Visual Studio 2022 Build Tools** (`Microsoft.VisualStudio.Workload.VCTools`)
2. **Rust (`rustup`):**
   ```powershell
   winget install Rustlang.Rustup
   ```
3. **Node.js (v20+)**
4. **GStreamer (MSVC x86_64 Runtime + Development):**
   Install from [gstreamer.freedesktop.org](https://gstreamer.freedesktop.org/download/) and ensure `bin` is in `PATH` and `PKG_CONFIG_PATH` points to `lib\pkgconfig` during builds.

## Development
```powershell
npm.cmd install
npm.cmd run tauri dev
```

## Production Build (`.msi` & `.exe`)
1. Place offline map tiles at `src-tauri/resources/maps/sample.mbtiles` and YOLOv8n model at `src-tauri/resources/models/yolov8n.onnx`.
2. Copy required GStreamer runtime DLLs and plugins into `src-tauri/resources/gstreamer/bin` and `src-tauri/resources/gstreamer/lib/gstreamer-1.0`.
3. Build the installers:
   ```powershell
   npm.cmd run tauri build
   ```
   Installers are output to:
   - `src-tauri/target/release/bundle/msi/aperture-gcs_0.1.0_x64_en-US.msi`
   - `src-tauri/target/release/bundle/nsis/aperture-gcs_0.1.0_x64-setup.exe`
