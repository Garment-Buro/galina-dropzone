export function k52PreviewPort() {
    const port = process.env.K52_PREVIEW_PORT ?? "";
    return /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535 ? Number(port) : undefined;
}
