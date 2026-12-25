import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type PlotMapper, type WidgetProps } from "./calc-plot";

type SurfaceId = "ravine" | "saddle" | "double-well";
type Vec2 = readonly [number, number];

interface SurfaceDef {
  id: SurfaceId;
  label: string;
  tex: string;
  start: Vec2;
  globalMin: Vec2;
  saddle?: Vec2;
  levels: number[];
  loss: (x: number, y: number) => number;
  grad: (x: number, y: number) => Vec2;
}

const SURFACES: SurfaceDef[] = [
  {
    id: "ravine",
    label: "Ill-Conditioned Ravine",
    tex: "0.05(w_1 - 1.4)^2 + 3.2w_2^2",
    start: [-2.2, 0.95],
    globalMin: [1.4, 0],
    levels: [0.05, 0.16, 0.4, 0.85, 1.5, 2.5, 3.8],
    loss: (x, y) => 0.05 * (x - 1.4) ** 2 + 3.2 * y * y,
    grad: (x, y) => [0.1 * (x - 1.4), 6.4 * y],
  },
  {
    id: "saddle",
    label: "Saddle Point",
    tex: "0.55w_1^2 - 0.32w_2^2 + 0.07w_2^4 + 0.37",
    start: [-2.1, 0.018],
    globalMin: [0, 1.51],
    saddle: [0, 0],
    levels: [0.06, 0.2, 0.37, 0.65, 1.2, 2.0, 3.2],
    loss: (x, y) => 0.55 * x * x - 0.32 * y * y + 0.07 * y ** 4 + 0.37,
    grad: (x, y) => [1.1 * x, -0.64 * y + 0.28 * y ** 3],
  },
  {
    id: "double-well",
    label: "Double Well",
    tex: "0.14(w_1^2 - 2.1)^2 + 0.2w_1 + 1.2w_2^2 + 0.32",
    start: [2.15, 0.75],
    globalMin: [-1.53, 0],
    levels: [0.12, 0.36, 0.64, 0.92, 1.45, 2.3, 3.6],
    loss: (x, y) => 0.14 * (x * x - 2.1) ** 2 + 0.2 * x + 1.2 * y * y + 0.32,
    grad: (x, y) => [0.56 * x * (x * x - 2.1) + 0.2, 2.4 * y],
  },
];

const MAX_STEPS = 40;
const [X_MIN, X_MAX, Y_MIN, Y_MAX] = [-2.6, 2.6, -1.8, 1.8] as const;

interface TracePoint {
  x: number;
  y: number;
  loss: number;
}

function buildContourPaths(surface: SurfaceDef, plot: PlotMapper): string[] {
  const [nx, ny] = [44, 28];
  const grid = Array.from({ length: ny + 1 }, (_, iy) => {
    const y = Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny;
    return Array.from({ length: nx + 1 }, (_, ix) => surface.loss(X_MIN + ((X_MAX - X_MIN) * ix) / nx, y));
  });
  const mix = (a: number, b: number, va: number, vb: number, l: number) =>
    Math.abs(vb - va) < 1e-9 ? 0.5 * (a + b) : a + ((l - va) / (vb - va)) * (b - a);

  return surface.levels.map((lvl) => {
    const segs: string[] = [];
    for (let iy = 0; iy < ny; iy++) {
      const y0 = Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny;
      const y1 = Y_MIN + ((Y_MAX - Y_MIN) * (iy + 1)) / ny;
      for (let ix = 0; ix < nx; ix++) {
        const x0 = X_MIN + ((X_MAX - X_MIN) * ix) / nx;
        const x1 = X_MIN + ((X_MAX - X_MIN) * (ix + 1)) / nx;
        const [v00, v10, v11, v01] = [grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]];
        const pts: Array<[number, number]> = [];
        if ((v00 < lvl) !== (v10 < lvl)) pts.push([mix(x0, x1, v00, v10, lvl), y0]);
        if ((v10 < lvl) !== (v11 < lvl)) pts.push([x1, mix(y0, y1, v10, v11, lvl)]);
        if ((v11 < lvl) !== (v01 < lvl)) pts.push([mix(x1, x0, v11, v01, lvl), y1]);
        if ((v01 < lvl) !== (v00 < lvl)) pts.push([x0, mix(y1, y0, v01, v00, lvl)]);
        for (let k = 0; k + 1 < pts.length; k += 2) {
          segs.push(
            `M${plot.sx(pts[k][0]).toFixed(1)},${plot.sy(pts[k][1]).toFixed(1)}L${plot.sx(pts[k + 1][0]).toFixed(1)},${plot.sy(pts[k + 1][1]).toFixed(1)}`,
          );
        }
      }
    }
    return segs.join("");
  });
}

function runOptimizers(surface: SurfaceDef, lr: number, beta: number) {
  const clip = (x: number, y: number): [number, number] => [clamp(x, X_MIN - 0.1, X_MAX + 0.1), clamp(y, Y_MIN - 0.1, Y_MAX + 0.1)];
  const p0: TracePoint = { x: surface.start[0], y: surface.start[1], loss: surface.loss(surface.start[0], surface.start[1]) };
  const [sgd, mom, adam]: [TracePoint[], TracePoint[], TracePoint[]] = [[p0], [p0], [p0]];
  let [vx, vy, mx, my, ux, uy] = [0, 0, 0, 0, 0, 0];

  for (let t = 1; t <= MAX_STEPS; t++) {
    const ps = sgd[t - 1];
    const [gsx, gsy] = surface.grad(ps.x, ps.y);
    const [nsx, nsy] = clip(ps.x - lr * gsx, ps.y - lr * gsy);
    sgd.push({ x: nsx, y: nsy, loss: surface.loss(nsx, nsy) });

    const pm = mom[t - 1];
    const [gmx, gmy] = surface.grad(pm.x, pm.y);
    vx = beta * vx + gmx;
    vy = beta * vy + gmy;
    const [nmx, nmy] = clip(pm.x - lr * vx, pm.y - lr * vy);
    mom.push({ x: nmx, y: nmy, loss: surface.loss(nmx, nmy) });

    const pa = adam[t - 1];
    const [gax, gay] = surface.grad(pa.x, pa.y);
    mx = 0.9 * mx + 0.1 * gax;
    my = 0.9 * my + 0.1 * gay;
    ux = 0.999 * ux + 0.001 * gax * gax;
    uy = 0.999 * uy + 0.001 * gay * gay;
    const mhx = mx / (1 - 0.9 ** t);
    const mhy = my / (1 - 0.9 ** t);
    const uhx = ux / (1 - 0.999 ** t);
    const uhy = uy / (1 - 0.999 ** t);
    const [nax, nay] = clip(pa.x - (lr * mhx) / (Math.sqrt(uhx) + 1e-8), pa.y - (lr * mhy) / (Math.sqrt(uhy) + 1e-8));
    adam.push({ x: nax, y: nay, loss: surface.loss(nax, nay) });
  }
  return { sgd, mom, adam };
}

function traceToPath(pts: TracePoint[], step: number, plot: PlotMapper): string {
  return pts
    .slice(0, Math.min(step, pts.length - 1) + 1)
    .map((p, i) => `${i === 0 ? "M" : "L"}${plot.sx(p.x).toFixed(1)},${plot.sy(p.y).toFixed(1)}`)
    .join(" ");
}

export function DlGradientOptimizerWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initSurface: SurfaceId =
    config?.defaultPreset === "saddle" || config?.defaultPreset === "double-well"
      ? config.defaultPreset
      : "ravine";

  const [surfaceId, setSurfaceId] = useState<SurfaceId>(initSurface);
  const [lr, setLr] = useState<number>(0.26);
  const [beta, setBeta] = useState<number>(0.85);
  const [step, setStep] = useState<number>(40);

  const surface = SURFACES.find((s) => s.id === surfaceId) ?? SURFACES[0];

  const plot = useMemo(
    () => createPlot({ width: 640, height: 248, padLeft: 44, padRight: 20, padTop: 24, padBottom: 30, xMin: X_MIN, xMax: X_MAX, yMin: Y_MIN, yMax: Y_MAX }),
    [],
  );

  const contours = useMemo(() => buildContourPaths(surface, plot), [surface, plot]);
  const traces = useMemo(() => runOptimizers(surface, lr, beta), [surface, lr, beta]);

  const lossPlot = useMemo(() => {
    const rawMax = Math.max(
      ...traces.sgd.map((p) => p.loss),
      ...traces.mom.map((p) => p.loss),
      ...traces.adam.map((p) => p.loss),
    );
    return createPlot({ width: 640, height: 124, padLeft: 44, padRight: 20, padTop: 18, padBottom: 40, xMin: 0, xMax: MAX_STEPS, yMin: 0, yMax: clamp(rawMax, 1.2, 4.5) });
  }, [traces]);

  const lossPath = (pts: TracePoint[]) =>
    pts
      .map((p, t) => `${t === 0 ? "M" : "L"}${lossPlot.sx(t).toFixed(1)},${lossPlot.sy(Math.min(lossPlot.yMax, p.loss)).toFixed(1)}`)
      .join(" ");

  const [curSgd, curMom, curAdam] = [traces.sgd[step], traces.mom[step], traces.adam[step]];
  const minLoss = Math.min(curSgd.loss, curMom.loss, curAdam.loss);
  const gx = plot.sx(surface.globalMin[0]);
  const gy = plot.sy(surface.globalMin[1]);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Loss landscape presets">
        {SURFACES.map((s) => (
          <button key={s.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={s.id === surface.id} onClick={() => setSurfaceId(s.id)}>
            {s.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Learning rate <CourseMath tex="\alpha" /></span>
            <span className="cw-control-val">{lr.toFixed(2)}</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={0.04} max={0.44} step={0.01} value={lr} aria-label="Learning rate alpha" onChange={(e) => setLr(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Momentum <CourseMath tex="\beta" /></span>
            <span className="cw-control-val">{beta.toFixed(2)}</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={0} max={0.95} step={0.05} value={beta} aria-label="Momentum coefficient beta" onChange={(e) => setBeta(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Step scrubber <CourseMath tex="t" /></span>
            <span className="cw-control-val">{step} / {MAX_STEPS}</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={0} max={MAX_STEPS} step={1} value={step} aria-label="Optimization step t" onChange={(e) => setStep(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="2D loss contour trajectories for SGD, Momentum, and Adam">
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>
          <PlotGridAndAxes plot={plot} xTicks={[-2, -1, 0, 1, 2]} yTicks={[-1, 0, 1]} xAxisLabel="w₁" yAxisLabel="w₂" />

          <g clipPath={`url(#${clipId})`}>
            {contours.map((d, i) => (
              <path key={`c-${i}`} d={d} fill="none" stroke="var(--cw-axis)" strokeWidth={1} opacity={0.28 + (i / contours.length) * 0.34} />
            ))}
            {surface.saddle && (
              <circle cx={plot.sx(surface.saddle[0])} cy={plot.sy(surface.saddle[1])} r={4.5} fill="none" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="2 2" />
            )}
            <path d={traceToPath(traces.sgd, step, plot)} fill="none" stroke="var(--cw-negative)" strokeWidth={2} strokeLinejoin="round" />
            <path d={traceToPath(traces.mom, step, plot)} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.2} strokeLinejoin="round" />
            <path d={traceToPath(traces.adam, step, plot)} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinejoin="round" />

            <circle cx={plot.sx(surface.start[0])} cy={plot.sy(surface.start[1])} r={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
            <polygon points={`${gx},${gy - 6} ${gx + 5},${gy} ${gx},${gy + 6} ${gx - 5},${gy}`} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.2} />

            <circle cx={plot.sx(curSgd.x)} cy={plot.sy(curSgd.y)} r={5} fill="var(--cw-negative)" stroke="var(--card)" strokeWidth={1.5} />
            <circle cx={plot.sx(curMom.x)} cy={plot.sy(curMom.y)} r={5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
            <circle cx={plot.sx(curAdam.x)} cy={plot.sy(curAdam.y)} r={5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
          </g>

          <text x={plot.padLeft + plot.plotW} y={15} textAnchor="end" className="cw-svg-tag">
            <tspan fill="var(--cw-negative)">● SGD</tspan>
            <tspan fill="var(--cw-contrast)">{"   ● Momentum"}</tspan>
            <tspan fill="var(--cw-accent)">{"   ● Adam"}</tspan>
            <tspan fill="var(--cw-positive)">{"   ◆ Min"}</tspan>
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox={`0 0 ${lossPlot.width} ${lossPlot.height}`} className="cw-svg" role="img" aria-label="Loss versus optimization step comparison">
          <PlotGridAndAxes
            plot={lossPlot}
            xTicks={[0, 10, 20, 30, 40]}
            yTicks={[0, Number((lossPlot.yMax * 0.5).toFixed(1)), Number(lossPlot.yMax.toFixed(1))]}
            xAxisLabel="step t"
            xAxisLabelAlign="center"
            yAxisLabel="Loss L(t)"
          />
          <line x1={lossPlot.sx(step)} x2={lossPlot.sx(step)} y1={lossPlot.padTop} y2={lossPlot.padTop + lossPlot.plotH} stroke="var(--foreground)" strokeWidth={1} strokeDasharray="3 3" opacity={0.5} />
          <path d={lossPath(traces.sgd)} fill="none" stroke="var(--cw-negative)" strokeWidth={1.8} />
          <path d={lossPath(traces.mom)} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} />
          <path d={lossPath(traces.adam)} fill="none" stroke="var(--cw-accent)" strokeWidth={2} />
          <circle cx={lossPlot.sx(step)} cy={lossPlot.sy(Math.min(lossPlot.yMax, curSgd.loss))} r={3.5} fill="var(--cw-negative)" />
          <circle cx={lossPlot.sx(step)} cy={lossPlot.sy(Math.min(lossPlot.yMax, curMom.loss))} r={3.5} fill="var(--cw-contrast)" />
          <circle cx={lossPlot.sx(step)} cy={lossPlot.sy(Math.min(lossPlot.yMax, curAdam.loss))} r={3.5} fill="var(--cw-accent)" />
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">SGD at t = {step}</span>
          <span className="cw-metric-v cw-negative"><CourseMath tex={`L = ${fmtNum(curSgd.loss, 3)}`} /></span>
          <span className="cw-metric-k">({fmtNum(curSgd.x, 2)}, {fmtNum(curSgd.y, 2)})</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Momentum (β = {beta.toFixed(2)})</span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={`L = ${fmtNum(curMom.loss, 3)}`} /></span>
          <span className="cw-metric-k">
            {curMom.loss <= minLoss + 1e-4 ? `Leading · (${fmtNum(curMom.x, 2)}, ${fmtNum(curMom.y, 2)})` : `(${fmtNum(curMom.x, 2)}, ${fmtNum(curMom.y, 2)})`}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Adam (adaptive RMS)</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`L = ${fmtNum(curAdam.loss, 3)}`} /></span>
          <span className="cw-metric-k">
            {curAdam.loss <= minLoss + 1e-4 ? `Leading · (${fmtNum(curAdam.x, 2)}, ${fmtNum(curAdam.y, 2)})` : `(${fmtNum(curAdam.x, 2)}, ${fmtNum(curAdam.y, 2)})`}
          </span>
        </div>
      </div>

      <p className="cw-note">
        Surface <CourseMath tex={`L(w_1,w_2) = ${surface.tex}`} /> — tune <CourseMath tex="\alpha" />,{" "}
        <CourseMath tex="\beta" />, and <CourseMath tex="t" /> to compare zig-zagging, saddle escape, and barrier overshoot.
      </p>
    </div>
  );
}
