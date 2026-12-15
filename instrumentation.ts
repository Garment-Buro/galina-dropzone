declare global {
  var dropzoneCheckoutWorker: undefined | (() => void);
}

// Long-lived production Node servers only. Dev, builds and serverless
// deployments can run the protected endpoint from a separate scheduler.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" && process.env.DROPZONE_RECONCILE_ENABLED === "1") {
    const { startCheckoutWorker } = await import("./lib/server/checkout-reconcile");
    globalThis.dropzoneCheckoutWorker ??= startCheckoutWorker();
  }
}

