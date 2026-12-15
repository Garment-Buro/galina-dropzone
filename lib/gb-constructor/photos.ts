export const photoLimit = 5;
export const photoMaxBytes = 15 * 1024 * 1024;
export const photoMaxPixels = 50_000_000;
export const photoPath = (originalId: string) => `/api/design/photos/${originalId}`;
export type Photo = { originalId: string; width: number; height: number };
