import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { clickFold, foldAt, foldGeometry, hatPose, oruFaces, type FoldInput, type FoldState } from "./etudex-oru-fold.ts";
import "./winter-oru-logo.css";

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

export function MetallicOruBrand({
  title,
  className,
  renderHat,
}: {
  title: string;
  className?: string;
  renderHat?: (id: string) => ReactNode;
}) {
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
    let cachedInverseCtm: DOMMatrix | null = null;

    function invalidateCtm() {
      cachedInverseCtm = null;
    }

    function paint() {
      frame = 0;
      if (!cachedInverseCtm) {
        const matrix = svg.getScreenCTM();
        if (!matrix) return;
        cachedInverseCtm = matrix.inverse();
      }
      const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(cachedInverseCtm);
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
      cachedInverseCtm = null;
      delete lockup.dataset.lit;
    }

    const observer = new MutationObserver(reset);
    observer.observe(root, { attributes: true, attributeFilter: ["data-reduce-motion"] });
    motion?.addEventListener("change", reset);
    window.addEventListener("resize", invalidateCtm, { passive: true });
    window.addEventListener("scroll", invalidateCtm, { capture: true, passive: true });
    lockup.addEventListener("pointerenter", invalidateCtm);
    lockup.addEventListener("pointermove", move);
    lockup.addEventListener("pointerleave", reset);
    lockup.addEventListener("pointercancel", reset);
    return () => {
      reset();
      observer.disconnect();
      motion?.removeEventListener("change", reset);
      window.removeEventListener("resize", invalidateCtm);
      window.removeEventListener("scroll", invalidateCtm, true);
      lockup.removeEventListener("pointerenter", invalidateCtm);
      lockup.removeEventListener("pointermove", move);
      lockup.removeEventListener("pointerleave", reset);
      lockup.removeEventListener("pointercancel", reset);
    };
  }, []);

  return (
    <div ref={brand} className={`oru-metallic flex max-w-full flex-col items-center gap-2.5${className ? ` ${className}` : ""}`}>
      <OruButton id={id} metallic hat={renderHat?.(id)}>
        <defs>
          <path id={`${id}-folds`} d="M420 594L919 363 M289 387L385 571 M314 798L420 594L652 798" />
          {oruFaces.map(({ name, points }) => <polygon key={name} id={`${id}-${name}`} points={points} />)}
          {facets.map(({ axis, colors }, i) => (
            <linearGradient key={oruFaces[i].name} id={`${id}-${oruFaces[i].name}-paint`} gradientUnits="userSpaceOnUse" x1={axis[0]} y1={axis[1]} x2={axis[2]} y2={axis[3]}>
              {colors.map((color, j) => <stop key={color} offset={j / 2} style={{ stopColor: `var(--oru-${color})` }} />)}
            </linearGradient>
          ))}
          <linearGradient id={`${id}-glass-sheen`} gradientUnits="userSpaceOnUse" x1="160" y1="210" x2="780" y2="760">
            <stop offset="0%" stopColor="white" stopOpacity=".24" />
            <stop offset="32%" style={{ stopColor: "var(--oru-sheen-tint)" }} stopOpacity=".06" />
            <stop offset="52%" stopColor="white" stopOpacity=".14" />
            <stop offset="62%" style={{ stopColor: "var(--oru-sheen-fade)" }} stopOpacity="0" />
            <stop offset="100%" stopColor="white" stopOpacity=".08" />
          </linearGradient>
          <linearGradient id={`${id}-frost-veil`} gradientUnits="userSpaceOnUse" x1="200" y1="180" x2="740" y2="790">
            <stop offset="0%" style={{ stopColor: "var(--oru-light)" }} stopOpacity=".85" />
            <stop offset="55%" style={{ stopColor: "var(--oru-sheen-tint)" }} stopOpacity=".3" />
            <stop offset="100%" style={{ stopColor: "var(--oru-sheen-fade)" }} stopOpacity=".08" />
          </linearGradient>
          <radialGradient ref={spot} id={`${id}-spot`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="245">
            <stop stopColor="white" />
            <stop offset=".34" style={{ stopColor: "var(--oru-spot-mid)" }} stopOpacity=".58" />
            <stop offset="1" style={{ stopColor: "var(--oru-spot-edge)" }} stopOpacity="0" />
          </radialGradient>
          <linearGradient ref={prism} id={`${id}-prism`} gradientUnits="userSpaceOnUse" x1="-115" y1="-52" x2="115" y2="52">
            <stop style={{ stopColor: "var(--oru-prism-edge)" }} stopOpacity="0" />
            <stop offset=".42" style={{ stopColor: "var(--oru-prism-mid)" }} stopOpacity=".22" />
            <stop offset=".5" stopColor="white" stopOpacity=".5" />
            <stop offset="1" style={{ stopColor: "var(--oru-prism-end)" }} stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${id}-bird`}>
            {oruFaces.map(({ name }) => <use key={name} href={`#${id}-${name}`} />)}
          </clipPath>
          {renderHat && (
            <clipPath id={`${id}-hat`}>
              {["cap", "brim", "pom"].map((name) => <use key={name} href={`#${id}-${name}`} />)}
            </clipPath>
          )}
        </defs>
        {oruFaces.map(({ name }) => (
          <g key={name}>
            <use href={`#${id}-${name}`} fill={`url(#${id}-${name}-paint)`} stroke="var(--oru-edge)" strokeWidth="2.8" strokeLinejoin="round" />
            <use href={`#${id}-${name}`} className="oru-metallic-light winter-oru-face" fill="var(--oru-light)" fillOpacity={`var(--oru-lit-${name}, 0)`} />
          </g>
        ))}
        <rect width="936" height="814" fill={`url(#${id}-glass-sheen)`} style={{ opacity: "var(--oru-sheen-opacity, 1)" }} clipPath={`url(#${id}-bird)`} />
        <rect width="936" height="814" fill={`url(#${id}-frost-veil)`} style={{ opacity: "var(--oru-frost-veil, 0)" }} clipPath={`url(#${id}-bird)`} />
        <use href={`#${id}-folds`} stroke="var(--oru-crease)" strokeWidth="2.6" strokeLinecap="round" />
        <g className="oru-metallic-light" clipPath={`url(#${id}-bird)`}>
          <rect width="936" height="814" fill={`url(#${id}-spot)`} style={{ opacity: "var(--oru-spot-opacity, 0.62)" }} />
          <rect width="936" height="814" fill={`url(#${id}-prism)`} style={{ opacity: "var(--oru-prism-opacity, 1)" }} />
          <use href={`#${id}-folds`} stroke={`url(#${id}-spot)`} strokeWidth="6.5" strokeLinecap="round" style={{ opacity: "var(--oru-crease-glow-opacity, 1)" }} />
        </g>
      </OruButton>
      <h1 className="agent-empty-title max-w-full text-balance">{title}</h1>
    </div>
  );
}

export function EtudexOruBrand({ title }: { title: string }) {
  return <MetallicOruBrand title={title} />;
}

type Frame = FoldInput & { t: number; reduced: boolean };

function FoldLayer({ id, frame, metallic }: { id: string; frame: Frame; metallic: boolean }) {
  const t = frame.reduced ? 0 : frame.t;
  const { panels, creases, glints, detail, squash } = foldGeometry(t, frame.reduced ? undefined : frame);
  const url = (name: string) => `url(#${id}-${name})`;
  return (
    <g opacity={frame.reduced ? 1 - frame.t : 1} strokeLinejoin="round">
      <defs>
        <linearGradient id={`${id}-paper-paint`} gradientUnits="userSpaceOnUse" x1="250" y1="156" x2="830" y2="798">
          <stop style={{ stopColor: "var(--oru-frost)" }} />
          <stop offset=".48" style={{ stopColor: "var(--oru-ice)" }} />
          <stop offset="1" style={{ stopColor: "var(--oru-blue)" }} />
        </linearGradient>
        <linearGradient id={`${id}-lining-paint`} gradientUnits="userSpaceOnUse" x1="360" y1="730" x2="694" y2="198">
          <stop style={{ stopColor: "var(--oru-deep)" }} />
          <stop offset=".55" style={{ stopColor: "var(--oru-shade)" }} />
          <stop offset="1" style={{ stopColor: "var(--oru-ice)" }} />
        </linearGradient>
        <linearGradient id={`${id}-flash`} gradientUnits="userSpaceOnUse" x1="-118" y1="-44" x2="118" y2="44">
          <stop style={{ stopColor: "var(--oru-snow)" }} stopOpacity="0" />
          <stop offset=".48" style={{ stopColor: "var(--oru-snow)" }} stopOpacity=".6" />
          <stop offset=".56" style={{ stopColor: "var(--oru-snow)" }} />
          <stop offset="1" style={{ stopColor: "var(--oru-snow)" }} stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-surface`}>
          {panels.map(({ path }, i) => (
            <path key={i} d={path} />
          ))}
        </clipPath>
      </defs>
      {panels.map(({ path, paint, shade, specular, contact }, i) => (
        <g key={i}>
          <path d={path} fill={url(paint + "-paint")} stroke="var(--oru-edge)" strokeWidth="2.8" strokeOpacity={metallic ? 1 : detail} />
          {squash < 1 && paint !== "paper" && paint !== "lining" && (
            <path d={path} fill={url(paint === "body" ? "paper-paint" : "lining-paint")} opacity={1 - squash} />
          )}
          <path d={path} fill={shade > 0 ? "var(--oru-snow)" : "var(--oru-deep)"} opacity={Math.abs(shade) * (shade > 0 ? 0.92 : 0.76)} />
          {specular > 0.005 && <path d={path} fill="var(--oru-snow)" opacity={specular * (metallic ? 0.36 : 0.15)} />}
          {contact && (
            <>
              <linearGradient
                id={`${id}-shade-${i}`}
                gradientUnits="userSpaceOnUse"
                x1={contact.x1}
                y1={contact.y1}
                x2={contact.x2}
                y2={contact.y2}
              >
                <stop style={{ stopColor: "var(--oru-deep)" }} />
                <stop offset=".38" style={{ stopColor: "var(--oru-deep)" }} stopOpacity=".4" />
                <stop offset="1" style={{ stopColor: "var(--oru-deep)" }} stopOpacity="0" />
              </linearGradient>
              <path d={path} fill={url("shade-" + i)} opacity={contact.strength} />
            </>
          )}
          {metallic && <path className="oru-metallic-light" d={path} fill="var(--oru-light)" fillOpacity={`var(--oru-lit-${paint}, 0)`} />}
        </g>
      ))}
      <g clipPath={url("surface")}>
        {metallic && <rect width="1024" height="978" fill={url("glass-sheen")} style={{ opacity: "var(--oru-sheen-opacity, 1)" }} />}
        {metallic && <rect width="1024" height="978" fill={url("frost-veil")} style={{ opacity: "var(--oru-frost-veil, 0)" }} />}
        <g className={metallic ? "oru-metallic-light" : undefined}>
          <rect width="1024" height="978" fill={url("spot")} style={metallic ? { opacity: "var(--oru-spot-opacity, 0.62)" } : undefined} opacity={metallic ? undefined : 0.15 * detail} />
          {metallic && <rect width="1024" height="978" fill={url("prism")} style={{ opacity: "var(--oru-prism-opacity, 1)" }} />}
        </g>
        {glints.map(({ opacity, sweep }, i) => (
          <rect
            key={i}
            x="-450"
            y="-500"
            width="900"
            height="1000"
            transform={`translate(${512 + 1100 * sweep} 489)`}
            fill={url("flash")}
            opacity={opacity * (metallic ? 0.56 : 0.37)}
          />
        ))}
      </g>
      <g stroke="var(--oru-crease)" strokeWidth={2.6 + 1.2 * detail} strokeLinecap="round">
        {creases.map(({ path, opacity }, i) => (
          <path key={i} d={path} opacity={metallic ? opacity : opacity * detail} />
        ))}
        {metallic && (
          <path
            className="oru-metallic-light"
            d={creases.map((line) => line.path).join("")}
            stroke={url("spot")}
            strokeWidth="6.5"
            strokeOpacity={1 - detail}
          />
        )}
      </g>
    </g>
  );
}

export function OruButton({ id, children, hat, metallic = !!hat }: { id: string; children: ReactNode; hat?: ReactNode; metallic?: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    const target = button.current!;
    const svg = target.querySelector("svg")!;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const reduced = () => !!media?.matches || document.documentElement.dataset.reduceMotion === "on";
    let state: FoldState | null = null;
    let request = 0,
      last = 0;
    let x = 0,
      y = 0,
      aimX = 0,
      aimY = 0;
    const limit = (n: number) => Math.max(-1, Math.min(1, n));
    function point(event: MouseEvent) {
      const box = svg.getBoundingClientRect();
      if (!box.height) return { x: 0, y: 0 };
      return {
        x: limit((event.clientX - box.left - box.width / 2) / (box.height * 0.43)),
        y: limit((event.clientY - box.top - box.height / 2) / (box.height * 0.43)),
      };
    }
    function move(event: PointerEvent) {
      if (!state || event.pointerType === "touch") return;
      const p = point(event);
      aimX = p.x;
      aimY = p.y;
    }
    function leave() {
      aimX = aimY = 0;
    }
    function draw(now: number) {
      request = 0;
      const { t, phase } = foldAt(state, now);
      if (!state || phase === "crane") {
        state = null;
        setFrame(null);
        return;
      }
      const follow = 1 - Math.exp(-Math.max(0, now - last) / 72);
      last = now;
      x += follow * (aimX - x);
      y += follow * (aimY - y);
      setFrame({ t, now, x, y, taps: state.taps, reduced: state.reduced || reduced() });
      request = requestAnimationFrame(draw);
    }
    function click(event: MouseEvent) {
      const now = performance.now();
      const p = event.detail ? point(event) : { x: 0, y: 0 };
      state = clickFold(state, now, reduced(), p.x, p.y);
      if (!request) request = requestAnimationFrame(draw);
    }
    target.addEventListener("click", click);
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerleave", leave);
    target.addEventListener("pointercancel", leave);
    return () => {
      cancelAnimationFrame(request);
      target.removeEventListener("click", click);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("pointercancel", leave);
    };
  }, []);

  const cap = frame && !frame.reduced ? hatPose(frame.t) : null;
  const rest = !frame ? 1 : frame.reduced ? frame.t : 0;
  return (
    <button
      ref={button}
      type="button"
      aria-label="Unfold Oru"
      className="oru-button block cursor-pointer touch-manipulation select-none rounded-md outline-ring focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <svg
        className={`et-logo-tonal block overflow-visible ${metallic ? "h-[68px] w-[88px]" : "oru-tonal h-[62px] w-[81px]"}`}
        viewBox="88 164 848 650"
        fill="none"
        aria-hidden="true"
      >
        <g opacity={rest}>{children}</g>
        {frame && !metallic && (
          <radialGradient
            id={`${id}-spot`}
            gradientUnits="userSpaceOnUse"
            cx={512 + (frame.reduced ? 0 : frame.x * 280)}
            cy={489 + (frame.reduced ? 0 : frame.y * 280)}
            r="310"
          >
            <stop style={{ stopColor: "var(--oru-snow)" }} />
            <stop offset="1" style={{ stopColor: "var(--oru-snow)" }} stopOpacity="0" />
          </radialGradient>
        )}
        {frame && <FoldLayer id={id} frame={frame} metallic={metallic} />}
        {hat && (
          <g opacity={cap?.opacity ?? rest} transform={cap ? `translate(${cap.x} ${cap.y}) rotate(${cap.angle} 255 369)` : undefined}>
            {hat}
          </g>
        )}
      </svg>
    </button>
  );
}
