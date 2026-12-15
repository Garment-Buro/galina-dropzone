import { garmentColors, type GarmentColor } from "@/lib/contracts";

// Pilot IDs predate the shop palette. Keep the existing mapping for archived
// models while using exact storefront IDs for newly added SKU colours.
export function buyerColor(hex: string | null): GarmentColor {
  return garmentColors.find(row => row.hex.toLowerCase() === hex?.toLowerCase())?.id
    ?? (/^#(?:f|e)/i.test(hex ?? "") ? "milk" : "black");
}

export function fabricMatchesColor(fabric: { color_name: string; color_hex: string | null }, color: string) {
  const normalized = (name: string) => name.trim().toLowerCase().replaceAll("ё", "е");
  const preset = garmentColors.find(row => normalized(row.name) === normalized(color));
  return normalized(fabric.color_name) === normalized(color) ||
    Boolean(preset && fabric.color_hex?.toLowerCase() === preset.hex.toLowerCase());
}
