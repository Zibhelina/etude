import { memo, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import snowTexture from "@/assets/winter/composer-snow-cap.webp";
import { useI18n } from "@/lib/i18n";
import { setComposerSnowEnabled } from "@/lib/winter";
import "./winter-composer.css";

// The SVG and the flakes sample the same crest, in a 640 × 18 viewBox.
// Both ends settle flush at BASE_Y (+0.6px inside the 22px rounded border) with zero overhang.
const BASE_Y = 16.2;
const crest = [BASE_Y, 10.2, 8.8, 7.2, 7.8, 9.0, 8.2, 6.8, 6.2, 5.4, 7.2, 8.6, 8.0, 7.4, 9.2, 10.4, BASE_Y];
const step = 640 / (crest.length - 1);
function ridgeY(x: number) {
  const i = Math.min(Math.floor(x / step), crest.length - 2);
  const t = x / step - i;
  const blend = t * t * (3 - 2 * t);
  return crest[i] + (crest[i + 1] - crest[i]) * blend;
}

const skyline = Array.from({ length: 321 }, (_, i) => {
  const x = i * 2;
  const edgeFade = Math.min(1, x / 32, (640 - x) / 32);
  const grain = (Math.sin(x * 1.4) * 0.18 + Math.sin(x * 0.32) * 0.24) * edgeFade;
  return `${x},${Math.min(BASE_Y, ridgeY(x) + grain).toFixed(2)}`;
}).join(" ");

const SnowCap = memo(function SnowCap() {
  const id = useId();
  return (
    <svg className="winter-cap" aria-hidden="true" viewBox="0 0 640 18" preserveAspectRatio="none">
      <defs>
        <clipPath id={id}>
          <path d={`M${skyline} L640 ${BASE_Y} H0 Z`} />
        </clipPath>
        <linearGradient id={`${id}-ice`} x2="0" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".68" stopColor="#dcebfa" />
          <stop offset="1" stopColor="#aecbe5" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="640" y2="0">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset=".045" stopColor="white" stopOpacity=".78" />
          <stop offset=".955" stopColor="white" stopOpacity=".78" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-rim`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="640" y2="0">
          <stop offset="0" stopColor="#8eb4d6" stopOpacity="0" />
          <stop offset=".04" stopColor="#8eb4d6" stopOpacity=".45" />
          <stop offset=".96" stopColor="#8eb4d6" stopOpacity=".45" />
          <stop offset="1" stopColor="#8eb4d6" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="640" height="18" fill={`url(#${id}-ice)`} />
        <image href={snowTexture} x="-100" y="-2" width="840" height="19" preserveAspectRatio="none" />
      </g>
      <path d={`M0 ${BASE_Y} H640`} fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1" />
      <polyline points={skyline} fill="none" stroke={`url(#${id}-edge)`} strokeWidth=".95" />
      {[74, 175, 338, 426, 565].map((x, i) => (
        <path
          key={x}
          className="winter-glint"
          style={{ animationDelay: `${-i * 1.73}s` }}
          transform={`translate(${x} ${ridgeY(x)})`}
          d="M0 -3.4 L.5 -.7 2.6 0 .5 .7 0 3.4 -.5 .7 -2.6 0 -.5 -.7Z"
          fill="white"
        />
      ))}
    </svg>
  );
});

function FrostCorner({ side }: { side: "left" | "right" }) {
  return (
    <svg className={`winter-frost winter-frost-${side}`} viewBox="0 0 240 135" fill="none" stroke="currentColor" strokeWidth=".55">
      <path d="M240 124 225 119 218 111 203 109 191 99 178 97 168 91 M218 111 220 102 215 94 217 87 211 76 M220 102 231 93 228 83 233 67 230 54 M231 93 240 87 M203 109 198 119 186 123 181 135 M198 119 206 127 203 135 M186 123 174 117 156 119 140 112 131 113" />
      <path strokeWidth=".35" d="M225 119 227 108 239 103 M227 108 220 102 M215 94 205 91 202 83 M205 91 191 99 186 111 174 117 159 108 M228 83 217 87 M198 119 186 111 M206 127 219 125 225 119 M219 125 222 135 M156 119 145 128 124 125 108 132 M145 128 151 135 M233 67 225 65 219 54" />
    </svg>
  );
}

function Snowfall({ active, thawed }: { active: boolean; thawed: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const thawedRef = useRef(thawed);
  thawedRef.current = thawed;
  const flakesRef = useRef(
    Array.from({ length: 28 }, (_, i) => {
      const depth = i % 3;
      return {
        x: (i * 0.618 + 0.08) % 1,
        y: Math.random(),
        phase: Math.random() * 2 * Math.PI,
        speed: 7 + depth * 4.2 + Math.random() * 4,
        radius: 0.72 + depth * 0.34 + Math.random() * 0.28,
        opacity: 0.28 + depth * 0.14 + Math.random() * 0.16,
      };
    }),
  );
  const controlRef = useRef<{ setThawed(next: boolean): void } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!active || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const root = document.documentElement;
    const motion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const flakes = flakesRef.current;
    const MIN_FRAME_MS = 30;
    let width = 0;
    let height = 0;
    let count = 0;
    let color: string;
    let reduced = false;
    let frame = 0;
    let pausedForThaw = thawedRef.current;
    let windowFocused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
    let elapsed = 0;
    let lastTime = 0;
    let lastDraw = 0;

    const shouldAnimate = () => !reduced && !pausedForThaw && windowFocused && !document.hidden;

    const render = (now: number) => {
      elapsed += Math.max(0, Math.min((now - lastTime) / 1000, 0.06));
      lastTime = now;
      lastDraw = now;
      ctx.clearRect(0, 0, width, height);
      const breeze = Math.sin(elapsed * 0.28) * 4.2;
      const topFade = height * 0.3;
      const sideFade = width * 0.08;
      for (let i = 0; i < count; i++) {
        const f = flakes[i];
        const wind = reduced ? 0 : Math.sin(elapsed * 0.68 + f.phase) * 6.5 + breeze;
        const x = f.x * width + wind;
        const y = reduced ? 16 + f.y * (height - 32) : (f.y * height + elapsed * f.speed) % height;
        // Canvas extends 29px past each cap shoulder (left: -10px vs cap left: 19px) and sits 0.5px lower than the 9px cap.
        const u = Math.max(0, Math.min(1, (x - 29) / (width - 58)));
        const landing = height - 9.5 + ridgeY(u * 640) * 9 / 18;
        if (y >= landing) continue;
        const edgeAlpha = Math.min(1, y / topFade, x / sideFade, (width - x) / sideFade, (landing - y) / 6);
        if (edgeAlpha <= 0) continue;
        ctx.globalAlpha = f.opacity * edgeAlpha;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, f.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      if (shouldAnimate()) frame = requestAnimationFrame(tick);
    };

    const tick = (now: number) => {
      frame = 0;
      if (!shouldAnimate()) return;
      if (now - lastDraw < MIN_FRAME_MS) {
        frame = requestAnimationFrame(tick);
        return;
      }
      render(now);
    };

    const stop = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const redraw = () => {
      if (document.hidden) return;
      if (width <= 60 || height <= 0) {
        refresh();
        return;
      }
      stop();
      lastTime = performance.now();
      render(lastTime);
    };

    const resume = () => {
      if (!shouldAnimate()) return;
      redraw();
    };

    const refresh = () => {
      stop();
      if (document.hidden) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (width <= 60 || !height) return;
      const scale = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const rgb = root.classList.contains("dark") ? "231, 245, 255" : "118, 162, 206";
      color = `rgb(${rgb})`;
      reduced = Boolean(motion?.matches) || root.dataset.reduceMotion === "on";
      count = reduced ? 12 : Math.max(20, Math.min(28, Math.round(16 + width / 60)));
      lastTime = performance.now();
      if (!pausedForThaw) render(lastTime);
    };

    const onBlur = () => {
      windowFocused = false;
      stop();
    };

    const onFocus = () => {
      windowFocused = true;
      resume();
    };

    controlRef.current = {
      setThawed(next: boolean) {
        pausedForThaw = next;
        if (next) {
          stop();
        } else {
          redraw();
        }
      },
    };

    const resize = new ResizeObserver(refresh);
    resize.observe(canvas);
    const theme = new MutationObserver(refresh);
    theme.observe(root, { attributes: true, attributeFilter: ["class", "data-reduce-motion"] });
    motion?.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("resize", refresh);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      controlRef.current = null;
      stop();
      resize.disconnect();
      theme.disconnect();
      motion?.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [active]);

  useEffect(() => {
    controlRef.current?.setThawed(thawed);
  }, [thawed]);

  return <canvas ref={ref} className="winter-snowfall" aria-hidden="true" />;
}

interface WinterComposerProps {
  active: boolean;
  suppressPopover: boolean;
  onHide(): void;
}

const TYPING_IDLE_MS = 4200;
const SEND_REFREEZE_MS = 1400;
const BLUR_REFREEZE_MS = 900;
const NON_TYPING_KEYS = new Set([
  "Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "Escape",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown",
]);

export const WinterComposerDecor = memo(function WinterComposerDecor({ active, suppressPopover, onHide }: WinterComposerProps) {
  const { t } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const [thawed, setThawed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const idleRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (idleRef.current !== null) {
      window.clearTimeout(idleRef.current);
      idleRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!active) {
      setThawed(false);
      return;
    }
    const composer = rootRef.current?.closest<HTMLElement>("[data-agent-composer]");
    if (!composer) return;

    const scheduleRefreeze = (delay: number) => {
      if (idleRef.current !== null) window.clearTimeout(idleRef.current);
      idleRef.current = window.setTimeout(() => {
        idleRef.current = null;
        setThawed(false);
      }, delay);
    };

    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('[contenteditable="true"], textarea, input'));

    const onTyping = (event: Event) => {
      if (!isEditable(event.target)) return;
      setThawed(true);
      scheduleRefreeze(TYPING_IDLE_MS);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isEditable(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (NON_TYPING_KEYS.has(event.key)) return;
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        scheduleRefreeze(SEND_REFREEZE_MS);
        return;
      }
      setThawed(true);
      scheduleRefreeze(TYPING_IDLE_MS);
    };

    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && composer.contains(next)) return;
      scheduleRefreeze(BLUR_REFREEZE_MS);
    };

    composer.addEventListener("input", onTyping, true);
    composer.addEventListener("paste", onTyping, true);
    composer.addEventListener("compositionupdate", onTyping, true);
    composer.addEventListener("keydown", onKeyDown, true);
    composer.addEventListener("focusout", onFocusOut);
    return () => {
      composer.removeEventListener("input", onTyping, true);
      composer.removeEventListener("paste", onTyping, true);
      composer.removeEventListener("compositionupdate", onTyping, true);
      composer.removeEventListener("keydown", onKeyDown, true);
      composer.removeEventListener("focusout", onFocusOut);
      if (idleRef.current !== null) {
        window.clearTimeout(idleRef.current);
        idleRef.current = null;
      }
    };
  }, [active]);

  function finishDismiss() {
    timerRef.current = null;
    onHide();
    toast(t("agent.winter.snowHiddenToast"), {
      action: { label: t("agent.winter.showSnowAction"), onClick: () => setComposerSnowEnabled(true) },
    });
  }

  function dismiss() {
    if (leaving) return;
    const reduced =
      (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      document.documentElement.dataset.reduceMotion === "on";
    if (reduced) {
      finishDismiss();
      return;
    }
    setLeaving(true);
    timerRef.current = window.setTimeout(finishDismiss, 200);
  }

  return (
    <div
      ref={rootRef}
      className="winter-composer"
      data-leaving={leaving || undefined}
      data-thawed={thawed || undefined}
      data-active={active}
    >
      <div aria-hidden="true" className="winter-glass">
        <FrostCorner side="right" />
        <FrostCorner side="left" />
      </div>
      <Snowfall active={active && !leaving} thawed={thawed} />
      <SnowCap />
      {active && !suppressPopover && !thawed && (
        <>
          <div className="winter-ridge-hit" aria-hidden="true" />
          <div className="winter-bridge">
            <button
              type="button"
              className="winter-hide"
              aria-label={t("agent.winter.hideSnowAria")}
              disabled={leaving}
              onMouseDown={(event) => event.preventDefault()}
              onClick={dismiss}
            >
              {t("agent.winter.hideSnow")}
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </div>
  );
});
