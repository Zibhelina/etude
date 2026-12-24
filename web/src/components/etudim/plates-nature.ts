import type { EtudimPalette, PlateFrame } from "./types";
import { arrow, label, nodeRing } from "./plate-marks";

export function drawMusicOvertone(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const xL = f.cx - f.rx * 0.96;
  const xR = f.cx + f.rx * 0.96;
  const span = xR - xL;
  const amp = f.ry * 0.78;

  // Equilibrium string hairline
  ctx.strokeStyle = pal.hairline(0.28);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(xL, f.cy);
  ctx.lineTo(xR, f.cy);
  ctx.stroke();

  // Fundamental f0
  ctx.strokeStyle = pal.secondary(0.62);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = 0; i <= 108; i++) {
    const u = i / 108;
    const env = Math.sin(u * Math.PI);
    const y = f.cy - Math.sin(u * Math.PI * 2 + time * 0.72) * amp * 0.74 * env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // 3:2 overtone dashed harmonic
  ctx.save();
  ctx.setLineDash([3, 3.5]);
  ctx.strokeStyle = pal.accent(0.76);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = 0; i <= 108; i++) {
    const u = i / 108;
    const env = Math.sin(u * Math.PI);
    const y = f.cy - Math.sin(u * Math.PI * 3 - time * 0.88) * amp * 0.58 * env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();
  ctx.restore();

  // Primary standing superposition curve
  ctx.strokeStyle = pal.primary(0.92);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 128; i++) {
    const u = i / 128;
    const env = Math.sin(u * Math.PI);
    const y =
      f.cy -
      (Math.sin(u * Math.PI * 2 + time * 0.72) * 0.56 +
        Math.sin(u * Math.PI * 3 - time * 0.88) * 0.44) *
        amp *
        env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  for (const u of [0, 0.5, 1]) {
    nodeRing(ctx, xL + u * span, f.cy, 2.4, pal.primary(0.92), pal.accent(0.38), 5.6);
  }

  label(ctx, "f₀", xL + span * 0.28, f.cy - amp * 0.90, w, h, pal, "secondary", { size: 11.5 });
  label(ctx, "3:2", xL + span * 0.74, f.cy + amp * 0.86, w, h, pal, "accent", { italic: false, size: 10 });
}

export function drawMusicFifths(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const R = Math.min(f.rx * 0.74, f.ry * 0.86);

  // Twin concentric astrolabe rings
  ctx.strokeStyle = pal.hairline(0.40);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = pal.hairline(0.20);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R * 0.74, 0, Math.PI * 2);
  ctx.stroke();

  // 12 radial horological ticks (refined — no chunky dots)
  const nodes: [number, number][] = [];
  ctx.strokeStyle = pal.hairline(0.48);
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 12; k++) {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2;
    const x = f.cx + Math.cos(ang) * R;
    const y = f.cy + Math.sin(ang) * R;
    nodes.push([x, y]);
    ctx.beginPath();
    ctx.moveTo(f.cx + Math.cos(ang) * (R - 3.2), f.cy + Math.sin(ang) * (R - 3.2));
    ctx.lineTo(f.cx + Math.cos(ang) * (R + 2.2), f.cy + Math.sin(ang) * (R + 2.2));
    ctx.stroke();
  }

  const rot = Math.sin(time * 0.36) * 0.065;
  const chord = [0, 1, 4, 5];
  ctx.fillStyle = pal.accent(0.10);
  ctx.strokeStyle = pal.accent(0.90);
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  chord.forEach((k, j) => {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2 + rot;
    const x = f.cx + Math.cos(ang) * R;
    const y = f.cy + Math.sin(ang) * R;
    if (j) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  for (const k of chord) {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2 + rot;
    nodeRing(ctx, f.cx + Math.cos(ang) * R, f.cy + Math.sin(ang) * R, 2.8, pal.primary(0.95));
  }

  label(ctx, "C", nodes[0][0], nodes[0][1] - 13, w, h, pal, "accent", { italic: false, size: 10.5 });
  label(ctx, "G", nodes[1][0] + 13, nodes[1][1] - 7, w, h, pal, "primary", { italic: false, size: 10.5 });
  label(ctx, "E", nodes[4][0] + 13, nodes[4][1] + 6, w, h, pal, "secondary", { italic: false, size: 10.5 });
  label(ctx, "B", nodes[5][0] + 8, nodes[5][1] + 13, w, h, pal, "primary", { italic: false, size: 10.5 });
}

export function drawChemOrbital(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Museum-grade quantum probability nodal iso-contours + minimal aromatic resonance ring
  const R = Math.min(f.rx * 0.82, f.ry * 0.90);
  const rHex = R * 0.36;
  const breath = 1 + 0.035 * Math.sin(time * 0.55);

  const hexPath = () => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
      const x = f.cx + Math.cos(ang) * rHex;
      const y = f.cy + Math.sin(ang) * rHex;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  };

  // Clip outer quantum axes & 4-lobed probability contours strictly OUTSIDE the aromatic hexagon
  // so the inner benzene center holds ONLY the pure dashed π-resonance circle (zero crisscrossing spokes).
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  for (let i = 5; i >= 0; i--) {
    const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
    const x = f.cx + Math.cos(ang) * rHex;
    const y = f.cy + Math.sin(ang) * rHex;
    if (i === 5) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.clip("evenodd");

  // Subtle nodal coordinate axes
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(f.cx - R * 1.08, f.cy);
  ctx.lineTo(f.cx + R * 1.08, f.cy);
  ctx.moveTo(f.cx, f.cy - R * 0.92);
  ctx.lineTo(f.cx, f.cy + R * 0.92);
  ctx.stroke();
  ctx.restore();

  // Four-lobed 3d / 2p quantum probability iso-contours (r = R * |sin(2θ)|^0.78)
  for (const [scaleF, col, lw] of [
    [1.0 * breath, pal.secondary(0.54), 0.95],
    [0.72 * breath, pal.accent(0.76), 1.2],
  ] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i <= 140; i++) {
      const th = (i / 140) * Math.PI * 2;
      const rad = R * scaleF * Math.pow(Math.abs(Math.sin(2 * th)), 0.78);
      const px = f.cx + Math.cos(th) * rad * 1.12;
      const py = f.cy + Math.sin(th) * rad * 0.92;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();

  // Minimal aromatic hexagonal resonance plate with pure dashed inner ring
  ctx.fillStyle = pal.primary(0.08);
  ctx.strokeStyle = pal.primary(0.94);
  ctx.lineWidth = 1.35;
  hexPath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([2.5, 3]);
  ctx.strokeStyle = pal.accent(0.86);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, rHex * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Single poised orbiting electron phase point on outer contour
  const th0 = time * 0.52 + 0.65;
  const r0 = R * breath * Math.pow(Math.abs(Math.sin(2 * th0)), 0.78);
  nodeRing(
    ctx,
    f.cx + Math.cos(th0) * r0 * 1.12,
    f.cy + Math.sin(th0) * r0 * 0.92,
    2.4,
    pal.primary(0.95),
    pal.accent(0.42),
    5.6,
  );

  // Keep geometric resonance center pure and uncluttered (no tiny center π colliding with axes).
  label(ctx, "ψ", f.cx + R * 0.78, f.cy - R * 0.56, w, h, pal, "secondary", { size: 12 });
}

export function drawBioBranching(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Murray's Law organic vascular / neural branching plate (r0^3 = r1^3 + r2^3)
  const baseX = f.cx;
  const baseY = f.cy + f.ry * 0.86;
  const trunk = f.ry * 0.62;
  const sway = Math.sin(time * 0.45) * 0.032;

  // Faint botanical drafting meridian & arc caliper
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(baseX, baseY - trunk * 0.95, f.ry * 0.88, -Math.PI * 0.82, -Math.PI * 0.18);
  ctx.stroke();
  ctx.restore();

  const branch = (x: number, y: number, len: number, ang: number, depth: number, lw: number) => {
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const mx = (x + x2) * 0.5 + Math.cos(ang + Math.PI * 0.5) * len * 0.08 * (depth % 2 ? 1 : -1);
    const my = (y + y2) * 0.5 + Math.sin(ang + Math.PI * 0.5) * len * 0.08 * (depth % 2 ? 1 : -1);

    ctx.strokeStyle = depth === 0 ? pal.primary(0.90) : depth === 1 ? pal.accent(0.84) : pal.secondary(0.68);
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.stroke();

    if (depth >= 3) {
      nodeRing(ctx, x2, y2, 1.8, pal.accent(0.85));
      return;
    }
    const nextLen = len * 0.70;
    const nextLw = Math.max(0.75, lw * 0.74);
    const spread = 0.44 - depth * 0.04;
    branch(x2, y2, nextLen, ang - spread + sway, depth + 1, nextLw);
    branch(x2, y2, nextLen, ang + spread * 0.94 + sway, depth + 1, nextLw);
  };

  branch(baseX, baseY, trunk, -Math.PI * 0.5 + f.tilt * 0.4, 0, 1.8);
  nodeRing(ctx, baseX, baseY, 2.5, pal.primary(0.92), pal.accent(0.40), 6.0);

  label(ctx, "r₀", baseX + 13, baseY - trunk * 0.45, w, h, pal, "primary", { size: 11 });
  label(ctx, "r₁", baseX - trunk * 0.46, baseY - trunk * 1.24, w, h, pal, "accent", { size: 11 });
}

export function drawChessTactics(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Airy isometric coordinate lattice of fine corner cross-ticks (NO heavy checkered slab!)
  const topY = f.cy - f.ry * 0.78;
  const botY = f.cy + f.ry * 0.78;
  const topHalf = f.rx * 0.64;
  const botHalf = f.rx * 0.92;

  const gridPt = (col: number, row: number): [number, number] => {
    const v = row / 4;
    const u = col / 4 - 0.5;
    const half = topHalf + (botHalf - topHalf) * v;
    return [f.cx + u * 2 * half, topY + (botY - topY) * v];
  };
  const cellCenter = (col: number, row: number): [number, number] => gridPt(col + 0.5, row + 0.5);

  // Outer foreshortened frame + hairline grid
  ctx.strokeStyle = pal.hairline(0.35);
  ctx.lineWidth = 0.8;
  for (let i = 0; i <= 4; i++) {
    const [a0, a1] = gridPt(i, 0);
    const [b0, b1] = gridPt(i, 4);
    ctx.beginPath();
    ctx.moveTo(a0, a1);
    ctx.lineTo(b0, b1);
    ctx.stroke();

    const [c0, c1] = gridPt(0, i);
    const [d0, d1] = gridPt(4, i);
    ctx.beginPath();
    ctx.moveTo(c0, c1);
    ctx.lineTo(d0, d1);
    ctx.stroke();
  }

  // Diagonal bishop ray cleanly separated on the left diagonal so it never crosses the Nf7 square
  const [dx0, dy0] = cellCenter(0, 2);
  const [dx1, dy1] = cellCenter(2, 0);
  ctx.save();
  ctx.setLineDash([3, 3.5]);
  arrow(ctx, dx0, dy0, dx1, dy1, pal.secondary(0.76), 1.15, 5.6);
  ctx.restore();

  // Poised L-shaped knight fork vector
  const [kx0, ky0] = cellCenter(1, 3);
  const [kmx, kmy] = cellCenter(1, 1);
  const [kx1, ky1] = cellCenter(2, 1);

  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.65;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(kx0, ky0);
  ctx.lineTo(kmx, kmy);
  ctx.stroke();
  arrow(ctx, kmx, kmy, kx1, ky1, pal.accent(0.95), 1.65, 6.4);

  nodeRing(ctx, kx0, ky0, 2.8, pal.primary(0.94));
  const pulse = 6.2 + Math.sin(time * 1.1) * 1.2;
  nodeRing(ctx, kx1, ky1, 2.2, pal.accent(0.96), pal.accent(0.46), pulse);

  // Place Nf7 cleanly in the open cell right of the landing square, zero grid/arrow overlap.
  const [lblX, lblY] = cellCenter(3, 1);
  label(ctx, "Nf7", lblX + 2, lblY, w, h, pal, "accent", { italic: false, size: 10.5 });
}

export function drawLangScript(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Dürer-inspired typographic proportion geometry + calligraphic Bézier stroke & Zipf decay curve
  const xL = f.cx - f.rx * 0.86;
  const xR = f.cx + f.rx * 0.86;
  const span = xR - xL;
  const ascY = f.cy - f.ry * 0.58;
  const xhY = f.cy - f.ry * 0.14;
  const baseY = f.cy + f.ry * 0.42;

  // Hairline typographic proportion guides (ascender, x-height, baseline)
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  for (const y of [ascY, xhY, baseY]) {
    ctx.beginPath();
    ctx.moveTo(xL, y);
    ctx.lineTo(xR, y);
    ctx.stroke();
  }

  // Delicate compass construction circle tangent to x-height & baseline
  const compR = (baseY - xhY) * 0.92;
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.30);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(f.cx - span * 0.16, (xhY + baseY) * 0.5, compR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Graceful sweeping calligraphic cubic Bézier curve with live subtle control-handle poise
  const drift = Math.sin(time * 0.52) * 5;
  const p0: [number, number] = [xL + span * 0.10, baseY - 2];
  const c1: [number, number] = [xL + span * 0.30, ascY - 4 + drift];
  const c2: [number, number] = [xL + span * 0.62, baseY + 12 - drift];
  const p3: [number, number] = [xR - span * 0.08, ascY + (xhY - ascY) * 0.45];

  // Tangent control handles harmonized in muted primary pigment (zero clashing cool-blue)
  ctx.strokeStyle = pal.primary(0.48);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(c1[0], c1[1]);
  ctx.moveTo(p3[0], p3[1]);
  ctx.lineTo(c2[0], c2[1]);
  ctx.stroke();

  // Primary calligraphic curve
  ctx.strokeStyle = pal.primary(0.95);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]);
  ctx.stroke();

  // Subtle Zipf frequency decay curve gliding softly in accent ink
  ctx.strokeStyle = pal.accent(0.84);
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let i = 0; i <= 56; i++) {
    const u = i / 56;
    const x = xL + span * (0.14 + u * 0.72);
    const y = baseY - (baseY - xhY) * (0.95 / (1 + u * 4.2));
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();

  // Anchors & open control-point rings
  nodeRing(ctx, p0[0], p0[1], 2.6, pal.accent(0.96), pal.accent(0.42), 5.8);
  nodeRing(ctx, p3[0], p3[1], 2.6, pal.accent(0.96), pal.accent(0.42), 5.8);
  for (const [cxp, cyp] of [c1, c2]) {
    ctx.strokeStyle = pal.primary(0.76);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(cxp, cyp, 2.6, 0, Math.PI * 2);
    ctx.stroke();
  }

  label(ctx, "α", p0[0] - 12, p0[1] - 4, w, h, pal, "primary", { size: 12, alpha: 0.98 });
  label(ctx, "ω", p3[0] + 12, p3[1] - 6, w, h, pal, "primary", { size: 12, alpha: 0.98 });
}

export function drawOruGolden(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Etude signature Oru origami crease-pattern & golden spiral plate
  const phi = 1.61803398875;
  const rectW = Math.min(f.rx * 1.56, f.ry * 1.48 * phi);
  const rectH = rectW / phi;
  const x0 = f.cx - rectW * 0.5;
  const y0 = f.cy - rectH * 0.5;
  const sq = rectH;

  // Golden rectangle + nested subdivision hairlines
  ctx.strokeStyle = pal.hairline(0.34);
  ctx.lineWidth = 0.82;
  ctx.strokeRect(x0, y0, rectW, rectH);

  // Subdivision lines (sq1, sq2, sq3)
  const x1 = x0 + sq;
  const s2 = rectW - sq;
  const y2 = y0 + s2;
  const s3 = rectH - s2;
  const x3 = x0 + rectW - s3;

  ctx.beginPath();
  ctx.moveTo(x1, y0);
  ctx.lineTo(x1, y0 + rectH);
  ctx.moveTo(x1, y2);
  ctx.lineTo(x0 + rectW, y2);
  ctx.moveTo(x3, y2);
  ctx.lineTo(x3, y0 + rectH);
  ctx.stroke();

  // Origami valley-fold diagonal creases
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.secondary(0.40);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + rectH);
  ctx.lineTo(x0 + rectW, y0);
  ctx.moveTo(x1, y0);
  ctx.lineTo(x0 + rectW, y0 + rectH);
  ctx.stroke();
  ctx.restore();

  // Luminous golden spiral quarter-arcs
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.55;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(x1, y0 + sq, sq, Math.PI, Math.PI * 1.5);
  ctx.arc(x1, y2, s2, Math.PI * 1.5, Math.PI * 2);
  ctx.arc(x3, y2, s3, 0, Math.PI * 0.5);
  ctx.stroke();

  // Subtle gliding vertex along the golden diagonal
  const u = 0.5 + 0.34 * Math.sin(time * 0.48);
  nodeRing(
    ctx,
    x0 + rectW * u,
    y0 + rectH * (1 - u),
    2.4,
    pal.primary(0.95),
    pal.accent(0.45),
    6.0,
  );

  label(ctx, "φ", x0 + sq * 0.48, y0 + sq * 0.44, w, h, pal, "accent", { size: 12.5 });
}
