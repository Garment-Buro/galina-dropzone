"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { ConstructorExitPopup } from "@/components/gb-constructor/ConstructorFlowPopup";
import { Grid3x3, Pencil } from "lucide-react";
import { BaseCards, BasePicker, EmptyStage, type BaseDialog } from "./BaseOptions";
import { PublicationPanel } from "./PublicationPanel";
import { ConstructorHeader } from "./ConstructorHeader";
import { formatMoney } from "@/lib/utils";
import { ConstructorInstructionOverlay, constructorSteps } from "./ConstructorInstructionOverlay";
import { KonvaCanvas } from "@/components/gb-constructor/KonvaCanvas";
import { DecorationOptionCard, TextOptionCards, UploadDecorationCard } from "@/components/gb-constructor/DecorationOptionCard";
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
        setSelectedItemUid,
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
        totalPrice,
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
        item, saving, guest, saveNotice, saved, publication,
    } = controller;
    const [picker, setPicker] = useState<BaseDialog>();
    const [measure, setMeasure] = useState(false);
    const [tourIndex, setTourIndex] = useState(0);
    const categories = useRef<HTMLDivElement>(null);
    const tourTarget = isInstructionMounted ? (product ? constructorSteps[tourIndex].target : "base") : null;
    const overlay = picker ? "picker" : isExitPopupOpen ? "exit" : isSizeModalOpen ? "size" : controller.editingText ? "text"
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
    useLayoutEffect(() => {
        if (overlay) return;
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
    }, [overlay]);
    const showFonts = tourTarget ? ["fonts", "customer"].includes(tourTarget) : controller.rail === "text";
    const showBase = tourTarget ? tourTarget === "base" : controller.rail === "base";
    const details = measure ? placedItemDetails.find(({ item }) => item.uid === selectedItemUid) : undefined;
    const dimensions = details && `${formatCm(details.widthCm)} × ${formatCm(details.heightCm)}`;
    const notice = controller.uploadingPhotos ? "Загружаем фото…" : saving ? "Сохраняем черновик…" : saveNotice ?? (saved
        ? dimensions ? `Сохранено · ${dimensions}` : "Черновик сохранён."
        : dimensions ?? (product && !controller.selectionAvailable ? "Выберите доступную основу, ткань и размер."
            : measure ? "Сетка в сантиметрах от центра" : item ? "Есть несохранённые изменения." : null));
    const fontCards = <TextOptionCards
        variant={isPanelExpanded ? "grid" : "rail"}
        captionsVisible={areDecorationCaptionsVisible}
        onAdd={controller.insertText}
    />;
    useLayoutEffect(() => {
        if (tourTarget && categories.current) categories.current.scrollLeft = 0;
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
            data-side-panel={controller.sidePanel || undefined}
            className={styles.workspace}
        >
            <div className={styles.topSurface} data-slot="constructor-top-surface" aria-hidden="true" />
            <div className={`${styles.screen} constructorVisibleViewport`}>

                <div inert={publication}>
                <ConstructorHeader
                    toHome={controller.toHome}
                    sizeLabel={selectedSize ? `Размер: ${selectedSize}` : undefined}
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
                <div className={styles.partnerNotice} data-grid={measure || undefined} role="status" hidden={publication && !saveNotice && !saving}>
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
                    {!product ? <EmptyStage open={setPicker} /> : <KonvaCanvas
                        key={publication ? "preview" : "edit"}
                        selectedModel={selectedModel}
                        activeImageSrc={displayActiveImageSrc || undefined}
                        modelBounds={modelBounds}
                        canvasPixelSize={canvasPixelSize}
                        bottomInset={publication && !controller.sidePanel ? 360 : canvasBottomInset}
                        placedItems={placedItems}
                        hardwareMap={hardwareMap}
                        selectedHardwareUid={publication ? null : selectedItemUid}
                        onSelectHardware={setSelectedItemUid}
                        onUpdateItem={handleUpdateItem}
                        onRemoveHardware={handleRemoveHardware}
                        onCanvasInteraction={handleCanvasInteraction}
                        gridSettings={measure && !publication && !isPanelExpanded ? { pixelsPerCm: controller.pixelsPerCm, bottom: rotateBottom } : undefined}
                        getHardwareScaleLimits={getHardwareScaleLimits}
                    />}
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
                            aria-label="Изменить текст" title="Изменить текст" className={styles.canvasButton}>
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
                        <div className={styles.panel} style={{ height: 350 }} data-publication>
                            <PublicationPanel controller={controller} saveTrigger={saveTrigger} />
                        </div>
                    ) : <div
                        data-tour-rail
                        ref={panelRef}
                        onPointerDownCapture={product ? handlePanelSwipePointerDown : undefined}
                        className={styles.panel}
                        style={{ height: panelHeight }}
                    >
                        <button
                            type="button"
                            data-panel-handle
                            disabled={!product}
                            aria-expanded={isPanelExpanded}
                            aria-label={isPanelExpanded ? "Свернуть панель украшений" : "Развернуть панель украшений"}
                            onPointerDown={handlePanelHandlePointerDown}
                            onClick={() => {
                                setIsPanelExpanded((value) => !value);
                                setAreDecorationCaptionsVisible(true);
                                if (isPanelExpanded) setIsCustomizationDetailsOpen(false);
                            }}
                            className={styles.panelHandle}
                        >
                            <span className={styles.panelHandleBar} />
                        </button>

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

                        {showBase ? <BaseCards controller={controller} open={setPicker} /> : !isPanelExpanded ? (
                            <div
                                data-tour={showFonts ? "fonts" : "prints"}
                                className={styles.decorations}
                                style={{ maxHeight: decorationViewportHeight }}
                            >
                                <div
                                    key={showFonts ? "text" : selectedCategory}
                                    ref={decorationsScrollerRef}
                                    data-decoration-scroller
                                    className={`${styles.decorationRow} scrollbar-hide`}
                                    onScroll={revealDecorationCaptionsFromScroll}
                                    onPointerMove={event => {
                                        // Short rows can fit without scrolling. A swipe still reveals their captions.
                                        const row = event.currentTarget;
                                        if (event.buttons && row.scrollWidth <= row.clientWidth) revealDecorationCaptionsFromScroll();
                                    }}
                                >
                                    {showFonts && fontCards}
                                    {!showFonts && canUploadCustomDecoration && (
                                        <UploadDecorationCard
                                            variant="rail"
                                            captionsVisible={areDecorationCaptionsVisible}
                                            onUpload={() => uploadInputRef.current?.click()}
                                        />
                                    )}

                                    {!showFonts && currentVariants.map((variant) => (
                                        <DecorationOptionCard
                                            key={variant.id}
                                            decoration={variant}
                                            priceLabel={getDecorationPanelPrice(variant)}
                                            variant="rail"
                                            captionsVisible={areDecorationCaptionsVisible}
                                            onSelect={handleAddHardware}
                                        />
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div ref={decorationsScrollerRef} data-decoration-scroller className={`${styles.decorationPager} scrollbar-hide`}>
                                <div className={styles.decorationPages}>
                                    {(showFonts ? [[]] : decorationPages).map((page, pageIndex) => (
                                        <div
                                            key={pageIndex}
                                            className={styles.decorationPage}
                                        >
                                            <div className={styles.decorationGrid}>
                                                {showFonts && fontCards}
                                                {!showFonts && pageIndex === 0 && canUploadCustomDecoration && (
                                                    <UploadDecorationCard
                                                        variant="grid"
                                                        onUpload={() => uploadInputRef.current?.click()}
                                                    />
                                                )}

                                                {page.map((variant) => (
                                                    <DecorationOptionCard
                                                        key={variant.id}
                                                        decoration={variant}
                                                        priceLabel={getDecorationPanelPrice(variant)}
                                                        variant="grid"
                                                        onSelect={handleAddHardware}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className={styles.details} aria-hidden={!isPanelExpanded} inert={!isPanelExpanded}>
                            <div className={`${styles.detailsSheet} ${isPanelExpanded ? styles.detailsShown : styles.detailsHidden}`}>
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
                                disabled={!product || saving || controller.uploadingPhotos || !controller.selectionAvailable} aria-haspopup={guest ? "dialog" : undefined}>
                                СОХРАНИТЬ
                            </button>
                            {(!isPanelExpanded || !controller.toHome) && <>
                                <span aria-hidden="true" className={styles.actionsDivider} />
                                <button type="button" onClick={handlePanelPrimaryAction}
                                    disabled={!product || saving || controller.uploadingPhotos || !controller.selectionAvailable}>
                                    ДАЛЕЕ
                                </button>
                            </>}
                        </div>
                    </div>}
                </section>

                </main>

                {picker && <BasePicker dialog={picker} controller={controller} close={() => setPicker(undefined)} />}
                {isInstructionMounted && !isSizeModalOpen && !isExitPopupOpen && instructionPortalTarget && createPortal(
                    <ConstructorInstructionOverlay
                        empty={!product}
                        onChooseBase={() => { setIsInstructionMounted(false); setPicker("model"); }}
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
                    onSave={() => void handleSaveDraft()}
                />
                {controller.editingText && createPortal(
                    <TextDecorationEditor
                        initialValue={controller.editingText}
                        onClose={controller.closeTextEditor}
                        onSave={controller.saveTextDecoration}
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
