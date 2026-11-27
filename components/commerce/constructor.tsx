"use client";

import { ArrowRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { GarmentPreview } from "@/components/commerce/garment-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { getModel, models } from "@/lib/catalog";
import {
  garmentColors, inscriptionLimit, routes, type GarmentDesign, type GarmentModel, type PartnerItem,
} from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";

const nameLimit = 80;
const firstModel = models.find((model) => model.id === "cropped-zip-hoodie") ?? models[0];
const initialDesign: GarmentDesign = {
  modelId: firstModel.id,
  color: firstModel.defaultColor,
  size: firstModel.sizes.includes("M") ? "M" : firstModel.sizes[0],
  inscription: "",
};

function ChoiceGroup({ model, design, update, disabled }: {
  model: GarmentModel;
  design: GarmentDesign;
  update: (values: Partial<GarmentDesign>) => void;
  disabled: boolean;
}) {
  return (
    <>
      <fieldset disabled={disabled}>
        <legend className="mb-2 text-sm font-bold">Цвет</legend>
        <div className="flex flex-wrap gap-2">
          {garmentColors.filter((color) => model.colors.includes(color.id)).map((color) => (
            <label key={color.id} className="relative min-w-0 cursor-pointer">
              <input
                type="radio"
                name="color"
                value={color.id}
                checked={design.color === color.id}
                onChange={() => update({ color: color.id })}
                className="peer sr-only"
              />
              <span className="flex min-h-11 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold peer-checked:border-primary peer-checked:bg-muted peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                <span
                  className="size-4 rounded-xs border border-black/10"
                  style={{ backgroundColor: color.hex }}
                  aria-hidden="true"
                />
                {color.name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={disabled}>
        <legend className="mb-2 text-sm font-bold">Размер</legend>
        <div className="flex flex-wrap gap-2">
          {model.sizes.map((size) => (
            <label key={size} className="relative cursor-pointer">
              <input
                type="radio"
                name="garment-size"
                value={size}
                checked={design.size === size}
                onChange={() => update({ size })}
                className="peer sr-only"
              />
              <span className="grid min-h-11 min-w-11 place-items-center rounded-lg border px-2 font-mono text-xs peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                {size}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

type PartnerAccess = "loading" | "ready" | "sign-in" | "missing" | "error";

export function Constructor({ itemId, focusInscription }: {
  itemId?: string;
  focusInscription?: boolean;
}) {
  const [partnerAccess, setPartnerAccess] = useState<PartnerAccess>("loading");
  const [design, setDesign] = useState(initialDesign);
  const [name, setName] = useState("");
  const [item, setItem] = useState<PartnerItem>();
  const [busyAction, setBusyAction] = useState<PartnerItem["status"]>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const inscriptionInput = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const model = getModel(design.modelId) ?? firstModel;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { partner } = await api.session();
        if (!active) return;
        if (!partner) {
          setPartnerAccess("sign-in");
          return;
        }
        if (itemId) {
          const dashboard = await api.dashboard();
          if (!active) return;
          const existing = dashboard.items.find((candidate) => candidate.id === itemId);
          if (!existing) {
            setPartnerAccess("missing");
            return;
          }
          setItem(existing);
          setDesign({
            modelId: existing.modelId,
            color: existing.color,
            size: existing.size,
            inscription: existing.inscription,
          });
          setName(existing.name);
        }
        setPartnerAccess("ready");
      } catch (failure) {
        if (!active) return;
        setError(failure instanceof Error ? failure.message : "Не удалось загрузить конструктор.");
        setPartnerAccess("error");
      }
    }
    void load();
    return () => { active = false; };
  }, [itemId]);

  useEffect(() => {
    if (focusInscription && partnerAccess === "ready") inscriptionInput.current?.focus();
  }, [focusInscription, partnerAccess]);

  function updateDesign(options: Partial<GarmentDesign>) {
    setDesign((previous) => ({ ...previous, ...options }));
    setNotice("");
    setError("");
  }

  function selectModel(id: string) {
    const nextModel = getModel(id);
    if (!nextModel) return;
    updateDesign({
      modelId: nextModel.id,
      color: nextModel.defaultColor,
      size: nextModel.sizes.includes(design.size) ? design.size : nextModel.sizes[0],
    });
  }

  async function saveDesign(status: PartnerItem["status"]) {
    if (saving.current) return;
    saving.current = true;
    setBusyAction(status);
    setError("");
    setNotice("");

    try {
      const { item: saved } = await api.saveItem({
        ...design,
        id: item?.id,
        name: name.trim() || model.name,
        inscription: design.inscription.trim(),
        status,
      });
      if (!item) window.history.replaceState(null, "", routes.editItem(saved.id));
      setName(saved.name);
      setItem(saved);
      setDesign({
        modelId: saved.modelId,
        color: saved.color,
        size: saved.size,
        inscription: saved.inscription,
      });
      setNotice(item?.status === "published"
        ? "Изменения сохранены."
        : saved.status === "published" ? "Вещь опубликована." : "Черновик сохранён.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Сохранить вещь не удалось.");
    } finally {
      saving.current = false;
      setBusyAction(undefined);
    }
  }

  return (
    <CommerceFrame
      title={item ? "Редактировать вещь" : "Конструктор"}
      backHref={routes.partner}
      backLabel="В кабинет"
    >
      {partnerAccess === "loading" && <p role="status" className="text-sm text-muted-foreground">Загружаем конструктор…</p>}
      {partnerAccess === "sign-in" && (
        <div className="dz-panel grid max-w-md gap-4 p-5">
          <p className="text-sm">Войдите в кабинет партнёра, чтобы сохранять и публиковать вещи.</p>
          <ActionLink href={routes.register}>Войти или стать партнёром</ActionLink>
        </div>
      )}
      {partnerAccess === "missing" && (
        <div className="grid max-w-md gap-4">
          <CommerceError message="Вещь не найдена в вашем кабинете." />
          <ActionLink href={routes.partner}>В кабинет</ActionLink>
        </div>
      )}
      {partnerAccess === "error" && <CommerceError message={error} />}
      {partnerAccess === "ready" && (
        <div className="grid items-start gap-6 md:grid-cols-[1.1fr_1fr] lg:gap-10">
          <GarmentPreview model={model} design={design} />
          <div className="grid min-w-0 gap-5">
            <div>
              <label htmlFor="model" className="mb-2 block text-sm font-bold">Модель</label>
              <select
                id="model"
                value={design.modelId}
                onChange={(event) => selectModel(event.target.value)}
                disabled={Boolean(busyAction)}
                className="h-11 w-full cursor-pointer rounded-lg border border-input bg-background px-3 text-sm outline-ring focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {models.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{model.description}</p>
            </div>
            <ChoiceGroup model={model} design={design} update={updateDesign} disabled={Boolean(busyAction)} />
            <div>
              <label htmlFor="inscription" className="mb-2 block text-sm font-bold">Надпись</label>
              <Input
                id="inscription"
                ref={inscriptionInput}
                value={design.inscription}
                maxLength={inscriptionLimit}
                disabled={Boolean(busyAction)}
                onChange={(event) => updateDesign({ inscription: event.target.value })}
                placeholder="Введите текст"
                className="shadow-none [&_input]:h-11"
              />
            </div>
            <div>
              <label htmlFor="design-name" className="mb-2 block text-sm font-bold">Название вещи</label>
              <Input
                id="design-name"
                value={name}
                maxLength={nameLimit}
                disabled={Boolean(busyAction)}
                onChange={(event) => {
                  setName(event.target.value);
                  setNotice("");
                  setError("");
                }}
                placeholder={model.name}
                className="shadow-none [&_input]:h-11"
              />
            </div>
            <div className="flex items-baseline justify-between gap-2 border-t border-border pt-4">
              <span className="text-sm font-bold">Цена вещи</span>
              <strong className="text-2xl font-extrabold tabular-nums">{formatMoney(model.price)}</strong>
            </div>
            {error && <CommerceError message={error} />}
            <div className="grid gap-2">
              <Button
                className="dz-primary w-full justify-between gap-3 whitespace-normal text-left"
                onClick={() => void saveDesign("published")}
                loading={busyAction === "published"}
                disabled={busyAction === "draft"}
              >
                {item?.status === "published" ? "Сохранить изменения" : "Опубликовать вещь"}
                <ArrowRight aria-hidden="true" />
              </Button>
              {item?.status !== "published" && (
                <Button
                  className="dz-primary w-full hover:bg-muted"
                  variant="outline"
                  onClick={() => void saveDesign("draft")}
                  loading={busyAction === "draft"}
                  disabled={busyAction === "published"}
                >
                  Сохранить черновик
                </Button>
              )}
              <div role="status" className={notice ? "border-l-2 border-accent py-2 pl-3 text-sm font-bold" : "sr-only"}>
                {notice}
              </div>
              {item && (
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold underline underline-offset-4">
                  <Link href={routes.partner}>В кабинет</Link>
                  {item.status === "published" && (
                    <Link href={routes.product(item.slug)} className="inline-flex items-center gap-1.5">
                      Открыть страницу вещи <ExternalLink size={14} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </CommerceFrame>
  );
}
