import type { StorefrontProfile } from "@/lib/api";

type Snapshot = { profile: StorefrontProfile | null };

let snapshot: Snapshot | undefined;
let revision = 0;
let observing = false;

export function invalidateStorefrontProfile() {
  revision++;
  snapshot = undefined;
}

function observeSessionBoundaries() {
  if (observing || typeof window === "undefined") return;
  observing = true;
  window.addEventListener("blur", invalidateStorefrontProfile);
  window.addEventListener("pagehide", invalidateStorefrontProfile);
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
