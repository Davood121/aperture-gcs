import { useEffect, useRef } from "react";
import {
  Map,
  Marker,
  NavigationControl,
  type StyleSpecification,
} from "maplibre-gl";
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

const DARK_TACTICAL_STYLE: StyleSpecification = {
  version: 8,
  name: "Aperture Tactical Dark",
  sources: {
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
    "aoi-zone": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [-122.392, 37.614],
                  [-122.365, 37.614],
                  [-122.365, 37.63],
                  [-122.392, 37.63],
                  [-122.392, 37.614],
                ],
              ],
            },
          },
        ],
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
      id: "aoi-fill",
      type: "fill",
      source: "aoi-zone",
      paint: {
        "fill-color": "#0ea5e9",
        "fill-opacity": 0.08,
      },
    },
    {
      id: "aoi-border",
      type: "line",
      source: "aoi-zone",
      paint: {
        "line-color": "#22d3ee",
        "line-width": 2,
        "line-dasharray": [4, 3],
        "line-opacity": 0.75,
      },
    },
  ],
};

export function SituationMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const { mockVehicles, selectedVehicleId, selectVehicle } = useGcsStore();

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

    const markers: Marker[] = [];

    mockVehicles.forEach((vehicle) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className =
        "group relative z-20 flex flex-col items-center cursor-pointer focus:outline-none";

      const badge = document.createElement("div");
      badge.className =
        "w-8 h-8 rounded-full bg-slate-950/90 border-2 border-cyan-400 shadow-[0_0_14px_rgba(34,211,238,0.55)] flex items-center justify-center transition-transform group-hover:scale-110";
      badge.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="transform: rotate(${vehicle.telemetry.yaw}deg)"><path d="M12 2L19 20L12 16L5 20L12 2Z" fill="#22d3ee"/></svg>`;

      const label = document.createElement("span");
      label.className =
        "mt-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-950/95 text-cyan-200 border border-slate-700/80";
      label.textContent = vehicle.callsign;

      el.appendChild(badge);
      el.appendChild(label);
      el.addEventListener("click", () => selectVehicle(vehicle.id));

      const marker = new Marker({ element: el })
        .setLngLat([vehicle.telemetry.lon, vehicle.telemetry.lat])
        .addTo(map);
      markers.push(marker);
    });

    mapRef.current = map;

    return () => {
      markers.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
    };
  }, [mockVehicles, selectVehicle]);

  return (
    <main className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#080f1c]">
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Tactical Map Overlay Header */}
      <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-2">
        <div className="pointer-events-auto px-3 py-1.5 rounded-lg bg-slate-950/85 backdrop-blur-md border border-slate-800/90 text-[11px] font-mono text-slate-300 flex items-center gap-3">
          <span className="text-cyan-300 font-semibold">SITUATION ZONE</span>
          <span className="text-slate-600">|</span>
          <span>3 MOCK ASSETS</span>
          <span className="text-slate-600">|</span>
          <span>SELECTED: APER-0{selectedVehicleId}</span>
        </div>
      </div>
    </main>
  );
}
