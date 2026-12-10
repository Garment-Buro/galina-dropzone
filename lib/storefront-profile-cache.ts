import type { StorefrontProfile } from "@/lib/contracts";

type Snapshot = { profile: StorefrontProfile | null };

let snapshot: Snapshot | undefined;
let revision = 0;
let observing = false;
const sessionChangeKey = "dropzone:session-changed";

export function invalidateStorefrontProfile() {
  revision++;
  snapshot = undefined;
}

function observeSessionBoundaries() {
  if (observing || typeof window === "undefined") return;
  observing = true;
  window.addEventListener("blur", invalidateStorefrontProfile);
  window.addEventListener("pagehide", invalidateStorefrontProfile);
  window.addEventListener("storage", (event) => {
    if (event.key === sessionChangeKey) invalidateStorefrontProfile();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") invalidateStorefrontProfile();
  });
}

export function readStorefrontProfile() {
  observeSessionBoundaries();
  return typeof window === "undefined" ? undefined : snapshot;
}

export function rememberStorefrontProfile(profile: StorefrontProfile | null) {
  if (typeof window === "undefined") return;
  observeSessionBoundaries();
  snapshot = { profile };
}

export function storefrontProfileRevision() {
  observeSessionBoundaries();
  return revision;
}

export function notifyStorefrontSessionChange() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(sessionChangeKey, crypto.randomUUID());
  } catch {
    // The next focus still revalidates the session when browser storage is blocked.
  }
}

export function onExternalStorefrontSessionChange(listener: () => void) {
  const changed = (event: StorageEvent) => { if (event.key === sessionChangeKey) listener(); };
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}
