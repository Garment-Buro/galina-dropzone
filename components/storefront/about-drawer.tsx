"use client";

import Link from "next/link";
import {
  AppWindow, ArrowRight, Layers3, Lightbulb, Link as LinkIcon, type LucideIcon, Package, Share2, Truck, createLucideIcon,
} from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle,
} from "@/components/ui/drawer";
import { routes } from "@/lib/contracts";
import { AboutWave } from "./about-wave";
import styles from "./storefront.module.css";

const SewingMachine = createLucideIcon("sewing-machine", [
  ["path", { d: "M2 20h20M4 20v-6h3v3h4v-5H4V7h12a4 4 0 0 1 4 4v9M15 7V3m3 4V4M20 10h2v6h-2", key: "body" }],
]);

const AscendingBars = createLucideIcon("ascending-bars", [
  ["rect", { x: "2", y: "14", width: "4", height: "7", rx: ".65", key: "short" }],
  ["rect", { x: "10", y: "9", width: "4", height: "12", rx: ".65", key: "middle" }],
  ["rect", { x: "18", y: "3", width: "4", height: "18", rx: ".65", key: "tall" }],
]);

const steps = [
  {
    title: "Придумайте вещь",
    description: "Создайте худи, футболку или другой айтем в конструкторе — выберите модель, цвет и детали.",
    graphic: "handshake",
    features: [
      { icon: Layers3, text: "Без закупки партии" },
      { icon: Package, text: "Без склада" },
      { icon: Lightbulb, text: "Своя идея" },
    ],
  },
  {
    title: "Поделитесь ссылкой",
    description: "Получите ссылку на вещь и отправьте её подписчикам, друзьям или клиентам — продавайте там, где уже есть ваша аудитория.",
    graphic: "link",
    features: [
      { icon: LinkIcon, text: "Своя ссылка" },
      { icon: Share2, text: "Можно в соцсетях" },
      { icon: AppWindow, text: "Без своего сайта" },
    ],
  },
  {
    title: "Получайте доход",
    description: "Когда заказ оформлен, мы сами шьём и отправляем вещь покупателю, а вы зарабатываете с каждой продажи.",
    graphic: "earnings",
    features: [
      { icon: SewingMachine, text: "Шьём под заказ" },
      { icon: Truck, text: "Доставка на нас" },
      { icon: AscendingBars, text: "Доход с каждой продажи" },
    ],
  },
] as const;

function AboutFeatures({ features }: { features: readonly { icon: LucideIcon; text: string }[] }) {
  return (
    <ul className={styles.aboutFeatures}>
      {features.map(({ icon: Icon, text }) => (
        <li key={text}><span><Icon aria-hidden="true" /></span>{text}</li>
      ))}
    </ul>
  );
}

export function AboutDrawer({
  open,
  onClose,
  trigger,
}: {
  open: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLAnchorElement | null>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const closing = useRef(false);

  useEffect(() => {
    if (open) closing.current = false;
  }, [open]);

  function keepTabInAbout(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const action = event.currentTarget.querySelector<HTMLElement>("[data-about-action]");
    if (!action) return;
    const first = event.currentTarget.querySelector<HTMLElement>('[data-slot="drawer-close"]');
    if (!first) return;
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      action.focus();
    } else if (!event.shiftKey && event.target === action) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => {
      if (nextOpen || !open || closing.current) return;
      closing.current = true;
      onClose();
    }}>
      <DrawerPopup
        className={styles.aboutDrawer}
        variant="responsive"
        showBar
        bottomSurface="var(--popover)"
        portalProps={{ className: styles.aboutPortal }}
        initialFocus={heading}
        finalFocus={trigger}
        onKeyDown={keepTabInAbout}
      >
        <AboutSteps open={open} heading={heading} />
      </DrawerPopup>
    </Drawer>
  );
}

function AboutSteps({ open, heading }: { open: boolean; heading: RefObject<HTMLHeadingElement | null> }) {
  const [wasOpen, setWasOpen] = useState(open);
  const [stepIndex, setStepIndex] = useState(0);
  const cabinetLink = useRef<HTMLAnchorElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const step = steps[stepIndex];
  const lastStep = stepIndex === steps.length - 1;

  // The drawer can reopen before the closing animation unmounts its contents.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setStepIndex(0);
  }

  useEffect(() => {
    if (lastStep) cabinetLink.current?.focus({ preventScroll: true });
  }, [lastStep]);

  function advance() {
    const viewport = panel.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (viewport) viewport.scrollTop = 0;
    setStepIndex(stepIndex + 1);
  }

  return (
    <>
      <div className={styles.aboutArt} aria-hidden="true">
        {steps.map(({ graphic }, index) => (
          <div key={graphic} className={styles.aboutSlide} data-active={index === stepIndex}>
            <AboutWave graphic={graphic} playing={open && index === stepIndex} />
          </div>
        ))}
      </div>
      <DrawerClose render={<Button variant="outline" className={`sr-only focus-visible:not-sr-only ${styles.aboutDismiss}`} />}>
        Закрыть
      </DrawerClose>
      <DrawerHeader className="sr-only" aria-live="polite" aria-atomic="true">
        <span>Шаг {stepIndex + 1}/{steps.length}</span>
        <DrawerTitle ref={heading} tabIndex={-1}>{step.title}</DrawerTitle>
        <DrawerDescription>{step.description}</DrawerDescription>
      </DrawerHeader>
      <DrawerPanel ref={panel} className={styles.aboutPanel} scrollFade={false}>
        {steps.map(({ title, description, features }, index) => {
          const active = index === stepIndex;
          return (
            <div key={title} className={styles.aboutSlide} data-active={active} inert={!active} aria-hidden={!active || undefined}>
              <DrawerHeader className={styles.aboutHeader} aria-hidden="true">
                <span className={styles.aboutStep}>Шаг {index + 1}/{steps.length}</span>
                <h2 className={styles.aboutTitle}>{title}</h2>
                <p className={styles.aboutDescription}>{description}</p>
              </DrawerHeader>
              <AboutFeatures features={features} />
            </div>
          );
        })}
      </DrawerPanel>
      <DrawerFooter variant="bare" className={styles.aboutFooter}>
        <div className={styles.aboutProgress} aria-hidden="true">
          {steps.map(({ title }, index) => <span key={title} data-active={index === stepIndex} />)}
        </div>
        {lastStep ? (
          <Button render={<Link ref={cabinetLink} href={routes.partnerIntro} />} className={styles.aboutNext} data-about-action>
            Начать <ArrowRight className={`size-[18px] opacity-100 ${styles.aboutArrow}`} aria-hidden="true" />
          </Button>
        ) : (
          <Button onClick={advance} className={styles.aboutNext} data-about-action>
            Дальше <ArrowRight className={`size-[18px] opacity-100 ${styles.aboutArrow}`} aria-hidden="true" />
          </Button>
        )}
      </DrawerFooter>
    </>
  );
}
