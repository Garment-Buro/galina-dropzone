/* eslint-disable @next/next/no-img-element -- private, versioned job previews */
import type { Station, Unit } from '@/lib/production/types';
import type { Job } from '@/lib/server/unit-spec';
import { safeImage } from '@/lib/production/workflow';
import styles from './ProductionFlow.module.css';

const methods: Record<string,string> = {
    prints:"Печать",embroidery:"Вышивка",distress:"Дистресс",rivets:"Заклёпки",zippers:"Молнии",pullers:"Пуллеры",
};

// Both photographs already include the final text. Reapplying canvas layers here would print the example twice.
export function ProductionViews({unit,station,compact}:{unit:Unit;station?:Station;compact?:boolean}) {
    const job=unit.source.customization as Job & {modelImages:Record<string,string>};
    const root="/api/production/units/"+unit.id;
    const canDownload=station && ["tech","cut","dtf","workshop"].includes(station);
    return <section className={styles.pilotPreview} data-compact={compact}>
      <div>
        {(["front","back"] as const).map(side=>{
          const src=safeImage(job.modelImages[side]);
          if (!src) return null;
          return <figure key={side}>
            <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={unit.source.title}/></a>
            <figcaption>{side==="front"?"Перед":"Спинка"}</figcaption>
            {canDownload && job.layers.some(l=>l.side===side && l.method==="prints") &&
              <a href={root+"/sheet/"+side} download>Лист печати · SVG 1:1</a>}
          </figure>;
        })}
      </div>
      {(job.heightCm || job.widthCm) && <p>{[
        job.heightCm && "Рост "+job.heightCm+" см",job.widthCm && "Ширина "+job.widthCm+" см",
        job.garmentLengthCm && "Длина изделия "+job.garmentLengthCm+" см",
        job.sleeveMode && (job.sleeveMode==="height"?"Рукава по росту":"Стандартные рукава"),
      ].filter(Boolean).join(" · ")}</p>}
      {job.layers.map(layer=><div key={layer.uid} className={styles.jobLayer}>
        <strong>{layer.side==="front"?"Перед":"Спинка"} · {methods[layer.method]} · {layer.text?.content ?? layer.name}</strong>
        <span>{layer.widthCm} × {layer.heightCm} см · поворот {layer.rotation.toFixed(1)}°</span>
        <span>Центр слоя {layer.centerOffsetCm === 0 ? "на оси" :
          `${Math.abs(layer.centerOffsetCm)} см ${layer.centerOffsetCm < 0 ? "влево" : "вправо"} от оси`},{" "}
          {"centerOffsetYCm" in layer
            ? layer.centerOffsetYCm === 0 ? "на уровне центра макета" :
              `${Math.abs(layer.centerOffsetYCm)} см ${layer.centerOffsetYCm < 0 ? "выше" : "ниже"} центра макета`
            : `${layer.centerFromZoneTopCm} см от верха зоны`}</span>
        {layer.text && <span>{layer.text.fontId} · {layer.text.color}</span>}
        {canDownload && layer.originalId && <a href={root+"/original/"+layer.uid} download>Скачать оригинал</a>}
      </div>)}
      {job.lettering.map((l,i)=><p key={i}>{l.text} · {l.font} · {l.color} · {l.x}% / {l.y}% · ×{l.scale}</p>)}
      {canDownload && <a href={root+"/specification"} download>Скачать задание №{unit.id} · JSON</a>}
    </section>;
}
