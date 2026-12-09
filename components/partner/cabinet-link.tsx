"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

export function navigateCabinet(href: string, { scroll = true, replace = false } = {}) {
  if (new URL(href, window.location.href).href === window.location.href) return;

  // Next synchronizes these history entries with usePathname and useSearchParams.
  if (replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  if (scroll) window.scrollTo(0, 0);
}

export function CabinetLink({ href, scroll, replace, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate" | "prefetch"> & {
  href: string;
}) {
  return (
    <Link
      {...props} href={href} scroll={scroll} replace={replace} prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        navigateCabinet(href, { scroll, replace });
      }}
    />
  );
}
