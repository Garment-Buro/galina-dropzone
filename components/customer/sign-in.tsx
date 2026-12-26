"use client";

import { useRef, type KeyboardEvent, type RefObject } from "react";
import { AboutEmailSignIn } from "@/components/storefront/about-email-sign-in";
import storefrontStyles from "@/components/storefront/storefront.module.css";
import { Drawer, DrawerPopup } from "@/components/ui/drawer";
import { routes } from "@/lib/contracts";

export function CustomerSignIn({ open, onOpenChange, onAuthenticated, trigger, fallbackFocus, passwordLoginInNewTab, backToCart }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAuthenticated: () => void | Promise<void>;
  trigger: RefObject<HTMLElement | null>;
  fallbackFocus?: RefObject<HTMLElement | null>;
  passwordLoginInNewTab?: boolean;
  backToCart?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);

  function keepFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]',
    )).filter((control) => control.tabIndex >= 0 && !control.matches(":disabled") && control.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    const target = event.target;
    const outsideControls = !controls.includes(target as HTMLElement);
    const next = event.shiftKey && (target === first || outsideControls) ? last
      : !event.shiftKey && (target === last || outsideControls) ? first : undefined;
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="responsive" backdrop="dim" showBar bottomSurface="var(--popover)"
        data-cart-login={backToCart || undefined}
        className={storefrontStyles.aboutDrawer} initialFocus={heading} onKeyDown={keepFocus}
        finalFocus={() => trigger.current ?? fallbackFocus?.current ?? true}>
        <AboutEmailSignIn open={open} heading={heading} onAuthenticated={onAuthenticated} returnAfterEmail={routes.customer}
          onBack={backToCart ? () => onOpenChange(false) : undefined} passwordLoginInNewTab={passwordLoginInNewTab} />
      </DrawerPopup>
    </Drawer>
  );
}
