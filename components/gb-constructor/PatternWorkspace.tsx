"use client";

import { clientId } from "@/lib/gb-constructor/client-id";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Popover } from "@base-ui/react/popover";
import { Shirt,
    ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, ChevronUp, CopyPlus, ImagePlus,
    Camera, CameraOff, Hand, Layers3, MoreHorizontal, Rotate3D, Redo2, RotateCcw, SlidersHorizontal, Trash2, Type, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    artworkImage, clamp, loadPatternLayout, MAX_LAYERS,
    parts, testImage, textImage, type Artwork, type K52FabricPreview, type PatternLayout,
} from "@/lib/gb-constructor/pattern-renderer/layout";
import type { createPreview } from "@/lib/gb-constructor/pattern-renderer/engine";
import { areaOf, type Mode, type SeamSide } from "@/lib/gb-constructor/pattern-renderer/board";
import { baseK52Dimensions, k52QaPrintPanels, type K52Axis, type K52Dimensions, type K52QaPng, type K52QaPrintPanel, type K52Selection } from "@/lib/gb-constructor/k52-dimensions";
import { k52PrintCenterX } from "@/lib/gb-constructor/pattern-renderer/k52-length";
import { k52SleevePrintOrigin, k52SleeveProjectionOrder, type K52SleeveProjection } from "@/lib/gb-constructor/pattern-renderer/k52-sleeve-projection";
import { decorationMap, globalPoints, isCustomZip, makeMark, metals, originalZip,
    type Stud, type Brush, type Tool, type Zipper } from "@/lib/gb-constructor/pattern-renderer/finishing";
import { FinishControls, MarkPanel, ZipPanel } from "./K52FinishPanel";
import PatternBoard from "./PatternBoard";
import PatternDivider from "./PatternDivider";
import K52SizePanel from "./K52SizePanel";
import { K52DesignCatalog, K52OrderPanel, K52OrderPill, formatK52Money, K52FabricPanel, K52Navigation, type K52CostItem, type K52Catalog, type K52Section, type K52OrderIntent } from "./K52PatternDock";
import { TextDecorationEditor } from "./TextDecorationEditor";
import { K52PrintEditor } from "./K52PrintEditor";
import { inspectPrintSource, readPrintFile, printQuality, type PrintSource } from "@/lib/gb-constructor/pattern-renderer/print-preflight";
import {hasLocalDesignDraft,readLocalDesignDraft,saveLocalDesignDraft} from "@/lib/gb-constructor/pattern-renderer/local-design-draft";
import {constructorDecorationPrice} from "@/lib/gb-constructor/pricing";
import {DEFAULT_DECORATION_CATALOG} from "@/lib/gb-constructor/config/defaultDecorations";
import { DEFAULT_TEXT_DECORATION } from "@/lib/gb-constructor/utils/textDecoration";
import type { TextDecoration } from "@/lib/gb-constructor/types";
import styles from "./PatternWorkspace.module.css";

type Preview = Awaited<ReturnType<typeof createPreview>>;
type Frame = { zip: Zipper; part: number; layers: Artwork[]; selected: string | null; removedCatalogIds?: string[] };
type Props = { baseSelected?:boolean; onChooseBase?:()=>void; active: boolean; onClose: () => void; sizePreview?: "open" | "available"; onSaveSample?: (selection: K52Selection, scratchKey?:string) => Promise<void>; savingSample?: boolean; lockDimensions?: boolean; initialK52?: K52Selection; allowQaPrint?: boolean; allowQaPng?: boolean; scratchScope?: string; catalog?: K52Catalog };
type PanelName = "part" | "tools" | "print" | "stud";
type CatalogFile = { id: string; name: string; image: string; canvas: HTMLCanvasElement; printSource: PrintSource };
const frontPart = 1;
const rivetAreas = [[1, "Перед"], [0, "Спинка"], [3, "Пр. рукав"], [4, "Лев. рукав"]] as const;
const initial: Frame = { zip: originalZip, part: frontPart, layers: [], selected: null };
const formatCm = (mm: number) => Number((mm / 10).toFixed(1));

export default function PatternWorkspace({ baseSelected=true,onChooseBase,active, onClose, sizePreview, onSaveSample, savingSample, lockDimensions, initialK52, allowQaPrint, allowQaPng, scratchScope, catalog }: Props) {
    const [stud, setStud] = useState<Stud>({ kind: "rivets", color: metals[0].color, diameter: 10, step: 26 });
    const [brush, setBrush] = useState<Brush>({ kind: "distress", width: 44, intensity: 65, preset: "abrasion" });
    const [drawing, setDrawing] = useState<Tool>();
    const [rivetTarget, setRivetTarget] = useState<{ part: number }>();
    const [panning, setPanning] = useState(false);
    const riveting = drawing?.kind === "rivets";
    const [frame, setFrame] = useState(initial);
    const [layout, setLayout] = useState<PatternLayout>();
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [notice, setNotice] = useState("");
    const [retry, setRetry] = useState(0);
    const [snap, setSnap] = useState(true);
    const [mode, setMode] = useState<Mode>("all");
    const [layerFocusVersion,setLayerFocusVersion]=useState(0);
    const [seamSide, setSeamSide] = useState<SeamSide>(1);
    const [revealSide, setRevealSide] = useState(true);
    const [lockProportions, setLockProportions] = useState(true);
    const [panel, setPanel] = useState<PanelName | null>(null);
    const [editingText, setEditingText] = useState(false);
    const [editingPrint, setEditingPrint] = useState<string | null>(null);
    const livePrint = useRef<{id:string;image:HTMLCanvasElement}|null>(null);
    const editorResize=useRef<{id:string;width:number;height:number}|null>(null);
    const [editorSize,setEditorSize]=useState<{id:string;width:number;height:number}|null>(null);
    const livePrintTimer=useRef<number|null>(null);
    const [draftPrintSize, setDraftPrintSize] = useState<{id:string;width:number;height:number}|null>(null);
    const [text, setText] = useState("");
    const [uploading, setUploading] = useState(false);
    const [sizeMode, setSizeMode] = useState(sizePreview === "open");
    const [sketchMode, setSketchMode] = useState(false);
    const [dockCollapsed, setDockCollapsed] = useState(!baseSelected);
    const [dockTransition,setDockTransition]=useState(false);
    const [orderReview,setOrderReview]=useState(false);
    const [orderLayoutVersion,setOrderLayoutVersion]=useState(0);
    const receiptDock=useRef<{previous:string;applied:string;sized:boolean}|null>(null);
    const [orderRequest,setOrderRequest]=useState<{intent:K52OrderIntent}>({intent:"checkout"});
    const [draftSaved,setDraftSaved]=useState(false);
    const [draftBusy,setDraftBusy]=useState(false);
    const [orderMessage,setOrderMessage]=useState("");
    const [restoredDimensions,setRestoredDimensions]=useState<K52Dimensions>();
    const [restoreVersion,setRestoreVersion]=useState(0);
    const ignoredSizeRequest=useRef<K52Catalog["sizeRequest"]>(undefined);
    const draftScope=scratchScope?"design:"+scratchScope:undefined;
    useEffect(()=>{
        let cancelled=false;
        if(draftScope)void hasLocalDesignDraft(draftScope).then(value=>{if(!cancelled)setDraftSaved(value)}).catch(()=>{});
        return()=>{cancelled=true;};
    },[draftScope]);
    const [section, setSection] = useState<K52Section>("design");
    const [designView, setDesignView] = useState<"catalog" | "placement">(initialK52?.qaPng ? "placement" : "catalog");
    const [cameraLocked, setCameraLocked] = useState(false);
    const [viewPart, setViewPart] = useState(frontPart);
    const [handlesVisible, setHandlesVisible] = useState(false);
    const [placementHintDismissed,setPlacementHintDismissed]=useState(false);
    const [technicalPlacement, setTechnicalPlacement] = useState(Boolean(initialK52?.qaPng));
    const [baseCategory,setBaseCategory]=useState(!baseSelected);
    const [basePickerExpanded,setBasePickerExpanded]=useState(false);
    const [textCategory, setTextCategory] = useState(false);
    const [catalogFiles, setCatalogFiles] = useState<CatalogFile[]>([]);
    const visibleCatalogFiles=catalogFiles.filter(file=>!frame.removedCatalogIds?.includes(file.id));
    const [catalogText, setCatalogText] = useState<TextDecoration>();
    const [fabric, setFabric] = useState<K52FabricPreview>({ color: null, relief: 1, finish: "base", weight: 400, cotton: 100 });
    const activeFabric = useRef(fabric);
    const importing = useRef(false);
    const catalogQueue = useRef(Promise.resolve());
    const viewer = useRef<HTMLCanvasElement>(null);
    const previewPane = useRef<HTMLElement>(null);
    const editAreaRef=useRef<HTMLDivElement>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const preview = useRef<Preview>(null);
    const initialDimensions = initialK52?.dimensions ?? baseK52Dimensions;
    const dimensions = useRef(initialDimensions);
    const sleeveProjection = useRef<K52SleeveProjection | null>(null);
    const [qaBicepActive,setQaBicepActive]=useState(Boolean(initialDimensions.bicepMm));
    const [qaHemActive,setQaHemActive]=useState(Boolean(initialDimensions.hemMm));
    const fitAxis = useRef<K52Axis>("lengthMm");
    const cameraTarget = useRef<{ part: number; region?:boolean } | { side: SeamSide; reveal: boolean }>({ part: frontPart });
    const current = useRef(frame);
    const draftPart = useRef<number | null>(null);
    const qaArtwork = useRef<Artwork[]>([]);
    const qaPlacement = useRef<{ print: K52QaPng; image: HTMLCanvasElement } | undefined>(undefined);
    const qaTarget = useRef<K52QaPrintPanel>(initialK52?.qaPng?.panel ?? "back");
    const history = useRef<{ past: Frame[]; future: Frame[] }>({ past: [], future: [] });
    useEffect(()=>{
        if(!active&&editingPrint){clearPrintPreview();setEditingPrint(null);}
        return ()=>{if(livePrintTimer.current!==null){window.clearTimeout(livePrintTimer.current);livePrintTimer.current=null;}};
    },[active]);
    const selected = frame.layers.find((art) => art.id === frame.selected);
    const source = selected?.printSource;
    const quality = selected && source ? printQuality(selected.image, source.pixels,
        draftPrintSize?.id===selected.id ? draftPrintSize.width : selected.width,
        draftPrintSize?.id===selected.id ? draftPrintSize.height : selected.height) : null;
    const editedPrint = editingPrint ? frame.layers.find(art=>art.id===editingPrint) : undefined;
    const piece = layout?.pieces[frame.part];
    const selectedPiece = selected && layout?.pieces[selected.part];
    const qaPrintTools = Boolean(sizePreview && allowQaPng && onSaveSample);
    const catalogOpen = Boolean(catalog && section === "design" && designView === "catalog");
    const sizesOpen = catalog ? section === "fit" : sizeMode;
    const placementOpen = catalog ? section === "design" && designView === "placement" : !sizeMode;
    useEffect(()=>{if(placementOpen)setPlacementHintDismissed(false)},[placementOpen]);
    const qaPrintMode = qaPrintTools && placementOpen && (catalog ? technicalPlacement : !sketchMode);
    const showSizePanel = sizesOpen || qaPrintMode;
    const sheetKind = placementOpen ? "placement" : sizesOpen ? "sizes" : section;
    const dockBeforeTab = useRef<string | null>(null);
    const dockAnimation = useRef<Animation | null>(null);
    function prepareDockChange(){
        if(!catalog||editedPrint?.printSource||matchMedia("(min-width:850px),(min-width:600px) and (orientation:landscape)").matches)return;
        const workspace=previewPane.current?.parentElement;
        if(!workspace||!workspace.getClientRects().length)return;
        const from=getComputedStyle(workspace).gridTemplateRows;
        const prior=dockAnimation.current;dockAnimation.current=null;prior?.cancel();
        dockBeforeTab.current=from;
        workspace.dataset.dockAnimating="true";
        setDockTransition(true);
    }
    function prepareDesignTab(next:"catalog"|"placement"){
        if(section!=="design"||designView!==next||dockCollapsed)prepareDockChange();
    }
    function openBasePicker(){
        prepareDockChange();
        const workspace=previewPane.current?.parentElement;
        if(workspace){workspace.dataset.dividerSized="true";workspace.style.setProperty("--pattern-preview-dock","0%");}
        setSection("design");setDesignView("catalog");setBaseCategory(true);setTextCategory(false);setBasePickerExpanded(true);setDockCollapsed(false);
    }
    function chooseBase(){
        prepareDockChange();
        const workspace=previewPane.current?.parentElement;
        if(workspace){workspace.style.removeProperty("--pattern-preview-dock");delete workspace.dataset.dividerSized;}
        onChooseBase?.();catalog?.onCategory("prints");setBasePickerExpanded(false);setBaseCategory(false);setTextCategory(false);setDockCollapsed(false);
    }
    function collapseDock(){
        if(dockCollapsed)return;
        prepareDockChange();setDockCollapsed(true);
    }
    useLayoutEffect(()=>{
        const workspace=previewPane.current?.parentElement,from=dockBeforeTab.current;
        dockBeforeTab.current=null;
        if(!workspace||!from)return;
        const to=getComputedStyle(workspace).gridTemplateRows;
        const finish=()=>{
            delete workspace.dataset.dockAnimating;
            setDockTransition(false);
            workspace.dispatchEvent(new Event("k52-dock-settled"));
        };
        if(from===to||matchMedia("(prefers-reduced-motion: reduce)").matches||!workspace.animate){finish();return;}
        const animation=workspace.animate([{gridTemplateRows:from},{gridTemplateRows:to}],{duration:200,easing:"cubic-bezier(.2,.7,.25,1)"});
        dockAnimation.current=animation;
        animation.onfinish=animation.oncancel=()=>{
            if(dockAnimation.current===animation){dockAnimation.current=null;finish();}
        };
        return()=>{if(dockAnimation.current===animation){dockAnimation.current=null;animation.cancel();finish();}};
    },[designView,section,dockCollapsed,basePickerExpanded,orderLayoutVersion]);
    const hasCatalogLayers = frame.layers.length > 0 || isCustomZip(frame.zip);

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
        if(!baseSelected)return;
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
                mountedPreview = await createPreview(viewer.current, data.seams, abort.signal, setViewPart);
                if (abort.signal.aborted) {
                    mountedPreview.dispose();
                    return;
                }
                preview.current = mountedPreview;
                const target = cameraTarget.current;
                if ("side" in target) mountedPreview.focusSeam(target.side, target.reveal);
                else if(target.region)mountedPreview.focusRegion(target.part);
                else mountedPreview.focus(target.part);
                mountedPreview.update(current.current.layers.length ? current.current.layers : qaArtwork.current);
                mountedPreview.setDimensions(dimensions.current);
                mountedPreview.setSleeveProjection(sleeveProjection.current);
                mountedPreview.setFabric(activeFabric.current);
                mountedPreview.setZipper(current.current.zip);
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
    }, [retry,baseSelected]);

    useEffect(() => {
        if (active && !catalog) back.current?.focus({ preventScroll: true });
    }, [active, Boolean(catalog)]);

    useEffect(() => {
        if (!active || dockCollapsed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const transition = sheet.current?.animate?.([
            { transform: "translateY(22px)", opacity: .76 }, { transform: "translateY(0)", opacity: 1 },
        ], { duration: 185, easing: "cubic-bezier(.2, .75, .3, 1)" });
        return () => transition?.cancel();
    }, [active, dockCollapsed, section]);

    function focusPart(part: number, manual = false) {
        if (cameraLocked && !manual) return;
        cameraTarget.current = { part };
        preview.current?.focus(part);
    }

    function focusLayerRegion(art:Artwork) {
        if(!catalog || !placementOpen || art.mark || drawing)return;
        setHandlesVisible(true);
        setPlacementHintDismissed(true);
        setMode("piece");
        setLayerFocusVersion(v=>v+1);
        const now=current.current;
        if(now.part!==art.part||now.selected!==art.id)show({...now,part:art.part,selected:art.id});
        if(!cameraLocked){cameraTarget.current={part:art.part,region:true};preview.current?.focusRegion(art.part);}
    }

    function focusSeam(side: SeamSide) {
        if (cameraLocked) return;
        cameraTarget.current = { side, reveal: revealSide };
        preview.current?.focusSeam(side, revealSide);
    }

    function liveLayers(layers:Artwork[]) {
        const draft=livePrint.current,resize=editorResize.current;
        return draft||resize?layers.map(art=>({...art,...(art.id===draft?.id?{image:draft.image}:{}),...(art.id===resize?.id?{width:resize.width,height:resize.height}:{})})):layers;
    }
    function clearPrintPreview() {
        livePrint.current=null;
        editorResize.current=null;setEditorSize(null);
        if(livePrintTimer.current!==null){window.clearTimeout(livePrintTimer.current);livePrintTimer.current=null;}
    }
    function closePrintEditor() {
        const hadPreview=Boolean(livePrint.current||editorResize.current);
        clearPrintPreview();
        setEditingPrint(null);
        if(hadPreview){
            const layers=current.current.layers;
            preview.current?.update(layers.length?layers:qaArtwork.current);
        }
    }
    function updatePrintPreview(id:string,image:HTMLCanvasElement) {
        livePrint.current={id,image};
        if(livePrintTimer.current!==null)return;
        // Coalesce brush motion to at most ~30 texture updates/sec.
        livePrintTimer.current=window.setTimeout(()=>{
            livePrintTimer.current=null;
            preview.current?.update(liveLayers(current.current.layers));
        },32);
    }
    function show(next: Frame) {
        const partChanged = riveting ? areaOf(next.part) !== areaOf(current.current.part) : next.part !== current.current.part;
        draftPart.current = null;
        if (next.zip !== current.current.zip) preview.current?.setZipper(next.zip);
        current.current = next;
        setDraftPrintSize(null);
        setFrame(next);
        if (catalog && !drawing && initialK52?.qaPng && !next.layers.length) setTechnicalPlacement(true);
        if (next.part === 1 || next.part === 2) setSeamSide(next.part);
        if (mode === "seam" && next.part > 2) setMode("piece");
        preview.current?.update(next.layers.length ? liveLayers(next.layers) : qaArtwork.current);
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
        setNotice("");
        const { past, future } = history.current;
        const next = (redo ? future : past).pop();
        if (!next) return;
        (redo ? past : future).push(current.current);
        setEditingText(false);
        if (riveting && rivetTarget && areaOf(next.part) !== rivetTarget.part) {
            setRivetTarget({ part: areaOf(next.part) });
            setPanning(false);
        }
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
            ...art, id: clientId(), name: art.name + " · копия",
            x: Math.min(art.x + 12, width + 400), y: Math.min(art.y + 12, height + 400),
        };
        const layers = [...now.layers];
        layers.splice(index + 1, 0, copy);
        commit({ ...now, layers, selected: copy.id });
    }

    function remove(id: string | null = current.current.selected) {
        setNotice("");
        const now = current.current;
        const layers = now.layers.filter(art => art.id !== id);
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
        if (riveting) {
            setRivetTarget(undefined);
            setPanning(false);
        }
        if (mode === "seam") focusPart(frame.part);
    }

    function add(image: HTMLCanvasElement, name: string, value?: string, seamExample = false, printSource?: PrintSource) {
        const now = current.current;
        const part = seamExample ? 0 : now.part;
        const target = layout?.pieces[part];
        if (!target || now.layers.length >= MAX_LAYERS) return;
        const ratio = image.width / image.height;
        const width = Math.min(target.size[0] * .64, 340, target.size[1] * .43 * ratio);
        const id = clientId();
        const referenceSeam = seamExample ? layout?.seams.find((seam) => seam.target === 0 && seam.source === seamSide) : undefined;
        const point = referenceSeam?.points[Math.floor(referenceSeam.points.length / 2)];
        const artwork: Artwork = {
            id, name, image, part, width, height: width / ratio,
            x: point?.[0] ?? target.size[0] / 2,
            y: point?.[1] ?? target.size[1] * .37,
            angle: 0,
            wrap: seamExample,
            text: value, printSource,
        };
        commit({ ...now, part, layers: [...now.layers, artwork], selected: id });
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
            const source = await readPrintFile(file);
            add(source.original, file.name.replace(/\.[^.]+$/, ""), undefined, false, source);
        } catch {
            setNotice("Не удалось прочитать изображение. Выберите PNG, JPG или WebP.");
        } finally {
            setUploading(false);
        }
    }

    function priceBaseMm(width:number,height:number){
        const px=catalog?.pixelsPerCm??{x:10,y:10};
        return Math.max(1,width*10/Math.max(1,px.x),height*10/Math.max(1,px.y));
    }
    function uploadPriceBase(image:HTMLCanvasElement){
        const longest=Math.max(image.width,image.height)||1;
        return priceBaseMm(Math.max(24,Math.round(image.width/longest*72)),Math.max(24,Math.round(image.height/longest*72)));
    }
    function placeCatalogArtwork(image: HTMLCanvasElement, name: string, preferredSize: number,
        catalogId?: string, textValue?: string, printSource?: PrintSource, baseMm?:number) {
        const now = current.current;
        if (!layout || now.layers.length >= MAX_LAYERS) return;
        const ratio = image.width / image.height;
        // Enlarge image prints without changing text defaults.
        const width = printSource
            ? Math.min(preferredSize * 3, 288 * ratio, ...[1, 2].map(part => layout.pieces[part].size[0] * .86))
            : Math.min(preferredSize, 96 * ratio);
        const height = width / ratio;
        const slots = [230, 348, 445, 584].flatMap(y => [1, 2].map(part => ({
            part, x: y < 500 ? layout.pieces[part].size[0] / 2 : part === 1 ? 88 : layout.pieces[part].size[0] - 88, y,
        })));
        const position = slots.find(({ part, x, y }) => now.layers.every((art) => art.part !== part ||
            Math.abs(art.x - x) >= (art.width + width) / 2 + 8 || Math.abs(art.y - y) >= (art.height + height) / 2 + 8))
            ?? slots[now.layers.length];
        const artwork: Artwork = { id: clientId(), name, image, ...position, width, height,
            angle: 0, wrap: false, text: textValue, catalogId, printSource, priceBaseMm:baseMm };
        commit({ ...now, part: artwork.part, layers: [...now.layers, artwork], selected: artwork.id });
        setHandlesVisible(false);
        setTechnicalPlacement(false);
        setNotice("");
    }

    function chooseCatalogArtwork(id: string) {
        if (lockDimensions || !layout) return;
        const upload = visibleCatalogFiles.find(file => file.id === id);
        const variant = catalog?.variants.find(item => item.id === id);
        if (!upload && !variant) return;
        catalogQueue.current = catalogQueue.current.then(async () => {
            const now = current.current;
            const layers = now.layers.filter(art => art.catalogId !== id);
            if (layers.length !== now.layers.length) {
                const selected = layers.some(art => art.id === now.selected) ? now.selected : null;
                commit({ ...now, layers, selected });
                setNotice("");
                return;
            }
            if (now.layers.length >= MAX_LAYERS) {
                setNotice(`Доступно до ${MAX_LAYERS} элементов.`);
                return;
            }
            if (upload) placeCatalogArtwork(upload.canvas, upload.name, 132, upload.id, undefined, upload.printSource,uploadPriceBase(upload.canvas));
            else if (variant) {
                const printSource = await inspectPrintSource(variant.src);
                const image = printSource.original;
                const size = clamp(variant.defaultWidth * 1.4, 48, 132);
                placeCatalogArtwork(image, variant.name, size, id, undefined, printSource,priceBaseMm(variant.defaultWidth,variant.defaultHeight??variant.defaultWidth));
            }
        }).catch(() => setNotice("Не удалось загрузить элемент. Попробуйте ещё раз."));
    }

    function removeCatalogPhoto(id:string){
        catalogQueue.current=catalogQueue.current.then(()=>{
            const now=current.current;
            if(now.removedCatalogIds?.includes(id))return;
            const layers=now.layers.filter(art=>art.catalogId!==id);
            const selected=layers.some(art=>art.id===now.selected)?now.selected:null;
            if(now.selected&&!selected){clearPrintPreview();setEditingPrint(null);}
            // Keep the session asset in the private registry so Undo restores
            // both its catalogue card and its previous garment placement.
            commit({...now,layers,selected,removedCatalogIds:[...(now.removedCatalogIds??[]),id]});
            setNotice("");
        }).catch(()=>setNotice("Не удалось удалить фото. Попробуйте ещё раз."));
    }

    async function uploadCatalogFiles(files: File[]) {
        if (!files.length || !canAdd || importing.current) return;
        importing.current = true;
        setUploading(true);
        const freeSlots = Math.min(MAX_LAYERS - current.current.layers.length, MAX_LAYERS - visibleCatalogFiles.length);
        let failures = 0;
        try {
            for (const file of files.slice(0, freeSlots)) {
                try {
                    const printSource = await readPrintFile(file);
                    const canvas = printSource.original;
                    const thumbnail = document.createElement("canvas");
                    const scale = 92 / Math.max(canvas.width, canvas.height);
                    thumbnail.width = Math.max(1, Math.round(canvas.width * scale));
                    thumbnail.height = Math.max(1, Math.round(canvas.height * scale));
                    thumbnail.getContext("2d")?.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
                    const entry = { id: clientId(), name: file.name.replace(/\.[^.]+$/, ""),
                        image: thumbnail.toDataURL(), canvas, printSource };
                    setCatalogFiles((list) => [...list, entry]);
                    placeCatalogArtwork(canvas, entry.name, 132, entry.id, undefined, printSource,uploadPriceBase(canvas));
                } catch { failures++; }
            }
            if (failures) setNotice("Часть файлов не удалось открыть. Выберите PNG, JPG или WebP.");
            else if (files.length > freeSlots) setNotice(`Доступно до ${MAX_LAYERS} элементов и загруженных файлов.`);
        } finally {
            importing.current = false;
            setUploading(false);
        }
    }

    async function addCatalogText(src: string, value: TextDecoration,width:number,height:number) {
        try {
            const image = await artworkImage(src);
            placeCatalogArtwork(image, value.content, 145, undefined, value.content,undefined,priceBaseMm(width,height));
        } catch { setNotice("Не удалось добавить текст на худи."); }
        finally { setCatalogText(undefined); }
    }

    function changeFabric(next: K52FabricPreview) {
        activeFabric.current = next;
        setFabric(next);
        preview.current?.setFabric(next);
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
        if (riveting && areaOf(art.part) !== rivetTarget?.part) setMode("piece");
        setDrawing(undefined);
        setHandlesVisible(true);
        if (art.part === current.current.part) focusPart(art.part);
        setPanel(null);
        setEditingText(false);
        show({ ...current.current, part: art.part, selected: art.id });
        focusLayerRegion(art);
    }

    function editText(value?: string) {
        setPanel(null);
        if (value === undefined) show({ ...current.current, selected: null });
        setText(value ?? "");
        setEditingText(true);
    }

    function panelControl(name: PanelName) {
        return {
            industrial: Boolean(catalog),
            open: active && panel === name,
            onOpenChange: (open: boolean) => setPanel((current) => open ? name : current === name ? null : current),
        };
    }

    const canAdd = Boolean(baseSelected && layout && frame.layers.length < MAX_LAYERS && !uploading && !lockDimensions);
    const layerList = [...frame.layers].reverse();
    const seamMode = mode === "seam";
    const canCheckSeam = !catalog && Boolean(layout && frame.part < 3 && (mode === "piece" || frame.layers.some((art) => art.part < 3)));

    function resetPrintCamera() {
        if (seamMode) focusSeam(seamSide);
        else focusPart(frame.part);
    }

    function focusPlacement() {
        if (qaPrintTools && technicalPlacement) focusQaPrint(qaTarget.current);
        else resetPrintCamera();
    }

    function resetCamera() {
        if (sizesOpen) focusDimension(fitAxis.current);
        else if (qaPrintMode) focusQaPrint(qaTarget.current);
        else resetPrintCamera();
    }

    function openPrints(sketch: boolean) {
        if(editingPrint)closePrintEditor();
        setPanel(null);
        setDockCollapsed(false);
        setSketchMode(sketch);
        if (catalog) {
            prepareDesignTab("placement");
            setTechnicalPlacement(!sketch);
            setSection("design");
            setDesignView("placement");
        }
        if (qaPrintTools && !sketch) focusQaPrint(qaTarget.current);
        else resetPrintCamera();
        setSizeMode(false);
    }

    function openCatalog() {
        prepareDesignTab("catalog");
        if(editingPrint)closePrintEditor();
        setDrawing(undefined);
        if (!qaPlacement.current && !initialK52?.qaPng) setTechnicalPlacement(false);
        setSection("design");
        if (!textCategory && (catalog?.category === "zippers" || catalog?.category === "pullers")) {
            focusPart(catalog.category === "zippers" ? 5 : 6);
        }
        setDesignView("catalog");
        setPanel(null);
        setDockCollapsed(false);
    }

    function restoreReceiptDock(){
        const workspace=previewPane.current?.parentElement,prior=receiptDock.current;
        receiptDock.current=null;
        if(!workspace||!prior||workspace.style.getPropertyValue("--pattern-preview-dock")!==prior.applied)return;
        if(prior.previous)workspace.style.setProperty("--pattern-preview-dock",prior.previous);
        else workspace.style.removeProperty("--pattern-preview-dock");
        if(!prior.sized)delete workspace.dataset.dividerSized;
    }
    function onReceiptToggle(expanded:boolean,count:number){
        const node=previewPane.current,workspace=node?.parentElement;
        if(!workspace||!node||matchMedia("(min-width:850px),(min-width:600px) and (orientation:landscape)").matches)return;
        prepareDockChange();
        if(expanded){
            const available=workspace.clientHeight;
            const target=Math.max(Math.min(142,available*.30),node.clientHeight-Math.min(155,count*54+12));
            const applied=target/available*100+"%";
            if(!receiptDock.current)receiptDock.current={previous:workspace.style.getPropertyValue("--pattern-preview-dock"),applied,sized:Boolean(workspace.dataset.dividerSized)};
            else receiptDock.current.applied=applied;
            workspace.style.setProperty("--pattern-preview-dock",applied);workspace.dataset.dividerSized="true";
        }else restoreReceiptDock();
        setOrderLayoutVersion(v=>v+1);
    }
    function openOrder(intent:K52OrderIntent){
        setOrderRequest({intent});setOrderReview(false);selectSection("order");
    }
    function selectSection(next: K52Section) {
        if(!baseSelected){if(next==="design"&&dockCollapsed)openBasePicker();return;}
        if(editingPrint)closePrintEditor();
        setPanel(null);
        setEditingText(false);
        if (next === section && !dockCollapsed) return;
        prepareDockChange();if(section==="order"&&next!=="order")restoreReceiptDock();setSection(next);setOrderReview(false);
        setDockCollapsed(false);
        if (next === "fit") focusDimension(fitAxis.current);
        else if (next === "design" && designView === "placement") focusPlacement();
        else if (next === "design" && !textCategory && (catalog?.category === "zippers" || catalog?.category === "pullers")) {
            focusPart(catalog.category === "zippers" ? 5 : 6);
        }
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

    function exportDecor() {
        if (!layout) return;
        const map = decorationMap(layout, frame.layers, frame.zip, dimensions.current);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(map, null, 2)], { type: "application/json" }));
        link.download = "K52-decor-preview.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        setPanel(null);
    }

    function chooseRivetArea(part: number) {
        const target = areaOf(part);
        setRivetTarget({ part: target });
        setPanning(false);
        setPanel(null);
        setHandlesVisible(false);
        const now = current.current;
        if (areaOf(now.part) === target) focusPart(target);
        show({ ...now, part: target, selected: null });
    }

    function startDrawing(tool: Tool) {
        if (tool.kind === "rivets") chooseRivetArea(frontPart);
        else focusPart(frame.part);
        setPanel(null);
        setNotice("");
        prepareDesignTab("placement");
        setTechnicalPlacement(false);
        setDesignView("placement");
        setHandlesVisible(false);
        setMode("all");
        setDrawing(tool);
    }

    const category = catalog?.category;
    const finish = category === "rivets" || category === "distress" ?
        <MarkPanel tool={category === "rivets" ? stud : brush} canAdd={canAdd}
            onChange={tool => tool.kind === "rivets" ? setStud(tool) : setBrush(tool)}
            onStart={() => startDrawing(category === "rivets" ? stud : brush)} /> :
        category === "zippers" || category === "pullers" ?
        <ZipPanel zip={frame.zip} length={dimensions.current.lengthMm} pullers={category === "pullers"}
            onChange={zip => commit({ ...frame, zip })} /> : null;

    function shrinkPrint() {
        if(!selected?.printSource)return;
        const scale=Math.min(1,selected.printSource.pixels.width*25.4/(250*selected.width),selected.printSource.pixels.height*25.4/(250*selected.height));
        if(Math.min(selected.width,selected.height)*scale>=1){
            const next={id:selected.id,width:Math.floor(selected.width*scale*10)/10,height:Math.floor(selected.height*scale*10)/10};
            editorResize.current=next;setEditorSize(next);preview.current?.update(liveLayers(current.current.layers));
        }
    }
    const placementControls = selected && <div data-print-placement>
        <div data-placement-size>
            <NumberField label="Ширина, см" value={formatCm(selected.width)} min={.1} max={120} onChange={(v)=>setDimension("width",v)} />
            <NumberField label="Высота, см" value={formatCm(selected.height)} min={.1} max={120} onChange={(v)=>setDimension("height",v)} />
        </div>
        <label data-placement-toggle><input type="checkbox" checked={lockProportions} onChange={e=>setLockProportions(e.target.checked)}/> Сохранять пропорции</label>
        <details data-placement-exact><summary>Точное положение</summary>
            <div data-placement-coords>
                <NumberField label="Угол, °" value={selected.angle} min={-180} max={180} onChange={(angle)=>adjust({angle})}/>
                {selectedPiece&&<>
                <NumberField label="X, см" value={formatCm(selected.x)} min={-40} max={formatCm(selectedPiece.size[0])+40} onChange={x=>adjust({x:x*10})}/>
                <NumberField label="Y, см" value={formatCm(selected.y)} min={-40} max={formatCm(selectedPiece.size[1])+40} onChange={y=>adjust({y:y*10})}/>
                </>}
            </div>
            <label data-placement-toggle><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Привязка к сетке и центру</label>
        </details>
        {frame.layers.length>1&&<div data-placement-layer>
            <span>Порядок слоёв</span>
            <button type="button" disabled={selected.id===layerList[0]?.id} aria-label="Поднять слой" onClick={()=>reorder(1)}><ArrowUp size={18}/></button>
            <button type="button" disabled={selected.id===layerList.at(-1)?.id} aria-label="Опустить слой" onClick={()=>reorder(-1)}><ArrowDown size={18}/></button>
        </div>}
        <button type="button" data-placement-remove onClick={()=>{clearPrintPreview();remove();setEditingPrint(null);}}><Trash2 size={16}/> Удалить принт</button>
    </div>;

    const printSettings = selected?.printSource && !selected.mark ?
        <button type="button" className={styles.printSettings+" "+styles.primaryPrintSettings}
            data-print-editor aria-label="Настройки принта" title="Настройки принта" onClick={()=>{setPanel(null);setEditingPrint(selected.id);}}>
            <SlidersHorizontal size={23}/><span>Принт</span>
            {quality&&<i className={styles.printQualityDot} data-level={quality.level} aria-hidden="true"/>}
        </button> : selected?.mark ?
        <EditorPopover {...panelControl("print")} title={selected.name} side="top" wide
            trigger={<button type="button" className={styles.printSettings} aria-label="Параметры декора">
                <SlidersHorizontal size={19} />
            </button>}>
            <FinishControls tool={selected.mark.tool} onChange={tool => {
                if (selected.mark) adjust(makeMark(tool, globalPoints(selected, selected.mark.path), selected.part, selected.id));
            }} />
            <button type="button" className={styles.removeAction} onClick={() => {
                remove();
                setPanel(null);
            }}><Trash2 size={17} /> Удалить слой</button>
        </EditorPopover> : selected && <EditorPopover {...panelControl("print")} title="Параметры принта" side="top" wide
        trigger={<button type="button" className={styles.printSettings} aria-label="Параметры принта">
            <SlidersHorizontal size={catalog ? 19 : 15} /> {(!catalog || seamMode) && "Параметры"}
        </button>}>
        <div className={styles.printSizeFields} key={`size-${selected.id}`}>
            <NumberField label="Ширина, см" value={formatCm(selected.width)}
                min={.1} max={120} onChange={(value) => setDimension("width", value)} />
            <NumberField label="Высота, см" value={formatCm(selected.height)}
                min={.1} max={120} onChange={(value) => setDimension("height", value)} />
        </div>
        <label className={styles.popupCheck}><input type="checkbox" checked={lockProportions}
            onChange={(event) => setLockProportions(event.target.checked)} /> Сохранять пропорции</label>
        {!catalog && <button type="button" disabled={frame.layers.length >= MAX_LAYERS} onClick={() => {
            duplicate();
            setPanel(null);
        }}><CopyPlus size={17} /> Дублировать</button>}
        {frame.layers.length > 1 && <>
            <button type="button" disabled={selected.id === layerList[0]?.id}
                onClick={() => reorder(1)}><ArrowUp size={17} /> Поднять слой</button>
            <button type="button" disabled={selected.id === layerList.at(-1)?.id}
                onClick={() => reorder(-1)}><ArrowDown size={17} /> Опустить слой</button>
        </>}
        {!catalog && selected.text !== undefined && <button type="button" onClick={() => editText(selected.text)}>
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

    const tools = <EditorPopover {...panelControl("tools")} onOpenChange={open=>{
        if(open&&catalog&&placementOpen&&!drawing){
            const now=current.current,art=now.layers.find(layer=>layer.id===now.selected);
            if(art)focusLayerRegion(art);
        }
        setPanel(current=>open?"tools":current==="tools"?null:current);
    }} title="Инструменты" side={catalog?"left":"top"} align={catalog?"center":"end"} boundary={catalog?editAreaRef.current??undefined:undefined}
        trigger={<button type="button" className={styles.moreAction} aria-label={catalog ? "Слои и инструменты" : undefined}>
            {catalog ? <><Layers3 size={21} /></> : <><MoreHorizontal size={17} /> Ещё</>}
        </button>}>
        {!catalog && <button type="button" disabled={!canAdd} onClick={() => editText()}><Type size={17} /> Добавить текст</button>}
        {catalog && !riveting && parts.map(({ key, label }, index) => <button key={key} type="button" aria-pressed={frame.part === index}
                onClick={() => selectPart(index)}>{label}{frame.part === index && <Check size={16} />}</button>)}
        {canCheckSeam && <button type="button" onClick={() => openSeam(seamSide)}>Проверить шов</button>}
        {layerList.length > 0 && <div className={styles.layerList} role="group" aria-label="Слои">
            <p>Слои</p>
            {layerList.map((art) => <button className={styles.layerChoice} key={art.id} type="button"
                aria-pressed={art.id === frame.selected} onClick={() => selectLayer(art)}>
                <span><strong>{art.name}</strong><small>{parts[art.part].label}</small></span>
                {art.id === frame.selected && <Check size={16} />}
            </button>)}
        </div>}
        {selected?.printSource && <details className={styles.layerPlacement}>
            <summary>Размер и положение</summary>
            {placementControls}
        </details>}
    </EditorPopover>;
    function selectOnBoard(part: number, selected: string | null) {
        setHandlesVisible(Boolean(selected));
        if (part === current.current.part && !seamMode) focusPart(part);
        show({ ...current.current, part, selected });
    }
    function showDraft(layers: Artwork[]) {
        const art=layers.find(layer=>layer.id===current.current.selected);
        if(art?.printSource){
            const width=Math.round(art.width),height=Math.round(art.height),id=art.id;
            setDraftPrintSize(previous=>previous?.id===id&&previous.width===width&&previous.height===height?previous:{id,width,height});
        }
        const part = layers.find(layer => layer.id === current.current.selected)?.part ?? current.current.part;
        if (catalog && !seamMode && part !== (draftPart.current ?? current.current.part)) focusPart(part);
        draftPart.current = layers === current.current.layers ? null : part;
        preview.current?.update(layers);
    }

    function layerCost(art:Artwork):K52CostItem {
        const resized=editorSize?.id===art.id?editorSize:draftPrintSize?.id===art.id?draftPrintSize:art;
        const {width,height}=resized;
        const variant=DEFAULT_DECORATION_CATALOG.find(v=>v.id===art.catalogId);
        const base=art.priceBaseMm??(variant?priceBaseMm(variant.defaultWidth,variant.defaultHeight??variant.defaultWidth):art.printSource?uploadPriceBase(art.printSource.original):null);
        const price=art.mark||base===null?null:constructorDecorationPrice(art.catalogId??"custom",Math.max(width,height)/base);
        return {id:art.id,name:art.name,kind:!art.mark&&!art.text&&(Boolean(art.printSource)||variant?.categoryId==="prints"||!art.catalogId)?"print":"decor",thumbnail:art.image,location:parts[art.part]?.label,detail:art.mark?(art.mark.tool.kind==="rivets"?"Заклёпки":"Дистресс"):`${(width/10).toFixed(1)} × ${(height/10).toFixed(1)} см`,price};
    }
    const costItems:K52CostItem[]=frame.layers.map(layerCost);
    if(isCustomZip(frame.zip))costItems.push({id:"zip",kind:"decor",name:"Молния / пуллер",detail:"Индивидуальная комплектация",price:null});
    const selectedCost=selected?costItems.find(i=>i.id===selected.id):undefined;
    const costSubtotal=costItems.reduce((sum,i)=>sum+(i.price??0),0);
    const costPending=costItems.some(i=>i.price===null);
    const orderTotal=catalog?.basePrice===null||catalog?.basePrice===undefined?null:catalog.basePrice+costSubtotal;
    async function saveDesignDraft(){
        if(draftBusy||!catalog)return;
        if(!draftScope){setOrderMessage("Сохранение полного дизайна пока доступно в локальной тестовой версии.");return;}
        setDraftBusy(true);setOrderMessage("");
        try{
            const now=current.current;
            await saveLocalDesignDraft(draftScope,{frame:{zip:now.zip,part:now.part,layers:now.layers,selected:now.selected},
                files:visibleCatalogFiles,fabric:activeFabric.current,dimensions:dimensions.current,fit:catalog.fit,comment:catalog.comment});
            setDraftSaved(true);setOrderMessage("Дизайн сохранён на этом устройстве.");
        }catch{setOrderMessage("Не удалось сохранить черновик. Проверьте свободное место и попробуйте ещё раз.");}
        finally{setDraftBusy(false);}
    }
    async function restoreDesignDraft(){
        if(draftBusy||!draftScope||!catalog)return;
        setDraftBusy(true);setOrderMessage("");
        try{
            const draft=await readLocalDesignDraft(draftScope);
            if(!draft){setDraftSaved(false);setOrderMessage("Черновик не найден.");return;}
            if((frame.layers.length||catalog.comment)&&!window.confirm("Восстановить сохранённый дизайн вместо текущих несохранённых изменений?"))return;
            history.current={past:[],future:[]};
            setCatalogFiles(draft.files);show(draft.frame);setHandlesVisible(Boolean(draft.frame.selected));
            changeFabric(draft.fabric);changeDimensions(draft.dimensions,null);
            ignoredSizeRequest.current=catalog.sizeRequest;
            catalog.onFit(draft.fit);catalog.onComment(draft.comment);
            setRestoredDimensions(draft.dimensions);setRestoreVersion(v=>v+1);
            setOrderReview(false);setOrderMessage("Черновик восстановлен.");
        }catch{setOrderMessage("Не удалось открыть сохранённый дизайн.");}
        finally{setDraftBusy(false);}
    }
    function printPrice(id:string){
        const art=frame.layers.find(a=>a.catalogId===id);
        const price=art?layerCost(art).price:null;
        return price===null?"от "+formatK52Money(constructorDecorationPrice(id,1)):formatK52Money(price);
    }

    return (
        <main className={styles.workspace} hidden={!active} aria-label="Лекала" id="constructor-patterns"
            data-base-empty={!baseSelected||undefined} data-base-picker={basePickerExpanded&&baseCategory&&!dockCollapsed||undefined} data-dock-collapsed={dockCollapsed || undefined} data-main-dock={catalog ? true : undefined}
            data-sheet={catalog ? sheetKind : undefined} data-inline-print={Boolean(editedPrint?.printSource) || undefined}
            onKeyDown={(event) => {
                if(editingPrint)return;
                if (catalog && placementOpen && !qaPrintMode && (event.ctrlKey || event.metaKey) && event.code === "KeyZ" &&
                    !(event.target instanceof HTMLInputElement)) { event.preventDefault(); travel(event.shiftKey); return; }
                if (!catalog || event.key !== "Escape" || dockCollapsed || panel || catalogText) return;
                collapseDock();
            }}>
            <section ref={previewPane} id="k52-model-preview" className={styles.preview} aria-label="Примерка К52">
                {baseSelected&&<canvas ref={viewer} className={styles.model} tabIndex={0}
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
                    }} />}
                {!baseSelected&&<div className={styles.emptyBase} data-empty-base><button type="button" className={styles.chooseBaseCta} aria-expanded={!dockCollapsed} onClick={openBasePicker}><Shirt size={32} strokeWidth={1.4}/><strong>Выберите основу</strong><span>Открыть каталог</span></button></div>}
                {!catalog && <div className={styles.previewHeader}>
                    <button className={styles.back} type="button" ref={back} onClick={onClose}>
                        <ArrowLeft size={16} /> Украшения
                    </button>
                </div>}
                {baseSelected&&!ready && <div role="status" className={styles.loadState}>
                    {loadError || "Загружаем К52…"}
                    {loadError && <button type="button" onClick={() => {
                        setLoadError("");
                        setRetry((value) => value + 1);
                    }}>Повторить</button>}
                </div>}
                {ready && catalog && <>
                    <span className={styles.angleLabel}>{viewPart === 1 ? "Перед" : parts[viewPart].label}</span>
                    {!editedPrint?.printSource&&(section!=="order"||dockCollapsed)&&<K52OrderPill total={orderTotal} partial={costPending} active={section==="order"&&!dockCollapsed} onOpen={openOrder}/>}
                    <button type="button" className={styles.cameraLock} aria-pressed={cameraLocked}
                        aria-label={cameraLocked ? "Включить автоповорот" : "Отключить автоповорот"}
                        title={cameraLocked ? "Ракурс закреплён" : "Камера следует за деталями"}
                        onClick={() => {
                            if (!cameraLocked) preview.current?.stopCamera();
                            setCameraLocked(!cameraLocked);
                        }}>{cameraLocked ? <CameraOff size={20} /> : <Camera size={21} />}</button>
                    <button className={styles.turn} type="button" aria-label={viewPart === 0 ? "Показать перед" : "Показать спинку"}
                        onClick={() => focusPart(viewPart === 0 ? frontPart : 0, true)}><Rotate3D size={22} /></button>
                </>}
                {ready && !catalog && <button type="button" className={styles.resetCamera} title="Сбросить ракурс 3D"
                    aria-label="Сбросить ракурс 3D" onClick={resetCamera}><RotateCcw size={17} /></button>}
                {ready && dockCollapsed && <div className={styles.cameraShortcuts} role="group" aria-label="Ракурсы худи">
                    <button type="button" onClick={() => focusPart(frontPart, true)}>Перед</button>
                    <button type="button" onClick={() => focusPart(0, true)}>Спинка</button>
                    <button type="button" onClick={() => focusPart(3, true)}>Бок</button>
                </div>}
                {!catalog && (qaBicepActive || qaHemActive) && <span className={styles.basePreviewLabel}>{qaHemActive ?
                    (qaBicepActive ? "3D без изменения ширины рукава и низа QA" : "3D без изменения ширины низа QA") :
                    "3D без изменения ширины рукава QA"}</span>}
            </section>

            {!catalog && <div className={styles.dockBar} data-with-modes={Boolean(sizePreview) || undefined}>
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
            </div>}

            <div ref={catalog ? sheet : undefined} className={catalog ? styles.sheet : styles.legacyStack} id={catalog ? "k52-bottom-sheet" : undefined}
                hidden={catalog ? dockCollapsed&&!dockTransition : undefined} inert={catalog&&dockCollapsed||undefined}>
            {catalog && <div className={styles.sheetTop} hidden={Boolean(editedPrint?.printSource)}>
                <PatternDivider preview={previewPane} sheet={sheetKind} onCollapse={() => {if(editingPrint)closePrintEditor();collapseDock();}} />
                {section === "design" && !riveting && <div className={styles.sheetTabs} data-design-view={designView} role="group" aria-label="Дизайн худи">
                    <button type="button" aria-pressed={designView === "catalog"} onClick={openCatalog}>Каталог</button>
                    <button type="button" disabled={!baseSelected} aria-pressed={designView === "placement"} onClick={() => {
                        if (editingPrint)closePrintEditor();
                        prepareDesignTab("placement");
                        if (designView !== "placement") focusPlacement();
                        setDesignView("placement");
                        setPanel(null);
                    }}>Расположение</button>
                </div>}
                {placementOpen&&selectedCost&&catalog&&!riveting&&<div className={styles.livePrice} data-selected-cost>
                    <span>{selectedCost.price===null?"Цена уточняется":"Принт · "+formatK52Money(selectedCost.price)}</span>
                    {catalog.basePrice!==null&&<span>Итого · {costPending?"от ":""}{formatK52Money(catalog.basePrice+costSubtotal)}</span>}
                </div>}
            </div>}

            {catalog && placementOpen && riveting && <>
                <div className={styles.drawing} data-rivets>
                    <button type="button" onClick={openCatalog} title="Каталог" aria-label="Каталог"><ArrowLeft size={19} /></button>
                    <EditorPopover {...panelControl("stud")} title="Заклёпки" side="top" align="center" wide
                        trigger={<button type="button" className={styles.studControl} aria-label="Настроить заклёпки">
                            <i style={{ backgroundColor: stud.color }} />Ø {stud.diameter} · шаг {stud.step} мм <SlidersHorizontal size={16} />
                        </button>}>
                        <FinishControls tool={stud} onChange={tool => {
                            if (tool.kind !== "rivets") return;
                            setStud(tool);
                            setDrawing(tool);
                        }} />
                        <p className={styles.studHint}>Коснитесь ткани для одной заклёпки или проведите пальцем для ряда.</p>
                        <button type="button" onClick={() => setPanel(null)}><Check size={16} /> К расположению</button>
                    </EditorPopover>
                    <button type="button" onClick={() => { setDrawing(undefined); setHandlesVisible(true); }}><Check size={17} /> Готово</button>
                </div>
                <div className={styles.areas} role="group" aria-label="Участок для заклёпок">
                    {rivetAreas.map(([part, label]) => <button key={part} type="button"
                        aria-label={part > 2 ? parts[part].label : label} aria-pressed={rivetTarget?.part === part}
                        onClick={() => chooseRivetArea(part)}>{label}</button>)}
                </div>
            </>}
            {catalog && placementOpen && drawing?.kind === "distress" && <div className={styles.drawing}>
                <button type="button" onClick={openCatalog}><SlidersHorizontal size={16} />
                    Кисть {drawing.width} мм · {drawing.intensity}%
                </button>
                <button type="button" onClick={() => { setDrawing(undefined); setHandlesVisible(true); }}><Check size={17} /> Готово</button>
            </div>}
            {catalog && catalogOpen && (!baseCategory||!dockCollapsed) && <section className={styles.catalogPanel} data-dock-scroll aria-label="Каталог дизайна">
                <K52DesignCatalog baseCategory={baseCategory} basePickerExpanded={basePickerExpanded} baseSelected={baseSelected} onBaseCategory={openBasePicker} onChooseBase={chooseBase} finish={finish} catalog={{ ...catalog, onCategory: (category) => {
                    if (category === "zippers" || category === "pullers") focusPart(category === "zippers" ? 5 : 6);
                    else if (catalog.category === "zippers" || catalog.category === "pullers") focusPart(frame.part);
                    setBaseCategory(false);setBasePickerExpanded(false);
                    catalog.onCategory(category);
                    setNotice("");
                    setTextCategory(false);
                } }} isText={textCategory} onTextCategory={() => {
                    if (category === "zippers" || category === "pullers") focusPart(frame.part);
                    setBaseCategory(false);setBasePickerExpanded(false);
                    setTextCategory(true);
                }}
                    onText={(fontId, editable) => {
                        if (canAdd) setCatalogText({ ...DEFAULT_TEXT_DECORATION, fontId, ...(editable ? { editable, maxLength: 12 } : {}) });
                    }} fileTiles={visibleCatalogFiles} onRemoveUpload={removeCatalogPhoto} selected={new Set(frame.layers.flatMap(({ catalogId }) => catalogId ? [catalogId] : []))}
                    printPrice={printPrice} canAdd={canAdd} onAdd={chooseCatalogArtwork} onUpload={() => {
                        if (canAdd) input.current?.click();
                        else if (frame.layers.length >= MAX_LAYERS) setNotice(`Доступно до ${MAX_LAYERS} элементов.`);
                    }} />
                {notice && <p className={styles.notice} role="status">{notice}</p>}
            </section>}
            {catalog && section === "fabric" && <K52FabricPanel fabric={fabric} onChange={changeFabric} />}
            {catalog&&section==="order"&&<K52OrderPanel catalog={catalog} fabric={fabric} items={costItems} localPreview={Boolean(draftScope)} draftSaved={draftSaved} draftBusy={draftBusy} message={orderMessage}
                onSave={()=>void saveDesignDraft()} onRestore={()=>void restoreDesignDraft()} review={orderReview} onReview={()=>{setOrderReview(true);setOrderMessage("");}} onBack={()=>setOrderReview(false)} request={orderRequest} onReceiptToggle={onReceiptToggle}/>}

            {baseSelected&&sizePreview && <K52SizePanel key={restoreVersion} catalog={catalog?{...catalog,sizeRequest:restoreVersion&&catalog.sizeRequest===ignoredSizeRequest.current?undefined:catalog.sizeRequest}:undefined} visible={showSizePanel && (!catalog || !dockCollapsed)} printMode={qaPrintMode}
                active={active && (Boolean(catalog) || showSizePanel)}
                onDimensionsChange={changeDimensions} onAxisChange={focusDimension}
                onExportDecor={catalog && (isCustomZip(frame.zip) || frame.layers.some(art => art.mark)) ? exportDecor : undefined}
                onQaPrintChange={changeQaArtwork} onQaPrintFocus={focusQaPrint}
                fromCatalog={Boolean(catalog)} onOpenSketch={catalog ? openCatalog : () => openPrints(true)} onOpenQaPrint={() => openPrints(false)}
                onSaveSample={onSaveSample} savingSample={savingSample} lockDimensions={lockDimensions}
                initialDimensions={restoredDimensions??initialDimensions} initialCalculationId={restoredDimensions?undefined:initialK52?.calculationId}
                hasPreviewPrint={hasCatalogLayers} scratchScope={scratchScope}
                allowQaPrint={allowQaPrint} initialQaPrint={Boolean(initialK52?.fixturePrint)} allowQaPng={allowQaPng} initialQaPng={initialK52?.qaPng} />}
            <section id={showSizePanel || !placementOpen ? undefined : "k52-pattern-editor"} className={styles.panel}
                hidden={showSizePanel || !placementOpen} data-placing={catalog && !seamMode || undefined}
                data-pattern-pane aria-label="Редактор лекал">
                {(!catalog || seamMode) && <div className={styles.panelHeader}>
                    {mode !== "all" && <button type="button" className={styles.iconButton}
                        aria-label="Все лекала" title="Все лекала" onClick={openBoard}><ArrowLeft size={20} /></button>}
                    <div className={styles.heading}>
                        <h2>{seamMode ? "Проверка шва" : mode === "piece" ? parts[frame.part].label : "Лекала"}</h2>
                        {!catalog && mode === "all" && frame.layers.length === 0 && <p>Коснитесь нужной детали</p>}
                        {!catalog && mode === "piece" && piece && <p>{formatCm(piece.size[0])} × {formatCm(piece.size[1])} см</p>}
                    </div>
                    {qaPrintTools && !catalog && <button type="button" className={styles.partButton} aria-label="Печать по лекалу"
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
                </div>}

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
                    <div ref={editAreaRef} className={styles.editArea}>
                        <div className={styles.patternInertWrapper} inert={Boolean(editedPrint?.printSource)}>
                        {layout && <PatternBoard
                            layout={layout} part={frame.part} mode={mode} side={seamSide} paper={Boolean(catalog)} focusVersion={layerFocusVersion}
                            layers={frame.layers} selectedId={!catalog || handlesVisible ? frame.selected : null} snap={snap}
                            tool={drawing}
                            target={riveting ? rivetTarget : undefined} navigating={riveting && panning}
                            onAdd={(art) => {
                                const now = current.current;
                                if (!canAdd || now.layers.length >= MAX_LAYERS) return;
                                commit({ ...now, part: art.part, selected: art.id, layers: [...now.layers, art] });
                                if (now.layers.length + 1 === MAX_LAYERS) {
                                    setDrawing(undefined);
                                    setHandlesVisible(true);
                                    setNotice(`Доступно до ${MAX_LAYERS} слоёв`);
                                }
                            }}
                            onSelect={selectOnBoard}
                            onRemove={catalog ? id => remove(id) : undefined}
                            onPickPart={riveting ? chooseRivetArea : catalog && mode === "all" ? part => selectOnBoard(part, null) : selectPart}
                            onDraft={layers=>{
                                if(!placementHintDismissed&&layers.some(art=>{
                                    const before=current.current.layers.find(item=>item.id===art.id);
                                    return before&&!art.mark&&(Math.abs(before.x-art.x)>1||Math.abs(before.y-art.y)>1||before.part!==art.part);
                                }))setPlacementHintDismissed(true);
                                showDraft(layers);
                            }} onReset={openBoard}
                            onEnlarge={() => riveting ? chooseRivetArea(frame.part) : selectPart(frame.part)}
                            tools={catalog && !seamMode && <>
                                {riveting && <button type="button" aria-label="Перемещать поле" aria-pressed={panning}
                                    title="Перемещать поле" disabled={!rivetTarget} onClick={() => setPanning(!panning)}>
                                    <Hand size={20} />
                                </button>}
                                <button type="button" disabled={!history.current.past.length} aria-label="Отменить действие"
                                    title="Отменить" onClick={() => travel(false)}><Undo2 size={20} /></button>
                                <button type="button" disabled={!history.current.future.length} aria-label="Повторить действие"
                                    title="Повторить" onClick={() => travel(true)}><Redo2 size={20} /></button>
                                {(!riveting || layerList.length > 0) && tools}
                                {!drawing && handlesVisible && printSettings}
                            </>}
                            onCommit={(art) => {
                                const now = current.current;
                                const before=now.layers.find(item=>item.id===art.id);
                                if(before&&!art.mark&&(before.x!==art.x||before.y!==art.y||before.part!==art.part))setPlacementHintDismissed(true);
                                commit({ ...now, part: art.part, selected: art.id, layers: now.layers.map((item) => item.id === art.id ? art : item) });
                            }} />}
                        {catalog&&placementOpen&&!drawing&&!editedPrint?.printSource&&!editingText&&!placementHintDismissed&&
                            <div className={styles.placementHint} data-placement-hint role="status"><span>{frame.layers.some(art=>!art.mark)?"Перетащите принт на нужное место":"Добавьте принт в каталоге"}</span></div>}
                        </div>
                        {editingText && <form className={styles.textForm} onSubmit={saveText}>
                            <label htmlFor="k52-text">Текст принта</label>
                            <input id="k52-text" autoFocus maxLength={70} value={text} onChange={(event) => setText(event.target.value)} />
                            <div>
                                <button type="button" onClick={() => setEditingText(false)}>Отмена</button>
                                <Button type="submit" className={styles.primaryAction} disabled={!text.trim()}>Применить</Button>
                            </div>
                        </form>}
                        {active && editedPrint?.printSource && <K52PrintEditor key={editedPrint.id}
                            source={editedPrint.printSource} name={editedPrint.name} widthMm={editorSize?.id===editedPrint.id?editorSize.width:editedPrint.width} heightMm={editorSize?.id===editedPrint.id?editorSize.height:editedPrint.height}
                            initialImage={editedPrint.image} initialQuality={quality ?? undefined}
                            onShrink={shrinkPrint}
                            onPreview={image=>updatePrintPreview(editedPrint.id,image)}
                            onClose={closePrintEditor} onApply={(source,image)=>{
                                const size=editorResize.current;
                                clearPrintPreview();
                                const now=current.current;
                                commit({...now,layers:now.layers.map(art=>art.id===editedPrint.id?{...art,image,printSource:source,...(size?.id===art.id?{width:size.width,height:size.height}:{})}:art)});
                                setEditingPrint(null);
                            }}/>}
                    </div>
                </div>

                {notice && <p className={styles.notice} role="status">{notice}</p>}
                {(!catalog || seamMode) && <div className={styles.actions} data-seam={seamMode || undefined}>
                    {seamMode ? <>
                        {selected && selected.part < 3 && <label className={styles.wrapSwitch}>
                            <input type="checkbox" checked={selected.wrap} onChange={(event) => adjust({ wrap: event.target.checked })} />
                            <span>Перенос принта через шов</span>
                        </label>}
                        {!catalog && <Button type="button" variant={selected ? "outline" : "default"}
                            className={selected ? styles.secondaryAction : styles.primaryAction} disabled={!canAdd}
                            onClick={() => add(testImage(), "Полосы", undefined, true)}>Тестовый принт</Button>}
                        {printSettings}
                    </> : <>
                        {!catalog && <Button type="button" className={styles.primaryAction} disabled={!canAdd} loading={uploading} onClick={() => {
                            setPanel(null);
                            input.current?.click();
                        }}><ImagePlus size={17} /> {frame.layers.length >= MAX_LAYERS ? "Лимит принтов" : "Загрузить принт"}</Button>}
                        {printSettings}
                        {tools}
                    </>}
                </div>}

            </section>
            </div>
            {catalog && !editedPrint?.printSource && <K52Navigation baseSelected={baseSelected} current={section} expanded={!dockCollapsed} onSelect={selectSection} />}
            <input ref={input} type="file" hidden multiple={Boolean(catalog)} aria-label={catalog ? "Загрузить дизайн" : undefined}
                accept="image/png,image/jpeg,image/webp" onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    if (catalog) void uploadCatalogFiles(files);
                    else void upload(files[0]);
                }} />
            {active && catalogText && createPortal(<TextDecorationEditor initialValue={catalogText} editing={false}
                onClose={() => setCatalogText(undefined)} onSave={({ src, text, width,height }) => void addCatalogText(src, text,width,height)} />, document.body)}
        </main>
    );
}

function EditorPopover({ trigger, title, side, align = "end", wide, children, open, onOpenChange, industrial,boundary }: {
    industrial: boolean;
    trigger: ReactElement;
    title: string;
    side: "top" | "bottom" | "left";
    boundary?:Element;
    align?: "start" | "center" | "end";
    wide?: boolean;
    children: ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    return <Popover.Root open={open} onOpenChange={onOpenChange}>
        <Popover.Trigger render={trigger} />
        <Popover.Portal>
            <Popover.Positioner className={styles.popoverPositioner} side={side} align={align} sideOffset={7} collisionPadding={9} collisionBoundary={boundary} collisionAvoidance={boundary?{side:"none",align:"shift",fallbackAxisSide:"none"}:undefined}>
                <Popover.Popup data-industrial={industrial || undefined} className={wide ? styles.popup + " " + styles.popupWide : styles.popup}>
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
