#!/usr/bin/env bash
set -euo pipefail

# Aperture GCS Linux developer setup script.
# Downloads yolov8n.onnx, builds sample.mbtiles (CARTO Dark Matter),
# and verifies system GStreamer development libraries.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RESOURCES_DIR="${SCRIPT_DIR}/src-tauri/resources"
MODELS_DIR="${RESOURCES_DIR}/models"
MAPS_DIR="${RESOURCES_DIR}/maps"
FORCE="${1:-}"

mkdir -p "${MODELS_DIR}" "${MAPS_DIR}"

download_file() {
  local url="$1"
  local dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --progress-bar "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --show-progress -O "$dest" "$url"
  else
    echo "Error: curl or wget is required." >&2
    exit 1
  fi
}

# 1. Download yolov8n.onnx
YOLO_PATH="${MODELS_DIR}/yolov8n.onnx"
YOLO_URL="https://huggingface.co/Kalray/yolov8/resolve/main/yolov8n.onnx"
if [[ "${FORCE}" == "--force" || ! -f "${YOLO_PATH}" ]]; then
  echo "[1/3] Downloading yolov8n.onnx..."
  download_file "${YOLO_URL}" "${YOLO_PATH}"
  echo "      Saved to ${YOLO_PATH}"
else
  echo "[1/3] yolov8n.onnx already exists (pass --force to re-download)."
fi

# 2. Build sample.mbtiles (CARTO Dark Matter)
MBTILES_PATH="${MAPS_DIR}/sample.mbtiles"
if [[ "${FORCE}" == "--force" || ! -f "${MBTILES_PATH}" ]]; then
  echo "[2/3] Building sample.mbtiles from CARTO Dark Matter tiles..."
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: python3 is required to build sample.mbtiles." >&2
    exit 1
  fi

  python3 - "${MBTILES_PATH}" <<'PY'
import math, os, sqlite3, sys, urllib.request

out_path = sys.argv[1]
if os.path.exists(out_path):
    os.remove(out_path)

def deg2num(lat_deg, lon_deg, zoom):
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    xtile = int((lon_deg + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return xtile, ytile

tiles = set()
for z in (0, 1, 2):
    for x in range(2 ** z):
        for y in range(2 ** z):
            tiles.add((z, x, y))

for lat, lon in [(37.6218, -122.3785), (-35.363262, 149.165237)]:
    for z in (12, 13, 14):
        cx, cy = deg2num(lat, lon, z)
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                tiles.add((z, cx + dx, cy + dy))

conn = sqlite3.connect(out_path)
cur = conn.cursor()
cur.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
cur.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
cur.execute("CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row)")
cur.executemany("INSERT INTO metadata VALUES (?, ?)", [
    ("name", "ESRI Dark Gray Offline Sample"),
    ("format", "jpg"),
    ("minzoom", "0"),
    ("maxzoom", "14"),
    ("bounds", "-180,-85,180,85"),
    ("center", "-122.3785,37.6218,13"),
])

headers = {"User-Agent": "ApertureGCS-Setup/0.1"}
count = 0
for z, x, y in sorted(tiles):
    url = f"https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = resp.read()
    tms_y = (2 ** z - 1) - y
    cur.execute("INSERT INTO tiles VALUES (?, ?, ?, ?)", (z, x, tms_y, data))
    count += 1

conn.commit()
conn.close()
print(f"      Populated sample.mbtiles with {count} tiles.")
PY
else
  echo "[2/3] sample.mbtiles already exists (pass --force to regenerate)."
fi

# 3. Verify system GStreamer & Tauri dependencies on Linux
echo "[3/3] Checking system GStreamer libraries..."
if command -v pkg-config >/dev/null 2>&1 && pkg-config --exists gstreamer-1.0 gstreamer-app-1.0 gstreamer-webrtc-1.0 gstreamer-sdp-1.0; then
  echo "      GStreamer dev packages found via pkg-config."
else
  echo "      Warning: GStreamer development packages were not all found via pkg-config."
  echo "      On Ubuntu/Debian, install them with:"
  echo "        sudo apt-get update && sudo apt-get install -y libgstreamer1.0-dev libgstreamer-plugins-base1.0-dev libgstreamer-plugins-bad1.0-dev gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav libwebkit2gtk-4.1-dev librsvg2-dev patchelf"
fi

echo ""
echo "Setup complete! Run:"
echo "  npm install"
echo "  npm run tauri dev"
