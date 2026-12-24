"use client";

import { clientId } from "@/lib/gb-constructor/client-id";
import { writeK52Scratch } from "@/lib/gb-constructor/k52-dimensions";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useConstructorPageEnvironment } from "./useConstructorPageEnvironment";
import { useConstructorProduct } from "./useConstructorProduct";
import { useConstructorDerivedState } from "./useConstructorDerivedState";
import { useConstructorPointerSession } from "./useConstructorPointerSession";
import { useConstructorExit } from "@/components/commerce/use-constructor-exit";
import { routes } from "@/lib/contracts";
import type { K52Selection } from "@/lib/gb-constructor/k52-dimensions";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { discardGuestConstructor, stageGuestConstructor } from "@/lib/gb-constructor/guest";
import { constructorSaveSchema, type ConstructorSave, type SavedConstructor } from "@/lib/gb-constructor/snapshot";
import { errorMessage, saveConstructor } from "@/lib/gb-constructor/transport";
import { getPrintZones, printIssue } from "@/lib/gb-constructor/print-area";
import { getPanelSwipeAction } from "@/lib/gb-constructor/utils/interaction";
import { COLLAPSED_PANEL_BASE_HEIGHT, ROTATE_CONTROLS_HEIGHT, ROTATE_PANEL_GAP } from "@/lib/gb-constructor/constants";
import type {
    ConstructorDraftState, HardwareCategory,
    HardwareVariant, ModelView, PlacedHardware, PlacedItemsByView, TextDecoration, UploadedImage,
} from "@/lib/gb-constructor/types";
import {
    buildConstructorCustomization, getHardwareSizePx, getCustomDecorationsFromCustomization,
    getHardwareScaleLimits, getPlacedItemsFromCustomization, readUploadedImage, resolveConstructorGeometry,
} from "@/lib/gb-constructor/utils/constructor";
import { constructorSelectionStock } from "@/lib/gb-constructor/selection";
import { DEFAULT_TEXT_DECORATION } from "@/lib/gb-constructor/utils/textDecoration";

export type PartnerConstructorOptions = {
    restored?: SavedConstructor;
    guestDraft?: { draft: ConstructorDraftState; productId: number; name: string; requestId: string };
    guest: boolean;
    focusText?: string;
    productId: number;
    toHome?: boolean;
    skipInstruction?: boolean;
};

export const useConstructorPageController = ({ restored, guestDraft, guest: initialGuest, focusText, productId, toHome = false, skipInstruction = false }: PartnerConstructorOptions) => {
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
    const [comment, setComment] = useState(initialDraft?.customization.comment ?? "");
    const [customDecorations, setCustomDecorations] = useState<HardwareVariant[]>(() =>
        getCustomDecorationsFromCustomization(initialDraft?.customization,
            resolveConstructorGeometry(constructorProduct(productId) ?? null, initialDraft?.customization.selectedSize ?? "", initialDraft).pixelsPerCm),
    );
    const [isTextEditorOpen, setIsTextEditorOpen] = useState(focusText !== undefined);
    const [textRail, setTextRail] = useState(focusText !== undefined);
    const [textPreset, setTextPreset] = useState<TextDecoration>({ ...DEFAULT_TEXT_DECORATION, content: focusText ?? "" });
    const [editingTextUid, setEditingTextUid] = useState<string | null>(null);
    const [areDecorationCaptionsVisible, setAreDecorationCaptionsVisible] = useState(Boolean(initialDraft?.customization.decorations.length));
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
    const { confirmExit: isExitPopupOpen, setConfirmExit: setIsExitPopupOpen, leave } = useConstructorExit(
        initialGuest, loginDraft ? () => setLoginDraft(null) : undefined,
    );
    const [isInstructionMounted, setIsInstructionMounted] = useState(!skipInstruction && !initialDraft && focusText === undefined);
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
    const {
        product, selectedSize, selectedColor, selectionAvailable, selectedFit,
        isSizeModalOpen, setIsSizeModalOpen, handleSaveFit: saveProductFit,
    } = useConstructorProduct(productId, initialDraft);
    const instructionPortalTarget = useConstructorPageEnvironment(isInstructionMounted || isSizeModalOpen || isExitPopupOpen || loginDraft !== null);

    const handleSaveFit = (fit: NonNullable<typeof selectedFit>, color: string | null) => {
        if (constructorSelectionStock(product, { size: fit.selectedSize, color }) <= 0) return;
        if (fit.selectedSize !== selectedSize || color !== selectedColor) {
            setRestoredDraftModelImages(null);
        }
        saveProductFit(fit, color);
    };

    useEffect(() => {
        decorationsScrollerRef.current?.scrollTo({ left: 0 });
    }, [isPanelExpanded, selectedCategory, textRail]);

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
        restoredDraft: initialDraft,
        selectedFit,
    });

    const toggleModelView = () => {
        setModelView((current) => (current === "front" ? "back" : "front"));
        setSelectedItemUid(null);
    };

    const handleCanvasInteraction = () => {
        if (!textRail) setAreDecorationCaptionsVisible(false);
    };

    const revealDecorationCaptionsFromScroll = () => {
        if (isPanelExpanded || areDecorationCaptionsVisible || captionsRevealTimerRef.current) return;

        captionsRevealTimerRef.current = window.setTimeout(() => {
            setAreDecorationCaptionsVisible(true);
            captionsRevealTimerRef.current = null;
        }, 120);
    };

    const collapsedPanelHeight = areDecorationCaptionsVisible || textRail ? 202 : 178;
    const expandedPanelHeight = 500;
    const panelHeight = isPanelExpanded ? expandedPanelHeight : collapsedPanelHeight;
    const panelBottom = "var(--constructor-panel-bottom, 5px)";
    const canvasBottomInset = sidePanel ? ROTATE_CONTROLS_HEIGHT + 10
        : COLLAPSED_PANEL_BASE_HEIGHT + ROTATE_PANEL_GAP + ROTATE_CONTROLS_HEIGHT;

    const zones = getPrintZones(modelBounds, modelView);
    const fitScale = (hardware: HardwareVariant) => {
        const { width, height } = getHardwareSizePx(hardware);
        // Keep a 1% margin on each side inside the server's printable rectangle.
        const margin = Math.min(modelBounds.width, modelBounds.height) * 0.02;
        return Math.min((zones[0].width - margin) / width, (zones[0].height - margin) / height);
    };
    const handleAddHardware = (variantId: string, newHardware?: HardwareVariant) => {
        const hardware = newHardware || hardwareMap[variantId];
        if (!hardware) return;
        setAreDecorationCaptionsVisible(true);
        setIsPanelExpanded(false);
        setIsCustomizationDetailsOpen(false);
        // Work in garment coordinates even when the canvas has been zoomed or panned.
        // On the front use the less crowded side of the zip first.
        const occupancy = zones.map(zone => placedItems.filter(({ x, y }) =>
            x >= zone.x && x <= zone.x + zone.width && y >= zone.y && y <= zone.y + zone.height
        ).length);
        const index = occupancy.indexOf(Math.min(...occupancy));
        const zone = zones[index];
        const scale = Math.min(1, fitScale(hardware));
        const available = zone.height - getHardwareSizePx(hardware).height * scale;
        const offset = Math.min(available * .38, 40) * [0, 1, -1, .5, -.5][occupancy[index] % 5];
        const newItemUid = `item_${++nextItemIdRef.current}`;
        setPlacedItemsByView((prev) => ({
            ...prev,
            [modelView]: [...prev[modelView], {
                uid: newItemUid,
                variantId,
                x: zone.x + zone.width / 2,
                y: zone.y + zone.height / 2 + offset,
                scale,
                rotation: 0,
            }],
        }));
        setSelectedItemUid(newItemUid);
    };

    const selectedTextItem = placedItems.find((item) => item.uid === selectedItemUid && hardwareMap[item.variantId]?.text);
    const editingTextItem = placedItems.find((item) => item.uid === editingTextUid);
    const openTextEditor = (uid: string | null = null, fontId: TextDecoration["fontId"] = "manrope", editable = false) => {
        setIsInstructionMounted(false);
        setTextPreset({
            ...DEFAULT_TEXT_DECORATION, fontId,
            ...(editable ? { editable: true, maxLength: 12, content: "Имя" } : {}),
        });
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
                              scale: Math.min(item.scale, fitScale(variant)),
                          }
                        : item,
                ),
            }));
        } else {
            handleAddHardware(variant.id, variant);
        }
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
            const nextDecorations = uploadedImages.map(({ src, width, height, originalId }, index): HardwareVariant => {
                const longSide = Math.max(width, height) || 1;
                const previewLongSide = 72;
                const defaultWidth = Math.max(24, Math.round((width / longSide) * previewLongSide));
                const defaultHeight = Math.max(24, Math.round((height / longSide) * previewLongSide));
                nextCustomDecorationIdRef.current += 1;

                return {
                    id: `custom_${nextCustomDecorationIdRef.current}`,
                    categoryId: selectedCategory,
                    name: String(customDecorations.length + index + 1).padStart(3, "0"),
                    originalId,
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

    const pendingK52Scratch=useRef<string | undefined>(undefined);

    const persistDraft = async (input: ConstructorSave) => {
        if (savePending.current) return;
        savePending.current = true;
        setSaving(true);
        setSaveNotice(null);
        const scratchKey=input.draft.customization.k52 ? pendingK52Scratch.current : undefined;
        try {
            const result = await saveConstructor(input);
            setItem(result.item);
            setRevision(result.revision);
            setSaveNotice("Черновик сохранён.");
            discardGuestConstructor(input.requestId);
            if(scratchKey) writeK52Scratch(scratchKey,undefined);
            pendingK52Scratch.current=undefined;
            setIsInstructionMounted(false);
            pendingRequest.current = null;
            leave(routes.partnerItem(result.item.id));
        } catch (error) {
            setSaveNotice(errorMessage(error));
        } finally {
            savePending.current = false;
            setSaving(false);
        }
    };

    const handleSaveDraft = async (k52?: K52Selection, scratchKey?:string) => {
        if (!selectedModel || !product || !selectionAvailable || savePending.current || loginDraft) return;
        const customization = getConstructorCustomization();
        if (!customization) return;
        const payload = {
            itemId: item?.id,
            previousRevision: revision,
            productId: product.id,
            name: item?.name ?? guestDraft?.name ?? product.title,
            status: "draft",
            draft: { activeView: modelView, canvasPixelSize: geometry.canvasPixelSize, modelBounds, customization: { ...customization, k52: k52 ?? initialDraft?.customization.k52 } },
        };
        const fingerprint = JSON.stringify(payload);
        if (pendingRequest.current?.fingerprint !== fingerprint) {
            pendingRequest.current = { fingerprint, id: guestDraft && !item ? guestDraft.requestId : clientId() };
        }
        const parsed = constructorSaveSchema.safeParse({ ...payload, requestId: pendingRequest.current.id });
        if (!parsed.success) {
            setSaveNotice("Проверьте размер, цвет и изображения макета перед сохранением.");
            return;
        }

        pendingK52Scratch.current=k52 ? scratchKey : undefined;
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
        setIsPanelExpanded(true);
        setAreDecorationCaptionsVisible(true);
    };

    const leaveEditor = () => {
        const stagedId = pendingRequest.current?.id ?? guestDraft?.requestId;
        if (guest && stagedId) discardGuestConstructor(stagedId);
        leave(toHome ? routes.home : routes.partner);
    };

    const rotateBottom = sidePanel ? panelBottom : `calc(var(--constructor-panel-bottom, 5px) + ${panelHeight + ROTATE_PANEL_GAP}px)`;
    const decorationViewportHeight = isPanelExpanded ? 205 : areDecorationCaptionsVisible || textRail ? 84 : 66;
    const resetConstructorViewportAfterKeyboard = () => {
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        window.scrollTo(0, 0);
    };

    const customization = selectedItemUid ? getConstructorCustomization() : null;
    const placementWarning = customization && printIssue({
        activeView: modelView, canvasPixelSize: geometry.canvasPixelSize, modelBounds,
        customization: { ...customization, decorations: customization.decorations.filter(entry => entry.uid === selectedItemUid) },
    });
    return {
        item,
        textRail,
        setTextRail,
        zones,
        placementWarning,
        pixelsPerCm: geometry.pixelsPerCm,
        toHome,
        guest,
        initialK52: initialDraft?.customization.k52,
        comment, setComment,
        hasExistingDraft:Boolean(initialDraft || item),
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
        editingText: editingTextItem ? hardwareMap[editingTextItem.variantId]?.text : textPreset,
        isEditingText: Boolean(editingTextItem),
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
        resetConstructorViewportAfterKeyboard,
        totalPrice,
        pricing,
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
    };
};

export type ConstructorPageController = ReturnType<typeof useConstructorPageController>;
