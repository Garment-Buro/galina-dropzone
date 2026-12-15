export type ScaleLimitsInput = {
    isCustom?: boolean;
    minScale: number;
    maxScale: number;
};

export const getCustomDecorationScaleLimits = ({ isCustom, minScale, maxScale }: ScaleLimitsInput) => {
    const min = isCustom ? Math.max(0.01, minScale) : minScale;
    return { min, max: Math.max(min, maxScale) };
};

type DecorationDropPoint = { x: number; y: number };
type DecorationDropInput = {
    centerPoint: DecorationDropPoint;
    existingItems: DecorationDropPoint[];
    canvasSize?: number | { width: number; height: number };
    minSpacing?: number;
};

const DECORATION_DROP_OFFSETS: DecorationDropPoint[] = [
    { x: 80, y: 0 }, { x: -80, y: 0 }, { x: 0, y: 80 }, { x: 0, y: -80 },
    { x: 58, y: 58 }, { x: -58, y: 58 }, { x: 58, y: -58 }, { x: -58, y: -58 },
];

const clampDropCoordinate = (value: number, canvasSize: number) => Math.min(Math.max(value, 0), canvasSize);

export const getNextDecorationDropPosition = ({
    centerPoint,
    existingItems,
    canvasSize = 1000,
    minSpacing = 72,
}: DecorationDropInput): DecorationDropPoint => {
    const width = typeof canvasSize === 'number' ? canvasSize : canvasSize.width;
    const height = typeof canvasSize === 'number' ? canvasSize : canvasSize.height;
    const center = {
        x: clampDropCoordinate(centerPoint.x, width),
        y: clampDropCoordinate(centerPoint.y, height),
    };
    const isOccupied = (point: DecorationDropPoint) => existingItems.some(
        (item) => Math.hypot(item.x - point.x, item.y - point.y) < minSpacing,
    );
    if (!isOccupied(center)) return center;

    for (let ring = 1; ring <= 6; ring += 1) {
        for (const offset of DECORATION_DROP_OFFSETS) {
            const candidate = {
                x: clampDropCoordinate(center.x + offset.x * ring, width),
                y: clampDropCoordinate(center.y + offset.y * ring, height),
            };
            if (!isOccupied(candidate)) return candidate;
        }
    }
    return center;
};

export type PanelSwipeInput = {
    isExpanded: boolean;
    deltaX: number;
    deltaY: number;
    threshold?: number;
};

export const getPanelSwipeAction = ({
    isExpanded,
    deltaX,
    deltaY,
    threshold = 45,
}: PanelSwipeInput): "expand" | "collapse" | "ignore" => {
    if (Math.abs(deltaY) <= threshold || Math.abs(deltaY) <= Math.abs(deltaX)) return "ignore";
    if (!isExpanded && deltaY < 0) return "expand";
    if (isExpanded && deltaY > 0) return "collapse";
    return "ignore";
};
