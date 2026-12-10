"use client";

import { Dialog } from "@base-ui/react/dialog";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useId, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { useSessionInscription } from "@/lib/session-inscription";
import { cn, formatMoney } from "@/lib/utils";
import { CabinetLink } from "./cabinet-link";
import styles from "./partner-offer.module.css";

const sampleInscription = "ATELIER";
const offerInscriptionLimit = 7;
const unitCost = 4000;
const maxPrice = 16000;
const quantities = [1, 10, 50, 100, 200, 250, 500] as const;

function OfferIcon({ name }: { name: "close" | "edit" | "arrow" }) {
  const [width, height] = { close: [9.5, 9.5], edit: [12.3, 12.3], arrow: [14.6, 11.6] }[name];
  return <Image src={"/partner/offer/" + name + ".svg"} alt="" width={width} height={height} unoptimized />;
}

function revealQuantity({ currentTarget: rail, target }: ReactFocusEvent<HTMLFieldSetElement>) {
  const option = target.closest("label");
  if (!option) return;

  // Wait for the browser's focus scroll, then reveal the full chip and its outline.
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    const railBounds = rail.getBoundingClientRect();
    const optionBounds = option.getBoundingClientRect();
    const left = optionBounds.left - railBounds.left - 4;
    const right = optionBounds.right - railBounds.right + 4;
    if (left < 0) rail.scrollLeft += left;
    else if (right > 0) rail.scrollLeft += right;
  });
}

function keepOfferInPlace(popup: HTMLDivElement, body: HTMLDivElement, field: HTMLInputElement) {
  const viewport = window.visualViewport;
  if (!viewport || !window.matchMedia("(any-pointer: coarse)").matches) return;

  let rest = { top: viewport.offsetTop, height: viewport.height };
  let anchor: { screenTop: number; width: number } | null = null;
  let shift = 0;
  let frame = 0;
  let scrollBeforeReveal: number | null = null;

  function resetEditorScroll() {
    body.removeAttribute("data-keyboard-scroll");
    body.style.removeProperty("--offer-keyboard-scroll-end");
    if (scrollBeforeReveal !== null) body.scrollTop = scrollBeforeReveal;
    scrollBeforeReveal = null;
  }

  function update() {
    if (!viewport) return;
    const { offsetTop, height, scale, width } = viewport;
    const keyboardOpen = height < rest.height - 70;
    const panned = Math.abs(offsetTop - rest.top) >= 1;
    const editing = field === document.activeElement;
    if (anchor && (scale !== 1 || Math.abs(width - anchor.width) >= 1 || (!editing && !keyboardOpen && !panned))) {
      anchor = null;
    }

    // Keep the dialog's screen position while Safari pans the visual viewport.
    // Translate alone leaves the dialog size, centering rules, and opening animation intact.
    const layoutTop = popup.getBoundingClientRect().top - shift;
    shift = anchor && (keyboardOpen || panned) ? anchor.screenTop + offsetTop - layoutTop : 0;
    if (shift) popup.style.setProperty("--offer-keyboard-shift", `${shift}px`);
    else popup.style.removeProperty("--offer-keyboard-shift");

    if (!anchor || !keyboardOpen) resetEditorScroll();
    if (!anchor && scale === 1) rest = { top: offsetTop, height };
    if (!anchor || !keyboardOpen || !editing) return;

    const overlap = field.getBoundingClientRect().bottom - offsetTop - height + 8;
    if (overlap <= 1) return;
    scrollBeforeReveal ??= body.scrollTop;
    const neededBottom = Math.ceil(body.scrollTop + overlap + body.clientHeight);
    if (neededBottom > body.scrollHeight) {
      // Extend the scrollable area without taking any space in the dialog layout.
      body.style.setProperty("--offer-keyboard-scroll-end", `${neededBottom}px`);
      body.setAttribute("data-keyboard-scroll", "");
    }
    body.scrollTop += overlap;
  }

  function scheduleUpdate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  function startEditing() {
    if (!viewport || viewport.scale !== 1 || anchor) return;
    anchor = { screenTop: popup.getBoundingClientRect().top - rest.top, width: viewport.width };
    scheduleUpdate();
  }

  field.addEventListener("focus", startEditing);
  field.addEventListener("blur", scheduleUpdate);
  viewport.addEventListener("resize", scheduleUpdate);
  viewport.addEventListener("scroll", scheduleUpdate);
  window.addEventListener("resize", scheduleUpdate);
  window.addEventListener("scroll", scheduleUpdate, { passive: true });

  return () => {
    field.removeEventListener("focus", startEditing);
    field.removeEventListener("blur", scheduleUpdate);
    viewport.removeEventListener("resize", scheduleUpdate);
    viewport.removeEventListener("scroll", scheduleUpdate);
    window.removeEventListener("resize", scheduleUpdate);
    window.removeEventListener("scroll", scheduleUpdate);
    cancelAnimationFrame(frame);
    popup.style.removeProperty("--offer-keyboard-shift");
    resetEditorScroll();
  };
}

export function PartnerOfferPreview({ open, onClose }: { open: boolean; onClose: () => void }) {
  const trigger = useRef<HTMLAnchorElement>(null);

  return (
    <>
      <Button
        variant="ghost"
        className={cn(styles.previewLayout, styles.preview)}
        aria-haspopup="dialog"
        aria-expanded={open}
        render={<CabinetLink ref={trigger} href={routes.partnerIntro} scroll={false} />}
      >
        Предпросмотр «Твоя идея. Твоя цена»
      </Button>
      <PartnerOffer open={open} onClose={onClose} trigger={trigger} />
    </>
  );
}

function PartnerOffer({ open, onClose, trigger }: {
  open: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLAnchorElement | null>;
}) {
  const [sessionInscription, setSessionInscription] = useSessionInscription();
  const [edited, setEdited] = useState<string | null>(null);
  const [price, setPrice] = useState(7900);
  const [quantity, setQuantity] = useState(50);
  const [touchAdjusting, setTouchAdjusting] = useState(false);
  const inscription = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const trackEditor = useCallback((popup: HTMLDivElement | null) => {
    if (popup && body.current && inscription.current) {
      return keepOfferInPlace(popup, body.current, inscription.current);
    }
  }, []);
  const nameId = useId();
  const priceId = useId();
  const salesId = useId();
  const title = edited ?? (sessionInscription || sampleInscription).slice(0, offerInscriptionLimit);
  const margin = price - unitCost;
  const progress = (price - unitCost) / (maxPrice - unitCost);
  const endTouchAdjustment = () => setTouchAdjusting(false);

  // Closing can unmount the range before the final pointer event arrives.
  if (!open && touchAdjusting) setTouchAdjusting(false);

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup ref={trackEditor} aria-modal="true" className={styles.offer} finalFocus={trigger}>
            <div className={styles.body} ref={body}>
              <div className={styles.header}>
                <Dialog.Close aria-label="Закрыть" render={<Button variant="ghost" size="icon-sm" className={styles.close} />}>
                  <OfferIcon name="close" />
                </Dialog.Close>
                <p className={styles.eyebrow}>Как это работает · на примере худи</p>
                <Dialog.Title className={styles.title}>Твоя идея. Твоя цена.</Dialog.Title>
                <Dialog.Description className={styles.description}>Примерь своё название и назначь цену.</Dialog.Description>
              </div>
              <div className={styles.photo}>
                <Image src="/partner/offer/hoodie-blank.png" alt="Графитовое худи" width={1275} height={1234}
                  loading="eager" sizes="(max-width: 390px) 92vw, 358px" />
                <span className={styles.print} aria-hidden="true">{title.trim()}</span>
              </div>
              <div className={styles.inscription}>
                <input ref={inscription} id={nameId} aria-label="Надпись на худи" maxLength={offerInscriptionLimit}
                  value={title} onChange={(event) => setEdited(event.target.value)} />
                <button type="button" aria-label="Изменить надпись" aria-controls={nameId}
                  onClick={() => inscription.current?.focus({ preventScroll: true })}>
                  <OfferIcon name="edit" />
                </button>
              </div>
              <div className={styles.calculator}>
                <p id={salesId} className={styles.salesHeading}>А если продать…</p>
                <fieldset className={styles.quantities} aria-labelledby={salesId} onFocus={revealQuantity}>
                  {quantities.map((count) => (
                    <label key={count}>
                      <input type="radio" name={salesId} value={count} checked={quantity === count} onChange={() => setQuantity(count)} />
                      <span>{count} шт.</span>
                    </label>
                  ))}
                </fieldset>
                <div className={styles.pricing}>
                  <div className={styles.price}>
                    <label htmlFor={priceId}>Цена для покупателя</label>
                    <strong>{formatMoney(price)}</strong>
                  </div>
                  <div className={styles.priceSlider} style={{
                    "--production": unitCost / maxPrice * 100 + "%",
                    "--price-progress": progress,
                  } as CSSProperties}>
                    <input id={priceId} className={styles.range} type="range" min={unitCost} max={maxPrice} step={100}
                      value={price} aria-valuetext={formatMoney(price)}
                      data-touch-adjusting={touchAdjusting || undefined}
                      onPointerDown={(event) => {
                        if (event.isPrimary && event.pointerType !== "mouse") setTouchAdjusting(true);
                      }}
                      onPointerUp={endTouchAdjustment} onPointerCancel={endTouchAdjustment} onLostPointerCapture={endTouchAdjustment}
                      onChange={(event) => setPrice(event.target.valueAsNumber)} />
                  </div>
                  <dl className={styles.breakdown}>
                    <div><dt>Производство и сервис за шт.</dt><dd>{formatMoney(unitCost)}</dd></div>
                    <div><dt>Твой доход</dt><dd><output aria-label="Доход за выбранное количество">{formatMoney(margin * quantity)}</output></dd></div>
                  </dl>
                </div>
                <div className={styles.actions}>
                  <Dialog.Close render={<Button variant="ghost" className={styles.later} />}>Позже</Dialog.Close>
                  <Button className={styles.create} render={<Link href={routes.partnerConstructor} replace onNavigate={() => {
                    if (edited !== null) setSessionInscription(edited.trim());
                  }} />}>
                    Создать свою вещь <OfferIcon name="arrow" />
                  </Button>
                </div>
              </div>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
