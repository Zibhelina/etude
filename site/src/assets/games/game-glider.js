// ORIGAMI GLIDER — Alto's Odyssey × Calculus Curve & Tangent Sculpting (f(x), f'(x), Inflection)
// Self-contained ES module: export function mountGame(container, { pt, assetBase }) -> cleanup()

const STYLE_ID = "gm-gl-style";

const CSS = `
.gm-gl-root {
  --dusk-bg: #131926;
  --dusk-hi: #1a2234;
  --apricot: #f2b880;
  --apricot-dim: rgba(242, 184, 128, 0.34);
  --cream: #f7efe2;
  --muted: #a9b2c4;
  --mint: #6fe3cf;
  --teal: #2eb8a6;
  --coral: #f07b6b;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 16px;
  overflow: hidden;
  background: var(--dusk-bg);
  border: 1.5px solid rgba(242, 184, 128, 0.34);
  box-shadow:
    0 16px 38px rgba(8, 12, 24, 0.42),
    inset 0 1px 0 rgba(255, 240, 220, 0.18);
  font-family: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--cream);
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.gm-gl-root *, .gm-gl-root *::before, .gm-gl-root *::after {
  box-sizing: border-box;
}

/* --- Dusk Glass Top Strip --- */
.gm-gl-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 9px 14px;
  background: linear-gradient(180deg, rgba(27, 35, 53, 0.96) 0%, rgba(19, 25, 38, 0.98) 100%);
  border-bottom: 1px solid rgba(242, 184, 128, 0.24);
  position: relative;
  z-index: 4;
}

.gm-gl-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.gm-gl-crest {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 9px;
  background: linear-gradient(145deg, rgba(111, 227, 207, 0.18), rgba(242, 184, 128, 0.12));
  border: 1px solid rgba(111, 227, 207, 0.42);
  display: grid;
  place-items: center;
  color: var(--mint);
}

.gm-gl-title-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.gm-gl-kicker {
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--apricot);
  opacity: 0.88;
  line-height: 1.1;
}

.gm-gl-level-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gm-gl-level-title {
  margin: 0;
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-size: 15.5px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--cream);
  line-height: 1.15;
  white-space: nowrap;
}

.gm-gl-dots {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.gm-gl-dot {
  appearance: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(242, 184, 128, 0.3);
  background: rgba(255, 248, 236, 0.04);
  color: var(--muted);
  font-family: "Fraunces", Georgia, serif;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.12s ease;
}

.gm-gl-dot:hover {
  border-color: var(--apricot);
  color: var(--cream);
  transform: translateY(-1px);
}

.gm-gl-dot[data-active="true"] {
  background: linear-gradient(180deg, rgba(242, 184, 128, 0.28), rgba(212, 146, 92, 0.18));
  border-color: var(--apricot);
  color: #fff6e8;
}

.gm-gl-dot[data-solved="true"]::after {
  content: "★";
  position: absolute;
  top: -2px;
  right: -2px;
  color: #ffd78a;
  font-size: 9px;
  line-height: 1;
}

/* --- HUD Pills & Launch Button --- */
.gm-gl-hud {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.gm-gl-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border-radius: 8px;
  background: rgba(255, 248, 238, 0.05);
  border: 1px solid rgba(242, 184, 128, 0.24);
  font-size: 11.5px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  color: #e9e2d6;
  white-space: nowrap;
}

.gm-gl-math {
  font-family: "Times New Roman", "STIX Two Text", Georgia, serif;
  font-style: italic;
  font-size: 13px;
  color: var(--apricot);
}

.gm-gl-val {
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--cream);
}

.gm-gl-pill[data-state="crit"] {
  background: rgba(111, 227, 207, 0.14);
  border-color: rgba(111, 227, 207, 0.55);
}
.gm-gl-pill[data-state="crit"] .gm-gl-val {
  color: var(--mint);
}

.gm-gl-pill[data-state="ready"] {
  background: rgba(242, 184, 128, 0.16);
  border-color: rgba(242, 184, 128, 0.62);
}
.gm-gl-pill[data-state="ready"] .gm-gl-val {
  color: #ffe0a8;
}

.gm-gl-launch {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 13px;
  border-radius: 9px;
  border: 1px solid rgba(255, 224, 172, 0.72);
  background: linear-gradient(180deg, #efb97b 0%, #c98648 100%);
  color: #1a120a;
  font-size: 12px;
  font-weight: 750;
  cursor: pointer;
  touch-action: manipulation;
  box-shadow: 0 3px 12px rgba(239, 185, 123, 0.28);
  transition: transform 0.13s ease, filter 0.14s ease, box-shadow 0.2s ease;
}

.gm-gl-launch:hover:not(:disabled) {
  filter: brightness(1.07);
  transform: translateY(-1px);
}

.gm-gl-launch[data-ready="true"] {
  background: linear-gradient(180deg, #7be8d4 0%, #39b5a3 100%);
  border-color: #bbf6ea;
  box-shadow: 0 0 18px rgba(111, 227, 207, 0.48);
}

.gm-gl-launch:disabled {
  opacity: 0.6;
  cursor: default;
}

.gm-gl-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  min-width: 32px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid rgba(242, 184, 128, 0.26);
  background: rgba(255, 248, 238, 0.05);
  color: var(--cream);
  font-size: 12px;
  cursor: pointer;
  touch-action: manipulation;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.gm-gl-btn:hover {
  background: rgba(242, 184, 128, 0.14);
  border-color: var(--apricot);
}

.gm-gl-btn[data-muted="true"] {
  color: var(--muted);
  opacity: 0.72;
}

/* --- Sky Canvas Stage & Scroll-Safe Anchor Handles --- */
.gm-gl-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9.4;
  background: #1b2840;
  overflow: hidden;
  line-height: 0;
}

.gm-gl-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: pan-y;
}

.gm-gl-handles {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 3;
}

.gm-gl-handle {
  position: absolute;
  width: 52px;
  height: 52px;
  margin: 0;
  padding: 0;
  transform: translate(-50%, -50%);
  border: none;
  border-radius: 50%;
  background: transparent;
  cursor: ns-resize;
  pointer-events: auto;
  touch-action: none;
  outline: none;
}

.gm-gl-handle:focus-visible {
  box-shadow: 0 0 0 2.5px #ffe2a8;
}

/* --- Floating Flight Feedback / Victory Toast --- */
.gm-gl-toast {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translate(-50%, 14px);
  max-width: calc(100% - 22px);
  padding: 8px 14px;
  border-radius: 11px;
  background: rgba(19, 25, 38, 0.94);
  border: 1.5px solid rgba(240, 123, 107, 0.65);
  box-shadow: 0 10px 28px rgba(6, 9, 18, 0.55);
  color: #fde8e2;
  font-size: 12px;
  font-weight: 550;
  line-height: 1.35;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.24s ease, transform 0.24s ease;
  z-index: 5;
}

.gm-gl-toast[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0);
}

.gm-gl-victory {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translate(-50%, 16px) scale(0.96);
  width: min(468px, calc(100% - 22px));
  padding: 10px 14px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(24, 34, 52, 0.96) 0%, rgba(16, 22, 35, 0.97) 100%);
  border: 1.5px solid rgba(111, 227, 207, 0.68);
  box-shadow: 0 14px 36px rgba(5, 8, 18, 0.62), 0 0 22px rgba(111, 227, 207, 0.16);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.28s ease, transform 0.3s cubic-bezier(0.2, 0.95, 0.28, 1.05);
  z-index: 6;
  line-height: 1.3;
}

.gm-gl-victory[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0) scale(1);
  pointer-events: auto;
}

.gm-gl-vic-title {
  font-family: "Fraunces", Georgia, serif;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--mint);
}

.gm-gl-vic-sub {
  font-size: 11.5px;
  color: #d0d7e4;
}

.gm-gl-next {
  appearance: none;
  flex: 0 0 auto;
  min-height: 38px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid #bbf6ea;
  background: linear-gradient(180deg, #7be8d4 0%, #39b5a3 100%);
  color: #0e1e1d;
  font-weight: 750;
  font-size: 12.5px;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}

/* --- Footer with Synchronized Derivative Sparkline f'(x) --- */
.gm-gl-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 14px;
  background: #101622;
  border-top: 1px solid rgba(242, 184, 128, 0.20);
  font-size: 11.5px;
  color: var(--muted);
}

.gm-gl-hint {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  line-height: 1.35;
}

.gm-gl-spark-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  padding: 3px 8px;
  border-radius: 8px;
  background: rgba(255, 248, 238, 0.04);
  border: 1px solid rgba(242, 184, 128, 0.22);
}

.gm-gl-spark-label {
  font-family: "Times New Roman", Georgia, serif;
  font-style: italic;
  font-size: 12.5px;
  color: var(--apricot);
  white-space: nowrap;
}

.gm-gl-spark {
  display: block;
  width: 116px;
  height: 28px;
}

@media (max-width: 560px) {
  .gm-gl-bar {
    padding: 8px 10px;
    gap: 6px;
  }
  .gm-gl-brand {
    width: 100%;
    gap: 7px;
  }
  .gm-gl-crest {
    width: 26px;
    height: 26px;
  }
  .gm-gl-kicker {
    display: none;
  }
  .gm-gl-title-group {
    flex: 1 1 auto;
  }
  .gm-gl-level-row {
    width: 100%;
    justify-content: space-between;
  }
  .gm-gl-level-title {
    font-size: 14.5px;
  }
  .gm-gl-dot {
    width: 32px;
    height: 32px;
    min-width: 32px;
    min-height: 32px;
    font-size: 11px;
  }
  .gm-gl-hud {
    width: 100%;
    flex-wrap: nowrap;
    justify-content: space-between;
    gap: 4px;
  }
  .gm-gl-pill {
    padding: 4px 6px;
    font-size: 11px;
    gap: 3px;
  }
  .gm-gl-ring-label {
    display: none;
  }
  .gm-gl-launch {
    min-height: 34px;
    padding: 0 10px;
    font-size: 12px;
    gap: 4px;
  }
  .gm-gl-btn {
    min-height: 34px;
    min-width: 34px;
    padding: 0 6px;
  }
  .gm-gl-stage {
    aspect-ratio: 4 / 4.2;
    min-height: 360px;
  }
  .gm-gl-victory {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    bottom: 8px;
  }
  .gm-gl-next {
    min-height: 44px;
    text-align: center;
  }
  .gm-gl-footer {
    flex-wrap: wrap;
    padding: 7px 10px;
    gap: 6px;
    font-size: 11px;
  }
  .gm-gl-spark-wrap {
    width: 100%;
    gap: 12px;
    padding: 4px 10px;
  }
  .gm-gl-spark {
    flex: 1 1 auto;
    width: auto;
    min-width: 180px;
  }
}
`;

// ---- Exact C² Natural Cubic Spline Solver ----
// Given sorted knots [{x, y}, ...], computes segment polynomials S_i(t) = a + b*t + c*t^2 + d*t^3
export function buildNaturalSpline(knots) {
  const n = knots.length - 1;
  const h = new Array(n);
  for (let i = 0; i < n; i++) h[i] = knots[i + 1].x - knots[i].x;

  const alpha = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    alpha[i] =
      (3 / h[i]) * (knots[i + 1].y - knots[i].y) -
      (3 / h[i - 1]) * (knots[i].y - knots[i - 1].y);
  }

  const l = new Array(n + 1).fill(1);
  const mu = new Array(n + 1).fill(0);
  const z = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    l[i] = 2 * (knots[i + 1].x - knots[i - 1].x) - h[i - 1] * mu[i - 1];
    mu[i] = h[i] / l[i];
    z[i] = (alpha[i] - h[i - 1] * z[i - 1]) / l[i];
  }

  const c = new Array(n + 1).fill(0);
  const b = new Array(n).fill(0);
  const d = new Array(n).fill(0);
  for (let j = n - 1; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1];
    b[j] = (knots[j + 1].y - knots[j].y) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3;
    d[j] = (c[j + 1] - c[j]) / (3 * h[j]);
  }

  const segs = [];
  for (let i = 0; i < n; i++) {
    segs.push({ x0: knots[i].x, x1: knots[i + 1].x, a: knots[i].y, b: b[i], c: c[i], d: d[i] });
  }

  function evalAt(x) {
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (x <= segs[i].x1 || i === segs.length - 1) {
        seg = segs[i];
        break;
      }
    }
    const t = Math.max(0, Math.min(seg.x1 - seg.x0, x - seg.x0));
    const y = seg.a + seg.b * t + seg.c * t * t + seg.d * t * t * t;
    const dy = seg.b + 2 * seg.c * t + 3 * seg.d * t * t;
    const d2y = 2 * seg.c + 6 * seg.d * t;
    return { y, dy, d2y };
  }

  return { segs, evalAt };
}

export function ridgeHeight(level, x) {
  let h = level.ridgeBase;
  for (const pk of level.ridgePeaks) {
    const z = (x - pk.x) / pk.sig;
    h += pk.amp * Math.exp(-z * z);
  }
  return h;
}

// 3 Mathematically Verified Calculus Levels
export const GLIDER_LEVELS = [
  {
    id: 0,
    numeral: "I",
    titleEn: "I · Tangent Launch",
    titlePt: "I · Decolagem Tangente",
    start: { x: 0.07, y: 0.32 },
    end: { x: 0.93, y: 0.72 },
    anchors: [
      { x: 0.36, startY: 0.28 },
      { x: 0.65, startY: 0.34 },
    ],
    rings: [
      { x: 0.26, y: 0.44, tol: 0.068 },
      { x: 0.50, y: 0.61, tol: 0.068 },
      { x: 0.74, y: 0.69, tol: 0.068 },
    ],
    ridgeBase: 0.14,
    ridgePeaks: [
      { x: 0.50, amp: 0.30, sig: 0.11 },
      { x: 0.80, amp: 0.16, sig: 0.10 },
    ],
    hintEn: "Raise both anchors so the positive slope f'(x) > 0 clears the ridge and threads all 3 rings.",
    hintPt: "Eleve os pontos para que a inclinação f'(x) > 0 supere a montanha e atravesse os 3 anéis.",
  },
  {
    id: 1,
    numeral: "II",
    titleEn: "II · Critical Peak",
    titlePt: "II · Pico Crítico",
    start: { x: 0.07, y: 0.28 },
    end: { x: 0.93, y: 0.36 },
    anchors: [
      { x: 0.29, startY: 0.34 },
      { x: 0.50, startY: 0.42 },
      { x: 0.71, startY: 0.36 },
    ],
    rings: [
      { x: 0.29, y: 0.58, tol: 0.068 },
      { x: 0.50, y: 0.76, tol: 0.068, critical: true },
      { x: 0.71, y: 0.58, tol: 0.068 },
    ],
    ridgeBase: 0.13,
    ridgePeaks: [
      { x: 0.50, amp: 0.44, sig: 0.085 },
      { x: 0.20, amp: 0.12, sig: 0.08 },
    ],
    hintEn: "Raise the crest so the flat tangent f'(x) = 0 passes cleanly through the summit ring.",
    hintPt: "Eleve a crista para que a tangente horizontal f'(x) = 0 passe pelo anel do cume.",
  },
  {
    id: 2,
    numeral: "III",
    titleEn: "III · Inflection Canyon",
    titlePt: "III · Cânion de Inflexão",
    start: { x: 0.07, y: 0.68 },
    end: { x: 0.93, y: 0.76 },
    anchors: [
      { x: 0.29, startY: 0.58 },
      { x: 0.50, startY: 0.48 },
      { x: 0.71, startY: 0.46 },
    ],
    rings: [
      { x: 0.29, y: 0.34, tol: 0.068 },
      { x: 0.46, y: 0.45, tol: 0.068 },
      { x: 0.62, y: 0.66, tol: 0.068 },
      { x: 0.77, y: 0.77, tol: 0.068 },
    ],
    ridgeBase: 0.12,
    ridgePeaks: [
      { x: 0.16, amp: 0.16, sig: 0.08 },
      { x: 0.66, amp: 0.38, sig: 0.09 },
    ],
    hintEn: "Sculpt an S-curve: dip into the valley, then inflect upward over the canyon peak.",
    hintPt: "Molde uma curva em S: mergulhe no vale e faça a inflexão subindo sobre o pico do cânion.",
  },
];

// Pure evaluation helper (used both live and in Node verification!)
export function evaluateGliderCurve(level, anchorYs) {
  const knots = [
    level.start,
    ...level.anchors.map((a, i) => ({ x: a.x, y: anchorYs[i] })),
    level.end,
  ];
  const spline = buildNaturalSpline(knots);

  const ringHits = level.rings.map((r) => {
    const ev = spline.evalAt(r.x);
    return Math.abs(ev.y - r.y) <= r.tol;
  });

  // Sample ridge clearance & critical points along domain
  const samples = 96;
  const clearance = 0.025;
  let clippedAt = null;
  const criticalXs = [];
  let prevDy = null;
  let prevX = null;

  for (let i = 0; i <= samples; i++) {
    const x = level.start.x + (level.end.x - level.start.x) * (i / samples);
    const ev = spline.evalAt(x);
    const rh = ridgeHeight(level, x);
    if (clippedAt === null && ev.y < rh + clearance) {
      clippedAt = { x, y: ev.y };
    }
    if (prevDy !== null && prevDy * ev.dy <= 0 && Math.abs(ev.dy - prevDy) > 1e-5) {
      const frac = Math.abs(prevDy) / (Math.abs(prevDy) + Math.abs(ev.dy));
      criticalXs.push(prevX + (x - prevX) * frac);
    }
    prevDy = ev.dy;
    prevX = x;
  }

  const allRingsHit = ringHits.every(Boolean);
  const clearOfRidge = clippedAt === null;

  return {
    knots,
    spline,
    ringHits,
    hitCount: ringHits.filter(Boolean).length,
    allRingsHit,
    clearOfRidge,
    clippedAt,
    criticalXs,
    canSucceed: allRingsHit && clearOfRidge,
  };
}

// ---- Wind-Chime & Paper-Flutter WebAudio Engine ----
function createGliderAudio() {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function playChime(freq, when, dur = 0.42, vol = 0.062) {
    const ac = ensure();
    if (!ac) return;
    const t = when ?? ac.currentTime;
    const osc = ac.createOscillator();
    const osc2 = ac.createOscillator();
    const gain = ac.createGain();
    const g2 = ac.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(freq * 2, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(vol * 0.16, t + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.0005, t + dur * 0.5);

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ac.destination);

    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.02);
    osc2.stop(t + dur * 0.52 + 0.02);
  }

  const RING_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0];

  return {
    get muted() {
      return muted;
    },
    setMuted(v) {
      muted = !!v;
    },
    playLock() {
      const ac = ensure();
      if (!ac) return;
      playChime(659.25, ac.currentTime, 0.18, 0.036);
    },
    playLaunch() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      playChime(392.0, now, 0.28, 0.045);
      playChime(523.25, now + 0.06, 0.34, 0.048);
    },
    playRing(i) {
      const ac = ensure();
      if (!ac) return;
      playChime(RING_NOTES[i % RING_NOTES.length], ac.currentTime, 0.45, 0.068);
    },
    playMiss() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      playChime(293.66, now, 0.22, 0.05);
      playChime(246.94, now + 0.09, 0.3, 0.045);
    },
    playLand() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        playChime(f, now + i * 0.075, 0.65, 0.064);
      });
    },
    close() {
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

function drawCover(ctx, img, w, h) {
  const iw = img.naturalWidth || 1440;
  const ih = img.naturalHeight || 810;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
}

// ---- Main ES Module Export ----
export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  if (!container) return () => {};

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.dataset.gm = "glider";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const T = pt
    ? {
        kicker: "Cálculo · Tangentes & Inflexão",
        rings: "Anéis",
        launch: "Voar",
        flying: "Voando…",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hint: "Arraste os pontos brilhantes na curva f(x) para atravessar os anéis e toque em Voar.",
        spark: "f'(x)",
        solvedTitle: "SANTUÁRIO ALCANÇADO ★",
        solvedSub: (n) => `Todos os ${n} anéis atravessados seguindo a curva suave f(x).`,
        next: "Próximo Pico →",
        replay: "Voar de Novo ↻",
        clipMsg: "O tsuru tocou a montanha! Eleve a curva acima da crista.",
        anchorLabel: (i) => `Ponto de controle ${i + 1}`,
      }
    : {
        kicker: "Calculus · Tangents & Inflection",
        rings: "Rings",
        launch: "Launch",
        flying: "Gliding…",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hint: "Drag the glowing anchors to sculpt f(x) through every wind-ring, then tap Launch.",
        spark: "f'(x)",
        solvedTitle: "PEAK SANCTUARY REACHED ★",
        solvedSub: (n) => `All ${n} wind-rings threaded cleanly along your sculpted f(x).`,
        next: "Next Peak →",
        replay: "Glide Again ↻",
        clipMsg: "Clipped the mountain ridge! Raise the anchor above the silhouette.",
        anchorLabel: (i) => `Curve control anchor ${i + 1}`,
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  container.innerHTML = `
    <div class="gm-gl-root" data-gm-gl>
      <header class="gm-gl-bar">
        <div class="gm-gl-brand">
          <div class="gm-gl-crest" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <path d="M3 14.5L11.5 11L21 5.5L14.5 13.5L19 17.5L11 15L6.5 19.5L8 14.2L3 14.5Z" fill="#6fe3cf" stroke="#f7efe2" stroke-width="1.1" stroke-linejoin="round"/>
            </svg>
          </div>
          <div class="gm-gl-title-group">
            <span class="gm-gl-kicker">${T.kicker}</span>
            <div class="gm-gl-level-row">
              <h3 class="gm-gl-level-title" data-el="title"></h3>
              <div class="gm-gl-dots" role="tablist">
                ${GLIDER_LEVELS.map(
                  (lv, i) =>
                    `<button type="button" class="gm-gl-dot" data-lv="${i}" aria-label="${pt ? lv.titlePt : lv.titleEn}">${lv.numeral}</button>`
                ).join("")}
              </div>
            </div>
          </div>
        </div>

        <div class="gm-gl-hud">
          <div class="gm-gl-pill" data-el="slope-pill">
            <span class="gm-gl-math">f'(x)</span>
            <span>=</span>
            <span class="gm-gl-val" data-el="slope-val">+0.00</span>
          </div>
          <div class="gm-gl-pill" data-el="ring-pill" title="${T.rings}">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <ellipse cx="8" cy="8" rx="3.4" ry="6.2" stroke="#f2b880" stroke-width="1.6"/>
            </svg>
            <span class="gm-gl-ring-label">${T.rings}:</span>
            <span class="gm-gl-val" data-el="ring-val">0/3</span>
          </div>

          <button type="button" class="gm-gl-launch" data-action="launch">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
              <path d="M5 3.5l15 8.5-15 8.5V3.5z"/>
            </svg>
            <span data-el="launch-label">${T.launch}</span>
          </button>

          <button type="button" class="gm-gl-btn" data-action="reset" aria-label="${T.reset}" title="${T.reset}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>
            </svg>
          </button>

          <button type="button" class="gm-gl-btn" data-action="mute" aria-label="${T.mute}" title="${T.mute}">
            <svg data-el="vol-on" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/>
            </svg>
            <svg data-el="vol-off" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>
            </svg>
          </button>
        </div>
      </header>

      <div class="gm-gl-stage" data-el="stage">
        <canvas class="gm-gl-canvas" data-el="main-canvas"></canvas>
        <div class="gm-gl-handles" data-el="handles"></div>

        <div class="gm-gl-toast" data-el="toast" role="status" aria-live="polite"></div>

        <div class="gm-gl-victory" data-el="victory" role="status" aria-live="polite">
          <div>
            <div class="gm-gl-vic-title">${T.solvedTitle}</div>
            <div class="gm-gl-vic-sub" data-el="vic-sub"></div>
          </div>
          <button type="button" class="gm-gl-next" data-action="next"></button>
        </div>
      </div>

      <footer class="gm-gl-footer">
        <span class="gm-gl-hint">${T.hint}</span>
        <div class="gm-gl-spark-wrap">
          <span class="gm-gl-spark-label">${T.spark}</span>
          <canvas class="gm-gl-spark" data-el="spark-canvas"></canvas>
        </div>
      </footer>
    </div>
  `;

  const root = container.querySelector("[data-gm-gl]");
  const stageEl = root.querySelector('[data-el="stage"]');
  const canvas = root.querySelector('[data-el="main-canvas"]');
  const ctx = canvas.getContext("2d");
  const sparkCanvas = root.querySelector('[data-el="spark-canvas"]');
  const sCtx = sparkCanvas.getContext("2d");
  const handlesEl = root.querySelector('[data-el="handles"]');
  const titleEl = root.querySelector('[data-el="title"]');
  const slopePillEl = root.querySelector('[data-el="slope-pill"]');
  const slopeValEl = root.querySelector('[data-el="slope-val"]');
  const ringPillEl = root.querySelector('[data-el="ring-pill"]');
  const ringValEl = root.querySelector('[data-el="ring-val"]');
  const launchBtn = root.querySelector('[data-action="launch"]');
  const launchLabelEl = root.querySelector('[data-el="launch-label"]');
  const resetBtn = root.querySelector('[data-action="reset"]');
  const muteBtn = root.querySelector('[data-action="mute"]');
  const volOnIcon = root.querySelector('[data-el="vol-on"]');
  const volOffIcon = root.querySelector('[data-el="vol-off"]');
  const toastEl = root.querySelector('[data-el="toast"]');
  const victoryEl = root.querySelector('[data-el="victory"]');
  const vicSubEl = root.querySelector('[data-el="vic-sub"]');
  const nextBtn = root.querySelector('[data-action="next"]');
  const dotBtns = [...root.querySelectorAll(".gm-gl-dot")];

  const audio = createGliderAudio();

  // ---- Load Twilight Mountain Sky Backdrop ----
  const skyImg = new Image();
  let skyReady = false;
  skyImg.onload = () => {
    skyReady = true;
    renderFrame(performance.now() * 0.001);
  };
  skyImg.src = `${base}glider-sky.webp`;

  // ---- Layout Metrics ----
  let cw = 840;
  let ch = 494;
  let dpr = 1;
  let padX = 28;
  let padTop = 26;
  let padBot = 24;

  function toScreen(mx, my) {
    const w = cw - padX * 2;
    const h = ch - padTop - padBot;
    return {
      x: padX + mx * w,
      y: padTop + (1 - my) * h,
    };
  }

  function screenYToMath(sy) {
    const h = Math.max(80, ch - padTop - padBot);
    return Math.max(0.16, Math.min(0.88, 1 - (sy - padTop) / h));
  }

  // ---- Game State ----
  let levelIdx = 0;
  const solvedLevels = new Set();
  let anchorYs = [];
  let activeAnchor = 0;
  let draggingIdx = -1;
  let hasInteracted = false;
  let evalState = null;
  let prevHitCount = 0;

  // Flight state
  let flight = null; // { t, duration, stopX, trail, collectedRings: Set, outcome: 'win'|'clip'|'miss' }
  let solved = false;
  let toastTimer = 0;
  let motes = [];
  let ringBursts = [];
  let handleBtns = [];

  // Gentle Alto's Odyssey twilight wind wisps drifting across the sky
  const windWisps = Array.from({ length: 7 }, (_, i) => ({
    nx: ((i * 197) % 1000) / 1000,
    ny: 0.14 + (((i * 131) % 620) / 1000),
    len: 36 + (i % 3) * 18,
    spd: 0.035 + (i % 4) * 0.012,
    alpha: 0.08 + (i % 3) * 0.04,
  }));

  function currentLevel() {
    return GLIDER_LEVELS[levelIdx];
  }

  function showToast(msg, dur = 3.8) {
    toastEl.textContent = msg;
    toastEl.dataset.visible = "true";
    toastTimer = dur;
  }

  function hideToast() {
    toastEl.dataset.visible = "false";
    toastTimer = 0;
  }

  function spawnMotes(x, y, color = "#ffe4a8", count = 12) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 22 + Math.random() * 54;
      motes.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 10,
        r: 1.6 + Math.random() * 2.1,
        color,
        life: 0.5 + Math.random() * 0.35,
        maxLife: 0.85,
      });
    }
  }

  function spawnRingBurst(x, y, color = "rgba(111, 227, 207, 0.85)") {
    if (reducedMotion) return;
    ringBursts.push({ x, y, r: 10, maxR: 44, color, life: 0.56, maxLife: 0.56 });
  }

  function updateDots() {
    dotBtns.forEach((btn) => {
      const idx = Number(btn.dataset.lv);
      btn.dataset.active = String(idx === levelIdx);
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function syncHandlePositions() {
    const lv = currentLevel();
    handleBtns.forEach((btn, i) => {
      const p = toScreen(lv.anchors[i].x, anchorYs[i]);
      btn.style.left = `${p.x}px`;
      btn.style.top = `${p.y}px`;
      btn.setAttribute("aria-valuenow", anchorYs[i].toFixed(2));
    });
  }

  function rebuildHandles() {
    const lv = currentLevel();
    handlesEl.innerHTML = "";
    handleBtns = lv.anchors.map((a, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gm-gl-handle";
      btn.setAttribute("role", "slider");
      btn.setAttribute("aria-label", T.anchorLabel(i));
      btn.setAttribute("aria-valuemin", "0.16");
      btn.setAttribute("aria-valuemax", "0.88");
      btn.setAttribute("aria-valuenow", anchorYs[i].toFixed(2));

      btn.addEventListener("pointerdown", (ev) => {
        if (flight) return;
        ev.preventDefault();
        ev.stopPropagation();
        btn.setPointerCapture?.(ev.pointerId);
        draggingIdx = i;
        activeAnchor = i;
        hasInteracted = true;
        solved = false;
        victoryEl.dataset.visible = "false";
        hideToast();
        updateFromPointer(ev.clientY);
      });

      btn.addEventListener("pointermove", (ev) => {
        if (draggingIdx !== i) return;
        ev.preventDefault();
        updateFromPointer(ev.clientY);
      });

      const endDrag = () => {
        if (draggingIdx === i) draggingIdx = -1;
      };
      btn.addEventListener("pointerup", endDrag);
      btn.addEventListener("pointercancel", endDrag);

      btn.addEventListener("keydown", (ev) => {
        if (flight) return;
        if (ev.key === "ArrowUp" || ev.key === "ArrowRight") {
          ev.preventDefault();
          activeAnchor = i;
          hasInteracted = true;
          anchorYs[i] = Math.min(0.88, anchorYs[i] + 0.03);
          recomputeCurve(true);
        } else if (ev.key === "ArrowDown" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          activeAnchor = i;
          hasInteracted = true;
          anchorYs[i] = Math.max(0.16, anchorYs[i] - 0.03);
          recomputeCurve(true);
        }
      });

      handlesEl.appendChild(btn);
      return btn;
    });
    syncHandlePositions();
  }

  function updateFromPointer(clientY) {
    if (draggingIdx < 0) return;
    const rect = canvas.getBoundingClientRect();
    const sy = clientY - rect.top;
    anchorYs[draggingIdx] = screenYToMath(sy);
    recomputeCurve(true);
  }

  function updateSlopeReadout(dy) {
    const sign = dy >= 0 ? "+" : "−";
    slopeValEl.textContent = `${sign}${Math.abs(dy).toFixed(2)}`;
    slopePillEl.dataset.state = Math.abs(dy) < 0.08 ? "crit" : "";
  }

  function recomputeCurve(playLockSound = false) {
    const lv = currentLevel();
    evalState = evaluateGliderCurve(lv, anchorYs);

    if (playLockSound && evalState.hitCount > prevHitCount) {
      audio.playLock();
    }
    prevHitCount = evalState.hitCount;

    const focusX = lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const evFocus = evalState.spline.evalAt(focusX);
    updateSlopeReadout(evFocus.dy);

    ringValEl.textContent = `${evalState.hitCount}/${lv.rings.length}`;
    ringPillEl.dataset.state = evalState.canSucceed ? "ready" : "";
    launchBtn.dataset.ready = String(evalState.canSucceed);

    syncHandlePositions();
    renderSparkline(null);
    renderFrame(performance.now() * 0.001);
  }

  function loadLevel(idx) {
    levelIdx = ((idx % GLIDER_LEVELS.length) + GLIDER_LEVELS.length) % GLIDER_LEVELS.length;
    const lv = currentLevel();
    anchorYs = lv.anchors.map((a) => a.startY);
    activeAnchor = Math.floor(lv.anchors.length / 2);
    draggingIdx = -1;
    flight = null;
    solved = false;
    motes = [];
    ringBursts = [];
    prevHitCount = 0;
    titleEl.textContent = pt ? lv.titlePt : lv.titleEn;
    launchLabelEl.textContent = T.launch;
    launchBtn.disabled = false;
    victoryEl.dataset.visible = "false";
    hideToast();
    updateDots();
    rebuildHandles();
    recomputeCurve(false);
  }

  function launchGlider() {
    if (flight) return;
    const lv = currentLevel();
    hideToast();
    victoryEl.dataset.visible = "false";
    solved = false;

    const outcome = !evalState.clearOfRidge
      ? "clip"
      : evalState.allRingsHit
      ? "win"
      : "miss";
    const stopX = outcome === "clip" ? evalState.clippedAt.x : lv.end.x;
    const fracSpan = (stopX - lv.start.x) / (lv.end.x - lv.start.x);
    const duration = reducedMotion ? 0.35 : Math.max(0.7, 2.05 * fracSpan);

    flight = {
      t: 0,
      duration,
      stopX,
      trail: [],
      collectedRings: new Set(),
      outcome,
    };
    launchBtn.disabled = true;
    launchLabelEl.textContent = T.flying;
    audio.playLaunch();
  }

  function finishFlight() {
    const lv = currentLevel();
    const outcome = flight.outcome;
    flight = null;
    launchBtn.disabled = false;
    launchLabelEl.textContent = T.launch;

    if (outcome === "win") {
      solved = true;
      solvedLevels.add(levelIdx);
      updateDots();
      const endPt = toScreen(lv.end.x, lv.end.y);
      spawnMotes(endPt.x, endPt.y, "#6fe3cf", 22);
      vicSubEl.textContent = T.solvedSub(lv.rings.length);
      nextBtn.textContent = levelIdx < GLIDER_LEVELS.length - 1 ? T.next : T.replay;
      victoryEl.dataset.visible = "true";
      audio.playLand();
    } else if (outcome === "clip") {
      const cp = toScreen(evalState.clippedAt.x, evalState.clippedAt.y);
      spawnMotes(cp.x, cp.y, "#f07b6b", 14);
      audio.playMiss();
      showToast(T.clipMsg, 4.0);
    } else {
      audio.playMiss();
      showToast(pt ? lv.hintPt : lv.hintEn, 4.4);
    }

    const focusX = lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    updateSlopeReadout(evalState.spline.evalAt(focusX).dy);
    renderSparkline(null);
  }

  function resizeCanvas() {
    const rect = stageEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    cw = rect.width;
    ch = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    padX = cw < 520 ? 18 : 30;
    padTop = cw < 520 ? 26 : 28;
    padBot = cw < 520 ? 22 : 24;

    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);

    const sRect = sparkCanvas.getBoundingClientRect();
    if (sRect.width && sRect.height) {
      sparkCanvas.width = Math.round(sRect.width * dpr);
      sparkCanvas.height = Math.round(sRect.height * dpr);
    }

    syncHandlePositions();
    renderSparkline(null);
    renderFrame(performance.now() * 0.001);
  }

  function toggleMute() {
    const next = !audio.muted;
    audio.setMuted(next);
    muteBtn.dataset.muted = String(next);
    muteBtn.setAttribute("aria-label", next ? T.unmute : T.mute);
    muteBtn.setAttribute("title", next ? T.unmute : T.mute);
    volOnIcon.style.display = next ? "none" : "";
    volOffIcon.style.display = next ? "" : "none";
  }

  // Mouse-only fallback drag directly on canvas near an anchor (touch uses handles to preserve page scroll!)
  function onCanvasPointerDown(ev) {
    if (ev.pointerType === "touch" || flight) return;
    const rect = canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const lv = currentLevel();
    let best = -1;
    let bestD = 32;
    for (let i = 0; i < lv.anchors.length; i++) {
      const p = toScreen(lv.anchors[i].x, anchorYs[i]);
      const d = Math.hypot(px - p.x, py - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      draggingIdx = best;
      activeAnchor = best;
      hasInteracted = true;
      canvas.setPointerCapture?.(ev.pointerId);
      updateFromPointer(ev.clientY);
    }
  }

  function onCanvasPointerMove(ev) {
    if (draggingIdx >= 0 && ev.pointerType !== "touch") {
      updateFromPointer(ev.clientY);
    }
  }

  function onCanvasPointerUp() {
    draggingIdx = -1;
  }

  const onLaunchClick = () => launchGlider();
  const onResetClick = () => loadLevel(levelIdx);
  const onMuteClick = () => toggleMute();
  const onNextClick = () => loadLevel(levelIdx + 1);
  const dotListeners = dotBtns.map((btn) => {
    const fn = () => loadLevel(Number(btn.dataset.lv));
    btn.addEventListener("click", fn);
    return { btn, fn };
  });

  canvas.addEventListener("pointerdown", onCanvasPointerDown);
  canvas.addEventListener("pointermove", onCanvasPointerMove);
  canvas.addEventListener("pointerup", onCanvasPointerUp);
  canvas.addEventListener("pointercancel", onCanvasPointerUp);
  launchBtn.addEventListener("click", onLaunchClick);
  resetBtn.addEventListener("click", onResetClick);
  muteBtn.addEventListener("click", onMuteClick);
  nextBtn.addEventListener("click", onNextClick);

  // ---- Drawing Routines ----
  function drawSkyBackdrop() {
    if (skyReady) {
      drawCover(ctx, skyImg, cw, ch);
      // Subtle upper indigo veil for crisp cream curve legibility
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "rgba(13, 19, 34, 0.24)");
      g.addColorStop(0.55, "rgba(16, 22, 36, 0.06)");
      g.addColorStop(1, "rgba(12, 17, 29, 0.28)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "#15233a");
      g.addColorStop(0.65, "#4d677b");
      g.addColorStop(1, "#d9a37b");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }

    // Subtle cartographic coordinate grid hairlines + Alto's Odyssey twilight wind wisps
    ctx.save();
    ctx.strokeStyle = "rgba(247, 239, 226, 0.06)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const p = toScreen(0, i * 0.2);
      ctx.beginPath();
      ctx.moveTo(padX, p.y);
      ctx.lineTo(cw - padX, p.y);
      ctx.stroke();
    }
    if (!reducedMotion) {
      for (const w of windWisps) {
        const wx = w.nx * cw;
        const wy = w.ny * ch;
        const grad = ctx.createLinearGradient(wx - w.len, wy, wx, wy);
        grad.addColorStop(0, "rgba(255, 244, 226, 0)");
        grad.addColorStop(0.5, `rgba(255, 244, 226, ${w.alpha})`);
        grad.addColorStop(1, "rgba(255, 244, 226, 0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(wx - w.len, wy);
        ctx.quadraticCurveTo(wx - w.len * 0.5, wy - 3, wx, wy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawMountainRidge() {
    const lv = currentLevel();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, ch);
    const steps = 72;
    for (let i = 0; i <= steps; i++) {
      const mx = i / steps;
      const my = ridgeHeight(lv, mx);
      const p = toScreen(mx, my);
      ctx.lineTo(p.x, p.y);
    }
    ctx.lineTo(cw, ch);
    ctx.closePath();

    const rg = ctx.createLinearGradient(0, ch * 0.35, 0, ch);
    rg.addColorStop(0, "rgba(24, 34, 54, 0.86)");
    rg.addColorStop(0.55, "rgba(17, 25, 42, 0.94)");
    rg.addColorStop(1, "rgba(12, 18, 30, 0.98)");
    ctx.fillStyle = rg;
    ctx.fill();

    // Subtle moonlit apricot-cream rim highlight on the ridge silhouette
    ctx.strokeStyle = evalState?.clearOfRidge
      ? "rgba(242, 194, 148, 0.38)"
      : "rgba(240, 123, 107, 0.65)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const mx = i / steps;
      const my = ridgeHeight(lv, mx);
      const p = toScreen(mx, my);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawLaunchAndSanctuary(time) {
    const lv = currentLevel();
    const startP = toScreen(lv.start.x, lv.start.y);
    const endP = toScreen(lv.end.x, lv.end.y);

    // Left Launch Cliff platform
    ctx.save();
    ctx.fillStyle = "#192336";
    ctx.strokeStyle = "rgba(242, 184, 128, 0.48)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, startP.y + 8);
    ctx.lineTo(startP.x + 12, startP.y + 8);
    ctx.lineTo(startP.x - 4, ch);
    ctx.lineTo(0, ch);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right Peak Sanctuary glowing shrine lantern
    const glowR = 26 + (reducedMotion ? 0 : Math.sin(time * 2.5) * 4);
    const sg = ctx.createRadialGradient(endP.x, endP.y - 4, 2, endP.x, endP.y - 4, glowR);
    sg.addColorStop(0, solved ? "rgba(111, 227, 207, 0.78)" : "rgba(255, 220, 152, 0.62)");
    sg.addColorStop(1, "rgba(255, 214, 140, 0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(endP.x, endP.y - 4, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Sanctuary stone pillar & curved torii/pagoda roof
    ctx.fillStyle = "#1a2538";
    ctx.strokeStyle = solved ? "#6fe3cf" : "#f2b880";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(endP.x - 14, endP.y + 8);
    ctx.lineTo(cw, endP.y + 8);
    ctx.lineTo(cw, ch);
    ctx.lineTo(endP.x - 4, ch);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Delicate torii gate silhouette
    ctx.strokeStyle = solved ? "#8cf0de" : "#f7cfa0";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(endP.x - 8, endP.y + 7);
    ctx.lineTo(endP.x - 8, endP.y - 12);
    ctx.moveTo(endP.x + 8, endP.y + 7);
    ctx.lineTo(endP.x + 8, endP.y - 12);
    ctx.moveTo(endP.x - 13, endP.y - 13);
    ctx.quadraticCurveTo(endP.x, endP.y - 10, endP.x + 13, endP.y - 13);
    ctx.stroke();

    ctx.restore();
  }

  function drawWindRings(time) {
    const lv = currentLevel();
    ctx.save();
    lv.rings.forEach((ring, i) => {
      const p = toScreen(ring.x, ring.y);
      const aligned = evalState.ringHits[i];
      const collected = flight?.collectedRings.has(i);
      const rOuter = cw < 520 ? 15 : 18;
      const pulse = reducedMotion ? 0 : Math.sin(time * 3 + i * 1.1) * 1.6;

      if (aligned || collected) {
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, rOuter * 1.9);
        g.addColorStop(0, collected ? "rgba(111, 227, 207, 0.55)" : "rgba(255, 218, 134, 0.42)");
        g.addColorStop(1, "rgba(255, 218, 134, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rOuter * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertical elliptical wind-ring (side-view brass hoop)
      ctx.strokeStyle = collected
        ? "#6fe3cf"
        : aligned
        ? "#ffe09a"
        : "rgba(242, 184, 128, 0.72)";
      ctx.lineWidth = aligned || collected ? 2.6 : 1.9;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rOuter * 0.48, rOuter + pulse * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Inner center bullseye dot
      ctx.fillStyle = collected ? "#aef7ea" : aligned ? "#fff4d2" : "rgba(242, 184, 128, 0.45)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // If this ring marks a Critical Peak (Level II), draw delicate f'(x)=0 horizontal hint ticks
      if (ring.critical) {
        ctx.strokeStyle = aligned ? "rgba(111, 227, 207, 0.85)" : "rgba(242, 184, 128, 0.45)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(p.x - 24, p.y - rOuter - 7);
        ctx.lineTo(p.x + 24, p.y - rOuter - 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = 'italic 600 11px "Times New Roman", Georgia, serif';
        ctx.textAlign = "center";
        ctx.fillStyle = aligned ? "#9cf2e2" : "rgba(247, 239, 226, 0.72)";
        ctx.fillText("f'(x) = 0", p.x, p.y - rOuter - 12);
      }
    });
    ctx.restore();
  }

  function drawSplineAndTangent(time) {
    const lv = currentLevel();
    const steps = 96;
    const x0 = lv.start.x;
    const x1 = lv.end.x;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Soft glow under curve
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const mx = x0 + (x1 - x0) * (i / steps);
      const ev = evalState.spline.evalAt(mx);
      const p = toScreen(mx, ev.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = evalState.canSucceed
      ? "rgba(111, 227, 207, 0.25)"
      : "rgba(242, 184, 128, 0.20)";
    ctx.lineWidth = 9;
    ctx.stroke();

    // Main sculpted curve f(x), coloring any ridge-clipping segment coral!
    for (let i = 0; i < steps; i++) {
      const mxA = x0 + (x1 - x0) * (i / steps);
      const mxB = x0 + (x1 - x0) * ((i + 1) / steps);
      const evA = evalState.spline.evalAt(mxA);
      const evB = evalState.spline.evalAt(mxB);
      const pA = toScreen(mxA, evA.y);
      const pB = toScreen(mxB, evB.y);
      const clip = evA.y < ridgeHeight(lv, mxA) + 0.025 || evB.y < ridgeHeight(lv, mxB) + 0.025;

      ctx.strokeStyle = clip
        ? "#f07b6b"
        : evalState.canSucceed
        ? "#9ef3e4"
        : "#f7e7cc";
      ctx.lineWidth = clip ? 3.0 : 2.6;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }

    // Highlight critical points (f'(x) = 0) directly on curve
    for (const cx of evalState.criticalXs) {
      const ev = evalState.spline.evalAt(cx);
      const p = toScreen(cx, ev.y);
      ctx.fillStyle = "#6fe3cf";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live Dashed Tangent Line at active anchor (or under gliding Tsuru)
    const tx = flight
      ? lv.start.x + (flight.stopX - lv.start.x) * (flight.t / flight.duration)
      : lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const evT = evalState.spline.evalAt(tx);
    const pT = toScreen(tx, evT.y);
    const dxMath = 0.085;
    const pLeft = toScreen(tx - dxMath, evT.y - evT.dy * dxMath);
    const pRight = toScreen(tx + dxMath, evT.y + evT.dy * dxMath);
    const isZeroSlope = Math.abs(evT.dy) < 0.08;

    ctx.strokeStyle = isZeroSlope ? "#6fe3cf" : "rgba(255, 224, 156, 0.90)";
    ctx.lineWidth = 1.75;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pLeft.x, pLeft.y);
    ctx.lineTo(pRight.x, pRight.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Forward tangent velocity arrowhead at right tip
    const tAng = Math.atan2(pRight.y - pLeft.y, pRight.x - pLeft.x);
    ctx.fillStyle = isZeroSlope ? "#6fe3cf" : "#ffe09a";
    ctx.beginPath();
    ctx.moveTo(pRight.x, pRight.y);
    ctx.lineTo(pRight.x - Math.cos(tAng - 0.45) * 7.5, pRight.y - Math.sin(tAng - 0.45) * 7.5);
    ctx.lineTo(pRight.x - Math.cos(tAng + 0.45) * 7.5, pRight.y - Math.sin(tAng + 0.45) * 7.5);
    ctx.closePath();
    ctx.fill();

    // Floating compact slope pill right beside the tangent line while dragging or idle
    if (!flight) {
      const sign = evT.dy >= 0 ? "+" : "−";
      const label = `f' = ${sign}${Math.abs(evT.dy).toFixed(2)}`;
      const lx = Math.max(54, Math.min(cw - 54, pT.x));
      const ly = Math.max(24, pT.y - 32);
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(label).width + 14;
      ctx.fillStyle = "rgba(16, 22, 34, 0.86)";
      ctx.strokeStyle = isZeroSlope ? "rgba(111, 227, 207, 0.72)" : "rgba(242, 184, 128, 0.55)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(lx - tw * 0.5, ly - 10, tw, 20, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isZeroSlope ? "#8ef2e0" : "#ffebc4";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx, ly + 0.5);
    }

    // Draw glowing brass-and-cream draggable control anchors
    lv.anchors.forEach((a, i) => {
      const p = toScreen(a.x, anchorYs[i]);
      const isActive = i === draggingIdx || i === activeAnchor;
      const r = isActive ? 12 : 10.5;

      // Subtle vertical guide rail
      ctx.strokeStyle = isActive ? "rgba(255, 222, 160, 0.25)" : "rgba(255, 248, 232, 0.09)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(p.x, padTop + 10);
      ctx.lineTo(p.x, ch - padBot - 10);
      ctx.stroke();
      ctx.setLineDash([]);

      // Soft pulsing halo
      const pulse = reducedMotion ? 0 : Math.sin(time * 3.4 + i) * 2;
      ctx.fillStyle = isActive ? "rgba(255, 218, 138, 0.26)" : "rgba(242, 184, 128, 0.16)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 6 + pulse, 0, Math.PI * 2);
      ctx.fill();

      // Anchor brass ring + cream core
      ctx.fillStyle = "#192234";
      ctx.strokeStyle = isActive ? "#ffe3a2" : "#e6b478";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fff8eb";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle up/down drag chevrons on frame 1 until player touches an anchor!
      if (!hasInteracted && !flight) {
        const bob = reducedMotion ? 0 : Math.sin(time * 4 + i) * 2.5;
        ctx.strokeStyle = "rgba(255, 236, 198, 0.85)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        // Up chevron
        ctx.moveTo(p.x - 4.5, p.y - r - 5 - bob);
        ctx.lineTo(p.x, p.y - r - 9.5 - bob);
        ctx.lineTo(p.x + 4.5, p.y - r - 5 - bob);
        // Down chevron
        ctx.moveTo(p.x - 4.5, p.y + r + 5 + bob);
        ctx.lineTo(p.x, p.y + r + 9.5 + bob);
        ctx.lineTo(p.x + 4.5, p.y + r + 5 + bob);
        ctx.stroke();
      }
    });

    ctx.restore();
  }

  // Crisp Folded Origami Tsuru (Etude signature teal, mint & warm paper white!)
  function drawOrigamiTsuru(x, y, angleRad, time, flying) {
    const flap = reducedMotion ? 0 : Math.sin(time * (flying ? 14 : 4)) * (flying ? 5.5 : 2.2);
    const sc = cw < 520 ? 0.92 : 1.08;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleRad);
    ctx.scale(sc, sc);

    // Subtle luminous wind halo around Tsuru
    const hg = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
    hg.addColorStop(0, "rgba(111, 227, 207, 0.34)");
    hg.addColorStop(1, "rgba(111, 227, 207, 0)");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    // Far wing (mint shaded)
    ctx.fillStyle = "#48c7b5";
    ctx.beginPath();
    ctx.moveTo(-2, -1);
    ctx.lineTo(-10, -14 + flap * 0.6);
    ctx.lineTo(5, -3);
    ctx.closePath();
    ctx.fill();

    // Tail feather (deep origami teal)
    ctx.fillStyle = "#229587";
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(-18, -8);
    ctx.lineTo(-11, 3);
    ctx.closePath();
    ctx.fill();

    // Main folded paper body (warm paper white)
    ctx.fillStyle = "#f8f4ea";
    ctx.strokeStyle = "rgba(26, 52, 56, 0.32)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-11, 3);
    ctx.lineTo(13, -1);
    ctx.lineTo(4, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Neck & crisp beak
    ctx.fillStyle = "#6fe3cf";
    ctx.beginPath();
    ctx.moveTo(8, -1);
    ctx.lineTo(19, -5);
    ctx.lineTo(15, 1.5);
    ctx.closePath();
    ctx.fill();

    // Near wing (bright mint-white crease)
    ctx.fillStyle = "#dffaf3";
    ctx.beginPath();
    ctx.moveTo(-4, 1);
    ctx.lineTo(-7, -15 + flap);
    ctx.lineTo(7, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawFlightAndTsuru(time) {
    const lv = currentLevel();
    const wScale = cw - padX * 2;
    const hScale = ch - padTop - padBot;

    if (flight) {
      // Twin silky Alto's Odyssey paper-wind wingtip ribbons
      if (flight.trail.length > 2) {
        ctx.save();
        ctx.lineCap = "round";
        for (const offset of [-4.5, 4.5]) {
          for (let i = 1; i < flight.trail.length; i++) {
            const frac = i / flight.trail.length;
            const a = flight.trail[i - 1];
            const b = flight.trail[i];
            const waveA = Math.sin(time * 9 + i * 0.45 + offset) * (1 - frac) * 3.2;
            const waveB = Math.sin(time * 9 + (i + 1) * 0.45 + offset) * (1 - frac) * 3.2;
            ctx.strokeStyle =
              offset < 0
                ? `rgba(176, 246, 236, ${(frac * 0.62).toFixed(3)})`
                : `rgba(255, 236, 196, ${(frac * 0.56).toFixed(3)})`;
            ctx.lineWidth = 0.9 + frac * 2.1;
            ctx.beginPath();
            ctx.moveTo(a.x + a.nx * (offset + waveA), a.y + a.ny * (offset + waveA));
            ctx.lineTo(b.x + b.nx * (offset + waveB), b.y + b.ny * (offset + waveB));
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      const progress = Math.min(1, flight.t / flight.duration);
      const curX = lv.start.x + (flight.stopX - lv.start.x) * progress;
      const ev = evalState.spline.evalAt(curX);
      const p = toScreen(curX, ev.y);
      // Screen-space angle: note screen Y is inverted (-dy)
      const angle = Math.atan2(-ev.dy * hScale, wScale);
      drawOrigamiTsuru(p.x, p.y, angle, time, true);
    } else {
      // Perched at launch cliff (or resting peacefully at Sanctuary if solved!)
      const mx = solved ? lv.end.x : lv.start.x;
      const ev = evalState.spline.evalAt(mx);
      const p = toScreen(mx, ev.y);
      const angle = solved ? 0 : Math.atan2(-ev.dy * hScale, wScale);
      drawOrigamiTsuru(p.x, p.y - 3, angle, time, false);
    }
  }

  function drawMotes() {
    if (ringBursts.length) {
      ctx.save();
      for (const b of ringBursts) {
        const f = Math.max(0, b.life / b.maxLife);
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = f * 0.85;
        ctx.lineWidth = 2.4 * f + 0.5;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.r * 0.52, b.r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (!motes.length) return;
    ctx.save();
    for (const m of motes) {
      const f = Math.max(0, m.life / m.maxLife);
      ctx.globalAlpha = f;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r * (0.4 + 0.6 * f), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- Synchronized Derivative Sparkline f'(x) ----
  function renderSparkline(playheadX) {
    const sw = sparkCanvas.width / dpr;
    const sh = sparkCanvas.height / dpr;
    if (!sw || !sh || !evalState) return;
    const lv = currentLevel();
    const x0 = lv.start.x;
    const x1 = lv.end.x;

    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sCtx.clearRect(0, 0, sw, sh);

    const midY = sh * 0.5;
    // Dashed zero line f'(x) = 0
    sCtx.strokeStyle = "rgba(247, 239, 226, 0.22)";
    sCtx.lineWidth = 1;
    sCtx.setLineDash([2, 3]);
    sCtx.beginPath();
    sCtx.moveTo(2, midY);
    sCtx.lineTo(sw - 2, midY);
    sCtx.stroke();
    sCtx.setLineDash([]);

    // Derivative curve f'(x)
    const maxSlope = 2.2;
    sCtx.strokeStyle = "#f2b880";
    sCtx.lineWidth = 1.6;
    sCtx.beginPath();
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const mx = x0 + (x1 - x0) * frac;
      const dy = evalState.spline.evalAt(mx).dy;
      const clamped = Math.max(-maxSlope, Math.min(maxSlope, dy));
      const sx = 3 + frac * (sw - 6);
      const sy = midY - (clamped / maxSlope) * (sh * 0.42);
      if (i === 0) sCtx.moveTo(sx, sy);
      else sCtx.lineTo(sx, sy);
    }
    sCtx.stroke();

    // Critical zero-crossing emerald dots
    for (const cx of evalState.criticalXs) {
      const frac = (cx - x0) / (x1 - x0);
      const sx = 3 + frac * (sw - 6);
      sCtx.fillStyle = "#6fe3cf";
      sCtx.beginPath();
      sCtx.arc(sx, midY, 2.7, 0, Math.PI * 2);
      sCtx.fill();
    }

    // Active playhead or anchor marker
    const markerX = playheadX ?? lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const mFrac = (markerX - x0) / (x1 - x0);
    const mSx = 3 + mFrac * (sw - 6);
    sCtx.strokeStyle = "rgba(111, 227, 207, 0.7)";
    sCtx.lineWidth = 1.1;
    sCtx.beginPath();
    sCtx.moveTo(mSx, 2);
    sCtx.lineTo(mSx, sh - 2);
    sCtx.stroke();
  }

  function renderFrame(time) {
    if (!cw || !ch || !evalState) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSkyBackdrop();
    drawMountainRidge();
    drawLaunchAndSanctuary(time);
    drawWindRings(time);
    drawSplineAndTangent(time);
    drawFlightAndTsuru(time);
    drawMotes();
  }

  // ---- IntersectionObserver + Visibility-Gated Loop ----
  let rafId = 0;
  let lastTs = performance.now();
  let inView = true;
  let destroyed = false;

  function tick(now) {
    rafId = 0;
    if (destroyed || !inView || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const time = now * 0.001;
    const lv = currentLevel();

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) hideToast();
    }

    if (!reducedMotion) {
      for (const w of windWisps) {
        w.nx += w.spd * dt;
        if (w.nx > 1.15) w.nx = -0.05;
      }
    }

    if (flight) {
      flight.t += dt;
      const progress = Math.min(1, flight.t / flight.duration);
      const curX = lv.start.x + (flight.stopX - lv.start.x) * progress;
      const ev = evalState.spline.evalAt(curX);
      const p = toScreen(curX, ev.y);
      const wScale = cw - padX * 2;
      const hScale = ch - padTop - padBot;
      const ang = Math.atan2(-ev.dy * hScale, wScale);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);

      flight.trail.push({ x: p.x, y: p.y, nx, ny });
      if (flight.trail.length > 28) flight.trail.shift();

      updateSlopeReadout(ev.dy);
      renderSparkline(curX);

      // Check ring collection as Tsuru passes each ring
      lv.rings.forEach((ring, idx) => {
        if (!flight.collectedRings.has(idx) && evalState.ringHits[idx] && curX >= ring.x) {
          flight.collectedRings.add(idx);
          const rp = toScreen(ring.x, ring.y);
          spawnMotes(rp.x, rp.y, "#ffe09a", 14);
          spawnRingBurst(rp.x, rp.y, "rgba(111, 227, 207, 0.9)");
          audio.playRing(idx);
        }
      });

      if (flight.t >= flight.duration) {
        finishFlight();
      }
    }

    for (let i = ringBursts.length - 1; i >= 0; i--) {
      const b = ringBursts[i];
      b.life -= dt;
      const t = 1 - Math.max(0, b.life / b.maxLife);
      b.r = 10 + (b.maxR - 10) * (1 - Math.pow(1 - t, 2.5));
      if (b.life <= 0) ringBursts.splice(i, 1);
    }

    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.vx *= Math.pow(0.12, dt);
      m.vy *= Math.pow(0.12, dt);
      m.life -= dt;
      if (m.life <= 0) motes.splice(i, 1);
    }

    renderFrame(time);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || rafId || !inView || document.hidden) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resizeCanvas()) : null;
  if (ro) {
    ro.observe(stageEl);
    ro.observe(sparkCanvas);
  }

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            inView = entries.some((e) => e.isIntersecting);
            if (inView) startLoop();
            else stopLoop();
          },
          { threshold: 0.02 }
        )
      : null;
  if (io) io.observe(root);

  const onVisChange = () => {
    if (document.hidden) stopLoop();
    else if (inView) startLoop();
  };
  document.addEventListener("visibilitychange", onVisChange);

  loadLevel(0);
  resizeCanvas();
  startLoop();

  return function cleanup() {
    destroyed = true;
    stopLoop();
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    document.removeEventListener("visibilitychange", onVisChange);
    canvas.removeEventListener("pointerdown", onCanvasPointerDown);
    canvas.removeEventListener("pointermove", onCanvasPointerMove);
    canvas.removeEventListener("pointerup", onCanvasPointerUp);
    canvas.removeEventListener("pointercancel", onCanvasPointerUp);
    launchBtn.removeEventListener("click", onLaunchClick);
    resetBtn.removeEventListener("click", onResetClick);
    muteBtn.removeEventListener("click", onMuteClick);
    nextBtn.removeEventListener("click", onNextClick);
    dotListeners.forEach(({ btn, fn }) => btn.removeEventListener("click", fn));
    audio.close();
    container.innerHTML = "";
  };
}
