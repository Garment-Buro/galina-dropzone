import type { GarmentColor, Lettering, LetteringFont } from "@/lib/contracts";

const letteringPosition: Record<string, readonly [number, number]> = {
  "atelier-collaba": [49, 50],
  "rhinestone-denim": [46, 48],
  "cropped-zip-hoodie": [53, 47],
  "workwear-jacket": [60, 42],
  "drop-shoulder-hoodie": [48, 49],
};

export function defaultLettering(modelId: string, text: string, color: GarmentColor): Lettering {
  const [x, y] = letteringPosition[modelId] ?? [50, 45];
  return {
    text, x, y, scale: 1, font: "grotesk",
    color: color === "milk" || color === "sand" ? "#29292a" : "#f5f4f0",
  };
}

export function orderedLettering(layers: readonly Lettering[]): Lettering[] {
  return layers.filter(({ text }) => text.trim()).map(({ text, font, color, x, y, scale }) => ({
    text: text.trim(), font, color, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100,
    scale: Math.round(scale * 100) / 100,
  }));
}

export const letteringFontOptions: readonly { value: LetteringFont; label: string }[] = [
  { value: "grotesk", label: "Гротеск" },
  { value: "college", label: "Колледж" },
  { value: "script", label: "Рукописный" },
  { value: "gothic", label: "Готический" },
  { value: "antiqua", label: "Антиква" },
];

export const letteringInkOptions = [
  { value: "#f5f4f0", label: "Белый" },
  { value: "#c5c5c5", label: "Серебристый" },
  { value: "#969696", label: "Серый" },
  { value: "#29292a", label: "Чёрный" },
  { value: "#d6c8b9", label: "Бежевый" },
  { value: "#7e7c6a", label: "Оливковый" },
  { value: "#4e4138", label: "Коричневый" },
];
