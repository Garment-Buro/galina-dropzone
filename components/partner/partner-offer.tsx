"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerDescription, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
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
  const nameId = useId();
  const priceId = useId();
  const salesId = useId();
  const title = edited ?? (sessionInscription || sampleInscription).slice(0, offerInscriptionLimit);
  const margin = price - unitCost;
  const progress = (price - unitCost) / (maxPrice - unitCost);

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DrawerPopup
        className={styles.offer}
        variant="responsive"
        desktopFrom={640}
        finalFocus={trigger}
      >
        <DrawerClose aria-label="Закрыть" render={<Button variant="ghost" size="icon-sm" className={styles.close} />}>
          <OfferIcon name="close" />
        </DrawerClose>
        <DrawerPanel className={styles.body} scrollable={false}>
          <div className={styles.header}>
            <p className={styles.eyebrow}>Как это работает · на примере худи</p>
            <DrawerTitle className={styles.title}>Твоя идея. Твоя цена.</DrawerTitle>
            <DrawerDescription className={styles.description}>Примерь своё название и назначь цену.</DrawerDescription>
          </div>
          <div className={styles.photo}>
            <Image src="/partner/offer/hoodie-blank.png" alt="Графитовое худи" width={1275} height={1234}
              loading="eager" sizes="(max-width: 390px) 92vw, 358px" />
            <span className={styles.print} aria-hidden="true">{title.trim()}</span>
          </div>
          <div className={styles.inscription}>
            <input id={nameId} aria-label="Надпись на худи" maxLength={offerInscriptionLimit}
              value={title} onChange={(event) => setEdited(event.target.value)} />
            <label htmlFor={nameId} aria-label="Изменить надпись"><OfferIcon name="edit" /></label>
          </div>
          <div className={styles.calculator}>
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
            <div className={styles.sales}>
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
            </div>
            <div className={styles.actions}>
              <DrawerClose render={<Button variant="ghost" className={styles.later} />}>Позже</DrawerClose>
              <Button className={styles.create} render={<Link href={routes.partnerConstructor} replace onNavigate={() => {
                if (edited !== null) setSessionInscription(edited.trim());
              }} />}>
                Создать свою вещь <OfferIcon name="arrow" />
              </Button>
            </div>
          </div>
        </DrawerPanel>
      </DrawerPopup>
    </Drawer>
  );
}
