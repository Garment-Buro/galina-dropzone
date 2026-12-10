"use client";

import { ArrowRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import styles from "./partner.module.css";

export function PayoutDetailsAction({ last4, children, className, variant, disabled, descriptionId }: {
  last4: string | null;
  children: ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  disabled?: boolean;
  descriptionId?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <Drawer>
      <DrawerTrigger ref={trigger} aria-label="Реквизиты для выплат" aria-describedby={descriptionId}
        render={<Button className={className} variant={variant} disabled={disabled} />}
      >
        {children}
      </DrawerTrigger>
      <DrawerPopup aria-modal="true" variant="responsive" backdrop="dim" desktopFrom={800} showBar initialFocus={heading} finalFocus={trigger}
        className={cn("mx-auto max-h-[min(86dvh,48rem)] max-w-full border-x sm:max-w-[32rem]", styles.centeredSheet)}
      >
        <DrawerHeader className="pt-6">
          <DrawerTitle ref={heading} tabIndex={-1} className="text-xl leading-tight font-extrabold tracking-tight sm:text-2xl">
            Реквизиты для выплат
          </DrawerTitle>
        </DrawerHeader>
        <DrawerPanel className="space-y-4 text-sm leading-relaxed">
          <DrawerDescription className={styles.taxDescription}><b>{last4 ? `Счёт •• ${last4}` : "Реквизиты не добавлены"}</b></DrawerDescription>
          <DrawerClose render={<Button className="dz-primary w-full justify-between text-left" />}>
            Готово <ArrowRight aria-hidden="true" />
          </DrawerClose>
        </DrawerPanel>
      </DrawerPopup>
    </Drawer>
  );
}
