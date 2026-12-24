"use client";

import { Check, Paintbrush, RotateCcw, Waypoints } from "lucide-react";
import {
    isCustomZip, metals, openingMm, originalZip, tapes, type Tool, type Zipper,
} from "@/lib/gb-constructor/pattern-renderer/finishing";
import styles from "./K52FinishPanel.module.css";
import { wearPreset, wearPresets } from "@/lib/gb-constructor/pattern-renderer/distress-texture";

function Swatches({ title, options, value, onChange }: {
    title: string; options: typeof metals; value: string; onChange: (value: string) => void;
}) {
    return <div className={styles.row} role="group" aria-label={title}>
        <span>{title}</span>
        <div className={styles.palette}>
            {options.map(({ name, color }) => <button key={color} type="button" aria-pressed={color === value}
                title={name} aria-label={title + " · " + name} onClick={() => onChange(color)}>
                <i style={{ backgroundColor: color }} data-metal={options === metals || undefined}>
                    {color === value && <Check size={15} strokeWidth={3} />}
                </i>
            </button>)}
        </div>
    </div>;
}

function Range({ label, min, max, step, unit, value, onChange }: {
    label: string; min: number; max: number; step: number; unit: string; value: number; onChange: (value: number) => void;
}) {
    return <label className={styles.range}>
        <span>{label}</span>
        <input aria-label={label} type="range" min={min} max={max} step={step} value={value}
            aria-valuetext={`${value} ${unit}`} onChange={event => onChange(event.currentTarget.valueAsNumber)} />
        <output>{value} {unit}</output>
    </label>;
}

export function FinishControls({ tool, onChange }: { tool: Tool; onChange: (value: Tool) => void }) {
    return <div className={styles.options}>
        {tool.kind === "rivets" ? <>
            <Swatches title="Металл" options={metals} value={tool.color} onChange={color => onChange({ ...tool, color })} />
            <Range label="Диаметр" min={6} max={12} step={1} unit="мм" value={tool.diameter}
                onChange={diameter => onChange({ ...tool, diameter })} />
            <Range label="Шаг" min={14} max={50} step={2} unit="мм" value={tool.step}
                onChange={step => onChange({ ...tool, step })} />
        </> : <>
            <div className={styles.wearPresets} role="group" aria-label="Вид дистресса">
                {wearPresets.map(({id,name}) =>
                    <button type="button" key={id} onClick={() => onChange({ ...tool, preset:id })}
                        aria-pressed={wearPreset(tool.preset) === id}>
                        <span className={styles.wearThumb} data-wear={id} aria-hidden="true"/>
                        <span>{name}</span>
                    </button>)}
            </div>
            <Range label="Кисть" min={12} max={80} step={2} unit="мм" value={tool.width}
                onChange={width => onChange({ ...tool, width })} />
            <Range label="Сила" min={10} max={100} step={5} unit="%" value={tool.intensity}
                onChange={intensity => onChange({ ...tool, intensity })} />
        </>}
    </div>;
}

export function MarkPanel({ tool, onChange, onStart, canAdd }: {
    tool: Tool; onChange: (value: Tool) => void; onStart: () => void; canAdd: boolean;
}) {
    const rivets = tool.kind === "rivets";
    return <div className={styles.panel} data-finish>
        <FinishControls tool={tool} onChange={onChange} />
        <div className={styles.footer}>
            <span>{!canAdd ? "Нет свободных слоёв" : rivets ? "Касание ставит одну, движение создаёт ряд" : "Проведите пальцем по детали"}</span>
            <button type="button" className={styles.action} disabled={!canAdd} onClick={onStart}>
                {rivets ? <><Waypoints size={17} /> Расставить</> : <><Paintbrush size={17} /> Рисовать</>}
            </button>
        </div>
    </div>;
}

const alloys = { steel: "Сталь", brass: "Латунь", zinc: "Цинк" } as const;
const pulls = { bar: "Планка", ring: "Кольцо", loop: "Петля" } as const;
export function ZipPanel({ zip, pullers, length, onChange }: {
    zip: Zipper; pullers: boolean; length: number; onChange: (value: Zipper) => void;
}) {
    return <div className={styles.panel} data-finish={pullers ? "pullers" : "zippers"}>
        <div className={styles.footer}>
            <span>Центральная молния · проём {(openingMm(length) / 10).toLocaleString("ru-RU")} см</span>
            <button type="button" aria-label="Сбросить молнию" disabled={!isCustomZip(zip)}
                onClick={() => onChange(originalZip)}><RotateCcw size={17} /></button>
        </div>
        {pullers ? <div className={styles.pills} role="group" aria-label="Форма пуллера">
            {(Object.keys(pulls) as Zipper["pull"][]).map(pull => <button type="button" className={styles.pull} key={pull}
                aria-pressed={zip.pull === pull} onClick={() => onChange({ ...zip, pull })}>
                <svg width="32" height="46" viewBox="0 0 32 46" aria-hidden="true">
                    <rect x="11" y="2" width="10" height="10" rx="3" fill={zip.teeth} />
                    {pull === "bar" ? <rect x="12" y="10" width="8" height="31" rx="1.5" fill={zip.teeth} /> :
                        <ellipse cx="16" cy="25" rx={pull === "ring" ? 13 : 6} ry="14" stroke={zip.teeth} strokeWidth="4" fill="none" />}
                </svg>{pulls[pull]}</button>)}
        </div> : <>
            <Swatches title="Тесьма" options={tapes} value={zip.tape} onChange={tape => onChange({ ...zip, tape })} />
            <Swatches title="Зубья" options={metals} value={zip.teeth} onChange={teeth => onChange({ ...zip, teeth })} />
            <div className={styles.pills} role="group" aria-label="Сплав">
                {(Object.keys(alloys) as Zipper["alloy"][]).map(alloy => <button type="button" key={alloy}
                    aria-pressed={zip.alloy === alloy} onClick={() => onChange({ ...zip, alloy })}>{alloys[alloy]}</button>)}
            </div>
        </>}
    </div>;
}
