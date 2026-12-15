import type { CanvasBounds, ConstructorDraftState, ModelView } from "./types";

// The base is a square photograph, centred inside the model's measured bounding box.
// Keep these placement guides shared by the canvas and the server-side preflight.
export function getPrintZones(bounds: CanvasBounds, side: ModelView): CanvasBounds[] {
  const edge = Math.min(bounds.width, bounds.height);
  const x = bounds.x + (bounds.width - edge) / 2;
  const y = bounds.y + (bounds.height - edge) / 2;
  const rect = (left: number, top: number, width: number, height: number) => ({
    x: x + left * edge, y: y + top * edge, width: width * edge, height: height * edge,
  });
  return side === "front" ? [rect(.29,.35,.19,.23), rect(.52,.35,.19,.23)] : [rect(.29,.32,.42,.46)];
}

export function printIssue(draft: ConstructorDraftState): string | null {
  for (const layer of draft.customization.decorations) {
    const angle = layer.rotation * Math.PI / 180;
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    const w = (layer.originalWidth ?? 50) * layer.scale;
    const h = (layer.originalHeight ?? layer.originalWidth ?? 50) * layer.scale;
    const dx = (c * w + s * h) / 2;
    const dy = (s * w + c * h) / 2;
    const zones = getPrintZones(draft.modelBounds, layer.view);
    if (!zones.some(zone => layer.x - dx >= zone.x - .01 && layer.x + dx <= zone.x + zone.width + .01 &&
        layer.y - dy >= zone.y - .01 && layer.y + dy <= zone.y + zone.height + .01)) {
      return (layer.view === "front" ? "Спереди" : "Сзади") + " · «" + layer.name + "» выходит за зону нанесения. Уменьши или передвинь элемент.";
    }
  }
  return null;
}
