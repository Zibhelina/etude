function niceStep(raw: number, integerOnly: boolean): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / pow;
  const step = (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * pow;
  return integerOnly ? Math.max(1, Math.ceil(step)) : step;
}

export function computeScale(
  rawMin: number,
  rawMax: number,
  opts: { percent?: boolean; integerOnly?: boolean; fixedMin?: number; fixedMax?: number; ticks?: number },
): { min: number; max: number; ticks: number[] } {
  if (opts.percent && opts.fixedMin === undefined && opts.fixedMax === undefined) {
    return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };
  }
  let lo = opts.fixedMin ?? Math.min(0, rawMin);
  let hi = opts.fixedMax ?? Math.max(0, rawMax);
  if (hi <= lo) {
    hi = lo + (opts.integerOnly ? 4 : 1);
  }
  const target = opts.ticks ?? 5;
  const step = niceStep((hi - lo) / Math.max(2, target - 1), !!opts.integerOnly);
  const niceMin = opts.fixedMin ?? Math.floor(lo / step) * step;
  const niceMax = opts.fixedMax ?? Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  const safeMax = niceMax <= niceMin ? niceMin + step : niceMax;
  for (let v = niceMin; v <= safeMax + step * 1e-6 && ticks.length < 16; v += step) {
    ticks.push(Number(v.toPrecision(10)));
  }
  return { min: niceMin, max: safeMax, ticks };
}

export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return maxChars <= 1 ? "…" : text.slice(0, maxChars - 1).trimEnd() + "…";
}

export function roundedVBarPath(x: number, y: number, w: number, h: number, r: number, roundTop: boolean, roundBottom: boolean): string {
  if (w <= 0 || h <= 0) return "";
  const rad = Math.min(r, w / 2, h / 2);
  const tl = roundTop ? rad : 0;
  const tr = roundTop ? rad : 0;
  const br = roundBottom ? rad : 0;
  const bl = roundBottom ? rad : 0;
  return [
    `M ${x + tl} ${y}`,
    `H ${x + w - tr}`,
    tr ? `Q ${x + w} ${y} ${x + w} ${y + tr}` : "",
    `V ${y + h - br}`,
    br ? `Q ${x + w} ${y + h} ${x + w - br} ${y + h}` : "",
    `H ${x + bl}`,
    bl ? `Q ${x} ${y + h} ${x} ${y + h - bl}` : "",
    `V ${y + tl}`,
    tl ? `Q ${x} ${y} ${x + tl} ${y}` : "",
    "Z",
  ].filter(Boolean).join(" ");
}

export function roundedHBarPath(x: number, y: number, w: number, h: number, r: number, roundRight: boolean, roundLeft: boolean): string {
  if (w <= 0 || h <= 0) return "";
  const rad = Math.min(r, w / 2, h / 2);
  const tl = roundLeft ? rad : 0;
  const bl = roundLeft ? rad : 0;
  const tr = roundRight ? rad : 0;
  const br = roundRight ? rad : 0;
  return [
    `M ${x + tl} ${y}`,
    `H ${x + w - tr}`,
    tr ? `Q ${x + w} ${y} ${x + w} ${y + tr}` : "",
    `V ${y + h - br}`,
    br ? `Q ${x + w} ${y + h} ${x + w - br} ${y + h}` : "",
    `H ${x + bl}`,
    bl ? `Q ${x} ${y + h} ${x} ${y + h - bl}` : "",
    `V ${y + tl}`,
    tl ? `Q ${x} ${y} ${x + tl} ${y}` : "",
    "Z",
  ].filter(Boolean).join(" ");
}

/** Fritsch-Carlson monotone cubic Hermite spline path so smoothed charts never overshoot below 0. */
export function linePath(points: readonly { x: number; y: number }[], smooth: boolean): string {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (!smooth || points.length === 2) {
    return points.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(" ");
  }
  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    dy.push(points[i + 1].y - points[i].y);
    slopes.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slopes[i];
      const b = m[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const tau = 3 / h;
        m[i] = tau * a * slopes[i];
        m[i + 1] = tau * b * slopes[i];
      }
    }
  }
  const cmds = [`M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`];
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const c1x = points[i].x + seg;
    const c1y = points[i].y + m[i] * seg;
    const c2x = points[i + 1].x - seg;
    const c2y = points[i + 1].y - m[i + 1] * seg;
    cmds.push(`C ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`);
  }
  return cmds.join(" ");
}

export function donutArcPath(cx: number, cy: number, outerR: number, innerR: number, startAngle: number, endAngle: number): string {
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 1e-4) {
    const mid = startAngle + Math.PI;
    return [
      `M ${(cx + outerR * Math.cos(startAngle)).toFixed(2)} ${(cy + outerR * Math.sin(startAngle)).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${(cx + outerR * Math.cos(mid)).toFixed(2)} ${(cy + outerR * Math.sin(mid)).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${(cx + outerR * Math.cos(startAngle)).toFixed(2)} ${(cy + outerR * Math.sin(startAngle)).toFixed(2)}`,
      `M ${(cx + innerR * Math.cos(startAngle)).toFixed(2)} ${(cy + innerR * Math.sin(startAngle)).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${(cx + innerR * Math.cos(mid)).toFixed(2)} ${(cy + innerR * Math.sin(mid)).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${(cx + innerR * Math.cos(startAngle)).toFixed(2)} ${(cy + innerR * Math.sin(startAngle)).toFixed(2)}`,
      "Z",
    ].join(" ");
  }
  const large = sweep > Math.PI ? 1 : 0;
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}
