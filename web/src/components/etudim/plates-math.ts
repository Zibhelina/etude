import type { EtudimPalette, PlateFrame } from "./types";
import { arrow, label, nodeRing } from "./plate-marks";

// ============================================================================
// 14 Curated Museum-Grade Mathematical & Subject Plates
// ============================================================================

export function drawLinalgSvd(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sc = Math.min(f.rx * 0.66, f.ry * 0.84);
  const perspY = f.perspectiveY < 0.95 ? f.perspectiveY : 0.82;
  const s1 = 1.44 + 0.08 * Math.sin(time * 0.48);
  const s2 = 0.64 + 0.05 * Math.cos(time * 0.56);
  const phi = -0.26 + f.tilt + 0.04 * Math.sin(time * 0.36);
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  const map = (u: number, v: number): [number, number] => [
    f.cx + (u * s1 * c - v * s2 * sn) * sc,
    f.cy - (u * s1 * sn + v * s2 * c) * sc * perspY,
  ];

  // Delicate transformed basis grid
  ctx.strokeStyle = pal.hairline(0.18);
  ctx.lineWidth = 0.72;
  for (let k = -2; k <= 2; k++) {
    if (!k) continue;
    let [x0, y0] = map(k * 0.52, -1.18);
    let [x1, y1] = map(k * 0.52, 1.18);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    [x0, y0] = map(-1.18, k * 0.52);
    [x1, y1] = map(1.18, k * 0.52);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Subtle unit-square parallelogram sheen
  const [p00x, p00y] = map(0, 0);
  const [p10x, p10y] = map(1, 0);
  const [p11x, p11y] = map(1, 1);
  const [p01x, p01y] = map(0, 1);
  ctx.fillStyle = pal.accent(0.08);
  ctx.beginPath();
  ctx.moveTo(p00x, p00y);
  ctx.lineTo(p10x, p10y);
  ctx.lineTo(p11x, p11y);
  ctx.lineTo(p01x, p01y);
  ctx.closePath();
  ctx.fill();

  // Foreshortened dashed unit circle
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.38);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(f.cx, f.cy, sc, sc * perspY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Primary SVD ellipse
  ctx.strokeStyle = pal.primary(0.88);
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  for (let i = 0; i <= 96; i++) {
    const th = (i / 96) * Math.PI * 2;
    const [px, py] = map(Math.cos(th), Math.sin(th));
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // Slender singular vectors
  arrow(ctx, f.cx, f.cy, p10x, p10y, pal.accent(0.95), 1.65, 6.4);
  arrow(ctx, f.cx, f.cy, p01x, p01y, pal.secondary(0.92), 1.55, 6.0);
  nodeRing(ctx, f.cx, f.cy, 2.2, pal.primary(0.94));

  label(ctx, "σ₁u₁", p10x + 8, p10y + 13, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "σ₂u₂", p01x - 4, p01y - 13, w, h, pal, "secondary", { size: 11.5 });
}

export function drawLinalgEigen(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sc = Math.min(f.rx * 0.72, f.ry * 0.86);
  const s = 0.5 + 0.5 * Math.sin(time * 0.55);
  const a1 = 0.28 + f.tilt;
  const a2 = 1.92 + f.tilt;
  const e1 = [Math.cos(a1), Math.sin(a1)] as const;
  const e2 = [Math.cos(a2), Math.sin(a2)] as const;

  // Smooth phase-portrait hyperbolas curving gracefully between the two invariant eigenspaces
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.78;
  for (const sign1 of [-1, 1]) {
    for (const sign2 of [-1, 1]) {
      for (const k of [0.22, 0.48]) {
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const u = -1.15 + (i / 26) * 2.3;
          const c1 = sign1 * Math.exp(u * 0.65) * k;
          const c2 = sign2 * Math.exp(-u * 0.65) * k;
          const px = f.cx + (c1 * e1[0] + c2 * e2[0]) * sc * 1.15;
          const py = f.cy - (c1 * e1[1] + c2 * e2[1]) * sc * 1.05;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
    }
  }

  // Two dashed invariant eigenlines
  for (const [e, col] of [[e1, pal.accent(0.46)], [e2, pal.secondary(0.46)]] as const) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(f.cx - e[0] * sc * 1.28, f.cy + e[1] * sc * 1.15);
    ctx.lineTo(f.cx + e[0] * sc * 1.28, f.cy - e[1] * sc * 1.15);
    ctx.stroke();
    ctx.restore();
  }

  const l1 = 0.74 + 0.44 * s;
  const l2 = 0.56 + 0.30 * (1 - s);
  const x1 = f.cx + e1[0] * sc * l1;
  const y1 = f.cy - e1[1] * sc * l1;
  const x2 = f.cx + e2[0] * sc * l2;
  const y2 = f.cy - e2[1] * sc * l2;

  // Original unit ticks on invariant lines
  nodeRing(ctx, f.cx + e1[0] * sc * 0.74, f.cy - e1[1] * sc * 0.74, 2.0, pal.primary(0.55));
  nodeRing(ctx, f.cx + e2[0] * sc * 0.56, f.cy - e2[1] * sc * 0.56, 2.0, pal.primary(0.55));

  arrow(ctx, f.cx, f.cy, x1, y1, pal.accent(0.95), 1.65, 6.4);
  arrow(ctx, f.cx, f.cy, x2, y2, pal.secondary(0.94), 1.60, 6.2);
  nodeRing(ctx, f.cx, f.cy, 2.3, pal.primary(0.95));

  label(ctx, "λ₁v₁", x1 + 4, y1 - 14, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "λ₂v₂", x2 - 16, y2 - 6, w, h, pal, "secondary", { size: 11.5 });
}

export function drawAlgoDijkstra(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Arched celestial constellation spanning cleanly inside the calm zone
  const raw = [
    { u: -0.92, v: 0.14, path: true },
    { u: -0.34, v: -0.52, path: true },
    { u: -0.14, v: 0.36, path: false },
    { u: 0.28, v: -0.24, path: true },
    { u: 0.46, v: 0.38, path: false },
    { u: 0.90, v: 0.04, path: true },
  ];
  const pts = raw.map((n, i) => ({
    ...n,
    px: f.cx + n.u * f.rx + Math.sin(time * 0.45 + i * 1.4) * 1.6,
    py: f.cy + n.v * f.ry + Math.cos(time * 0.42 + i * 1.1) * 1.6,
  }));

  const candidateEdges: readonly [number, number][] = [
    [0, 2], [1, 2], [2, 3], [2, 4], [3, 4], [4, 5],
  ];

  // Delicate dashed non-optimal edges with local mixed-horizon awareness
  for (const [i, j] of candidateEdges) {
    const a = pts[i];
    const b = pts[j];
    const midL = pal.lumaAt((a.px + b.px) * 0.5 / w, (a.py + b.py) * 0.5 / h);
    ctx.save();
    ctx.setLineDash([2.5, 4]);
    ctx.strokeStyle =
      pal.polarity === "light" && midL > 0.65
        ? pal.darkInk(0.36)
        : pal.polarity === "dark" && midL < 0.30
          ? pal.lightInk(0.38)
          : pal.hairline(0.34);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp optimal shortest-path geodesic
  const chain = [pts[0], pts[1], pts[3], pts[5]];
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  chain.forEach((p, idx) => (idx ? ctx.lineTo(p.px, p.py) : ctx.moveTo(p.px, p.py)));
  ctx.stroke();

  // Gentle traveling spark along shortest path
  const segPos = ((time * 0.36) % 3 + 3) % 3;
  const segIdx = Math.floor(segPos);
  const segT = segPos - segIdx;
  const aNode = chain[segIdx];
  const bNode = chain[segIdx + 1];
  if (aNode && bNode) {
    const sx = aNode.px + (bNode.px - aNode.px) * segT;
    const sy = aNode.py + (bNode.py - aNode.py) * segT;
    nodeRing(ctx, sx, sy, 2.3, pal.primary(0.96), pal.accent(0.42), 5.6);
  }

  for (const n of pts) {
    const localL = pal.lumaAt(n.px / w, n.py / h);
    const inactiveCol =
      pal.polarity === "light" && localL > 0.65
        ? pal.darkInk(0.55)
        : pal.hairline(0.52);
    if (n.path) {
      nodeRing(ctx, n.px, n.py, 3.2, pal.primary(0.96), pal.accent(0.46), 7.2);
    } else {
      nodeRing(ctx, n.px, n.py, 2.4, inactiveCol);
    }
  }

  // Position s and t cleanly ABOVE their terminal nodes so they never dip onto snow crests or foliage.
  label(ctx, "s", pts[0].px - 2, pts[0].py - 14, w, h, pal, "accent", { size: 12 });
  label(ctx, "t", pts[5].px + 2, pts[5].py - 14, w, h, pal, "accent", { size: 12 });
}

export function drawNetworkWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Poetic tilted isometric carrier & orthogonal phase wave (honoring the twilight Fuji aesthetic)
  const angle = -0.18 + f.tilt * 0.5;
  const halfLen = f.rx * 0.96;
  const x0 = f.cx - Math.cos(angle) * halfLen;
  const y0 = f.cy - Math.sin(angle) * halfLen;
  const x1 = f.cx + Math.cos(angle) * halfLen;
  const y1 = f.cy + Math.sin(angle) * halfLen;
  const dx = x1 - x0;
  const dy = y1 - y0;

  // Hairline propagation axis
  arrow(ctx, x0, y0, x1, y1, pal.hairline(0.44), 0.9, 5.6);

  const N = 84;
  const phase = time * 1.15;
  const eAmp = f.ry * 0.72;
  const bAmp = f.ry * 0.44;

  // Delicate orthogonal phase comb lines
  ctx.lineWidth = 0.7;
  for (let i = 7; i < N; i += 7) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    if (Math.abs(s) < 0.14) continue;
    const ax = x0 + dx * u;
    const ay = y0 + dy * u;
    ctx.strokeStyle = pal.accent(0.32);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax, ay - s * eAmp);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary(0.28);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + s * bAmp * 0.68, ay + s * bAmp * 0.52);
    ctx.stroke();
  }

  // Orthogonal secondary wave ribbon
  ctx.strokeStyle = pal.secondary(0.76);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    const bx = x0 + dx * u + s * bAmp * 0.68;
    const by = y0 + dy * u + s * bAmp * 0.52;
    if (i) ctx.lineTo(bx, by);
    else ctx.moveTo(bx, by);
  }
  ctx.stroke();

  // Primary luminous carrier wave
  ctx.strokeStyle = pal.accent(0.92);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    const ex = x0 + dx * u;
    const ey = y0 + dy * u - s * eAmp;
    if (i) ctx.lineTo(ex, ey);
    else ctx.moveTo(ex, ey);
  }
  ctx.stroke();

  // Traveling photon/packet spark riding axis
  const uPulse = ((time * 0.28) % 1 + 1) % 1;
  const px = x0 + dx * uPulse;
  const py = y0 + dy * uPulse;
  nodeRing(ctx, px, py, 2.5, pal.primary(0.96), pal.accent(0.45), 6.2);

  // Place E, B, k strictly outside wave envelopes so no curve or comb ever slices through a glyph.
  label(ctx, "E", x0 + dx * 0.26, y0 + dy * 0.26 - eAmp * 1.04 - 10, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "B", x0 + dx * 0.62, y0 + dy * 0.62 + eAmp * 0.94 + 12, w, h, pal, "secondary", { size: 11.5 });
  label(ctx, "k", x1 + 9, y1 - 4, w, h, pal, "primary", { size: 11 });
}

export function drawEmDipole(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sep = f.rx * 0.54;
  const q1 = { x: f.cx - sep, y: f.cy - f.ry * 0.06, q: 1 };
  const q2 = { x: f.cx + sep, y: f.cy + f.ry * 0.06, q: -1 };
  const soft = sep * sep * 0.09;

  const fieldAt = (x: number, y: number): [number, number] => {
    let fx = 0;
    let fy = 0;
    for (const s of [q1, q2]) {
      const dx = x - s.x;
      const dy = y - s.y;
      const r3 = Math.pow(dx * dx + dy * dy + soft, 1.38);
      fx += (s.q * dx) / r3;
      fy += (s.q * dy) / r3;
    }
    return [fx, fy];
  };

  // Dashed equipotential rings around each pole
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.lineWidth = 0.72;
  for (const [p, col] of [[q1, pal.accent(0.26)], [q2, pal.secondary(0.26)]] as const) {
    ctx.strokeStyle = col;
    for (const r of [sep * 0.38, sep * 0.66]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Symmetrical Maxwell field lines
  const breath = 1 + 0.03 * Math.sin(time * 0.65);
  for (let k = -3; k <= 3; k++) {
    const ang = (k / 3.4) * Math.PI * 0.76;
    let x = q1.x + Math.cos(ang) * 9;
    let y = q1.y + Math.sin(ang) * 9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 0; step < 64; step++) {
      const [fx, fy] = fieldAt(x, y);
      const m = Math.hypot(fx, fy) || 1;
      x += (fx / m) * 3.4 * breath;
      y += (fy / m) * 3.4 * breath;
      if (Math.abs(x - f.cx) > f.rx * 1.15 || Math.abs(y - f.cy) > f.ry * 1.05) break;
      ctx.lineTo(x, y);
      if (Math.hypot(x - q2.x, y - q2.y) < 9) break;
    }
    ctx.strokeStyle = k === 0 ? pal.primary(0.76) : pal.hairline(0.36);
    ctx.lineWidth = k === 0 ? 1.25 : 0.85;
    ctx.stroke();
  }

  for (const [p, stroke, fill] of [
    [q1, pal.accent(0.95), pal.accent(0.18)],
    [q2, pal.secondary(0.95), pal.secondary(0.18)],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5.4, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.35;
    ctx.stroke();
  }

  label(ctx, "+q", q1.x, q1.y - 14, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "−q", q2.x, q2.y - 14, w, h, pal, "secondary", { size: 11.5 });
}

export function drawGeoGeodesic(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Open armillary astrolabe arcs + great-circle geodesic trajectory (never a chunky ball)
  const R = Math.min(f.rx * 0.78, f.ry * 0.88);

  // Delicate outer celestial ring
  ctx.strokeStyle = pal.hairline(0.42);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Equator + tropic ellipses
  ctx.strokeStyle = pal.hairline(0.22);
  ctx.lineWidth = 0.75;
  for (const frac of [-0.46, 0, 0.46]) {
    const ry = R * Math.sqrt(1 - frac * frac);
    ctx.beginPath();
    ctx.ellipse(f.cx, f.cy + frac * R, ry, ry * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Gently drifting meridians
  const drift = (time * 0.12) % 1;
  ctx.strokeStyle = pal.secondary(0.26);
  for (const frac of [-0.55, 0.02, 0.58]) {
    const rx = Math.max(4, Math.abs(Math.sin((frac + drift) * Math.PI)) * R);
    ctx.beginPath();
    ctx.ellipse(f.cx, f.cy, rx, R, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Crisp luminous great-circle navigation arc
  const ax = f.cx - R * 0.64;
  const ay = f.cy + R * 0.24;
  const bx = f.cx + R * 0.60;
  const by = f.cy - R * 0.30;
  const mx = f.cx - R * 0.08;
  const my = f.cy - R * 0.56;

  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.34);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(f.cx, f.cy);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = pal.accent(0.95);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx, my, bx, by);
  ctx.stroke();

  // Moving traveler along great circle
  const u = 0.5 + 0.40 * Math.sin(time * 0.52);
  const inv = 1 - u;
  const tx = inv * inv * ax + 2 * inv * u * mx + u * u * bx;
  const ty = inv * inv * ay + 2 * inv * u * my + u * u * by;
  nodeRing(ctx, tx, ty, 2.3, pal.primary(0.96));

  for (const [px, py] of [[ax, ay], [bx, by]] as const) {
    nodeRing(ctx, px, py, 3.0, pal.accent(0.96), pal.accent(0.40), 6.8);
  }

  label(ctx, "θ", f.cx + 7, f.cy + 11, w, h, pal, "accent", { size: 11.5 });
}

export function drawSignalMorse(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Refined Braun/Bell-Labs harmonic Morse pulse-train + impulse stem cadence (ZERO ugly UI boxes!)
  const xL = f.cx - f.rx * 0.94;
  const xR = f.cx + f.rx * 0.94;
  const span = xR - xL;
  const baseY = f.cy + f.ry * 0.04;
  const amp = f.ry * 0.56;

  // Hairline time axis
  ctx.strokeStyle = pal.hairline(0.32);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(xL, baseY);
  ctx.lineTo(xR, baseY);
  ctx.stroke();

  // Smooth raised-cosine pulse envelope for · — · (dot - dash - dot)
  const envAt = (u: number): number => {
    const smoothBox = (a: number, b: number, edge = 0.025) => {
      if (u <= a - edge || u >= b + edge) return 0;
      if (u >= a + edge && u <= b - edge) return 1;
      if (u < a + edge) return 0.5 - 0.5 * Math.cos(((u - (a - edge)) / (2 * edge)) * Math.PI);
      return 0.5 + 0.5 * Math.cos(((u - (b - edge)) / (2 * edge)) * Math.PI);
    };
    return Math.max(smoothBox(0.11, 0.20), smoothBox(0.34, 0.64), smoothBox(0.78, 0.87));
  };

  // Subtle modulated carrier inside pulses
  ctx.strokeStyle = pal.secondary(0.64);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  for (let i = 0; i <= 140; i++) {
    const u = i / 140;
    const e = envAt(u);
    const y = baseY - e * (amp * 0.52 + Math.sin(u * 42 - time * 2.0) * amp * 0.34);
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // Primary luminous envelope curve
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 140; i++) {
    const u = i / 140;
    const y = baseY - envAt(u) * amp;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // Minimal discrete stem-plot impulse ticks below baseline (architectural oscilloscope cadence)
  const bits = [1, 0, 1, 1, 1, 0, 1, 0, 1];
  const stemBase = baseY + f.ry * 0.58;
  const stemH = f.ry * 0.34;
  const activeIdx = Math.floor(((time * 0.9) % bits.length + bits.length) % bits.length);

  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(xL + span * 0.08, stemBase);
  ctx.lineTo(xR - span * 0.08, stemBase);
  ctx.stroke();

  for (let i = 0; i < bits.length; i++) {
    const sx = xL + span * (0.12 + (i / (bits.length - 1)) * 0.76);
    const on = bits[i] === 1;
    const hot = i === activeIdx;
    const topY = on ? stemBase - stemH : stemBase - stemH * 0.22;
    ctx.strokeStyle = hot ? pal.accent(0.94) : on ? pal.primary(0.58) : pal.hairline(0.32);
    ctx.lineWidth = hot ? 1.35 : 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, stemBase);
    ctx.lineTo(sx, topY);
    ctx.stroke();
    nodeRing(ctx, sx, topY, hot ? 2.6 : on ? 2.0 : 1.4, hot ? pal.accent(0.98) : pal.primary(on ? 0.85 : 0.40));
  }

  label(ctx, "·  —  ·", f.cx, baseY - amp - 13, w, h, pal, "primary", { italic: false, size: 11.5 });
}
