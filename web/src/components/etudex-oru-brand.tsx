import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { clickFold, foldAt, foldGeometry, hatPose, oruFaces, type FoldInput, type FoldState } from "./etudex-oru-fold.ts";
import "./winter-oru-logo.css";

const tonal = [
  ["bw", 410, 585, 600, 180, 52],
  ["tl", 628, 775, 854, 547, 48],
  ["ch", 295, 735, 410, 585, 68],
  ["fw", 520, 715, 919, 363, 55],
  ["nk", 238, 450, 345, 575, 35],
  ["bk", 120, 455, 238, 415, null],
  ["bd", 420, 594, 545, 798, 65],
] as const;

export function EtudexOruBrand({ title }: { title: string }) {
  const id = useId();
  return (
    <>
      <OruButton id={id}>
        <defs>
          {tonal.map(([key, x1, y1, x2, y2, mid], i) => (
            <linearGradient key={key} id={`${id}-${oruFaces[i].name}-paint`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
              {(mid ? [0, mid, 100] : [0, 100]).map((offset, j) => (
                <stop key={offset} offset={`${offset}%`} style={{ stopColor: `var(--oru-${key}-${j})` }} />
              ))}
            </linearGradient>
          ))}
        </defs>
        {oruFaces.map(({ name, points }) => (
          <polygon key={name} points={points} fill={`url(#${id}-${name}-paint)`} />
        ))}
      </OruButton>
      <h1 className="agent-empty-title max-w-full text-balance">{title}</h1>
    </>
  );
}

type Frame = FoldInput & { t: number; reduced: boolean };

function FoldLayer({ id, frame, winter }: { id: string; frame: Frame; winter: boolean }) {
  const t = frame.reduced ? 0 : frame.t;
  const { panels, creases, glints, detail, squash } = foldGeometry(t, frame.reduced ? undefined : frame);
  const url = (name: string) => `url(#${id}-${name})`;
  return (
    <g opacity={frame.reduced ? 1 - frame.t : 1} strokeLinejoin="round">
      <defs>
        <linearGradient id={`${id}-paper-paint`} gradientUnits="userSpaceOnUse" x1="250" y1="156" x2="830" y2="798">
          <stop stopColor="var(--oru-frost)" />
          <stop offset=".48" stopColor="var(--oru-ice)" />
          <stop offset="1" stopColor="var(--oru-blue)" />
        </linearGradient>
        <linearGradient id={`${id}-lining-paint`} gradientUnits="userSpaceOnUse" x1="360" y1="730" x2="694" y2="198">
          <stop stopColor="var(--oru-deep)" />
          <stop offset=".55" stopColor="var(--oru-shade)" />
          <stop offset="1" stopColor="var(--oru-ice)" />
        </linearGradient>
        <linearGradient id={`${id}-flash`} gradientUnits="userSpaceOnUse" x1="-118" y1="-44" x2="118" y2="44">
          <stop stopColor="var(--oru-snow)" stopOpacity="0" />
          <stop offset=".48" stopColor="var(--oru-snow)" stopOpacity=".6" />
          <stop offset=".56" stopColor="var(--oru-snow)" />
          <stop offset="1" stopColor="var(--oru-snow)" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-surface`}>
          {panels.map(({ path }, i) => (
            <path key={i} d={path} />
          ))}
        </clipPath>
      </defs>
      {panels.map(({ path, paint, shade, specular, contact }, i) => (
        <g key={i}>
          <path d={path} fill={url(paint + "-paint")} stroke="var(--oru-edge)" strokeWidth="2.8" strokeOpacity={winter ? 1 : detail} />
          {squash < 1 && paint !== "paper" && paint !== "lining" && (
            <path d={path} fill={url(paint === "body" ? "paper-paint" : "lining-paint")} opacity={1 - squash} />
          )}
          <path d={path} fill={shade > 0 ? "var(--oru-snow)" : "var(--oru-deep)"} opacity={Math.abs(shade) * (shade > 0 ? 0.92 : 0.76)} />
          {specular > 0.005 && <path d={path} fill="var(--oru-snow)" opacity={specular * (winter ? 0.36 : 0.15)} />}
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
                <stop stopColor="var(--oru-deep)" />
                <stop offset=".38" stopColor="var(--oru-deep)" stopOpacity=".4" />
                <stop offset="1" stopColor="var(--oru-deep)" stopOpacity="0" />
              </linearGradient>
              <path d={path} fill={url("shade-" + i)} opacity={contact.strength} />
            </>
          )}
          {winter && <path className="winter-oru-light" d={path} fill="var(--oru-light)" fillOpacity={`var(--oru-lit-${paint}, 0)`} />}
        </g>
      ))}
      <g clipPath={url("surface")}>
        {winter && <rect width="1024" height="978" fill={url("glass-sheen")} />}
        <g className={winter ? "winter-oru-light" : undefined}>
          <rect width="1024" height="978" fill={url("spot")} opacity={winter ? 0.62 : 0.15 * detail} />
          {winter && <rect width="1024" height="978" fill={url("prism")} />}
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
            opacity={opacity * (winter ? 0.56 : 0.37)}
          />
        ))}
      </g>
      <g stroke="var(--oru-crease)" strokeWidth={2.6 + 1.2 * detail} strokeLinecap="round">
        {creases.map(({ path, opacity }, i) => (
          <path key={i} d={path} opacity={winter ? opacity : opacity * detail} />
        ))}
        {winter && (
          <path
            className="winter-oru-light"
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

export function OruButton({ id, children, hat }: { id: string; children: ReactNode; hat?: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const winter = !!hat;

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
      if (event.pointerType === "touch") return;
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
        className={`et-logo-tonal block overflow-visible ${winter ? "h-[68px] w-[88px]" : "oru-tonal h-[62px] w-[81px]"}`}
        viewBox="88 164 848 650"
        fill="none"
        aria-hidden="true"
      >
        <g opacity={rest}>{children}</g>
        {frame && !winter && (
          <radialGradient
            id={`${id}-spot`}
            gradientUnits="userSpaceOnUse"
            cx={512 + (frame.reduced ? 0 : frame.x * 280)}
            cy={489 + (frame.reduced ? 0 : frame.y * 280)}
            r="310"
          >
            <stop stopColor="var(--oru-snow)" />
            <stop offset="1" stopColor="var(--oru-snow)" stopOpacity="0" />
          </radialGradient>
        )}
        {frame && <FoldLayer id={id} frame={frame} winter={winter} />}
        {hat && (
          <g opacity={cap?.opacity ?? rest} transform={cap ? `translate(${cap.x} ${cap.y}) rotate(${cap.angle} 255 369)` : undefined}>
            {hat}
          </g>
        )}
      </svg>
    </button>
  );
}
