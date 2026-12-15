"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { PickupPoint } from "@/lib/checkout";
import styles from "./pickup.module.css";

const normal = { radius: 8, fillColor: "#151513", color: "#fff", fillOpacity: 1, weight: 2 };
const chosen = { radius: 11, fillColor: "#f7bf39", color: "#151513", fillOpacity: 1, weight: 3 };

export function PickupMap({ points, selected, onSelect }: {
  points: PickupPoint[]; selected?: PickupPoint; onSelect: (point: PickupPoint) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const [leaflet, setLeaflet] = useState<typeof Leaflet>();
  const [failure, setFailure] = useState(false);
  const markers = useRef(new Map<string, Leaflet.CircleMarker>());
  useEffect(() => {
    let closed = false;
    let observer: ResizeObserver | undefined;
    // Load only after the user asks for a map. The list is immediately
    // usable on slow connections, without the carrier's widget or SDK.
    void import("leaflet").then(L => {
      if (closed || !box.current) return;
      const active = L.map(box.current, { preferCanvas: true, zoomControl: false, attributionControl: false,
        renderer: L.canvas({ tolerance: 9 }), maxZoom: 19, minZoom: 3 });
      map.current = active;
      L.control.zoom({ position: "topright", zoomInTitle: "Приблизить", zoomOutTitle: "Отдалить" }).addTo(active);
      L.control.attribution({ prefix: false }).addTo(active);
      L.tileLayer(process.env.NEXT_PUBLIC_DROPZONE_MAP_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
        updateWhenIdle: true, keepBuffer: 1,
      }).on("tileerror", () => setFailure(true)).addTo(active);
      observer = new ResizeObserver(() => active.invalidateSize());
      observer.observe(box.current);
      setLeaflet(L);
    }).catch(() => { if (!closed) setFailure(true); });
    return () => {
      closed = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    if (!leaflet || !map.current || !points.length) return;
    const active = map.current;
    const group = leaflet.layerGroup().addTo(active);
    const collection = markers.current;
    const bounds = leaflet.latLngBounds([]);
    for (const point of points) {
      bounds.extend([point.lat, point.lng]);
      collection.set(point.code, leaflet.circleMarker([point.lat, point.lng], normal)
        .on("click", () => onSelect(point)).addTo(group));
    }
    active.fitBounds(bounds, { maxZoom: 15, padding: [30, 30], animate: false });
    return () => {
      group.remove();
      collection.clear();
    };
  }, [leaflet, points, onSelect]);
  useEffect(() => {
    const marker = selected && markers.current.get(selected.code);
    if (!marker || !selected || !map.current) return;
    marker.setStyle(chosen).setRadius(chosen.radius).bringToFront();
    map.current.panInside([selected.lat, selected.lng], { padding: [30, 30] });
    return () => { marker.setStyle(normal).setRadius(normal.radius); };
  }, [leaflet, points, selected]);
  return <div className={styles.mapFrame}>
    <div ref={box} className={styles.map} aria-label="Карта пунктов СДЭК" />
    {failure && <p role="status">Карта загрузилась не полностью. Попробуйте список.</p>}
  </div>;
}

