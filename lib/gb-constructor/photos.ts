export const photoLimit = 5;
export const photoMaxBytes = 15 * 1024 * 1024;
// Keep each request below the 1 MiB body limit of the shared reverse proxy.
export const photoPartBytes = 896 * 1024;
export const photoMaxPixels = 50_000_000;
export const photoPath = (originalId: string) => `/api/design/photos/${originalId}`;
export type Photo = { originalId: string; width: number; height: number };
