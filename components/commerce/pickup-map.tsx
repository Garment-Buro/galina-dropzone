"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { PickupPoint } from "@/lib/checkout";
import styles from "./pickup.module.css";

const normal = { radius: 8, fillColor: "#151513", color: "#fff", fillOpacity: 1, weight: 2 };
const chosen = { radius: 11, fillColor: "#f7bf39", color: "#151513", fillOpacity: 1, weight: 3 };

export function PickupMap({ points, selected, onSelect, onLocation }: {
  points: PickupPoint[]; selected?: PickupPoint; onSelect: (point: PickupPoint) => void;
  onLocation: (point: PickupPoint) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const [leaflet, setLeaflet] = useState<typeof Leaflet>();
  const [failure, setFailure] = useState(false);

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
    const bounds = leaflet.latLngBounds(points.map(p => [p.lat, p.lng]));
    active.fitBounds(bounds, { maxZoom: 15, padding: [30, 30], animate: false });
  }, [leaflet, points]);

  useEffect(() => {
    if (!leaflet || !map.current) return;
    const active = map.current;
    const L = leaflet;
    const group = L.layerGroup().addTo(active);
    // Keep co-located offices together even at maximum zoom and after selection.
    const locations = new Map<string, PickupPoint[]>();
    for (const point of points) {
      const key = point.lat + "," + point.lng;
      const offices = locations.get(key);
      if (offices) offices.push(point);
      else locations.set(key, [point]);
    }
    // Use fixed world pixels so that panning doesn't change the groups.
    function draw() {
      group.clearLayers();
      const clusters: { center: Leaflet.Point; members: PickupPoint[] }[] = [];
      const zoom = active.getZoom();
      const spacing = zoom < 12 ? 66 : 44;
      for (const offices of locations.values()) {
        const point = offices[0];
        const pixel = active.project([point.lat, point.lng]);
        const nearby = zoom < 17 && !(selected && offices.includes(selected)) && clusters.find(cluster =>
          cluster.center.distanceTo(pixel) < spacing && !(selected && cluster.members.includes(selected)));
        if (nearby) nearby.members.push(...offices);
        else clusters.push({ center: pixel, members: [...offices] });
      }
      for (const { members } of clusters) {
        const point = members[0];
        if (members.length === 1) {
          L.circleMarker([point.lat, point.lng], point === selected ? chosen : normal)
            .on("click", () => onSelect(point)).addTo(group);
        } else {
          const bounds = L.latLngBounds(members.map(p => [p.lat, p.lng]));
          const icon = L.divIcon({ className: styles.cluster, html: String(members.length), iconSize: [36, 36] });
          const sameLocation = members.every(item => item.lat === point.lat && item.lng === point.lng);
          const title = (sameLocation ? "Выбрать пункт в этом месте" : "Приблизить пункты выдачи") + " · " + members.length;
          L.marker([point.lat, point.lng], { icon, title, alt: title })
            .on("click", () => sameLocation ? onLocation(point) :
              active.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 })).addTo(group);
        }
      }
    }
    draw();
    active.on("zoomend", draw);
    if (selected) {
      const center: Leaflet.LatLngTuple = [selected.lat, selected.lng];
      if (active.getZoom() < 14) active.setView(center, 14, { animate: false });
      else active.panInside(center, { padding: [40, 40] });
    }
    return () => {
      active.off("zoomend", draw);
      group.remove();
    };
  }, [leaflet, points, selected, onSelect, onLocation]);
  return <div className={styles.mapFrame}>
    <div ref={box} className={styles.map} aria-label="Карта пунктов СДЭК" />
    {failure && <p role="status">Карта загрузилась не полностью. Попробуйте список.</p>}
  </div>;
}

