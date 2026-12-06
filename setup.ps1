<#
.SYNOPSIS
    Aperture GCS Windows developer setup script.
    Downloads yolov8n.onnx, generates sample.mbtiles (CARTO Dark Matter),
    ensures GStreamer MSVC x86_64 is installed, and populates src-tauri/resources/.
#>
param(
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResourcesDir = Join-Path $RepoRoot "src-tauri\resources"
$ModelsDir = Join-Path $ResourcesDir "models"
$MapsDir = Join-Path $ResourcesDir "maps"
$GstBinDest = Join-Path $ResourcesDir "gstreamer\bin"
$GstPluginDest = Join-Path $ResourcesDir "gstreamer\lib\gstreamer-1.0"

New-Item -ItemType Directory -Force -Path $ModelsDir, $MapsDir, $GstBinDest, $GstPluginDest | Out-Null

# 1. Download yolov8n.onnx
$YoloPath = Join-Path $ModelsDir "yolov8n.onnx"
$YoloUrl = "https://huggingface.co/Kalray/yolov8/resolve/main/yolov8n.onnx"
if ($Force -or -not (Test-Path $YoloPath)) {
    Write-Host "[1/3] Downloading yolov8n.onnx..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $YoloUrl -OutFile $YoloPath -UseBasicParsing
    Write-Host "      Saved to $YoloPath" -ForegroundColor Green
} else {
    Write-Host "[1/3] yolov8n.onnx already exists (use -Force to re-download)." -ForegroundColor DarkGray
}

# 2. Download / build sample.mbtiles (CARTO Dark Matter)
$MbtilesPath = Join-Path $MapsDir "sample.mbtiles"
if ($Force -or -not (Test-Path $MbtilesPath)) {
    Write-Host "[2/3] Building sample.mbtiles from CARTO Dark Matter tiles..." -ForegroundColor Cyan
    $PythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $PythonCmd) { $PythonCmd = Get-Command python3 -ErrorAction SilentlyContinue }
    if (-not $PythonCmd) {
        throw "Python 3 is required to generate sample.mbtiles. Install Python 3 (e.g. 'winget install Python.Python.3.12') and re-run setup.ps1."
    }

    $PyScript = @'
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
'@
    $TempPy = Join-Path $env:TEMP "aperture_build_mbtiles.py"
    Set-Content -Path $TempPy -Value $PyScript -Encoding UTF8
    & $PythonCmd.Source $TempPy $MbtilesPath
    Remove-Item $TempPy -Force -ErrorAction SilentlyContinue
    if ($LASTEXITCODE -ne 0) { throw "Failed to generate sample.mbtiles." }
} else {
    Write-Host "[2/3] sample.mbtiles already exists (use -Force to regenerate)." -ForegroundColor DarkGray
}

# 3. Locate or install GStreamer MSVC x86_64 and copy required DLLs
Write-Host "[3/3] Checking GStreamer MSVC x86_64..." -ForegroundColor Cyan
$GstCandidates = @(
    $env:GSTREAMER_1_0_ROOT_MSVC_X86_64,
    (Join-Path $env:LOCALAPPDATA "Programs\gstreamer\1.0\msvc_x86_64"),
    "C:\gstreamer\1.0\msvc_x86_64",
    "C:\Program Files\gstreamer\1.0\msvc_x86_64"
) | Where-Object { $_ -and (Test-Path (Join-Path $_ "bin\gstreamer-1.0-0.dll")) }

$GstRoot = $GstCandidates | Select-Object -First 1
if (-not $GstRoot) {
    $GstInstallerUrl = "https://gstreamer.freedesktop.org/data/pkg/windows/1.28.9/msvc/gstreamer-1.0-msvc-x86_64-1.28.9.exe"
    $GstInstaller = Join-Path $env:TEMP "gstreamer-1.0-msvc-x86_64-1.28.9.exe"
    Write-Host "      GStreamer not found locally. Downloading $GstInstallerUrl ..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri $GstInstallerUrl -OutFile $GstInstaller -UseBasicParsing
    Write-Host "      Launching GStreamer installer (complete the installation wizard, then re-run if needed)..." -ForegroundColor Yellow
    Start-Process -FilePath $GstInstaller -Wait

    $GstRoot = @(
        (Join-Path $env:LOCALAPPDATA "Programs\gstreamer\1.0\msvc_x86_64"),
        "C:\gstreamer\1.0\msvc_x86_64",
        "C:\Program Files\gstreamer\1.0\msvc_x86_64"
    ) | Where-Object { Test-Path (Join-Path $_ "bin\gstreamer-1.0-0.dll") } | Select-Object -First 1

    if (-not $GstRoot) {
        throw "GStreamer installation was not detected. Install GStreamer MSVC x86_64 and re-run setup.ps1."
    }
}

Write-Host "      Using GStreamer at: $GstRoot" -ForegroundColor Green

$RequiredBinDlls = @(
    "avcodec-61.dll", "avfilter-10.dll", "avformat-61.dll", "avutil-59.dll",
    "bz2.dll", "ffi-7.dll", "gio-2.0-0.dll", "glib-2.0-0.dll",
    "gmodule-2.0-0.dll", "gobject-2.0-0.dll", "gstapp-1.0-0.dll", "gstaudio-1.0-0.dll",
    "gstbase-1.0-0.dll", "gstcodecparsers-1.0-0.dll", "gstnet-1.0-0.dll", "gstpbutils-1.0-0.dll",
    "gstreamer-1.0-0.dll", "gstrtp-1.0-0.dll", "gstsctp-1.0-0.dll", "gstsdp-1.0-0.dll",
    "gsttag-1.0-0.dll", "gstvideo-1.0-0.dll", "gstwebrtc-1.0-0.dll", "gstwebrtcnice-1.0-0.dll",
    "intl-8.dll", "libcrypto-3-x64.dll", "nice-10.dll", "orc-0.4-0.dll",
    "pcre2-8-0.dll", "srtp2-1.dll", "swresample-5.dll", "swscale-8.dll", "z-1.dll"
)

$RequiredPluginDlls = @(
    "gstapp.dll", "gstautodetect.dll", "gstcoreelements.dll", "gstlibav.dll",
    "gstnice.dll", "gstplayback.dll", "gstrtp.dll", "gstrtpmanager.dll",
    "gstsrtp.dll", "gsttypefindfunctions.dll", "gstudp.dll", "gstvideoconvertscale.dll",
    "gstvideoparsersbad.dll", "gstwebrtc.dll"
)

$CopiedBin = 0
foreach ($dll in $RequiredBinDlls) {
    $src = Join-Path $GstRoot "bin\$dll"
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $GstBinDest $dll) -Force
        $CopiedBin++
    } else {
        Write-Warning "Missing expected GStreamer bin DLL: $src"
    }
}

$CopiedPlugins = 0
foreach ($dll in $RequiredPluginDlls) {
    $src = Join-Path $GstRoot "lib\gstreamer-1.0\$dll"
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $GstPluginDest $dll) -Force
        $CopiedPlugins++
    } else {
        Write-Warning "Missing expected GStreamer plugin DLL: $src"
    }
}

Write-Host "      Copied $CopiedBin/$($RequiredBinDlls.Count) bin DLLs and $CopiedPlugins/$($RequiredPluginDlls.Count) plugin DLLs into src-tauri/resources/gstreamer/." -ForegroundColor Green

Write-Host ""
Write-Host "Setup complete! Before running 'npm.cmd run tauri dev' or 'npm.cmd run tauri build' in this shell, set GStreamer env vars:" -ForegroundColor Cyan
Write-Host "  `$env:GSTREAMER_1_0_ROOT_MSVC_X86_64 = `"$GstRoot`""
Write-Host "  `$env:PKG_CONFIG_PATH = `"$GstRoot\lib\pkgconfig`""
Write-Host "  `$env:Path = `"$GstRoot\bin;`$env:Path`""
