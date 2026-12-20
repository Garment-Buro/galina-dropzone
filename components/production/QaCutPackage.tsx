'use client';
import { useRef, useState } from 'react';
import { productionApi } from '@/lib/api/production';
import { k52QaPrintPanels } from '@/lib/gb-constructor/k52-dimensions';
import { useProductionAuthStore } from '@/store/productionAuthStore';
import type { QaCutView, QaReviewDecision } from '@/lib/production/qa-cut-types';
import styles from './ProductionTerminal.module.css';

export function QaCutPackage({projectId,unitId,station}: {projectId:number;unitId:number;station:"tech"|"cut"}) {
    const run=useProductionAuthStore(state=>state.runAuthenticated);
    const [data,setData]=useState<QaCutView>();
    const [checked,setChecked]=useState(false);
    const [returnReason,setReturnReason]=useState('');
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const key=useRef<{fingerprint:string;requestId:string}|null>(null);
    const locked=useRef(false);
    const tech=station==="tech";
    const title=tech ? "Учебная проверка К52" : "Учебный пакет раскроя";
    const artifactBase=`/api/production/projects/${projectId}/${tech?"qa-k52-review":"qa-cut"}/${unitId}?station=${station}`;
    async function act(action:"load"|"start"|QaReviewDecision) {
        if(locked.current || (action!=="load" && !data)) return;
        const reason=returnReason.trim();
        if(action==="start" && (!checked || data?.review?.decision!=="approve" || data.event)) return;
        if((action==="approve" || action==="return") && (!tech || data?.review ||
            (action==="approve" && !checked) || (action==="return" && !reason))) return;
        locked.current=true;
        setBusy(true);
        setError('');
        try {
            if(action==="load") {
                setData(await run(token=>tech ? productionApi.qaK52Review(token,projectId,unitId) : productionApi.qaCut(token,projectId,unitId)));
                setChecked(false);
                setReturnReason('');
            } else if(data) {
                const {manifest}=data;
                const binding={packageHash:manifest.packageHash,bagId:manifest.bagId,expectedVersion:manifest.version};
                const fingerprint=JSON.stringify([action,binding,action==="return" ? reason : data.review?.id ?? null]);
                if(key.current?.fingerprint!==fingerprint) key.current={fingerprint,requestId:crypto.randomUUID()};
                const requestId=key.current.requestId;
                if(action==="start" && data.review) {
                    const reviewId=data.review.id;
                    setData(await run(token=>productionApi.qaCut(token,projectId,unitId,{...binding,reviewId,checksConfirmed:true},requestId)));
                } else if(action!=="start") {
                    setData(await run(token=>productionApi.qaK52Review(token,projectId,unitId,
                        action==="return" ? {...binding,decision:"return",reason} : {...binding,decision:"approve",checked:true},requestId)));
                }
            }
        } catch(reason) {
            setError(reason instanceof Error ? reason.message : 'Учебный пакет не удалось проверить.');
        } finally {
            locked.current=false;
            setBusy(false);
        }
    }
    return <section className={styles.warning} aria-label={title}>
        <h4>{title}</h4>
        <p>Не для раскроя. Учебная проверка не запускает станок и не выпускает заказ в цех.</p>
        <button type="button" disabled={busy} onClick={()=>void act("load")}>
            {data ? 'Обновить учебный пакет' : 'Открыть учебный пакет'}
        </button>
        {data && <>
            <p><strong>{data.manifest.bagId}</strong> · деталь №{unitId} · версия {data.manifest.version}</p>
            <p>Длина {data.manifest.dimensions.lengthMm} мм · ширина {data.manifest.dimensions.widthMm} мм · рукав {data.manifest.dimensions.sleeveMm} мм
                {data.manifest.dimensions.bicepMm ? " · ширина рукава QA " + data.manifest.dimensions.bicepMm + " мм (только 2D/DXF)" : ""}
                {data.manifest.dimensions.hemMm ? " · ширина низа QA " + data.manifest.dimensions.hemMm + " мм (только 2D/DXF)" : ""}</p>
            <ol>{data.manifest.checks.map(text=><li key={text}>{text}</li>)}</ol>
            <a href={`/api/production/units/${unitId}/k52-dxf?station=${station}`} download>{data.manifest.artifact.filename}</a>
            {data.manifest.pattern2d && <p><a href={artifactBase+"&artifact=pattern-2d"} download>
                Скачать архивную 2D-схему K52</a> · не для раскроя</p>}
            {data.manifest.print && <p><a href={artifactBase+"&artifact=print"} download>
                Скачать учебный принт {data.manifest.print.widthMm}×{data.manifest.print.heightMm} мм</a>
                {` · ${k52QaPrintPanels[data.manifest.print.panel].label}`}
                {data.manifest.print.rotationToDxfDeg && ` · поворот ${data.manifest.print.rotationToDxfDeg}° к DXF`}</p>}
            <div role="group" aria-label="Перед физическим контрольным образцом">
                <h5>Что ещё проверить перед физическим образцом</h5>
                <p><strong>Физический допуск не подтверждён.</strong> Учебное решение не закрывает эти проверки.</p>
                <ul>{data.preflight.checks.map(check=><li key={check.id}>
                    <strong>{check.state==="example-only" ? "Только пример" : "Нет подтверждения"}:</strong> {check.evidence}
                </li>)}</ul>
                <p><a href={artifactBase+"&artifact=scale-a4"} download>Скачать контрольную мишень 1:1 (A4 PDF)</a> · только для измерения, без лекал</p>
            </div>
            <p>Идентификатор пакета: <code title={data.manifest.packageHash}>{data.manifest.packageHash.slice(0,12)}</code></p>
            <p role="status">{data.review?.decision==="approve" ? "Технолог подтвердил именно этот учебный пакет." :
                data.review?.decision==="return" ? <>Технолог вернул пакет: {data.review.reason}. Нужен новый образец для повторной проверки.</> :
                "Этот пакет ещё не проверен технологом."}</p>
            {tech ? !data.review && <>
                <label><input type="checkbox" checked={checked} disabled={busy} onChange={(event)=>setChecked(event.target.checked)} /> Файлы и редакция сверены для учебного прогона</label>
                <button type="button" className={styles.primary} disabled={busy || !checked} onClick={()=>void act("approve")}>Подтвердить для QA</button>
                <label>Причина возврата <textarea maxLength={500} value={returnReason} disabled={busy} onChange={event=>setReturnReason(event.target.value)} /></label>
                <button type="button" disabled={busy || !returnReason.trim()} onClick={()=>void act("return")}>Вернуть на доработку</button>
            </> : data.event ? <p role="status">Учебный старт подтверждён. Физический раскрой не запущен.</p> : <>
                <label><input type="checkbox" checked={checked} disabled={busy || data.review?.decision!=="approve"} onChange={(event)=>setChecked(event.target.checked)} /> Проверки прочитаны, мешок и версия сверены</label>
                <button type="button" className={styles.primary} disabled={busy || !checked || data.review?.decision!=="approve"} onClick={()=>void act("start")}>Учебный старт</button>
            </>}
        </>}
        {error && <p role="alert">{error}</p>}
    </section>;
}

