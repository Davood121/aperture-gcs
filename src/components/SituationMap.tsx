import { useEffect, useRef } from "react";
import {
  Map,
  Marker,
  NavigationControl,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import { useShallow } from "zustand/react/shallow";
import { useGcsStore } from "../store/gcsStore";

function createCircleRing(
  centerLon: number,
  centerLat: number,
  radiusDeg: number,
  steps = 64
): [number, number][] {
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    coords.push([
      centerLon + Math.cos(angle) * radiusDeg * 1.25,
      centerLat + Math.sin(angle) * radiusDeg,
    ]);
  }
  return coords;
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
  const dLat = ((homeLat - lat) * Math.PI) / 180;
  const dLon = ((homeLon - lon) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat * Math.PI) / 180) *
      Math.cos((homeLat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  const distM = 6371000 * 2 * Math.asin(Math.sqrt(a));
  const rtlCost = Math.min(40, Math.max(5, distM / 250 + 5));
  return Math.max(0, Math.round(batteryRemaining - rtlCost));
}

const DARK_TACTICAL_STYLE: StyleSpecification = {
  version: 8,
  name: "Aperture Tactical Dark",
  sources: {
    "offline-mbtiles": {
      type: "raster",
      tiles: ["map://localhost/{z}/{x}/{y}.png"],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 15,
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
    "range-rings": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [0.005, 0.01, 0.015, 0.02].map((r) => ({
          type: "Feature" as const,
          properties: {},
          geometry: {
            type: "LineString" as const,
            coordinates: createCircleRing(-122.3785, 37.6218, r),
          },
        })),
      },
    },
    "rtl-preview-paths": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [],
      },
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: {
        "background-color": "#080f1c",
      },
    },
    {
      id: "offline-mbtiles-layer",
      type: "raster",
      source: "offline-mbtiles",
      paint: {
        "raster-opacity": 0.85,
      },
    },
    {
      id: "sector-grid-minor",
      type: "line",
      source: "sector-grid",
      filter: ["==", ["get", "major"], false],
      paint: {
        "line-color": "#162a45",
        "line-width": 1,
        "line-opacity": 0.8,
      },
    },
    {
      id: "sector-grid-major",
      type: "line",
      source: "sector-grid",
      filter: ["==", ["get", "major"], true],
      paint: {
        "line-color": "#23456e",
        "line-width": 1.5,
        "line-opacity": 0.9,
      },
    },
    {
      id: "range-rings-lines",
      type: "line",
      source: "range-rings",
      paint: {
        "line-color": "#0ea5e9",
        "line-width": 1,
        "line-dasharray": [3, 4],
        "line-opacity": 0.45,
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

export function SituationMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const markersRef = useRef<globalThis.Map<number, Marker>>(new globalThis.Map());
  const centeredOnceRef = useRef(false);

  const {
    liveVehicles,
    mockVehicles,
    selectedVehicleId,
    rtlPreviewActive,
    selectVehicle,
  } = useGcsStore(
    useShallow((s) => ({
      liveVehicles: s.liveVehicles,
      mockVehicles: s.mockVehicles,
      selectedVehicleId: s.selectedVehicleId,
      rtlPreviewActive: s.rtlPreviewActive,
      selectVehicle: s.selectVehicle,
    }))
  );

  const displayVehicles =
    liveVehicles.length > 0
      ? liveVehicles.map((t) => ({
          id: t.id,
          callsign: `SYSID ${t.id}`,
          telemetry: t,
        }))
      : mockVehicles;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new Map({
      container: containerRef.current,
      style: DARK_TACTICAL_STYLE,
      center: [-122.3785, 37.6218],
      zoom: 13.5,
      attributionControl: false,
    });

    map.addControl(new NavigationControl({ showCompass: true }), "bottom-left");
    map.on("load", () => {
      map.resize();
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Update vehicle markers
    const activeIds = new Set(displayVehicles.map((v) => v.id));
    markersRef.current.forEach((marker, id) => {
      if (!activeIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });

    displayVehicles.forEach((vehicle) => {
      const { lat, lon, yaw, home_lat, home_lon, battery_remaining } =
        vehicle.telemetry;
      if (lat === 0 && lon === 0) return;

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
        el.addEventListener("click", () => selectVehicle(vehicle.id));
        marker = new Marker({ element: el })
          .setLngLat([lon, lat])
          .addTo(map);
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
        <span class="mt-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-950/95 text-cyan-200 border border-slate-700/80">${vehicle.callsign}</span>
      `;
    });

    // Update dashed RTL preview paths
    const src = map.getSource("rtl-preview-paths") as GeoJSONSource | undefined;
    if (src) {
      if (!rtlPreviewActive) {
        src.setData({ type: "FeatureCollection", features: [] });
      } else {
        const features = displayVehicles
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
          }));
        src.setData({ type: "FeatureCollection", features });
      }
    }
  }, [
    displayVehicles,
    liveVehicles.length,
    rtlPreviewActive,
    selectedVehicleId,
    selectVehicle,
  ]);

  return (
    <main className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#080f1c]">
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-2">
        <div className="pointer-events-auto px-3 py-1.5 rounded-lg bg-slate-950/85 backdrop-blur-md border border-slate-800/90 text-[11px] font-mono text-slate-300 flex items-center gap-3">
          <span className="text-cyan-300 font-semibold">SITUATION ZONE</span>
          <span className="text-slate-600">|</span>
          <span>
            {liveVehicles.length > 0
              ? `${liveVehicles.length} LIVE`
              : `${mockVehicles.length} MOCK`}
          </span>
          <span className="text-slate-600">|</span>
          <span>SELECTED: SYSID {selectedVehicleId}</span>
          {rtlPreviewActive && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-rose-300 font-semibold">
                RTL CONSEQUENCE PREVIEW
              </span>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
