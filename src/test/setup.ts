import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

vi.mock("maplibre-gl", () => {
  class MockMarker {
    private el: HTMLElement;
    private lngLat = { lat: 0, lng: 0 };
    constructor(opts?: { element?: HTMLElement }) {
      this.el = opts?.element ?? document.createElement("div");
    }
    setLngLat(coords: [number, number]) {
      this.lngLat = { lng: coords[0], lat: coords[1] };
      return this;
    }
    getLngLat() {
      return this.lngLat;
    }
    getElement() {
      return this.el;
    }
    addTo() {
      return this;
    }
    on() {
      return this;
    }
    remove() {}
  }

  class MockMap {
    on() {}
    off() {}
    remove() {}
    resize() {}
    addControl() {}
    isStyleLoaded() {
      return true;
    }
    getLayer() {
      return undefined;
    }
    setLayoutProperty() {}
    getSource() {
      return { setData: () => {} };
    }
    getCanvas() {
      return { style: { cursor: "" } };
    }
    getCenter() {
      return { lng: 80.0214, lat: 14.0279 };
    }
    getZoom() {
      return 13;
    }
    flyTo() {}
    easeTo() {}
  }

  class MockNavigationControl {}

  return {
    Map: MockMap,
    Marker: MockMarker,
    NavigationControl: MockNavigationControl,
  };
});
