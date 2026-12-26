declare global {
  var dropzonePayoutWorker: undefined | (() => void);
  var dropzoneCheckoutWorker: undefined | (() => void);
}

// Both workers run on long-lived production Node servers. Only checkout has a scheduler endpoint.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" && process.env.DROPZONE_PAYOUTS_ENABLED === "1") {
    const { startPayoutWorker } = await import("./lib/server/payout-worker");
    globalThis.dropzonePayoutWorker ??= startPayoutWorker();
  }
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" && process.env.DROPZONE_RECONCILE_ENABLED === "1") {
    const { startCheckoutWorker } = await import("./lib/server/checkout-reconcile");
    globalThis.dropzoneCheckoutWorker ??= startCheckoutWorker();
  }
}

