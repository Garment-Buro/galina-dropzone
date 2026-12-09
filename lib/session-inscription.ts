import { useSyncExternalStore } from "react";
import { inscriptionLimit } from "@/lib/contracts";

const storageKey = "dropzone:inscription";
const listeners = new Set<() => void>();
let fallbackInscription: string | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function readSessionInscription() {
  if (fallbackInscription !== undefined) return fallbackInscription;

  try {
    return (window.sessionStorage.getItem(storageKey) ?? "").slice(0, inscriptionLimit);
  } catch {
    return "";
  }
}

function writeInscription(value: string) {
  const inscription = value.slice(0, inscriptionLimit);

  try {
    if (inscription) window.sessionStorage.setItem(storageKey, inscription);
    else window.sessionStorage.removeItem(storageKey);
    fallbackInscription = undefined;
  } catch {
    fallbackInscription = inscription;
  }

  listeners.forEach((listener) => listener());
}

export function useSessionInscription() {
  const inscription = useSyncExternalStore(subscribe, readSessionInscription, () => "");
  return [inscription, writeInscription] as const;
}
