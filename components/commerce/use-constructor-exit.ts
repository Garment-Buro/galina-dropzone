"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { routes } from "@/lib/contracts";

const exitGuard = "dropzoneGuestConstructor";

export function useConstructorExit(guarded: boolean, dismissOnBack?: () => void, savedItemId?: string) {
  const router = useRouter();
  const [confirmExit, setConfirmExit] = useState(false);
  const destination = useRef<string | null>(null);
  const confirmOrDismiss = useEffectEvent(() => {
    if (dismissOnBack) dismissOnBack();
    else setConfirmExit(true);
  });

  useEffect(() => {
    if (savedItemId) {
      // Reload should reopen this draft without remounting the canvas on save.
      // A guest has an extra history entry for the sign-in/exit prompt.
      const href = routes.editItem(savedItemId);
      const bindDraft = () => window.history.replaceState(null, "", href);
      if (window.history.state?.[exitGuard]) {
        window.addEventListener("popstate", bindDraft, { once: true });
        window.history.back();
        return () => window.removeEventListener("popstate", bindDraft);
      }
      if (window.location.pathname + window.location.search !== href) bindDraft();
      return;
    }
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
      confirmOrDismiss();
    }

    if (!window.history.state?.[exitGuard]) pushGuard();
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [guarded, router, savedItemId]);

  function leave(href: string) {
    if (destination.current) return;
    if (guarded && window.history.state?.[exitGuard]) {
      destination.current = href;
      window.history.back();
    } else {
      router.replace(href);
    }
  }

  return { confirmExit, setConfirmExit, leave };
}
