// Piecewise cubic Hermite track f(x): exact derivatives, curvature, and signed area.

import type { TrackNode } from "./types.ts";

/** Secant turn (radians) beyond which the limestone can no longer bend and fractures into a cusp. */
export const FRACTURE_TURN = 1.45;

interface Segment {
  readonly x0: number;
  readonly h: number;
  /** f(x) = a + b*s + c*s^2 + d*s^3 with s = x - x0. */
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
}

export interface Cusp {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly slopeLeft: number;
  readonly slopeRight: number;
  /** Signed heading change: positive slams into the track, negative launches off it. */
  readonly turn: number;
}

export interface TrackSpline {
  readonly nodes: readonly TrackNode[];
  readonly segments: readonly Segment[];
  readonly cusps: readonly Cusp[];
  readonly x0: number;
  readonly x1: number;
}

export interface TrackPoint { readonly y: number; readonly d1: number; readonly d2: number }

export function buildSpline(nodes: readonly TrackNode[]): TrackSpline {
  const n = nodes.length;
  if (n < 2) throw new Error("A track needs at least two nodes");
  const h: number[] = [];
  const secant: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = nodes[i + 1].x - nodes[i].x;
    if (!(dx > 0)) throw new Error("Track nodes must have increasing x");
    h.push(dx);
    secant.push((nodes[i + 1].y - nodes[i].y) / dx);
  }

  const left = new Array<number>(n).fill(0);
  const right = new Array<number>(n).fill(0);
  const cusps: Cusp[] = [];
  for (let i = 1; i < n - 1; i++) {
    const turn = Math.atan(secant[i]) - Math.atan(secant[i - 1]);
    const fractured = nodes[i].kink === true || Math.abs(turn) > FRACTURE_TURN;
    if (fractured) {
      left[i] = secant[i - 1];
      right[i] = secant[i];
      if (Math.abs(turn) > 1e-6) {
        cusps.push({ index: i, x: nodes[i].x, y: nodes[i].y, slopeLeft: left[i], slopeRight: right[i], turn });
      }
    } else {
      // Three-point parabola slope: C1 at the node and exact for quadratics on uneven spacing.
      left[i] = (h[i] * secant[i - 1] + h[i - 1] * secant[i]) / (h[i - 1] + h[i]);
      right[i] = left[i];
    }
  }
  right[0] = n > 2 ? 1.5 * secant[0] - 0.5 * left[1] : secant[0];
  left[n - 1] = n > 2 ? 1.5 * secant[n - 2] - 0.5 * right[n - 2] : secant[0];

  const segments = h.map((dx, i): Segment => {
    const m0 = right[i];
    const m1 = left[i + 1];
    return {
      x0: nodes[i].x, h: dx, a: nodes[i].y, b: m0,
      c: (3 * secant[i] - 2 * m0 - m1) / dx,
      d: (m0 + m1 - 2 * secant[i]) / (dx * dx),
    };
  });
  return { nodes, segments, cusps, x0: nodes[0].x, x1: nodes[n - 1].x };
}

function segmentAt(spline: TrackSpline, x: number): Segment {
  const { segments } = spline;
  for (let i = segments.length - 1; i > 0; i--) if (x >= segments[i].x0) return segments[i];
  return segments[0];
}

/** Evaluates f, f', f'' at x. Beyond either end the track continues along its end tangent. */
export function evalTrack(spline: TrackSpline, x: number): TrackPoint {
  const clamped = Math.max(spline.x0, Math.min(spline.x1, x));
  const seg = segmentAt(spline, clamped);
  const s = clamped - seg.x0;
  const d1 = seg.b + s * (2 * seg.c + 3 * seg.d * s);
  const y = seg.a + s * (seg.b + s * (seg.c + seg.d * s));
  if (clamped !== x) return { y: y + d1 * (x - clamped), d1, d2: 0 };
  return { y, d1, d2: 2 * seg.c + 6 * seg.d * s };
}

/** Signed curvature f'' / (1 + f'^2)^(3/2); positive in valleys, negative on crests. */
export function signedCurvature(d1: number, d2: number): number {
  const q = 1 + d1 * d1;
  return d2 / (q * Math.sqrt(q));
}

export function curvatureAt(spline: TrackSpline, x: number): number {
  const p = evalTrack(spline, x);
  return Math.abs(signedCurvature(p.d1, p.d2));
}

const GAUSS_X = Math.sqrt(3 / 5);

/** Signed area under the track. Three-point Gauss-Legendre is exact for every cubic piece. */
export function signedArea(spline: TrackSpline, from = spline.x0, to = spline.x1): number {
  if (to < from) return -signedArea(spline, to, from);
  let total = 0;
  for (const seg of spline.segments) {
    const lo = Math.max(from, seg.x0) - seg.x0;
    const hi = Math.min(to, seg.x0 + seg.h) - seg.x0;
    if (hi <= lo) continue;
    const mid = (lo + hi) / 2;
    const half = (hi - lo) / 2;
    const f = (s: number) => seg.a + s * (seg.b + s * (seg.c + seg.d * s));
    total += (half / 9) * (5 * f(mid - half * GAUSS_X) + 8 * f(mid) + 5 * f(mid + half * GAUSS_X));
  }
  return total;
}

/** Cusp strictly passed when moving from `from` to `to`, in either direction. */
export function cuspBetween(spline: TrackSpline, from: number, to: number): Cusp | null {
  for (const c of spline.cusps) {
    if ((from < c.x && to >= c.x) || (from > c.x && to <= c.x)) return c;
  }
  return null;
}
