"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Rotate3D, UserRound, X } from "lucide-react";
import { useState } from "react";
import { PersonalizedPreview } from "@/components/commerce/personalized-preview";
import { Button } from "@/components/ui/button";
import type { FieldStyles, Product, PurchaseFit, Size } from "@/lib/contracts";
import styles from "./product-detail.module.css";

// Viewing a model is independent of the approved flat preview used for
// checkout. Opening or closing this dialog must never overwrite that image.
export function ProductLook({ product, fields, fieldStyles, size, fit, back }: {
  product: Product;
  fields: Record<string, string>;
  fieldStyles?: FieldStyles;
  size: Size;
  fit?: PurchaseFit;
  back: boolean;
}) {
  const [showBack, setShowBack] = useState(back);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: true });
  return (
    <Dialog.Root onOpenChange={open => { if (open) { setShowBack(back); setState({ busy: true }); } }}>
      <Dialog.Trigger render={<Button variant="outline" />}><UserRound aria-hidden /> На модели</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.fitBackdrop} />
        <Dialog.Viewport className={styles.fitViewport}>
          <Dialog.Popup className={styles.look}>
            <div className={styles.lookHeader}>
              <Dialog.Title>На модели</Dialog.Title>
              <Dialog.Close render={<Button variant="ghost" size="icon" aria-label="Закрыть примерку" />}><X aria-hidden /></Dialog.Close>
            </div>
            <div className={styles.lookFrame}>
              <PersonalizedPreview key={attempt} product={product} fields={fields} fieldStyles={fieldStyles} size={size} fit={fit} side={showBack ? "back" : "front"}
                look onStateChange={setState} />
              {state.busy && <span role="status">Готовим примерку…</span>}
              {state.error && <span role="alert">{state.error} <button type="button" className="underline"
                onClick={() => setAttempt(count => count + 1)}>Повторить</button></span>}
            </div>
            <Dialog.Description className={styles.lookHint}>На фото видны крой и расположение принта. Длину рукава уточняй в настройках размера.</Dialog.Description>
            <Button variant="outline" onClick={() => setShowBack(!showBack)} disabled={state.busy || Boolean(state.error)}>
              <Rotate3D aria-hidden /> {showBack ? "Спереди" : "Сзади"}
            </Button>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
