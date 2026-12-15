"use client";

import React, { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useConstructorPageEnvironment } from "./useConstructorPageEnvironment";
import { useConstructorProduct } from "./useConstructorProduct";
import { useConstructorDerivedState } from "./useConstructorDerivedState";
import { useConstructorPointerSession } from "./useConstructorPointerSession";
import { useConstructorExit } from "@/components/commerce/use-constructor-exit";
import { routes } from "@/lib/contracts";
import { constructorProduct, type ConstructorCatalog } from "@/lib/gb-constructor/catalog";
import { discardGuestConstructor, stageGuestConstructor } from "@/lib/gb-constructor/guest";
import { constructorSaveSchema, type ConstructorSave, type SavedConstructor } from "@/lib/gb-constructor/snapshot";
import { errorMessage, saveConstructor } from "@/lib/gb-constructor/transport";
import { getPanelSwipeAction } from "@/lib/gb-constructor/utils/interaction";
import { COLLAPSED_PANEL_BASE_HEIGHT, ROTATE_CONTROLS_HEIGHT, ROTATE_PANEL_GAP } from "@/lib/gb-constructor/constants";
import type {
    HardwareCategory,
    HardwareVariant, ModelView, PlacedHardware, PlacedItemsByView, TextDecoration, UploadedImage,
} from "@/lib/gb-constructor/types";
import {
    buildConstructorCustomization, getHardwareSizePx, getCustomDecorationsFromCustomization,
    getHardwareScaleLimits, getPlacedItemsFromCustomization, resolveConstructorGeometry,
} from "@/lib/gb-constructor/utils/constructor";
import { asPrint, numbered, openPhotoSession, restoredGallery, uploadPhoto } from "@/lib/gb-constructor/imageInput";
import { photoLimit, type Photo } from "@/lib/gb-constructor/photos";
import { constructorSelectionStock } from "@/lib/gb-constructor/selection";
import { DEFAULT_TEXT_DECORATION, renderTextDecoration } from "@/lib/gb-constructor/utils/textDecoration";

export type PartnerConstructorOptions = {
    catalog: ConstructorCatalog;
    restored?: SavedConstructor;
    guestDraft?: ConstructorSave;
    guest: boolean;
    focusText?: string;
    productId: number;
    toHome?: boolean;
};

export const useConstructorPageController = ({ catalog, restored, guestDraft, guest: initialGuest, focusText, productId, toHome = false }: PartnerConstructorOptions) => {
    const panelGesture = useConstructorPointerSession();
    const source = restored ?? guestDraft;
    const initialDraft = source?.draft;
    const [item, setItem] = useState(restored?.item);
    const [revision, setRevision] = useState(restored?.revision);
    const [guest, setGuest] = useState(initialGuest);
    const [loginDraft, setLoginDraft] = useState<ConstructorSave | null>(null);
    const [saving, setSaving] = useState(false);
    const savePending = useRef(false);
    const pendingRequest = useRef<{ fingerprint: string; id: string } | null>(null);
    const [saveNotice, setSaveNotice] = useState<string | null>(null);
    const [modelView, setModelView] = useState<ModelView>(initialDraft?.activeView ?? "front");
    const [selectedCategory, setSelectedCategory] = useState<HardwareCategory>("prints");
    const [placedItemsByView, setPlacedItemsByView] = useState<PlacedItemsByView>(() =>
        getPlacedItemsFromCustomization(initialDraft?.customization),
    );
    const [selectedItemUid, setSelectedItemUid] = useState<string | null>(null);
    const [customDecorations, setCustomDecorations] = useState<HardwareVariant[]>(() =>
        getCustomDecorationsFromCustomization(initialDraft?.customization,
            resolveConstructorGeometry(constructorProduct(productId) ?? null, initialDraft?.customization.selectedSize ?? "", initialDraft).pixelsPerCm),
    );
    const [renderingText, setRenderingText] = useState(false);
    const [rail, setRail] = useState<"base" | "text" | "decorations">(!productId ? "base" : focusText !== undefined ? "text" : "decorations");
    const [editingTextUid, setEditingTextUid] = useState<string | null>(null);
    const [areDecorationCaptionsVisible, setAreDecorationCaptionsVisible] = useState(Boolean(initialDraft?.customization.decorations.length));
    const [publication, setPublication] = useState(false);
    const [guestSettings, setGuestSettings] = useState(guestDraft?.publication);
    const [isPanelExpanded, setIsPanelExpanded] = useState(false);
    const [sidePanel, setSidePanel] = useState(false);
    useLayoutEffect(() => {
        const landscape = window.matchMedia("(min-width: 520px) and (max-height: 500px)");
        const sync = () => setSidePanel(landscape.matches);
        sync();
        landscape.addEventListener("change", sync);
        return () => landscape.removeEventListener("change", sync);
    }, []);
    const [isCustomizationDetailsOpen, setIsCustomizationDetailsOpen] = useState(false);
    const [isInstructionMounted, setIsInstructionMounted] = useState(Boolean(productId) && !initialDraft && focusText === undefined);
    const [restoredDraftModelImages, setRestoredDraftModelImages] = useState(initialDraft?.customization.modelImages ?? null);
    const uploadInputRef = useRef<HTMLInputElement | null>(null);
    const decorationsScrollerRef = useRef<HTMLDivElement | null>(null);
    const captionsRevealTimerRef = useRef<number | null>(null);
    const panelDragStartYRef = useRef<number | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const nextItemIdRef = useRef(Math.max(0, ...(initialDraft?.customization.decorations ?? []).map(({ uid }) => Number(uid.replace(/^item_/, "")) || 0)));
    const nextCustomDecorationIdRef = useRef(Math.max(0, ...customDecorations.map(({ id }) => Number(id.replace(/^custom_/, "")) || 0)));
    const imageInputLifetime = useRef<AbortController | null>(null);
    const readingImages = useRef(false);
    const [uploadingPhotos, setUploadingPhotos] = useState(false);
    const {
        product, selectedSize, selectedColor, selectionAvailable, selectedFit,
        isSizeModalOpen, setIsSizeModalOpen, handleSaveFit: saveProductFit,
        selectModel, materials, selectedMaterial, selectMaterial,
    } = useConstructorProduct(catalog, productId, initialDraft);
    const { confirmExit: isExitPopupOpen, setConfirmExit: setIsExitPopupOpen, leave } = useConstructorExit(
        initialGuest && Boolean(product), loginDraft ? () => setLoginDraft(null) : publication ? () => setPublication(false) : undefined, item?.id,
    );
    const selectBase = (id: number) => {
        if (id !== product?.id) {
            selectModel(id);
            setRestoredDraftModelImages(null);
            setSelectedItemUid(null);
            setModelView("front");
        }
        setIsPanelExpanded(false);
    };
    const instructionPortalTarget = useConstructorPageEnvironment();

    // Samples belong to a revision. Viewing the other side or undoing an edit
    // must not create another revision. Placement contains IDs, never image bytes.
    const designKey = useMemo(() => JSON.stringify([
        product?.id, selectedMaterial?.id, selectedSize, selectedColor, selectedFit?.sleeveMode, selectedFit?.lengthCm, selectedFit?.widthCm, placedItemsByView,
    ]), [product, selectedMaterial, selectedSize, selectedColor, selectedFit, placedItemsByView]);
    const [savedDesign, setSavedDesign] = useState(restored ? designKey : undefined);
    const saved = savedDesign === designKey;

    useEffect(() => { setSaveNotice(null); }, [designKey]);

    const handleSaveFit = (fit: NonNullable<typeof selectedFit>, color: string | null) => {
        if (constructorSelectionStock(product, { size: fit.selectedSize, color }) <= 0) return;
        if (fit.selectedSize !== selectedSize || color !== selectedColor) {
            setRestoredDraftModelImages(null);
        }
        saveProductFit(fit, color);
    };

    useEffect(() => {
        decorationsScrollerRef.current?.scrollTo({ left: 0 });
    }, [isPanelExpanded, selectedCategory, rail]);

    useEffect(
        () => () => {
            if (captionsRevealTimerRef.current) {
                window.clearTimeout(captionsRevealTimerRef.current);
            }
        },
        [],
    );

    useEffect(() => {
        const lifetime = new AbortController();
        imageInputLifetime.current = lifetime;
        void openPhotoSession().then(photos => {
            if (lifetime.signal.aborted || readingImages.current) return;
            setCustomDecorations(current => [
                ...current.filter(variant => variant.text), ...restoredGallery(current, photos),
            ]);
        }).catch(() => {
            if (!lifetime.signal.aborted) setSaveNotice("Не удалось открыть галерею фото.");
        });
        return () => lifetime.abort();
    }, [guest]);

    const {
        frontImage,
        backImage,
        displayActiveImageSrc,
        placedItems,
        garmentDimensions,
        modelBounds,
        geometry,
        canUploadCustomDecoration,
        selectedModel,
        currentVariants,
        hardwareMap,
        customizationPrice,
        totalPrice,
        pricing,
        decorationPrices,
        placedItemDetails,
        decorationPages,
        getDecorationPanelPrice,
    } = useConstructorDerivedState({
        product,
        selectedSize,
        selectedColor,
        modelView,
        selectedCategory,
        customDecorations,
        placedItemsByView,
        selectedItemUid,
        restoredModelImages: restoredDraftModelImages,
        restoredDraft: product?.id === productId ? initialDraft : undefined,
        selectedFit,
    });

    const toggleModelView = () => {
        setModelView((current) => (current === "front" ? "back" : "front"));
        setSelectedItemUid(null);
    };

    const handleCanvasInteraction = () => {
        if (captionsRevealTimerRef.current !== null) {
            window.clearTimeout(captionsRevealTimerRef.current);
            captionsRevealTimerRef.current = null;
        }
        setAreDecorationCaptionsVisible(false);
    };

    const revealDecorationCaptionsFromScroll = () => {
        if (isPanelExpanded || areDecorationCaptionsVisible || captionsRevealTimerRef.current) return;

        captionsRevealTimerRef.current = window.setTimeout(() => {
            setAreDecorationCaptionsVisible(true);
            captionsRevealTimerRef.current = null;
        }, 120);
    };

    const collapsedPanelHeight = rail === "base" || areDecorationCaptionsVisible ? 202 : 178;
    const expandedPanelHeight = 500;
    const panelHeight = isPanelExpanded ? expandedPanelHeight : collapsedPanelHeight;
    const panelBottom = "var(--constructor-panel-bottom, 5px)";
    const canvasBottomInset = sidePanel ? ROTATE_CONTROLS_HEIGHT + 10
        : COLLAPSED_PANEL_BASE_HEIGHT + ROTATE_PANEL_GAP + ROTATE_CONTROLS_HEIGHT;

    const handleAddHardware = (variantId: string, newHardware?: HardwareVariant) => {
        const hardware = newHardware || hardwareMap[variantId];
        if (!hardware) return;
        setAreDecorationCaptionsVisible(true);
        setIsPanelExpanded(false);
        setIsCustomizationDetailsOpen(false);
        // Stagger new layers so they remain easy to select before the first drag.
        const edge = Math.min(modelBounds.width, modelBounds.height);
        const count = placedItems.length;
        const front = modelView === "front";
        const row = front ? Math.floor(count / 2) : count;
        const dx = front ? (count % 2 ? .115 : -.115) : 0;
        const dy = (front ? -.035 : .05) + [0, .12, -.12, .06, -.06][row % 5];
        const { width, height } = getHardwareSizePx(hardware);
        const scale = Math.min(1, edge * .4 / Math.max(width, height));
        const newItemUid = `item_${++nextItemIdRef.current}`;
        setPlacedItemsByView((prev) => ({
            ...prev,
            [modelView]: [...prev[modelView], {
                uid: newItemUid,
                variantId,
                x: modelBounds.x + modelBounds.width / 2 + dx * edge,
                y: modelBounds.y + modelBounds.height / 2 + dy * edge,
                scale,
                rotation: 0,
            }],
        }));
        setSelectedItemUid(newItemUid);
    };

    const selectedTextItem = placedItems.find((item) => item.uid === selectedItemUid && hardwareMap[item.variantId]?.text);
    const editingTextItem = placedItems.find((item) => item.uid === editingTextUid);
    const saveTextDecoration = (result: UploadedImage & { text: TextDecoration }) => {
        nextCustomDecorationIdRef.current += 1;
        const variant: HardwareVariant = {
            id: `custom_${nextCustomDecorationIdRef.current}`,
            categoryId: "prints",
            name: result.text.content,
            src: result.src,
            text: result.text,
            defaultWidth: result.width,
            defaultHeight: result.height,
            price: 0,
            minSizeMm: 10,
            maxSizeMm: 600,
            isCustom: true,
        };
        const oldVariantStillUsed =
            editingTextItem &&
            Object.values(placedItemsByView)
                .flat()
                .some((item) => item.uid !== editingTextItem.uid && item.variantId === editingTextItem.variantId);
        setCustomDecorations((previous) => [
            ...previous.filter((entry) => !editingTextItem || oldVariantStillUsed || entry.id !== editingTextItem.variantId),
            variant,
        ]);
        if (editingTextItem) {
            setPlacedItemsByView((previous) => ({
                ...previous,
                [modelView]: previous[modelView].map((item) =>
                    item.uid === editingTextItem.uid
                        ? {
                              ...item,
                              variantId: variant.id,
                              scale: Math.min(item.scale, getHardwareScaleLimits(item, variant, geometry.pixelsPerCm).max),
                          }
                        : item,
                ),
            }));
        } else {
            handleAddHardware(variant.id, variant);
        }
    };

    const insertText = async (fontId: TextDecoration["fontId"], editable: boolean, content = "Ваш текст") => {
        if (!product || renderingText) return;
        setRenderingText(true);
        try {
            const result = await renderTextDecoration({
                ...DEFAULT_TEXT_DECORATION, fontId, content, color: "#ff792e",
                ...(editable ? { editable: true, maxLength: 12 } : {}),
            });
            saveTextDecoration(result);
        } catch (error) {
            setSaveNotice(errorMessage(error));
        } finally {
            setRenderingText(false);
        }
    };

    const pendingInscription = useRef(focusText);
    const applyInscription = useEffectEvent(() => {
        const inscription = pendingInscription.current;
        pendingInscription.current = undefined;
        if (inscription === undefined) return;
        setRail("text");
        if (inscription.trim()) void insertText("manrope", false, inscription);
    });
    useEffect(() => { if (product) applyInscription(); }, [product]);

    const handleUpdateItem = (uid: string, newAttrs: Partial<PlacedHardware>) => {
        setPlacedItemsByView((prev) => ({
            ...prev,
            [modelView]: prev[modelView].map((item) => (item.uid === uid ? { ...item, ...newAttrs } : item)),
        }));
    };

    const handleRemoveHardware = (uid: string) => {
        setPlacedItemsByView((prev) => ({
            ...prev,
            [modelView]: prev[modelView].filter((item) => item.uid !== uid),
        }));
        if (selectedItemUid === uid) setSelectedItemUid(null);
    };

    const handleUploadDecoration = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const signal = imageInputLifetime.current?.signal;
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (!signal || signal.aborted || readingImages.current || !files.length || !canUploadCustomDecoration) return;
        readingImages.current = true;
        setUploadingPhotos(true);
        setSaveNotice(null);
        try {
            const gallery = await openPhotoSession();
            // Another tab can have evicted gallery entries since this page opened.
            const placed = new Set([...placedItemsByView.front, ...placedItemsByView.back].map(item => item.variantId));
            let photos = restoredGallery(customDecorations.filter(print => placed.has(print.id)), gallery);
            const errors: string[] = [];
            // Serialize additions so the oldest photo is predictable even for a
            // multi-file selection. A failed transfer never evicts another photo.
            for (const file of files) {
                if (signal.aborted) return;
                let photo: Photo;
                try {
                    photo = await uploadPhoto(file, signal);
                } catch (error) {
                    if (signal.aborted) return;
                    errors.push(errorMessage(error));
                    continue;
                }
                if (signal.aborted) return;
                const removed = photos.length >= photoLimit ? photos[0] : undefined;
                if (removed) {
                    const keep = (item: PlacedHardware) => item.variantId !== removed.id;
                    setPlacedItemsByView(current => ({ front: current.front.filter(keep), back: current.back.filter(keep) }));
                    setSelectedItemUid(current => placedItems.some(item => item.uid === current && !keep(item)) ? null : current);
                }
                photos = numbered([...photos, asPrint(photo)].slice(-photoLimit));
                const nextPhotos = photos;
                setCustomDecorations(current => [...current.filter(variant => variant.text), ...nextPhotos]);
                setAreDecorationCaptionsVisible(true);
            }
            if (errors.length) setSaveNotice(errors.length === 1 ? errors[0] : `Не загружено фото: ${errors.length}. ${errors[0]}`);
        } catch (error) {
            if (!signal.aborted) setSaveNotice(errorMessage(error));
        } finally {
            readingImages.current = false;
            setUploadingPhotos(false);
        }
    };

    const handleMainPointerDownCapture = (event: React.PointerEvent<HTMLElement>) => {
        if (!isPanelExpanded) return;
        const target = event.target as Element;
        if (panelRef.current?.contains(target)) return;

        setIsPanelExpanded(false);
        setIsCustomizationDetailsOpen(false);

        // The first touch outside the expanded panel dismisses it. Do not let
        // that same pointer gesture reach the canvas and drag the currently
        // selected decoration while the panel is sliding down.
        if (target.closest('[data-constructor-canvas="true"]')) {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    const handlePanelHandlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        panelGesture.cancel();
        panelDragStartYRef.current = event.clientY;

        const handleMove = (moveEvent: PointerEvent) => {
            if (panelDragStartYRef.current === null) return;
            const deltaY = moveEvent.clientY - panelDragStartYRef.current;

            if (deltaY < -22) {
                setIsPanelExpanded(true);
                setAreDecorationCaptionsVisible(true);
                panelGesture.cancel();
            }

            if (deltaY > 22) {
                setIsPanelExpanded(false);
                setIsCustomizationDetailsOpen(false);
                panelGesture.cancel();
            }
        };

        const reset = () => { panelDragStartYRef.current = null; };
        panelGesture.start(event.pointerId, { onMove: handleMove, onEnd: reset, onCancel: reset });
    };

    // Handle vertical panel swipes anywhere on the panel while preserving
    // horizontal decoration scrolling.
    const handlePanelSwipePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).closest("input, textarea, select, a, [data-panel-handle], [data-decoration-scroller], [data-details-scroller]")) return;

        const startX = event.clientX;
        const startY = event.clientY;
        panelGesture.cancel();

        const handleMove = (moveEvent: PointerEvent) => {
            const deltaX = moveEvent.clientX - startX;
            const deltaY = moveEvent.clientY - startY;
            const action = getPanelSwipeAction({
                isExpanded: isPanelExpanded,
                deltaX,
                deltaY,
                threshold: 28,
            });

            if (action === "expand") {
                setIsPanelExpanded(true);
                setAreDecorationCaptionsVisible(true);
                panelGesture.cancel();
            } else if (action === "collapse") {
                setIsPanelExpanded(false);
                setIsCustomizationDetailsOpen(false);
                panelGesture.cancel();
            } else if (Math.abs(deltaX) > 24 && Math.abs(deltaX) > Math.abs(deltaY) * 1.35) {
                // Horizontal intent (scrolling the decorations) — bail out.
                panelGesture.cancel();
            }
        };

        panelGesture.start(event.pointerId, { onMove: handleMove });
    };

    const getConstructorCustomization = () =>
        buildConstructorCustomization({
            selectedModel,
            selectedSize,
            selectedColor: selectedColor ?? undefined,
            selectedMaterialId: selectedMaterial?.id,
            selectedFit,
            garmentDimensions,
            placedItemsByView,
            hardwareMap,
            frontImage,
            backImage,
            totalPrice,
            comment: initialDraft?.customization.comment ?? "",
            geometry,
            decorationPrices,
        });

    const persistDraft = async (input: ConstructorSave) => {
        if (savePending.current) return;
        savePending.current = true;
        setSaving(true);
        setSaveNotice(null);
        try {
            const result = await saveConstructor(input);
            setItem(result.item);
            setRevision(result.revision);
            setGuestSettings(undefined);
            setSavedDesign(designKey);
            discardGuestConstructor(input.requestId);
            setIsInstructionMounted(false);
            pendingRequest.current = null;
            return result;
        } catch (error) {
            setSaveNotice(errorMessage(error));
        } finally {
            savePending.current = false;
            setSaving(false);
        }
    };

    const handleSaveDraft = async () => {
        if (!selectedModel || !product || !selectionAvailable || savePending.current || loginDraft || uploadingPhotos) return;
        const customization = getConstructorCustomization();
        if (!customization) return;
        const payload = {
            itemId: item?.id,
            previousRevision: revision,
            productId: product.id,
            name: item?.name ?? guestSettings?.name ?? guestDraft?.name ?? product.title,
            publication: !item && guestSettings ? { ...guestSettings, price: Math.max(totalPrice, guestSettings.price) } : undefined,
            status: "draft",
            draft: { activeView: modelView, canvasPixelSize: geometry.canvasPixelSize, modelBounds, customization },
        };
        const fingerprint = JSON.stringify(payload);
        if (pendingRequest.current?.fingerprint !== fingerprint) {
            pendingRequest.current = { fingerprint, id: guestDraft && !item ? guestDraft.requestId : crypto.randomUUID() };
        }
        const parsed = constructorSaveSchema.safeParse({ ...payload, requestId: pendingRequest.current.id });
        if (!parsed.success) {
            setSaveNotice("Проверьте размер, цвет и изображения макета перед сохранением.");
            return;
        }

        setIsExitPopupOpen(false);
        if (saved) {
            setSaveNotice(null);
            return { item, revision };
        }
        if (!guest) return persistDraft(parsed.data);

        try {
            stageGuestConstructor(parsed.data);
        } catch (error) {
            // The open editor still holds the draft if session storage is unavailable.
            if (!(error instanceof DOMException)) {
                setSaveNotice(errorMessage(error));
                return;
            }
        }
        setSaveNotice(null);
        setIsInstructionMounted(false);
        setLoginDraft(parsed.data);
    };

    const finishSignIn = async () => {
        setGuest(false);
        setLoginDraft(null);
        if (loginDraft) await persistDraft(loginDraft);
    };

    const handlePanelPrimaryAction = async () => {
        if (!toHome) {
            if (guest || await handleSaveDraft()) {
                setIsPanelExpanded(false);
                setPublication(true);
                setSaveNotice(null);
            }
            return;
        }
        setIsPanelExpanded(true);
        setAreDecorationCaptionsVisible(true);
    };

    const leaveEditor = () => {
        const stagedId = pendingRequest.current?.id ?? guestDraft?.requestId;
        if (guest && stagedId) discardGuestConstructor(stagedId);
        leave(toHome ? routes.home : routes.partner);
    };

    const rotateBottom = sidePanel ? panelBottom : `calc(var(--constructor-panel-bottom, 5px) + ${panelHeight + ROTATE_PANEL_GAP}px)`;
    const decorationViewportHeight = isPanelExpanded ? 205 : areDecorationCaptionsVisible ? 84 : 66;

    return {
        item, revision, publication, guestSettings, setGuestSettings,
        closePublication: () => setPublication(false),
        updateName: (name: string) => setItem(current => current && { ...current, name }),
        goTo: leave,
        rail, setRail, catalog, selectBase, materials, selectedMaterial, selectMaterial,
        pixelsPerCm: geometry.pixelsPerCm,
        toHome,
        guest,
        signInOpen: loginDraft !== null,
        dismissSignIn: () => setLoginDraft(null),
        finishSignIn,
        saving,
        saved,
        openSavedItem: () => { if (item && saved) leave(routes.partnerItem(item.id)); },
        requestExit: () => saved || !product ? leaveEditor() : setIsExitPopupOpen(true),
        leaveEditor,
        saveNotice,
        insertText, renderingText,
        openTextEditor: setEditingTextUid,
        closeTextEditor: () => setEditingTextUid(null),
        saveTextDecoration,
        selectedTextItem,
        editingText: editingTextItem ? hardwareMap[editingTextItem.variantId]?.text : undefined,
        selectedSize,
        selectedColor,
        selectionAvailable,
        setIsSizeModalOpen,
        selectedFit,
        isSizeModalOpen,
        handleSaveFit,
        isInstructionMounted,
        setIsInstructionMounted,
        isExitPopupOpen,
        setIsExitPopupOpen,
        instructionPortalTarget,
        handleMainPointerDownCapture,
        selectedModel,
        displayActiveImageSrc,
        modelBounds,
        canvasBottomInset,
        placedItems,
        hardwareMap,
        selectedItemUid,
        setSelectedItemUid,
        handleUpdateItem,
        handleRemoveHardware,
        handleCanvasInteraction,
        getHardwareScaleLimits: (item: PlacedHardware, hardware: HardwareVariant) =>
            getHardwareScaleLimits(item, hardware, geometry.pixelsPerCm),
        canvasPixelSize: geometry.canvasPixelSize,
        isPanelExpanded,
        sidePanel,
        setIsPanelExpanded,
        modelView,
        rotateBottom,
        toggleModelView,
        panelBottom,
        panelRef,
        handlePanelSwipePointerDown,
        panelHeight,
        handlePanelHandlePointerDown,
        setAreDecorationCaptionsVisible,
        setIsCustomizationDetailsOpen,
        selectedCategory,
        setSelectedCategory,
        uploadInputRef,
        uploadingPhotos,
        handleUploadDecoration,
        decorationViewportHeight,
        decorationsScrollerRef,
        revealDecorationCaptionsFromScroll,
        canUploadCustomDecoration,
        areDecorationCaptionsVisible,
        currentVariants,
        getDecorationPanelPrice,
        handleAddHardware,
        decorationPages,
        isCustomizationDetailsOpen,
        customizationPrice,
        placedItemDetails,
        totalPrice,
        pricing,
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
    };
};

export type ConstructorPageController = ReturnType<typeof useConstructorPageController>;
