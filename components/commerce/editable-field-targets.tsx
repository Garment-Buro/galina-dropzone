"use client";

import { useRef } from "react";
import type { FieldBox, ProductTextField } from "@/lib/contracts";
import styles from "./editable-field-targets.module.css";

type Props = {
  fields: ProductTextField[];
  boxes?: Record<string, FieldBox>;
  values?: Record<string, string>;
  side: ProductTextField["side"];
  active?: number | null;
  onSelect: (index: number) => void;
  onEdit: (index: number) => void;
};

export function EditableFieldTargets({ fields, boxes, values, side, active, onSelect, onEdit }: Props) {
  const pointer = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ field: string; time: number } | null>(null);

  if (!fields.some(field => field.side === side)) return null;

  return <div className={styles.map}>
    <div className={styles.photoBounds}>
    {fields.map(({ id, example, side: fieldSide, box: initial }, index) => {
    if (side !== fieldSide) return null;
    const box = boxes?.[id] ?? initial;
    if (!box) return null;
    const label = values?.[id]?.trim() || example;
    return (
      <button key={id} type="button" className={styles.target} data-field-target={id} data-layer-drag=""
        aria-label={`Изменить надпись «${label}»`} aria-pressed={active === index}
        title="Нажмите дважды, чтобы изменить текст"
        style={{
          left: box.x + "%", top: box.y + "%", width: box.width + "%", height: box.height + "%",
          transform: `translate(-50%, -50%) rotate(${box.rotation}deg)`,
        }}
        onPointerDown={event => {
          pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: !event.isPrimary };
        }}
        onPointerMove={event => {
          const start = pointer.current;
          if (start && start.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
            start.moved = true;
            lastTap.current = null;
          }
        }}
        onPointerCancel={() => {
          pointer.current = null;
          lastTap.current = null;
        }}
        onClick={event => {
          // A keyboard / assistive-technology click opens the input immediately.
          if (event.detail && pointer.current?.moved) return;
          const previous = lastTap.current;
          if (!event.detail || (previous && previous.field === id && event.timeStamp - previous.time < 420)) {
            lastTap.current = null;
            onEdit(index);
          } else {
            lastTap.current = { field: id, time: event.timeStamp };
            onSelect(index);
          }
        }}
      />
    );
    })}
    </div>
  </div>;
}
