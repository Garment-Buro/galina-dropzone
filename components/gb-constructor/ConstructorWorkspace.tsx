"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { ConstructorExitPopup } from "@/components/gb-constructor/ConstructorFlowPopup";
import { CircleHelp, Pencil, Ruler } from "lucide-react";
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
import { constructorSizeOptions, selectConstructorSize } from "@/lib/gb-constructor/selection";
import { createDefaultFit, getProductDimensions, formatCm } from "@/lib/gb-constructor/utils/constructor";
import type { ConstructorPageController } from "@/hooks/gb-constructor/useConstructorPageController";
import { AppIcon } from '@/components/gb-constructor/AppIcon';
import { Button } from '@/components/ui/button';
import PatternWorkspace from './PatternWorkspace';
import styles from './ConstructorWorkspace.module.css';

export const ConstructorWorkspace = ({ controller, k52Preview, k52ChooseBase, k52OrderEnabled, k52QaPrintEnabled, k52QaPngEnabled }: { controller: ConstructorPageController; k52Preview?: "open" | "available" | "technical"; k52ChooseBase?: boolean; k52OrderEnabled?: boolean; k52QaPrintEnabled?: boolean; k52QaPngEnabled?: boolean }) => {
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
        resetConstructorViewportAfterKeyboard,
        totalPrice,
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
        item, saving, guest, saveNotice,
    } = controller;
    const [baseSelected,setBaseSelected]=useState(!k52ChooseBase);
    const [measure, setMeasure] = useState(false);
    const [patterns, setPatterns] = useState(k52Preview === "open" || k52Preview === "technical");
    const [hasOpenedPatterns, setHasOpenedPatterns] = useState(patterns);
    const patternToggle = useRef<HTMLButtonElement>(null);
    const [tourIndex, setTourIndex] = useState(0);
    const categories = useRef<HTMLDivElement>(null);
    const tourTarget = isInstructionMounted ? constructorSteps[tourIndex].target : null;
    const showFonts = tourTarget ? ["fonts", "customer"].includes(tourTarget) : controller.textRail;
    const details = measure ? placedItemDetails.find(({ item }) => item.uid === selectedItemUid) : undefined;
    const fontCards = <TextOptionCards onAdd={(fontId, editable) => controller.openTextEditor(null, fontId, editable)} />;
    useLayoutEffect(() => {
        if (tourTarget && categories.current) categories.current.scrollLeft = 0;
        if (decorationsScrollerRef.current) decorationsScrollerRef.current.scrollLeft = 0;
    }, [decorationsScrollerRef, showFonts, tourTarget]);

    const showDetails = isPanelExpanded && isCustomizationDetailsOpen;
    const experimentalPatterns = patterns && Boolean(k52Preview);
    const closePatterns = () => {
        setPatterns(false);
        requestAnimationFrame(() => patternToggle.current?.focus({ preventScroll: true }));
    };
    const industrial = experimentalPatterns && k52Preview !== "technical";
    const fit = selectedFit ?? createDefaultFit(selectedSize, getProductDimensions(product, selectedSize, controller.selectedColor));
    const [sizeRequest, setSizeRequest] = useState<{ size: string }>();
    function pickSize(size: string) {
        const { color } = selectConstructorSize(product, size, controller.selectedColor);
        handleSaveFit({ ...createDefaultFit(size, getProductDimensions(product, size, color)), sleeveMode: fit.sleeveMode }, color);
        setSizeRequest({ size });
    }
    const initialized = useRef(false);
    useLayoutEffect(() => {
        if (initialized.current || !industrial || !product) return;
        initialized.current = true;
        if (!controller.hasExistingDraft && !controller.initialK52 && !item &&
            constructorSizeOptions(product).some(option => option.size === "M" && option.stock > 0)) pickSize("M");
    }, [industrial, product]);
    const price = (amount?: number) => controller.pricing.quote && amount !== undefined ? formatMoney(amount) : "…";

    return (
        <>
        <div
            inert={saving}
            data-gb-constructor
            data-side-panel={controller.sidePanel || undefined}
            data-patterns={patterns || undefined}
            className={styles.workspace}
        >
            <div className={`${styles.screen} constructorVisibleViewport`}>

                <ConstructorHeader
                    toHome={controller.toHome}
                    onBack={patterns && k52Preview === "available" ? closePatterns : undefined}
                    sizes={industrial ? constructorSizeOptions(product) : undefined} sizeDisabled={industrial&&!baseSelected}
                    onPickSize={pickSize}
                    sizeLabel={industrial ? selectedSize : experimentalPatterns ? "К52" : selectedSize ? `Размер: ${selectedSize}` : "Цвет/Размер"}
                    onSizeClick={experimentalPatterns ? undefined : () => {
                        setIsInstructionMounted(false);
                        setIsSizeModalOpen(true);
                    }}
                    onLogoClick={() => {
                        setIsInstructionMounted(false);
                        setIsExitPopupOpen(true);
                    }}
                />

                <div hidden={patterns} className={styles.partnerNotice} aria-live="polite">
                    {saving ? "Сохраняем черновик…" : saveNotice ?? (controller.placementWarning
                        ? <span className={styles.warning}>Переместите элемент в зону нанесения</span>
                        : details ? `${formatCm(details.widthCm)} × ${formatCm(details.heightCm)}`
                        : item ? "Открыт черновик." : "Вещь ещё не сохранена в аккаунте.")}
                </div>

                <main
                    className={styles.stage}
                    hidden={patterns}
                    onPointerDownCapture={handleMainPointerDownCapture}
                >
                <div className={styles.canvasLayer}>
                    <KonvaCanvas
                        selectedModel={selectedModel}
                        activeImageSrc={displayActiveImageSrc || undefined}
                        modelBounds={modelBounds}
                        canvasPixelSize={canvasPixelSize}
                        bottomInset={canvasBottomInset}
                        placedItems={placedItems}
                        hardwareMap={hardwareMap}
                        selectedHardwareUid={selectedItemUid}
                        onSelectHardware={setSelectedItemUid}
                        onUpdateItem={handleUpdateItem}
                        onRemoveHardware={handleRemoveHardware}
                        onCanvasInteraction={handleCanvasInteraction}
                        zones={selectedItemUid || measure || tourTarget === "canvas" ? controller.zones : undefined}
                        placementWarning={Boolean(controller.placementWarning)}
                        rulerSettings={measure && !isPanelExpanded ? { pixelsPerCm: controller.pixelsPerCm, bottom: rotateBottom } : undefined}
                        getHardwareScaleLimits={getHardwareScaleLimits}
                    />
                    <div className={styles.tourCanvas} style={{ bottom: `calc(${rotateBottom} + 52px)` }}>
                        <div data-tour="canvas" />
                    </div>
                </div>

                <button
                    type="button"
                    aria-label="Назад"
                    onClick={() => setIsExitPopupOpen(true)}
                    className={`${styles.exitButton} ${styles.canvasButton}`}
                >
                    <AppIcon name="arrow-left" width={16.8} height={16.8} strokeWidth={1} className={styles.exitIcon} />
                </button>

                {!isPanelExpanded && <div className={styles.tools}>
                    {controller.selectedTextItem && (
                        <button type="button" onClick={() => controller.openTextEditor(controller.selectedTextItem!.uid)}
                            aria-label="Изменить текст" title="Изменить текст" className={styles.canvasButton}>
                            <Pencil size={17} />
                        </button>
                    )}
                    <button type="button" className={styles.canvasButton} data-tour="measure" aria-label="Рулетка"
                        title={measure ? "Скрыть линейки" : "Рулетка"} aria-pressed={measure} onClick={() => setMeasure(value => !value)}>
                        <Ruler size={19} />
                    </button>
                    <button type="button" className={styles.canvasButton} aria-label="Инструкция конструктора"
                        title="Инструкция конструктора" onClick={() => {
                            setSelectedCategory("prints");
                            setTourIndex(0);
                            setIsInstructionMounted(true);
                        }}>
                        <CircleHelp size={19} />
                    </button>
                </div>}

                {!isPanelExpanded && (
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
                    <div
                        data-tour-rail
                        ref={panelRef}
                        onPointerDownCapture={handlePanelSwipePointerDown}
                        className={styles.panel}
                        style={{ height: panelHeight }}
                    >
                        <button
                            type="button"
                            data-panel-handle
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

                        <div className={styles.categoryBar}>
                        <div ref={categories} className={`${styles.categories} scrollbar-hide`}>
                            <div className={styles.categoryList}>
                                <button type="button" onClick={() => controller.setTextRail(true)} aria-pressed={showFonts}
                                    className={`${styles.category} ${showFonts ? styles.categoryActive : styles.categoryInactive}`}>
                                    Текст
                                </button>
                                {CONSTRUCTOR_CATEGORIES.map((cat) => (
                                    <button
                                        key={cat.id}
                                        type="button"
                                        aria-pressed={!showFonts && selectedCategory === cat.id}
                                        onClick={() => { controller.setTextRail(false); setSelectedCategory(cat.id); }}
                                        className={`${styles.category} ${
                                            !showFonts && selectedCategory === cat.id ? styles.categoryActive : styles.categoryInactive
                                        }`}
                                    >
                                        {cat.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {product?.id === 6 && <Button variant="outline" size="sm" className={styles.patternToggle}
                            aria-controls={hasOpenedPatterns ? "constructor-patterns" : undefined}
                            ref={patternToggle} onClick={() => {
                                setIsInstructionMounted(false);
                                setHasOpenedPatterns(true);
                                setPatterns(true);
                            }}>
                            <Ruler size={14} /> Лекала
                        </Button>}
                        </div>

                        <div className={styles.categoryDivider} />
                        {!showFonts && !canUploadCustomDecoration && currentVariants.length === 0 && <p className={styles.emptyCategory}>В этой категории пока нет доступных украшений.</p>}

                        <input
                            ref={uploadInputRef}
                            type="file"
                            accept={CONSTRUCTOR_IMAGE_ACCEPT}
                            multiple
                            onChange={handleUploadDecoration}
                            className={styles.fileInput}
                        />

                        {!isPanelExpanded ? (
                            <div
                                data-tour={showFonts ? "fonts" : "prints"}
                                className={styles.decorations}
                                style={{ maxHeight: showFonts ? 84 : decorationViewportHeight }}
                            >
                                <div
                                    ref={decorationsScrollerRef}
                                    data-decoration-scroller
                                    className={`${styles.decorationRow} scrollbar-hide`}
                                    onScroll={revealDecorationCaptionsFromScroll}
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
                                disabled={!product || saving || !controller.selectionAvailable} aria-haspopup={guest ? "dialog" : undefined} className={styles.secondaryAction}>
                                СОХРАНИТЬ ЧЕРНОВИК
                            </button>
                            {!isPanelExpanded && <>
                                <span className={styles.actionsDivider} />
                                <button type="button" onClick={handlePanelPrimaryAction}
                                    disabled={saving} className={styles.primaryAction}>
                                    ДАЛЕЕ
                                </button>
                            </>}
                        </div>
                    </div>
                </section>

                </main>

                {patterns && saving === false && saveNotice && k52OrderEnabled && (
                    <p className={styles.partnerNotice} role="status">{saveNotice}</p>
                )}
                {hasOpenedPatterns && <PatternWorkspace active={patterns} baseSelected={baseSelected} onChooseBase={()=>setBaseSelected(true)} sizePreview={k52Preview === "technical" ? "open" : k52Preview}
                    catalog={k52Preview && k52Preview !== "technical" ? { category: selectedCategory, variants: currentVariants,
                        onCategory: setSelectedCategory, price: getDecorationPanelPrice, canUpload: canUploadCustomDecoration,
                        productName: product?.title ?? "", basePrice: product?.price ?? null, pixelsPerCm: controller.pixelsPerCm,
                        comment: controller.comment, onComment: controller.setComment,
                        sizes: constructorSizeOptions(product), pickSize, sizeRequest,
                        fit, onFit: next => handleSaveFit(next, controller.selectedColor) } : undefined}
                    onSaveSample={k52OrderEnabled ? handleSaveDraft : undefined}
                    savingSample={saving || !controller.selectionAvailable} lockDimensions={saving || controller.signInOpen}
                    initialK52={controller.initialK52} allowQaPrint={k52QaPrintEnabled} allowQaPng={k52QaPngEnabled}
                    scratchScope={k52Preview!=="available" && k52QaPrintEnabled && !controller.hasExistingDraft && !item
                        ? `qa:${controller.toHome ? "home" : "partner"}:new:6` : undefined} onClose={closePatterns} />}

                {isInstructionMounted && !isSizeModalOpen && !isExitPopupOpen && instructionPortalTarget && createPortal(
                    <ConstructorInstructionOverlay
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
                {controller.isTextEditorOpen && createPortal(
                    <TextDecorationEditor
                        initialValue={controller.editingText}
                        editing={controller.isEditingText}
                        onClose={() => { controller.setIsTextEditorOpen(false); resetConstructorViewportAfterKeyboard(); }}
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
