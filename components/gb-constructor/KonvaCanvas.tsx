"use client";

import React from 'react';
import { RawMediaImage } from '@/components/gb-constructor/RawMediaImage';
import type { KonvaCanvasProps } from '@/lib/gb-constructor/types';
import {
    CANVAS_SIZE,
    DEFAULT_CONSTRUCTOR_MODEL_BOUNDS,
} from '@/lib/gb-constructor/constants';
import { useKonvaCanvasController } from '@/hooks/gb-constructor/useKonvaCanvasController';
import { AppIcon } from '@/components/gb-constructor/AppIcon';
import { CanvasRulers } from './CanvasRulers';
import styles from './KonvaCanvas.module.css';

export const KonvaCanvas: React.FC<KonvaCanvasProps> = (props) => {
    const {
        selectedModel,
        activeImageSrc,
        modelBounds = DEFAULT_CONSTRUCTOR_MODEL_BOUNDS,
        canvasPixelSize = { width: CANVAS_SIZE, height: CANVAS_SIZE },
        placedItems,
        hardwareMap,
        selectedHardwareUid,
        onRemoveHardware,
    } = props;
    const {
        containerRef,
        isMounted,
        stagePos,
        stageScale,
        isStagePannable,
        handleWheel,
        handleStagePointerDown,
        handleTouchStart,
        handleTouchMove,
        handleTouchEnd,
        handleHardwarePointerDown,
        handleRotatePointerDown,
    } = useKonvaCanvasController(props);

    if (!isMounted) return <div className={styles.loading} />;
    const stageTransform = `translate(${stagePos.x}px, ${stagePos.y}px) scale(${stageScale})`;

    return (
        <div
            ref={containerRef}
            data-constructor-canvas="true"
            className={`${styles.stage} ${isStagePannable ? styles.stageInteractive : styles.stageStatic} ${styles.noTouchScroll}`}
            onWheel={handleWheel}
            onPointerDown={handleStagePointerDown}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
        >
            {selectedModel && (
                <RawMediaImage
                    src={activeImageSrc || selectedModel.src}
                    alt={selectedModel.name}
                    draggable={false}
                    className={styles.garmentImage}
                    style={{
                        transform: `${stageTransform} translate(${modelBounds.x}px, ${modelBounds.y}px)`,
                        width: modelBounds.width,
                        height: modelBounds.height,
                    }}
                />
            )}
            <div
                className={styles.garment}
                style={{
                    width: canvasPixelSize.width,
                    height: canvasPixelSize.height,
                    transform: stageTransform,
                }}
            >
                {props.zones?.map((zone, index) => (
                    <div key={index} aria-hidden="true" data-print-zone className={styles.printZone} style={{
                        left: zone.x, top: zone.y, width: zone.width, height: zone.height,
                        borderWidth: 1 / stageScale,
                        borderColor: props.placementWarning ? '#e3864e' : '#62c8bc',
                    }} />
                ))}
                {placedItems.map((item) => {
                    const hardwareDef = hardwareMap[item.variantId];
                    if (!hardwareDef) return null;

                    const isSelected = item.uid === selectedHardwareUid;
                    const editable = hardwareDef.text?.editable;
                    const width = hardwareDef.defaultWidth || 50;
                    const height = hardwareDef.defaultHeight || width;
                    const itemScale = Math.max(item.scale || 1, 0.01);
                    const visualScale = Math.max(itemScale * stageScale, 0.01);
                    const selectionLineWidth = Math.max(0.5, 1 / visualScale);
                    const selectionGlowWidth = Math.max(1.5, 3 / visualScale);
                    // Constant on-screen size so the delete button stays whole and
                    // pinned to the corner instead of moving/resizing when the
                    // decoration is scaled. `/ visualScale` counters the item scale
                    // so it renders at a steady ~28px regardless of zoom.
                    const deleteButtonScreenSize = 28;
                    const controlSize = deleteButtonScreenSize / visualScale;
                    const deleteOffset = -(deleteButtonScreenSize / 2) / visualScale;
                    const deleteIconSize = (deleteButtonScreenSize * 0.46) / visualScale;
                    const rotateControlSize = 24 / visualScale;
                    const rotateOffset = -13 / visualScale;
                    const rotateIconSize = 14 / visualScale;

                    return (
                        <div
                            key={item.uid}
                            data-editable={editable || undefined}
                            data-hardware="true"
                            onPointerDown={(event) => handleHardwarePointerDown(event, item)}
                            className={`${styles.decoration} ${isSelected
                                ? ""
                                : styles.decorationHoverable
                            }`}
                            style={{
                                left: 0,
                                top: 0,
                                width,
                                height,
                                // Position purely via `transform` (composited) instead of
                                // animating left/top, which triggers a layout reflow on every
                                // pointermove and makes slow drags jitter.
                                transform: `translate(${item.x}px, ${item.y}px) translate(-50%, -50%) rotate(${item.rotation || 0}deg) scale(${item.scale})`,
                                willChange: "transform",
                                ...(isSelected ? {
                                    outline: `${selectionLineWidth}px solid ${editable ? "#e4b343" : "#27C9C7"}`,
                                    boxShadow: `0 0 0 ${selectionGlowWidth}px ${editable ? "#e4b34340" : "#27C9C72e"}`,
                                } : {}),
                            }}
                        >
                            <RawMediaImage
                                data-hardware="true"
                                src={hardwareDef.src}
                                alt={hardwareDef.name}
                                draggable={false}
                                className={styles.decorationImage}
                            />
                            {isSelected && onRemoveHardware && (
                                <>
                                <button
                                    type="button"
                                    data-hardware="true"
                                    onPointerDown={(event) => handleRotatePointerDown(event, item)}
                                    className={styles.rotateHandle}
                                    style={{
                                        left: rotateOffset,
                                        top: rotateOffset,
                                        width: rotateControlSize,
                                        height: rotateControlSize,
                                    }}
                                    aria-label="Повернуть украшение"
                                >
                                    <AppIcon name="rotate" width={rotateIconSize} height={rotateIconSize} />
                                </button>
                                <button
                                    type="button"
                                    data-hardware="true"
                                    onPointerDown={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                    }}
                                    onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onRemoveHardware(item.uid);
                                    }}
                                    className={styles.deleteHandle}
                                    style={{
                                        right: deleteOffset,
                                        top: deleteOffset,
                                        width: controlSize,
                                        height: controlSize,
                                    }}
                                    aria-label="Удалить украшение"
                                >
                                    <AppIcon name="close" width={deleteIconSize} height={deleteIconSize} viewBox="1.6 1.6 12.8 12.8" strokeWidth={1.92} />
                                </button>
                                </>
                            )}
                        </div>
                    );
                })}
            </div>
            {props.rulerSettings && <CanvasRulers {...props.rulerSettings} scale={stageScale} />}
        </div>
    );
};
