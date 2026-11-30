"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { cn } from "@/lib/utils";

export type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  /** Text on the pin, e.g. a price; a plain dot when absent. */
  label?: string;
  /** Shown when the pin is clicked. */
  title?: string;
  href?: string;
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Leaflet over VietMap tiles (`NEXT_PUBLIC_MAP_TILE_URL`), falling back to OpenStreetMap, which needs no key. Leaflet touches `window`, so it is loaded inside the effect only.
 * Pins are HTML (`divIcon`), so no marker images need serving.
 */
export function HotelMap({ points, zoom = 15, className }: { points: MapPoint[]; zoom?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = points.map((p) => `${p.id}:${p.lat}:${p.lng}:${p.label ?? ""}`).join("|");

  useEffect(() => {
    if (!ref.current || points.length === 0) return;
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    import("leaflet").then((L) => {
      if (cancelled || !ref.current) return;
      map = L.map(ref.current, { scrollWheelZoom: false });
      // VietMap when its tile URL is configured (Vietnamese labels), OpenStreetMap otherwise so the map always renders.
      const tileUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL;
      L.tileLayer(tileUrl || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: tileUrl ? 18 : 19,
        attribution: tileUrl
          ? (process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? "© VietMap")
          : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      for (const p of points) {
        const html = p.label ? `<span class="sr-map-pin">${escape(p.label)}</span>` : `<span class="sr-map-dot"></span>`;
        const marker = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ html, className: "", iconSize: undefined, iconAnchor: p.label ? undefined : [9, 9] }),
          title: p.title,
        }).addTo(map);
        if (p.title) {
          marker.bindPopup(p.href ? `<a href="${escape(p.href)}" class="sr-map-link">${escape(p.title)}</a>` : escape(p.title));
        }
      }
      if (points.length === 1) map.setView([points[0].lat, points[0].lng], zoom);
      else map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40] });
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
