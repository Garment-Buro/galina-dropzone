"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import {
    ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronUp, CopyPlus, ImagePlus,
    MoreHorizontal, Redo2, RotateCcw, SlidersHorizontal, Trash2, Type, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    clamp, fileImage, loadPatternLayout, MAX_LAYERS,
    parts, testImage, textImage, type Artwork, type PatternLayout,
} from "@/lib/gb-constructor/pattern-renderer/layout";
import type { createPreview } from "@/lib/gb-constructor/pattern-renderer/engine";
import type { Mode, SeamSide } from "@/lib/gb-constructor/pattern-renderer/board";
import { baseK52Dimensions, k52QaPrintPanels, type K52Axis, type K52Dimensions, type K52QaPng, type K52QaPrintPanel, type K52Selection } from "@/lib/gb-constructor/k52-dimensions";
import { k52PrintCenterX } from "@/lib/gb-constructor/pattern-renderer/k52-length";
import { k52SleevePrintOrigin, k52SleeveProjectionOrder, type K52SleeveProjection } from "@/lib/gb-constructor/pattern-renderer/k52-sleeve-projection";
import PatternBoard from "./PatternBoard";
import PatternDivider from "./PatternDivider";
import K52SizePanel from "./K52SizePanel";
import styles from "./PatternWorkspace.module.css";

type Preview = Awaited<ReturnType<typeof createPreview>>;
type Frame = { part: number; layers: Artwork[]; selected: string | null };
type Props = { active: boolean; onClose: () => void; sizePreview?: "open" | "available"; onSaveSample?: (selection: K52Selection, scratchKey?:string) => Promise<void>; savingSample?: boolean; lockDimensions?: boolean; initialK52?: K52Selection; allowQaPrint?: boolean; allowQaPng?: boolean; scratchScope?: string };
type PanelName = "part" | "tools" | "print";
const frontPart = 1;
const initial: Frame = { part: frontPart, layers: [], selected: null };
const formatCm = (mm: number) => Number((mm / 10).toFixed(1));

export default function PatternWorkspace({ active, onClose, sizePreview, onSaveSample, savingSample, lockDimensions, initialK52, allowQaPrint, allowQaPng, scratchScope }: Props) {
    const [frame, setFrame] = useState(initial);
    const [layout, setLayout] = useState<PatternLayout>();
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [notice, setNotice] = useState("");
    const [retry, setRetry] = useState(0);
    const [snap, setSnap] = useState(true);
    const [mode, setMode] = useState<Mode>("all");
    const [seamSide, setSeamSide] = useState<SeamSide>(1);
    const [revealSide, setRevealSide] = useState(true);
    const [lockProportions, setLockProportions] = useState(true);
    const [panel, setPanel] = useState<PanelName | null>(null);
    const [editingText, setEditingText] = useState(false);
    const [text, setText] = useState("");
    const [uploading, setUploading] = useState(false);
    const [sizeMode, setSizeMode] = useState(sizePreview === "open");
    const [sketchMode, setSketchMode] = useState(false);
    const [dockCollapsed, setDockCollapsed] = useState(false);
    const viewer = useRef<HTMLCanvasElement>(null);
    const previewPane = useRef<HTMLElement>(null);
    const back = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const preview = useRef<Preview>(null);
    const initialDimensions = initialK52?.dimensions ?? baseK52Dimensions;
    const dimensions = useRef(initialDimensions);
    const sleeveProjection = useRef<K52SleeveProjection | null>(null);
    const [qaBicepActive,setQaBicepActive]=useState(Boolean(initialDimensions.bicepMm));
    const [qaHemActive,setQaHemActive]=useState(Boolean(initialDimensions.hemMm));
    const fitAxis = useRef<K52Axis>("lengthMm");
    const cameraTarget = useRef<{ part: number } | { side: SeamSide; reveal: boolean }>({ part: frontPart });
    const current = useRef(frame);
    const qaArtwork = useRef<Artwork[]>([]);
    const qaPlacement = useRef<{ print: K52QaPng; image: HTMLCanvasElement } | undefined>(undefined);
    const qaTarget = useRef<K52QaPrintPanel>(initialK52?.qaPng?.panel ?? "back");
    const history = useRef<{ past: Frame[]; future: Frame[] }>({ past: [], future: [] });
    const selected = frame.layers.find((art) => art.id === frame.selected);
    const piece = layout?.pieces[frame.part];
    const selectedPiece = selected && layout?.pieces[selected.part];
    const qaPrintTools = Boolean(sizePreview && allowQaPng && onSaveSample);
    const qaPrintMode = qaPrintTools && !sizeMode && !sketchMode;
    const showSizePanel = sizeMode || qaPrintMode;

    const changeQaArtwork = useCallback((print?: K52QaPng, image?: HTMLCanvasElement) => {
        const part = k52QaPrintPanels[print?.panel ?? "back"].previewPart;
        const outline = layout?.pieces[part]?.outline;
        const sleeve = part > 2;
        const sleeveFit = sleeve ? sleeveProjection.current?.[k52SleeveProjectionOrder[part - 3]] : undefined;
        const origin = outline?.length && (!sleeve || sleeveFit) ? (sleeveFit
            ? k52SleevePrintOrigin(outline, sleeveFit, dimensions.current.sleeveMm)
            : {centerX: k52PrintCenterX(outline, part, dimensions.current.widthMm), top: 0}) : null;
        qaPlacement.current = print && image ? { print, image } : undefined;
        qaArtwork.current = origin && print && image ? [{
            id: `qa-${print.originalId}`, name: "Учебный PNG", image, part,
            x: origin.centerX + print.xFromCenterMm, y: origin.top + print.downFromTopMm,
            width: print.widthMm, height: print.heightMm, angle: 0, wrap: false, placement: "cad",
        }] : [];
        if (!current.current.layers.length) preview.current?.update(qaArtwork.current);
    }, [layout]);

    useEffect(() => {
        const abort = new AbortController();
        let mountedPreview: Preview | undefined;
        const start = async () => {
            let data: PatternLayout;
            try {
                data = await loadPatternLayout(abort.signal);
                if (abort.signal.aborted) return;
                setLayout(data);
            } catch {
                if (!abort.signal.aborted) setLoadError("Не удалось загрузить лекала.");
                return;
            }
            try {
                const { createPreview } = await import("@/lib/gb-constructor/pattern-renderer/engine.js");
                if (abort.signal.aborted || !viewer.current) return;
                mountedPreview = await createPreview(viewer.current, data.seams, abort.signal);
                if (abort.signal.aborted) {
                    mountedPreview.dispose();
                    return;
                }
                preview.current = mountedPreview;
                const target = cameraTarget.current;
                if ("side" in target) mountedPreview.focusSeam(target.side, target.reveal);
                else mountedPreview.focus(target.part);
                mountedPreview.update(current.current.layers.length ? current.current.layers : qaArtwork.current);
                mountedPreview.setDimensions(dimensions.current);
                mountedPreview.setSleeveProjection(sleeveProjection.current);
                setReady(true);
            } catch {
                if (!abort.signal.aborted) setLoadError("Не удалось открыть 3D. Лекала доступны ниже.");
            }
        };
        void start();
        return () => {
            abort.abort();
            mountedPreview?.dispose();
            if (preview.current === mountedPreview) preview.current = null;
        };
    }, [retry]);

    useEffect(() => {
        if (active) back.current?.focus({ preventScroll: true });
    }, [active]);

    function focusPart(part: number) {
        cameraTarget.current = { part };
        preview.current?.focus(part);
    }

    function focusSeam(side: SeamSide) {
        cameraTarget.current = { side, reveal: revealSide };
        preview.current?.focusSeam(side, revealSide);
    }

    function show(next: Frame) {
        const partChanged = next.part !== current.current.part;
        current.current = next;
        setFrame(next);
        if (next.part === 1 || next.part === 2) setSeamSide(next.part);
        if (mode === "seam" && next.part > 2) setMode("piece");
        preview.current?.update(next.layers.length ? next.layers : qaArtwork.current);
        if (partChanged) {
            const side = next.part === 1 || next.part === 2 ? next.part : seamSide;
            if (mode === "seam" && next.part < 3) focusSeam(side);
            else focusPart(next.part);
        }
    }

    function commit(next: Frame) {
        const { past } = history.current;
        history.current = { past: [...past.slice(-23), current.current], future: [] };
        show(next);
    }

    function travel(redo: boolean) {
        const { past, future } = history.current;
        const next = (redo ? future : past).pop();
        if (!next) return;
        (redo ? past : future).push(current.current);
        setEditingText(false);
        show(next);
    }

    function adjust(patch: Partial<Artwork>) {
        const now = current.current;
        const index = now.layers.findIndex(({ id }) => id === now.selected);
        if (index < 0) return;
        const layers = [...now.layers];
        layers[index] = { ...layers[index], ...patch };
        commit({ ...now, layers });
    }

    function setDimension(axis: "width" | "height", value: number) {
        const now = current.current;
        const art = now.layers.find(({ id }) => id === now.selected);
        if (!art) return;
        const other = axis === "width" ? "height" : "width";
        const ratio = art[other] / art[axis];
        const size = lockProportions ? clamp(value * 10, Math.max(1, 1 / ratio), Math.min(1200, 1200 / ratio)) : value * 10;
        adjust(lockProportions ? { [axis]: size, [other]: size * ratio } : { [axis]: size });
    }

    function duplicate() {
        const now = current.current;
        const index = now.layers.findIndex(({ id }) => id === now.selected);
        if (!layout || index < 0 || now.layers.length >= MAX_LAYERS) return;
        const art = now.layers[index];
        const [width, height] = layout.pieces[art.part].size;
        const copy = {
            ...art, id: crypto.randomUUID(), name: art.name + " · копия",
            x: Math.min(art.x + 12, width + 400), y: Math.min(art.y + 12, height + 400),
        };
        const layers = [...now.layers];
        layers.splice(index + 1, 0, copy);
        commit({ ...now, layers, selected: copy.id });
    }

    function remove() {
        const now = current.current;
        const layers = now.layers.filter(({ id }) => id !== now.selected);
        const replacement = layers.findLast(({ part }) => part === now.part);
        commit({ ...now, layers, selected: replacement?.id ?? null });
    }

    function openSeam(side: SeamSide) {
        const now = current.current;
        if (now.part !== side && now.part !== 0) {
            const replacement = now.layers.findLast((art) => art.part === side || art.part === 0);
            show({ ...now, part: replacement?.part ?? 0, selected: replacement?.id ?? null });
        }
        setSeamSide(side);
        setMode("seam");
        setPanel(null);
        setEditingText(false);
        focusSeam(side);
    }

    function openBoard() {
        setMode("all");
        setPanel(null);
        if (mode === "seam") focusPart(frame.part);
    }

    function add(image: HTMLCanvasElement, name: string, value?: string, seamExample = false) {
        const now = current.current;
        const part = seamExample ? 0 : now.part;
        const target = layout?.pieces[part];
        if (!target || now.layers.length >= MAX_LAYERS) return;
        const ratio = image.width / image.height;
        const width = Math.min(target.size[0] * .64, 340, target.size[1] * .43 * ratio);
        const id = crypto.randomUUID();
        const referenceSeam = seamExample ? layout?.seams.find((seam) => seam.target === 0 && seam.source === seamSide) : undefined;
        const point = referenceSeam?.points[Math.floor(referenceSeam.points.length / 2)];
        const artwork: Artwork = {
            id, name, image, part, width, height: width / ratio,
            x: point?.[0] ?? target.size[0] / 2,
            y: point?.[1] ?? target.size[1] * .37,
            angle: 0,
            wrap: seamExample,
            text: value,
        };
        commit({ part, layers: [...now.layers, artwork], selected: id });
        setPanel(null);
        setNotice("");
        if (seamExample) openSeam(seamSide);
        else if (mode === "all") {
            setMode("piece");
            focusPart(part);
        }
    }

    async function upload(file?: File) {
        if (!file) return;
        setUploading(true);
        try {
            const image = await fileImage(file);
            add(image, file.name.replace(/\.[^.]+$/, ""));
        } catch {
            setNotice("Не удалось прочитать изображение. Выберите PNG, JPG или WebP.");
        } finally {
            setUploading(false);
        }
    }

    function saveText(event: FormEvent) {
        event.preventDefault();
        const value = text.trim();
        if (!value) return;
        const image = textImage(value);
        if (selected?.text !== undefined) adjust({ text: value, name: value, image });
        else add(image, value, value);
        setEditingText(false);
    }

    function reorder(direction: number) {
        const index = frame.layers.findIndex((art) => art.id === frame.selected);
        if (index < 0 || !frame.layers[index + direction]) return;
        const layers = [...frame.layers];
        const [art] = layers.splice(index, 1);
        layers.splice(index + direction, 0, art);
        commit({ ...frame, layers });
    }

    function selectPart(part: number) {
        setEditingText(false);
        setPanel(null);
        setNotice("");
        const now = current.current;
        show({ ...now, part, selected: now.layers.findLast((art) => art.part === part)?.id ?? null });
        if (mode !== "seam") {
            setMode("piece");
            if (now.part === part) focusPart(part);
        }
    }

    function selectLayer(art: Artwork) {
        setPanel(null);
        setEditingText(false);
        show({ ...current.current, part: art.part, selected: art.id });
    }

    function editText(value?: string) {
        setPanel(null);
        if (value === undefined) show({ ...current.current, selected: null });
        setText(value ?? "");
        setEditingText(true);
    }

    function panelControl(name: PanelName) {
        return {
            open: active && panel === name,
            onOpenChange: (open: boolean) => setPanel((current) => open ? name : current === name ? null : current),
        };
    }

    const canAdd = Boolean(layout && frame.layers.length < MAX_LAYERS && !uploading);
    const layerList = [...frame.layers].reverse();
    const seamMode = mode === "seam";
    const canCheckSeam = Boolean(layout && frame.part < 3 && (mode === "piece" || frame.layers.some((art) => art.part < 3)));

    function resetPrintCamera() {
        if (seamMode) focusSeam(seamSide);
        else focusPart(frame.part);
    }

    function resetCamera() {
        if (sizeMode) focusDimension(fitAxis.current);
        else if (qaPrintMode) focusQaPrint(qaTarget.current);
        else resetPrintCamera();
    }

    function openPrints(sketch: boolean) {
        setPanel(null);
        setDockCollapsed(false);
        setSketchMode(sketch);
        if (qaPrintTools && !sketch) focusQaPrint(qaTarget.current);
        else resetPrintCamera();
        setSizeMode(false);
    }

    function changeDimensions(value: K52Dimensions, projection?: K52SleeveProjection | null) {
        dimensions.current = value;
        setQaBicepActive(Boolean(value.bicepMm));
        setQaHemActive(Boolean(value.hemMm));
        preview.current?.setDimensions(value);
        if (projection !== undefined) {
            sleeveProjection.current = projection;
            preview.current?.setSleeveProjection(projection);
        }
        if (qaPlacement.current) changeQaArtwork(qaPlacement.current.print, qaPlacement.current.image);
    }

    function focusQaPrint(panel: K52QaPrintPanel) {
        qaTarget.current = panel;
        focusPart(k52QaPrintPanels[panel].previewPart);
    }

    function focusDimension(axis: K52Axis) {
        fitAxis.current = axis;
        focusPart(axis === "sleeveMm" || axis === "bicepMm" ? 3 : frontPart);
    }

    const printSettings = selected && <EditorPopover {...panelControl("print")} title="Параметры принта" side="top" wide
        trigger={<button type="button" className={styles.printSettings} aria-label="Параметры принта">
            <SlidersHorizontal size={15} /> Параметры
        </button>}>
        <div className={styles.printSizeFields} key={`size-${selected.id}`}>
            <NumberField label="Ширина, см" value={formatCm(selected.width)}
                min={.1} max={120} onChange={(value) => setDimension("width", value)} />
            <NumberField label="Высота, см" value={formatCm(selected.height)}
                min={.1} max={120} onChange={(value) => setDimension("height", value)} />
        </div>
        <label className={styles.popupCheck}><input type="checkbox" checked={lockProportions}
            onChange={(event) => setLockProportions(event.target.checked)} /> Сохранять пропорции</label>
        <button type="button" disabled={frame.layers.length >= MAX_LAYERS} onClick={() => {
            duplicate();
            setPanel(null);
        }}><CopyPlus size={17} /> Дублировать</button>
        {frame.layers.length > 1 && <>
            <button type="button" disabled={selected.id === layerList[0]?.id}
                onClick={() => reorder(1)}><ArrowUp size={17} /> Поднять слой</button>
            <button type="button" disabled={selected.id === layerList.at(-1)?.id}
                onClick={() => reorder(-1)}><ArrowDown size={17} /> Опустить слой</button>
        </>}
        {selected.text !== undefined && <button type="button" onClick={() => editText(selected.text)}>
            <Type size={17} /> Изменить текст
        </button>}
        <div className={styles.fields} key={`placement-${selected.id}`}>
            <NumberField label="Угол, °" value={selected.angle} min={-180} max={180}
                onChange={(angle) => adjust({ angle })} />
            {selectedPiece && <>
                <NumberField label="X, см" value={formatCm(selected.x)} min={-40}
                    max={formatCm(selectedPiece.size[0]) + 40} onChange={(value) => adjust({ x: value * 10 })} />
                <NumberField label="Y, см" value={formatCm(selected.y)} min={-40}
                    max={formatCm(selectedPiece.size[1]) + 40} onChange={(value) => adjust({ y: value * 10 })} />
            </>}
        </div>
        <label className={styles.popupCheck}><input type="checkbox" checked={snap}
            onChange={(event) => setSnap(event.target.checked)} /> Привязка к сетке и центру</label>
        <button type="button" className={styles.removeAction} onClick={() => {
            remove();
            setPanel(null);
        }}><Trash2 size={17} /> Удалить принт</button>
    </EditorPopover>;

    return (
        <main className={styles.workspace} hidden={!active} aria-label="Лекала" id="constructor-patterns"
            data-dock-collapsed={dockCollapsed || undefined}>
            <section ref={previewPane} id="k52-model-preview" className={styles.preview} aria-label="Примерка К52">
                <canvas ref={viewer} className={styles.model} tabIndex={0}
                    aria-label="3D-модель худи К52. Стрелки поворачивают модель, плюс и минус меняют масштаб."
                    onKeyDown={(event) => {
                        const renderer = preview.current;
                        if (!renderer) return;
                        switch (event.key) {
                            case "ArrowLeft": renderer.turn(-Math.PI / 8); break;
                            case "ArrowRight": renderer.turn(Math.PI / 8); break;
                            case "+":
                            case "=": renderer.zoom(1.24); break;
                            case "-": renderer.zoom(1 / 1.24); break;
                            case "Home": resetCamera(); break;
                            default: return;
                        }
                        event.preventDefault();
                    }} />
                <div className={styles.previewHeader}>
                    <button className={styles.back} type="button" ref={back} onClick={onClose}>
                        <ArrowLeft size={16} /> Украшения
                    </button>
                </div>
                {!ready && <div role="status" className={styles.loadState}>
                    {loadError || "Загружаем К52…"}
                    {loadError && <button type="button" onClick={() => {
                        setLoadError("");
                        setRetry((value) => value + 1);
                    }}>Повторить</button>}
                </div>}
                {ready && <button type="button" className={styles.resetCamera} title="Сбросить ракурс 3D"
                    aria-label="Сбросить ракурс 3D" onClick={resetCamera}><RotateCcw size={17} /></button>}
                {ready && dockCollapsed && <div className={styles.cameraShortcuts} role="group" aria-label="Ракурсы худи">
                    <button type="button" onClick={() => focusPart(frontPart)}>Перед</button>
                    <button type="button" onClick={() => focusPart(0)}>Спинка</button>
                    <button type="button" onClick={() => focusPart(3)}>Бок</button>
                </div>}
                {(qaBicepActive || qaHemActive) && <span className={styles.basePreviewLabel}>{qaHemActive ?
                    (qaBicepActive ? "3D без изменения ширины рукава и низа QA" : "3D без изменения ширины низа QA") :
                    "3D без изменения ширины рукава QA"}</span>}
            </section>

            <div className={styles.dockBar} data-with-modes={Boolean(sizePreview) || undefined}>
                <PatternDivider preview={previewPane} />
                {sizePreview && <div className={styles.viewPicker} role="group" aria-label="Режим работы с лекалами">
                    <button type="button" aria-pressed={sizeMode} onClick={() => {
                        setPanel(null);
                        setDockCollapsed(false);
                        if (!sizeMode) focusDimension(fitAxis.current);
                        setSizeMode(true);
                    }}>Посадка</button>
                    <button type="button" aria-pressed={!sizeMode} onClick={() => openPrints(sketchMode)}>Принты</button>
                </div>}
                <button type="button" className={styles.dockToggle} aria-expanded={!dockCollapsed}
                    aria-controls="k52-pattern-editor" onClick={() => {
                        setPanel(null);
                        setDockCollapsed(!dockCollapsed);
                    }}>
                    {dockCollapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    {dockCollapsed ? "Развернуть" : "Свернуть"}
                </button>
            </div>

            {sizePreview && <K52SizePanel visible={showSizePanel} printMode={qaPrintMode} active={active && showSizePanel}
                onDimensionsChange={changeDimensions} onAxisChange={focusDimension}
                onQaPrintChange={changeQaArtwork} onQaPrintFocus={focusQaPrint}
                onOpenSketch={() => openPrints(true)} onOpenQaPrint={() => openPrints(false)}
                onSaveSample={onSaveSample} savingSample={savingSample} lockDimensions={lockDimensions}
                initialDimensions={initialDimensions} initialCalculationId={initialK52?.calculationId}
                hasPreviewPrint={frame.layers.length > 0} scratchScope={scratchScope}
                allowQaPrint={allowQaPrint} initialQaPrint={Boolean(initialK52?.fixturePrint)} allowQaPng={allowQaPng} initialQaPng={initialK52?.qaPng} />}
            <section id={showSizePanel ? undefined : "k52-pattern-editor"} className={styles.panel} hidden={showSizePanel}
                data-pattern-pane aria-label="Редактор лекал">
                <div className={styles.panelHeader}>
                    {mode !== "all" && <button type="button" className={styles.iconButton}
                        aria-label="Все лекала" title="Все лекала" onClick={openBoard}><ArrowLeft size={20} /></button>}
                    <div className={styles.heading}>
                        <h2>{seamMode ? "Проверка шва" : mode === "piece" ? parts[frame.part].label : "Лекала"}</h2>
                        {mode === "all" && frame.layers.length === 0 && <p>Коснитесь нужной детали</p>}
                        {mode === "piece" && piece && <p>{formatCm(piece.size[0])} × {formatCm(piece.size[1])} см</p>}
                    </div>
                    {qaPrintTools && <button type="button" className={styles.partButton} aria-label="Печать по лекалу"
                        onClick={() => openPrints(false)}>
                        К печати
                    </button>}
                    {history.current.past.length > 0 && <button type="button" className={styles.iconButton}
                        title="Отменить действие" aria-label="Отменить действие" onClick={() => travel(false)}><Undo2 size={19} /></button>}
                    {history.current.future.length > 0 && <button type="button" className={styles.iconButton}
                        title="Повторить действие" aria-label="Повторить действие" onClick={() => travel(true)}><Redo2 size={19} /></button>}
                    {!seamMode && <EditorPopover {...panelControl("part")} title="Выбрать деталь" side="bottom"
                        trigger={<button type="button" className={styles.partButton} aria-label={"Выбрать деталь. Текущая деталь: " + parts[frame.part].label}>
                            {mode === "all" ? parts[frame.part].label : "Детали"} <ChevronDown size={16} />
                        </button>}>
                        {parts.map(({ key, label }, index) => <button key={key} type="button" aria-pressed={frame.part === index}
                            onClick={() => selectPart(index)}>{label}{frame.part === index && <Check size={16} />}</button>)}
                    </EditorPopover>}
                </div>

                <div className={styles.boardRegion}>
                    {seamMode && <div className={styles.seamTools} aria-label="Ракурс бокового шва">
                        <div className={styles.sidePicker} aria-label="Боковой шов">
                            <button type="button" aria-pressed={seamSide === 2} onClick={() => openSeam(2)}>Левый бок</button>
                            <button type="button" aria-pressed={seamSide === 1} onClick={() => openSeam(1)}>Правый бок</button>
                        </div>
                        <button type="button" className={styles.sleeveToggle} onClick={() => {
                            setRevealSide(!revealSide);
                            cameraTarget.current = { side: seamSide, reveal: !revealSide };
                            preview.current?.revealSeam(revealSide ? null : seamSide);
                        }}>{revealSide ? "Показать рукав" : "Просветить рукав"}</button>
                    </div>}
                    <div className={styles.editArea}>
                        {layout && <PatternBoard
                            layout={layout} part={frame.part} mode={mode} side={seamSide}
                            layers={frame.layers} selectedId={frame.selected} snap={snap}
                            onSelect={(part, id) => show({ ...current.current, part, selected: id })}
                            onPickPart={selectPart}
                            onDraft={(layers) => preview.current?.update(layers)}
                            onCommit={(art) => {
                                const now = current.current;
                                commit({ part: art.part, selected: art.id, layers: now.layers.map((item) => item.id === art.id ? art : item) });
                            }} />}
                        {editingText && <form className={styles.textForm} onSubmit={saveText}>
                            <label htmlFor="k52-text">Текст принта</label>
                            <input id="k52-text" autoFocus maxLength={70} value={text} onChange={(event) => setText(event.target.value)} />
                            <div>
                                <button type="button" onClick={() => setEditingText(false)}>Отмена</button>
                                <Button type="submit" className={styles.primaryAction} disabled={!text.trim()}>Применить</Button>
                            </div>
                        </form>}
                    </div>
                </div>

                {notice && <p className={styles.notice} role="status">{notice}</p>}
                <div className={styles.actions} data-seam={seamMode || undefined}>
                    <input type="file" ref={input} hidden accept="image/png,image/jpeg,image/webp" onChange={(event) => {
                        void upload(event.target.files?.[0]);
                        event.target.value = "";
                    }} />
                    {seamMode ? <>
                        {selected && selected.part < 3 && <label className={styles.wrapSwitch}>
                            <input type="checkbox" checked={selected.wrap} onChange={(event) => adjust({ wrap: event.target.checked })} />
                            <span>Перенос принта через шов</span>
                        </label>}
                        <Button type="button" variant={selected ? "outline" : "default"}
                            className={selected ? styles.secondaryAction : styles.primaryAction} disabled={!canAdd}
                            onClick={() => add(testImage(), "Полосы", undefined, true)}>Тестовый принт</Button>
                        {printSettings}
                    </> : <>
                        <Button type="button" className={styles.primaryAction} disabled={!canAdd} loading={uploading} onClick={() => {
                            setPanel(null);
                            input.current?.click();
                        }}><ImagePlus size={17} /> {frame.layers.length >= MAX_LAYERS ? "Лимит принтов" : "Загрузить принт"}</Button>
                        {printSettings}
                        <EditorPopover {...panelControl("tools")} title="Инструменты" side="top"
                            trigger={<button type="button" className={styles.moreAction}>
                                <MoreHorizontal size={17} /> Ещё
                            </button>}>
                            <button type="button" disabled={!canAdd} onClick={() => editText()}><Type size={17} /> Добавить текст</button>
                            {canCheckSeam && <button type="button" onClick={() => openSeam(seamSide)}>Проверить шов</button>}
                            {layerList.length > 0 && <div className={styles.layerList} role="group" aria-label="Слои">
                                <p>Слои</p>
                                {layerList.map((art) => <button className={styles.layerChoice} key={art.id} type="button"
                                    aria-pressed={art.id === frame.selected} onClick={() => selectLayer(art)}>
                                    <span><strong>{art.name}</strong><small>{parts[art.part].label}</small></span>
                                    {art.id === frame.selected && <Check size={16} />}
                                </button>)}
                            </div>}
                        </EditorPopover>
                    </>}
                </div>
            </section>
        </main>
    );
}

function EditorPopover({ trigger, title, side, align = "end", wide, children, open, onOpenChange }: {
    trigger: ReactElement;
    title: string;
    side: "top" | "bottom";
    align?: "start" | "end";
    wide?: boolean;
    children: ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    return <Popover.Root open={open} onOpenChange={onOpenChange}>
        <Popover.Trigger render={trigger} />
        <Popover.Portal>
            <Popover.Positioner className={styles.popoverPositioner} side={side} align={align} sideOffset={7} collisionPadding={9}>
                <Popover.Popup className={wide ? styles.popup + " " + styles.popupWide : styles.popup}>
                    <Popover.Title className={styles.popupTitle}>{title}</Popover.Title>
                    {children}
                </Popover.Popup>
            </Popover.Positioner>
        </Popover.Portal>
    </Popover.Root>;
}

function NumberField({ label, value, min, max, onChange }: {
    label: string;
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
}) {
    return <label>{label}<input key={value} aria-label={label} type="text" inputMode="decimal" defaultValue={value}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={(event) => {
            const raw = event.currentTarget.value.trim().replace(",", ".");
            const number = Number(raw);
            if (!raw || !Number.isFinite(number)) {
                event.currentTarget.value = String(value);
                return;
            }
            const next = clamp(Math.round(number * 10) / 10, min, max);
            event.currentTarget.value = String(next);
            if (next !== value) onChange(next);
        }} /></label>;
}
