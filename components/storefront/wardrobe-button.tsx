"use client";

import { Bookmark } from "lucide-react";
import { useRouter } from "next/navigation";
import type { CSSProperties, Ref } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { StorefrontIcon } from "./storefront-icon";
import type { useProductWardrobe } from "./product-wardrobe";
import styles from "./wardrobe-button.module.css";

type WardrobeButtonProps = {
  ref: Ref<HTMLButtonElement>;
  wardrobe: ReturnType<typeof useProductWardrobe>;
  disabled: boolean;
  onIncomplete?: () => void;
};

export function WardrobeButton({ ref, wardrobe, disabled, onIncomplete }: WardrobeButtonProps) {
  const router = useRouter();
  const { animateReturn, busy, label, nextIconIn, saved, shortcut } = wardrobe;

  function activate() {
    if (busy) return;
    if (shortcut) router.push(`${routes.customerWardrobe}?filter=created`);
    else if (!saved && onIncomplete) {
      if (!wardrobe.askGuestToSignIn()) onIncomplete();
    } else void wardrobe.toggle();
  }

  return (
    <Button ref={ref} className={styles.button} variant="outline" size="icon-lg"
      disabled={disabled} aria-busy={busy || undefined} aria-disabled={busy || undefined}
      aria-label={label} title={label} onClick={activate}>
      <span key={shortcut ? "wardrobe" : saved ? "saved" : "empty"} className={styles.icon}
        aria-hidden="true" data-animate={animateReturn} data-swapping={Boolean(nextIconIn)}
        style={nextIconIn ? { "--hold": `${nextIconIn}ms` } as CSSProperties : undefined}>
        {shortcut ? <StorefrontIcon name="wardrobe" className="size-5 opacity-100" /> :
          <Bookmark className="size-5 opacity-100" fill={saved ? "currentColor" : "none"} />}
      </span>
    </Button>
  );
}
