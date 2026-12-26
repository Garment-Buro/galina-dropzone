"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import styles from "./design-viewer.module.css";

type View = { scale: number; x: number; y: number };
const initial = { scale: 1, x: 0, y: 0 };

function ZoomImage({ src, name }: { src: string; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(initial);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [failed, setFailed] = useState(false);
  function points() {
    const [a, b = a] = pointers.current.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  function transform(factor: number, x = 0, y = 0, dx = 0, dy = 0) {
    const rect = box.current!.getBoundingClientRect();
    setView(current => {
      const scale = Math.max(1, Math.min(5, current.scale * factor));
      function limit(position: number, size: number) {
        const extent = (scale - 1) * size / 2;
        return Math.max(-extent, Math.min(position, extent));
      }
      return {
        scale, x: limit(x + dx + (current.x - x) * scale / current.scale, rect.width),
        y: limit(y + dy + (current.y - y) * scale / current.scale, rect.height),
      };
    });
  }
  useEffect(() => {
    const element = box.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || event.metaKey || event.altKey) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
      transform(Math.exp(-event.deltaY * unit * (event.ctrlKey ? .009 : .002)),
        event.clientX - bounds.left - bounds.width / 2, event.clientY - bounds.top - bounds.height / 2);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    const before = points();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = points();
    const rect = event.currentTarget.getBoundingClientRect();
    transform(before.distance ? after.distance / before.distance : 1,
      before.x - rect.left - rect.width / 2, before.y - rect.top - rect.height / 2, after.x - before.x, after.y - before.y);
  }
  return <>
    <div className={styles.stage} ref={box} onPointerDown={event => {
      if (pointers.current.size >= 2) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }} onPointerMove={drag} onLostPointerCapture={event => pointers.current.delete(event.pointerId)}
      onDoubleClick={() => transform(view.scale === 1 ? 2 : 1 / view.scale)}>
      {failed ? <span role="alert">Не удалось загрузить изображение</span> :
        <img key={src} src={src} alt={name} draggable={false} onError={() => setFailed(true)}
          style={{ transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")" }} />}
    </div>
    <div className={styles.tools}>
      <button type="button" aria-label="Уменьшить" disabled={view.scale <= 1} onClick={() => transform(1 / 1.5)}><Minus size={17} /></button>
      <button type="button" aria-label="Сбросить масштаб" onClick={() => setView(initial)}>{Math.round(view.scale * 100)}%</button>
      <button type="button" aria-label="Увеличить" disabled={view.scale >= 5} onClick={() => transform(1.5)}><Plus size={17} /></button>
    </div>
  </>;
}

// A single stock photograph has no complementary view. Render just the
// children for those products, without suggesting the reverse side exists.
export function DesignViewer({ image, name, children, className }: {
  image: string; name: string; children: ReactNode; className?: string;
}) {
  const cover = image.endsWith("/back") ? "back" : "front";
  const [side, setSide] = useState(cover);
  if (!/^\/api\/(design\/render|gb-preview)\/[\w-]+\/(front|back)$/.test(image)) return children;
  const src = image.replace(/\/(front|back)$/, "/" + side);
  return <Dialog.Root onOpenChange={open => { if (open) setSide(cover); }}>
    <Dialog.Trigger type="button" aria-label={"Посмотреть обе стороны · " + name} className={className}>{children}</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Backdrop data-overlay="viewer" className={styles.backdrop} />
      <Dialog.Popup className={styles.popup}>
        <header><Dialog.Title>{name}</Dialog.Title><Dialog.Close aria-label="Закрыть просмотр"><X size={20} /></Dialog.Close></header>
        <ZoomImage key={src} src={src} name={name + (side === "front" ? " спереди" : " сзади")} />
        <div className={styles.sides}>{["front","back"].map(id =>
          <button type="button" key={id} aria-pressed={side === id} onClick={() => setSide(id)}>{id === "front" ? "Спереди" : "Сзади"}</button>)}
        </div>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}

