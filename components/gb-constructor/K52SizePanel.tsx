"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, Download } from "lucide-react";
import { DEFAULT_SIZE_DIMENSIONS } from "@/lib/gb-constructor/constants";
import { getFitRangeForSize } from "@/lib/gb-constructor/utils/constructor";
import type { K52Catalog } from "./K52PatternDock";
import {
    baseK52Dimensions, isK52QaAxis, k52AxisNames, k52QaAxes as k52Axes, k52FileName, k52PatternQuery, sameK52Dimensions,
    k52PrintHeightMm, k52PrintWidthLimits, k52QaPrintPanels, k52QaPrintSize,
    k52ScratchKey, readK52Scratch, writeK52Scratch,
    type K52Axis, type K52Dimensions, type K52Selection, type K52QaPrintPanel, type K52QaPrintPreview, type K52QaPng, type K52PrintPixels,
} from "@/lib/gb-constructor/k52-dimensions";
import { k52IssueMessage, parseK52PatternIssue, type K52PatternIssue } from "@/lib/gb-constructor/k52-pattern-issue";
import { artworkImage } from "@/lib/gb-constructor/pattern-renderer/layout";
import { k52SleeveProjectionSchema, type K52SleeveProjection } from "@/lib/gb-constructor/pattern-renderer/k52-sleeve-projection";
import K52PrintBoard, { type K52PrintPlacement } from "./K52PrintBoard";
import styles from "./K52SizePanel.module.css";

type Piece = {
    id: string;
    label: string;
    body: boolean;
    sleeve: boolean;
    cut: string;
    seam: string | null;
    baseCut: string | null;
    labelX: number;
    labelY: number;
};

type Calculation = {
    calculationId: string;
    dimensions: K52Dimensions;
    limits: Partial<Record<K52Axis, number>>;
    sleeveProjection?: K52SleeveProjection;
    bicepAudit?: { mode:"qa-2d-only"; stationMm:number; sleeves:{piece:string;actual_width_mm:number;baseline_width_mm:number}[] };
    hemAudit?: { mode:"qa-only"; half_width_mm:number; dxf_hem_change_mm:number; waistband_sewing_span_mm:number };
    bodyView: [number, number, number, number];
    sleeveView: [number, number, number, number];
    allView: [number, number, number, number];
    pieces: Piece[];
    release: false;
};

const cm = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const absoluteCm = new Intl.NumberFormat("ru-RU",{maximumFractionDigits:1});
const printCm = new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2});
const route = "/api/k52/pattern";
const bodyAxes: readonly K52Axis[]=["lengthMm","widthMm","hemMm"];
const sleeveAxes: readonly K52Axis[]=["sleeveMm","bicepMm"];
const qaShort:Record<K52Axis,string>={lengthMm:"Длина",widthMm:"Ширина",hemMm:"Низ QA",sleeveMm:"Длина",bicepMm:"Ширина QA"};
const summaryLabels:Record<K52Axis,string>={lengthMm:"Длина",widthMm:"Ширина",hemMm:"Низ",sleeveMm:"Длина",bicepMm:"Ширина"};
const starterDimensions = {
    base:{ title:"Базовые мерки", dimensions:baseK52Dimensions },
    changed:{ title:"Шире корпус, короче рукав", dimensions:{ lengthMm:20,widthMm:25,sleeveMm:-30,bicepMm:15,hemMm:20 } },
} satisfies Record<string,{ title:string; dimensions:K52Dimensions }>;

class K52RequestError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
}

type K52Failure = { kind: "incompatible" | "invalid" | "unavailable" | "stale"; message: string };
type CheckedPng = { scene: K52QaPrintPreview; artwork: HTMLCanvasElement; originalId: string; calculationId: string; key: string };
type PrintOutline = Pick<K52QaPrintPreview, "panel" | "outline" | "viewBox">;

function printOutlineFromCalculation(calculation: Calculation | null, panel: K52QaPrintPanel): PrintOutline | null {
    const seam = calculation?.pieces.find(piece => piece.id === panel)?.seam;
    if (!seam) return null;
    const points = Array.from(seam.matchAll(/[ML](-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g), match => [Number(match[1]), Number(match[2])]);
    if (points.length < 3) return null;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys);
    const center = (left + right) / 2;
    return {
        panel,
        outline: points.map(([x, y]) => [x - center, y - top]),
        viewBox: [left - center - 8, -8, right - left + 16, Math.max(...ys) - top + 16],
    };
}

function initialPrintPosition(panel: K52QaPrintPanel) {
    const {xFromCenterMm,downFromTopMm}=k52QaPrintPanels[panel];
    return {panel:panel === "back" ? undefined : panel,xFromCenterMm,downFromTopMm};
}
class K52PatternError extends Error {
    constructor(readonly issue: K52PatternIssue) { super(k52IssueMessage(issue)); }
}
async function patternError(response: Response) {
    return new K52PatternError(parseK52PatternIssue(response.status, await response.json().catch(() => null)));
}

async function responseError(response: Response) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    return new K52RequestError(body?.error || "Не удалось получить лекала.", response.status);
}

const fitLabels: Record<K52Axis, string> = {
    lengthMm: "Длина", widthMm: "Ширина", sleeveMm: "Длина рукава",
    bicepMm: "Ширина рукава", hemMm: "Ширина по низу",
};

// Flat K52 seam measurements in mm. Width is half the sewn control section.
function garmentBase(dimensions: K52Dimensions, result: Calculation | null): Record<K52Axis, number> {
    const sleeve = result?.sleeveProjection?.sleeve1;
    return {
        lengthMm: 765.01, widthMm: 711.62845,
        sleeveMm: sleeve ? (sleeve.lengthEndMm - sleeve.lengthStartMm) / .30 : 649.56,
        bicepMm: result?.bicepAudit?.sleeves[0]?.baseline_width_mm ?? 594.266,
        // The hem follows body width. Use the audited section when a custom hem is active.
        hemMm: result?.hemAudit ? result.hemAudit.half_width_mm - (result.dimensions.hemMm ?? 0)
            : 660 + dimensions.widthMm * .92745,
    };
}

// Trial grading uses the catalogue's increments around M. Only the deltas enter the K52 solver.
function fitPreset(size: string) {
    const target = DEFAULT_SIZE_DIMENSIONS[size];
    const base = DEFAULT_SIZE_DIMENSIONS.M;
    return { lengthMm: 10 * (target.heightCm - base.heightCm), widthMm: 10 * (target.widthCm - base.widthCm) };
}

function FitScale({ label, min, max, value, start, base, disabled, onChange }: {
    label: string; min: number; max: number; value: number; start: number;
    base?: number; disabled?: boolean; onChange(value: number): void;
}) {
    const text = absoluteCm.format(base === undefined ? value : (base + value) / 10);
    return <label className={styles.measure}>
        <span>{label}</span><output>{text} см</output>
        <span className={styles.track}>
            <i aria-hidden="true" style={{ left: `${100 * (start - min) / (max - min)}%` }} />
            <input type="range" min={min} max={max} step={base === undefined ? 1 : 5} value={value}
                disabled={disabled} aria-label={label} aria-valuetext={`${text} см`}
                onChange={event => onChange(event.currentTarget.valueAsNumber)} />
        </span>
    </label>;
}

export default function K52SizePanel({ catalog, visible, printMode, active, onDimensionsChange, onAxisChange, onQaPrintChange, onQaPrintFocus, onOpenSketch, onOpenQaPrint, onSaveSample, savingSample, lockDimensions, initialDimensions, initialCalculationId, hasPreviewPrint, allowQaPrint, initialQaPrint, allowQaPng, initialQaPng, scratchScope, fromCatalog, onExportDecor }:  {
    visible: boolean;
    printMode: boolean;
    active: boolean;
    onDimensionsChange: (dimensions: K52Dimensions, projection?: K52SleeveProjection | null) => void;
    onAxisChange: (axis: K52Axis) => void;
    onQaPrintChange?: (print?: K52QaPng, artwork?: HTMLCanvasElement) => void;
    onQaPrintFocus?: (panel: K52QaPrintPanel) => void;
    onOpenSketch: () => void;
    onExportDecor?: () => void;
    fromCatalog?: boolean;
    catalog?: Pick<K52Catalog, "fit" | "onFit" | "sizes" | "pickSize" | "sizeRequest">;
    onOpenQaPrint: () => void;
    onSaveSample?: (selection: K52Selection, scratchKey?:string) => Promise<void>;
    savingSample?: boolean;
    lockDimensions?: boolean;
    initialDimensions?: K52Dimensions;
    initialCalculationId?: string;
    hasPreviewPrint?: boolean;
    allowQaPrint?: boolean;
    initialQaPrint?: boolean;
    allowQaPng?: boolean;
    initialQaPng?: K52QaPng;
    scratchScope?: string;
}) {
    const [dimensions, setDimensions] = useState(initialDimensions ?? baseK52Dimensions);
    const [expanded, setExpanded] = useState(false);
    const [technical, setTechnical] = useState(false);
    const [axis, setAxis] = useState<K52Axis>("lengthMm");
    const lastAxis=useRef<{body:K52Axis;sleeve:K52Axis}>({body:"lengthMm",sleeve:"sleeveMm"});
    const [calculation, setCalculation] = useState<Calculation | null>(null);
    const [all, setAll] = useState(false);
    const [starter, setStarter] = useState<keyof typeof starterDimensions>("base");
    const [beforeStarter, setBeforeStarter] = useState<K52Dimensions>();
    const [invalidatedId, setInvalidatedId] = useState<string>();
    const [retry, setRetry] = useState(0);
    const [failure, setFailure] = useState<K52Failure | null>(null);
    const [downloadError, setDownloadError] = useState("");
    const [fixturePrint,setFixturePrint]=useState(Boolean(initialQaPrint));
    const [png,setPng]=useState<K52QaPng|undefined>(initialQaPng);
    const [printPanel,setPrintPanel]=useState<K52QaPrintPanel>(initialQaPng?.panel ?? "back");
    const [pngSource,setPngSource]=useState<(K52PrintPixels & { originalId:string })>();
    const [pngBusy,setPngBusy]=useState(false);
    const [pngError,setPngError]=useState("");
    const [pngPreview,setPngPreview]=useState<CheckedPng>();
    const pngInput=useRef<HTMLInputElement>(null);
    const pngWork=useRef(false);
    const restoredPng=useRef(false);
    const [downloading, setDownloading] = useState(false);
    const currentDimensions = useRef(initialDimensions ?? baseK52Dimensions);
    const sampleInFlight = useRef(false);
    const currentDownload = useRef<AbortController | null>(null);
    const scratch = useRef<{key:string; edited:boolean} | undefined>(undefined);
    const [recoverFit,setRecoverFit]=useState<ReturnType<typeof readK52Scratch>>();
    const [tabEdited,setTabEdited]=useState(false);
    useEffect(()=>{
        setRecoverFit(undefined);
        setTabEdited(false);
        if (!scratchScope) { scratch.current=undefined; return; }
        const key=k52ScratchKey(scratchScope);
        if(!key)return;
        scratch.current={key,edited:false};
        const nav=window.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming|undefined;
        if(nav?.type==="reload") setRecoverFit(readK52Scratch(key));
        return()=>{scratch.current=undefined;};
    },[scratchScope]);
    const latest = calculation && calculation.calculationId !== invalidatedId && sameK52Dimensions(calculation.dimensions, dimensions) ? calculation : null;
    const limit = calculation?.limits[axis] ?? k52Axes[axis].limit;
    const value = dimensions[axis] ?? 0;
    const sleeve = axis === "sleeveMm" || axis === "bicepMm";
    const shownAxes = k52AxisNames(Boolean(allowQaPrint)).filter(key=>!isK52QaAxis(key) || Boolean(calculation?.limits[key]));
    const grouped=Boolean(allowQaPrint);
    const canOfferStarter=grouped && shownAxes.length===5;
    const proposed:K52Dimensions=starterDimensions[starter].dimensions;
    const groupedAxes=(sleeve ? sleeveAxes : bodyAxes).filter(key=>shownAxes.includes(key));
    const pending = !latest && !failure;
    const pngKey=png && latest ? JSON.stringify([png,latest.calculationId]) : "";
    const pngReady=Boolean(allowQaPng && pngKey && pngPreview?.key===pngKey);
    const pngPixels = pngSource?.originalId === png?.originalId ? pngSource : undefined;
    const pngWidth = pngPixels && k52PrintWidthLimits(pngPixels);
    const pngWidthOutOfRange = Boolean(png && pngWidth && !(png.widthMm >= pngWidth.min && png.widthMm <= pngWidth.max));
    const placeablePng = png && !pngWidthOutOfRange && Number.isFinite(png.xFromCenterMm) && Number.isFinite(png.downFromTopMm) ? png : undefined;
    const previewForFile = placeablePng && pngPreview?.originalId === placeablePng.originalId ? pngPreview : undefined;
    const layoutOutline = useMemo(() => printOutlineFromCalculation(calculation, printPanel), [calculation, printPanel]);
    const checkedOutline = previewForFile?.calculationId === calculation?.calculationId &&
        previewForFile?.scene.panel === printPanel ? previewForFile.scene : undefined;
    const printOutline = checkedOutline ?? layoutOutline;
    const printScene = printOutline && previewForFile ? {
        ...printOutline, image: previewForFile.scene.image, pixels: previewForFile.scene.pixels,
    } : undefined;

    useEffect(() => {
        if (active && allowQaPng && !hasPreviewPrint && previewForFile) onQaPrintChange?.(placeablePng, previewForFile.artwork);
        else onQaPrintChange?.();
    }, [active, allowQaPng, hasPreviewPrint, onQaPrintChange, placeablePng, previewForFile]);

    async function verifyPng(candidate:K52QaPng, fit:Calculation) {
        const response=await fetch("/api/design/k52-qa-cad-preview",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},
            body:JSON.stringify({qaPng:candidate,dimensions:fit.dimensions,calculationId:fit.calculationId})});
        if(!response.ok) throw await responseError(response);
        const scene:K52QaPrintPreview=await response.json();
        if (scene.panel !== (candidate.panel ?? "back")) throw new Error("Результат проверки относится к другой детали.");
        const artwork=pngPreview?.scene.image === scene.image ? pngPreview.artwork : await artworkImage(scene.image);
        setPngSource({originalId:candidate.originalId,...scene.pixels});
        setPngPreview({scene,artwork,originalId:candidate.originalId,calculationId:fit.calculationId,key:JSON.stringify([candidate,fit.calculationId])});
    }

    async function importPng(file:File|undefined) {
        if(!allowQaPng || !file || lockDimensions || sampleInFlight.current || pngWork.current) return;
        pngWork.current=true;
        setPngBusy(true);
        setPngError("");
        onQaPrintFocus?.(printPanel);
        try {
            const response=await fetch("/api/design/k52-qa-png",{method:"POST",body:file});
            if(!response.ok) throw await responseError(response);
            const {originalId,width,height}=await response.json();
            if (typeof originalId !== "string" || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
                throw new Error("Не удалось определить пропорции PNG.");
            }
            const limits = k52PrintWidthLimits({width,height});
            const widthMm = Math.max(limits.min,Math.min(limits.max,k52QaPrintSize.startingWidthMm));
            const candidate={originalId,widthMm,heightMm:k52PrintHeightMm(widthMm,{width,height}),...initialPrintPosition(printPanel)};
            setPngSource({originalId,width,height});
            setPng(candidate);
            setFixturePrint(false);
            setPngPreview(undefined);
            if(latest) await verifyPng(candidate,latest);
        } catch(error){setPngError(error instanceof Error ? error.message : "Не удалось загрузить учебный PNG.");}
        finally{pngWork.current=false;setPngBusy(false);}
    }

    async function checkPlacement(candidate:K52QaPng,fit:Calculation) {
        pngWork.current=true;
        setPngBusy(true);
        setPngError("");
        try {
            await verifyPng(candidate,fit);
        } catch(error){
            setPngError(error instanceof Error ? error.message : "Не удалось проверить размещение PNG.");
            const key=JSON.stringify([candidate,fit.calculationId]);
            setPngPreview(previous => previous?.key === key ? {...previous,key:""} : previous);
        }
        finally{pngWork.current=false;setPngBusy(false);}
    }

    useEffect(() => {
        if (!active || !printMode || !allowQaPng || lockDimensions || hasPreviewPrint || !initialQaPng || !latest ||
            png !== initialQaPng || latest.calculationId !== initialCalculationId || pngPreview || restoredPng.current || pngWork.current) return;
        restoredPng.current = true;
        void checkPlacement(initialQaPng, latest);
    }, [active, printMode, allowQaPng, lockDimensions, hasPreviewPrint, initialQaPng, initialCalculationId, latest, png, pngPreview]);

    async function selectPrintPanel(panel:K52QaPrintPanel) {
        if (panel === printPanel || lockDimensions || pngWork.current || sampleInFlight.current) return;
        setPrintPanel(panel);
        onQaPrintFocus?.(panel);
        setPngError("");
        if (!png) return;
        const candidate={...png,...initialPrintPosition(panel)};
        setPng(candidate);
        if (latest && !pngWidthOutOfRange) await checkPlacement(candidate,latest);
    }

    function previewPng() {
        if(!allowQaPng || !png || !latest || pngWidthOutOfRange || lockDimensions || sampleInFlight.current || pngWork.current) return;
        onQaPrintFocus?.(printPanel);
        void checkPlacement(png,latest);
    }

    function changePngPlacement(position:Partial<K52PrintPlacement>) {
        if (lockDimensions || pngWork.current || sampleInFlight.current) return;
        setPng(previous => previous && {...previous,...position});
        setPngError("");
    }

    useEffect(() => {
        if (!active || latest || failure) return;
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            try {
                const response = await fetch(`${route}?${k52PatternQuery(dimensions)}`, { signal: controller.signal });
                if (!response.ok) throw await patternError(response);
                const result: Calculation = await response.json();
                if (result.release !== false || !result.dimensions || !sameK52Dimensions(result.dimensions, dimensions) || !result.calculationId) {
                    throw new K52PatternError({ code:"stale" });
                }
                if (!controller.signal.aborted && sameK52Dimensions(currentDimensions.current, dimensions)) {
                    setFailure(null);
                    setInvalidatedId(undefined);
                    setDownloadError("");
                    const projection = k52SleeveProjectionSchema.safeParse(result.sleeveProjection).data;
                    setCalculation({ ...result, sleeveProjection: projection });
                    onDimensionsChange(result.dimensions, projection ?? null);
                }
            } catch (error) {
                if (!controller.signal.aborted && sameK52Dimensions(currentDimensions.current, dimensions)) {
                    const issue = error instanceof K52PatternError ? error.issue : { code: "unavailable" } as const;
                    const kind = issue.code === "seam" || issue.code === "geometry" ? "incompatible"
                        : issue.code === "stale" || issue.code === "unavailable" ? issue.code : "invalid";
                    setFailure({ kind, message: k52IssueMessage(issue) });
                    if (kind !== "unavailable" && calculation) onDimensionsChange(calculation.dimensions);
                }
            }
        }, calculation ? 95 : 0);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [active, calculation, dimensions, latest, retry, failure]);

    function retryCalculation() {
        setFailure(null);
        setDownloadError("");
        setRetry(value => value + 1);
    }
    const needsRetry = failure?.kind === "unavailable" || failure?.kind === "stale";

    useEffect(() => () => currentDownload.current?.abort(), []);

    function selectAxis(key:K52Axis) {
        lastAxis.current[sleeveAxes.includes(key) ? "sleeve" : "body"]=key;
        setAxis(key);
        onAxisChange(key);
        if(scratch.current?.edited)writeK52Scratch(scratch.current.key,{axis:key,dimensions:currentDimensions.current});
    }
    function selectGroup(group:"body"|"sleeve") {
        const previous=lastAxis.current[group];
        selectAxis(shownAxes.includes(previous) ? previous : group==="body" ? "lengthMm" : "sleeveMm");
    }

    function applyDimensions(next:K52Dimensions,remember=true,activeAxis=axis) {
        currentDownload.current?.abort();
        currentDimensions.current = next;
        setDimensions(next);
        onDimensionsChange(next);
        setFailure(null);
        setDownloadError("");
        if(scratch.current && remember) {
            scratch.current.edited=true;
            setTabEdited(true);
            setRecoverFit(undefined);
            writeK52Scratch(scratch.current.key,{ axis:activeAxis, dimensions:next });
        }
    }

    const request = catalog?.sizeRequest;
    useEffect(() => {
        if (!request || !DEFAULT_SIZE_DIMENSIONS[request.size] || sampleInFlight.current || lockDimensions || pngWork.current) return;
        const next = { ...currentDimensions.current, ...fitPreset(request.size) };
        if (sameK52Dimensions(next, currentDimensions.current)) return;
        setBeforeStarter(undefined);
        selectAxis("lengthMm");
        applyDimensions(next, true, "lengthMm");
    }, [request]);

    function restoreTabFit() {
        if(!recoverFit || !latest || lockDimensions || savingSample || sampleInFlight.current || pngWork.current) return;
        const nextAxis=shownAxes.includes(recoverFit.axis) ? recoverFit.axis : "lengthMm";
        if ((recoverFit.dimensions.bicepMm && !shownAxes.includes("bicepMm")) ||
            (recoverFit.dimensions.hemMm && !shownAxes.includes("hemMm"))) return;
        setBeforeStarter(undefined);
        selectAxis(nextAxis);
        applyDimensions(recoverFit.dimensions,true,nextAxis);
    }

    function discardTabFit() {
        if(!scratch.current || lockDimensions || savingSample || sampleInFlight.current || pngWork.current) return;
        writeK52Scratch(scratch.current.key,undefined);
        scratch.current.edited=false;
        if(tabEdited) {
            setBeforeStarter(undefined);
            selectAxis("lengthMm");
            applyDimensions(initialDimensions ?? baseK52Dimensions,false);
        }
        setTabEdited(false);
        setRecoverFit(undefined);
    }

    function selectValue(value: number) {
        if (sampleInFlight.current || lockDimensions) return;
        setBeforeStarter(undefined);
        applyDimensions({ ...currentDimensions.current, [axis]: value });
    }

    function applyStarter() {
        if (!canOfferStarter || !latest || lockDimensions || savingSample || sampleInFlight.current || pngWork.current ||
            !sameK52Dimensions(currentDimensions.current,latest.dimensions) || sameK52Dimensions(latest.dimensions,proposed)) return;
        setBeforeStarter({ ...currentDimensions.current });
        applyDimensions({ ...proposed });
    }

    function undoStarter() {
        if (!beforeStarter || lockDimensions || savingSample || sampleInFlight.current || pngWork.current) return;
        applyDimensions(beforeStarter);
        setBeforeStarter(undefined);
    }

    function restoreLastGood() {
        if (!calculation || sampleInFlight.current || lockDimensions) return;
        setBeforeStarter(undefined);
        applyDimensions(calculation.dimensions);
    }

    async function saveSample() {
        if (!latest || !onSaveSample || savingSample || hasPreviewPrint || sampleInFlight.current || pngWork.current || (png && !pngReady) ||
            !sameK52Dimensions(currentDimensions.current, latest.dimensions)) return;
        sampleInFlight.current = true;
        try { await onSaveSample({ dimensions: latest.dimensions, calculationId: latest.calculationId,
            ...(allowQaPrint && fixturePrint ? {fixturePrint:"k52-qa-back-80x50-v1"} : {}),
            ...(png && pngReady ? {qaPng:png} : {}), },scratch.current?.key); }
        finally { sampleInFlight.current = false; }
    }

    async function download() {
        if (!latest || currentDownload.current || !sameK52Dimensions(currentDimensions.current, latest.dimensions)) return;
        const controller = new AbortController();
        currentDownload.current = controller;
        setDownloading(true);
        setDownloadError("");
        try {
            const query = k52PatternQuery(dimensions);
            query.set("format", "dxf");
            query.set("calculationId", latest.calculationId);
            const response = await fetch(`${route}?${query}`, { signal: controller.signal });
            if (response.status === 409 && !controller.signal.aborted) {
                setInvalidatedId(latest.calculationId);
                setFailure({ kind:"stale", message:k52IssueMessage({code:"stale"}) });
                return;
            }
            if (!response.ok) throw await patternError(response);
            const file = await response.blob();
            if (controller.signal.aborted || !sameK52Dimensions(currentDimensions.current, dimensions)) return;
            const href = URL.createObjectURL(file);
            const link = document.createElement("a");
            link.href = href;
            link.download = k52FileName(dimensions);
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
        } catch (error) {
            if (!controller.signal.aborted) setDownloadError(error instanceof Error ? error.message : "Скачивание не удалось.");
        } finally {
            currentDownload.current = null;
            setDownloading(false);
        }
    }

    useEffect(() => {
        if (!visible || printMode) {
            setTechnical(false);
            setExpanded(false);
        }
    }, [visible, printMode]);

    if (catalog && !printMode && !technical) {
        const { fit, onFit } = catalog;
        const range = getFitRangeForSize(fit.selectedSize);
        const disabled = Boolean(lockDimensions || pngBusy || sampleInFlight.current);
        const bases = garmentBase(dimensions, calculation);
        const scale = (key: K52Axis) => {
            const limit = calculation?.limits[key] ?? k52Axes[key].limit;
            return <FitScale key={key} label={fitLabels[key]} min={-limit} max={limit} start={0}
                value={dimensions[key] ?? 0} base={bases[key]} disabled={disabled}
                onChange={mm => {
                    if (sampleInFlight.current || lockDimensions || pngWork.current) return;
                    if (axis !== key) selectAxis(key);
                    setBeforeStarter(undefined);
                    applyDimensions({ ...currentDimensions.current, [key]: mm }, true, key);
                }} />;
        };
        return <section id={visible ? "k52-pattern-editor" : undefined} aria-label="Посадка К52" hidden={!visible}
            data-pattern-pane data-dock-scroll data-expanded={expanded || undefined} className={styles.mobileFit}>
            <div className={styles.sizes} role="group" aria-label="Готовые размеры">
                {catalog.sizes.map(({ size, stock }) => <button key={size} type="button" disabled={disabled || stock < 1}
                    aria-pressed={fit.selectedSize === size} onClick={() => catalog.pickSize(size)}>{size}</button>)}
            </div>
            {scale("lengthMm")}
            <span className={styles.heightHint}>Рекомендуемый рост для {fit.selectedSize} · {range.length.defaultValue} см</span>
            {scale("widthMm")}
            <button type="button" className={styles.more} aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}>Больше параметров <ChevronDown size={17} /></button>
            {expanded && <>
                <p>Пробная сетка размеров. Длина корпуса и рукава указана без пояса и манжет.</p>
                {shownAxes.filter(key => key !== "lengthMm" && key !== "widthMm").map(scale)}
                {shownAxes.some(isK52QaAxis) && <p>Ширину рукава и низа можно проверить на плоских лекалах. 3D показывает исходную ширину этих деталей.</p>}
                <button type="button" className={styles.verify} onClick={() => setTechnical(true)}>Проверка лекал и DXF</button>
                {allowQaPng && onSaveSample && <button type="button" className={styles.verify} disabled={hasPreviewPrint}
                    onClick={onOpenQaPrint}>Точное размещение PNG</button>}
                {hasPreviewPrint && allowQaPng && <p>Для проверки одного PNG удалите слои эскиза и верните исходную молнию.</p>}
                <div role="group" aria-label="Анкета размера" className={styles.profile}>
                    <h3>Анкета размера {fit.selectedSize}</h3>
                    <p>Эти мерки сохраняются отдельно и не меняют лекала К52.</p>
                    <FitScale label="Рост" {...range.length} start={range.length.defaultValue} value={fit.lengthCm}
                        disabled={disabled} onChange={lengthCm => onFit({ ...fit, lengthCm })} />
                    <FitScale label="Ширина по размеру" {...range.width} start={range.width.defaultValue} value={fit.widthCm}
                        disabled={disabled} onChange={widthCm => onFit({ ...fit, widthCm })} />
                </div>
            </>}
            {failure && <div role="status" className={styles.fitError}>
                <p>{failure.message}</p>
                {needsRetry && <button type="button" onClick={retryCalculation}>Повторить</button>}
                {calculation && !latest && <button type="button" onClick={restoreLastGood}>Вернуться к проверенным размерам</button>}
            </div>}
            {recoverFit && <button type="button" className={styles.verify} disabled={!latest || disabled}
                onClick={restoreTabFit}>Восстановить мерки после перезагрузки</button>}
        </section>;
    }

    const saveButton=onSaveSample && <button type="button" className={`${styles.download} ${styles.saveSample}`}
        disabled={!latest || savingSample || hasPreviewPrint || pngBusy || (Boolean(png) && !pngReady)} onClick={() => void saveSample()}>
        Сохранить тестовый образец K52
    </button>;

    if (allowQaPng && onSaveSample && printMode) return <section id={visible ? "k52-pattern-editor" : undefined}
        aria-label="Печать по лекалу К52" hidden={!visible} className={`${styles.panel} ${styles.printPanel}`} data-pattern-pane data-dock-scroll>
        <div className={styles.printBar}>
            <select aria-label="Деталь для печати" value={printPanel} disabled={lockDimensions||pngBusy||hasPreviewPrint}
                onChange={(event)=>void selectPrintPanel(event.currentTarget.value as K52QaPrintPanel)}>
                {Object.entries(k52QaPrintPanels).map(([panel,{label,previewPart}])=>
                    <option key={panel} value={panel} disabled={previewPart > 2 && !calculation?.sleeveProjection}>{label}</option>)}
            </select>
            <input ref={pngInput} type="file" aria-label="Учебный PNG" accept="image/png" hidden
                disabled={lockDimensions||pngBusy||hasPreviewPrint}
                onChange={(event)=>{ void importPng(event.currentTarget.files?.[0]);event.currentTarget.value=""; }} />
            <button type="button" className={png ? undefined : styles.download} disabled={lockDimensions||pngBusy||hasPreviewPrint}
                onClick={()=>pngInput.current?.click()}>
                {png ? "Заменить PNG" : "Загрузить PNG"}
            </button>
            <button type="button" aria-label={fromCatalog ? "Выбрать дизайн в каталоге" : "Редактор эскиза"}
                onClick={onOpenSketch}>{fromCatalog ? "Каталог" : "Эскиз"}</button>
        </div>
        <div className={styles.qaPrintFrame}>
            {printScene && placeablePng
                ? <K52PrintBoard key={printPanel} preview={printScene} print={placeablePng} disabled={Boolean(!latest || lockDimensions || pngBusy || savingSample)}
                    onChange={changePngPlacement} onFocus={()=>onQaPrintFocus?.(printPanel)} />
                : printOutline && <svg viewBox={printOutline.viewBox.join(" ")} className={styles.qaPrintBoard}
                    role="img" aria-label={`Лекало. ${k52QaPrintPanels[printPanel].label}`}>
                    <polygon points={printOutline.outline.map(([x, y]) => `${x},${y}`).join(" ")} className={styles.qaPrintOutline}
                        vectorEffect="non-scaling-stroke" />
                </svg>}
        </div>
        <div className={styles.footer}>
            {png && <>
                <p id="k52-qa-print-help" className="sr-only">Перетащите принт по лекалу или переместите стрелками. Потяните угол или нажмите плюс либо минус, чтобы изменить размер.</p>
                <details className={styles.qaPng}>
                    <summary>Размер и координаты</summary>
                    <div className={styles.qaPngFields}>
                        <label>Ширина принта, см<input type="number" inputMode="decimal" step={.1}
                            min={pngWidth && pngWidth.min/10} max={pngWidth && pngWidth.max/10}
                            value={Number.isFinite(png.widthMm) ? png.widthMm/10 : ""}
                            disabled={lockDimensions||pngBusy||!pngPixels} onChange={(event)=>{
                                if (!pngPixels) return;
                                const widthMm=Math.round(event.currentTarget.valueAsNumber * 10);
                                changePngPlacement({widthMm,heightMm:k52PrintHeightMm(widthMm,pngPixels)});
                            }} /></label>
                        <div className={styles.qaPngHeight}><span>Высота по пропорциям</span>
                            <output aria-label="Высота принта">{Number.isFinite(png.heightMm) ? `${printCm.format(png.heightMm/10)} см` : "—"}</output>
                        </div>
                        {([["xFromCenterMm","От центра вправо, мм"],["downFromTopMm","От верха вниз, мм"]] as const).map(([field,label])=>
                            <label key={field}>{label}<input type="number" step={1} value={Number.isFinite(png[field]) ? png[field] : ""}
                                disabled={lockDimensions||pngBusy} onChange={event=>changePngPlacement({[field]:event.currentTarget.valueAsNumber})} /></label>)}
                        <button type="button" disabled={lockDimensions||pngBusy} onClick={()=>{setPng(undefined);setPngSource(undefined);setPngError("");setPngPreview(undefined);}}>
                            Убрать учебный PNG
                        </button>
                    </div>
                </details>
                {pngWidthOutOfRange && pngWidth && <p className={styles.note} role="alert">
                    Ширина для этого PNG от {printCm.format(pngWidth.min/10)} до {printCm.format(pngWidth.max/10)} см.
                </p>}
            </>}
            {pngError && <p className={styles.note} role="alert">{pngError}</p>}
            {!latest && <p className={styles.note} role="status">{failure ? "Вернитесь в «Посадку» и проверьте мерки." : "Считаем лекала…"}</p>}
            {hasPreviewPrint && <p className={styles.note} role="status">Уберите принты из редактора эскиза, чтобы сохранить учебный образец.</p>}
            {png && (pngReady ? saveButton : <button type="button" className={`${styles.download} ${styles.saveSample}`}
                disabled={!latest||lockDimensions||pngBusy||pngWidthOutOfRange||hasPreviewPrint} onClick={previewPng}>
                {pngBusy ? "Сверяем с DXF…" : "Проверить размещение PNG"}
            </button>)}
        </div>
    </section>;

    return <section id={visible ? "k52-pattern-editor" : undefined} aria-label="Размеры К52" hidden={!visible}
        className={styles.panel} data-pattern-pane data-dock-scroll data-grouped={grouped || undefined}>
        <div className={styles.control}>
            {catalog && <button type="button" className={styles.returnFit} onClick={() => setTechnical(false)}>
                <ChevronLeft size={17} /> К посадке
            </button>}
            {scratchScope && (recoverFit || tabEdited) && <div className={styles.tabDraft} role="group" aria-label="Несохранённые мерки">
                {recoverFit && <button type="button" disabled={!latest || lockDimensions || savingSample || pngBusy} onClick={restoreTabFit}>Восстановить мерки после перезагрузки</button>}
                <button type="button" disabled={lockDimensions || savingSample || pngBusy} onClick={discardTabFit}>{recoverFit ? "Не восстанавливать" : "Очистить несохранённые мерки"}</button>
            </div>}
            {canOfferStarter && <details className={styles.fitStarter}>
                <summary>С чего начать</summary>
                <div role="group" aria-label="Стартовые мерки" className={styles.starterBody}>
                    <label>Выбрать пример
                        <select value={starter} onChange={event=>setStarter(event.target.value as keyof typeof starterDimensions)}>
                            {Object.entries(starterDimensions).map(([id,item])=><option key={id} value={id}>{item.title}</option>)}
                        </select>
                    </label>
                    <p>Учебные примеры, не рекомендации по фигуре. Ширина рукава и низа только в 2D/DXF.</p>
                    <p><strong>Сейчас → после применения</strong></p>
                    <dl>
                        {shownAxes.map(key=><div key={key} data-starter-axis={key}>
                            <dt>{k52Axes[key].label}</dt>
                            <dd>{cm.format((dimensions[key] ?? 0)/10)} → {cm.format((proposed[key] ?? 0)/10)} см</dd>
                        </div>)}
                    </dl>
                    <div className={styles.starterActions}>
                        <button type="button" disabled={!latest || lockDimensions || savingSample || pngBusy || sameK52Dimensions(dimensions,proposed)}
                            onClick={applyStarter}>Применить мерки</button>
                        {beforeStarter && <button type="button" disabled={lockDimensions || savingSample || pngBusy} onClick={undoStarter}>Отменить применение</button>}
                    </div>
                </div>
            </details>}
            {grouped && <div className={styles.axes} data-count="2" role="group" aria-label="Область мерок">
                <button type="button" aria-pressed={!sleeve} onClick={()=>selectGroup("body")}>Корпус</button>
                <button type="button" aria-pressed={sleeve} onClick={()=>selectGroup("sleeve")}>Рукава</button>
            </div>}
            <div className={grouped ? styles.qaControls : undefined}>
                <div className={styles.axes} data-count={(grouped ? groupedAxes : shownAxes).length} role="group" aria-label="Что изменить">
                    {(grouped ? groupedAxes : shownAxes).map((key) => <button key={key} type="button" aria-pressed={axis === key}
                        onClick={() => selectAxis(key)}>{grouped ? qaShort[key] : k52Axes[key].tab}</button>)}
                </div>
                <div className={styles.controlHeading}>
                    <label className={grouped ? "sr-only" : undefined} htmlFor="k52-dimension">{k52Axes[axis].label}</label>
                    <output htmlFor="k52-dimension">{value === 0 ? (grouped ? "0 см" : "База") : `${cm.format(value / 10)} см`}</output>
                </div>
            </div>
            <div className={styles.rangeRow}>
                <div>
                    <input id="k52-dimension" type="range" min={-limit} max={limit} step={5} value={value}
                        aria-describedby={axis === "widthMm" ? "k52-width-help" : axis==="hemMm" || axis==="bicepMm" ? "k52-axis-help" : undefined}
                        aria-valuetext={value === 0 ? "Базовый размер" : `${cm.format(value / 10)} см к базовому размеру`}
                        onChange={(event) => selectValue(event.currentTarget.valueAsNumber)} />
                    <div className={styles.scale} aria-hidden="true">
                        <span>{cm.format(-limit / 10)} см</span>
                        <span>{cm.format(limit / 10)} см</span>
                    </div>
                </div>
                <button type="button" className={styles.resetLength} disabled={value === 0} onClick={() => selectValue(0)}>Сбросить</button>
            </div>
            {axis === "widthMm" && <p id="k52-width-help" className={styles.measureHelp}>В разложенном виде, на 5 см ниже проймы.</p>}
            {axis === "bicepMm" && <p className={styles.measureHelp}>
                <span id="k52-axis-help">50 мм к манжете от нижней точки оката. Только 2D/DXF.</span>
                {latest?.bicepAudit && <span> По лекалам: {latest.bicepAudit.sleeves.map(({actual_width_mm})=>absoluteCm.format(actual_width_mm / 10)).join(" / ")} см.</span>}
            </p>}
            {axis === "hemMm" && <p className={styles.measureHelp}>
                <span id="k52-axis-help">По боковым концам линии притачивания пояса. Только 2D/DXF; натяжение пояса не проверено.</span>
                {latest?.hemAudit && <span> По лекалам: {absoluteCm.format(latest.hemAudit.half_width_mm / 10)} см.</span>}
            </p>}
        </div>
        <div className={styles.board} aria-busy={pending}>
            {calculation && <svg viewBox={(all ? calculation.allView : sleeve ? calculation.sleeveView : calculation.bodyView).join(" ")}
                className={latest ? styles.drawing : `${styles.drawing} ${styles.stale}`} role="img" aria-label="Раскладка лекал К52">
                {calculation.pieces.filter((piece) => all || (sleeve ? piece.sleeve : piece.body)).map((piece) => <g key={piece.id} data-piece={piece.id}>
                    <path d={piece.cut} className={styles.cut} />
                    {piece.seam && <path d={piece.seam} className={styles.sewing} />}
                    {piece.baseCut && <path d={piece.baseCut} className={styles.baseline} />}
                    <text x={piece.labelX} y={piece.labelY} textAnchor="middle">{piece.label}</text>
                </g>)}
            </svg>}
            {(pending || failure) && <div className={styles.message} role="status">
                <span>{failure ? (
                    failure.kind === "incompatible"
                        ? "Это сочетание размеров не прошло проверку лекал. " + failure.message
                        : failure.kind === "invalid" ? "Проверьте значения размеров. " + failure.message : failure.message
                ) : "Считаем лекала…"}</span>
                {calculation && <small>{failure?.kind === "incompatible" || failure?.kind === "invalid"
                    ? "3D и раскладка показывают последнее проверенное сочетание."
                    : "Раскладка показывает последнее проверенное сочетание."}</small>}
                {!grouped && needsRetry && <button type="button" onClick={retryCalculation}>Повторить</button>}
                {!grouped && failure && calculation && !latest && <button type="button" onClick={restoreLastGood}>Вернуться к проверенным размерам</button>}
            </div>}
        </div>

        <div className={styles.footer}>
            {grouped && failure && <div className={styles.recovery} role="group" aria-label="Восстановление мерок">
                {needsRetry && <button type="button" onClick={retryCalculation}>Повторить</button>}
                {calculation && !latest && <button type="button" onClick={restoreLastGood}>Вернуться к проверенным размерам</button>}
            </div>}
            <button type="button" aria-pressed={all} disabled={!calculation} onClick={() => setAll((value) => !value)}>
                {all ? (sleeve ? (grouped ? "Только рукава" : "Рукава") : (grouped ? "Только корпус" : "Корпус")) : "Все детали"}
            </button>
            <button type="button" className={styles.download} disabled={!latest || downloading} onClick={() => void download()}>
                <Download size={16} aria-hidden="true" /> {downloading ? "Готовим DXF…" : "Скачать DXF"}
            </button>
            {onExportDecor && <button type="button" className={styles.saveSample} disabled={!latest} onClick={onExportDecor}>
                <Download size={16} aria-hidden="true" /> Скачать карту декора (JSON)
            </button>}
            {onSaveSample && allowQaPrint && <label className={styles.note}>
                <input type="checkbox" checked={fixturePrint} disabled={lockDimensions || hasPreviewPrint || Boolean(png) || pngBusy}
                    onChange={(event)=>setFixturePrint(event.target.checked)} /> Пробный принт QA на спинке · 80×50 мм
            </label>}
            {allowQaPng && onSaveSample && png && !pngReady && <button type="button" className={styles.saveSample}
                onClick={onOpenQaPrint}>Проверить принт для этих мерок</button>}
            {grouped && onSaveSample && <div className={styles.measureSummary} role="group" aria-label="Мерки к сохранению">
                <p>{latest ? "Проверено · прибавка к базе, см" : "Не подтверждено · прибавка к базе, см"}{latest && <code title={latest.calculationId}> {latest.calculationId.slice(0,8)}</code>}</p>
                {([["Корпус",bodyAxes],["Рукава",sleeveAxes]] as const).map(([label,keys])=><p key={label}>
                    <strong>{label}</strong>{keys.filter(key=>shownAxes.includes(key)).map(key=><span key={key} data-summary-axis={key}>
                        {summaryLabels[key]} {cm.format((dimensions[key] ?? 0)/10)}</span>)}
                </p>)}
            </div>}
            {saveButton}
            {hasPreviewPrint && <p className={styles.note} role="status">{catalog ?
                "Для учебного образца удалите декор эскиза и верните исходную молнию." :
                "Принт доступен только в предпросмотре. Уберите его, чтобы сохранить тестовый образец."}</p>}
            <p className={styles.note} role={downloadError ? "status" : undefined}>{downloadError || "Проверка геометрии не подтверждает посадку. Пробный DXF — без раскроя."}</p>
        </div>
    </section>;
}
