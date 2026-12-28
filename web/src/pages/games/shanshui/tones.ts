// Mandarin tone gestures: the player draws the pitch contour, left to right, on a surface where y grows downward.

import type { Point2D, ToneCheckResult, ToneId } from "./types.ts";

/** Largest extent that still counts as a tap, for normalized and pixel input. */
const TAP_NORMALIZED = 0.1;
const TAP_PIXELS = 24;
/** Coordinates beyond this can only be pixels. Normalized drags may overshoot 1 slightly. */
const NORMALIZED_LIMIT = 2;
/** Net rise or fall, relative to width, that separates a level tone from a moving one. */
const LEVEL_SLOPE = 0.28;
/** A dip needs both arms: the shorter must reach this share of the longer. */
const DIP_BALANCE = 0.22;
const MIN_MATCH_CONFIDENCE = 0.3;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export function classifyToneGesture(points: readonly Point2D[]): { detected: ToneId; confidence: number } {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length === 0) return { detected: 5, confidence: 0 };

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let trough = 0;
  pts.forEach((p, i) => {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    if (p.y > maxY) {
      maxY = p.y;
      trough = i;
    }
  });
  const width = maxX - minX;
  const height = maxY - minY;
  const extent = Math.hypot(width, height);
  const pixels = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY)) > NORMALIZED_LIMIT;
  const tap = pixels ? TAP_PIXELS : TAP_NORMALIZED;
  if (extent <= tap) return { detected: 5, confidence: clamp01(1 - 0.5 * (extent / tap)) };

  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  // Time runs left to right, so a gesture drawn backwards is never a confident answer.
  const forward = dx < -0.25 * extent ? 0.25 : 1;

  let preTroughTop = Infinity;
  for (let i = 0; i <= trough; i++) preTroughTop = Math.min(preTroughTop, pts[i].y);
  let postTroughTop = Infinity;
  for (let i = trough; i < pts.length; i++) postTroughTop = Math.min(postTroughTop, pts[i].y);
  const fall = maxY - preTroughTop;
  const rise = maxY - postTroughTop;
  const shorter = Math.min(fall, rise);
  const balance = shorter / Math.max(fall, rise, 1e-9);
  if (balance >= DIP_BALANCE && shorter >= extent * 0.12 && height >= width * 0.2) {
    return { detected: 3, confidence: clamp01(0.55 + 0.45 * Math.min(1, balance / 0.6)) * forward };
  }

  const slope = Math.abs(dy) / Math.max(width, 1e-9);
  if (slope < LEVEL_SLOPE) {
    // A wide hump ends level but is not a flat tone.
    const wobble = height / Math.max(width, 1e-9);
    return { detected: 1, confidence: clamp01(1 - Math.max(0, wobble - 0.05) * 1.6) * forward };
  }

  // Share of the vertical travel that ends up as net movement: 1 for a clean rise or fall.
  const purity = Math.abs(dy) / Math.max(height, 1e-9);
  const steepness = Math.min(1, (slope - LEVEL_SLOPE) / 0.35);
  return { detected: dy < 0 ? 2 : 4, confidence: clamp01((0.5 + 0.5 * steepness) * purity) * forward };
}

export function checkToneGesture(points: readonly Point2D[], expected: ToneId): ToneCheckResult {
  const { detected, confidence } = classifyToneGesture(points);
  return { detected, confidence, matches: detected === expected && confidence >= MIN_MATCH_CONFIDENCE };
}

/** Pitch keyframes [time, y] following the Chao tone letters: 55, 35, 214, 51 and a short neutral. */
const CONTOURS: Readonly<Record<ToneId, readonly (readonly [number, number])[]>> = {
  1: [[0, 0.14], [1, 0.14]],
  2: [[0, 0.56], [0.3, 0.5], [1, 0.1]],
  3: [[0, 0.62], [0.45, 0.92], [0.6, 0.9], [1, 0.3]],
  4: [[0, 0.08], [0.25, 0.2], [1, 0.92]],
  5: [[0.47, 0.5], [0.53, 0.53]],
};

/** Ideal contour in [0, 1] x [0, 1], where y = 0 is high pitch and y = 1 is low pitch. */
export function toneContourCurve(tone: ToneId, samples = 48): Point2D[] {
  const keys = CONTOURS[tone];
  const count = Math.max(2, Math.floor(samples));
  const start = keys[0][0];
  const end = keys[keys.length - 1][0];
  const out: Point2D[] = [];
  let k = 1;
  for (let i = 0; i < count; i++) {
    const x = start + ((end - start) * i) / (count - 1);
    while (k < keys.length - 1 && x > keys[k][0]) k++;
    const [x0, y0] = keys[k - 1];
    const [x1, y1] = keys[k];
    const f = clamp01((x - x0) / (x1 - x0));
    // Cosine easing keeps joins smooth without overshooting the keyframes.
    const eased = keys.length > 2 ? (1 - Math.cos(Math.PI * f)) / 2 : f;
    out.push({ x, y: y0 + (y1 - y0) * eased });
  }
  return out;
}

const LABELS: Readonly<Record<ToneId, { mark: string; en: string; pt: string }>> = {
  1: { mark: "ˉ", en: "High and level", pt: "Alto e constante" },
  2: { mark: "ˊ", en: "Rising", pt: "Ascendente" },
  3: { mark: "ˇ", en: "Dipping", pt: "Desce e sobe" },
  4: { mark: "ˋ", en: "Falling", pt: "Descendente" },
  5: { mark: "·", en: "Neutral", pt: "Neutro" },
};

export function toneLabel(tone: ToneId): { mark: string; en: string; pt: string } {
  return { ...LABELS[tone] };
}
