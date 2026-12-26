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
import { CanvasGrid } from './CanvasGrid';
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
        stagePos,
        stageScale,
        gridOrigin,
        workFrame,
        cancelDelete,
        handleClick,
        handlePointerDown,
        handlePointerMove,
        finishPointer,
        resetCamera,
    } = useKonvaCanvasController(props);

    const stageTransform = `translate(${stagePos.x}px, ${stagePos.y}px) scale(${stageScale})`;
    const garmentSrc = activeImageSrc || selectedModel?.src;
    const studioPhoto = garmentSrc?.startsWith("/gb-constructor/models/") && garmentSrc.endsWith(".jpeg");

    return (
        <div
            ref={containerRef}
            data-constructor-canvas="true"
            className={`${styles.stage} ${selectedModel ? styles.stageInteractive : ""} ${styles.noTouchScroll}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
            onLostPointerCapture={finishPointer}
            onClick={handleClick}
            onDoubleClick={event => {
                if (!(event.target as Element).closest("[data-hardware]")) resetCamera();
            }}
        >
            {studioPhoto && (
                <svg width="0" height="0" aria-hidden="true" className="absolute">
                    <defs>
                        {/* Only the black pilot bases have a white studio background.
                            Fade the lightest pixels to transparent before compositing. */}
                        <filter id="hoodie-background" colorInterpolationFilters="sRGB">
                            <feColorMatrix values="1 0 0 0 0
                                                   0 1 0 0 0
                                                   0 0 1 0 0
                                                  -2 -2 -2 5.85 0" />
                        </filter>
                    </defs>
                </svg>
            )}
            {selectedModel && <div
                aria-hidden="true"
                data-work-frame
                className={styles.workFrame}
                style={{
                    left: workFrame.left,
                    top: workFrame.top,
                    width: workFrame.width,
                    height: workFrame.height,
                }}
            ><span>РАБОЧАЯ ОБЛАСТЬ</span></div>}
            {selectedModel && <div
                data-camera
                className={styles.scene}
                style={{
                    width: canvasPixelSize.width,
                    height: canvasPixelSize.height,
                    transform: stageTransform,
                }}
            >
                <RawMediaImage
                    src={garmentSrc}
                    alt={selectedModel.name}
                    draggable={false}
                    className={styles.garmentImage}
                    style={{
                        filter: studioPhoto ? "url(#hoodie-background)" : undefined,
                        left: modelBounds.x,
                        top: modelBounds.y,
                        width: modelBounds.width,
                        height: modelBounds.height,
                    }}
                />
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
                    // A tiny rivet still needs a draggable centre, clear of the
                    // delete and rotate handles, even on a short phone screen.
                    const padX = Math.max(0, 16 / visualScale - width / 2);
                    const padY = Math.max(0, 16 / visualScale - height / 2);

                    return (
                        <div
                            key={item.uid}
                            data-editable={editable || undefined}
                            data-hardware="true"
                            data-hardware-uid={item.uid}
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
                                {(padX > 0 || padY > 0) && (
                                    <span aria-hidden="true" style={{ position: "absolute", inset: `${-padY}px ${-padX}px` }} />
                                )}
                                <button
                                    type="button"
                                    data-hardware="true"
                                    data-rotate
                                    className={styles.rotateHandle}
                                    style={{
                                        left: rotateOffset - padX,
                                        top: rotateOffset - padY,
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
                                    data-remove
                                    onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        if (!event.detail || !cancelDelete.current) onRemoveHardware(item.uid);
                                    }}
                                    className={styles.deleteHandle}
                                    style={{
                                        right: deleteOffset - padX,
                                        top: deleteOffset - padY,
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
            </div>}
            {selectedModel && props.gridSettings && (
                <CanvasGrid {...props.gridSettings} origin={gridOrigin} scale={stageScale} />
            )}
        </div>
    );
};
