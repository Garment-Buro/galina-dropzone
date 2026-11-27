"use client";

import { useEffect, useRef } from "react";
import styles from "./storefront.module.css";

const iconGaps = {
  handshake: [178, 222],
  link: [186, 214],
  earnings: [175, 225],
} as const;

type AboutGraphic = keyof typeof iconGaps;

const width = 400;
const height = 68;
const center = width / 2;
const amplitude = 17;
const frequency = Math.PI / width;
const restingPhase = .12;
const period = 1000 * 100 / 60;
const cycles = 3;

function waveY(x: number, phase: number) {
  return 39 + amplitude * Math.sin(frequency * (x - center) + phase);
}

function wavePath(start: number, end: number, phase: number) {
  const segments = 16;
  let path = `M ${start} ${waveY(start, phase)}`;

  for (let point = 1; point <= segments; point++) {
    const x = start + (end - start) * point / segments;
    path += ` L ${x} ${waveY(x, phase).toFixed(2)}`;
  }

  return path;
}

function waveAngle(phase: number) {
  return Math.atan(amplitude * frequency * Math.cos(phase)) * 180 / Math.PI;
}

export function AboutWave({ graphic }: { graphic: AboutGraphic }) {
  const left = useRef<SVGPathElement>(null);
  const right = useRef<SVGPathElement>(null);
  const icon = useRef<SVGGElement>(null);
  const [leftEnd, rightStart] = iconGaps[graphic];

  useEffect(() => {
    const leftLine = left.current;
    const rightLine = right.current;
    const movingIcon = icon.current;
    if (!leftLine || !rightLine || !movingIcon) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const restingY = waveY(center, restingPhase);
    const restingAngle = waveAngle(restingPhase);
    let frame = 0;
    let startTime: number | undefined;

    // Hai So Phan's HandShake: the icon follows the wave's midpoint and tangent.
    // https://codepen.io/HaiSoPhan/pen/qBOmLLp
    const draw = (phase: number) => {
      leftLine.setAttribute("d", wavePath(-4, leftEnd, phase));
      rightLine.setAttribute("d", wavePath(rightStart, width + 4, phase));
      const offset = waveY(center, phase) - restingY;
      const angle = waveAngle(phase) - restingAngle;
      movingIcon.setAttribute("transform", `translate(0 ${offset}) rotate(${angle} ${center} ${restingY})`);
    };

    function animate(time: number) {
      startTime ??= time;
      const elapsed = time - startTime;
      if (elapsed >= cycles * period) {
        draw(restingPhase);
        return;
      }

      draw(restingPhase + 2 * Math.PI * elapsed / period);
      frame = window.requestAnimationFrame(animate);
    }

    function syncMotion() {
      window.cancelAnimationFrame(frame);
      startTime = undefined;
      draw(restingPhase);
      if (!motion.matches) frame = window.requestAnimationFrame(animate);
    }

    syncMotion();
    motion.addEventListener("change", syncMotion);
    return () => {
      window.cancelAnimationFrame(frame);
      motion.removeEventListener("change", syncMotion);
    };
  }, [leftEnd, rightStart]);

  return (
    <svg
      className={styles.aboutGraphic}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      fill="none"
    >
      <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path ref={left} d={wavePath(-4, leftEnd, restingPhase)} />
        <path ref={right} d={wavePath(rightStart, width + 4, restingPhase)} />
      </g>
      <g ref={icon}>
        <use href={`/storefront/about-graphics/${graphic}.svg#icon`} />
      </g>
    </svg>
  );
}
