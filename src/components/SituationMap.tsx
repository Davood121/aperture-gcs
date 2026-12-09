import { useEffect, useRef, useState } from "react";
import {
  Box,
  Crosshair,
  Download,
  Grid,
  LocateFixed,
  MapPin,
  MousePointer,
  Navigation,
  Ruler,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Map,
  Marker,
  NavigationControl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";
import { useShallow } from "zustand/react/shallow";
import { api } from "../lib/ipc";
import { useGcsStore, type BasemapMode, type MapTool } from "../store/gcsStore";

function createCircleRing(
  centerLon: number,
  centerLat: number,
  radiusMeters: number,
  steps = 64
): [number, number][] {
  const latDegPerM = 1 / 111_320;
  const lonDegPerM = 1 / (111_320 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    coords.push([
      centerLon + Math.cos(angle) * radiusMeters * lonDegPerM,
      centerLat + Math.sin(angle) * radiusMeters * latDegPerM,
    ]);
  }
  return coords;
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(a));
}

function bearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function estimateBatteryAtLanding(
  lat: number,
  lon: number,
  homeLat: number,
  homeLon: number,
  batteryRemaining: number
): number {
  if (!lat || !lon || !homeLat || !homeLon) {
    return Math.max(0, Math.round(batteryRemaining - 5));
  }
  const distM = haversineMeters(lat, lon, homeLat, homeLon);
  const rtlCost = Math.min(40, Math.max(5, distM / 250 + 5));
  return Math.max(0, Math.round(batteryRemaining - rtlCost));
}

const MAP_TILE_URL = navigator.userAgent.includes("Windows")
  ? "http://map.localhost/{z}/{x}/{y}.png"
  : "map://localhost/{z}/{x}/{y}.png";

function isValidCoordinate(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

const DARK_TACTICAL_STYLE: StyleSpecification = {
  version: 8,
  name: "Aperture Tactical Dark",
  sources: {
    "esri-dark-base": {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 16,
    },
    "esri-dark-ref": {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 16,
    },
    "offline-mbtiles": {
      type: "raster",
      tiles: [MAP_TILE_URL],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 14,
    },
    "esri-satellite": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 18,
    },
    "esri-hybrid-roads": {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 18,
    },
    "esri-hybrid-labels": {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 18,
    },
    "sector-grid": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          ...Array.from({ length: 25 }, (_, i) => {
            const lon = -122.44 + i * 0.005;
            return {
              type: "Feature" as const,
              properties: { major: i % 4 === 0 },
              geometry: {
                type: "LineString" as const,
                coordinates: [
                  [lon, 37.57],
                  [lon, 37.67],
                ],
              },
            };
          }),
          ...Array.from({ length: 21 }, (_, i) => {
            const lat = 37.57 + i * 0.005;
            return {
              type: "Feature" as const,
              properties: { major: i % 4 === 0 },
              geometry: {
                type: "LineString" as const,
                coordinates: [
                  [-122.44, lat],
                  [-122.32, lat],
                ],
              },
            };
          }),
        ],
      },
    },
    "gcs-accuracy": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "gcs-drone-link": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "custom-geofence": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "nfz-zones": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "vehicle-trails": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "mission-path": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "measure-path": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    "rtl-preview-paths": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#080f1c" },
    },
    {
      id: "esri-dark-base-layer",
      type: "raster",
      source: "esri-dark-base",
      layout: { visibility: "none" },
      paint: { "raster-opacity": 0.96 },
    },
    {
      id: "esri-dark-ref-layer",
      type: "raster",
      source: "esri-dark-ref",
      layout: { visibility: "none" },
      paint: { "raster-opacity": 0.85 },
    },
    {
      id: "offline-mbtiles-layer",
      type: "raster",
      source: "offline-mbtiles",
      layout: { visibility: "none" },
      paint: { "raster-opacity": 0.92 },
    },
    {
      id: "satellite-layer",
      type: "raster",
      source: "esri-satellite",
      layout: { visibility: "visible" },
      paint: { "raster-opacity": 0.94 },
    },
    {
      id: "hybrid-roads-layer",
      type: "raster",
      source: "esri-hybrid-roads",
      layout: { visibility: "visible" },
      paint: { "raster-opacity": 0.85 },
    },
    {
      id: "hybrid-labels-layer",
      type: "raster",
      source: "esri-hybrid-labels",
      layout: { visibility: "visible" },
      paint: { "raster-opacity": 0.95 },
    },
    {
      id: "sector-grid-minor",
      type: "line",
      source: "sector-grid",
      filter: ["==", ["get", "major"], false],
      paint: { "line-color": "#162a45", "line-width": 1, "line-opacity": 0.65 },
    },
    {
      id: "sector-grid-major",
      type: "line",
      source: "sector-grid",
      filter: ["==", ["get", "major"], true],
      paint: { "line-color": "#23446c", "line-width": 1.3, "line-opacity": 0.85 },
    },
    {
      id: "gcs-accuracy-fill",
      type: "fill",
      source: "gcs-accuracy",
      paint: { "fill-color": "#38bdf8", "fill-opacity": 0.14 },
    },
    {
      id: "gcs-accuracy-line",
      type: "line",
      source: "gcs-accuracy",
      paint: {
        "line-color": "#38bdf8",
        "line-width": 1.5,
        "line-opacity": 0.65,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "gcs-drone-link-line",
      type: "line",
      source: "gcs-drone-link",
      paint: {
        "line-color": "#22d3ee",
        "line-width": 2,
        "line-opacity": 0.85,
        "line-dasharray": [4, 3],
      },
    },
    {
      id: "custom-geofence-fill",
      type: "fill",
      source: "custom-geofence",
      paint: { "fill-color": "#f59e0b", "fill-opacity": 0.12 },
    },
    {
      id: "custom-geofence-line",
      type: "line",
      source: "custom-geofence",
      paint: {
        "line-color": "#fbbf24",
        "line-width": 2.2,
        "line-dasharray": [4, 2],
        "line-opacity": 0.9,
      },
    },
    {
      id: "nfz-fill",
      type: "fill",
      source: "nfz-zones",
      paint: { "fill-color": "#f43f5e", "fill-opacity": 0.14 },
    },
    {
      id: "nfz-border",
      type: "line",
      source: "nfz-zones",
      paint: {
        "line-color": "#fb7185",
        "line-width": 2,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "vehicle-trails-line",
      type: "line",
      source: "vehicle-trails",
      paint: {
        "line-color": "#38bdf8",
        "line-width": 2,
        "line-opacity": 0.65,
      },
    },
    {
      id: "mission-path-line",
      type: "line",
      source: "mission-path",
      paint: {
        "line-color": "#fbbf24",
        "line-width": 2.5,
      },
    },
    {
      id: "measure-path-line",
      type: "line",
      source: "measure-path",
      paint: {
        "line-color": "#34d399",
        "line-width": 2,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: "rtl-preview-lines",
      type: "line",
      source: "rtl-preview-paths",
      paint: {
        "line-color": "#fb7185",
        "line-width": 2.5,
        "line-dasharray": [4, 3],
        "line-opacity": 0.95,
      },
    },
  ],
};

function buildGridFeatures(centerLon: number, centerLat: number, zoom: number) {
  const spanDeg = Math.max(0.02, Math.min(20, 180 / Math.pow(2, Math.max(1, zoom - 1))));
  const step = spanDeg / 12;
  const startLon = Math.floor((centerLon - spanDeg / 2) / step) * step;
  const startLat = Math.floor((centerLat - spanDeg / 2) / step) * step;
  const features = [];
  for (let i = 0; i <= 14; i++) {
    const lon = startLon + i * step;
    features.push({
      type: "Feature" as const,
      properties: { major: i % 4 === 0 },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [lon, startLat - step],
          [lon, startLat + 15 * step],
        ],
      },
    });
  }
  for (let i = 0; i <= 14; i++) {
    const lat = startLat + i * step;
    features.push({
      type: "Feature" as const,
      properties: { major: i % 4 === 0 },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [startLon - step, lat],
          [startLon + 15 * step, lat],
        ],
      },
    });
  }
  return features;
}

const TOOL_ITEMS: { id: MapTool; label: string; Icon: typeof MousePointer }[] = [
  { id: "select", label: "Select", Icon: MousePointer },
  { id: "waypoint", label: "Draw Mission", Icon: MapPin },
  { id: "survey", label: "Survey Grid", Icon: Grid },
  { id: "fly_here", label: "Fly Here", Icon: Navigation },
  { id: "measure", label: "Measure", Icon: Ruler },
  { id: "geofence", label: "Geofence", Icon: Shield },
  { id: "set_gcs", label: "Set GCS", Icon: Crosshair },
];

export function SituationMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const markersRef = useRef<globalThis.Map<number, Marker>>(new globalThis.Map());
  const gcsMarkerRef = useRef<Marker | null>(null);
  const wpMarkersRef = useRef<Marker[]>([]);
  const centeredOnceRef = useRef(false);
  const centeredGcsRef = useRef(false);
  const lastFollowMeRef = useRef<{ lat: number; lon: number } | null>(null);
  const pinnedGcsRef = useRef(false);

  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [flyFeedback, setFlyFeedback] = useState<string | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [followGcs, setFollowGcs] = useState(false);
  const [followDroneMe, setFollowDroneMe] = useState(false);
  const [isGcsPinned, setIsGcsPinned] = useState(false);
  const [is3dView, setIs3dView] = useState(false);
  const [cachingOffline, setCachingOffline] = useState(false);
  const [gotoQuery, setGotoQuery] = useState("");
  const [gotoBusy, setGotoBusy] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gcsLocation, setGcsLocation] = useState<{
    lat: number;
    lon: number;
    label: string;
    accuracyM?: number;
  } | null>(null);

  const {
    liveVehicles,
    missions,
    activeMissionId,
    selectedVehicleId,
    rtlPreviewActive,
    mapTool,
    basemapMode,
    nfzZones,
    vehicleTrails,
    defaultAltitudeM,
    selectedWaypointSeq,
    geofencePoints,
    selectVehicle,
    setMapTool,
    setBasemapMode,
    setDefaultAltitudeM,
    addWaypointToActiveMission,
    updateWaypointInActiveMission,
    removeWaypointFromActiveMission,
    setSelectedWaypointSeq,
    addGeofencePoint,
    clearGeofencePoints,
    generateSurveyGridAt,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      missions: s.missions,
      activeMissionId: s.activeMissionId,
      selectedVehicleId: s.selectedVehicleId,
      rtlPreviewActive: s.rtlPreviewActive,
      mapTool: s.mapTool,
      basemapMode: s.basemapMode,
      nfzZones: s.nfzZones,
      vehicleTrails: s.vehicleTrails,
      defaultAltitudeM: s.defaultAltitudeM,
      selectedWaypointSeq: s.selectedWaypointSeq,
      geofencePoints: s.geofencePoints,
      selectVehicle: s.selectVehicle,
      setMapTool: s.setMapTool,
      setBasemapMode: s.setBasemapMode,
      setDefaultAltitudeM: s.setDefaultAltitudeM,
      addWaypointToActiveMission: s.addWaypointToActiveMission,
      updateWaypointInActiveMission: s.updateWaypointInActiveMission,
      removeWaypointFromActiveMission: s.removeWaypointFromActiveMission,
      setSelectedWaypointSeq: s.setSelectedWaypointSeq,
      addGeofencePoint: s.addGeofencePoint,
      clearGeofencePoints: s.clearGeofencePoints,
      generateSurveyGridAt: s.generateSurveyGridAt,
    }))
  );

  const displayVehicles = liveVehicles.map((t) => ({
    id: t.id,
    callsign: `SYSID ${t.id}`,
    telemetry: t,
  }));

  const activeMission =
    missions.find((m) => m.id === activeMissionId) ?? missions[0] ?? null;

  const pinGcsLocation = (lat: number, lon: number) => {
    pinnedGcsRef.current = true;
    setIsGcsPinned(true);
    try {
      localStorage.setItem("aperture_pinned_gcs", JSON.stringify({ lat, lon }));
    } catch {
      // ignore storage errors
    }
    setGcsLocation({ lat, lon, label: "GCS (PINNED)", accuracyM: 3 });
    setFlyFeedback(`GCS PINNED -> ${lat.toFixed(5)}, ${lon.toFixed(5)}`);
  };

  const resetGcsPin = () => {
    pinnedGcsRef.current = false;
    setIsGcsPinned(false);
    try {
      localStorage.removeItem("aperture_pinned_gcs");
    } catch {
      // ignore
    }
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGcsLocation({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            label: "GCS (LIVE)",
            accuracyM: pos.coords.accuracy,
          });
          mapRef.current?.flyTo({
            center: [pos.coords.longitude, pos.coords.latitude],
            zoom: 15,
          });
        },
        () => {},
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
      );
    }
    setFlyFeedback("GCS -> Switched back to Auto GPS");
  };

  // Continuous live laptop (GCS) location from browser GNSS/WLAN positioning.
  // A network-IP lookup is intentionally not used because it is coarse and privacy-sensitive.
  useEffect(() => {
    let cancelled = false;
    let watchId: number | null = null;

    try {
      const saved = localStorage.getItem("aperture_pinned_gcs");
      if (saved) {
        const parsed = JSON.parse(saved) as { lat?: number; lon?: number };
        if (typeof parsed.lat === "number" && typeof parsed.lon === "number") {
          pinnedGcsRef.current = true;
          setIsGcsPinned(true);
          setGcsLocation({
            lat: parsed.lat,
            lon: parsed.lon,
            label: "GCS (PINNED)",
            accuracyM: 3,
          });
        }
      }
    } catch {
      // ignore malformed storage
    }

    const applyLoc = (lat: number, lon: number, label: string, accuracyM?: number) => {
      if (cancelled || pinnedGcsRef.current || (!lat && !lon)) return;
      setGcsLocation({ lat, lon, label, accuracyM });
    };

    if ("geolocation" in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) =>
          applyLoc(
            pos.coords.latitude,
            pos.coords.longitude,
            "GCS (LIVE)",
            pos.coords.accuracy
          ),
        () => {},
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }
      );
    }

    return () => {
      cancelled = true;
      if (watchId !== null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, []);

  const handleLocateGcs = () => {
    setFollowGcs((prev) => !prev);
    const map = mapRef.current;
    if (pinnedGcsRef.current && gcsLocation) {
      map?.flyTo({ center: [gcsLocation.lon, gcsLocation.lat], zoom: 16 });
      return;
    }
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          setGcsLocation({
            lat,
            lon,
            label: "GCS (LIVE)",
            accuracyM: pos.coords.accuracy,
          });
          map?.flyTo({ center: [lon, lat], zoom: 15 });
        },
        () => {
          if (gcsLocation && map) {
            map.flyTo({ center: [gcsLocation.lon, gcsLocation.lat], zoom: 14 });
          }
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
      );
    } else if (gcsLocation && map) {
      map.flyTo({ center: [gcsLocation.lon, gcsLocation.lat], zoom: 14 });
    }
  };

  const handleCenterDrone = () => {
    const target =
      liveVehicles.find((v) => v.id === selectedVehicleId && v.lat && v.lon) ??
      liveVehicles.find((v) => v.lat && v.lon);
    if (target && mapRef.current) {
      mapRef.current.flyTo({ center: [target.lon, target.lat], zoom: 16 });
      setFlyFeedback(`CENTERED -> APER-${String(target.id).padStart(2, "0")}`);
    } else {
      setFlyFeedback("No live drone GPS fix");
    }
  };

  const handleCacheOfflineRegion = async () => {
    const map = mapRef.current;
    if (!map || cachingOffline) return;
    setCachingOffline(true);
    try {
      const center = map.getCenter();
      const lon2tile = (lon: number, z: number) =>
        Math.floor(((lon + 180) / 360) * Math.pow(2, z));
      const lat2tile = (lat: number, z: number) =>
        Math.floor(
          ((1 -
            Math.log(
              Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)
            ) /
              Math.PI) /
            2) *
            Math.pow(2, z)
        );
      const jobs: { z: number; x: number; y: number }[] = [];
      for (const z of [12, 13, 14]) {
        const cx = lon2tile(center.lng, z);
        const cy = lat2tile(center.lat, z);
        const r = z === 14 ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            jobs.push({ z, x: cx + dx, y: cy + dy });
          }
        }
      }
      const useSat = basemapMode === "satellite" || basemapMode === "hybrid";
      let saved = 0;
      for (const t of jobs) {
        setFlyFeedback(`Caching offline tiles ${saved}/${jobs.length}...`);
        const url = useSat
          ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${t.z}/${t.y}/${t.x}`
          : `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${t.z}/${t.y}/${t.x}`;
        const res = await fetch(url);
        if (res.ok) {
          const buf = new Uint8Array(await res.arrayBuffer());
          await api.saveOfflineTile(t.z, t.x, t.y, Array.from(buf));
          saved++;
        }
      }
      setFlyFeedback(`Cached ${saved} tiles for OFFLINE mode`);
    } catch (err) {
      setFlyFeedback(`Offline cache error: ${String(err)}`);
    } finally {
      setCachingOffline(false);
    }
  };

  const handleGotoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = gotoQuery.trim();
    if (!q || !mapRef.current) return;

    const coordMatch = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lon = Number(coordMatch[2]);
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        mapRef.current.flyTo({ center: [lon, lat], zoom: 15 });
        setFlyFeedback(`GOTO -> ${lat.toFixed(5)}, ${lon.toFixed(5)}`);
        return;
      }
    }

    setGotoBusy(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      const rows = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
      if (rows.length > 0) {
        const lat = Number(rows[0].lat);
        const lon = Number(rows[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          mapRef.current.flyTo({ center: [lon, lat], zoom: 13 });
          const shortName = (rows[0].display_name ?? q).split(",").slice(0, 2).join(",");
          setFlyFeedback(`GOTO -> ${shortName}`);
          return;
        }
      }
      setFlyFeedback(`Location not found: ${q}`);
    } catch {
      setFlyFeedback("Coordinate/Place lookup failed");
    } finally {
      setGotoBusy(false);
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new Map({
      container: containerRef.current,
      style: DARK_TACTICAL_STYLE,
      center: [0, 20],
      zoom: 2.3,
      attributionControl: false,
      maxPitch: 65,
      renderWorldCopies: false,
    });

    map.addControl(new NavigationControl({ showCompass: true }), "bottom-left");
    map.on("style.load", () => {
      map.resize();
      setMapLoaded(true);
    });
    map.on("load", () => {
      map.resize();
      setMapLoaded(true);
    });
    map.on("mousemove", (e: MapMouseEvent) => {
      setCursorCoords({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
    map.on("mouseout", () => {
      setCursorCoords(null);
    });
    map.on("error", (event) => {
      const message = String(event.error?.message ?? "");
      if (message.includes("map.localhost") || message.includes("mbtiles")) {
        setMapError("Offline map unavailable or tile missing");
      }
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      gcsMarkerRef.current?.remove();
      gcsMarkerRef.current = null;
      wpMarkersRef.current.forEach((m) => m.remove());
      wpMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Handle interactive map clicks
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const onClick = (e: MapMouseEvent) => {
      const { lng, lat } = e.lngLat;
      if (mapTool === "waypoint") {
        void addWaypointToActiveMission(lat, lng);
      } else if (mapTool === "survey") {
        void generateSurveyGridAt(lat, lng);
        setMapTool("select");
      } else if (mapTool === "fly_here") {
        setFlyFeedback(null);
        void api
          .flyToPoint(selectedVehicleId, lat, lng, defaultAltitudeM)
          .then(() => {
            setFlyFeedback(`GUIDED -> ${lat.toFixed(5)}, ${lng.toFixed(5)} @ ${defaultAltitudeM}m`);
          })
          .catch((err) => setFlyFeedback(String(err)));
      } else if (mapTool === "measure") {
        setMeasurePoints((prev) => [...prev, [lng, lat]]);
      } else if (mapTool === "geofence") {
        addGeofencePoint(lat, lng);
      } else if (mapTool === "set_gcs") {
        pinGcsLocation(lat, lng);
        setMapTool("select");
      }
    };

    const onContextMenu = (e: MapMouseEvent) => {
      e.preventDefault();
      pinGcsLocation(e.lngLat.lat, e.lngLat.lng);
    };

    map.on("click", onClick);
    map.on("contextmenu", onContextMenu);
    map.getCanvas().style.cursor = mapTool === "select" ? "" : "crosshair";
    return () => {
      map.off("click", onClick);
      map.off("contextmenu", onContextMenu);
    };
  }, [
    mapTool,
    selectedVehicleId,
    defaultAltitudeM,
    addWaypointToActiveMission,
    addGeofencePoint,
    generateSurveyGridAt,
    setMapTool,
  ]);

  // Basemap switcher & dynamic grid refresh
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!mapLoaded && !map.isStyleLoaded())) return;
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    };
    setVis("esri-dark-base-layer", basemapMode === "dark");
    setVis("esri-dark-ref-layer", basemapMode === "dark");
    setVis("offline-mbtiles-layer", basemapMode === "offline");
    setVis("satellite-layer", basemapMode === "satellite" || basemapMode === "hybrid");
    setVis("hybrid-roads-layer", basemapMode === "hybrid");
    setVis("hybrid-labels-layer", basemapMode === "hybrid");
    setVis("sector-grid-minor", basemapMode === "grid");
    setVis("sector-grid-major", basemapMode === "grid");

    const updateGrid = () => {
      const src = map.getSource("sector-grid") as GeoJSONSource | undefined;
      if (src) {
        const c = map.getCenter();
        src.setData({
          type: "FeatureCollection",
          features: buildGridFeatures(c.lng, c.lat, map.getZoom()),
        });
      }
    };

    if (basemapMode === "grid") {
      updateGrid();
      map.on("moveend", updateGrid);
      return () => {
        map.off("moveend", updateGrid);
      };
    }
  }, [basemapMode, mapLoaded]);

  // GCS Laptop Marker & Auto-center on laptop location when no drone GPS is centered yet
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !gcsLocation) return;

    if (!gcsMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "flex flex-col items-center cursor-grab active:cursor-grabbing z-10";
      el.title = "Drag to adjust exact GCS position";
      el.innerHTML = `
        <div class="w-4 h-4 rounded-full bg-sky-400 border-2 border-white shadow-[0_0_12px_rgba(56,189,248,0.9)]"></div>
        <span data-gcs-label class="mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-slate-950/90 text-sky-300 border border-sky-500/40">${gcsLocation.label}</span>
      `;
      const marker = new Marker({ element: el, draggable: true })
        .setLngLat([gcsLocation.lon, gcsLocation.lat])
        .addTo(map);
      marker.on("dragend", () => {
        const lngLat = marker.getLngLat();
        pinGcsLocation(lngLat.lat, lngLat.lng);
      });
      gcsMarkerRef.current = marker;
    } else {
      gcsMarkerRef.current.setLngLat([gcsLocation.lon, gcsLocation.lat]);
      const span = gcsMarkerRef.current
        .getElement()
        .querySelector("[data-gcs-label]");
      if (span) {
        span.textContent = gcsLocation.label;
      }
    }

    if (followGcs) {
      map.easeTo({ center: [gcsLocation.lon, gcsLocation.lat] });
    } else if (!centeredGcsRef.current && !centeredOnceRef.current) {
      centeredGcsRef.current = true;
      map.flyTo({ center: [gcsLocation.lon, gcsLocation.lat], zoom: 13 });
    }

    if (mapLoaded) {
      const accSrc = map.getSource("gcs-accuracy") as GeoJSONSource | undefined;
      if (accSrc) {
        const radiusM = Math.min(500, Math.max(15, gcsLocation.accuracyM ?? 25));
        accSrc.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "Polygon",
                coordinates: [createCircleRing(gcsLocation.lon, gcsLocation.lat, radiusM)],
              },
            },
          ],
        });
      }
    }

    if (followDroneMe && liveVehicles.length > 0) {
      const prev = lastFollowMeRef.current;
      const movedM = prev
        ? haversineMeters(prev.lat, prev.lon, gcsLocation.lat, gcsLocation.lon)
        : Infinity;
      if (movedM >= 2) {
        lastFollowMeRef.current = { lat: gcsLocation.lat, lon: gcsLocation.lon };
        void api
          .flyToPoint(selectedVehicleId, gcsLocation.lat, gcsLocation.lon, defaultAltitudeM)
          .then(() => {
            setFlyFeedback(
              `FOLLOW ME -> ${gcsLocation.lat.toFixed(5)}, ${gcsLocation.lon.toFixed(5)}`
            );
          })
          .catch((err) => setFlyFeedback(String(err)));
      }
    }
  }, [gcsLocation, mapLoaded, followGcs, followDroneMe, liveVehicles.length, selectedVehicleId, defaultAltitudeM]);

  // Dual-location GCS <-> Drone live link line
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const linkSrc = map.getSource("gcs-drone-link") as GeoJSONSource | undefined;
    if (!linkSrc) return;

    const drone =
      liveVehicles.find((v) => v.id === selectedVehicleId && v.lat && v.lon) ??
      liveVehicles.find((v) => v.lat && v.lon) ??
      null;

    if (gcsLocation && drone) {
      linkSrc.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                [gcsLocation.lon, gcsLocation.lat],
                [drone.lon, drone.lat],
              ],
            },
          },
        ],
      });
    } else {
      linkSrc.setData({ type: "FeatureCollection", features: [] });
    }
  }, [gcsLocation, liveVehicles, selectedVehicleId, mapLoaded]);

  // Update NFZ, Trails, Mission Path, Measure Path, RTL Paths, Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (liveVehicles.length === 0) {
      centeredOnceRef.current = false;
    }

    // 1. Vehicle Markers
    const activeIds = new Set(displayVehicles.map((v) => v.id));
    markersRef.current.forEach((marker, id) => {
      if (!activeIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });

    displayVehicles.forEach((vehicle) => {
      const { lat, lon, yaw, home_lat, home_lon, battery_remaining } = vehicle.telemetry;
      if (!isValidCoordinate(lat, lon)) return;

      if (!centeredOnceRef.current && liveVehicles.length > 0) {
        centeredOnceRef.current = true;
        map.flyTo({ center: [lon, lat], zoom: 15 });
      }

      const estLandBat = estimateBatteryAtLanding(
        lat,
        lon,
        home_lat,
        home_lon,
        battery_remaining
      );

      let marker = markersRef.current.get(vehicle.id);
      if (!marker) {
        const el = document.createElement("button");
        el.type = "button";
        el.className =
          "group relative z-20 flex flex-col items-center cursor-pointer focus:outline-none";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectVehicle(vehicle.id);
        });
        marker = new Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
        markersRef.current.set(vehicle.id, marker);
      } else {
        marker.setLngLat([lon, lat]);
      }

      const el = marker.getElement();
      const tooltipHtml = rtlPreviewActive
        ? `<span class="mb-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-rose-950/95 text-rose-200 border border-rose-500/60 shadow">EST LAND BAT: ${estLandBat}%</span>`
        : "";
      el.innerHTML = `
        ${tooltipHtml}
        <div class="w-8 h-8 rounded-full bg-slate-950/90 border-2 ${
          vehicle.id === selectedVehicleId
            ? "border-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.65)]"
            : "border-cyan-400 shadow-[0_0_14px_rgba(34,211,238,0.55)]"
        } flex items-center justify-center transition-transform group-hover:scale-110">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="transform: rotate(${yaw}deg)">
            <path d="M12 2L19 20L12 16L5 20L12 2Z" fill="#22d3ee"/>
          </svg>
        </div>
        <span class="mt-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-950/95 text-cyan-200 border border-slate-700/80">${vehicle.callsign} · ${vehicle.telemetry.alt_relative.toFixed(1)}m · ${vehicle.telemetry.groundspeed.toFixed(1)}m/s</span>
      `;
    });

    // 2. Waypoint markers for active mission (draggable + clickable to edit)
    wpMarkersRef.current.forEach((m) => m.remove());
    wpMarkersRef.current = [];
    if (activeMission) {
      activeMission.waypoints.forEach((wp, idx) => {
        const isSelected = selectedWaypointSeq === wp.seq;
        const el = document.createElement("div");
        el.className = `px-1.5 h-6 rounded-full ${
          isSelected
            ? "bg-cyan-400 text-slate-950 ring-2 ring-white"
            : "bg-amber-400 text-slate-950"
        } text-[10px] font-mono font-bold flex items-center justify-center border-2 border-slate-950 shadow-lg cursor-grab active:cursor-grabbing`;
        el.title = `WP${String(idx + 1).padStart(2, "0")} · Click to edit or drag to move`;
        el.textContent = `WP${String(idx + 1).padStart(2, "0")}`;
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setSelectedWaypointSeq(isSelected ? null : wp.seq);
        });
        const m = new Marker({ element: el, draggable: true })
          .setLngLat([wp.lon, wp.lat])
          .addTo(map);
        m.on("dragend", () => {
          const ll = m.getLngLat();
          void updateWaypointInActiveMission(wp.seq, { lat: ll.lat, lon: ll.lng });
          setFlyFeedback(
            `WP${String(idx + 1).padStart(2, "0")} -> ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`
          );
        });
        wpMarkersRef.current.push(m);
      });
    }

    // 2b. Custom Geofence polygon source
    const fenceSrc = map.getSource("custom-geofence") as GeoJSONSource | undefined;
    if (fenceSrc) {
      if (geofencePoints.length >= 3) {
        const ring = [
          ...geofencePoints.map(([la, lo]) => [lo, la]),
          [geofencePoints[0][1], geofencePoints[0][0]],
        ];
        fenceSrc.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Polygon", coordinates: [ring] },
            },
          ],
        });
      } else if (geofencePoints.length >= 2) {
        fenceSrc.setData({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: geofencePoints.map(([la, lo]) => [lo, la]),
              },
            },
          ],
        });
      } else {
        fenceSrc.setData({ type: "FeatureCollection", features: [] });
      }
    }

    // 3. GeoJSON Sources
    const nfzSrc = map.getSource("nfz-zones") as GeoJSONSource | undefined;
    if (nfzSrc) {
      nfzSrc.setData({
        type: "FeatureCollection",
        features: nfzZones.map((z) => ({
          type: "Feature" as const,
          properties: { name: z.name },
          geometry: {
            type: "Polygon" as const,
            coordinates: [createCircleRing(z.lon, z.lat, z.radius_m)],
          },
        })),
      });
    }

    const trailSrc = map.getSource("vehicle-trails") as GeoJSONSource | undefined;
    if (trailSrc) {
      trailSrc.setData({
        type: "FeatureCollection",
        features: Object.entries(vehicleTrails)
          .filter(([, pts]) => pts.length >= 2)
          .map(([id, pts]) => ({
            type: "Feature" as const,
            properties: { id },
            geometry: { type: "LineString" as const, coordinates: pts },
          })),
      });
    }

    const missionSrc = map.getSource("mission-path") as GeoJSONSource | undefined;
    if (missionSrc) {
      const coords = activeMission ? activeMission.waypoints.map((w) => [w.lon, w.lat]) : [];
      missionSrc.setData({
        type: "FeatureCollection",
        features:
          coords.length >= 2
            ? [
                {
                  type: "Feature" as const,
                  properties: {},
                  geometry: { type: "LineString" as const, coordinates: coords },
                },
              ]
            : [],
      });
    }

    const measureSrc = map.getSource("measure-path") as GeoJSONSource | undefined;
    if (measureSrc) {
      measureSrc.setData({
        type: "FeatureCollection",
        features:
          measurePoints.length >= 2
            ? [
                {
                  type: "Feature" as const,
                  properties: {},
                  geometry: { type: "LineString" as const, coordinates: measurePoints },
                },
              ]
            : [],
      });
    }

    const rtlSrc = map.getSource("rtl-preview-paths") as GeoJSONSource | undefined;
    if (rtlSrc) {
      if (!rtlPreviewActive) {
        rtlSrc.setData({ type: "FeatureCollection", features: [] });
      } else {
        rtlSrc.setData({
          type: "FeatureCollection",
          features: displayVehicles
            .filter(
              (v) =>
                v.telemetry.lat !== 0 &&
                v.telemetry.lon !== 0 &&
                v.telemetry.home_lat !== 0 &&
                v.telemetry.home_lon !== 0
            )
            .map((v) => ({
              type: "Feature" as const,
              properties: { id: v.id },
              geometry: {
                type: "LineString" as const,
                coordinates: [
                  [v.telemetry.lon, v.telemetry.lat],
                  [v.telemetry.home_lon, v.telemetry.home_lat],
                ],
              },
            })),
        });
      }
    }
  }, [
    mapLoaded,
    displayVehicles,
    liveVehicles.length,
    activeMission,
    nfzZones,
    vehicleTrails,
    measurePoints,
    rtlPreviewActive,
    selectedVehicleId,
    selectedWaypointSeq,
    geofencePoints,
    selectVehicle,
    setSelectedWaypointSeq,
    updateWaypointInActiveMission,
  ]);

  let totalMeasureM = 0;
  for (let i = 1; i < measurePoints.length; i++) {
    totalMeasureM += haversineMeters(
      measurePoints[i - 1][1],
      measurePoints[i - 1][0],
      measurePoints[i][1],
      measurePoints[i][0]
    );
  }

  const activeVehicle =
    liveVehicles.find((v) => v.id === selectedVehicleId && v.lat && v.lon) ??
    liveVehicles.find((v) => v.lat && v.lon) ??
    null;
  const refPoint = activeVehicle
    ? { lat: activeVehicle.lat, lon: activeVehicle.lon, name: "DRONE" }
    : gcsLocation
      ? { lat: gcsLocation.lat, lon: gcsLocation.lon, name: "GCS" }
      : null;
  const cursorDistM =
    cursorCoords && refPoint
      ? haversineMeters(refPoint.lat, refPoint.lon, cursorCoords.lat, cursorCoords.lon)
      : null;
  const cursorBrg =
    cursorCoords && refPoint
      ? bearingDeg(refPoint.lat, refPoint.lon, cursorCoords.lat, cursorCoords.lon)
      : null;
  const gcsDroneDistM =
    gcsLocation && activeVehicle
      ? haversineMeters(gcsLocation.lat, gcsLocation.lon, activeVehicle.lat, activeVehicle.lon)
      : null;
  const gcsDroneBrg =
    gcsLocation && activeVehicle
      ? bearingDeg(gcsLocation.lat, gcsLocation.lon, activeVehicle.lat, activeVehicle.lon)
      : null;
  const selectedWp =
    selectedWaypointSeq !== null && activeMission
      ? activeMission.waypoints.find((w) => w.seq === selectedWaypointSeq) ?? null
      : null;

  return (
    <main className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#080f1c]">
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {!mapLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#080f1c]">
          <div className="flex items-center gap-3 rounded-xl border border-cyan-500/20 bg-slate-950/80 px-4 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.45)] aperture-enter">
            <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
            <span className="text-[11px] font-mono font-semibold tracking-[0.16em] text-cyan-200 uppercase">
              Initializing tactical map
            </span>
          </div>
        </div>
      )}

      {mapError && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-lg border border-amber-500/40 bg-slate-950/95 px-3 py-2 text-[11px] font-mono text-amber-200 shadow-xl">
          {mapError}
        </div>
      )}

      {/* Top Map Tools Toolbar */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-start justify-between gap-2 flex-wrap">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 max-w-full rounded-xl bg-slate-950/90 backdrop-blur-md border border-slate-800 p-1 shadow-xl">
          {TOOL_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMapTool(id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                mapTool === id
                  ? "bg-gradient-to-r from-cyan-500 to-sky-400 text-slate-950 shadow-[0_0_10px_rgba(34,211,238,0.3)]"
                  : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
          <div className="h-4 w-px bg-slate-800 mx-1" />
          <label className="text-[10px] font-mono text-slate-400 pl-1">ALT</label>
          <input
            type="number"
            min={5}
            max={400}
            value={defaultAltitudeM}
            onChange={(e) => setDefaultAltitudeM(Number(e.target.value) || 30)}
            className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-cyan-200"
          />
          <span className="text-[10px] font-mono text-slate-500 pr-1.5">m</span>
          <div className="h-4 w-px bg-slate-800 mx-1" />
          <button
            type="button"
            onClick={handleLocateGcs}
            title={
              gcsLocation
                ? `${gcsLocation.lat.toFixed(5)}, ${gcsLocation.lon.toFixed(5)}`
                : "Center on current laptop location"
            }
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              followGcs
                ? "bg-sky-500 text-slate-950"
                : "text-sky-300 hover:bg-slate-800 border border-sky-500/30"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                gcsLocation ? "bg-emerald-400" : "bg-slate-500"
              }`}
            />
            <LocateFixed className="w-3.5 h-3.5" />
            My Location
          </button>
          {isGcsPinned && (
            <button
              type="button"
              onClick={resetGcsPin}
              title="Clear manual GCS pin and return to Auto GPS"
              className="px-2 py-1 rounded-lg text-[10px] font-mono text-amber-300 hover:bg-slate-800 border border-amber-500/30 cursor-pointer"
            >
              Auto GPS
            </button>
          )}
          <button
            type="button"
            onClick={handleCenterDrone}
            disabled={!activeVehicle}
            title={
              activeVehicle
                ? `Center on APER-${String(activeVehicle.id).padStart(2, "0")}`
                : "Connect a drone with GPS fix to center"
            }
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              activeVehicle
                ? "text-cyan-300 hover:bg-slate-800 border border-cyan-500/30 cursor-pointer"
                : "text-slate-600 border border-slate-800 cursor-not-allowed"
            }`}
          >
            Drone
          </button>
          <button
            type="button"
            onClick={() => setFollowDroneMe((prev) => !prev)}
            disabled={!activeVehicle}
            title="Mission Planner Follow Me: stream live GCS GPS to drone"
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              !activeVehicle
                ? "text-slate-600 border border-slate-800 cursor-not-allowed"
                : followDroneMe
                  ? "bg-emerald-500 text-slate-950 cursor-pointer"
                  : "text-emerald-300 hover:bg-slate-800 border border-emerald-500/30 cursor-pointer"
            }`}
          >
            Follow Me
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeVehicle) {
                pinGcsLocation(activeVehicle.lat, activeVehicle.lon);
              }
            }}
            disabled={!activeVehicle}
            title="Pin GCS to connected drone's exact 3D satellite GPS fix"
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              activeVehicle
                ? "text-sky-300 hover:bg-slate-800 border border-sky-500/30 cursor-pointer"
                : "text-slate-600 border border-slate-800 cursor-not-allowed"
            }`}
          >
            Sync→Drone
          </button>
          <div className="h-4 w-px bg-slate-800 mx-1" />
          <form onSubmit={handleGotoSubmit} className="flex items-center gap-1">
            <input
              type="text"
              value={gotoQuery}
              onChange={(e) => setGotoQuery(e.target.value)}
              placeholder="Lat, Lon or Place..."
              className="w-36 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={gotoBusy}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-cyan-300 border border-slate-700 cursor-pointer"
            >
              {gotoBusy ? "..." : "GO"}
            </button>
          </form>
        </div>

        {/* Basemap Switcher */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-slate-950/90 backdrop-blur-md border border-cyan-500/30 p-1 shadow-[0_0_10px_rgba(0,255,255,0.2)]">
          {(["hybrid", "dark", "satellite", "offline", "grid"] as BasemapMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setBasemapMode(mode)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono uppercase cursor-pointer ${
                basemapMode === mode
                  ? "bg-slate-800 text-cyan-300 border border-cyan-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {mode}
            </button>
          ))}
          <div className="h-4 w-px bg-slate-800 mx-0.5" />
          <button
            type="button"
            onClick={() => {
              const next = !is3dView;
              setIs3dView(next);
              mapRef.current?.easeTo({ pitch: next ? 55 : 0, duration: 450 });
            }}
            title="Toggle 2D / 3D Map Pitch"
            className={`px-2 py-1 rounded-lg text-[10px] font-mono uppercase flex items-center gap-1 cursor-pointer ${
              is3dView
                ? "bg-cyan-500 text-slate-950 font-bold"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Box className="w-3 h-3" />
            3D
          </button>
          <button
            type="button"
            disabled={cachingOffline}
            onClick={() => void handleCacheOfflineRegion()}
            title="Download current map region (z12-14) for Offline flight"
            className="px-2 py-1 rounded-lg text-[10px] font-mono uppercase flex items-center gap-1 text-emerald-300 hover:bg-slate-800 border border-emerald-500/30 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            {cachingOffline ? "..." : "Cache"}
          </button>
        </div>
      </div>

      {/* Selected Waypoint Editor Card */}
      {selectedWp && (
        <div className="pointer-events-auto absolute bottom-16 left-4 z-20 w-64 rounded-xl bg-slate-950/95 backdrop-blur-md border border-cyan-500/40 p-3 shadow-[0_0_16px_rgba(34,211,238,0.2)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-cyan-300">
              WP{String(selectedWp.seq + 1).padStart(2, "0")} EDITOR
            </span>
            <button
              type="button"
              onClick={() => setSelectedWaypointSeq(null)}
              className="text-[10px] text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="text-[10px] font-mono text-slate-400">
            {selectedWp.lat.toFixed(5)}, {selectedWp.lon.toFixed(5)}
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
            <label className="space-y-0.5">
              <span className="text-slate-400">ALT (m)</span>
              <input
                type="number"
                value={selectedWp.alt_relative}
                onChange={(e) =>
                  void updateWaypointInActiveMission(selectedWp.seq, {
                    alt_relative: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-1.5 py-1 rounded bg-slate-900 border border-slate-700 text-cyan-200"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-slate-400">SPD m/s</span>
              <input
                type="number"
                value={selectedWp.speed_ms ?? 8}
                onChange={(e) =>
                  void updateWaypointInActiveMission(selectedWp.seq, {
                    speed_ms: Number(e.target.value) || 5,
                  })
                }
                className="w-full px-1.5 py-1 rounded bg-slate-900 border border-slate-700 text-emerald-200"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-slate-400">HOLD (s)</span>
              <input
                type="number"
                value={selectedWp.loiter_sec ?? 0}
                onChange={(e) =>
                  void updateWaypointInActiveMission(selectedWp.seq, {
                    loiter_sec: Number(e.target.value) || 0,
                  })
                }
                className="w-full px-1.5 py-1 rounded bg-slate-900 border border-slate-700 text-amber-200"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => void removeWaypointFromActiveMission(selectedWp.seq)}
            className="w-full py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Delete Waypoint
          </button>
        </div>
      )}

      {/* Mission Planner GPS Telemetry HUD / Measure / Geofence / Fly-Here Feedback */}
      {(cursorCoords ||
        gcsLocation ||
        measurePoints.length > 0 ||
        geofencePoints.length > 0 ||
        flyFeedback) && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-xl bg-slate-950/90 backdrop-blur-md border border-cyan-500/30 px-3.5 py-1.5 flex items-center gap-3 text-[11px] font-mono shadow-[0_0_12px_rgba(0,255,255,0.18)] whitespace-nowrap">
          {cursorCoords && (
            <span className="text-slate-200">
              CURSOR:{" "}
              <span className="text-cyan-300">
                {cursorCoords.lat.toFixed(5)}, {cursorCoords.lon.toFixed(5)}
              </span>
            </span>
          )}
          {cursorDistM !== null && cursorBrg !== null && refPoint && (
            <span className="text-slate-300">
              {refPoint.name}→CURSOR:{" "}
              <span className="text-amber-300">
                {cursorDistM >= 1000
                  ? `${(cursorDistM / 1000).toFixed(2)}km`
                  : `${cursorDistM.toFixed(0)}m`}
              </span>{" "}
              <span className="text-cyan-300">{cursorBrg.toFixed(0).padStart(3, "0")}°</span>
            </span>
          )}
          {gcsLocation && (
            <span className="text-sky-300">
              {gcsLocation.label}: {gcsLocation.lat.toFixed(5)}, {gcsLocation.lon.toFixed(5)}
              {typeof gcsLocation.accuracyM === "number" && (
                <span className="text-slate-400">
                  {" "}
                  (±{Math.round(gcsLocation.accuracyM)}m)
                </span>
              )}
            </span>
          )}
          {activeVehicle && (
            <span className="text-cyan-200">
              DRONE: ALT{" "}
              <span className="text-cyan-300">
                {activeVehicle.alt_relative.toFixed(1)}m
              </span>{" "}
              (AGL {(activeVehicle.sensors?.agl_height_m ?? activeVehicle.alt_relative).toFixed(1)}m) · SPD{" "}
              <span className="text-emerald-300">
                {activeVehicle.groundspeed.toFixed(1)}m/s (
                {(activeVehicle.groundspeed * 3.6).toFixed(0)}km/h)
              </span>
            </span>
          )}
          {gcsDroneDistM !== null && gcsDroneBrg !== null && (
            <span className="text-emerald-300">
              GCS↔DRONE:{" "}
              {gcsDroneDistM >= 1000
                ? `${(gcsDroneDistM / 1000).toFixed(2)}km`
                : `${gcsDroneDistM.toFixed(0)}m`}{" "}
              {gcsDroneBrg.toFixed(0).padStart(3, "0")}°
            </span>
          )}
          {measurePoints.length > 0 && (
            <>
              <span className="text-emerald-300">
                DIST: {totalMeasureM.toFixed(1)}m ({measurePoints.length} pts)
              </span>
              <button
                type="button"
                onClick={() => setMeasurePoints([])}
                className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </>
          )}
          {geofencePoints.length > 0 && (
            <>
              <span className="text-amber-300">
                FENCE: {geofencePoints.length} pts
              </span>
              {geofencePoints.length >= 3 && (
                <button
                  type="button"
                  onClick={() => {
                    void api
                      .uploadGeofence(selectedVehicleId, geofencePoints)
                      .then(() =>
                        setFlyFeedback(
                          `FENCE UPLOADED (${geofencePoints.length} pts) -> SYSID ${selectedVehicleId}`
                        )
                      )
                      .catch((err) => setFlyFeedback(String(err)));
                  }}
                  className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Upload Fence
                </button>
              )}
              <button
                type="button"
                onClick={clearGeofencePoints}
                className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                Clear Fence
              </button>
            </>
          )}
          {flyFeedback && <span className="text-cyan-300">{flyFeedback}</span>}
        </div>
      )}
    </main>
  );
}
