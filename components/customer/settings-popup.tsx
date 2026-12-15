"use client";

import type { ComponentProps, ReactNode, Ref } from "react";
import styles from "@/components/storefront/storefront.module.css";
import { DrawerDescription, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import settings from "./settings-drawer.module.css";

// Use the same popup, heading and spacing in both cabinets. The drag handle,
// backdrop and Escape dismiss it without taking a row for a close button.
export function SettingsPopup(props: Pick<ComponentProps<typeof DrawerPopup>, "children" | "initialFocus" | "finalFocus">) {
  return (
    <DrawerPopup variant="responsive" backdrop="dim" showBar bottomSurface="var(--popover)"
      className={cn(styles.aboutDrawer, settings.drawer)} {...props} />
  );
}

export function SettingsPanel({ title, heading, back, description, children }: {
  title: string;
  heading?: Ref<HTMLHeadingElement>;
  back?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DrawerPanel className={styles.aboutAuthPanel} scrollFade={false}>
      <div className={cn(styles.aboutAuthHeading, back && settings.heading)}>
        {back}
        <DrawerTitle ref={heading} tabIndex={-1} className={styles.aboutAuthTitle}>{title}</DrawerTitle>
        {description && <DrawerDescription className={styles.aboutAuthDescription}>{description}</DrawerDescription>}
      </div>
      {children}
    </DrawerPanel>
  );
}
