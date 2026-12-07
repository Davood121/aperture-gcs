#!/usr/bin/env bash
set -euo pipefail

# Aperture GCS — Raspberry Pi 4 (Bookworm 64-bit) Low-Latency H.264 Stream Setup
# Matches Aperture GCS video_engine.rs:
#   udpsrc port=5600 ! application/x-rtp,media=video,clock-rate=90000,encoding-name=H264,payload=96

GCS_IP_ARG="${1:-auto}"
GCS_PORT_ARG="${2:-5600}"
WIDTH_ARG="${3:-1280}"
HEIGHT_ARG="${4:-960}"
FPS_ARG="${5:-30}"
BITRATE_ARG="${6:-2500000}"

echo "[1/4] Installing GStreamer + libcamera packages..."
sudo apt-get update
sudo apt-get install -y \
  gstreamer1.0-tools \
  gstreamer1.0-plugins-good \
  gstreamer1.0-plugins-bad \
  gstreamer1.0-libcamera \
  iproute2

echo "[2/4] Writing /etc/default/aperture-cam configuration..."
sudo tee /etc/default/aperture-cam >/dev/null <<EOF
# Set GCS_IP to your laptop's IP (or "auto" to auto-detect default gateway / wlan0 peer)
GCS_IP=${GCS_IP_ARG}
GCS_PORT=${GCS_PORT_ARG}
# 1280x960 (4:3) preserves exact native FOV on Pi Camera v1/v2/HQ without cropping.
# For Camera Module 3 (IMX708 16:9 native), use WIDTH=1280 HEIGHT=720.
WIDTH=${WIDTH_ARG}
HEIGHT=${HEIGHT_ARG}
FPS=${FPS_ARG}
BITRATE=${BITRATE_ARG}
EOF

echo "[3/4] Installing /usr/local/bin/aperture-cam-stream.sh..."
sudo tee /usr/local/bin/aperture-cam-stream.sh >/dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

if [[ -f /etc/default/aperture-cam ]]; then
  # shellcheck disable=SC1091
  source /etc/default/aperture-cam
fi

GCS_IP="${GCS_IP:-auto}"
GCS_PORT="${GCS_PORT:-5600}"
WIDTH="${WIDTH:-1280}"
HEIGHT="${HEIGHT:-960}"
FPS="${FPS:-30}"
BITRATE="${BITRATE:-2500000}"

resolve_gcs_ip() {
  if [[ "${GCS_IP}" != "auto" && -n "${GCS_IP}" ]]; then
    echo "${GCS_IP}"
    return 0
  fi

  # 1. Try mDNS hostname if laptop advertises aperture-gcs.local
  local mdns_ip
  mdns_ip=$(getent ahostsv4 aperture-gcs.local 2>/dev/null | awk '{print $1; exit}' || true)
  if [[ -n "${mdns_ip}" ]]; then
    echo "${mdns_ip}"
    return 0
  fi

  # 2. If connected to laptop mobile hotspot, default gateway IS the laptop
  local gw_ip
  gw_ip=$(ip route show default dev wlan0 2>/dev/null | awk '/default/ {print $3; exit}' || true)
  if [[ -n "${gw_ip}" ]]; then
    echo "${gw_ip}"
    return 0
  fi

  # 3. Fallback to default route on any interface
  gw_ip=$(ip route show default 2>/dev/null | awk '/default/ {print $3; exit}' || true)
  if [[ -n "${gw_ip}" ]]; then
    echo "${gw_ip}"
    return 0
  fi

  return 1
}

TARGET_IP=""
until TARGET_IP="$(resolve_gcs_ip)" && [[ -n "${TARGET_IP}" ]]; do
  echo "[aperture-cam] Waiting for Wi-Fi / GCS IP..."
  sleep 2
done

echo "[aperture-cam] Streaming ${WIDTH}x${HEIGHT}@${FPS}fps H.264 RTP(pt=96) -> ${TARGET_IP}:${GCS_PORT}"

exec gst-launch-1.0 -v \
  libcamerasrc ! \
  "video/x-raw,width=${WIDTH},height=${HEIGHT},framerate=${FPS}/1,format=NV12" ! \
  videoconvert ! \
  v4l2h264enc "extra-controls=controls,repeat_sequence_header=1,video_bitrate=${BITRATE}" ! \
  "video/x-h264,level=(string)4,profile=(string)baseline" ! \
  h264parse ! \
  rtph264pay config-interval=1 pt=96 ! \
  udpsink host="${TARGET_IP}" port="${GCS_PORT}" sync=false
EOF
sudo chmod +x /usr/local/bin/aperture-cam-stream.sh

echo "[4/4] Installing and enabling systemd service aperture-cam.service..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "${SCRIPT_DIR}/aperture-cam.service" ]]; then
  sudo cp "${SCRIPT_DIR}/aperture-cam.service" /etc/systemd/system/aperture-cam.service
else
  sudo tee /etc/systemd/system/aperture-cam.service >/dev/null <<'EOF'
[Unit]
Description=Aperture GCS Low-Latency H.264 Camera Stream
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/aperture-cam-stream.sh
Restart=always
RestartSec=2
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
fi

sudo systemctl daemon-reload
sudo systemctl enable aperture-cam.service
sudo systemctl restart aperture-cam.service

echo "Done! Check status with: sudo systemctl status aperture-cam.service"
