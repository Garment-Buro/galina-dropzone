"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AppWindow, ArrowRight, Layers3, Lightbulb, Link as LinkIcon, Package, Share2, Truck, X, createLucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

export function AboutDrawer({ open }: { open: boolean }) {
  const router = useRouter();
  return (
    <Drawer open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) router.replace(routes.home, { scroll: false });
    }}>
      <DrawerPopup
        className={styles.aboutDrawer}
        finalFocus={() => document.getElementById("storefront-about-link")}
      >
        <AboutSteps key={String(open)} />
      </DrawerPopup>
    </Drawer>
  );
}

function AboutSteps() {
  const [stepIndex, setStepIndex] = useState(0);
  const registrationLink = useRef<HTMLAnchorElement>(null);
  const step = steps[stepIndex];
  const lastStep = stepIndex === steps.length - 1;

  useEffect(() => {
    if (lastStep) registrationLink.current?.focus({ preventScroll: true });
  }, [lastStep]);

  return (
    <>
      <AboutWave key={step.graphic} graphic={step.graphic} />
      <DrawerClose
        aria-label="Закрыть"
        render={<Button variant="ghost" size="icon" className={styles.aboutClose} />}
      >
        <X />
      </DrawerClose>
      <DrawerPanel className={styles.aboutPanel} scrollFade={false}>
        <DrawerHeader className={styles.aboutHeader} aria-live="polite" aria-atomic="true">
          <span className={styles.aboutStep}>Шаг {stepIndex + 1}/{steps.length}</span>
          <DrawerTitle className={styles.aboutTitle}>{step.title}</DrawerTitle>
          <DrawerDescription className={styles.aboutDescription}>{step.description}</DrawerDescription>
        </DrawerHeader>
        <ul className={styles.aboutFeatures}>
          {step.features.map(({ icon: Icon, text }) => (
            <li key={text}><span><Icon aria-hidden="true" /></span>{text}</li>
          ))}
        </ul>
      </DrawerPanel>
      <DrawerFooter variant="bare" className={styles.aboutFooter}>
        <div className={styles.aboutProgress} aria-hidden="true">
          {steps.map(({ title }, index) => <span key={title} data-active={index === stepIndex} />)}
        </div>
        {lastStep ? (
          <Button render={<Link ref={registrationLink} href={routes.register} />} className={styles.aboutNext}>
            Начать <ArrowRight aria-hidden="true" />
          </Button>
        ) : (
          <Button onClick={() => setStepIndex(stepIndex + 1)} className={styles.aboutNext}>
            Дальше <ArrowRight aria-hidden="true" />
          </Button>
        )}
      </DrawerFooter>
    </>
  );
}
