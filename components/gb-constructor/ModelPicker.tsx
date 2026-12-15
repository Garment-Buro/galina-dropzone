"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, ArrowRight, Check, ChevronDown, LayoutGrid, Rows2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import type { ConstructorCatalog } from "@/lib/gb-constructor/catalog";
import { constructorImageUrls } from "@/lib/gb-constructor/product";
import { Swiper, SwiperSlide } from "swiper/react";
import type { Swiper as Slider } from "swiper";
import "swiper/css";
import { formatMoney } from "@/lib/utils";
import styles from "./ModelPicker.module.css";

type Model = ConstructorCatalog["products"][number];

export function ModelPickerLink({ partner = false, ...props }: {
  partner?: boolean;
  className: string;
  children: ReactNode;
  id?: string;
}) {
  return <Link {...props} href={partner ? routes.partnerChooseModel : routes.chooseModel} />;
}

// Previously shared links used ?create=1 on the storefront or in the cabinet.
export function ModelPicker({ partner = false }: { partner?: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    if (params.get("create") !== "1") return;
    const url = new URL(partner ? routes.partnerChooseModel : routes.chooseModel, location.href);
    if (params.get("focus") === "inscription") url.searchParams.set("focus", "inscription");
    router.replace(url.pathname + url.search);
  }, [params, partner, router]);
  return null;
}

export function ModelPickerDialog({ catalog, currentId, close, onSelect }: {
  catalog: ConstructorCatalog;
  currentId?: number;
  close: () => void;
  onSelect: (id: number) => void;
}) {
  const group = useId();
  const [grid, setGrid] = useState(false);
  const [filter, setFilter] = useState(catalog.products.find(model => model.id === currentId)?.categoryId ?? catalog.categories[0]?.id);
  const [selectedId, setSelectedId] = useState(currentId);
  const visible = catalog.products.filter(model => model.categoryId === filter);
  const selected = visible.find(model => model.id === selectedId && model.stock_quantity > 0);

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop data-overlay="picker" className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup className={styles.popup} aria-modal="true">
            <header className={styles.header}>
              <Dialog.Close aria-label="Закрыть выбор основы" render={<Button variant="ghost" size="icon-xl" className={styles.back} />}>
                <ArrowLeft aria-hidden />
              </Dialog.Close>
              <Dialog.Title className={styles.title}>Выбор основы</Dialog.Title>
              <label className={styles.filter}>
                <select aria-label="Категория основы" value={filter} onChange={event => setFilter(Number(event.target.value))}>
                  {catalog.categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden />
              </label>
            </header>
            <ModelList grid={grid} filter={filter}>
              {!visible.length && <p className={styles.empty} role="status">В этой категории пока нет основ.</p>}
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
              <Button size="xl" className={styles.next} disabled={!selected} onClick={() => selected && onSelect(selected.id)}>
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

function ModelList({ grid, filter, children }: { grid: boolean; filter: number; children: ReactNode }) {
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
      delete active.dataset.ready;
      if (active.currentTime > 0) active.currentTime = 0;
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
  }, [grid, filter]);

  return <div className={styles.list} data-grid={grid} ref={list} role="radiogroup" aria-label="Модели">{children}</div>;
}


function ModelOption({ model, group, grid, checked, onSelect }: {
  model: Model;
  group: string;
  grid: boolean;
  checked: boolean;
  onSelect: () => void;
}) {
  const id = useId();
  return (
    <div className={styles.model}>
      <input id={id} type="radio" name={group} value={model.id} checked={checked} disabled={!model.stock_quantity}
        aria-labelledby={id + "-caption"} onChange={onSelect} />
      <span className={styles.mark} aria-hidden><Check size={17} /></span>
      {!grid && <FitPreview model={model} inputId={id} />}
      <GarmentSlider model={model} inputId={id} />
      <label id={id + "-caption"} htmlFor={id} className={styles.caption}>
        <span className={styles.name}>{model.title}</span>
        <strong>{formatMoney(model.price)}</strong>
        {!model.stock_quantity && <span>Нет в наличии</span>}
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
    </label>
  );
}

function GarmentSlider({ model, inputId }: { model: Model; inputId: string }) {
  const slider = useRef<Slider | null>(null);
  const [active, setActive] = useState(0);
  const images = constructorImageUrls(model, model.images, "desktop_slider_images");

  return (
    <div className={styles.gallery} role="group" aria-label={"Фото · " + model.cut}>
      <Swiper className={styles.track} loop={images.length > 1}
        onSwiper={instance => { slider.current = instance; }}
        onRealIndexChange={instance => setActive(instance.realIndex)}>
        {images.map((src, index) => (
          <SwiperSlide key={src}>
            <label htmlFor={inputId}>
              <Image src={src} alt={index ? "Вид сзади" : "Вид спереди"} width={1280} height={1280}
                draggable={false} unoptimized />
            </label>
          </SwiperSlide>
        ))}
      </Swiper>
      <div className={styles.controls}>
        {images.map((src, index) => (
          <button type="button" key={src} aria-label={`Фото ${index + 1} из ${images.length}`}
            aria-pressed={index === active} onClick={() => slider.current?.slideToLoop(index)} />
        ))}
      </div>
    </div>
  );
}
