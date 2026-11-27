"use client";

import { Pencil } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import hoodieClosed from "@/assets/hoodie-opening/01-closed.png";
import hoodieOpeningLeft from "@/assets/hoodie-opening/opening-left.webp";
import hoodieOpeningRight from "@/assets/hoodie-opening/opening.webp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inscriptionLimit, routes } from "@/lib/contracts";
import { useSessionInscription } from "@/lib/session-inscription";
import styles from "./storefront.module.css";

// Total playback time of either WebP animation in milliseconds.
const openingDuration = 853;
const openingLoadTimeout = 3000;
const photoSizes = "(max-width: 639px) 100vw, 395px";
const actions = [
  { href: routes.constructor, direction: "left", frames: hoodieOpeningLeft, label: ["Создать", "вещь"] },
  { href: routes.register, direction: "right", frames: hoodieOpeningRight, label: ["Стать", "партнёром"] },
] as const;

type HeroAction = (typeof actions)[number];

export function StorefrontHero() {
  const router = useRouter();
  const [opening, setOpening] = useState<HeroAction | null>(null);
  const [inscription, setInscription] = useSessionInscription();
  const [editingInscription, setEditingInscription] = useState(false);
  const inscriptionInput = useRef<HTMLInputElement>(null);
  const inscriptionTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<{ href: string; timer: number } | null>(null);
  const inscriptionPreview = inscription.trim();

  useEffect(() => () => {
    if (pending.current) window.clearTimeout(pending.current.timer);
  }, []);

  function openInscription() {
    flushSync(() => setEditingInscription(true));
    inscriptionInput.current?.focus();
  }

  function finishInscription() {
    setInscription(inscriptionPreview);
    setEditingInscription(false);
    requestAnimationFrame(() => inscriptionTrigger.current?.focus());
  }

  function scheduleNavigation(delay: number) {
    const next = pending.current;
    if (!next) return;

    window.clearTimeout(next.timer);
    next.timer = window.setTimeout(() => {
      pending.current = null;
      router.push(next.href);
    }, delay);
  }

  function startOpening(event: { preventDefault: () => void }, action: HeroAction) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    event.preventDefault();
    if (pending.current || opening) return;

    pending.current = { href: action.href, timer: 0 };
    scheduleNavigation(openingLoadTimeout);
    setOpening(action);
  }

  return (
    <section className={`dz-grid ${styles.hero}`} aria-labelledby="home-title">
      <div className={styles.heroPhoto}>
        <div className={styles.heroPhotograph}>
          <Image src={hoodieClosed} alt="Графитовое худи на молнии" fill sizes={photoSizes} preload unoptimized />
          {opening && (
            <Image
              src={opening.frames}
              alt=""
              fill
              sizes={photoSizes}
              loading="eager"
              unoptimized
              data-opening={opening.direction}
              onLoad={() => scheduleNavigation(openingDuration)}
              onError={() => scheduleNavigation(0)}
            />
          )}
        </div>
        <div className={styles.heroLabel}>
          <Image className={styles.heroLabelBase} src="/storefront/hero-label-base.svg" alt="" width={64} height={86} />
          <Image className={styles.heroLabelFace} src="/storefront/hero-label.png" alt="" width={51} height={51} />
        </div>
        {inscriptionPreview && opening?.direction !== "right" && (
          <span className={styles.heroInscription}>{inscriptionPreview}</span>
        )}
        <div className={styles.heroActions}>
          {actions.map((action) => (
            <Link
              key={action.direction}
              href={action.href}
              className={styles.heroAction}
              onNavigate={(event) => startOpening(event, action)}
            >
              <span>{action.label[0]}<br />{action.label[1]}</span>
            </Link>
          ))}
        </div>
      </div>
      <h1 id="home-title" className={styles.heroTitle}>Galina DropZone</h1>
      {editingInscription ? (
        <form
          className={styles.inscriptionEditor}
          onSubmit={(event) => {
            event.preventDefault();
            finishInscription();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              finishInscription();
            }
          }}
        >
          <label htmlFor="hero-inscription" className="sr-only">Надпись на худи</label>
          <Input
            id="hero-inscription"
            ref={inscriptionInput}
            value={inscription}
            maxLength={inscriptionLimit}
            onChange={(event) => setInscription(event.target.value)}
            placeholder="Ваша надпись"
            enterKeyHint="done"
          />
          <Button type="submit">Готово</Button>
        </form>
      ) : (
        <Button
          ref={inscriptionTrigger}
          type="button"
          variant="secondary"
          className={styles.inscriptionLink}
          onClick={openInscription}
        >
          {inscriptionPreview ? <Pencil aria-hidden="true" /> : (
            <Image src="/storefront/inscription-plus.svg" alt="" width={11} height={11} />
          )}
          {inscriptionPreview ? "Изменить надпись" : "Добавить надпись"}
        </Button>
      )}
    </section>
  );
}
