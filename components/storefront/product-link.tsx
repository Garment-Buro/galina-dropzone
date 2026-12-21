"use client";

import Link from "next/link";
import { useLayoutEffect, type ComponentProps } from "react";

// Only a same-tab Next navigation sets this marker. Copying a URL or opening
// it in a new tab must not carry the original tab's return path.
let pendingProduct: string | null = null;

export function ProductLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string }) {
  return <Link {...props} href={href} onNavigate={() => {
    pendingProduct = href.startsWith("/product/") ? new URL(href, location.href).href : null;
  }} />;
}

export function useProductReturn(slug: string, savedId?: string) {
  useLayoutEffect(() => {
    if (pendingProduct === location.href) {
      // Keep the marker on this history entry through reload and forward.
      history.replaceState({ ...history.state, productReturn: true }, "");
    }
    pendingProduct = null;
  }, [slug, savedId]);
}
