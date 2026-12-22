"use client";

import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { ConstructorExitPopup } from "@/components/gb-constructor/ConstructorFlowPopup";
import { Grid3x3, Pencil } from "lucide-react";
import { BaseOptions, EmptyStage } from "./BaseOptions";
import { ModelPickerPanel } from "./ModelPicker";
import { PublicationPanel } from "./PublicationPanel";
import { ConstructorHeader } from "./ConstructorHeader";
import { formatMoney } from "@/lib/utils";
import { ConstructorInstructionOverlay, constructorSteps, storefrontSteps } from "./ConstructorInstructionOverlay";
import { KonvaCanvas } from "@/components/gb-constructor/KonvaCanvas";
import { DecorationOptionCard, FontCards, TextActions, TextColorCard, UploadDecorationCard } from "@/components/gb-constructor/DecorationOptionCard";
import { RotateModelIcon } from "@/components/gb-constructor/RotateModelIcon";
import { SizeFitModal } from "@/components/gb-constructor/SizeFitModal";
import { TextDecorationEditor } from "@/components/gb-constructor/TextDecorationEditor";
import { CONSTRUCTOR_CATEGORIES } from "@/lib/gb-constructor/config/categories";
import { CONSTRUCTOR_IMAGE_ACCEPT } from "@/lib/gb-constructor/imageInput";
import { formatCm } from "@/lib/gb-constructor/utils/constructor";
import type { ConstructorPageController } from "@/hooks/gb-constructor/useConstructorPageController";
import { AppIcon } from '@/components/gb-constructor/AppIcon';
import styles from './ConstructorWorkspace.module.css';

export const ConstructorWorkspace = ({ controller }: { controller: ConstructorPageController }) => {
    const saveTrigger = useRef<HTMLButtonElement>(null);
    const {
        selectedSize,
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
        canvasPixelSize,
        canvasBottomInset,
        placedItems,
        hardwareMap,
        selectedItemUid,
        selectHardware,
        handleUpdateItem,
        handleRemoveHardware,
        handleCanvasInteraction,
        getHardwareScaleLimits,
        isPanelExpanded,
        setIsPanelExpanded,
        modelView,
        rotateBottom,
        toggleModelView,
        panelBottom,
        panelRef,
        handlePanelSwipePointerDown,
        panelHeight,
        handlePanelClickCapture,
        setIsCustomizationDetailsOpen,
        selectedCategory,
        setSelectedCategory,
        uploadInputRef,
        handleUploadDecoration,
        decorationViewportHeight,
        decorationsScrollerRef,
        captionEvents,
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
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
        item, saving, guest, saveNotice, saved, publication,
    } = controller;
    const { rail, choosingBase, openBasePicker } = controller;
    const choosingModel = rail === "model";
    const [measure, setMeasure] = useState(false);
    const [tourIndex, setTourIndex] = useState(0);
    const categories = useRef<HTMLDivElement>(null);
    const steps = controller.toHome ? storefrontSteps : constructorSteps;
    const tourTarget = isInstructionMounted ? (product ? steps[tourIndex].target : "base") : null;
    const overlay = isExitPopupOpen ? "exit" : isSizeModalOpen ? "size" : controller.editingText ? "text"
        : controller.signInOpen ? "login" : isInstructionMounted ? "guide" : undefined;
    const themeColor = useRef<HTMLMetaElement>(null);
    useLayoutEffect(() => {
        // Keep one theme throughout the editor. Removing it between dialogs
        // lets the browser fall back to the texture behind the white header.
        const theme = document.createElement("meta");
        theme.name = "theme-color";
        themeColor.current = theme;
        document.head.append(theme);
        return () => {
            theme.remove();
            themeColor.current = null;
        };
    }, []);
    useLayoutEffect(() => {
        const dim = overlay ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-dim")) || 0 : 0;
        const channel = Math.round(255 * (1 - dim / 100));
        themeColor.current!.content = `rgb(${channel}, ${channel}, ${channel})`;
    }, [overlay]);
    const [settlingBase, setSettlingBase] = useState(false);
    useLayoutEffect(() => {
        if (isPanelExpanded) setSettlingBase(false);
    }, [isPanelExpanded]);
    useLayoutEffect(() => {
        if (overlay || publication) return;
        // Focusing a dialog field can scroll the document into the extra
        // texture. Safari may finish retracting the keyboard after dismissal.
        const viewport = window.visualViewport;
        const restore = () => {
            if (viewport && viewport.scale !== 1) return;
            if (window.scrollY) window.scrollTo(0, 0);
            if (document.body.scrollTop) document.body.scrollTop = 0;
        };
        restore();
        viewport?.addEventListener("resize", restore);
        return () => viewport?.removeEventListener("resize", restore);
    }, [overlay, publication]);
    useLayoutEffect(() => {
        if (!choosingBase || overlay) return;
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape" && !event.defaultPrevented) setIsPanelExpanded(false);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [choosingBase, overlay, setIsPanelExpanded]);
    const showFonts = tourTarget ? ["fonts", "customer"].includes(tourTarget) : controller.rail === "text";
    const showBase = tourTarget ? tourTarget === "base" : rail === "base" || choosingBase;
    const gridVisible = measure && !publication && !isPanelExpanded;
    const details = gridVisible ? placedItemDetails.find(({ item }) => item.uid === selectedItemUid) : undefined;
    const notice = controller.uploadingPhotos ? "Загружаем фото…" : saving ? "Сохраняем черновик…" : saveNotice ?? (saved
        ? "Черновик сохранён."
        : product && !controller.sizeConfirmed ? "Выберите размер"
        : product && !controller.selectionAvailable ? "Выберите доступную основу, ткань и размер."
        : item ? "Есть несохранённые изменения." : null);
    const activeText = showFonts && !tourTarget ? controller.selectedText : undefined;
    const showDecorations = !showBase && !showFonts;
    const showVariants = showBase && (rail === "material" || rail === "color");
    const expandableCards = showDecorations || showVariants;
    const expandedDecorations = isPanelExpanded && expandableCards;
    const captionsVisible = isPanelExpanded || areDecorationCaptionsVisible;
    const pinnedAction = activeText ? (
        <TextColorCard color={activeText.color} captionsVisible={captionsVisible}
            onChange={color => controller.styleText({ color })} />
    ) : showDecorations && canUploadCustomDecoration ? (
        <div className={styles.uploadSlot} inert={expandedDecorations} aria-hidden={expandedDecorations}>
            <UploadDecorationCard
                captionsVisible={captionsVisible} onUpload={() => uploadInputRef.current?.click()} />
        </div>
    ) : null;
    useLayoutEffect(() => {
        if ((tourTarget || showFonts) && categories.current) categories.current.scrollLeft = 0;
        if (decorationsScrollerRef.current) decorationsScrollerRef.current.scrollLeft = 0;
    }, [decorationsScrollerRef, showFonts, tourTarget]);

    const showDetails = isPanelExpanded && isCustomizationDetailsOpen;
    const price = (amount?: number) => controller.pricing.quote && amount !== undefined ? formatMoney(amount) : "…";

    return (
        <>
        <div
            inert={saving || controller.renderingText}
            data-gb-constructor
            data-overlay={overlay}
            data-settling-base={settlingBase && !isPanelExpanded || undefined}
            data-side-panel={controller.sidePanel || undefined}
            className={styles.workspace}
        >
            <div className={styles.topSurface} data-slot="constructor-top-surface" aria-hidden="true" />
            <div className={`${styles.screen} constructorVisibleViewport`}>

                <div inert={publication}>
                <ConstructorHeader
                    toHome={controller.toHome}
                    sizeLabel={product ? (controller.sizeConfirmed ? `Размер: ${selectedSize}` : "Размер: —") : undefined}
                    onHelpClick={() => {
                        setIsPanelExpanded(false);
                        setSelectedCategory("prints");
                        setTourIndex(0);
                        setIsInstructionMounted(true);
                    }}
                    onSizeClick={() => {
                        setIsInstructionMounted(false);
                        setIsSizeModalOpen(true);
                    }}
                    onLogoClick={() => {
                        setIsInstructionMounted(false);
                        controller.requestExit();
                    }}
                />

                </div>
                <div className={styles.partnerNotice} role="status" hidden={publication && !saveNotice && !saving}>
                    {notice}
                    {saved && !saving && !saveNotice && !publication && (
                        <button type="button" onClick={controller.openSavedItem}>К карточке</button>
                    )}
                </div>

                <main
                    className={styles.stage}
                    onPointerDownCapture={handleMainPointerDownCapture}
                >
                <div className={styles.canvasLayer} inert={publication}>
                    {!product ? !choosingModel && <EmptyStage open={openBasePicker} /> : <KonvaCanvas
                        key={publication ? "preview" : "edit"}
                        selectedModel={selectedModel}
                        activeImageSrc={displayActiveImageSrc || undefined}
                        modelBounds={modelBounds}
                        canvasPixelSize={canvasPixelSize}
                        bottomInset={publication && !controller.sidePanel ? 422 : canvasBottomInset}
                        placedItems={placedItems}
                        hardwareMap={hardwareMap}
                        selectedHardwareUid={publication ? null : selectedItemUid}
                        onSelectHardware={selectHardware}
                        onEditText={controller.openTextEditor}
                        onUpdateItem={handleUpdateItem}
                        onRemoveHardware={handleRemoveHardware}
                        onCanvasInteraction={handleCanvasInteraction}
                        gridSettings={gridVisible ? { pixelsPerCm: controller.pixelsPerCm, bottom: rotateBottom } : undefined}
                        getHardwareScaleLimits={getHardwareScaleLimits}
                    />}
                    {details && (
                        <div className={styles.dimensions} role="status" aria-label="Размер выбранного элемента">
                            {formatCm(details.widthCm)} × {formatCm(details.heightCm)}
                        </div>
                    )}
                    <div className={styles.tourCanvas} style={{ bottom: `calc(${rotateBottom} + 52px)` }}>
                        <div data-tour="canvas" />
                    </div>
                </div>

                <button
                    type="button"
                    aria-label="Назад"
                    onClick={publication ? controller.closePublication : controller.requestExit}
                    hidden={publication}
                    className={`${styles.exitButton} ${styles.canvasButton}`}
                >
                    <AppIcon name="arrow-left" width={16.8} height={16.8} strokeWidth={1} className={styles.exitIcon} />
                </button>

                {product && !publication && !isPanelExpanded && <div className={styles.tools}>
                    {controller.selectedTextItem && (
                        <button type="button" onClick={() => controller.openTextEditor(controller.selectedTextItem!.uid)}
                            aria-label="Изменить текст" title="Изменить текст" className={`${styles.canvasButton} ${styles.editText}`}>
                            <Pencil size={17} />
                        </button>
                    )}
                    <button type="button" className={styles.canvasButton} data-tour="measure" aria-label="Сетка"
                        title={measure ? "Скрыть сетку" : "Показать сетку"} aria-pressed={measure} onClick={() => setMeasure(value => !value)}>
                        <Grid3x3 size={19} />
                    </button>
                </div>}

                {product && !publication && !isPanelExpanded && (
                    <div
                        className={styles.rotateControls}
                        data-tour="side"
                        style={{ bottom: rotateBottom }}
                    >
                        <button
                            type="button"
                            onClick={toggleModelView}
                            className={`${styles.rotateButton} ${styles.canvasButton}`}
                            aria-label="Повернуть изделие влево"
                        >
                            <RotateModelIcon direction="left" />
                        </button>

                        <div className={styles.rotateLabel}>
                            <span>{modelView === "front" ? "Спереди" : "Сзади"}</span>
                        </div>

                        <button
                            type="button"
                            onClick={toggleModelView}
                            className={`${styles.rotateButton} ${styles.canvasButton}`}
                            aria-label="Повернуть изделие вправо"
                        >
                            <RotateModelIcon direction="right" />
                        </button>
                    </div>
                )}

                <section
                    className={styles.panelSection}
                    style={{ bottom: panelBottom }}
                >
                    {publication ? (
                        <div className={styles.panel} style={{ height: 412 }} data-publication>
                            <PublicationPanel controller={controller} saveTrigger={saveTrigger} />
                        </div>
                    ) : <div
                        onTransitionEnd={event => {
                            if (event.target === event.currentTarget && event.propertyName === "height") setSettlingBase(false);
                        }}
                        data-tour-rail
                        data-models={choosingModel || undefined}
                        data-print-panel={expandableCards || undefined}
                        data-variants={showVariants || undefined}
                        data-expanded-decorations={expandedDecorations || undefined}
                        ref={panelRef}
                        onPointerDownCapture={handlePanelSwipePointerDown}
                        onClickCapture={handlePanelClickCapture}
                        className={styles.panel}
                        style={{ "--panel-height": expandedDecorations ? "var(--decoration-panel-height)" : panelHeight + "px" } as CSSProperties}
                    >
                        <button
                            type="button"
                            data-panel-handle
                            disabled={!product && !choosingModel}
                            aria-expanded={isPanelExpanded}
                            aria-label={choosingModel ? "Свернуть панель основ"
                                : isPanelExpanded ? "Свернуть панель украшений" : "Развернуть панель украшений"}
                            onClick={controller.togglePanel}
                            className={styles.panelHandle}
                        >
                            <span className={styles.panelHandleBar} />
                        </button>

                        {choosingModel ? (
                            <ModelPickerPanel catalog={controller.catalog} currentId={product?.id}
                                onSelect={id => {
                                    setSettlingBase(true);
                                    controller.selectBase(id);
                                }} close={() => setIsPanelExpanded(false)} />
                        ) : <div className={styles.panelContent} data-panel-content data-expanded={isPanelExpanded || undefined}>
                        <div ref={categories} className={`${styles.categories} scrollbar-hide`}>
                            <div className={styles.categoryList}>
                                <button type="button" aria-pressed={showBase} onClick={() => controller.setRail("base")}
                                    className={`${styles.category} ${showBase ? styles.categoryActive : styles.categoryInactive}`}>
                                    Заготовка
                                </button>
                                <button type="button" disabled={!product} onClick={() => controller.setRail("text")} aria-pressed={showFonts}
                                    className={`${styles.category} ${showFonts ? styles.categoryActive : styles.categoryInactive}`}>
                                    Текст
                                </button>
                                {CONSTRUCTOR_CATEGORIES.map((cat) => (
                                    <button
                                        key={cat.id}
                                        disabled={!product}
                                        type="button"
                                        aria-pressed={!showBase && !showFonts && selectedCategory === cat.id}
                                        onClick={() => { controller.setRail("decorations"); setSelectedCategory(cat.id); }}
                                        className={`${styles.category} ${
                                            !showBase && !showFonts && selectedCategory === cat.id ? styles.categoryActive : styles.categoryInactive
                                        }`}
                                    >
                                        {cat.name}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className={styles.categoryDivider} />
                        {!showBase && !showFonts && !canUploadCustomDecoration && currentVariants.length === 0 && <p className={styles.emptyCategory}>В этой категории пока нет доступных украшений.</p>}

                        <input
                            ref={uploadInputRef}
                            type="file"
                            accept={CONSTRUCTOR_IMAGE_ACCEPT}
                            multiple
                            onChange={handleUploadDecoration}
                            className={styles.fileInput}
                        />

                        {showBase ? <BaseOptions controller={controller} /> : showFonts && !activeText ? (
                            <TextActions allowCustomerField={!controller.toHome} onAdd={controller.insertText} />
                        ) : (
                            <div
                                data-tour={showDecorations ? "prints" : undefined}
                                className={styles.decorations}
                                data-pinned={pinnedAction ? true : undefined}
                                style={{ maxHeight: showFonts ? decorationViewportHeight : undefined }}
                            >
                                {pinnedAction}
                                <div
                                    key={activeText ? "text" : selectedCategory + (expandedDecorations ? "-expanded" : "")}
                                    ref={decorationsScrollerRef}
                                    data-decoration-scroller
                                    className={`${activeText ? styles.decorationRow : styles.printScroller} scrollbar-hide`}
                                    {...captionEvents}
                                >
                                    {activeText ? (
                                        <FontCards fontId={activeText.fontId} captionsVisible={captionsVisible}
                                            onSelect={fontId => controller.styleText({ fontId })} />
                                    ) : decorationPages.map((page, index) => (
                                        <div key={index} className={styles.printPage}>
                                            {page.map(variant => (
                                                <DecorationOptionCard key={variant.id} decoration={variant}
                                                    priceLabel={getDecorationPanelPrice(variant)}
                                                    captionsVisible={captionsVisible} onSelect={handleAddHardware} />
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className={styles.details} aria-hidden={!isPanelExpanded} inert={!isPanelExpanded}>
                            <div className={styles.detailsSheet}>
                                <div className={`${styles.detailsScroll} scrollbar-hide ${showDetails ? styles.detailsScrollCompact : styles.detailsScrollSpaced}`}>
                                    <div className={styles.detailLine}>
                                        <span className={styles.detailName} title={selectedModel?.name}>{selectedModel?.name || "Основа"}</span>
                                        <span className={styles.detailPrice}>{price(controller.pricing.quote?.basePrice)}</span>
                                    </div>

                                    <button
                                        type="button"
                                        aria-expanded={showDetails}
                                        onClick={() => setIsCustomizationDetailsOpen(!showDetails)}
                                        className={styles.customizationToggle}
                                    >
                                        <span className={styles.customizationLabel}>
                                            Кастомизация · {placedItemDetails.length} шт.
                                            <AppIcon name="chevron-down" viewBox="4 3 16 16"
                                                className={`${styles.customizationChevron} ${showDetails ? styles.chevronFlipped : ""}`} />
                                        </span>
                                        <span>{price(customizationPrice)}</span>
                                    </button>

                                    {showDetails && (
                                        <ul data-details-scroller className={`${styles.customizationList} scrollbar-hide`}>
                                            {placedItemDetails.map(({ item, hardware, widthCm, heightCm, view, price: itemPrice }) => {
                                                const description = [
                                                    hardware?.text?.editable ? `Поле покупателя «${hardware.name}»` : hardware?.name || "Украшение",
                                                    view === "front" ? "Спереди" : "Сзади",
                                                    `${formatCm(widthCm)} × ${formatCm(heightCm)}`,
                                                ].join(" · ");
                                                return (
                                                    <li key={item.uid} className={styles.detailLine}>
                                                        <span className={styles.customizationItem} title={description}>{description}</span>
                                                        <span className={styles.detailPrice}>{price(itemPrice)}</span>
                                                    </li>
                                                );
                                            })}
                                            {!placedItemDetails.length && (
                                                <li className={styles.detailLine}>
                                                    <span>Украшения не добавлены</span>
                                                    <span>{price(0)}</span>
                                                </li>
                                            )}
                                        </ul>
                                    )}

                                </div>
                                <div className={styles.totalDivider} />
                                <div className={styles.total}>
                                    <span>Итого</span>
                                    <span>{price(totalPrice)}</span>
                                </div>
                            </div>
                        </div>

                        <div className={styles.panelActions} data-tour="save">
                            <button ref={saveTrigger} type="button" onClick={() => void handleSaveDraft()}
                                disabled={!product || saving || controller.uploadingPhotos || !controller.sizeConfirmed || !controller.selectionAvailable} aria-haspopup={guest ? "dialog" : undefined}>
                                СОХРАНИТЬ
                            </button>
                            {(!isPanelExpanded || !controller.toHome) && <>
                                <span aria-hidden="true" className={styles.actionsDivider} />
                                <button type="button" onClick={handlePanelPrimaryAction}
                                    disabled={!product || saving || controller.uploadingPhotos || !controller.sizeConfirmed || !controller.selectionAvailable}>
                                    ДАЛЕЕ
                                </button>
                            </>}
                        </div>
                        </div>}
                    </div>}
                </section>

                </main>

                {isInstructionMounted && !isSizeModalOpen && !isExitPopupOpen && instructionPortalTarget && createPortal(
                    <ConstructorInstructionOverlay
                        steps={steps}
                        empty={!product}
                        onChooseBase={() => { setIsInstructionMounted(false); openBasePicker("model"); }}
                        index={tourIndex}
                        onChange={setTourIndex}
                        onDismiss={() => setIsInstructionMounted(false)}
                        onSizeClick={() => { setIsInstructionMounted(false); setIsSizeModalOpen(true); }}
                    />,
                    instructionPortalTarget,
                )}

                {isSizeModalOpen && instructionPortalTarget
                    ? createPortal(
                        <SizeFitModal
                            product={product}
                            sizeConfirmed={controller.sizeConfirmed}
                            selectedSize={selectedSize}
                            selectedColor={controller.selectedColor}
                            selectedFit={selectedFit}
                            productImageSrc={displayActiveImageSrc}
                            onSave={handleSaveFit}
                            onClose={() => setIsSizeModalOpen(false)}
                        />,
                        instructionPortalTarget,
                    )
                    : null}

                <ConstructorExitPopup
                    toHome={controller.toHome}
                    isOpen={isExitPopupOpen}
                    onClose={() => setIsExitPopupOpen(false)}
                    onLeave={controller.leaveEditor}
                    onSave={() => {
                        if (controller.sizeConfirmed) return void handleSaveDraft();
                        setIsExitPopupOpen(false);
                        setIsSizeModalOpen(true);
                    }}
                />
                {controller.editingText && createPortal(
                    <TextDecorationEditor
                        initialValue={controller.editingText}
                        onClose={controller.closeTextEditor}
                        onSave={controller.saveEditedText}
                    />,
                    document.body,
                )}
            </div>
        </div>
        <CustomerSignIn open={controller.signInOpen} trigger={saveTrigger} passwordLoginInNewTab
            onOpenChange={open => { if (!open) controller.dismissSignIn(); }} onAuthenticated={controller.finishSignIn} />
        </>
    );
};
