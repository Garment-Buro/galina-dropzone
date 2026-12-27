"use client";

import { useEffect, useRef } from "react";

const lineAnchors = {
  // Midpoints of the outside edges of the two cuffs.
  handshake: [{ x: 177.55, y: 32.45 }, { x: 222.1, y: 38.65 }],
  // Outside endpoints of the two chain links.
  link: [{ x: 189.74, y: 45.96 }, { x: 210.26, y: 24.04 }],
} as const;

// The vector artwork is available on the first frame of the drawer.
const graphicArtwork = {
  handshake: (
    <>
      <path d="M180 26.4 184 27.2q1.2.2 1 1.6l-1.8 9.9q-.2 1.3-1.6 1.1l-3.9-.8q-1.3-.3-1.1-1.6l1.9-9.9q.3-1.4 1.5-1.1Z" />
      <path d="m185 29 3.2.7c1.9.4 4.4-1.7 7-1.2.8.1 1.6.5 2.3 1" />
      <path d="m183.4 37.8 2.9.6c1.7.3 2.8 1.8 3.6 2.6l6.3 7.3c1.6 1.8 3.9.5 3.2-1.4l-3.7-4.4m3.7 4.4 1.2 1.4c1.6 1.8 4 .4 3.2-1.5l-5-5.9m5 5.9 1.1 1.2c1.7 1.7 3.9.1 3.1-1.7l-5.8-6.7m5.8 6.7c2.2 1.2 3.8-1 2.4-2.8l-8.3-9.6" />
      <path d="m218.1 31.3 3.9.8q1.3.2 1 1.6l-1.8 9.9q-.3 1.4-1.6 1.1l-3.9-.8q-1.3-.3-1.1-1.6l1.9-9.9q.3-1.4 1.6-1.1Z" />
      <path d="m216.2 33.3-3.1-.4c-2.2-.2-4.5-2.8-7.4-3.9-3.5-1.4-5.9-.8-8.4 1.2l-3.7 3.2c-2 1.9 0 4.6 2.3 3.2l4.4-2.6c.9-.5 1.8-.7 3-.7" />
      <path d="m210.3 43.7 1.9-1.5c.6-.4 1.3-.6 2.5-.4" />
    </>
  ),
  link: (
    <>
      <path d="M203.8 33.2a6.6 6.6 0 0 0-9.96-.72l-4.1 4.09a6.64 6.64 0 0 0 9.39 9.39l2.29-2.27" strokeWidth="2.1" />
      <path d="M196.2 36.8a6.6 6.6 0 0 0 9.96.72l4.1-4.09a6.64 6.64 0 0 0-9.39-9.39l-2.29 2.27" strokeWidth="2.1" />
    </>
  ),
  earnings: (
    <>
      <path d="m181.5 38.4 17.8-14.9 5.9 3.8 14.1-12.2m-6 0h6v6" />
      <ellipse cx="208.7" cy="35.5" rx="10.2" ry="4.4" />
      <path d="M198.5 35.5v8m0-2.1c0 2.4 4.6 4.4 10.2 4.4s10.2-2 10.2-4.4m0-5.9v12.1c0 2.4-4.6 4.4-10.2 4.4-4.7 0-8.3-1.2-9.6-2.9" />
      <ellipse cx="190.3" cy="46" rx="9.3" ry="4.2" />
      <path d="M181 46v5.9c0 2.3 4.2 4.2 9.3 4.2s9.3-1.9 9.3-4.2V46" />
    </>
  ),
  mail: (
    <>
      <rect x="181" y="26" width="38" height="28" rx="4" />
      <path d="m182 28 15.4 12.2a4.2 4.2 0 0 0 5.2 0L218 28" />
    </>
  ),
  shirt: (
    <path d="M192 23l-13 6 5 10 5-2v20h22V37l5 2 5-10-13-6a8 8 0 0 1-16 0Z" />
  ),
  cart: (
    <>
      <path d="M179 23h5.5l6.9 23.2a3.3 3.3 0 0 0 3.2 2.4h20.9" />
      <path d="M186.3 29h34.5l-3.6 10.1a4 4 0 0 1-3.8 2.7h-23.3" />
      <circle cx="195.5" cy="54" r="2.8" />
      <circle cx="213.2" cy="54" r="2.8" />
    </>
  ),
};

type StorefrontGraphic = keyof typeof graphicArtwork;

const width = 400;
const top = -8;
const height = 84;
const center = width / 2;
const amplitude = 17;
const frequency = Math.PI / width;
const restingPhase = .12;
const period = 1000 * 100 / 60;

function waveY(x: number, phase: number) {
  return 39 + amplitude * Math.sin(frequency * (x - center) + phase);
}

function wavePath(start: number, end: number, phase: number, startY = waveY(start, phase), endY = waveY(end, phase)) {
  const segments = 16;
  let path = `M ${start} ${startY}`;

  for (let point = 1; point < segments; point++) {
    const x = start + (end - start) * point / segments;
    path += ` L ${x} ${waveY(x, phase).toFixed(2)}`;
  }

  return `${path} L ${end} ${endY.toFixed(2)}`;
}

function waveAngle(phase: number) {
  return Math.atan(amplitude * frequency * Math.cos(phase));
}

function waveFrame(graphic: StorefrontGraphic, phase: number) {
  const y = waveY(center, phase);
  const angle = waveAngle(phase);

  if (graphic === "handshake" || graphic === "link") {
    const [left, right] = lineAnchors[graphic];
    const anchorX = (left.x + right.x) / 2;
    const anchorY = (left.y + right.y) / 2;
    const deltaX = (right.x - left.x) / 2;
    const deltaY = (right.y - left.y) / 2;
    const halfLength = Math.hypot(deltaX, deltaY);
    const rotation = (angle - Math.atan2(deltaY, deltaX)) * 180 / Math.PI;
    const dx = halfLength * Math.cos(angle);
    const dy = halfLength * Math.sin(angle);
    return {
      left: wavePath(-4, center - dx, phase, waveY(-4, phase), y - dy),
      right: wavePath(center + dx, width + 4, phase, y + dy),
      icon: `translate(${center - anchorX} ${y - anchorY}) rotate(${rotation} ${anchorX} ${anchorY})`,
    };
  }

  const restingY = waveY(center, restingPhase);
  const halfGap = graphic === "cart" || graphic === "shirt" || graphic === "mail" ? 31 : 25;
  return {
    left: wavePath(-4, center - halfGap, phase),
    right: wavePath(center + halfGap, width + 4, phase),
    icon: `translate(0 ${y - restingY}) rotate(${(angle - waveAngle(restingPhase)) * 180 / Math.PI} ${center} ${restingY})`,
  };
}

export function StorefrontWave({ graphic, playing, className }: { graphic: StorefrontGraphic; playing: boolean; className?: string }) {
  const left = useRef<SVGPathElement>(null);
  const right = useRef<SVGPathElement>(null);
  const icon = useRef<SVGGElement>(null);
  const restingFrame = waveFrame(graphic, restingPhase);

  useEffect(() => {
    const leftLine = left.current;
    const rightLine = right.current;
    const movingIcon = icon.current;
    if (!leftLine || !rightLine || !movingIcon) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let startTime: number | undefined;

    // Hai So Phan's HandShake: the icon follows the wave's midpoint and tangent.
    // https://codepen.io/HaiSoPhan/pen/qBOmLLp
    const draw = (phase: number) => {
      const current = waveFrame(graphic, phase);
      leftLine.setAttribute("d", current.left);
      rightLine.setAttribute("d", current.right);
      movingIcon.setAttribute("transform", current.icon);
    };

    function animate(time: number) {
      startTime ??= time;
      const elapsed = (time - startTime) % period;
      draw(restingPhase + 2 * Math.PI * elapsed / period);
      frame = window.requestAnimationFrame(animate);
    }

    function syncMotion() {
      window.cancelAnimationFrame(frame);
      startTime = undefined;
      if (motion.matches) draw(restingPhase);
      else if (playing) frame = window.requestAnimationFrame(animate);
    }

    syncMotion();
    motion.addEventListener("change", syncMotion);
    return () => {
      window.cancelAnimationFrame(frame);
      motion.removeEventListener("change", syncMotion);
    };
  }, [graphic, playing]);

  return (
    <svg
      className={className}
      viewBox={`0 ${top} ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      fill="none"
    >
      <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path ref={left} d={restingFrame.left} />
        <path ref={right} d={restingFrame.right} />
      </g>
      <g ref={icon} transform={restingFrame.icon} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {graphicArtwork[graphic]}
      </g>
    </svg>
  );
}
