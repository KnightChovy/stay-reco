"use client";

import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { cn } from "@/lib/utils";

export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  /** Text on the pin, e.g. a price; a plain dot when absent. */
  label?: string;
  /** Shown when the pin is clicked. */
  title?: string;
  /** A second line under the name on hover, e.g. the price. */
  subtitle?: string;
  /** Where a click on the pin goes. */
  href?: string;
};

/** Building icon (Lucide "building-2") for the pin of a single hotel. */
const HOTEL_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>';

/**
 * MapLibre GL over a raster tile layer, as in the WDP project: VietMap when `NEXT_PUBLIC_MAP_TILE_URL` is set
 * (Vietnamese labels), OpenStreetMap otherwise so the map always renders without a key. MapLibre touches `window`,
 * so it is loaded inside the effect only. Pins are HTML elements, so no marker images need serving.
 */
export function HotelMap({
  points,
  zoom = 15,
  className,
  onSelect,
}: {
  points: MapPoint[];
  zoom?: number;
  className?: string;
  /** Called with the clicked pin instead of a full page load to `href`, so the app can route client-side. */
  onSelect?: (point: MapPoint) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read at click time, so a new callback each render does not rebuild the map.
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  });
  const key = points.map((p) => `${p.id}:${p.lat}:${p.lng}:${p.label ?? ""}`).join("|");

  useEffect(() => {
    if (!ref.current || points.length === 0) return;
    let map: import("maplibre-gl").Map | undefined;
    let cancelled = false;
    import("maplibre-gl").then((maplibre) => {
      if (cancelled || !ref.current) return;
      const tileUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL;
      const tiles = [tileUrl || "https://tile.openstreetmap.org/{z}/{x}/{y}.png"];
      const attribution = tileUrl ? (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? "© VietMap") : "© OpenStreetMap contributors";

      map = new maplibre.Map({
        container: ref.current,
        style: {
          version: 8,
          sources: { base: { type: "raster", tiles, tileSize: 256, attribution, maxzoom: tileUrl ? 18 : 19 } },
          layers: [{ id: "base", type: "raster", source: "base" }],
        },
        center: [points[0].lng, points[0].lat],
        zoom,
        scrollZoom: false,
        attributionControl: false,
      });
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-left");
      map.addControl(new maplibre.AttributionControl({ compact: true }));

      for (const p of points) {
        const el = document.createElement("span");
        el.className = p.label ? "sr-map-pin" : "sr-map-hotel";
        if (p.label) el.textContent = p.label;
        else el.innerHTML = HOTEL_ICON;
        const marker = new maplibre.Marker({ element: el, anchor: "bottom" })
          .setLngLat([p.lng, p.lat])
          .addTo(map);
        if (p.title) {
          // Hover shows the name (and a line under it, e.g. the price); the pin itself is the click target.
          const popup = new maplibre.Popup({ offset: p.label ? 28 : 46, closeButton: false, closeOnClick: false, className: "sr-map-popup" });
          const box = document.createElement("div");
          const name = document.createElement("strong");
          name.textContent = p.title;
          box.appendChild(name);
          if (p.subtitle) {
            const sub = document.createElement("div");
            sub.textContent = p.subtitle;
            box.appendChild(sub);
          }
          popup.setDOMContent(box).setLngLat([p.lng, p.lat]);
          el.addEventListener("mouseenter", () => {
            el.style.zIndex = "2";
            if (map) popup.addTo(map);
          });
          el.addEventListener("mouseleave", () => {
            el.style.zIndex = "";
            popup.remove();
          });
        }
        if (p.href || onSelectRef.current) {
          el.setAttribute("role", "link");
          el.tabIndex = 0;
          el.setAttribute("aria-label", p.title ?? "");
          const go = () => (onSelectRef.current ? onSelectRef.current(p) : window.location.assign(p.href!));
          el.addEventListener("click", go);
          el.addEventListener("keydown", (e) => {
            if (e.key === "Enter") go();
          });
        }
      }

      if (points.length > 1) {
        const bounds = new maplibre.LngLatBounds();
        for (const p of points) bounds.extend([p.lng, p.lat]);
        map.fitBounds(bounds, { padding: 40, animate: false, maxZoom: 16 });
      }
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
    // `key` stands for `points`; a new array with the same pins must not rebuild the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, zoom]);

  return <div ref={ref} className={cn("isolate z-0 h-72 w-full overflow-hidden rounded-xl border border-border bg-muted", className)} />;
}
