"use client";

import { Check, Type, X } from "lucide-react";
import type { RefObject } from "react";
import { garmentColors, type FieldStyles, type GarmentColor, type Product } from "@/lib/contracts";
import { TEXT_FONTS } from "@/lib/gb-constructor/utils/textDecoration";
import "@/components/gb-constructor/text-fonts.css";
import styles from "./product-tools.module.css";

type ColorOption = (typeof garmentColors)[number];
const atelierSwatches: Partial<Record<GarmentColor, string>> = {
  graphite: "#6c6c6c", sand: "#c1b8ac", black: "#1c1c1c", milk: "#fff",
};
const inks = [
  ["#ffffff", "Белый"], ["#181818", "Чёрный"], ["#888888", "Серый"], ["#ec3737", "Красный"],
  ["#ff951c", "Оранжевый"], ["#2563eb", "Синий"], ["#25845b", "Зелёный"],
] as const;

export function FabricOptions({ colors, color, onChange, atelier }: {
  colors: readonly ColorOption[]; color: GarmentColor; onChange: (value: GarmentColor) => void; atelier: boolean;
}) {
  const name = colors.find(option => option.id === color)?.name;
  return (
    <fieldset className={styles.fabric} data-product-tools>
      <legend className="sr-only">Цвет ткани</legend>
      {colors.map(({ id, hex, name }) => (
        <label key={id} className={styles.swatch} title={name}>
          <input type="radio" name="garment-color" className="sr-only" value={id} aria-label={name}
            checked={color === id} onChange={() => onChange(id)} />
          <span style={{ backgroundColor: (atelier && atelierSwatches[id]) || hex }} />
        </label>
      ))}
      <span className={styles.colorName} aria-live="polite">{name}</span>
    </fieldset>
  );
}

export function FieldTools({ fields, values, fieldStyles, index, input, edit, onText, onStyle, onDone }: {
  fields: NonNullable<Product["textFields"]>;
  values: Record<string, string>;
  fieldStyles: FieldStyles;
  index: number | null;
  input: RefObject<HTMLInputElement | null>;
  edit: (index: number) => void;
  onText: (id: string, value: string) => void;
  onStyle: (id: string, style: FieldStyles[string]) => void;
  onDone: () => void;
}) {
  const field = index === null ? undefined : fields[index];
  if (!field) return (
    <div className={styles.chips} data-product-tools>
      {fields.map(({ id, example, side }, i) => (
        <button key={id} type="button" data-field-chip={i} onClick={() => edit(i)}>
          <Type size={14} aria-hidden />
          <span>{values[id]?.trim() || example || `Надпись ${i+1}`}</span>
          <small>{side === "front" ? "Спереди" : "Сзади"}</small>
        </button>
      ))}
    </div>
  );
  const { id, example, maxLength } = field;
  const { color, fontId } = fieldStyles[id] ?? field;
  return (
    <section className={styles.editor} aria-label="Изменить надпись" data-product-tools>
      <div className={styles.row}>
        <input ref={input} className={styles.text} aria-label={`Текст надписи ${index! + 1}`}
          value={values[id] ?? ""} placeholder={example} autoComplete="off" maxLength={maxLength} enterKeyHint="done"
          onChange={event => onText(id, event.target.value)}
          onKeyDown={event => {
            if ((event.key === "Escape" || event.key === "Enter") && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onDone();
            }
          }} />
        <small>{values[id]?.length ?? 0}/{maxLength}</small>
        <button type="button" onClick={onDone} aria-label="Готово">
          {values[id]?.trim() ? <Check size={19} /> : <X size={18} />}
        </button>
      </div>
      <fieldset className={styles.fonts}>
        <legend className="sr-only">Шрифт</legend>
        {TEXT_FONTS.map(font => (
          <label key={font.id}>
            <input type="radio" className="sr-only" name="field-font" checked={font.id === fontId} aria-label={font.label}
              onChange={() => onStyle(id, { color, fontId: font.id })} />
            <span style={{ fontFamily: font.family, fontWeight: font.weight }}>{font.label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className={styles.inks}>
        <legend className="sr-only">Цвет надписи</legend>
        {inks.map(([hex, name]) => (
          <label key={hex} className={styles.swatch} title={name}>
            <input type="radio" className="sr-only" name="field-ink" checked={hex === color.toLowerCase()}
              aria-label={name} onChange={() => onStyle(id, { color: hex, fontId })} />
            <span style={{ backgroundColor: hex }} />
          </label>
        ))}
        <label className={styles.swatch}>
          <input type="color" aria-label="Свой цвет надписи" value={color}
            onChange={event => onStyle(id, { color: event.target.value, fontId })} />
          <span style={{ background: inks.some(([hex]) => hex === color.toLowerCase())
            ? "conic-gradient(#ff614a, #ffdb39, #88cd6c, #5fb5ff, #ac64f4, #ff614a)" : color }} />
        </label>
      </fieldset>
    </section>
  );
}
