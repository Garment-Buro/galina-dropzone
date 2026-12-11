"use client";

import {
  AppWindow, ArrowRight, Layers3, Lightbulb, Link as LinkIcon, type LucideIcon, Package, Share2, Truck, createLucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, type RefObject, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle,
} from "@/components/ui/drawer";
import { api } from "@/lib/api";
import { routes } from "@/lib/contracts";
import { AboutEmailSignIn } from "./about-email-sign-in";
import { StorefrontWave } from "./storefront-wave";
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
  startWithEmail = false,
  returnAfterEmail = routes.partner,
}: {
  open: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLAnchorElement | null>;
  startWithEmail?: boolean;
  returnAfterEmail?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const heightAnimation = useRef<Animation | null>(null);
  const closing = useRef(false);
  const [session, setSession] = useState({ open, id: 0 });

  // A fresh session can start before the previous closing transition unmounts.
  if (open !== session.open) setSession({ open, id: session.id + Number(open) });

  useEffect(() => {
    if (open) {
      closing.current = false;
      heightAnimation.current?.cancel();
      heightAnimation.current = null;
    }
  }, [open]);

  useEffect(() => () => heightAnimation.current?.cancel(), []);

  function changeContent(update: () => void) {
    const element = popup.current;
    const from = element?.offsetHeight ?? 0;
    heightAnimation.current?.cancel();
    heightAnimation.current = null;
    flushSync(update);
    if (!element || !from || !open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const to = element.offsetHeight;
    if (Math.abs(to - from) <= 1) return;

    // Let each screen keep its intrinsic height; the drawer's grid still positions it.
    const animation = element.animate([
      { height: `${from}px`, minHeight: "0px" },
      { height: `${to}px`, minHeight: "0px" },
    ], { duration: 300, easing: "cubic-bezier(.22, .76, .24, 1)", fill: "backwards" });
    heightAnimation.current = animation;
    animation.onfinish = () => {
      if (heightAnimation.current === animation) heightAnimation.current = null;
    };
  }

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
        ref={popup}
        className={styles.aboutDrawer}
        variant="responsive"
        backdrop="dim"
        showBar
        bottomSurface="var(--popover)"
        initialFocus={heading}
        finalFocus={trigger}
        onKeyDown={keepTabInAbout}
      >
        <AboutSteps key={session.id} open={open} heading={heading} startWithEmail={startWithEmail}
          returnAfterEmail={returnAfterEmail} changeContent={changeContent}
        />
      </DrawerPopup>
    </Drawer>
  );
}

function AboutSteps({ open, heading, startWithEmail, returnAfterEmail, changeContent }: {
  open: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  startWithEmail: boolean;
  returnAfterEmail: string;
  changeContent: (update: () => void) => void;
}) {
  const router = useRouter();
  const [stepIndex, setStepIndex] = useState(startWithEmail ? steps.length - 1 : 0);
  const [emailOpen, setEmailOpen] = useState(startWithEmail);
  const [checkingSession, setCheckingSession] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const sessionRequest = useRef<AbortController | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number; horizontal?: boolean } | null>(null);
  const lastStep = stepIndex === steps.length - 1;
  const step = steps[stepIndex];

  useLayoutEffect(() => () => {
    sessionRequest.current?.abort();
    sessionRequest.current = null;
  }, [open]);

  function moveStep(direction: number) {
    if (sessionRequest.current) return;
    const index = stepIndex + direction;
    if (index === steps.length) {
      void start();
      return;
    }
    if (index < 0) return;
    const viewport = panel.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (viewport) viewport.scrollTop = 0;
    setSessionError("");
    setStepIndex(index);
  }

  const swipeHandlers = {
    "data-base-ui-swipe-ignore": "x",
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const touch = event.touches[0];
      swipe.current = event.touches.length === 1 ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      const gesture = swipe.current;
      if (!gesture || gesture.horizontal !== undefined) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== gesture.id) {
        swipe.current = null;
        return;
      }
      const x = Math.abs(touch.clientX - gesture.x);
      const y = Math.abs(touch.clientY - gesture.y);
      if (Math.max(x, y) >= 10) gesture.horizontal = x > y + 4;
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const gesture = swipe.current;
      swipe.current = null;
      const touch = event.changedTouches[0];
      if (!gesture?.horizontal || touch?.identifier !== gesture.id) return;
      const x = touch.clientX - gesture.x;
      const y = touch.clientY - gesture.y;
      if (Math.abs(x) < 48 || Math.abs(x) < Math.abs(y) * 1.3) return;
      if (event.cancelable) event.preventDefault();
      moveStep(x < 0 ? 1 : -1);
    },
    onTouchCancel() { swipe.current = null; },
  };

  function enterEmail() {
    changeContent(() => setEmailOpen(true));
    heading.current?.focus({ preventScroll: true });
  }

  async function start() {
    if (!open || sessionRequest.current) return;
    const operation = new AbortController();
    sessionRequest.current = operation;
    setCheckingSession(true);
    setSessionError("");
    try {
      const { partner } = await api.session(operation.signal);
      if (operation.signal.aborted) return;
      if (partner) router.push(routes.partner);
      else enterEmail();
    } catch (reason) {
      if (!operation.signal.aborted) {
        setSessionError(reason instanceof Error ? reason.message : "Не удалось проверить вход. Попробуй ещё раз.");
      }
    } finally {
      if (sessionRequest.current === operation) {
        sessionRequest.current = null;
        setCheckingSession(false);
      }
    }
  }

  function returnToIntro() {
    changeContent(() => setEmailOpen(false));
    next.current?.focus({ preventScroll: true });
  }

  if (emailOpen) {
    return <AboutEmailSignIn open={open} heading={heading} onBack={returnToIntro} returnAfterEmail={returnAfterEmail} />;
  }

  return (
    <>
      <div className={styles.aboutArt} aria-hidden="true" {...swipeHandlers}>
        {steps.map(({ graphic }, index) => (
          <div key={graphic} className={styles.aboutSlide} data-active={index === stepIndex}>
            <StorefrontWave graphic={graphic} playing={open && index === stepIndex} className={styles.aboutGraphic} />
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
      <DrawerPanel ref={panel} className={styles.aboutPanel} scrollFade={false} {...swipeHandlers}>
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
      <DrawerFooter variant="bare" className={styles.aboutFooter} {...swipeHandlers}>
        <div className={styles.aboutProgress} aria-hidden="true">
          {steps.map(({ title }, index) => <span key={title} data-active={index === stepIndex} />)}
        </div>
        {sessionError && <p className={styles.aboutAuthError} role="alert">{sessionError}</p>}
        <Button
          ref={next}
          onClick={() => moveStep(1)}
          aria-busy={checkingSession || undefined}
          aria-disabled={checkingSession || undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              moveStep(event.key === "ArrowLeft" ? -1 : 1);
            }
          }}
          className={styles.aboutNext}
          data-about-action
        >
          {lastStep ? "Начать" : "Дальше"} <ArrowRight className={`size-[18px] opacity-100 ${styles.aboutArrow}`} aria-hidden="true" />
        </Button>
      </DrawerFooter>
    </>
  );
}
