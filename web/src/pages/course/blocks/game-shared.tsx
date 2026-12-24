import type { ReactNode } from "react";
import { Award, RotateCcw } from "lucide-react";

/* ============================================================================
   Pure Math & Chemistry Helpers
   ============================================================================ */

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function gcdAll(nums: number[]): number {
  return nums.reduce((acc, n) => gcd(acc, n), nums[0] ?? 1);
}

export interface PlotViewport {
  width: number;
  height: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export function makeProjector(vp: PlotViewport) {
  const plotW = vp.width - vp.padL - vp.padR;
  const plotH = vp.height - vp.padT - vp.padB;
  const toX = (x: number) => vp.padL + ((x - vp.xMin) / (vp.xMax - vp.xMin)) * plotW;
  const toY = (y: number) => vp.padT + ((vp.yMax - y) / (vp.yMax - vp.yMin)) * plotH;
  return { toX, toY };
}

export function sampleCurvePath(
  fn: (x: number) => number,
  vp: PlotViewport,
  samples = 140,
): string {
  const { toX, toY } = makeProjector(vp);
  const pts: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const x = vp.xMin + ((vp.xMax - vp.xMin) * i) / samples;
    const rawY = fn(x);
    if (!Number.isFinite(rawY)) continue;
    const y = Math.max(vp.yMin - 1, Math.min(vp.yMax + 1, rawY));
    pts.push(`${pts.length === 0 ? "M" : "L"}${toX(x).toFixed(1)},${toY(y).toFixed(1)}`);
  }
  return pts.join(" ");
}

export function buildSignedAreaPolygons(
  fn: (x: number) => number,
  a: number,
  b: number,
  vp: PlotViewport,
  steps = 120,
): { positive: string[]; negative: string[] } {
  if (b <= a) return { positive: [], negative: [] };
  const { toX, toY } = makeProjector(vp);
  const y0Px = toY(0);

  const positive: string[] = [];
  const negative: string[] = [];

  let currentSign: 1 | -1 | 0 = 0;
  let runPts: Array<[number, number]> = [];

  const flushRun = () => {
    if (runPts.length < 2 || currentSign === 0) {
      runPts = [];
      currentSign = 0;
      return;
    }
    const firstX = runPts[0][0];
    const lastX = runPts[runPts.length - 1][0];
    const d = [
      `M${toX(firstX).toFixed(1)},${y0Px.toFixed(1)}`,
      ...runPts.map(([x, y]) => `L${toX(x).toFixed(1)},${toY(y).toFixed(1)}`),
      `L${toX(lastX).toFixed(1)},${y0Px.toFixed(1)}`,
      "Z",
    ].join(" ");
    if (currentSign > 0) positive.push(d);
    else negative.push(d);
    runPts = [];
    currentSign = 0;
  };

  for (let i = 0; i < steps; i++) {
    const x0 = a + ((b - a) * i) / steps;
    const x1 = a + ((b - a) * (i + 1)) / steps;
    const y0 = fn(x0);
    const y1 = fn(x1);

    const s0: 1 | -1 | 0 = Math.abs(y0) < 1e-7 ? 0 : y0 > 0 ? 1 : -1;
    const s1: 1 | -1 | 0 = Math.abs(y1) < 1e-7 ? 0 : y1 > 0 ? 1 : -1;

    if (s0 !== 0 && s1 !== 0 && s0 !== s1) {
      // Exact linear zero-crossing interpolation so teal & rose never bleed across the axis
      const xr = x0 + ((0 - y0) * (x1 - x0)) / (y1 - y0);
      if (currentSign !== s0) {
        flushRun();
        currentSign = s0;
        runPts.push([x0, y0]);
      }
      runPts.push([xr, 0]);
      flushRun();
      currentSign = s1;
      runPts.push([xr, 0], [x1, y1]);
      continue;
    }

    const segSign = s0 !== 0 ? s0 : s1;
    if (segSign === 0) {
      flushRun();
      continue;
    }
    if (currentSign !== segSign) {
      flushRun();
      currentSign = segSign;
      runPts.push([x0, y0]);
    }
    runPts.push([x1, y1]);
  }
  flushRun();

  return { positive, negative };
}

/** Renders a chemical formula like "Fe2O3" or "Ca3(PO4)2" with crisp <sub> digits. */
export function renderFormulaNodes(formula: string): ReactNode {
  const parts = formula.split(/(\d+)/);
  return parts.map((part, idx) =>
    /^\d+$/.test(part) ? <sub key={idx}>{part}</sub> : <span key={idx}>{part}</span>,
  );
}

/** Renders an ion symbol like "NH4+" or "PO43-" with proper subscripts and charge superscript. */
export function renderIonSymbol(base: string, charge: number): ReactNode {
  const absCharge = Math.abs(charge);
  const sign = charge > 0 ? "+" : "−";
  const chargeText = absCharge === 1 ? sign : `${absCharge}${sign}`;
  return (
    <>
      {renderFormulaNodes(base)}
      <sup>{chargeText}</sup>
    </>
  );
}

/* ============================================================================
   Shared Game Completion Card
   ============================================================================ */

export function GameCompleteView({
  score,
  maxScore,
  bestScore,
  summary,
  onRestart,
}: {
  score: number;
  maxScore: number;
  bestScore: number;
  summary: string;
  onRestart(): void;
}) {
  const perfect = score === maxScore;
  return (
    <div className="cb-game-complete">
      <div className="cb-pill cb-pill-success">
        <Award size={13} aria-hidden />
        <span>{perfect ? "Perfect Run" : "Challenge Complete"}</span>
      </div>
      <div className="cb-game-complete-score">
        {score} / {maxScore}
      </div>
      <p className="cb-subtitle" style={{ marginTop: 0, maxWidth: 420 }}>
        {summary}
      </p>
      <div className="cb-game-stats">
        <span className="cb-pill cb-tabular">
          Best: {Math.max(bestScore, score)} / {maxScore}
        </span>
      </div>
      <button type="button" className="cb-btn cb-btn-primary" onClick={onRestart} style={{ marginTop: 4 }}>
        <RotateCcw size={14} aria-hidden />
        <span>Play Again</span>
      </button>
    </div>
  );
}
