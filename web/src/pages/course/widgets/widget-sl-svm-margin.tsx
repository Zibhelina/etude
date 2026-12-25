import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type PlotMapper, type WidgetProps } from "./calc-plot";

type SvmMode = "linear" | "rings" | "moons";
type DataPt = readonly [number, number, 1 | -1];

const TAP = { minHeight: 44 };
const [X_MIN, X_MAX, Y_MIN, Y_MAX] = [-3.2, 3.2, -1.65, 1.65] as const;

const LINEAR_PTS: DataPt[] = [
  [0.72, 0.92, 1], [1.15, 0.62, 1], [1.55, 1.12, 1], [1.88, 0.35, 1], [0.35, 1.24, 1], [2.22, 0.88, 1],
  [0.95, 0.14, 1], [1.48, -0.25, 1], [2.05, -0.42, 1], [0.48, 0.46, 1], [-0.04, 0.42, 1], [-0.26, -0.18, 1],
  [-0.78, -0.95, -1], [-1.25, -0.58, -1], [-1.62, -1.08, -1], [-1.92, -0.28, -1], [-0.35, -1.22, -1], [-2.24, -0.82, -1],
  [-1.02, -0.08, -1], [-1.52, 0.34, -1], [-2.02, 0.56, -1], [-0.52, -0.45, -1], [0.14, -0.36, -1], [0.38, 0.14, -1],
];

const RINGS_PTS: DataPt[] = [
  ...Array.from({ length: 12 }, (_, i): DataPt => {
    const a = (i / 12) * Math.PI * 2 + 0.15;
    const r = 0.44 + (i % 3) * 0.1;
    return [r * Math.cos(a), r * Math.sin(a), 1];
  }),
  ...Array.from({ length: 14 }, (_, i): DataPt => {
    const a = (i / 14) * Math.PI * 2 + 0.08;
    const r = 1.24 + (i % 2) * 0.16;
    return [r * 1.15 * Math.cos(a), r * Math.sin(a), -1];
  }),
];

const MOONS_PTS: DataPt[] = [
  ...Array.from({ length: 13 }, (_, i): DataPt => {
    const t = (i / 12) * Math.PI;
    const j = (((i * 37) % 5) - 2) * 0.045;
    return [-0.62 + 1.18 * Math.cos(t) + j, -0.18 + 1.02 * Math.sin(t) - j * 0.7, 1];
  }),
  ...Array.from({ length: 13 }, (_, i): DataPt => {
    const t = (i / 12) * Math.PI;
    const j = (((i * 29) % 5) - 2) * 0.045;
    return [0.62 - 1.18 * Math.cos(t) - j, 0.18 - 1.02 * Math.sin(t) + j * 0.7, -1];
  }),
];

const kernelVal = (a: DataPt, bx: number, by: number, isLin: boolean, gamma: number) =>
  isLin ? a[0] * bx + a[1] * by : Math.exp(-gamma * ((a[0] - bx) ** 2 + (a[1] - by) ** 2));

function solveSvm(pts: DataPt[], isLin: boolean, costC: number, gamma: number) {
  const n = pts.length;
  const K = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => kernelVal(pts[i], pts[j][0], pts[j][1], isLin, gamma)));
  const alpha = new Float64Array(n);
  const f = new Float64Array(n);
  let b = 0;

  const tryPair = (i: number, j: number): boolean => {
    if (i === j) return false;
    const [yi, yj, ai, aj] = [pts[i][2], pts[j][2], alpha[i], alpha[j]];
    const [ei, ej] = [f[i] - yi, f[j] - yj];
    const lo = yi !== yj ? Math.max(0, aj - ai) : Math.max(0, ai + aj - costC);
    const hi = yi !== yj ? Math.min(costC, costC + aj - ai) : Math.min(costC, ai + aj);
    const eta = 2 * K[i][j] - K[i][i] - K[j][j];
    if (hi - lo < 1e-7 || eta >= -1e-9) return false;
    const ajNew = clamp(aj - (yj * (ei - ej)) / eta, lo, hi);
    const dAj = ajNew - aj;
    if (Math.abs(dAj) < 1e-5) return false;
    const dAi = -yi * yj * dAj;
    const aiNew = ai + dAi;
    const b1 = b - ei - yi * dAi * K[i][i] - yj * dAj * K[i][j];
    const b2 = b - ej - yi * dAi * K[i][j] - yj * dAj * K[j][j];
    const bNew = aiNew > 1e-7 && aiNew < costC - 1e-7 ? b1 : ajNew > 1e-7 && ajNew < costC - 1e-7 ? b2 : 0.5 * (b1 + b2);
    const dB = bNew - b;
    alpha[i] = aiNew;
    alpha[j] = ajNew;
    b = bNew;
    for (let k = 0; k < n; k++) f[k] += yi * dAi * K[i][k] + yj * dAj * K[j][k] + dB;
    return true;
  };

  for (let pass = 0; pass < 160; pass++) {
    let changed = 0;
    for (let i = 0; i < n; i++) {
      const r = pts[i][2] * (f[i] - pts[i][2]);
      if (!((r < -1e-3 && alpha[i] < costC - 1e-7) || (r > 1e-3 && alpha[i] > 1e-7))) continue;
      let bestJ = -1;
      let maxDiff = -1;
      const ei = f[i] - pts[i][2];
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const diff = Math.abs(ei - (f[j] - pts[j][2]));
        if (diff > maxDiff) { maxDiff = diff; bestJ = j; }
      }
      if (bestJ >= 0 && tryPair(i, bestJ)) { changed++; continue; }
      for (let step = 1; step < n; step++) {
        if (tryPair(i, (i + pass + step) % n)) { changed++; break; }
      }
    }
    if (changed === 0) break;
  }

  let [w1, w2, correct] = [0, 0, 0];
  const svThr = Math.max(1e-4, 1e-3 * Math.min(1, costC));
  const isSv: boolean[] = [];
  const slacks: number[] = [];
  for (let i = 0; i < n; i++) {
    if (isLin) { w1 += alpha[i] * pts[i][2] * pts[i][0]; w2 += alpha[i] * pts[i][2] * pts[i][1]; }
    isSv.push(alpha[i] > svThr);
    slacks.push(Math.max(0, 1 - pts[i][2] * f[i]));
    if (pts[i][2] * f[i] >= 0) correct++;
  }
  const wNorm = Math.hypot(w1, w2);
  const scoreAt = (x: number, y: number): number => {
    if (isLin) return w1 * x + w2 * y + b;
    let s = b;
    for (let i = 0; i < n; i++) if (alpha[i] > 1e-7) s += alpha[i] * pts[i][2] * kernelVal(pts[i], x, y, false, gamma);
    return s;
  };
  return { b, w1, w2, wNorm, isSv, slacks, correct, scoreAt };
}

function contourPath(grid: number[][], nx: number, ny: number, lvl: number, plot: PlotMapper): string {
  const mix = (a: number, b: number, va: number, vb: number) =>
    Math.abs(vb - va) < 1e-9 ? 0.5 * (a + b) : a + ((lvl - va) / (vb - va)) * (b - a);
  const segs: string[] = [];
  for (let iy = 0; iy < ny; iy++) {
    const [y0, y1] = [Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny, Y_MIN + ((Y_MAX - Y_MIN) * (iy + 1)) / ny];
    for (let ix = 0; ix < nx; ix++) {
      const [x0, x1] = [X_MIN + ((X_MAX - X_MIN) * ix) / nx, X_MIN + ((X_MAX - X_MIN) * (ix + 1)) / nx];
      const [v00, v10, v11, v01] = [grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]];
      const p: Array<[number, number]> = [];
      if ((v00 < lvl) !== (v10 < lvl)) p.push([mix(x0, x1, v00, v10), y0]);
      if ((v10 < lvl) !== (v11 < lvl)) p.push([x1, mix(y0, y1, v10, v11)]);
      if ((v11 < lvl) !== (v01 < lvl)) p.push([mix(x1, x0, v11, v01), y1]);
      if ((v01 < lvl) !== (v00 < lvl)) p.push([x0, mix(y1, y0, v01, v00)]);
      for (let k = 0; k + 1 < p.length; k += 2) {
        segs.push(`M${plot.sx(p[k][0]).toFixed(1)},${plot.sy(p[k][1]).toFixed(1)}L${plot.sx(p[k + 1][0]).toFixed(1)},${plot.sy(p[k + 1][1]).toFixed(1)}`);
      }
    }
  }
  return segs.join("");
}

export function SlSvmMarginLabWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initMode: SvmMode = config?.defaultMode === "rings" || config?.defaultMode === "moons" ? config.defaultMode : "linear";
  const [mode, setMode] = useState<SvmMode>(initMode);
  const [logC, setLogC] = useState(0.15);
  const [gamma, setGamma] = useState(1.1);

  const costC = useMemo(() => Math.pow(10, logC), [logC]);
  const pts = mode === "linear" ? LINEAR_PTS : mode === "rings" ? RINGS_PTS : MOONS_PTS;
  const isLin = mode === "linear";

  const plot = useMemo(
    () => createPlot({ width: 620, height: 332, padLeft: 44, padRight: 18, padTop: 26, padBottom: 38, xMin: X_MIN, xMax: X_MAX, yMin: Y_MIN, yMax: Y_MAX }),
    [],
  );
  const svm = useMemo(() => solveSvm(pts, isLin, costC, gamma), [pts, isLin, costC, gamma]);

  const field = useMemo(() => {
    const [nx, ny] = [34, 22];
    const grid = Array.from({ length: ny + 1 }, (_, iy) =>
      Array.from({ length: nx + 1 }, (_, ix) => svm.scoreAt(X_MIN + ((X_MAX - X_MIN) * ix) / nx, Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny)),
    );
    const [cw, ch] = [plot.plotW / nx, plot.plotH / ny];
    const cells: Array<{ x: number; y: number; w: number; h: number; pos: boolean; inM: boolean }> = [];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const v = 0.25 * (grid[iy][ix] + grid[iy][ix + 1] + grid[iy + 1][ix] + grid[iy + 1][ix + 1]);
        cells.push({ x: plot.padLeft + ix * cw, y: plot.padTop + (ny - 1 - iy) * ch, w: cw + 0.6, h: ch + 0.6, pos: v >= 0, inM: Math.abs(v) < 1 });
      }
    }
    return { cells, bound: contourPath(grid, nx, ny, 0, plot), posR: contourPath(grid, nx, ny, 1, plot), negR: contourPath(grid, nx, ny, -1, plot) };
  }, [svm, plot]);

  const linGeo = useMemo(() => {
    if (!isLin || svm.wNorm < 1e-6) return null;
    const [ux, uy] = [svm.w1 / svm.wNorm, svm.w2 / svm.wNorm];
    const [tx, ty, halfW] = [-uy, ux, 1 / svm.wNorm];
    const [c0x, c0y] = [(-svm.b * ux) / svm.wNorm, (-svm.b * uy) / svm.wNorm];
    const line = (off: number) => ({
      x1: plot.sx(c0x + off * ux - 7 * tx), y1: plot.sy(c0y + off * uy - 7 * ty),
      x2: plot.sx(c0x + off * ux + 7 * tx), y2: plot.sy(c0y + off * uy + 7 * ty),
    });
    const [lp, ln] = [line(halfW), line(-halfW)];
    const [ax, ay] = [c0x + 0.85 * tx, c0y + 0.85 * ty];
    return {
      center: line(0), posRail: lp, negRail: ln, width: 2 / svm.wNorm,
      streetPoly: `${lp.x1.toFixed(1)},${lp.y1.toFixed(1)} ${lp.x2.toFixed(1)},${lp.y2.toFixed(1)} ${ln.x2.toFixed(1)},${ln.y2.toFixed(1)} ${ln.x1.toFixed(1)},${ln.y1.toFixed(1)}`,
      bracket: { x1: plot.sx(ax - halfW * ux), y1: plot.sy(ay - halfW * uy), x2: plot.sx(ax + halfW * ux), y2: plot.sy(ay + halfW * uy) },
    };
  }, [isLin, svm, plot]);

  const svCount = svm.isSv.filter(Boolean).length;
  const violCount = svm.slacks.filter((s) => s > 0.03).length;
  const totalSlack = svm.slacks.reduce((a, b) => a + b, 0);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="SVM kernel and dataset modes">
        {([["linear", "Linear Soft-Margin"], ["rings", "RBF Kernel · Rings"], ["moons", "RBF Kernel · Moons"]] as const).map(([id, lbl]) => (
          <button key={id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === id} onClick={() => setMode(id)}>{lbl}</button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Penalty cost <CourseMath tex="C" /></span>
            <span className="cw-control-val cw-accent">C = {costC < 1 ? fmtNum(costC, 2) : fmtNum(costC, 1)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-1.2} max={1.4} step={0.05} value={logC} aria-label="Soft-margin cost C (log scale)" onChange={(e) => setLogC(Number(e.target.value))} />
        </div>
        {isLin ? (
          <div className="cw-control">
            <div className="cw-control-head"><span className="cw-control-label">Margin presets</span></div>
            <div className="cw-row">
              {([["Wide C=0.1", -1.0], ["Balanced C=1.4", 0.15], ["Tight C=20", 1.3]] as const).map(([lbl, v]) => (
                <button key={lbl} type="button" className="cw-btn cw-btn-compact" style={TAP} aria-pressed={Math.abs(logC - v) < 0.08} onClick={() => setLogC(v)}>{lbl}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">RBF bandwidth <CourseMath tex="\gamma" /></span>
              <span className="cw-control-val cw-contrast">γ = {fmtNum(gamma, 2)}</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={0.15} max={5.5} step={0.05} value={gamma} aria-label="RBF kernel gamma" onChange={(e) => setGamma(Number(e.target.value))} />
          </div>
        )}
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="2D Support Vector Machine decision boundary, margin street, and support vectors">
          <defs><clipPath id={clipId}><rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={plot} xTicks={[-3, -2, -1, 0, 1, 2, 3]} yTicks={[-1.5, -1, -0.5, 0, 0.5, 1, 1.5]} xAxisLabel="x₁" xAxisLabelAlign="center" yAxisLabel="x₂" tickFontSize={11.5} labelFontSize={12.5} />

          <g clipPath={`url(#${clipId})`}>
            {field.cells.map((c, i) => (
              <rect key={i} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.pos ? "var(--cw-accent-soft)" : "var(--cw-contrast-soft)"} opacity={c.inM ? 0.42 : 0.72} />
            ))}
            {isLin && linGeo ? (
              <>
                <polygon points={linGeo.streetPoly} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
                <line {...linGeo.posRail} stroke="var(--cw-accent)" strokeWidth={1.6} strokeDasharray="5 4" />
                <line {...linGeo.negRail} stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="5 4" />
                <line {...linGeo.center} stroke="var(--foreground)" strokeWidth={2.4} />
                <line {...linGeo.bracket} stroke="var(--foreground)" strokeWidth={1.5} />
                <circle cx={linGeo.bracket.x1} cy={linGeo.bracket.y1} r={2.6} fill="var(--foreground)" />
                <circle cx={linGeo.bracket.x2} cy={linGeo.bracket.y2} r={2.6} fill="var(--foreground)" />
                {pts.map((p, i) => {
                  const xi = svm.slacks[i];
                  if (xi <= 0.03 || svm.wNorm < 1e-6) return null;
                  const s = (p[2] * xi) / (svm.wNorm * svm.wNorm);
                  return <line key={`sl-${i}`} x1={plot.sx(p[0])} y1={plot.sy(p[1])} x2={plot.sx(p[0] + s * svm.w1)} y2={plot.sy(p[1] + s * svm.w2)} stroke="var(--cw-negative)" strokeWidth={1.6} strokeDasharray="3 2" />;
                })}
              </>
            ) : (
              <>
                <path d={field.posR} fill="none" stroke="var(--cw-accent)" strokeWidth={1.5} strokeDasharray="5 4" />
                <path d={field.negR} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.5} strokeDasharray="5 4" />
                <path d={field.bound} fill="none" stroke="var(--foreground)" strokeWidth={2.4} strokeLinejoin="round" />
              </>
            )}
            {pts.map((p, i) => {
              const [cx, cy] = [plot.sx(p[0]), plot.sy(p[1])];
              return (
                <g key={`p-${i}`}>
                  {svm.isSv[i] && <circle cx={cx} cy={cy} r={8.5} fill="var(--card)" stroke={svm.slacks[i] > 0.03 ? "var(--cw-negative)" : "var(--foreground)"} strokeWidth={1.7} />}
                  {p[2] === 1
                    ? <circle cx={cx} cy={cy} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.4} />
                    : <rect x={cx - 4.4} y={cy - 4.4} width={8.8} height={8.8} rx={1.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.4} />}
                </g>
              );
            })}
          </g>

          <text x={plot.padLeft + plot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>● y = +1</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"   ■ y = −1"}</tspan>
            <tspan style={{ fill: "var(--foreground)" }}>{"   ◯ Support Vector"}</tspan>
            {isLin && <tspan style={{ fill: "var(--cw-negative)" }}>{"   --- Slack ξᵢ"}</tspan>}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{isLin ? "Margin street width" : "RBF kernel"}</span>
          <span className="cw-metric-v cw-accent">
            {isLin && linGeo ? <CourseMath tex={`2/\\|w\\| = ${fmtNum(linGeo.width, 2)}`} /> : <CourseMath tex={`\\exp(-${fmtNum(gamma, 2)}\\|x-x'\\|^2)`} />}
          </span>
          <span className="cw-metric-k">{isLin ? "Shrinks as C increases" : "Higher γ tightens local islands"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Support vectors</span>
          <span className="cw-metric-v">{svCount} / {pts.length}</span>
          <span className="cw-metric-k">Only αᵢ &gt; 0 define boundary</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Margin violations (ξᵢ &gt; 0)</span>
          <span className={`cw-metric-v ${violCount > 0 ? "cw-negative" : "cw-positive"}`}>{violCount} pts (Σξ = {fmtNum(totalSlack, 2)})</span>
          <span className="cw-metric-k">Inside or past wrong margin rail</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Training accuracy</span>
          <span className="cw-metric-v cw-positive">{((svm.correct / pts.length) * 100).toFixed(1)}%</span>
          <span className="cw-metric-k">{svm.correct} / {pts.length} correctly placed</span>
        </div>
      </div>

      <p className="cw-note">
        {isLin
          ? "In soft-margin SVM, lowering C widens the margin street 2/‖w‖ at the expense of larger slack penalties ξᵢ; raising C forces tighter obedience to outliers."
          : "With an RBF kernel, small γ yields a smooth low-variance boundary while very large γ wraps narrow high-variance bubbles around individual support vectors."}
      </p>
    </div>
  );
}
