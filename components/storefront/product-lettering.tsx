"use client";

import { Check, Copy, Trash2 } from "lucide-react";
import { useRef, type PointerEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inscriptionLimit, type Lettering } from "@/lib/contracts";
import { letteringFontOptions, letteringInkOptions } from "@/lib/lettering-options";
import inputStyles from "./lettering-input.module.css";
import styles from "./product-detail.module.css";

export type DraftLettering = Lettering & { id: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(value, min));

export function LetteringOnGarment({ layer, active, onSelect, onChange, onDuplicate, onRemove, canDuplicate, art, readOnly }: {
  layer: DraftLettering;
  active: boolean;
  readOnly?: boolean;
  onSelect: () => void;
  onChange: (changes: Partial<Lettering>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  canDuplicate: boolean;
  art: RefObject<HTMLDivElement | null>;
}) {
  const drag = useRef<{
    pointer: number; clientX: number; clientY: number; width: number; height: number;
    x: number; y: number; scale: number; resize: boolean; direction: number;
  } | null>(null);

  function start(event: PointerEvent<HTMLButtonElement>, resize = false, direction = 1) {
    if (event.button !== 0 || !art.current) return;
    const { width, height } = art.current.getBoundingClientRect();
    if (!width || !height) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId, clientX: event.clientX, clientY: event.clientY, width, height,
      x: layer.x, y: layer.y, scale: layer.scale, resize, direction,
    };
    onSelect();
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const origin = drag.current;
    if (!origin || origin.pointer !== event.pointerId) return;
    const dx = (event.clientX - origin.clientX) / origin.width;
    const dy = (event.clientY - origin.clientY) / origin.height;
    onChange(origin.resize ? { scale: clamp(origin.scale + dx * origin.direction * 4, .6, 1.6) } : {
      x: clamp(origin.x + dx * 100, 10, 90), y: clamp(origin.y + dy * 100, 10, 90),
    });
  }

  return (
    <div className={styles.letteringLayer} data-active={active} style={{ left: `${layer.x}%`, top: `${layer.y}%` }}>
      {active && (
        <div className={styles.layerActions} role="group" aria-label="Действия с надписью">
          <Button variant="secondary" size="icon" className={styles.editorAction} aria-label="Дублировать надпись" disabled={!canDuplicate || !layer.text.trim()} onClick={onDuplicate}><Copy aria-hidden /></Button>
          <Button variant="secondary" size="icon" className={styles.editorAction} aria-label="Удалить надпись" onClick={onRemove}><Trash2 aria-hidden /></Button>
        </div>
      )}
      <button
        type="button"
        className={styles.letteringText}
        disabled={readOnly}
        style={{ color: layer.color, fontSize: `${layer.scale * 6.1}cqw`, pointerEvents: readOnly ? "none" : undefined }}
        data-layer-drag
        data-font={layer.font}
        aria-label={readOnly ? layer.text : layer.text ? `Редактировать надпись ${layer.text}` : "Новая надпись"}
        aria-pressed={active}
        onClick={onSelect}
        onPointerDown={start}
        onPointerMove={move}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 5 : 1;
          const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
          const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
          if (dx || dy) {
            event.preventDefault();
            onChange({ x: clamp(layer.x + dx, 10, 90), y: clamp(layer.y + dy, 10, 90) });
          }
        }}
      >
        {layer.text || "Аа"}
      </button>
      {active && ["tl", "tr", "bl", "br"].map((corner) => (
        <button
          key={corner}
          type="button"
          tabIndex={corner === "br" ? 0 : -1}
          className={styles.letteringHandle}
          data-layer-drag
          data-corner={corner}
          aria-label="Изменить размер надписи"
          onPointerDown={(event) => start(event, true, corner.endsWith("l") ? -1 : 1)}
          onPointerMove={move}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(event) => {
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
              event.preventDefault();
              const grow = event.key === "ArrowRight" || event.key === "ArrowUp";
              onChange({ scale: clamp(layer.scale + (grow ? .1 : -.1), .6, 1.6) });
            }
          }}
        />
      ))}
    </div>
  );
}

export function LetteringInput({ input, text, onChange, onDone, maxLength = inscriptionLimit,
  label = "Текст надписи", placeholder = "Введите текст" }: {
  input: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  onDone: () => void;
  maxLength?: number;
  label?: string;
  placeholder?: string;
}) {
  return (
    <div className={`${styles.letteringInputRow} ${inputStyles.surface}`}>
      <Input
        ref={input}
        aria-label={label}
        autoComplete="off"
        value={text}
        maxLength={maxLength}
        placeholder={placeholder}
        enterKeyHint="done"
        unstyled
        className={`${styles.letteringInput} ${inputStyles.control}`}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === "Escape") && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onDone();
          }
        }}
      />
      <Button variant="secondary" size="icon" className={`${styles.editorAction} ${inputStyles.confirm}`} aria-label="Готово" onClick={onDone}><Check aria-hidden /></Button>
    </div>
  );
}

export function LetteringEditor({ layer, input, onChange, onDone }: {
  layer: DraftLettering;
  input: RefObject<HTMLInputElement | null>;
  onChange: (changes: Partial<Lettering>) => void;
  onDone: () => void;
}) {
  return (
    <div className={styles.letteringEditor} id="product-lettering-options">
      <LetteringInput input={input} text={layer.text} onChange={text => onChange({ text })} onDone={onDone} />
      <fieldset>
        <legend>Шрифт</legend>
        <div className={styles.fonts}>
          {letteringFontOptions.map(({ value, label }) => (
            <label key={value} className={styles.fontOption}>
              <input className="sr-only" type="radio" name="lettering-font" value={value} checked={layer.font === value} onChange={() => onChange({ font: value })} />
              <span className={styles.fontCard}><b aria-hidden data-font={value}>Аа</b>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Цвет надписи</legend>
        <div className={styles.inkPalette}>
          {letteringInkOptions.map(({ value, label }) => (
            <label key={value} className={styles.swatchOption}>
              <input className="sr-only" type="radio" name="lettering-color" value={value} aria-label={label} checked={layer.color === value} onChange={() => onChange({ color: value })} />
              <span className={styles.swatch} style={{ backgroundColor: value }} />
            </label>
          ))}
          <label className={styles.customInk}>
            <input type="color" aria-label="Свой цвет надписи" value={layer.color} onChange={(event) => onChange({ color: event.target.value })} />
          </label>
        </div>
      </fieldset>
    </div>
  );
}
