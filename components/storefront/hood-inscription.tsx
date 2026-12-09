"use client";

import { Check } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { inscriptionLimit } from "@/lib/contracts";
import { useSessionInscription } from "@/lib/session-inscription";
import inputStyles from "./lettering-input.module.css";
import styles from "./storefront.module.css";

const addTextLabel = "Добавить текст";
const inscriptionExamples = [addTextLabel, "Мой почерк", "В своём ритме", "Сделано мной"];

function InscriptionExamples({ editing }: { editing: boolean }) {
  const [text, setText] = useState(addTextLabel);
  const [initialDelay] = useState(editing ? 100 : 2000);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    let index = 0;
    let length = addTextLabel.length;
    let erasing = true;

    function tick() {
      const phrase = inscriptionExamples[index];
      length += erasing ? -1 : 1;
      setText(phrase.slice(0, length));

      let delay = erasing ? 45 : 85;
      if (length === 0) {
        index = (index + 1) % inscriptionExamples.length;
        erasing = false;
        delay = 280;
      } else if (length === phrase.length) {
        erasing = true;
        delay = 1800;
      }
      timer = window.setTimeout(tick, delay);
    }

    function restart() {
      window.clearTimeout(timer);
      index = 0;
      length = addTextLabel.length;
      erasing = true;
      setText(addTextLabel);
      if (!motion.matches) timer = window.setTimeout(tick, initialDelay);
    }

    restart();
    motion.addEventListener("change", restart);
    return () => {
      window.clearTimeout(timer);
      motion.removeEventListener("change", restart);
    };
  }, [initialDelay]);

  return <span className={styles.inscriptionExamples} aria-hidden="true">{text}</span>;
}

export function HoodInscription() {
  const [inscription, setInscription] = useSessionInscription();
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const preview = inscription.trim();

  function startEditing() {
    flushSync(() => setEditing(true));
    input.current?.focus();
  }

  function finishEditing() {
    flushSync(() => {
      if (preview !== inscription) setInscription(preview);
      setEditing(false);
    });
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className={`${styles.hoodInscription} ${inputStyles.surface}`} data-hood-inscription>
      <form
        className={styles.inscriptionCapsule}
        data-editing={editing || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (editing) finishEditing();
        }}
        onKeyDown={(event) => {
          if (editing && event.key === "Escape" && !event.nativeEvent.isComposing) {
            finishEditing();
          }
        }}
      >
        <Image
          className={styles.inscriptionPlus}
          src="/storefront/hood-inscription-plus.svg"
          alt=""
          width={6.31831}
          height={10.0621}
          unoptimized
          onClick={editing ? undefined : startEditing}
        />
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          className={styles.inscriptionTrigger}
          hidden={editing}
          onClick={startEditing}
          aria-label={preview ? `Изменить надпись «${preview}»` : addTextLabel}
          title={preview || undefined}
        >
          <span>{preview}</span>
        </Button>
        <div className={styles.inscriptionEditor} hidden={!editing}>
          <label htmlFor="hero-inscription" className="sr-only">Надпись на худи</label>
          <Input
            id="hero-inscription"
            className={`${styles.inscriptionInput} ${inputStyles.control}`}
            unstyled
            ref={input}
            value={inscription}
            maxLength={inscriptionLimit}
            onChange={(event) => setInscription(event.target.value)}
            enterKeyHint="done"
          />
          <Button
            type="submit"
            variant="ghost"
            className={`${styles.inscriptionDone} ${inputStyles.confirm}`}
            aria-label="Готово"
            onPointerDown={(event) => {
              if (event.button === 0 && document.activeElement === input.current) event.preventDefault();
            }}
          >
            <Check aria-hidden="true" />
          </Button>
        </div>
        {!(editing ? inscription : preview) && <InscriptionExamples editing={editing} />}
      </form>
    </div>
  );
}
