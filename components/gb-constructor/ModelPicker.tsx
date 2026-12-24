"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, Rows2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { constructorCatalog } from "@/lib/gb-constructor/catalog";
import { constructorImageUrls } from "@/lib/gb-constructor/product";
import { constructorSizeOptions } from "@/lib/gb-constructor/selection";
import { formatMoney } from "@/lib/utils";
import styles from "./ModelPicker.module.css";

const models = constructorCatalog.map(product => {
  const [front, back] = constructorImageUrls(product, product.images, "desktop_slider_images");
  return {
    id: product.id,
    title: product.title,
    cut: product.cut,
    look: product.look,
    price: formatMoney(product.price),
    front,
    back,
    sizes: constructorSizeOptions(product).filter(option => option.stock > 0).map(option => option.size),
  };
});

const pickerEntry = "dropzoneModelPicker";

export function openModelPicker(partner = false) {
  const href = partner ? routes.partnerChooseModel : routes.chooseModel;
  if (window.location.pathname !== (partner ? routes.partner : routes.home) ||
      new URLSearchParams(window.location.search).get("create") === "1") return;
  window.history.pushState({ [pickerEntry]: true }, "", href);
}

export function ModelPickerLink({ partner = false, ...props }: {
  partner?: boolean;
  className: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <Link {...props} href={partner ? routes.partnerChooseModel : routes.chooseModel}
      aria-haspopup="dialog" prefetch={false} onNavigate={event => {
        event.preventDefault();
        openModelPicker(partner);
      }} />
  );
}

export function ModelPicker({ partner = false }: { partner?: boolean }) {
  const params = useSearchParams();
  if (params.get("create") !== "1") return null;
  return <PickerDialog partner={partner} focusText={params.get("focus") === "inscription"} />;
}

export function K52BlankPicker({partner=true}:{partner?:boolean}){
  return <main className={styles.standalonePicker}><PickerDialog partner={partner} focusText={false} standalone /></main>;
}

function PickerDialog({ partner, focusText, standalone=false }: { partner: boolean; focusText: boolean; standalone?:boolean }) {
  const router = useRouter();
  const group = useId();
  const [pending, startTransition] = useTransition();
  const [grid, setGrid] = useState(false);
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<number>();
  const visible = models.filter(model => filter === "all" || model.cut === filter);
  const selected = visible.find(model => model.id === selectedId);

  function close() {
    if(standalone)return;
    if (window.history.state?.[pickerEntry]) window.history.back();
    else window.history.replaceState(null, "", partner ? routes.partner : routes.home);
  }

  function proceed() {
    if (!selected) return;
    if(standalone){
      startTransition(()=>router.push(routes.newItem(selected.id,partner)+(selected.id===6?"&preview=k52":"&preview=classic")));
    }else startTransition(() => router.replace(routes.newItem(selected.id, partner) + (focusText ? "&focus=inscription" : "")));
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup className={styles.popup} aria-modal="true">
            <header className={styles.header}>
              {!standalone&&<Dialog.Close aria-label="Закрыть выбор основы" render={<Button variant="ghost" size="icon-xl" className={styles.back} />}>
                <ArrowLeft aria-hidden />
              </Dialog.Close>}
              <Dialog.Title className={styles.title}>Выбор основы</Dialog.Title>
              <label className={styles.filter}>
                <select aria-label="Крой худи" value={filter} onChange={event => setFilter(event.target.value)}>
                  <option value="all">Все худи</option>
                  {models.map(({ cut }) => <option key={cut} value={cut}>{cut}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden />
              </label>
            </header>
            <ModelList grid={grid} filter={filter}>
              {visible.map(model => (
                <ModelOption key={model.id} model={model} group={group} grid={grid}
                  checked={selected?.id === model.id} onSelect={() => setSelectedId(model.id)} />
              ))}
            </ModelList>
            <footer className={styles.footer}>
              <div role="group" aria-label="Вид моделей" className={styles.views}>
                <button type="button" aria-label="Список с видео и фото" aria-pressed={!grid} onClick={() => setGrid(false)}>
                  <Rows2 size={19} aria-hidden />
                </button>
                <button type="button" aria-label="Сетка" aria-pressed={grid} onClick={() => setGrid(true)}>
                  <LayoutGrid size={18} aria-hidden />
                </button>
              </div>
              <Button size="xl" className={styles.next} disabled={!selected} loading={pending} onClick={proceed}>
                Далее <ArrowRight aria-hidden />
              </Button>
            </footer>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const previewDelay = 500;

function mostVisiblePreview(list: HTMLElement, clips: NodeListOf<HTMLVideoElement>) {
  const { top, bottom } = list.getBoundingClientRect();
  const maxScroll = list.scrollHeight - list.clientHeight;
  const atEnd = maxScroll > 0 && list.scrollTop >= maxScroll - 1;
  let best: HTMLVideoElement | undefined;
  let bestRatio = 0;
  for (const clip of clips) {
    const rect = clip.getBoundingClientRect();
    const visible = Math.min(bottom, rect.bottom) - Math.max(top, rect.top);
    if (visible <= 0) continue;
    // Keep the upper video on ties, except at the end where the last one wins.
    const ratio = visible / rect.height;
    if (ratio > bestRatio || (atEnd && clip === clips[clips.length - 1])) {
      best = clip;
      bestRatio = ratio;
    }
  }
  return best;
}

function ModelList({ grid, filter, children,inline=false }: { grid: boolean; filter: string; children: ReactNode; inline?:boolean }) {
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const checked = root.querySelector("input:checked");
    if (checked) checked.parentElement?.scrollIntoView({ block: "nearest" });
    else root.scrollTo({ top: 0 });
    if (grid) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const clips = root.querySelectorAll("video");
    let timer: number | undefined;
    let active: HTMLVideoElement | undefined;

    function stopPlayback() {
      window.clearTimeout(timer);
      if (!active) return;
      active.pause();
      if(!inline){delete active.dataset.ready;if(active.currentTime>0)active.currentTime=0;}
      active = undefined;
    }

    const restartDelay = () => {
      stopPlayback();
      if (motion.matches || document.hidden) return;
      timer = window.setTimeout(() => {
        active = mostVisiblePreview(root, clips);
        void active?.play().catch(() => { /* Keep the still frame. */ });
      }, previewDelay);
    };

    const observer = new ResizeObserver(restartDelay);
    observer.observe(root);
    // Listen only to the list. Capturing scroll would also pause on photo swipes.
    root.addEventListener("scroll", restartDelay);
    document.addEventListener("visibilitychange", restartDelay);
    motion.addEventListener("change", restartDelay);
    restartDelay();
    return () => {
      stopPlayback();
      observer.disconnect();
      root.removeEventListener("scroll", restartDelay);
      document.removeEventListener("visibilitychange", restartDelay);
      motion.removeEventListener("change", restartDelay);
    };
  }, [grid, filter,inline]);

  return <div className={styles.list} data-grid={grid} data-inline-base={inline||undefined} data-native-base-body={inline||undefined} data-dock-scroll={inline||undefined} ref={list} role="radiogroup" aria-label="Модели">{children}</div>;
}

/** Same real fit clips and garment slider as Dropzone, embedded in the K52 sheet. */
export function K52InlineBasePicker({selected,onSelect}:{selected:boolean;onSelect:()=>void}){
  const group=useId();
  const [picked,setPicked]=useState(selected?6:undefined);
  return <div className={styles.inlineBasePicker} data-base-gallery>
    <ModelList grid={false} filter="all" inline>
      {models.map(model=><ModelOption key={model.id} model={model} group={group} grid={false} inline
        unavailable={model.id!==6} checked={picked===model.id} onSelect={()=>{if(model.id===6)setPicked(6);}}
        onConfirm={model.id===6?onSelect:undefined}/>)}
    </ModelList>
  </div>;
}

type Model = (typeof models)[number];

function ModelOption({ model, group, grid, checked, onSelect,unavailable=false,inline=false,onConfirm }: {
  model: Model;
  group: string;
  grid: boolean;
  checked: boolean;
  onSelect: () => void;
  unavailable?:boolean;
  inline?:boolean;
  onConfirm?:()=>void;
}) {
  const id = useId();
  return (
    <div className={styles.model} data-unavailable={unavailable||undefined}>
      <input id={id} type="radio" name={group} value={model.id} checked={checked} disabled={unavailable||!model.sizes.length}
        aria-labelledby={id + "-caption"} data-base-select={inline&&!unavailable||undefined} onChange={onSelect}
        onClick={()=>{if(inline&&checked&&!unavailable)onConfirm?.();}} />
      {inline&&checked&&!unavailable?<button type="button" className={styles.inlineNext} data-base-choice data-dock-press onClick={onConfirm}>Далее <ArrowRight size={15}/></button>:<span className={styles.mark} aria-hidden><Check size={17} /></span>}
      {!grid && <FitPreview model={model} inputId={id} />}
      <GarmentSlider model={model} inputId={id} />
      <label id={id + "-caption"} htmlFor={id} className={styles.caption}>
        <span className={styles.name}>{model.title}</span>
        <strong>{unavailable?"Скоро":model.price}</strong>
        {!inline&&<span className={styles.sizes}>{model.sizes.length ? model.sizes.join(" · ") : "Нет в наличии"}</span>}
      </label>
    </div>
  );
}

function FitPreview({ model, inputId }: { model: Model; inputId: string }) {
  return (
    <label className={styles.fit} htmlFor={inputId}>
      <span className={styles.film}>
        <Image src={model.look + ".jpg"} alt="" width={584} height={1300} unoptimized loading="eager" />
        <video src={model.look + ".mp4"} muted loop playsInline preload="none" aria-hidden
          onPlaying={({ currentTarget }) => {
            if (!currentTarget.paused) currentTarget.dataset.ready = "true";
          }}
          onError={({ currentTarget }) => { delete currentTarget.dataset.ready; }} />
      </span>
      <span className={styles.fitCaption}>Пример посадки</span>
    </label>
  );
}

function GarmentSlider({ model, inputId }: { model: Model; inputId: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [back, setBack] = useState(false);

  function turn() {
    const rail = track.current;
    if (rail) rail.scrollTo({ left: back ? 0 : rail.clientWidth });
  }

  return (
    <div className={styles.gallery} role="group" aria-label={"Фото · " + model.cut}>
      <div ref={track} data-dock-horizontal className={styles.track} onScroll={event => {
        const rail = event.currentTarget;
        setBack(rail.scrollLeft > rail.clientWidth / 2);
      }}>
        {[model.front, model.back].map((src, index) => (
          <label key={src} htmlFor={inputId}>
            <Image src={src} alt={index ? "Вид сзади" : "Вид спереди"} width={1280} height={1280}
              draggable={false} unoptimized />
          </label>
        ))}
      </div>
      <div className={styles.controls}>
        <button type="button" aria-label="Предыдущее фото" onClick={turn}><ChevronLeft size={17} aria-hidden /></button>
        <span aria-live="polite">{back ? "Сзади" : "Спереди"}</span>
        <button type="button" aria-label="Следующее фото" onClick={turn}><ChevronRight size={17} aria-hidden /></button>
      </div>
    </div>
  );
}
