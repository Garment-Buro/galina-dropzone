"use client";

import { useRef } from "react";
import { createPortal } from "react-dom";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { ConstructorExitPopup } from "@/components/gb-constructor/ConstructorFlowPopup";
import Link from "next/link";
import { ConstructorHeader } from "./ConstructorHeader";
import { constructorCatalog } from "@/lib/gb-constructor/catalog";
import { routes } from "@/lib/contracts";
import { KonvaCanvas } from "@/components/gb-constructor/KonvaCanvas";
import { DecorationOptionCard, UploadDecorationCard } from "@/components/gb-constructor/DecorationOptionCard";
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
        canvasViewportRef,
        getHardwareScaleLimits,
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
        handlePanelPrimaryAction,
        product,
        handleSaveDraft,
        item, name, setName, saving, guest, saveNotice,
    } = controller;

    return (
        <>
        <div
            inert={saving}
            data-gb-constructor
            className={`${styles.workspace} constructorViewport ${styles.viewportBackground}`}
        >
            <div className={`${styles.screen} constructorVisibleViewport`}>

                <ConstructorHeader
                    sizeLabel={selectedSize ? `Размер: ${selectedSize}` : "Цвет/Размер"}
                    onSizeClick={() => {
                        setIsInstructionMounted(false);
                        setIsSizeModalOpen(true);
                    }}
                    showInstruction={isInstructionMounted && !isSizeModalOpen && !isExitPopupOpen}
                    portalTarget={instructionPortalTarget}
                    onDismissInstruction={() => setIsInstructionMounted(false)}
                    onLogoClick={() => {
                        setIsInstructionMounted(false);
                        setIsExitPopupOpen(true);
                    }}
                />

                <div className={styles.partnerNotice} aria-live="polite">
                    {saving ? "Сохраняем вещь…" : saveNotice}
                    {item?.status === "published" && <Link href={routes.product(item.slug)}>Страница вещи</Link>}
                </div>

                <main
                    className={styles.stage}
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
                        onViewportChange={(viewport) => {
                            canvasViewportRef.current = viewport;
                        }}
                        getHardwareScaleLimits={getHardwareScaleLimits}
                    />
                </div>

                <button
                    type="button"
                    aria-label="Назад"
                    onClick={() => setIsExitPopupOpen(true)}
                    className={`${styles.exitButton} ${styles.glassButton}`}
                >
                    <AppIcon name="arrow-left" width={16.8} height={16.8} strokeWidth={1} className={styles.exitIcon} />
                </button>

                {controller.selectedTextItem && (
                    <button type="button" onClick={() => controller.openTextEditor(controller.selectedTextItem!.uid)}
                        className={styles.textButton}>
                        Изменить текст
                    </button>
                )}

                {!isPanelExpanded && (
                    <div
                        key={`rotate-controls-${modelView}-${selectedItemUid || "empty"}-${glassRefreshId}`}
                        className={styles.rotateControls}
                        style={{ bottom: rotateBottom }}
                    >
                        <button
                            type="button"
                            onClick={toggleModelView}
                            className={`${styles.rotateButton} ${styles.glassButton}`}
                            aria-label="Повернуть изделие влево"
                        >
                            <RotateModelIcon direction="left" />
                        </button>

                        <div className={styles.rotateLabel}>
                            <span>{modelView === "front" ? "вид спереди" : "вид сзади"}</span>
                            <span>повернуть</span>
                        </div>

                        <button
                            type="button"
                            onClick={toggleModelView}
                            className={`${styles.rotateButton} ${styles.glassButton}`}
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
                        ref={panelRef}
                        onPointerDownCapture={handlePanelSwipePointerDown}
                        className={styles.panel}
                        style={{ height: panelHeight }}
                    >
                        <button
                            type="button"
                            data-panel-handle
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

                        <div className={`${styles.categories} scrollbar-hide`}>
                            <div className={styles.categoryList}>
                                <button type="button" onClick={() => controller.openTextEditor()} className={styles.textCategory}>Текст +</button>
                        {CONSTRUCTOR_CATEGORIES.map((cat) => (
                                    <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() => setSelectedCategory(cat.id)}
                                        className={`${styles.category} ${
                                            selectedCategory === cat.id ? styles.categoryActive : styles.categoryInactive
                                        }`}
                                    >
                                        {cat.name}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className={styles.categoryDivider} />
                        {!canUploadCustomDecoration && currentVariants.length === 0 && <p className={styles.emptyCategory}>В этой категории пока нет доступных украшений.</p>}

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
                                className={styles.decorations}
                                style={{ maxHeight: decorationViewportHeight }}
                            >
                                <div
                                    ref={decorationsScrollerRef}
                                    data-decoration-scroller
                                    className={`${styles.decorationRow} scrollbar-hide`}
                                    onScroll={revealDecorationCaptionsFromScroll}
                                >
                                    {canUploadCustomDecoration && (
                                        <UploadDecorationCard
                                            variant="rail"
                                            captionsVisible={areDecorationCaptionsVisible}
                                            onUpload={() => uploadInputRef.current?.click()}
                                        />
                                    )}

                                    {currentVariants.map((variant) => (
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
                                    {decorationPages.map((page, pageIndex) => (
                                        <div
                                            key={pageIndex}
                                            className={styles.decorationPage}
                                        >
                                            <div className={styles.decorationGrid}>
                                                {pageIndex === 0 && canUploadCustomDecoration && (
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

                        <div
                            inert={!isPanelExpanded}
                            aria-hidden={!isPanelExpanded}
                            className={`${styles.details} ${
                                isPanelExpanded ? styles.detailsInteractive : styles.detailsPassive
                            }`}
                        >
                            <div className={`${styles.detailsSheet} ${
                                isPanelExpanded ? styles.detailsShown : styles.detailsHidden
                            }`}>
                                <div className={`${styles.detailsScroll} scrollbar-hide ${isCustomizationDetailsOpen ? styles.detailsScrollCompact : styles.detailsScrollSpaced}`}>
                                    <label className={styles.partnerField}>
                                        Модель
                                        <select value={product?.id} onChange={(event) => controller.changeProduct(Number(event.target.value))}>
                                            {constructorCatalog.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
                                        </select>
                                    </label>
                                    <label className={styles.partnerField}>
                                        Название вещи
                                        <input value={name} onChange={(event) => setName(event.target.value)}
                                            maxLength={80} placeholder={product?.title} />
                                    </label>
                                    <div className={styles.detailLine}>
                                        <span className={styles.detailName} title={selectedModel?.name || "Товар"}>{selectedModel?.name || "Товар"}</span>
                                        <span className={styles.detailPrice}>{controller.pricing.quote ? `${controller.pricing.quote.basePrice.toLocaleString("ru-RU")} ₽` : '…'}</span>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => setIsCustomizationDetailsOpen((value) => !value)}
                                        className={styles.customizationToggle}
                                    >
                                        <span className={styles.customizationLabel}>
                                            <span>Кастомизация</span>
                                            <AppIcon
                                                name="chevron-down"
                                                viewBox="4 3 16 16"
                                                className={`${styles.customizationChevron} ${isCustomizationDetailsOpen ? styles.chevronFlipped : ""}`}
                                            />
                                        </span>
                                        <span>{controller.pricing.quote ? `${customizationPrice.toLocaleString("ru-RU")} ₽` : '…'}</span>
                                    </button>

                                    {isCustomizationDetailsOpen && (
                                        <div className={`${styles.customizationList} scrollbar-hide`}>
                                            {placedItemDetails.length > 0 ? placedItemDetails.map((detail) => (
                                                <div key={detail.item.uid} className={styles.detailLine}>
                                                    <span className={styles.customizationItem} title={`${detail.hardware?.name || "Украшение"} · ${formatCm(detail.widthCm)} × ${formatCm(detail.heightCm)}`}>
                                                        {detail.hardware?.name || "Украшение"} · {formatCm(detail.widthCm)} × {formatCm(detail.heightCm)}
                                                    </span>
                                                    <span>{controller.pricing.quote ? `${detail.price.toLocaleString("ru-RU")} ₽` : '…'}</span>
                                                </div>
                                            )) : (
                                                <div className={styles.detailLine}>
                                                    <span>украшения не добавлены</span>
                                                    <span>0 ₽</span>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <label className={styles.comment}>
                                        <AppIcon name="chat" width={19} height={19} className={styles.commentIcon} />
                                        <input
                                            ref={commentInputRef}
                                            value={comment}
                                            maxLength={300}
                                            onChange={(event) => setComment(event.target.value)}
                                            onFocus={() => {
                                                setIsPanelExpanded(true);
                                            }}
                                            onBlur={() => {
                                                resetConstructorViewportAfterKeyboard();
                                                window.setTimeout(resetConstructorViewportAfterKeyboard, 120);
                                                window.setTimeout(resetConstructorViewportAfterKeyboard, 320);
                                            }}
                                            className={styles.commentInput}
                                            placeholder="Комментарий"
                                        />
                                    </label>
                                </div>

                                <div className={styles.commentDivider} />
                                <div className={styles.total}>
                                    <span>Итого</span>
                                    <span>{controller.pricing.quote ? `${totalPrice.toLocaleString("ru-RU")} ₽` : '…'}</span>
                                </div>
                            </div>
                        </div>

                        <div className={styles.panelActions}>
                            <button ref={saveTrigger} type="button" onClick={() => void handleSaveDraft(item?.status)}
                                disabled={!product || saving} aria-haspopup={guest ? "dialog" : undefined} className={styles.secondaryAction}>
                                СОХРАНИТЬ
                            </button>
                            {(!isPanelExpanded || !guest) && <>
                                <span className={styles.actionsDivider} />
                                <button type="button" onClick={handlePanelPrimaryAction}
                                    disabled={saving || (isPanelExpanded && !controller.selectionAvailable)} className={styles.primaryAction}>
                                    {!isPanelExpanded ? "ДАЛЕЕ" : item?.status === "published" ? "ОБНОВИТЬ" : "ОПУБЛИКОВАТЬ"}
                                </button>
                            </>}
                        </div>
                    </div>
                </section>

                </main>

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
                    isOpen={isExitPopupOpen}
                    onClose={() => setIsExitPopupOpen(false)}
                    onLeave={controller.leaveEditor}
                    onSave={() => void handleSaveDraft()}
                />
                {controller.isTextEditorOpen && createPortal(
                    <TextDecorationEditor
                        initialValue={controller.editingText}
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
