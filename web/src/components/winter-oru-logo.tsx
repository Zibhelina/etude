import { useEffect, useId, useRef } from "react";
import { OruButton } from "./etudex-oru-brand.tsx";
import { oruFaces } from "./etudex-oru-fold.ts";

// OruTonalGeometry paint order. Centers are area centroids in the original viewBox.
const facets = [
  {
    center: [528, 443], normal: [-0.6, -0.8], axis: [410, 585, 600, 180], colors: ["deep", "blue", "frost"],
  },
  {
    center: [704, 689], normal: [1, 0], axis: [628, 775, 854, 547], colors: ["deep", "shade", "ice"],
  },
  {
    center: [346, 668], normal: [-0.8, 0.6], axis: [310, 790, 407, 580], colors: ["blue", "shade", "deep"],
  },
  {
    center: [641, 579], normal: [0.8, -0.6], axis: [520, 715, 919, 363], colors: ["blue", "ice", "frost"],
  },
  {
    center: [297, 511], normal: [-0.28, -0.96], axis: [246, 392, 336, 616], colors: ["ice", "frost", "blue"],
  },
  {
    center: [189, 417], normal: [-1, 0], axis: [104, 466, 238, 415], colors: ["frost", "ice", "blue"],
  },
  {
    center: [462, 730], normal: [0, 1], axis: [420, 594, 545, 798], colors: ["frost", "ice", "blue"],
  },
] as const;

// Normalized cursor coordinates run from (0, 0) at the top left to (1, 1) at the bottom right.
export function computeFacetHighlights(nx: number, ny: number) {
  return facets.map(({ center, normal }) => {
    const dx = 88 + nx * 848 - center[0];
    const dy = 164 + ny * 650 - center[1];
    const distanceSquared = dx * dx + dy * dy;
    // A light above the paper keeps the incidence smooth even directly over a fold's center.
    const incidence = (dx * normal[0] + dy * normal[1]) / Math.sqrt(distanceSquared + 115 ** 2);
    return Math.min(1, (0.72 + 0.48 * incidence) / (1 + distanceSquared / 300 ** 2));
  });
}

function SantaHat({ id }: { id: string }) {
  return (
    <g className="winter-oru-hat">
      <polygon id={`${id}-cap`} points="226,342 286,260 326,276 365,344 314,317 296,371" fill="#9a3342" />
      <polygon points="226,342 286,260 326,276" fill="#b74857" />
      <polygon points="326,276 314,317 296,371 268,355" fill="#772130" />
      <polygon points="326,276 365,344 314,317" fill="#a63c4b" />
      <polyline points="226,342 286,260 326,276 365,344" stroke="#f6dce0" strokeOpacity=".5" strokeWidth="2.8" />

      <polygon id={`${id}-brim`} points="211,364 218,338 228,331 303,360 311,371 300,397 288,395 221,367" fill="#89a7be" stroke="#89a7be" strokeWidth="2.6" />
      <polygon points="211,364 218,338 228,331 303,360 290,389 221,363" fill="var(--oru-snow)" />
      <polygon points="303,360 311,371 300,397 290,389" fill="#c7dceb" />

      <polygon id={`${id}-pom`} points="342,349 350,334 369,328 385,338 390,355 379,372 359,376 344,365" fill="#89a7be" stroke="#89a7be" strokeWidth="2.6" />
      <polygon points="342,349 350,334 369,328 385,338 370,356 344,365" fill="var(--oru-snow)" />
      <polygon points="370,356 385,338 390,355 379,372" fill="#bdd5e7" />
      <polygon points="350,334 369,328 358,348" fill="#f7fbff" />
    </g>
  );
}

export function WinterOruBrand({ title }: { title: string }) {
  const id = useId();
  const brand = useRef<HTMLDivElement>(null);
  const spot = useRef<SVGRadialGradientElement>(null);
  const prism = useRef<SVGLinearGradientElement>(null);

  useEffect(() => {
    const lockup = brand.current!;
    const svg = lockup.querySelector("svg")!;
    const motion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const root = document.documentElement;
    let frame = 0;
    let clientX = 0;
    let clientY = 0;

    function paint() {
      frame = 0;
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const box = svg.viewBox.baseVal;
      if (!box.width || !box.height) return;
      const nx = (x - box.x) / box.width;
      const ny = (y - box.y) / box.height;
      const transform = `translate(${x} ${y})`;
      spot.current!.setAttribute("gradientTransform", transform);
      prism.current!.setAttribute("gradientTransform", transform);
      computeFacetHighlights(nx, ny).forEach((light, i) => {
        svg.style.setProperty(`--oru-lit-${oruFaces[i].name}`, String(light * 0.46));
      });
      lockup.style.setProperty("--oru-x", `${nx * 100}%`);
      if (!lockup.hasAttribute("data-lit")) lockup.dataset.lit = "";
    }

    function move(event: PointerEvent) {
      if (event.pointerType === "touch" || motion?.matches || root.dataset.reduceMotion === "on") return;
      clientX = event.clientX;
      clientY = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    }

    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      delete lockup.dataset.lit;
    }

    const observer = new MutationObserver(reset);
    observer.observe(root, { attributes: true, attributeFilter: ["data-reduce-motion"] });
    motion?.addEventListener("change", reset);
    lockup.addEventListener("pointermove", move);
    lockup.addEventListener("pointerleave", reset);
    lockup.addEventListener("pointercancel", reset);
    return () => {
      reset();
      observer.disconnect();
      motion?.removeEventListener("change", reset);
      lockup.removeEventListener("pointermove", move);
      lockup.removeEventListener("pointerleave", reset);
      lockup.removeEventListener("pointercancel", reset);
    };
  }, []);

  return (
    <div ref={brand} className="winter-oru flex max-w-full flex-col items-center gap-2.5">
      <OruButton id={id} hat={
        <>
          <SantaHat id={id} />
          <g className="winter-oru-light" clipPath={`url(#${id}-hat)`}>
            <rect width="936" height="814" fill={`url(#${id}-spot)`} opacity=".28" />
            <rect width="936" height="814" fill={`url(#${id}-prism)`} opacity=".55" />
          </g>
        </>
      }>
        <defs>
          <path id={`${id}-folds`} d="M420 594L919 363 M289 387L385 571 M314 798L420 594L652 798" />
          {oruFaces.map(({ name, points }) => <polygon key={name} id={`${id}-${name}`} points={points} />)}
          {facets.map(({ axis, colors }, i) => (
            <linearGradient key={oruFaces[i].name} id={`${id}-${oruFaces[i].name}-paint`} gradientUnits="userSpaceOnUse" x1={axis[0]} y1={axis[1]} x2={axis[2]} y2={axis[3]}>
              {colors.map((color, i) => <stop key={color} offset={i / 2} stopColor={`var(--oru-${color})`} />)}
            </linearGradient>
          ))}
          <linearGradient id={`${id}-glass-sheen`} gradientUnits="userSpaceOnUse" x1="160" y1="210" x2="780" y2="760">
            <stop offset="0%" stopColor="white" stopOpacity=".24" />
            <stop offset="32%" stopColor="#e4f3ff" stopOpacity=".06" />
            <stop offset="52%" stopColor="white" stopOpacity=".14" />
            <stop offset="62%" stopColor="#d8ecfa" stopOpacity="0" />
            <stop offset="100%" stopColor="white" stopOpacity=".08" />
          </linearGradient>
          <radialGradient ref={spot} id={`${id}-spot`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="245">
            <stop stopColor="white" />
            <stop offset=".34" stopColor="#eef8ff" stopOpacity=".58" />
            <stop offset="1" stopColor="#c4e4f7" stopOpacity="0" />
          </radialGradient>
          <linearGradient ref={prism} id={`${id}-prism`} gradientUnits="userSpaceOnUse" x1="-115" y1="-52" x2="115" y2="52">
            <stop stopColor="#d8eefa" stopOpacity="0" />
            <stop offset=".42" stopColor="#e4f4ff" stopOpacity=".22" />
            <stop offset=".5" stopColor="white" stopOpacity=".5" />
            <stop offset="1" stopColor="#e8f5ff" stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${id}-bird`}>
            {oruFaces.map(({ name }) => <use key={name} href={`#${id}-${name}`} />)}
          </clipPath>
          <clipPath id={`${id}-hat`}>
            {["cap", "brim", "pom"].map((name) => <use key={name} href={`#${id}-${name}`} />)}
          </clipPath>
        </defs>
        {oruFaces.map(({ name }) => (
          <g key={name}>
            <use href={`#${id}-${name}`} fill={`url(#${id}-${name}-paint)`} stroke="var(--oru-edge)" strokeWidth="2.8" strokeLinejoin="round" />
            <use href={`#${id}-${name}`} className="winter-oru-light winter-oru-face" fill="var(--oru-light)" fillOpacity={`var(--oru-lit-${name}, 0)`} />
          </g>
        ))}
        <rect width="936" height="814" fill={`url(#${id}-glass-sheen)`} clipPath={`url(#${id}-bird)`} />
        <use href={`#${id}-folds`} stroke="var(--oru-crease)" strokeWidth="2.6" strokeLinecap="round" />
        <g className="winter-oru-light" clipPath={`url(#${id}-bird)`}>
          <rect width="936" height="814" fill={`url(#${id}-spot)`} opacity=".62" />
          <rect width="936" height="814" fill={`url(#${id}-prism)`} />
          <use href={`#${id}-folds`} stroke={`url(#${id}-spot)`} strokeWidth="6.5" strokeLinecap="round" />
        </g>
      </OruButton>
      <h1 className="agent-empty-title max-w-full text-balance">{title}</h1>
    </div>
  );
}
