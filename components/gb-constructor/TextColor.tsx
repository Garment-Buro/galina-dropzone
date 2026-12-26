"use client";

import { useLayoutEffect, useRef } from "react";
import styles from "./TextColor.module.css";

// Keep the same native control mounted while the platform picker is open.
// Preview drags locally. Only a committed change should rerender the artwork.
export function TextColor({ color, onChange, label, captionClass }: {
  color: string;
  onChange: (value: string) => void;
  label: string;
  captionClass?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = ref.current!;
    input.value = color;
    input.parentElement!.style.setProperty("--ink", color);
  }, [color]);
  useLayoutEffect(() => {
    const input = ref.current!;
    const commit = () => onChange(input.value);
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, [onChange]);
  return (
    <label className={styles.control} data-vertical={captionClass ? true : undefined}>
      <input ref={ref} type="color" aria-label={label} defaultValue={color}
        onInput={event => event.currentTarget.parentElement!.style.setProperty("--ink", event.currentTarget.value)} />
      <span className={styles.sample} aria-hidden />
      <span className={captionClass}>Цвет</span>
    </label>
  );
}
