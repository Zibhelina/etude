// Stroke geometry and recognition for the calligraphy pad. All coordinates are normalized to [0, 1] with y pointing down.

import type { Point2D, StrokeCheckResult, StrokeTemplate } from "./types.ts";

const SAMPLES = 24;
/** Templates shorter than this are dots (丶) and accept a tap. */
const DOT_LENGTH = 0.2;
/** Minimum cosine between the drawn and expected start-to-end directions. */
const MIN_DIRECTION = 0.15;
/** Templates that bow at least this far from a straight line have a corner the player must draw. */
const MIN_CORNER_BOW = 0.18;

/** Builds a template from flat x, y pairs in hundredths: `stroke(15, 50, 85, 50)`. */
export function stroke(...xy: readonly number[]): StrokeTemplate {
  const pts: Point2D[] = [];
  for (let i = 0; i + 1 < xy.length; i += 2) pts.push({ x: xy[i] / 100, y: xy[i + 1] / 100 });
  return pts;
}

const distance = (a: Point2D, b: Point2D): number => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export function strokeLength(pts: readonly Point2D[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += distance(pts[i - 1], pts[i]);
  return total;
}

/** Returns `count` points spaced evenly along the polyline, keeping both endpoints. */
export function resampleStroke(pts: readonly Point2D[], count = SAMPLES): Point2D[] {
  if (pts.length === 0 || count <= 0) return [];
  const total = strokeLength(pts);
  if (count === 1 || total === 0) return Array.from({ length: count }, () => ({ x: pts[0].x, y: pts[0].y }));

  const out: Point2D[] = [];
  let segment = 1;
  let walked = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / (count - 1);
    let span = distance(pts[segment - 1], pts[segment]);
    while (segment < pts.length - 1 && walked + span < target) {
      walked += span;
      segment++;
      span = distance(pts[segment - 1], pts[segment]);
    }
    const a = pts[segment - 1];
    const b = pts[segment];
    const f = span === 0 ? 0 : clamp01((target - walked) / span);
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

export function isDotTemplate(tpl: StrokeTemplate): boolean {
  return strokeLength(tpl) < DOT_LENGTH;
}

/** Point at arc-length fraction `t` in [0, 1], used by the animated ghost brush. */
export function samplePointOnStroke(tpl: StrokeTemplate, t: number): Point2D {
  if (tpl.length === 0) return { x: 0.5, y: 0.5 };
  let remaining = clamp01(t) * strokeLength(tpl);
  for (let i = 1; i < tpl.length; i++) {
    const a = tpl[i - 1];
    const b = tpl[i];
    const span = distance(a, b);
    if (span > 0 && remaining <= span) {
      const f = remaining / span;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    remaining -= span;
  }
  const last = tpl[tpl.length - 1];
  return { x: last.x, y: last.y };
}

function centroid(pts: readonly Point2D[]): Point2D {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

function directionCosine(a: readonly Point2D[], b: readonly Point2D[]): number {
  const a1 = a[a.length - 1];
  const b1 = b[b.length - 1];
  const ax = a1.x - a[0].x;
  const ay = a1.y - a[0].y;
  const bx = b1.x - b[0].x;
  const by = b1.y - b[0].y;
  const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return scale < 1e-9 ? 0 : (ax * bx + ay * by) / scale;
}

/** Mean point-to-point distance once both strokes share a centroid. */
function shapeDeviation(a: readonly Point2D[], b: readonly Point2D[]): number {
  const ca = centroid(a);
  const cb = centroid(b);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.hypot(a[i].x - ca.x - (b[i].x - cb.x), a[i].y - ca.y - (b[i].y - cb.y));
  }
  return sum / a.length;
}

/** Farthest distance of the stroke from the straight line between its ends. */
function bow(pts: readonly Point2D[]): number {
  const start = pts[0];
  const end = pts[pts.length - 1];
  const chord = distance(start, end);
  let farthest = 0;
  for (const p of pts) {
    const cross = Math.abs((end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x));
    farthest = Math.max(farthest, chord < 1e-9 ? distance(p, start) : cross / chord);
  }
  return farthest;
}

const reject = (reason: StrokeCheckResult["reason"], accuracy = 0): StrokeCheckResult =>
  ({ accepted: false, accuracy: clamp01(accuracy), reason });

export function checkStroke(
  drawn: readonly Point2D[],
  template: StrokeTemplate,
  opts: { strict?: boolean; coarse?: boolean } = {},
): StrokeCheckResult {
  const points = drawn.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (points.length === 0 || template.length === 0) return reject("too-short");

  const strict = opts.strict ?? false;
  const finger = opts.coarse ? 1.15 : 1;
  const drawnLength = strokeLength(points);
  const expectedLength = strokeLength(template);
  const a = resampleStroke(points);
  const b = resampleStroke(template);
  const offset = distance(centroid(a), centroid(b));

  if (isDotTemplate(template)) {
    const reach = (strict ? 0.11 : 0.16) * finger;
    if (drawnLength > Math.max(0.32, expectedLength * 2.5)) return reject("wrong-shape");
    if (offset > reach) return reject("out-of-place");
    return { accepted: true, accuracy: clamp01(1 - 0.5 * (offset / reach)), reason: "ok" };
  }

  if (drawnLength < expectedLength * (strict ? 0.55 : 0.4)) return reject("too-short");

  const deviation = shapeDeviation(a, b);
  const backwards = shapeDeviation([...a].reverse(), b);
  if (directionCosine(a, b) < MIN_DIRECTION || backwards < deviation * 0.6) return reject("wrong-direction");

  const reach = (strict ? 0.13 : 0.19) * finger;
  if (offset > reach) return reject("out-of-place");

  const tolerance = (0.05 + 0.06 * Math.min(expectedLength, 1.2)) * (strict ? 0.7 : 1) * finger;
  const accuracy = 1 - 0.3 * (offset / reach) - 0.4 * (deviation / tolerance);
  // Averages can hide a corner cut straight across, as in the second stroke of 口. A missing hook is still fine.
  const expectedBow = bow(b);
  const cutCorner = expectedBow > MIN_CORNER_BOW && bow(a) < expectedBow * 0.4;
  const scribble = drawnLength > expectedLength * 2 + 0.1;
  if (deviation > tolerance || cutCorner || scribble) return reject("wrong-shape", accuracy * 0.5);
  return { accepted: true, accuracy: clamp01(accuracy), reason: "ok" };
}
