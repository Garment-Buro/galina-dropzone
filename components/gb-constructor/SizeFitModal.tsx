"use client";

import type { CSSProperties, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import { Navigation } from "swiper/modules";
import { Swiper, SwiperSlide } from "swiper/react";

import { FitSlider } from "@/components/gb-constructor/FitSlider";
import { CONSTRUCTOR_OVERLAY_VIEWPORT_STYLE } from "@/lib/gb-constructor/constants";
import type { GarmentFit, SleeveMode } from "@/lib/gb-constructor/types";
import {
    createProductFit,
    getFitRangeForSize,
    getProductDimensions,
    getProductSizeOptions,
    getProductImageList,
    versionConstructorMedia,
} from "@/lib/gb-constructor/utils/constructor";
import { lengthScale, restoreLength, withLength } from "@/lib/gb-constructor/fit-guide";
import type { ConstructorProduct } from "@/lib/gb-constructor/product";
import { constructorSelectionStock, constructorVariantImages } from '@/lib/gb-constructor/selection';
import "swiper/css";
import "swiper/css/navigation";
import { AppIcon } from '@/components/gb-constructor/AppIcon';

import styles from './SizeFitModal.module.css';

type SizeFitModalProps = {
    product: ConstructorProduct | null;
    selectedSize: string;
    sizeConfirmed: boolean;
    selectedColor: string | null;
    selectedFit: GarmentFit | null;
    productImageSrc: string | null;
    onSave: (fit: GarmentFit, color: string | null) => void;
    onClose: () => void;
    embedded?: boolean;
    hideSleeves?: boolean;
    renderPreview?: (color: string | null, src: string) => ReactNode;
};

export function SizeFitModal({
    product,
    selectedSize,
    sizeConfirmed,
    selectedColor,
    selectedFit,
    productImageSrc,
    onSave,
    onClose,
    embedded = false,
    hideSleeves = false,
    renderPreview,
}: SizeFitModalProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (embedded || !dialog) return;
        dialog.showModal();
        return () => dialog.close();
    }, [embedded]);

    const sizeOptions = getProductSizeOptions(product);
    const initialSize = selectedFit?.selectedSize ?? selectedSize;
    const draftColor = selectedColor;
    const [draftFit, setDraftFit] = useState<GarmentFit>(() => (
        selectedFit?.selectedSize === initialSize
            ? restoreLength(selectedFit, lengthScale(initialSize, product?.fitGuide))
            : createProductFit(product, initialSize, selectedColor)
    ));
    const [chosen, setChosen] = useState(sizeConfirmed);
    const selectionAvailable = chosen && constructorSelectionStock(product, { size: draftFit.selectedSize, color: draftColor }) > 0;
    const imageSrc = versionConstructorMedia(constructorVariantImages(product, { size: draftFit.selectedSize, color: draftColor })[0]) || productImageSrc
        || versionConstructorMedia(getProductImageList(product)[0])
        || "/mock/hoodie.webp";
    const scale = lengthScale(draftFit.selectedSize, product?.fitGuide);
    const photo = product?.fitGuide?.photo;
    const photoSize = photo?.size ?? (sizeOptions.some(option => option.size === "M") ? "M" : initialSize);
    const standardDimensions = getProductDimensions(product, photoSize, draftColor);

    const handleSelectSize = (size: string) => {
        setChosen(true);
        if (size === draftFit.selectedSize) return;
        const nextFit = createProductFit(product, size, draftColor);
        setDraftFit({ ...nextFit, sleeveMode: draftFit.sleeveMode });
    };

    const handleReset = () => {
        setDraftFit(createProductFit(product, draftFit.selectedSize, draftColor));
    };

    const content = (
        <div
            className={`${styles.modal} constructorSizeModal`}
            onClick={embedded ? undefined : (event) => event.stopPropagation()}
        >
            <div className={styles.header}>
                <h2 className={styles.title}>Настройка посадки</h2>
                <button
                    type="button"
                    onClick={onClose}
                    className={styles.closeButton}
                    aria-label="Закрыть настройку посадки"
                >
                    <AppIcon name="close" width={13} height={13} viewBox="3.667 3.667 8.667 8.667" strokeWidth={0.667} />
                </button>
            </div>

            <div className={styles.gallery}>
                <Swiper
                    modules={[Navigation]}
                    navigation={!hideSleeves}
                    style={{ "--swiper-navigation-color": "#717171", "--swiper-navigation-size": "16px" } as CSSProperties}
                    className={`${styles.swiper} size-fit-swiper`}
                >
                    <SwiperSlide>
                        <span className={styles.visuallyHidden}>Фото изделия</span>
                        <div className={styles.slide}>
                            <div className={styles.sizeCaption}>
                                <p>{photo?.name ? `${photo.name} · размер` : "На фото размер"} {photoSize || "Единый"}</p>
                                {photo?.height && <p>Рост {photo.height} см</p>}
                            </div>
                            <div className={styles.photo}>
                                {renderPreview ? renderPreview(draftColor, imageSrc) : <Image
                                    src={imageSrc}
                                    alt={product?.title || "Фото изделия"}
                                    width={290}
                                    height={245}
                                    unoptimized
                                    className={styles.galleryImage}
                                />}
                            </div>
                            <div className={styles.dimensions}>
                                <div>Длина: {photo?.length ?? standardDimensions.heightCm}</div>
                                <div>Ширина: {photo?.width ?? standardDimensions.widthCm}</div>
                                {!hideSleeves && <p className={styles.sleeves}>
                                    Рукава:<br />
                                    стандартные {photoSize || "Единый"}{photo?.height ? ` (${photo.height})` : ""}
                                </p>}
                            </div>
                        </div>
                    </SwiperSlide>

                    {!hideSleeves && <SwiperSlide>
                        <span className={styles.visuallyHidden}>Схема замеров</span>
                        <div className={styles.scheme}>
                            <Image src="/gb-constructor/match_size.svg" alt="Схема замеров" width={290} height={245} className={styles.galleryImage} />
                        </div>
                    </SwiperSlide>}
                </Swiper>
            </div>

            <div className={styles.sizes} role="group" aria-label="Размер изделия">
                {sizeOptions.map(({ size }) => {
                    const stock = constructorSelectionStock(product, { size, color: draftColor });
                    const isActive = chosen && draftFit.selectedSize === size;
                    return (
                        <button
                            key={size}
                            type="button"
                            disabled={stock === 0}
                            aria-pressed={isActive}
                            onClick={() => stock !== 0 && handleSelectSize(size)}
                            className={`${styles.size} ${stock === 0 ? styles.sizeUnavailable : styles.sizeAvailable}`}
                            style={isActive ? {
                                boxShadow: "0 2px 4px 0 rgba(0, 0, 0, 0.25) inset",
                                borderRadius: "4px",
                            } : {}}
                        >
                            {isActive ? `${size || 'Единый'}*` : size || 'Единый'}
                        </button>
                    );
                })}
            </div>

            {!selectionAvailable && <p role="status" className={styles.selectionHint}>Выберите доступный размер для этого цвета.</p>}

            {chosen && !hideSleeves && (
                <div className={styles.sleeveField}>
                    <span className={styles.fieldLabel}>Рукава</span>
                    <div className={styles.sleeveRow}>
                        <div className={styles.sleeveSwitch}>
                            {([[
                                "standard", "стандартные",
                            ], ["height", "под рост"]] as Array<[SleeveMode, string]>).map(([mode, label]) => (
                                <button
                                    key={mode}
                                    type="button"
                                    aria-pressed={draftFit.sleeveMode === mode}
                                    onClick={() => setDraftFit((current) => ({ ...current, sleeveMode: mode }))}
                                    className={`${styles.sleeveOption} ${draftFit.sleeveMode === mode ? styles.sleeveOptionActive : styles.sleeveOptionInactive}`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <Image src="/gb-constructor/alert.svg" alt="" aria-hidden="true" width={11} height={8} className={styles.sleeveIcon} />
                    </div>
                    <p className={styles.sleeveHint} aria-live="polite">
                        {draftFit.sleeveMode === "standard"
                            ? `Соответствуют размеру ${draftFit.selectedSize || 'Единый'}`
                            : `Соответствуют росту ${draftFit.lengthCm} см`}
                    </p>
                </div>

            )}

            {chosen && <div className={styles.fitSliders}>
                <FitSlider
                    label="Длина"
                    value={draftFit.garmentLengthCm ?? scale.defaultValue}
                    range={scale}
                    onChange={value => setDraftFit(current => withLength(current, scale, value))}
                />
                <FitSlider
                    label="Ширина"
                    value={draftFit.widthCm}
                    range={getFitRangeForSize(draftFit.selectedSize).width}
                    onChange={(value) => setDraftFit((current) => ({ ...current, widthCm: value }))}
                />
            </div>}

            <div className={styles.actions}>
                <button
                    type="button"
                    disabled={!chosen}
                    onClick={handleReset}
                    className={styles.resetButton}
                >
                    СБРОСИТЬ
                </button>
                <button
                    type="button"
                    onClick={() => onSave(draftFit, draftColor)}
                    disabled={!selectionAvailable}
                    className={styles.saveButton}
                >
                    СОХРАНИТЬ
                </button>
            </div>
        </div>
    );

    return embedded ? content : (
        <dialog
            ref={dialogRef}
            className={`${styles.overlay} viewportOverlayRoot`}
            style={CONSTRUCTOR_OVERLAY_VIEWPORT_STYLE}
            aria-label="Настройка посадки"
            onCancel={onClose}
            onClick={onClose}
        >
            {content}
        </dialog>
    );
}
