// The rice-paper pad: writes strokes in one mode and traces tone contours in the other. Also exports the stroke-order preview.
// Everything is drawn in units of the pad's width, matching the [0, 1] space of the stroke templates.

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { calmMotion } from "./motion";
import { isDotTemplate, samplePointOnStroke } from "./strokes";
import { toneContourCurve } from "./tones";
import type { HanziEntry, Point2D, StrokeTemplate, ToneId } from "./types";

const INK = "#1d1a17";
const CINNABAR = "#c8392d";
const JADE = "#2f8f78";
const GOLD = "#dfa53f";
/** Brush width as a share of the pad. */
const BRUSH = 0.05;
const KAI = '"Kaiti SC", STKaiti, KaiTi, "Noto Serif SC", "Noto Serif CJK SC", "Songti SC", serif';

const RING_MS = 900;
const SHIMMER_MS = 1100;
const MISS_FADE_MS = 2400;
const IDEAL_MS = 2600;
const GHOST_MS = 1250;
const GHOST_REST_MS = 550;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface PadFeedback {
  readonly ok: boolean;
  /** `performance.now()` when it happened. */
  readonly at: number;
  /** After a missed tone, the contour to show over the player's own. */
  readonly ideal?: ToneId;
}

const smoothed = new WeakMap<StrokeTemplate, StrokeTemplate>();

/** Rounds gentle bends of a template and keeps real corners, like the turn of 口, sharp. */
function brushPath(tpl: StrokeTemplate): StrokeTemplate {
  const cached = smoothed.get(tpl);
  if (cached) return cached;
  let pts: readonly Point2D[] = tpl;
  for (let pass = 0; pass < 3; pass++) {
    const out: Point2D[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
      const turn = Math.abs(Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
      if (turn > 1) out.push(b);
      else out.push({ x: lerp(b.x, a.x, 0.25), y: lerp(b.y, a.y, 0.25) }, { x: lerp(b.x, c.x, 0.25), y: lerp(b.y, c.y, 0.25) });
    }
    if (pts.length > 1) out.push(pts[pts.length - 1]);
    pts = out;
  }
  smoothed.set(tpl, pts);
  return pts;
}

/** Pressure along a stroke: dots swell, leftward sweeps lift off to a point, the rest settle at the end. */
function pressure(tpl: StrokeTemplate, t: number): number {
  if (isDotTemplate(tpl)) return lerp(0.55, 1.35, Math.sin(Math.PI * Math.min(1, t * 0.72)));
  const [a, b] = [tpl[tpl.length - 2] ?? tpl[0], tpl[tpl.length - 1]];
  const press = t < 0.3 ? lerp(1.18, 0.86, t / 0.3) : 0.86;
  if (t < 0.7) return press;
  const u = (t - 0.7) / 0.3;
  if (b.x < a.x - 0.02) return lerp(0.86, 0.24, u);
  if (b.x > a.x + 0.05 && b.y > a.y + 0.05) return u < 0.55 ? lerp(0.86, 1.4, u / 0.55) : lerp(1.4, 0.4, (u - 0.55) / 0.45);
  return lerp(0.86, 1.12, u);
}

function inkStroke(ctx: CanvasRenderingContext2D, tpl: StrokeTemplate, size: number, color: string, until = 1, scale = 1): void {
  const path = brushPath(tpl);
  const steps = isDotTemplate(tpl) ? 14 : 46;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  let from = samplePointOnStroke(path, 0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (t > until && i > 1) break;
    const to = samplePointOnStroke(path, Math.min(t, until));
    ctx.lineWidth = Math.max(0.6, size * BRUSH * scale * pressure(tpl, t));
    ctx.beginPath();
    ctx.moveTo(from.x * size, from.y * size);
    ctx.lineTo(to.x * size, to.y * size);
    ctx.stroke();
    from = to;
  }
}

/** One continuous path, so translucent colors don't bead where segments overlap. */
function linePath(ctx: CanvasRenderingContext2D, pts: readonly Point2D[], size: number, color: string, width: number, alpha: number): void {
  if (pts.length < 2 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width * size;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x * size, p.y * size) : ctx.moveTo(p.x * size, p.y * size)));
  ctx.stroke();
  ctx.restore();
}

function partialPath(tpl: StrokeTemplate, from: number, to: number): Point2D[] {
  const path = brushPath(tpl);
  return Array.from({ length: 25 }, (_, i) => samplePointOnStroke(path, lerp(from, to, i / 24)));
}

function guideGrid(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = CINNABAR;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of [[0.5, 0.03, 0.5, 0.97], [0.03, 0.5, 0.97, 0.5], [0.04, 0.04, 0.96, 0.96], [0.96, 0.04, 0.04, 0.96]]) {
    ctx.moveTo(x0 * size, y0 * size);
    ctx.lineTo(x1 * size, y1 * size);
  }
  ctx.stroke();
  ctx.restore();
}

/** Matches the canvas backing store to its box and returns a cleared context with the pad's size in CSS pixels. */
function prepare(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; width: number; height: number } | null {
  const ctx = canvas.getContext("2d");
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (!ctx || !width || !height) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

interface TrailPoint extends Point2D {
  readonly t: number;
  /** Brush width at this point, as a multiple of `BRUSH`. */
  readonly w: number;
}

interface Trail {
  pointer: number;
  points: TrailPoint[];
  /** When a rejected trail started to fade, or null while drawing. */
  missedAt: number | null;
}

function drawTrail(ctx: CanvasRenderingContext2D, trail: Trail, size: number, tone: boolean, now: number): void {
  const pts = trail.points;
  if (pts.length === 0) return;
  const fade = trail.missedAt === null ? 1 : 1 - (now - trail.missedAt) / MISS_FADE_MS;
  if (fade <= 0) return;
  ctx.save();
  ctx.lineCap = "round";
  if (trail.missedAt !== null) ctx.globalAlpha = 0.6 * fade;
  if (tone) linePath(ctx, pts, size, GOLD, 0.075, 0.24 * fade);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[Math.max(0, i - 1)];
    const along = pts.length > 1 ? i / (pts.length - 1) : 0;
    ctx.strokeStyle = trail.missedAt !== null ? CINNABAR : tone ? `rgb(${Math.round(lerp(223, 200, along))} ${Math.round(lerp(165, 57, along))} ${Math.round(lerp(63, 45, along))})` : INK;
    ctx.lineWidth = size * BRUSH * p.w * (tone ? 0.62 : 1);
    ctx.beginPath();
    ctx.moveTo(q.x * size, q.y * size);
    ctx.lineTo(p.x * size, p.y * size);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGhost(ctx: CanvasRenderingContext2D, entry: HanziEntry, index: number, size: number, elapsed: number, still: boolean): void {
  const tpl = entry.strokes[index];
  if (!tpl) return;
  for (const later of entry.strokes.slice(index + 1)) linePath(ctx, brushPath(later), size, CINNABAR, BRUSH * 0.8, 0.09);
  linePath(ctx, brushPath(tpl), size, CINNABAR, BRUSH * 0.95, 0.22);
  const phase = elapsed % (GHOST_MS + GHOST_REST_MS);
  const t = still ? 1 : Math.min(1, phase / GHOST_MS);
  const eased = t * t * (3 - 2 * t);
  linePath(ctx, partialPath(tpl, 0, eased), size, CINNABAR, BRUSH * 0.62, 0.5);
  const start = samplePointOnStroke(tpl, 0);
  const head = samplePointOnStroke(brushPath(tpl), eased);
  if (!still) {
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(head.x * size, head.y * size, size * 0.02, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = CINNABAR;
  ctx.beginPath();
  ctx.arc(start.x * size, start.y * size, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fffaf0";
  ctx.font = "700 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index + 1), start.x * size, start.y * size + 0.5);
}

const STAFF_RIGHT = 0.92;
/** Left end of the staff. The pitch labels keep their size on small pads, so their margin is in pixels there. */
const staffLeft = (size: number): number => Math.max(0.16, 46 / size);
/** Maps time and pitch, 0 at the top line and 1 at the bottom, into the staff. */
const onStaff = (p: Point2D, size: number, aspect: number): Point2D => {
  const left = staffLeft(size);
  return { x: left + p.x * (STAFF_RIGHT - left), y: (0.14 + p.y * 0.72) * aspect };
};
/** The model contours run from about 0.1 to 0.92; this stretches them over the whole staff. */
const contourOnStaff = (p: Point2D, size: number, aspect: number): Point2D => onStaff({ x: p.x, y: clamp((p.y - 0.1) / 0.82, 0, 1) }, size, aspect);

function drawStaff(ctx: CanvasRenderingContext2D, entry: HanziEntry, size: number, aspect: number, pitch: PitchLabels): void {
  ctx.save();
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.globalAlpha = 0.09;
  ctx.font = `${size * aspect * 0.78}px ${KAI}`;
  ctx.fillText(entry.char, size * (staffLeft(size) + STAFF_RIGHT) / 2, size * aspect * 0.52);
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  for (let k = 0; k < 5; k++) {
    const from = onStaff({ x: 0, y: k / 4 }, size, aspect);
    const to = onStaff({ x: 1, y: k / 4 }, size, aspect);
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    ctx.moveTo(from.x * size, from.y * size);
    ctx.lineTo(to.x * size, to.y * size);
    ctx.stroke();
    const label = k === 0 ? pitch.high : k === 2 ? pitch.mid : k === 4 ? pitch.low : "";
    ctx.globalAlpha = 0.78;
    ctx.fillText(label, from.x * size - 6, from.y * size);
  }
  ctx.restore();
}

interface PitchLabels {
  readonly high: string;
  readonly mid: string;
  readonly low: string;
}

export interface BrushLive extends Point2D {
  readonly down: boolean;
  readonly points: readonly Point2D[];
}

interface CalligraphyPadProps {
  mode: "write" | "tone";
  entry: HanziEntry;
  strokeIndex: number;
  /** Show the animated stroke guide, or in tone mode the contour to trace. */
  guide: boolean;
  feedback: PadFeedback | null;
  /** Changing this wipes any ink that wasn't accepted. */
  clearToken: number;
  label: string;
  /** Names of the top, middle and bottom lines of the tone staff. */
  pitch: PitchLabels;
  /** Receives a finished gesture and returns whether it was accepted. */
  onGesture: (points: readonly Point2D[]) => boolean;
  /** Follows the pointer while writing, once per pointer event; null when it leaves or its stroke is dropped. `points` grows in place. */
  onBrushLive?: (state: BrushLive | null) => void;
}

export function CalligraphyPad(props: CalligraphyPadProps) {
  const { mode, entry, strokeIndex, guide, clearToken, label } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const trailRef = useRef<Trail>({ pointer: -1, points: [], missedAt: null });
  const guideSince = useRef(0);

  useEffect(() => {
    trailRef.current = { pointer: -1, points: [], missedAt: null };
    return () => propsRef.current.onBrushLive?.(null);
  }, [clearToken, entry, mode]);

  useEffect(() => {
    guideSince.current = performance.now();
  }, [entry, guide, mode, strokeIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const still = calmMotion();
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const pad = prepare(canvas);
      if (!pad) return;
      const { ctx, width: size, height } = pad;
      const p = propsRef.current;
      const now = performance.now();
      const trail = trailRef.current;
      const since = p.feedback ? now - p.feedback.at : Infinity;

      if (p.mode === "write") {
        guideGrid(ctx, size);
        const fresh = p.feedback?.ok ? 1 - since / SHIMMER_MS : 0;
        p.entry.strokes.slice(0, p.strokeIndex).forEach((tpl, i) => {
          inkStroke(ctx, tpl, size, INK);
          linePath(ctx, partialPath(tpl, 0.06, 0.62), size, GOLD, BRUSH * 0.12, 0.34);
          if (i !== p.strokeIndex - 1 || fresh <= 0) return;
          const sweep = clamp((1 - fresh) * 1.5, 0, 1);
          linePath(ctx, partialPath(tpl, Math.max(0, sweep - 0.4), sweep), size, GOLD, BRUSH * 0.55, fresh);
          linePath(ctx, partialPath(tpl, Math.max(0, sweep - 0.2), sweep), size, CINNABAR, BRUSH * 0.24, fresh);
        });
        if (p.guide && trail.pointer === -1) drawGhost(ctx, p.entry, p.strokeIndex, size, now - guideSince.current, still);
        drawTrail(ctx, trail, size, false, now);
      } else {
        const aspect = height / size;
        drawStaff(ctx, p.entry, size, aspect, p.pitch);
        const missed = p.feedback?.ideal && since < IDEAL_MS ? p.feedback.ideal : null;
        const contour = missed ?? (p.guide ? p.entry.tone : null);
        if (contour !== null) {
          const curve = toneContourCurve(contour).map((q) => contourOnStaff(q, size, aspect));
          const alpha = missed ? Math.min(1, (IDEAL_MS - since) / 500) : 0.34;
          linePath(ctx, curve, size, JADE, missed ? 0.03 : 0.022, alpha);
          if (!still && trail.pointer === -1) {
            const head = curve[Math.min(curve.length - 1, Math.floor((((now - guideSince.current) % 1700) / 1100) * curve.length))];
            ctx.fillStyle = JADE;
            ctx.beginPath();
            ctx.arc(head.x * size, head.y * size, size * 0.022, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        drawTrail(ctx, trail, size, true, now);
      }

      if (p.feedback && since < RING_MS) {
        const k = 1 - since / RING_MS;
        ctx.save();
        ctx.globalAlpha = k;
        ctx.lineWidth = 2 + 5 * k;
        const ring = ctx.createLinearGradient(0, 0, size, height);
        ring.addColorStop(0, p.feedback.ok ? JADE : CINNABAR);
        ring.addColorStop(1, p.feedback.ok ? GOLD : CINNABAR);
        ctx.strokeStyle = ring;
        ctx.beginPath();
        ctx.roundRect(3, 3, size - 6, height - 6, 14);
        ctx.stroke();
        ctx.restore();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const extend = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const points = trailRef.current.points;
    const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const raw of coalesced.length ? coalesced : [e.nativeEvent]) {
      const x = (raw.clientX - box.left) / box.width;
      const y = (raw.clientY - box.top) / box.width;
      const last = points[points.length - 1];
      if (!last) {
        points.push({ x, y, t: raw.timeStamp, w: 0.8 });
        continue;
      }
      const moved = Math.hypot(x - last.x, y - last.y);
      if (moved < 0.002) continue;
      const speed = moved / Math.max(1, raw.timeStamp - last.t);
      points.push({ x, y, t: raw.timeStamp, w: lerp(last.w, clamp(1.3 - speed * 180, 0.42, 1.3), 0.3) });
    }
  };

  const report = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (mode !== "write" || !props.onBrushLive) return;
    const { pointer, points } = trailRef.current;
    if (pointer !== -1 && pointer !== e.pointerId) return;
    const tip = points[points.length - 1];
    if (pointer !== -1 && tip) return props.onBrushLive({ x: tip.x, y: tip.y, down: true, points });
    const box = e.currentTarget.getBoundingClientRect();
    props.onBrushLive({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.width, down: false, points: [] });
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (trailRef.current.pointer !== -1 || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    trailRef.current = { pointer: e.pointerId, points: [], missedAt: null };
    extend(e);
    report(e);
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (trailRef.current.pointer === e.pointerId) extend(e);
    report(e);
  };
  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const trail = trailRef.current;
    if (trail.pointer !== e.pointerId) return;
    extend(e);
    trail.pointer = -1;
    const accepted = props.onGesture(trail.points.map(({ x, y }) => ({ x, y })));
    if (accepted) trail.points = [];
    else trail.missedAt = performance.now();
    report(e);
  };
  const leave = () => {
    if (mode === "write" && trailRef.current.pointer === -1) props.onBrushLive?.(null);
  };
  // The system took the pointer away (a gesture, a call): that was never an attempt.
  const cancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (trailRef.current.pointer !== e.pointerId) return;
    trailRef.current = { pointer: -1, points: [], missedAt: null };
    props.onBrushLive?.(null);
  };

  return (
    <canvas
      ref={canvasRef}
      className="shanshui-pad"
      data-mode={mode}
      data-testid="shanshui-pad"
      role="img"
      aria-label={label}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onPointerLeave={leave}
      onLostPointerCapture={cancel}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

const PREVIEW_STROKE_MS = 520;
const PREVIEW_GAP_MS = 160;

/** Plays a character stroke by stroke, then rests on the finished form. Remount it to replay. */
export function StrokePreview({ entry, label }: { entry: HanziEntry; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const started = performance.now();
    const still = calmMotion();
    const step = PREVIEW_STROKE_MS + PREVIEW_GAP_MS;
    let frame = 0;
    const draw = () => {
      const elapsed = still ? Infinity : performance.now() - started;
      const pad = prepare(canvas);
      if (pad) {
        guideGrid(pad.ctx, pad.width);
        entry.strokes.forEach((tpl, i) => {
          const t = clamp((elapsed - i * step) / PREVIEW_STROKE_MS, 0, 1);
          if (t === 0) linePath(pad.ctx, brushPath(tpl), pad.width, INK, BRUSH * 0.8, 0.09);
          else inkStroke(pad.ctx, tpl, pad.width, t < 1 ? CINNABAR : INK, t);
        });
      }
      if (!pad || elapsed < entry.strokes.length * step) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [entry]);

  return <canvas ref={canvasRef} className="shanshui-preview" role="img" aria-label={label} />;
}
