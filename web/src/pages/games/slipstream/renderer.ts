// Layered Canvas2D renderer: sunlit canyon, sculpted limestone ribbon, live stress bevel, sled, and FX.

import { prefersReducedMotion } from "../shared/juice.ts";
import {
  TEX, TEX_SPAN, bakeCanyonRock, bakeLimestone, bakeMesas, bakeSpire, box, fill, hash2, path, ramp, stroke, surface,
  type Art, type Ctx, type Sprite,
} from "./materials.ts";
import { cycloidAt } from "./physics.ts";
import { evalTrack } from "./spline.ts";
import {
  PALETTE, RIBBON_THICKNESS, RIDE_HEIGHT, RING_RADIUS,
  type BoostRing, type RingOutcome, type Scene, type TrailPoint, type View,
} from "./types.ts";

export { loadArt, type Art, type ArtUrls, type Sprite } from "./materials.ts";

export class SlipstreamRenderer {
  private readonly art: Art;
  private readonly stone = bakeLimestone();
  private readonly rock = bakeCanyonRock();
  private readonly spire = bakeSpire(this.stone);
  private sky: { key: string; plate: HTMLCanvasElement; near: HTMLCanvasElement } | null = null;

  constructor(art: Art) { this.art = art; }

  draw(ctx: Ctx, w: number, h: number, dpr: number, s: Scene): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = "medium";
    this.drawSky(ctx, w, h, dpr, s);
    ctx.translate(s.shakeX, s.shakeY);
    if (s.editing) this.drawArea(ctx, w, s);
    this.drawUpdraft(ctx, s);
    this.drawCliffs(ctx, w, h, s);
    this.drawPiers(ctx, h, s);
    this.drawMist(ctx, w, h, s);
    this.drawGhost(ctx, s);
    this.drawTrail(ctx, s.previousTrail, s.view, 0.34);
    s.course.rings.forEach((ring, i) => this.drawRing(ctx, s, ring, s.rings[i] ?? "pending", false));
    this.drawRibbon(ctx, s);
    this.drawTrail(ctx, s.trail, s.view, 1);
    if (s.run && s.run.phase !== "crashed") this.drawSled(ctx, s.view, s.run.x, s.run.y, s.run.angle, 1);
    else if (!s.run) {
      const p = evalTrack(s.spline, 0);
      this.drawSled(ctx, s.view, 0, p.y, Math.atan(p.d1) * 0.35, 1);
    }
    this.drawDebris(ctx, s);
    s.course.rings.forEach((ring, i) => this.drawRing(ctx, s, ring, s.rings[i] ?? "pending", true));
    if (s.editing) this.drawActiveHandleHalo(ctx, w, s);
    this.drawFx(ctx, s);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private pattern(ctx: Ctx, tile: HTMLCanvasElement, view: View): CanvasPattern | string {
    const p = ctx.createPattern(tile, "repeat");
    if (!p) return "#e6dac3";
    const k = (view.scale * TEX_SPAN) / TEX;
    p.setTransform(new DOMMatrix([k, 0, 0, k, view.ox, view.oy]));
    return p;
  }

  /** The painted backdrop is pre-scaled to device pixels; seeded buttes slide over it. */
  private drawSky(ctx: Ctx, w: number, h: number, dpr: number, s: Scene): void {
    const key = `${w}x${h}@${dpr}:${s.course.id}`;
    if (this.sky?.key !== key) {
      const seed = s.course.length * 7 + s.course.startY * 3 + s.course.finishY;
      const near = bakeMesas(w * dpr, h * dpr, seed);
      const plate = surface(near.width, near.height);
      const g = plate.getContext("2d", { alpha: false });
      if (g) {
        const { backdrop } = this.art;
        const cover = Math.max(plate.width / backdrop.naturalWidth, plate.height / backdrop.naturalHeight);
        const bw = backdrop.naturalWidth * cover, bh = backdrop.naturalHeight * cover;
        g.imageSmoothingQuality = "high";
        g.drawImage(backdrop, (plate.width - bw) / 2, plate.height - bh, bw, bh);
      }
      this.sky = { key, plate, near };
    }
    const spare = this.sky.plate.width / dpr - w;
    const pan = (s.view.ox - w * 0.1) * 0.5;
    const drift = (k: number) => Math.round(Math.max(-spare, Math.min(0, -spare / 2 + pan * k)) * dpr) / dpr;
    const { plate, near } = this.sky;
    ctx.drawImage(plate, drift(0.08), 0, plate.width / dpr, plate.height / dpr);
    ctx.drawImage(near, drift(0.26), 0, near.width / dpr, near.height / dpr);
  }

  /** Signed integral, drawn as clay above the baseline and carved air below it. */
  private drawArea(ctx: Ctx, w: number, s: Scene): void {
    const { view, spline, course } = s;
    const y0 = view.oy;
    const xEnd = view.ox + course.length * view.scale;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(view.ox, y0);
    for (let i = 0; i <= 120; i++) {
      const x = (course.length * i) / 120;
      ctx.lineTo(view.ox + x * view.scale, view.oy - evalTrack(spline, x).y * view.scale);
    }
    ctx.lineTo(xEnd, y0);
    ctx.closePath();
    ctx.clip();
    box(ctx, "rgba(190, 92, 54, 0.2)", 0, y0 - 4000, w, 4000);
    box(ctx, "rgba(62, 112, 150, 0.26)", 0, y0, w, 4000);
    ctx.restore();
    ctx.strokeStyle = "rgba(60, 78, 100, 0.5)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 6]);
    path(ctx, [[view.ox, y0], [xEnd, y0]]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `700 ${Math.max(11, Math.round(Math.min(14, view.scale * 2.2)))}px "Inter Tight", Inter, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(156, 66, 34, 0.62)";
    ctx.fillText("−", view.ox + 4, y0 - 11);
    ctx.fillStyle = "rgba(38, 92, 130, 0.75)";
    ctx.fillText("+", view.ox + 4, y0 + 11);
  }

  private drawUpdraft(ctx: Ctx, s: Scene): void {
    const wind = s.course.updraft;
    if (!wind) return;
    const { view } = s;
    const x0 = view.ox + wind.from * view.scale, x1 = view.ox + wind.to * view.scale;
    const top = view.oy - 40 * view.scale, bottom = view.oy + 32 * view.scale;
    // A stretched radial glow keeps the column free of hard edges.
    const half = (x1 - x0) * 0.62;
    ctx.save();
    ctx.translate((x0 + x1) / 2, bottom);
    ctx.scale(1, (bottom - top) / half);
    box(ctx, ramp(ctx.createRadialGradient(0, 0, 0, 0, 0, half), [[0, "rgba(255, 252, 240, 0.7)"], [1, "rgba(255, 252, 240, 0)"]]), -half, -half, half * 2, half * 2);
    ctx.restore();
    ctx.lineCap = "round";
    for (let i = 0; i < 16; i++) {
      const u = (s.clock * (0.16 + hash2(i, 2) * 0.14) + hash2(i, 9)) % 1;
      const x = x0 + (x1 - x0) * hash2(i, 4) + Math.sin(u * 7 + i) * 5;
      const y = bottom + (top - bottom) * u;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 6, y + 3 * view.scale, x - 2, y + 7 * view.scale);
      stroke(ctx, `rgba(255, 255, 248, ${0.75 * Math.sin(u * Math.PI)})`, 1.5 + hash2(i, 6) * 2);
    }
  }

  private drawCliffs(ctx: Ctx, w: number, h: number, s: Scene): void {
    const { view, course } = s;
    const k = view.scale;
    const rock = this.pattern(ctx, this.rock, view);
    const stone = this.pattern(ctx, this.stone, view);
    const cliff = (edge: number, top: number, side: 1 | -1) => {
      const ex = view.ox + edge * k, ty = view.oy - top * k;
      const far = side > 0 ? Math.max(w, ex) + 60 : Math.min(0, ex) - 60;
      const ledges = [0, 3, 2.2, 6, 5, 9, 8];
      ctx.beginPath();
      ctx.moveTo(far, ty);
      ledges.forEach((d, i) => {
        ctx.lineTo(ex + side * d * k * -0.35, ty + i * 9 * k);
        ctx.lineTo(ex + side * d * k * -0.35, ty + (i * 9 + 7) * k);
      });
      ctx.lineTo(ex, h + 60);
      ctx.lineTo(far, h + 60);
      ctx.closePath();
      fill(ctx, rock);
      const depth = 24 * k;
      const lit = ramp(ctx.createLinearGradient(ex - side * 3 * k, 0, ex + side * depth, 0), [
        [0, side > 0 ? "rgba(255, 226, 184, 0.45)" : "rgba(72, 78, 112, 0.5)"],
        [1, side > 0 ? "rgba(255, 226, 184, 0)" : "rgba(72, 78, 112, 0.05)"],
      ]);
      fill(ctx, lit);
      // Limestone terrace on top, with its slate shadow on the rock below.
      const x = Math.min(far, ex), width = Math.abs(far - ex);
      box(ctx, "rgba(66, 80, 108, 0.42)", x, ty + 2.6 * k, width, 2.2 * k);
      box(ctx, stone, x, ty, width, 2.8 * k);
      box(ctx, "rgba(255, 253, 244, 0.9)", x, ty, width, Math.max(1.5, 0.35 * k));
    };
    cliff(0, course.startY, -1);
    cliff(course.length, course.finishY, 1);
    const stand = (img: CanvasImageSource, src: Sprite | null, cx: number, base: number, height: number, iw: number, ih: number) => {
      const dh = height * k, dw = (dh * iw) / ih;
      const x = view.ox + cx * k - dw / 2, y = view.oy - base * k - dh;
      ctx.fillStyle = "rgba(66, 80, 108, 0.3)";
      ctx.beginPath();
      ctx.ellipse(x + dw * 0.62, y + dh, dw * 0.62, 0.7 * k, 0, 0, Math.PI * 2);
      ctx.fill();
      if (src) ctx.drawImage(img, src.sx, src.sy, src.sw, src.sh, x, y, dw, dh);
      else ctx.drawImage(img, x, y, dw, dh);
    };
    const { monolith } = this.art;
    stand(monolith.img, monolith, -6.8, course.startY - 0.6, 12.5, monolith.sw, monolith.sh);
    stand(this.spire, null, course.length + 6.3, course.finishY - 0.2, 22.5, this.spire.width, this.spire.height);
  }

  private drawPiers(ctx: Ctx, h: number, s: Scene): void {
    const { view, spline } = s;
    const k = view.scale;
    const stone = this.pattern(ctx, this.stone, view);
    const half = 1.85 * k, cap = 2.55 * k;
    const bandY = (wx: number, u: number) => {
      const q = evalTrack(spline, wx);
      return view.oy - q.y * k + RIBBON_THICKNESS * Math.min(1.75, Math.hypot(1, q.d1)) * u * k;
    };
    for (const node of spline.nodes.slice(1, -1)) {
      const x = view.ox + node.x * k;
      const wl = node.x - cap / k, wr = node.x + cap / k;
      const underL = bandY(wl, 1), underC = bandY(node.x, 1), underR = bandY(wr, 1);
      const bottom = Math.max(h + 40, Math.max(underL, underR) + 12);
      ctx.save();
      path(ctx, [
        [x - cap, bandY(wl, 0.45)], [x, bandY(node.x, 0.45)], [x + cap, bandY(wr, 0.45)],
        [x + cap, underR + 1.2 * k], [x + half, underR + 2.6 * k], [x + half, bottom],
        [x - half, bottom], [x - half, underL + 2.6 * k], [x - cap, underL + 1.2 * k],
      ]);
      ctx.closePath();
      fill(ctx, stone);
      ctx.clip();
      box(ctx, "rgba(255, 250, 236, 0.46)", x - cap, Math.min(underL, underR) - 4 * k, cap * 0.62, bottom);
      box(ctx, "rgba(88, 72, 68, 0.28)", x + half * 0.22, Math.min(underL, underR) - 4 * k, cap, bottom);
      ctx.fillStyle = "rgba(86, 76, 82, 0.22)";
      for (let y = Math.max(underL, underR) + 4.8 * k; y < bottom; y += 4.6 * k) ctx.fillRect(x - cap, y, cap * 2, Math.max(1, 0.15 * k));
      ctx.translate(x, underC);
      ctx.rotate(-Math.atan(evalTrack(spline, node.x).d1));
      const cast = ramp(ctx.createLinearGradient(0, -1.2 * k, 0, 5.2 * k), [
        [0, "rgba(72, 48, 38, 0.52)"], [0.38, "rgba(72, 48, 38, 0.16)"], [1, "rgba(72, 48, 38, 0)"],
      ]);
      box(ctx, cast, -cap * 1.4, -1.2 * k, cap * 2.8, 6.4 * k);
      ctx.restore();
    }
  }

  private drawMist(ctx: Ctx, w: number, h: number, s: Scene): void {
    // On tall phones the gorge keeps falling, so the mist waits near the bottom of the screen.
    const top = Math.max(s.view.oy + 22 * s.view.scale, h * 0.74);
    const bottom = Math.max(h, top + 30 * s.view.scale);
    const g = ramp(ctx.createLinearGradient(0, top, 0, top + 26 * s.view.scale), [[0, "rgba(253, 236, 212, 0)"], [1, "rgba(253, 236, 212, 0.95)"]]);
    box(ctx, g, -20, top, w + 40, bottom - top + 40);
    for (let i = 0; i < 6; i++) {
      const rx = w * (0.16 + hash2(i, 1) * 0.16);
      const x = ((hash2(i, 3) * w * 1.4 + s.clock * (5 + i * 2)) % (w * 1.4)) - w * 0.2;
      const y = top + (10 + hash2(i, 5) * 9) * s.view.scale;
      const puff = ramp(ctx.createRadialGradient(0, 0, 0, 0, 0, rx), [[0, "rgba(255, 246, 230, 0.6)"], [1, "rgba(255, 246, 230, 0)"]]);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 0.2);
      box(ctx, puff, -rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
  }

  private drawRibbon(ctx: Ctx, s: Scene): void {
    const { view, spline, course, stress } = s;
    const k = view.scale;
    const bins = stress.length - 1;
    const xs = new Float32Array(bins + 1), top = new Float32Array(bins + 1), low = new Float32Array(bins + 1);
    for (let i = 0; i <= bins; i++) {
      const x = (course.length * i) / bins;
      const p = evalTrack(spline, x);
      xs[i] = view.ox + x * k;
      top[i] = view.oy - p.y * k;
      low[i] = top[i] + RIBBON_THICKNESS * Math.min(1.75, Math.sqrt(1 + p.d1 * p.d1)) * k;
    }
    const band = (from: Float32Array, to: Float32Array, u0: number, u1: number) => {
      ctx.beginPath();
      for (let i = 0; i <= bins; i++) ctx.lineTo(xs[i], from[i] + (to[i] - from[i]) * u0);
      for (let i = bins; i >= 0; i--) ctx.lineTo(xs[i], from[i] + (to[i] - from[i]) * u1);
      ctx.closePath();
    };
    ctx.save();
    ctx.translate(0.5 * k, 1.0 * k);
    band(top, low, 0.4, 1);
    fill(ctx, "rgba(72, 50, 40, 0.18)");
    ctx.restore();
    band(top, low, 0, 1);
    fill(ctx, this.pattern(ctx, this.stone, view));
    band(top, low, 0.62, 1);
    fill(ctx, "rgba(74, 90, 122, 0.34)");
    band(top, low, 0, 0.2);
    fill(ctx, "rgba(255, 253, 244, 0.92)");
    ctx.beginPath();
    const joint = Math.max(1, Math.round((bins * 6) / course.length));
    for (let i = joint; i < bins; i += joint) {
      ctx.moveTo(xs[i], top[i] + (low[i] - top[i]) * 0.2);
      ctx.lineTo(xs[i], low[i]);
    }
    stroke(ctx, "rgba(92, 88, 92, 0.34)", Math.max(1, 0.12 * k));
    ctx.beginPath();
    for (let i = 0; i <= bins; i++) ctx.lineTo(xs[i], low[i]);
    stroke(ctx, "rgba(64, 60, 66, 0.55)", 1);

    // Curvature stress glows along the running edge: amber at 55% of the limit, crimson at 100%.
    ctx.lineCap = "butt";
    const pulse = 0.82 + Math.sin(s.clock * 7) * 0.18;
    for (let i = 0; i < bins; i++) {
      const load = Math.max(stress[i], stress[i + 1]);
      if (load < 0.45) continue;
      const u = Math.min(1, (load - 0.55) / 0.45);
      const hot = Math.max(0, u);
      const alpha = Math.min(1, (load - 0.45) * 5);
      const color = `${Math.round(236 - hot * 36)}, ${Math.round(160 - hot * 124)}, ${Math.round(42 + hot * 2)}`;
      path(ctx, [[xs[i], top[i]], [xs[i + 1], top[i + 1]]]);
      stroke(ctx, `rgba(${color}, ${0.3 * alpha * (hot >= 1 ? pulse : 1)})`, Math.max(9, 2.2 * k));
      stroke(ctx, `rgba(${color}, ${alpha})`, Math.max(3.5, 0.62 * k));
    }
    for (const c of spline.cusps) {
      const x = view.ox + c.x * k, y = view.oy - c.y * k;
      path(ctx, [[x, y], [x - 0.4 * k, y + 1.1 * k], [x + 0.35 * k, y + 1.9 * k], [x - 0.1 * k, y + 3 * k]]);
      stroke(ctx, "rgba(58, 30, 28, 0.8)", Math.max(1.5, 0.22 * k));
    }
  }

  private drawRing(ctx: Ctx, s: Scene, ring: BoostRing, outcome: RingOutcome, front: boolean): void {
    const { view } = s;
    const k = view.scale;
    const { ring: art } = this.art;
    const cx = view.ox + (ring.x - Math.sin(ring.angle) * RIDE_HEIGHT) * k;
    const cy = view.oy - (ring.y + Math.cos(ring.angle) * RIDE_HEIGHT) * k;
    const size = (RING_RADIUS + 2.6) * 2 * k;
    const spent = !s.editing && outcome !== "pending";
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-ring.angle);
    if (!front) {
      const good = outcome === "perfect";
      if (good || outcome === "hit") {
        const glow = ramp(ctx.createRadialGradient(0, 0, size * 0.12, 0, 0, size * 0.85), [
          [0, good ? "rgba(255, 214, 110, 0.75)" : "rgba(255, 244, 214, 0.55)"],
          [1, "rgba(255, 220, 130, 0)"],
        ]);
        box(ctx, glow, -size, -size, size * 2, size * 2);
      }
      if (!spent) {
        // Tangent guide: solid gold once the sculpted track truly matches it.
        const reach = 9.5 * k;
        ctx.strokeStyle = good ? "#b57816" : "rgba(76, 90, 112, 0.85)";
        ctx.lineWidth = good ? 3 : 2;
        ctx.lineCap = "round";
        ctx.setLineDash(good ? [] : [6, 6]);
        path(ctx, [[-reach, 0], [reach, 0]]);
        ctx.stroke();
        ctx.setLineDash([]);
        path(ctx, [[reach - 7, -6], [reach, 0], [reach - 7, 6]]);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = spent && outcome === "missed" ? 0.42 : 1;
    // Foreshortened so the opening faces along the track; the sled passes between the halves.
    ctx.scale(0.5, 1);
    ctx.beginPath();
    ctx.rect(front ? 0 : -size, -size, size, size * 2);
    ctx.clip();
    ctx.drawImage(art.img, art.sx, art.sy, art.sw, art.sh, (-size * art.sw) / art.sh / 2, -size / 2, (size * art.sw) / art.sh, size);
    ctx.restore();
  }

  private sledSize(view: View): { w: number; h: number } {
    const w = Math.max(46, 10.5 * view.scale);
    return { w, h: (w * this.art.sled.sh) / this.art.sled.sw };
  }

  private drawSled(ctx: Ctx, view: View, x: number, y: number, angle: number, alpha: number): void {
    const { sled } = this.art;
    const { w, h } = this.sledSize(view);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(view.ox + x * view.scale, view.oy - y * view.scale);
    ctx.rotate(-angle);
    ctx.drawImage(sled.img, sled.sx, sled.sy, sled.sw, sled.sh, -w * 0.52, -h * 0.93, w, h);
    ctx.restore();
  }

  private drawGhost(ctx: Ctx, s: Scene): void {
    const { ghost, view, run } = s;
    if (!ghost) return;
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const p = cycloidAt(ghost, (ghost.time * i) / 90);
      ctx.lineTo(view.ox + p.x * view.scale, view.oy - p.y * view.scale);
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    stroke(ctx, "rgba(255, 226, 150, 0.4)", Math.max(5, view.scale));
    stroke(ctx, "rgba(190, 132, 30, 0.8)", 2);
    if (!run) return;
    const p = cycloidAt(ghost, run.t);
    const x = view.ox + p.x * view.scale, y = view.oy - p.y * view.scale;
    const { w } = this.sledSize(view);
    const glow = ramp(ctx.createRadialGradient(x, y, 0, x, y, w * 0.7), [[0, "rgba(255, 206, 92, 0.6)"], [1, "rgba(255, 206, 92, 0)"]]);
    box(ctx, glow, x - w, y - w, w * 2, w * 2);
    this.drawSled(ctx, view, p.x, p.y, p.angle, 0.5);
  }

  /** Three ivory wind strands that thicken with speed. */
  private drawTrail(ctx: Ctx, points: readonly TrailPoint[], view: View, strength: number): void {
    if (points.length < 2) return;
    ctx.lineCap = "round";
    const strands = strength < 1 ? 1 : 3;
    const from = strength < 1 ? 1 : Math.max(1, points.length - 90);
    for (let n = 0; n < strands; n++) {
      for (let i = from; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const age = strength < 1 ? 1 : (i - from) / (points.length - from);
        const wave = (j: number) => 1.5 + n * 0.95 + Math.sin(j * 0.22 + n * 2.1) * 0.5 * (1 - age);
        path(ctx, [[view.ox + a.x * view.scale, view.oy - (a.y + wave(i - 1)) * view.scale], [view.ox + b.x * view.scale, view.oy - (b.y + wave(i)) * view.scale]]);
        stroke(ctx, `rgba(255, 253, 243, ${strength * age * age * (0.75 - n * 0.16)})`, strength < 1 ? 2 : Math.max(1.2, (0.24 + b.v * 0.012) * view.scale * (1 - n * 0.22) * age));
      }
    }
  }

  private drawDebris(ctx: Ctx, s: Scene): void {
    const { sled } = this.art;
    const { w, h } = this.sledSize(s.view);
    const k = s.view.scale;
    for (const d of s.debris) {
      ctx.save();
      ctx.translate(s.view.ox + d.x * k, s.view.oy - d.y * k);
      ctx.rotate(-d.rot);
      if (d.slice) {
        const [u, v, du, dv] = d.slice;
        ctx.drawImage(sled.img, sled.sx + u * sled.sw, sled.sy + v * sled.sh, du * sled.sw, dv * sled.sh, (-du * w) / 2, (-dv * h) / 2, du * w, dv * h);
      } else {
        const r = Math.max(2.5, d.size * 0.9 * k);
        path(ctx, [[-r, r * 0.5], [-r * 0.2, -r * 0.8], [r, -r * 0.1], [r * 0.3, r * 0.7]]);
        fill(ctx, d.size > 0.82 ? PALETTE.brass : "#f6efe0");
        path(ctx, [[-r * 0.2, -r * 0.8], [r, -r * 0.1], [r * 0.3, r * 0.7]]);
        fill(ctx, "rgba(66, 80, 108, 0.38)");
      }
      ctx.restore();
    }
  }

  /** Warm-gold outer focus halo around the currently selected stone handle so Smooth/Corner targeting is unmistakable. */
  private drawActiveHandleHalo(ctx: Ctx, w: number, s: Scene): void {
    const idx = s.activeHandle;
    if (idx < 1 || idx >= s.spline.nodes.length - 1) return;
    const node = s.spline.nodes[idx];
    const cx = s.view.ox + node.x * s.view.scale;
    const trackY = s.view.oy - node.y * s.view.scale;
    const cy = trackY + 24;
    const baseR = w <= 640 ? 18 : 21;
    const pulse = prefersReducedMotion() ? 0 : Math.sin(s.clock * 4) * 1.1;
    const haloR = baseR + 6 + pulse;

    ctx.save();
    // Subtle golden vertex marker on the running surface linked to the active handle below.
    ctx.beginPath();
    ctx.moveTo(cx, trackY + 3);
    ctx.lineTo(cx, cy - haloR + 1);
    stroke(ctx, "rgba(218, 152, 34, 0.72)", 2);
    ctx.beginPath();
    ctx.arc(cx, trackY, 4.2, 0, Math.PI * 2);
    fill(ctx, "#f7d472");
    stroke(ctx, "#8a5a0c", 1.5);

    // Soft warm-gold radial aura behind the stone handle.
    const auraR = haloR + 14;
    const aura = ramp(ctx.createRadialGradient(cx, cy, baseR * 0.75, cx, cy, auraR), [
      [0, "rgba(246, 200, 90, 0.48)"],
      [0.55, "rgba(224, 162, 42, 0.22)"],
      [1, "rgba(224, 162, 42, 0)"],
    ]);
    box(ctx, aura, cx - auraR, cy - auraR, auraR * 2, auraR * 2);

    // Crisp warm-gold outer focus ring matching either circular (Smooth) or diamond (Corner) handle geometry.
    ctx.translate(cx, cy);
    if (node.kink) {
      ctx.rotate(Math.PI / 4);
      const half = (baseR + 4.8 + pulse * 0.7) * 0.88;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, 11);
      stroke(ctx, "rgba(255, 248, 224, 0.9)", 4.6);
      stroke(ctx, "#d8951c", 2.6);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      stroke(ctx, "rgba(255, 248, 224, 0.9)", 4.6);
      stroke(ctx, "#d8951c", 2.6);
    }
    ctx.restore();
  }

  private drawFx(ctx: Ctx, s: Scene): void {
    const { view } = s;
    const k = view.scale;
    for (const c of s.cones) {
      const u = c.life;
      ctx.save();
      ctx.translate(view.ox + c.x * k, view.oy - (c.y + RIDE_HEIGHT) * k);
      ctx.rotate(-c.angle);
      const reach = (6 + u * 26) * k, spread = (2 + u * 11) * k;
      const g = ramp(ctx.createLinearGradient(2 * k, 0, -reach, 0), [[0, `rgba(255, 236, 176, ${0.85 * (1 - u)})`], [1, "rgba(255, 250, 232, 0)"]]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(6 * k, 0);
      ctx.quadraticCurveTo(-reach * 0.3, -spread * 0.9, -reach, -spread);
      ctx.quadraticCurveTo(-reach * 0.55, 0, -reach, spread);
      ctx.quadraticCurveTo(-reach * 0.3, spread * 0.9, 6 * k, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 0, (2 + u * 7) * k, (4 + u * 13) * k, 0, 0, Math.PI * 2);
      stroke(ctx, `rgba(214, 152, 44, ${0.9 * (1 - u)})`, Math.max(1.5, 0.45 * k * (1 - u)));
      ctx.restore();
    }
    s.particles.forEachActive((p, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.translate(view.ox + p.x * k, view.oy - p.y * k);
      ctx.rotate(-p.rotation);
      ctx.fillStyle = p.color;
      const r = p.size;
      if (p.shape === "spark") ctx.fillRect(-r * 2, -r * 0.35, r * 4, r * 0.7);
      else if (p.shape === "square") ctx.fillRect(-r, -r, r * 2, r * 2);
      else {
        ctx.beginPath();
        ctx.arc(0, 0, r * (1.6 - alpha * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    s.texts.forEachActive((t, alpha) => {
      const pop = 1 + Math.max(0, 0.12 - t.life) * 2.4;
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(19 * t.scale * pop)}px "Inter Tight", Inter, system-ui, sans-serif`;
      const half = ctx.measureText(t.text).width / 2 + 10;
      const x = Math.max(half, Math.min(ctx.canvas.clientWidth - half, view.ox + t.x * k));
      const y = Math.max(28, view.oy - t.y * k);
      ctx.strokeStyle = "rgba(255, 250, 238, 0.95)";
      ctx.lineWidth = 6;
      ctx.strokeText(t.text, x, y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, x, y);
    });
    ctx.globalAlpha = 1;
  }
}
