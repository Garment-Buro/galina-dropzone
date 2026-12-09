"use client";

import { Dialog } from "@base-ui/react/dialog";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useId, useRef, useState, type CSSProperties, type RefObject } from "react";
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
const quantities = [10, 50, 100] as const;

function OfferIcon({ name }: { name: "close" | "edit" | "arrow" }) {
  const [width, height] = { close: [9.5, 9.5], edit: [12.3, 12.3], arrow: [14.6, 11.6] }[name];
  return <Image src={"/partner/offer/" + name + ".svg"} alt="" width={width} height={height} unoptimized />;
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
  const [quantity, setQuantity] = useState<number>(quantities[0]);
  const backdrop = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inscription = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const priceId = useId();
  const salesId = useId();
  const title = edited ?? (sessionInscription || sampleInscription).slice(0, offerInscriptionLimit);
  const margin = price - unitCost;
  const progress = (price - unitCost) / (maxPrice - unitCost);

  const fitViewport = useCallback((element: HTMLDivElement | null) => {
    const visible = window.visualViewport;
    const layer = backdrop.current;
    if (!element || !visible || !layer) return;

    let frame = 0;
    let previousHeight = 0;
    const update = () => {
      frame = 0;
      // The software keyboard can resize the visual viewport without resizing fixed elements.
      const bounds = layer.getBoundingClientRect();
      const top = visible.scale === 1 ? Math.max(0, visible.offsetTop - bounds.top) : 0;
      const bottom = visible.scale === 1 ? Math.max(0, bounds.bottom - visible.offsetTop - visible.height) : 0;
      const height = Math.max(0, bounds.height - top - bottom);
      element.style.setProperty("--offer-viewport-top", `${top}px`);
      element.style.setProperty("--offer-viewport-bottom", `${bottom}px`);
      element.style.setProperty("--offer-viewport-height", `${height}px`);

      const field = inscription.current;
      const scrollArea = body.current;
      if (height < previousHeight && field && field === document.activeElement && scrollArea) {
        const fieldBounds = field.getBoundingClientRect();
        const scrollBounds = scrollArea.getBoundingClientRect();
        if (fieldBounds.bottom > scrollBounds.bottom - 8) {
          scrollArea.scrollTop += fieldBounds.bottom - scrollBounds.bottom + 8;
        } else if (fieldBounds.top < scrollBounds.top + 8) {
          scrollArea.scrollTop += fieldBounds.top - scrollBounds.top - 8;
        }
      }
      previousHeight = height;
    };

    function requestUpdate() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    update();
    window.addEventListener("resize", requestUpdate);
    visible.addEventListener("resize", requestUpdate);
    visible.addEventListener("scroll", requestUpdate);
    return () => {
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
        <Dialog.Viewport ref={fitViewport} className={styles.viewport}>
          <Dialog.Popup aria-modal="true" className={styles.offer} finalFocus={trigger}>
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
                <label htmlFor={nameId} aria-label="Изменить надпись"><OfferIcon name="edit" /></label>
              </div>
              <div className={styles.calculator}>
                <div className={styles.salesHeading}>
                  <span id={salesId}>А если продать…</span>
                  <output aria-label="Доход за выбранное количество">{formatMoney(margin * quantity)}</output>
                </div>
                <fieldset className={styles.quantities} aria-labelledby={salesId}>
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
                      onChange={(event) => setPrice(event.target.valueAsNumber)} />
                  </div>
                  <dl className={styles.breakdown}>
                    <div><dt>Производство и сервис</dt><dd>{formatMoney(unitCost)}</dd></div>
                    <div><dt>Твой доход</dt><dd>{formatMoney(margin)}</dd></div>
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
