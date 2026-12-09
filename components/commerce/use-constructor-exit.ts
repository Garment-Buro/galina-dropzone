"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const exitGuard = "dropzoneGuestConstructor";

export function useConstructorExit(guarded: boolean) {
  const router = useRouter();
  const [confirmExit, setConfirmExit] = useState(false);
  const destination = useRef<string | null>(null);

  useEffect(() => {
    if (!guarded) return;
    const url = window.location.href;

    // Keep an entry for the guest editor so browser Back can offer the same
    // save-or-discard choice as the constructor header.
    function pushGuard() {
      window.history.pushState({ [exitGuard]: true }, "", url);
    }

    function onBack() {
      if (window.location.href !== url || window.history.state?.[exitGuard]) return;
      if (destination.current) {
        const href = destination.current;
        destination.current = null;
        router.replace(href);
        return;
      }
      pushGuard();
      setConfirmExit(true);
    }

    if (!window.history.state?.[exitGuard]) pushGuard();
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [guarded, router]);

  function leave(href: string) {
    if (destination.current) return;
    if (window.history.state?.[exitGuard]) {
      destination.current = href;
      window.history.back();
    } else {
      router.replace(href);
    }
  }

  return { confirmExit, setConfirmExit, leave };
}
