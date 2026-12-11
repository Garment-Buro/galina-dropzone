"use client";

import { ArrowRight, CaseSensitive, ExternalLink, Plus, Shirt } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { GarmentPreview, GarmentPreviewSkeleton } from "@/components/commerce/garment-preview";
import { useConstructorExit } from "@/components/commerce/use-constructor-exit";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { PartnerSheet, PrimaryAction } from "@/components/partner/partner-ui";
import { LetteringEditor, type DraftLettering } from "@/components/storefront/product-lettering";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api } from "@/lib/api";
import { getModel, models } from "@/lib/catalog";
import {
  garmentColors, letteringLimit, routes, type GarmentDesign, type GarmentModel, type Lettering,
  type PartnerGarmentDesign, type PartnerItem,
} from "@/lib/contracts";
import { discardGuestPartnerDraft, partnerItemNameLimit, readGuestPartnerDraft, stageGuestPartnerDraft } from "@/lib/guest-partner-draft";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { readSessionInscription } from "@/lib/session-inscription";
import { formatMoney } from "@/lib/utils";
import styles from "./commerce.module.css";

const firstModel = models.find((model) => model.id === "cropped-zip-hoodie") ?? models[0];
const fieldLabel = "mb-2 block text-sm font-bold";
type GarmentChoices = Omit<GarmentDesign, "inscription">;

const initialDesign: GarmentChoices = {
  modelId: firstModel.id,
  color: firstModel.defaultColor,
  size: firstModel.sizes.includes("M") ? "M" : firstModel.sizes[0],
};

function ChoiceGroup({ model, design, update, disabled }: {
  model: GarmentModel;
  design: GarmentChoices;
  update: (values: Partial<GarmentChoices>) => void;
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

type PartnerAccess = "loading" | "ready" | "guest" | "sign-in" | "missing" | "error";

function ConstructorSkeleton() {
  return (
    <>
      <p className="sr-only" role="status">Загружаем конструктор</p>
      <div className={`${styles.workspace} ${skeletonStyles.delayed}`} aria-busy="true" aria-hidden="true">
        <GarmentPreviewSkeleton />
        <div className={styles.tools}>
          <div className={styles.toolbar}><Skeleton className="h-11 w-full rounded-lg" /></div>
          <div className={styles.controls}>
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
            <Skeleton className="h-16 rounded-lg" />
          </div>
          <div className={styles.actions}><Skeleton className="h-12 w-full rounded-lg" /></div>
        </div>
      </div>
    </>
  );
}

export function Constructor({ itemId, focusInscription, resumeDraft }: {
  itemId?: string;
  focusInscription?: boolean;
  resumeDraft?: boolean;
}) {
  const [partnerAccess, setPartnerAccess] = useState<PartnerAccess>("loading");
  const [design, setDesign] = useState(initialDesign);
  const [layers, setLayers] = useState<DraftLettering[]>([]);
  const [section, setSection] = useState<"garment" | "lettering">(focusInscription ? "lettering" : "garment");
  const [active, setActive] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [item, setItem] = useState<PartnerItem>();
  const [busyAction, setBusyAction] = useState<PartnerItem["status"]>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [signInOpen, setSignInOpen] = useState(false);
  const inscriptionInput = useRef<HTMLInputElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const nextLayer = useRef(0);
  const letteringToolbar = useRef<HTMLButtonElement>(null);
  const draftRequestId = useRef<string>(null);
  const saving = useRef(false);
  const model = getModel(design.modelId) ?? firstModel;
  const visibleLayers = layers.filter(({ text }) => text.trim());
  const selected = section === "lettering" ? layers.find((layer) => layer.id === active) : undefined;
  const guest = partnerAccess === "guest";
  const { confirmExit, setConfirmExit, leave } = useConstructorExit(guest, signInOpen ? () => setSignInOpen(false) : undefined);

  useEffect(() => {
    let active = true;
    async function load() {
      function restoreDesign({ modelId, color, size, inscription, lettering }: PartnerGarmentDesign) {
        setDesign({ modelId, color, size });
        const restored = lettering ?? (inscription ? [defaultLettering(modelId, inscription, color)] : []);
        if (focusInscription && !restored.length) {
          setLayers([{ ...defaultLettering(modelId, "", color), id: 0 }]);
          setActive(0);
          nextLayer.current = 1;
          return;
        }
        setLayers(restored.map((layer, id) => ({ ...layer, id })));
        setActive(focusInscription && restored.length ? 0 : null);
        nextLayer.current = restored.length;
      }

      try {
        const { partner } = await api.session();
        if (!active) return;
        if (!partner) {
          if (itemId) {
            setPartnerAccess("sign-in");
            return;
          }
          const draft = resumeDraft ? readGuestPartnerDraft() : null;
          if (draft) {
            const { requestId, name: draftName, ...draftDesign } = draft;
            draftRequestId.current = requestId;
            restoreDesign(draftDesign);
            setName(draftName);
          } else {
            restoreDesign({ ...initialDesign, inscription: readSessionInscription() });
          }
          setPartnerAccess("guest");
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
          restoreDesign(existing);
          setName(existing.name);
        } else {
          restoreDesign({ ...initialDesign, inscription: "" });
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
  }, [itemId, focusInscription, resumeDraft]);

  useEffect(() => {
    if (focusInscription && (partnerAccess === "ready" || partnerAccess === "guest")) inscriptionInput.current?.focus();
  }, [focusInscription, partnerAccess]);

  function clearFeedback() {
    setNotice("");
    setError("");
  }

  function updateDesign(options: Partial<GarmentChoices>) {
    setDesign((previous) => ({ ...previous, ...options }));
    clearFeedback();
  }

  function selectLayer(id: number) {
    setSection("lettering");
    setActive(id);
  }

  function addLettering() {
    const unfinished = layers.find(({ text }) => !text.trim());
    if (!unfinished && layers.length >= letteringLimit) return;

    flushSync(() => {
      if (unfinished) {
        selectLayer(unfinished.id);
        return;
      }
      const layer = { ...defaultLettering(model.id, "", design.color), id: nextLayer.current++ };
      layer.y = Math.min(87, layer.y + layers.length * 12);
      setLayers([...layers, layer]);
      selectLayer(layer.id);
    });
    inscriptionInput.current?.focus({ preventScroll: true });
  }

  function updateLayer(id: number, changes: Partial<Lettering>) {
    setLayers((current) => current.map((layer) => layer.id === id ? { ...layer, ...changes } : layer));
    clearFeedback();
  }

  function duplicateLayer(layer: DraftLettering) {
    if (layers.length >= letteringLimit) return;
    const copy = { ...layer, id: nextLayer.current++, y: layer.y <= 76 ? layer.y + 14 : layer.y - 14 };
    setLayers([...layers, copy]);
    selectLayer(copy.id);
    clearFeedback();
  }

  function closeLettering(removedId?: number) {
    setActive(null);
    setLayers((current) => current.filter(({ id, text }) => id !== removedId && text.trim()));
    letteringToolbar.current?.focus({ preventScroll: true });
  }

  function removeLayer(id: number) {
    closeLettering(id);
    clearFeedback();
  }

  function designForSave(): PartnerGarmentDesign {
    const lettering = orderedLettering(layers);
    return { ...design, inscription: lettering[0]?.text ?? "", lettering };
  }

  function openSignInToSave() {
    draftRequestId.current ??= crypto.randomUUID();
    try {
      stageGuestPartnerDraft(designForSave(), name.trim() || model.name, draftRequestId.current);
    } catch (failure) {
      if (!(failure instanceof DOMException)) {
        setConfirmExit(false);
        setError("Не удалось подготовить черновик. Проверьте параметры вещи.");
        return;
      }
    }
    setError("");
    setConfirmExit(false);
    setSignInOpen(true);
  }

  function leaveWithoutSaving() {
    if (draftRequestId.current) discardGuestPartnerDraft(draftRequestId.current);
    leave(routes.partner);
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
      const requestId = !item && status === "draft" ? draftRequestId.current ?? undefined : undefined;
      const { item: saved } = await api.saveItem({
        ...designForSave(),
        id: item?.id,
        name: name.trim() || model.name,
        status,
        draftRequestId: requestId,
      });
      if (requestId) discardGuestPartnerDraft(requestId);
      if (!item) window.history.replaceState(null, "", routes.editItem(saved.id));
      setName(saved.name);
      setItem(saved);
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
      onExit={guest ? () => setConfirmExit(true) : undefined}
      surface="cabinet"
    >
      {partnerAccess === "loading" && <ConstructorSkeleton />}
      {partnerAccess === "sign-in" && (
        <div className="dz-panel grid max-w-md gap-4 p-5">
          <p className="text-sm">Войдите в кабинет партнёра, чтобы сохранять и публиковать вещи.</p>
          <ActionLink href={routes.partnerGuestRegistration}>Войти или стать партнёром</ActionLink>
        </div>
      )}
      {partnerAccess === "missing" && (
        <div className="grid max-w-md gap-4">
          <CommerceError message="Вещь не найдена в вашем кабинете." />
          <ActionLink href={routes.partner}>В кабинет</ActionLink>
        </div>
      )}
      {partnerAccess === "error" && <CommerceError message={error} />}
      {(partnerAccess === "ready" || guest) && (
        <div className={styles.workspace}>
          <GarmentPreview
            model={model}
            design={design}
            layers={layers}
            active={selected?.id}
            disabled={Boolean(busyAction)}
            onSelect={selectLayer}
            onChange={updateLayer}
            onDuplicate={duplicateLayer}
            onRemove={removeLayer}
          />
          <div className={styles.tools}>
            <div className={styles.toolbar} role="group" aria-label="Инструменты конструктора">
              <Button variant="secondary" className={styles.tool} aria-pressed={section === "garment"}
                disabled={Boolean(busyAction)} onClick={() => setSection("garment")}>
                <Shirt aria-hidden /> Изделие
              </Button>
              <Button ref={letteringToolbar} variant="secondary" className={styles.tool} aria-pressed={section === "lettering"}
                disabled={Boolean(busyAction)} onClick={() => setSection("lettering")}>
                <CaseSensitive aria-hidden /> Надписи
                {visibleLayers.length > 0 && <span className={styles.layerCount}>{visibleLayers.length}</span>}
              </Button>
            </div>

            <div className={styles.controls} inert={Boolean(busyAction)}>
              {section === "garment" ? <>
                <div>
                  <label htmlFor="model" className={fieldLabel}>Модель</label>
                  <select
                    id="model"
                    value={design.modelId}
                    onChange={(event) => selectModel(event.target.value)}
                    className={styles.modelSelect}
                  >
                    {models.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </div>
                <ChoiceGroup model={model} design={design} update={updateDesign} disabled={Boolean(busyAction)} />
              </> : <>
                {visibleLayers.length > 0 && (
                  <div className={styles.layerList} role="group" aria-label="Надписи на изделии">
                    {visibleLayers.map((layer) => (
                      <Button key={layer.id} variant="outline" aria-pressed={selected?.id === layer.id}
                        className={styles.layerChoice} onClick={() => selectLayer(layer.id)}>
                        <span>{layer.text}</span>
                      </Button>
                    ))}
                  </div>
                )}
                {selected && (
                  <LetteringEditor layer={selected} input={inscriptionInput}
                    onChange={(changes) => updateLayer(selected.id, changes)} onDone={() => closeLettering()} />
                )}
                <Button variant="outline" className="min-h-11 w-fit" onClick={addLettering}
                  disabled={visibleLayers.length >= letteringLimit}>
                  <Plus aria-hidden /> Добавить надпись
                </Button>
              </>}
            </div>

            <div className={styles.details}>
              <div>
                <label htmlFor="design-name" className={fieldLabel}>Название вещи</label>
                <Input
                  id="design-name"
                  value={name}
                  maxLength={partnerItemNameLimit}
                  disabled={Boolean(busyAction)}
                  onChange={(event) => {
                    setName(event.target.value);
                    clearFeedback();
                  }}
                  placeholder={model.name}
                  className="shadow-none [&_input]:h-11"
                />
              </div>
              <div className={styles.price}>
                <span className="text-sm font-bold">Цена вещи</span>
                <strong className="text-2xl font-extrabold tabular-nums">{formatMoney(model.price)}</strong>
              </div>
            </div>
            <div className={styles.actions}>
              {error && <CommerceError message={error} />}
              {guest ? (
                <PrimaryAction ref={saveTrigger} onClick={openSignInToSave}>Сохранить вещь</PrimaryAction>
              ) : <div className="grid gap-2">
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
                    ref={saveTrigger}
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
              </div>}
            </div>
          </div>
        </div>
      )}
      {guest && (
        <PartnerSheet title={confirmExit ? "Сохранить вещь?" : null} onClose={() => setConfirmExit(false)} desktopCentered>
          <p>Зарегистрируйся или войди, чтобы сохранить вещь в черновиках кабинета.</p>
          <div className="grid gap-2">
            <PrimaryAction onClick={openSignInToSave}>Сохранить и зарегистрироваться</PrimaryAction>
            <Button className="min-h-11" variant="outline" onClick={leaveWithoutSaving}>Выйти без сохранения</Button>
          </div>
        </PartnerSheet>
      )}
      <CustomerSignIn open={signInOpen} onOpenChange={setSignInOpen} trigger={saveTrigger} passwordLoginInNewTab
        onAuthenticated={async () => {
          setSignInOpen(false);
          setPartnerAccess("ready");
          await saveDesign("draft");
        }} />
    </CommerceFrame>
  );
}
