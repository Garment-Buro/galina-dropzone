"use client";

import { Dialog } from "@base-ui/react/dialog";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useId, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { useSessionInscription } from "@/lib/session-inscription";
import { formatMoney } from "@/lib/utils";
import { CabinetLink } from "./cabinet-link";
import styles from "./partner-offer.module.css";

const sampleInscription = "ATELIER";
const offerInscriptionLimit = 7;
const unitCost = 4000;
const maxPrice = 16000;
const quantities = [1, 10, 50, 100, 200, 250, 500] as const;
const minEditorHeight = 160;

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

export function PartnerOfferPreview({ open, onClose }: { open: boolean; onClose: () => void }) {
  const trigger = useRef<HTMLAnchorElement>(null);

  return (
    <>
      <Button
        variant="outline"
        className="mb-[.75em] min-h-11 max-w-full whitespace-normal text-start text-[.8125em]"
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
  const [quantity, setQuantity] = useState(10);
  const [touchAdjusting, setTouchAdjusting] = useState(false);
  const backdrop = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inscription = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const priceId = useId();
  const salesId = useId();
  const title = edited ?? (sessionInscription || sampleInscription).slice(0, offerInscriptionLimit);
  const margin = price - unitCost;
  const progress = (price - unitCost) / (maxPrice - unitCost);
  const endTouchAdjustment = () => setTouchAdjusting(false);

  // Closing can unmount the range before the final pointer event arrives.
  if (!open && touchAdjusting) setTouchAdjusting(false);

  const fitViewport = useCallback((element: HTMLDivElement | null) => {
    const visible = window.visualViewport;
    const layer = backdrop.current;
    if (!element || !visible || !layer) return;

    let frame = 0;
    let layoutWidth = 0;
    let layoutHeight = 0;
    let writingTop: number | null = null;
    let writingStartOffset = 0;
    let keyboardAppeared = false;
    const touchScreen = window.matchMedia("(pointer: coarse)");
    const update = () => {
      const bounds = layer.getBoundingClientRect();
      const field = inscription.current;
      const editing = field !== null && field === document.activeElement;
      const height = visible.scale === 1 ? Math.min(bounds.height, visible.height) : bounds.height;
      const covered = bounds.height - height;
      const resizedLayout = touchScreen.matches && layoutWidth === bounds.width && layoutHeight - height > 64;
      const keyboard = covered > 64 || resizedLayout;
      const anchor = (editing && (touchScreen.matches || keyboard)) || (writingTop !== null && keyboard);

      if (!anchor || bounds.width !== layoutWidth) {
        layoutWidth = bounds.width;
        layoutHeight = bounds.height;
        element.style.setProperty("--offer-layout-height", `${layoutHeight}px`);
      }

      let top = 0;
      if (anchor) {
        // Capture the screen position on focus, before Safari finishes animating its keyboard.
        if (writingTop === null) {
          writingTop = popup.current?.offsetTop ?? 0;
          writingStartOffset = visible.offsetTop;
        }
        keyboardAppeared ||= keyboard;
        // Safari can report the pan before the new height, or keep an old offset after closing.
        const openingPan = !keyboardAppeared && visible.offsetTop !== writingStartOffset;
        if (visible.scale === 1 && (keyboard || openingPan)) {
          const maxOffset = keyboard ? covered : Math.max(0, bounds.height - minEditorHeight);
          top = Math.min(maxOffset, Math.max(0, visible.offsetTop - bounds.top));
        }
        element.style.setProperty("--offer-writing-top", `${Math.min(writingTop, Math.max(0, height - minEditorHeight))}px`);
      } else {
        writingTop = null;
        keyboardAppeared = false;
        element.style.removeProperty("--offer-writing-top");
      }
      element.toggleAttribute("data-writing", anchor);
      element.style.setProperty("--offer-viewport-top", `${top}px`);
      element.style.setProperty("--offer-viewport-bottom", `${anchor ? Math.max(0, covered - top) : 0}px`);

      const scrollArea = body.current;
      if (editing && scrollArea) {
        const fieldBounds = field.getBoundingClientRect();
        const scrollBounds = scrollArea.getBoundingClientRect();
        if (fieldBounds.bottom > scrollBounds.bottom - 8) {
          scrollArea.scrollTop += fieldBounds.bottom - scrollBounds.bottom + 8;
        } else if (fieldBounds.top < scrollBounds.top + 8) {
          scrollArea.scrollTop += fieldBounds.top - scrollBounds.top - 8;
        }
      }
    };

    function requestUpdate() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    }

    function pinOnFocus(event: FocusEvent) {
      if (event.target === inscription.current) update();
    }

    update();
    element.addEventListener("focusin", pinOnFocus);
    element.addEventListener("focusout", requestUpdate);
    window.addEventListener("resize", requestUpdate);
    visible.addEventListener("resize", requestUpdate);
    visible.addEventListener("scroll", requestUpdate);
    return () => {
      element.removeEventListener("focusin", pinOnFocus);
      element.removeEventListener("focusout", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      visible.removeEventListener("resize", requestUpdate);
      visible.removeEventListener("scroll", requestUpdate);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop ref={backdrop} className={styles.backdrop} />
        <div className={styles.backdropEdge} aria-hidden="true" />
        <Dialog.Viewport ref={fitViewport} className={styles.viewport}>
          <Dialog.Popup ref={popup} aria-modal="true" className={styles.offer} finalFocus={trigger}>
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
