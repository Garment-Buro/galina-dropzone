"use client";

import React, { useEffect, useRef, useState } from "react";
import { useConstructorPageEnvironment } from "./useConstructorPageEnvironment";
import { useConstructorProduct } from "./useConstructorProduct";
import { useConstructorDerivedState } from "./useConstructorDerivedState";
import { useConstructorPointerSession } from "./useConstructorPointerSession";
import { useConstructorExit } from "@/components/commerce/use-constructor-exit";
import { routes } from "@/lib/contracts";
import { constructorCatalog, constructorProduct } from "@/lib/gb-constructor/catalog";
import { discardGuestConstructor, stageGuestConstructor } from "@/lib/gb-constructor/guest";
import { constructorSaveSchema, type ConstructorItem, type ConstructorSave, type SavedConstructor } from "@/lib/gb-constructor/snapshot";
import { errorMessage, saveConstructor } from "@/lib/gb-constructor/transport";
import { getNextDecorationDropPosition, getPanelSwipeAction } from "@/lib/gb-constructor/utils/interaction";
import { COLLAPSED_PANEL_BASE_HEIGHT, ROTATE_CONTROLS_HEIGHT, ROTATE_PANEL_GAP } from "@/lib/gb-constructor/constants";
import type {
    CanvasViewport, ConstructorDraftState, HardwareCategory,
    HardwareVariant, ModelView, PlacedHardware, PlacedItemsByView, TextDecoration, UploadedImage,
} from "@/lib/gb-constructor/types";
import {
    buildConstructorCustomization, clampCanvasPoint, getCustomDecorationsFromCustomization,
    getHardwareScaleLimits, getPlacedItemsFromCustomization, readUploadedImage, resolveConstructorGeometry,
} from "@/lib/gb-constructor/utils/constructor";
import { constructorSelectionStock } from "@/lib/gb-constructor/selection";
import { DEFAULT_TEXT_DECORATION } from "@/lib/gb-constructor/utils/textDecoration";

export type PartnerConstructorOptions = {
    restored?: SavedConstructor;
    guestDraft?: { draft: ConstructorDraftState; productId: number; name: string; requestId: string };
    guest: boolean;
    focusText?: string;
    initialProductId?: number;
};

export const useConstructorPageController = ({ restored, guestDraft, guest: initialGuest, focusText, initialProductId }: PartnerConstructorOptions) => {
    const panelGesture = useConstructorPointerSession();
    const source = restored ?? guestDraft;
    const initialDraft = source?.draft;
    const [productId, setProductId] = useState(source?.productId ?? initialProductId ?? constructorCatalog[0].id);
    const [item, setItem] = useState(restored?.item);
    const [revision, setRevision] = useState(restored?.revision);
    const [name, setName] = useState(restored?.item.name ?? guestDraft?.name ?? "");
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
    const [isTextEditorOpen, setIsTextEditorOpen] = useState(focusText !== undefined);
    const [prefill, setPrefill] = useState(focusText);
    const [editingTextUid, setEditingTextUid] = useState<string | null>(null);
    const [areDecorationCaptionsVisible, setAreDecorationCaptionsVisible] = useState(Boolean(initialDraft?.customization.decorations.length));
    const [isPanelExpanded, setIsPanelExpanded] = useState(false);
    const [isCustomizationDetailsOpen, setIsCustomizationDetailsOpen] = useState(false);
    const { confirmExit: isExitPopupOpen, setConfirmExit: setIsExitPopupOpen, leave } = useConstructorExit(
        guest, loginDraft ? () => setLoginDraft(null) : undefined,
    );
    const [comment, setComment] = useState(initialDraft?.customization.comment ?? "");
    const [isInstructionMounted, setIsInstructionMounted] = useState(!initialDraft && focusText === undefined);
    const [restoredDraftModelImages, setRestoredDraftModelImages] = useState(initialDraft?.customization.modelImages ?? null);
    const [restoredDraftGeometry, setRestoredDraftGeometry] = useState(initialDraft ?? null);
    const uploadInputRef = useRef<HTMLInputElement | null>(null);
    const commentInputRef = useRef<HTMLInputElement | null>(null);
    const decorationsScrollerRef = useRef<HTMLDivElement | null>(null);
    const captionsRevealTimerRef = useRef<number | null>(null);
    const panelDragStartYRef = useRef<number | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const canvasViewportRef = useRef<CanvasViewport | null>(null);
    const nextItemIdRef = useRef(Math.max(0, ...(initialDraft?.customization.decorations ?? []).map(({ uid }) => Number(uid.replace(/^item_/, "")) || 0)));
    const nextCustomDecorationIdRef = useRef(Math.max(0, ...customDecorations.map(({ id }) => Number(id.replace(/^custom_/, "")) || 0)));
    const imageInputLifetime = useRef<AbortController | null>(null);
    const readingImages = useRef(false);
    const [glassRefreshId, setGlassRefreshId] = useState(0);
    const {
        product, selectedSize, selectedColor, selectionAvailable, selectedFit,
        isSizeModalOpen, setIsSizeModalOpen, handleSaveFit: saveProductFit,
    } = useConstructorProduct(productId, initialDraft);
    const instructionPortalTarget = useConstructorPageEnvironment(isInstructionMounted || isSizeModalOpen || isExitPopupOpen || loginDraft !== null);

    const changeProduct = (id: number) => {
        setProductId(id);
        setRestoredDraftModelImages(null);
        setRestoredDraftGeometry(null);
    };

    const handleSaveFit = (fit: NonNullable<typeof selectedFit>, color: string | null) => {
        if (constructorSelectionStock(product, { size: fit.selectedSize, color }) <= 0) return;
        if (fit.selectedSize !== selectedSize || color !== selectedColor) {
            setRestoredDraftModelImages(null);
        }
        saveProductFit(fit, color);
    };

    useEffect(() => {
        decorationsScrollerRef.current?.scrollTo({ left: 0 });
    }, [isPanelExpanded, selectedCategory]);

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
        return () => lifetime.abort();
    }, []);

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
        restoredDraft: restoredDraftGeometry,
        selectedFit,
    });

    const toggleModelView = () => {
        setModelView((current) => (current === "front" ? "back" : "front"));
        setSelectedItemUid(null);
        setGlassRefreshId((value) => value + 1);
    };

    const handleCanvasInteraction = () => {
        setAreDecorationCaptionsVisible(false);
        setGlassRefreshId((value) => value + 1);
    };

    const revealDecorationCaptionsFromScroll = () => {
        if (isPanelExpanded || areDecorationCaptionsVisible || captionsRevealTimerRef.current) return;

        captionsRevealTimerRef.current = window.setTimeout(() => {
            setAreDecorationCaptionsVisible(true);
            captionsRevealTimerRef.current = null;
        }, 120);
    };

    const collapsedPanelHeight = areDecorationCaptionsVisible ? 202 : 178;
    const expandedPanelHeight = 515;
    const panelHeight = isPanelExpanded ? expandedPanelHeight : collapsedPanelHeight;
    const panelBottom = "var(--constructor-panel-bottom, 5px)";
    const panelBottomForCanvas = 10;

    const handleAddHardware = (variantId: string, newHardware?: HardwareVariant) => {
        setAreDecorationCaptionsVisible(true);
        setGlassRefreshId((value) => value + 1);
        const hardware = newHardware || hardwareMap[variantId];
        const viewport = canvasViewportRef.current;
        // Drop the new decoration slightly above the centre of the area that
        // remains visible above the decorations panel (even when it is fully
        // expanded), so it is always on screen right after being added.
        const visibleAreaHeight = viewport
            ? Math.max(120, viewport.height - (panelHeight + panelBottomForCanvas))
            : geometry.canvasPixelSize.height;
        const targetScreenY = viewport ? visibleAreaHeight / 2 : geometry.canvasPixelSize.height * 0.42;
        const centerPoint = viewport
            ? {
                  x: clampCanvasPoint((viewport.width / 2 - viewport.stagePos.x) / viewport.stageScale, geometry.canvasPixelSize.width),
                  y: clampCanvasPoint((targetScreenY - viewport.stagePos.y) / viewport.stageScale, geometry.canvasPixelSize.height),
              }
            : {
                  x: geometry.canvasPixelSize.width / 2,
                  y: geometry.canvasPixelSize.height * 0.42,
              };
        nextItemIdRef.current += 1;
        const newItemUid = `item_${nextItemIdRef.current}`;
        setPlacedItemsByView((prev) => ({
            ...prev,
            [modelView]: [
                ...prev[modelView],
                {
                    uid: newItemUid,
                    variantId,
                    ...getNextDecorationDropPosition({
                        centerPoint,
                        existingItems: prev[modelView],
                        canvasSize: geometry.canvasPixelSize,
                    }),
                    scale: hardware?.text ? Math.min(1, 300 / Math.max(hardware.defaultWidth, hardware.defaultHeight || 1)) : 1,
                    rotation: 0,
                },
            ],
        }));
        setSelectedItemUid(newItemUid);
    };

    const selectedTextItem = placedItems.find((item) => item.uid === selectedItemUid && hardwareMap[item.variantId]?.text);
    const editingTextItem = placedItems.find((item) => item.uid === editingTextUid);
    const openTextEditor = (uid: string | null = null) => {
        setIsInstructionMounted(false);
        setPrefill(undefined);
        setEditingTextUid(uid);
        setIsTextEditorOpen(true);
    };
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
                          }
                        : item,
                ),
            }));
        } else {
            handleAddHardware(variant.id, variant);
        }
        setSelectedCategory("prints");
    };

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
        if (!signal || signal.aborted || readingImages.current) return;
        const files = Array.from(event.target.files || []);
        if (files.length === 0) return;

        const freeSlots = Math.max(0, 5 - customDecorations.filter((decoration) => !decoration.text).length);
        if (freeSlots === 0) {
            event.target.value = "";
            return;
        }

        if (!canUploadCustomDecoration) {
            event.target.value = "";
            return;
        }

        const input = event.target;
        readingImages.current = true;
        try {
            const uploadedImages = await Promise.all(files.slice(0, freeSlots).map((file) => readUploadedImage(file, signal)));
            if (signal.aborted) return;
            const nextDecorations = uploadedImages.map(({ src, width, height }, index): HardwareVariant => {
                const longSide = Math.max(width, height) || 1;
                const previewLongSide = 72;
                const defaultWidth = Math.max(24, Math.round((width / longSide) * previewLongSide));
                const defaultHeight = Math.max(24, Math.round((height / longSide) * previewLongSide));
                nextCustomDecorationIdRef.current += 1;

                return {
                    id: `custom_${nextCustomDecorationIdRef.current}`,
                    categoryId: selectedCategory,
                    name: String(customDecorations.length + index + 1).padStart(3, "0"),
                    src,
                    price: 0,
                    defaultWidth,
                    defaultHeight,
                    minSizeMm: 10,
                    maxSizeMm: 300,
                    isCustom: true,
                };
            });

            setCustomDecorations((prev) => [...prev, ...nextDecorations]);
            setAreDecorationCaptionsVisible(true);
        } catch (error) {
            if (!signal.aborted) setSaveNotice(error instanceof Error ? error.message : "Не удалось прочитать изображение.");
        } finally {
            readingImages.current = false;
            input.value = "";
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
        if ((event.target as HTMLElement).closest("input, textarea, select, a, [data-panel-handle], [data-decoration-scroller]")) return;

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
            selectedFit,
            garmentDimensions,
            placedItemsByView,
            hardwareMap,
            frontImage,
            backImage,
            totalPrice,
            comment,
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
            if (!item) {
                window.history.replaceState(null, "", routes.editItem(result.item.id));
            }
            setItem(result.item);
            setName(result.item.name);
            setRevision(result.revision);
            setSaveNotice(item?.status === "published" ? "Изменения сохранены."
                : result.item.status === "published" ? "Вещь опубликована." : "Черновик сохранён.");
            discardGuestConstructor(input.requestId);
            setIsInstructionMounted(false);
            pendingRequest.current = null;
        } catch (error) {
            setSaveNotice(errorMessage(error));
        } finally {
            savePending.current = false;
            setSaving(false);
        }
    };

    const handleSaveDraft = async (target: ConstructorItem["status"] = "draft") => {
        if (!selectedModel || !product || !selectionAvailable || savePending.current || loginDraft) return;
        const customization = getConstructorCustomization();
        if (!customization) return;
        const payload = {
            itemId: item?.id,
            previousRevision: revision,
            productId: product.id,
            name: name.trim() || product.title,
            status: guest ? "draft" : target,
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
        if (!guest) {
            await persistDraft(parsed.data);
            return;
        }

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

    const handlePanelPrimaryAction = () => {
        if (!isPanelExpanded) {
            setIsPanelExpanded(true);
            setAreDecorationCaptionsVisible(true);
            return;
        }
        void handleSaveDraft("published");
    };

    const leaveEditor = () => {
        const stagedId = pendingRequest.current?.id ?? guestDraft?.requestId;
        if (guest && stagedId) discardGuestConstructor(stagedId);
        leave(routes.partner);
    };

    const rotateBottom = `calc(var(--constructor-panel-bottom, 5px) + ${panelHeight + ROTATE_PANEL_GAP}px)`;
    const canvasBottomInset = COLLAPSED_PANEL_BASE_HEIGHT + ROTATE_PANEL_GAP + ROTATE_CONTROLS_HEIGHT;
    const decorationViewportHeight = isPanelExpanded ? 205 : areDecorationCaptionsVisible ? 84 : 66;
    const resetConstructorViewportAfterKeyboard = () => {
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0, 0);
    };

    return {
        item,
        name,
        setName,
        changeProduct,
        guest,
        signInOpen: loginDraft !== null,
        dismissSignIn: () => setLoginDraft(null),
        finishSignIn,
        saving,
        leaveEditor,
        saveNotice,
        isTextEditorOpen,
        setIsTextEditorOpen,
        openTextEditor,
        saveTextDecoration,
        selectedTextItem,
        editingText: editingTextItem ? hardwareMap[editingTextItem.variantId]?.text : prefill === undefined ? undefined : { ...DEFAULT_TEXT_DECORATION, content: prefill },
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
        canvasViewportRef,
        getHardwareScaleLimits: (item: PlacedHardware, hardware: HardwareVariant) =>
            getHardwareScaleLimits(item, hardware, geometry.pixelsPerCm),
        canvasPixelSize: geometry.canvasPixelSize,
        isPanelExpanded,
        setIsPanelExpanded,
        modelView,
        glassRefreshId,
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
        commentInputRef,
        comment,
        setComment,
        resetConstructorViewportAfterKeyboard,
        totalPrice,
        pricing,
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
    };
};

export type ConstructorPageController = ReturnType<typeof useConstructorPageController>;
