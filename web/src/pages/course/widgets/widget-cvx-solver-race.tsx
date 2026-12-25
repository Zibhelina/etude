import { useEffect, useId, useMemo, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, formatSciTex, type PlotMapper, type WidgetProps } from "./calc-plot";

interface RaceStep {
  x: number;
  y: number;
  err: number;
  outer?: boolean;
  t?: number;
}

const TAP = { minHeight: 44 };
const MAX_STEPS = 50;
const [BOX_X, BOX_Y_MAX] = [2.1, 2.2] as const;
const [X_MIN, X_MAX, Y_MIN, Y_MAX] = [-2.35, 2.35, -0.45, 2.35] as const;
const START_PT = [-1.65, 1.55] as const;
const [CX, CY, THETA] = [1.3, -0.08, (-14 * Math.PI) / 180] as const;
const TOL = 1e-4;
const LOG_TICKS: ReadonlyArray<readonly [number, string]> = [
  [-8, "10⁻⁸"], [-6, "10⁻⁶"], [-4, "10⁻⁴"], [-2, "10⁻²"], [0, "10⁰"], [2, "10²"],
];

function makeBowl(kappa: number) {
  const [c, s] = [Math.cos(THETA), Math.sin(THETA)];
  const [h11, h12, h22] = [c * c + kappa * s * s, (1 - kappa) * s * c, s * s + kappa * c * c];
  const f = (x: number, y: number) => {
    const [dx, dy] = [x - CX, y - CY];
    return 0.5 * (h11 * dx * dx + 2 * h12 * dx * dy + h22 * dy * dy) + 0.35 * (Math.cosh(dx) - 1) + 0.15 * (Math.cosh(dy) - 1);
  };
  const grad = (x: number, y: number): [number, number] => {
    const [dx, dy] = [x - CX, y - CY];
    return [h11 * dx + h12 * dy + 0.35 * Math.sinh(dx), h12 * dx + h22 * dy + 0.15 * Math.sinh(dy)];
  };
  const hess = (x: number, y: number): [number, number, number] => [
    h11 + 0.35 * Math.cosh(x - CX), h12, h22 + 0.15 * Math.cosh(y - CY),
  ];
  const proj = (x: number, y: number): [number, number] => [clamp(x, -BOX_X, BOX_X), clamp(y, 0, BOX_Y_MAX)];

  let xStar: number = CX;
  for (let i = 0; i < 30; i++) {
    const [g1] = grad(xStar, 0);
    const [a] = hess(xStar, 0);
    xStar = clamp(xStar - g1 / a, -BOX_X, BOX_X);
  }
  const pStar = f(xStar, 0);
  return { f, grad, hess, proj, xStar, yStar: 0, pStar };
}

function buildContours(f: (x: number, y: number) => number, pStar: number, kappa: number, plot: PlotMapper): string[] {
  const [nx, ny] = [44, 28];
  const grid = Array.from({ length: ny + 1 }, (_, iy) => {
    const y = Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny;
    return Array.from({ length: nx + 1 }, (_, ix) => f(X_MIN + ((X_MAX - X_MIN) * ix) / nx, y) - pStar);
  });
  const mix = (a: number, b: number, va: number, vb: number, l: number) =>
    Math.abs(vb - va) < 1e-9 ? 0.5 * (a + b) : a + ((l - va) / (vb - va)) * (b - a);
  const scale = Math.max(1, kappa / 8);
  const levels = [0.06, 0.25, 0.8, 2.2, 5.5, 13, 28].map((v) => v * scale);
  return levels.map((lvl) => {
    const segs: string[] = [];
    for (let iy = 0; iy < ny; iy++) {
      const [y0, y1] = [Y_MIN + ((Y_MAX - Y_MIN) * iy) / ny, Y_MIN + ((Y_MAX - Y_MIN) * (iy + 1)) / ny];
      for (let ix = 0; ix < nx; ix++) {
        const [x0, x1] = [X_MIN + ((X_MAX - X_MIN) * ix) / nx, X_MIN + ((X_MAX - X_MIN) * (ix + 1)) / nx];
        const [v00, v10, v11, v01] = [grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]];
        const p: Array<[number, number]> = [];
        if ((v00 < lvl) !== (v10 < lvl)) p.push([mix(x0, x1, v00, v10, lvl), y0]);
        if ((v10 < lvl) !== (v11 < lvl)) p.push([x1, mix(y0, y1, v10, v11, lvl)]);
        if ((v11 < lvl) !== (v01 < lvl)) p.push([mix(x1, x0, v11, v01, lvl), y1]);
        if ((v01 < lvl) !== (v00 < lvl)) p.push([x0, mix(y1, y0, v01, v00, lvl)]);
        for (let k = 0; k + 1 < p.length; k += 2) {
          segs.push(`M${plot.sx(p[k][0]).toFixed(1)},${plot.sy(p[k][1]).toFixed(1)}L${plot.sx(p[k + 1][0]).toFixed(1)},${plot.sy(p[k + 1][1]).toFixed(1)}`);
        }
      }
    }
    return segs.join("");
  });
}

function runSolvers(kappa: number, mu: number) {
  const b = makeBowl(kappa);
  const errAt = (x: number, y: number) => Math.max(1e-9, b.f(x, y) - b.pStar);
  const p0: RaceStep = { x: START_PT[0], y: START_PT[1], err: errAt(START_PT[0], START_PT[1]) };
  const L = kappa + 0.35 * Math.cosh(2.8);
  const alphaGd = 1.55 / L;
  const alphaNag = 1 / L;

  const gd: RaceStep[] = [p0];
  for (let k = 0; k < MAX_STEPS; k++) {
    const cur = gd[k];
    const [gx, gy] = b.grad(cur.x, cur.y);
    const [nx, ny] = b.proj(cur.x - alphaGd * gx, cur.y - alphaGd * gy);
    gd.push({ x: nx, y: ny, err: errAt(nx, ny) });
  }

  const nag: RaceStep[] = [p0];
  const beta = (Math.sqrt(kappa) - 1) / (Math.sqrt(kappa) + 1);
  let [px, py]: [number, number] = [START_PT[0], START_PT[1]];
  for (let k = 0; k < MAX_STEPS; k++) {
    const cur = nag[k];
    const [yx, yy] = [cur.x + beta * (cur.x - px), cur.y + beta * (cur.y - py)];
    const [gx, gy] = b.grad(yx, yy);
    const [nx, ny] = b.proj(yx - alphaNag * gx, yy - alphaNag * gy);
    px = cur.x; py = cur.y;
    nag.push({ x: nx, y: ny, err: errAt(nx, ny) });
  }

  const newton: RaceStep[] = [p0];
  for (let k = 0; k < MAX_STEPS; k++) {
    const cur = newton[k];
    if (cur.err <= 1e-8) { newton.push(cur); continue; }
    const [gx, gy] = b.grad(cur.x, cur.y);
    const [h11, h12, h22] = b.hess(cur.x, cur.y);
    let [dx, dy] = [0, 0];
    if (cur.y <= 1e-9 && gy > 0) {
      dx = -gx / h11;
    } else {
      const det = h11 * h22 - h12 * h12;
      dx = -(h22 * gx - h12 * gy) / det;
      dy = -(-h12 * gx + h11 * gy) / det;
    }
    let stepSz = 1;
    const fCur = b.f(cur.x, cur.y);
    let [nx, ny] = b.proj(cur.x + dx, cur.y + dy);
    for (let ls = 0; ls < 18; ls++) {
      [nx, ny] = b.proj(cur.x + stepSz * dx, cur.y + stepSz * dy);
      if (b.f(nx, ny) <= fCur + 1e-4 * (gx * (nx - cur.x) + gy * (ny - cur.y))) break;
      stepSz *= 0.5;
    }
    newton.push({ x: nx, y: ny, err: errAt(nx, ny) });
  }

  const barrier: RaceStep[] = [{ ...p0, t: 0.4, outer: true }];
  let [bx, by, tVal, outerCount]: [number, number, number, number] = [START_PT[0], START_PT[1], 0.4, 0];
  const phi = (x: number, y: number, t: number) =>
    x <= -BOX_X || x >= BOX_X || y <= 0 || y >= BOX_Y_MAX
      ? 1e30
      : t * b.f(x, y) - Math.log(y) - Math.log(BOX_Y_MAX - y) - Math.log(x + BOX_X) - Math.log(BOX_X - x);

  while (barrier.length <= MAX_STEPS && 4 / tVal > 5e-5) {
    outerCount++;
    for (let inner = 0; inner < 12 && barrier.length <= MAX_STEPS; inner++) {
      const [gx, gy] = b.grad(bx, by);
      const [h11, h12, h22] = b.hess(bx, by);
      const pgx = tVal * gx - 1 / (bx + BOX_X) + 1 / (BOX_X - bx);
      const pgy = tVal * gy - 1 / by + 1 / (BOX_Y_MAX - by);
      const pa = tVal * h11 + 1 / (bx + BOX_X) ** 2 + 1 / (BOX_X - bx) ** 2;
      const pb = tVal * h12;
      const pd = tVal * h22 + 1 / (by * by) + 1 / (BOX_Y_MAX - by) ** 2;
      const det = pa * pd - pb * pb;
      const dx = -(pd * pgx - pb * pgy) / det;
      const dy = -(-pb * pgx + pa * pgy) / det;
      const lam2 = -(pgx * dx + pgy * dy);
      if (lam2 * 0.5 < 1e-3) break;
      let st = 1;
      const pCur = phi(bx, by, tVal);
      while (st > 1e-8 && phi(bx + st * dx, by + st * dy, tVal) > pCur - 0.01 * st * lam2) st *= 0.5;
      bx += st * dx; by += st * dy;
      barrier.push({ x: bx, y: by, err: errAt(bx, by), t: tVal });
    }
    if (barrier.length > 1) barrier[barrier.length - 1] = { ...barrier[barrier.length - 1], outer: true };
    tVal *= mu;
  }
  const barrierDoneSteps = barrier.length - 1;
  while (barrier.length <= MAX_STEPS) barrier.push(barrier[barrier.length - 1]);

  const firstHit = (arr: RaceStep[]) => arr.findIndex((s) => s.err <= TOL);
  return { bowl: b, gd, nag, newton, barrier, outerCount, barrierDoneSteps, hits: { gd: firstHit(gd), nag: firstHit(nag), newton: firstHit(newton), barrier: firstHit(barrier) } };
}

export function CvxSolverRaceLabWidget({ config }: WidgetProps) {
  const clip2d = useId();
  const clipErr = useId();
  const [kappa, setKappa] = useState<number>(typeof config?.defaultKappa === "number" ? clamp(config.defaultKappa, 2, 60) : 24);
  const [mu, setMu] = useState<number>(typeof config?.defaultMu === "number" ? clamp(config.defaultMu, 2, 30) : 10);
  const [step, setStep] = useState<number>(MAX_STEPS);
  const [playing, setPlaying] = useState<boolean>(false);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setStep((prev) => {
        if (prev >= MAX_STEPS) { setPlaying(false); return MAX_STEPS; }
        return prev + 1;
      });
    }, 95);
    return () => window.clearInterval(id);
  }, [playing]);

  const plot2d = useMemo(
    () => createPlot({ width: 620, height: 244, padLeft: 44, padRight: 18, padTop: 28, padBottom: 34, xMin: X_MIN, xMax: X_MAX, yMin: Y_MIN, yMax: Y_MAX }),
    [],
  );
  const errPlot = useMemo(
    () => createPlot({ width: 620, height: 158, padLeft: 48, padRight: 18, padTop: 24, padBottom: 36, xMin: 0, xMax: MAX_STEPS, yMin: -8, yMax: 2.4 }),
    [],
  );

  const race = useMemo(() => runSolvers(kappa, mu), [kappa, mu]);
  const contours = useMemo(() => buildContours(race.bowl.f, race.bowl.pStar, kappa, plot2d), [race.bowl, kappa, plot2d]);

  const trajPath = (pts: RaceStep[]) =>
    pts.slice(0, step + 1).map((p, i) => `${i === 0 ? "M" : "L"}${plot2d.sx(p.x).toFixed(1)},${plot2d.sy(p.y).toFixed(1)}`).join(" ");
  const errPath = (pts: RaceStep[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${errPlot.sx(i).toFixed(1)},${errPlot.sy(clamp(Math.log10(p.err), -8, 2.4)).toFixed(1)}`).join(" ");

  const cur = { gd: race.gd[step], nag: race.nag[step], newton: race.newton[step], barrier: race.barrier[step] };
  const [gx, gy] = [plot2d.sx(race.bowl.xStar), plot2d.sy(race.bowl.yStar)];
  const fmtHit = (h: number) => (h < 0 ? `>${MAX_STEPS} iters` : `${h} iters`);

  const handleTogglePlay = () => {
    if (playing) { setPlaying(false); return; }
    if (step >= MAX_STEPS) setStep(0);
    setPlaying(true);
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={playing} onClick={handleTogglePlay}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : "Launch Race"}</span>
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => { setPlaying(false); setStep(0); }}>
            <RotateCcw size={14} aria-hidden />
            <span>Reset</span>
          </button>
        </div>
        <div className="cw-row" role="group" aria-label="Condition number presets">
          {([["κ = 4", 4], ["κ = 24", 24], ["κ = 60", 60]] as const).map(([lbl, v]) => (
            <button key={lbl} type="button" className="cw-btn cw-btn-compact" style={TAP} aria-pressed={kappa === v} onClick={() => setKappa(v)}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Condition number <CourseMath tex="\kappa" /></span>
            <span className="cw-control-val cw-negative">κ = {kappa}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={2} max={60} step={2} value={kappa} aria-label="Condition number kappa" onChange={(e) => setKappa(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Barrier factor <CourseMath tex="\mu" /></span>
            <span className="cw-control-val cw-accent">μ = {mu}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={2} max={30} step={1} value={mu} aria-label="Log-barrier multiplier mu" onChange={(e) => setMu(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Iteration <CourseMath tex="k" /></span>
            <span className="cw-control-val">{step} / {MAX_STEPS}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={MAX_STEPS} step={1} value={step} aria-label="Iteration step k" onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox={`0 0 ${plot2d.width} ${plot2d.height}`} className="cw-svg" role="img" aria-label="2D constrained convex bowl showing GD, Nesterov, Newton, and Log-Barrier Central Path">
          <defs><clipPath id={clip2d}><rect x={plot2d.padLeft} y={plot2d.padTop} width={plot2d.plotW} height={plot2d.plotH} /></clipPath></defs>
          <text x={plot2d.padLeft} y={17} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>2D Constrained Bowl (box, x₂ ≥ 0)</text>
          <text x={plot2d.padLeft + plot2d.plotW} y={17} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
            <tspan style={{ fill: "var(--cw-negative)" }}>● GD</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"  ● Nesterov"}</tspan>
            <tspan style={{ fill: "var(--cw-positive)" }}>{"  ● Newton"}</tspan>
            <tspan style={{ fill: "var(--cw-accent)" }}>{"  ● Barrier"}</tspan>
          </text>
          <PlotGridAndAxes plot={plot2d} xTicks={[-2, -1, 0, 1, 2]} yTicks={[0, 1, 2]} xAxisLabel="x₁" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={11.5} />
          <text x={14} y={plot2d.padTop + plot2d.plotH / 2 + 4} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11.5 }}>x₂</text>

          <g clipPath={`url(#${clip2d})`}>
            <rect x={plot2d.padLeft} y={plot2d.sy(0)} width={plot2d.plotW} height={plot2d.padTop + plot2d.plotH - plot2d.sy(0)} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
            <rect x={plot2d.sx(-BOX_X)} y={plot2d.sy(BOX_Y_MAX)} width={plot2d.sx(BOX_X) - plot2d.sx(-BOX_X)} height={plot2d.sy(0) - plot2d.sy(BOX_Y_MAX)} fill="none" stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 4" opacity={0.55} />
            <line x1={plot2d.sx(-BOX_X)} x2={plot2d.sx(BOX_X)} y1={plot2d.sy(0)} y2={plot2d.sy(0)} stroke="var(--cw-axis)" strokeWidth={1.6} />
            {contours.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--cw-axis)" strokeWidth={1} opacity={0.25 + (i / contours.length) * 0.35} />)}
            <path d={trajPath(race.nag)} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeLinejoin="round" />
            <path d={trajPath(race.newton)} fill="none" stroke="var(--cw-positive)" strokeWidth={2.2} strokeLinejoin="round" />
            <path d={trajPath(race.barrier)} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinejoin="round" />
            <path d={trajPath(race.gd)} fill="none" stroke="var(--cw-negative)" strokeWidth={2.1} strokeLinejoin="round" strokeDasharray="4 2" />
            {race.gd.slice(1, step + 1).map((p, i) =>
              i % 3 === 0 ? <circle key={`gd-${i}`} cx={plot2d.sx(p.x)} cy={plot2d.sy(p.y)} r={2.1} fill="var(--cw-negative)" /> : null,
            )}
            {race.barrier.slice(0, step + 1).map((p, i) =>
              p.outer ? <circle key={`cp-${i}`} cx={plot2d.sx(p.x)} cy={plot2d.sy(p.y)} r={3.6} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.5} /> : null,
            )}
            <circle cx={plot2d.sx(START_PT[0])} cy={plot2d.sy(START_PT[1])} r={4.2} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
            <polygon points={`${gx},${gy - 6} ${gx + 5.5},${gy} ${gx},${gy + 6} ${gx - 5.5},${gy}`} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.2} />
            <circle cx={plot2d.sx(cur.gd.x)} cy={plot2d.sy(cur.gd.y)} r={4.8} fill="var(--cw-negative)" stroke="var(--card)" strokeWidth={1.4} />
            <circle cx={plot2d.sx(cur.nag.x)} cy={plot2d.sy(cur.nag.y)} r={4.8} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.4} />
            <circle cx={plot2d.sx(cur.newton.x)} cy={plot2d.sy(cur.newton.y)} r={4.8} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.4} />
            <circle cx={plot2d.sx(cur.barrier.x)} cy={plot2d.sy(cur.barrier.y)} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.4} />
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox={`0 0 ${errPlot.width} ${errPlot.height}`} className="cw-svg" role="img" aria-label="Log-error convergence curves for all four convex optimization solvers">
          <defs><clipPath id={clipErr}><rect x={errPlot.padLeft} y={errPlot.padTop} width={errPlot.plotW} height={errPlot.plotH} /></clipPath></defs>
          <text x={errPlot.padLeft} y={15} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Suboptimality f₀(x⁽ᵏ⁾) − p* (log scale)</text>
          <text x={errPlot.padLeft + errPlot.plotW} y={15} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>Target ε = 10⁻⁴</text>
          {[0, 10, 20, 30, 40, 50].map((t) => (
            <g key={`ex-${t}`}>
              <line x1={errPlot.sx(t)} x2={errPlot.sx(t)} y1={errPlot.padTop} y2={errPlot.padTop + errPlot.plotH} stroke="var(--cw-grid)" />
              <text x={errPlot.sx(t)} y={errPlot.padTop + errPlot.plotH + 15} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 10.5 }}>{t}</text>
            </g>
          ))}
          {LOG_TICKS.map(([v, lbl]) => (
            <g key={`ey-${v}`}>
              <line x1={errPlot.padLeft} x2={errPlot.padLeft + errPlot.plotW} y1={errPlot.sy(v)} y2={errPlot.sy(v)} stroke="var(--cw-grid)" />
              <text x={errPlot.padLeft - 6} y={errPlot.sy(v) + 3.5} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 10.5 }}>{lbl}</text>
            </g>
          ))}
          <rect x={errPlot.padLeft} y={errPlot.padTop} width={errPlot.plotW} height={errPlot.plotH} fill="none" stroke="var(--cw-hairline)" />
          <text x={errPlot.padLeft + errPlot.plotW / 2} y={errPlot.height - 5} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11 }}>iteration / Newton step k</text>
          <g clipPath={`url(#${clipErr})`}>
            <line x1={errPlot.padLeft} x2={errPlot.padLeft + errPlot.plotW} y1={errPlot.sy(-4)} y2={errPlot.sy(-4)} stroke="var(--cw-axis)" strokeDasharray="4 4" />
            <line x1={errPlot.sx(step)} x2={errPlot.sx(step)} y1={errPlot.padTop} y2={errPlot.padTop + errPlot.plotH} stroke="var(--foreground)" strokeDasharray="3 3" opacity={0.5} />
            <path d={errPath(race.gd)} fill="none" stroke="var(--cw-negative)" strokeWidth={1.8} />
            <path d={errPath(race.nag)} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.9} />
            <path d={errPath(race.newton)} fill="none" stroke="var(--cw-positive)" strokeWidth={2.1} />
            <path d={errPath(race.barrier)} fill="none" stroke="var(--cw-accent)" strokeWidth={2.1} />
            {([
              [cur.gd.err, "var(--cw-negative)"],
              [cur.nag.err, "var(--cw-contrast)"],
              [cur.newton.err, "var(--cw-positive)"],
              [cur.barrier.err, "var(--cw-accent)"],
            ] as const).map(([errVal, col], idx) => (
              <circle key={idx} cx={errPlot.sx(step)} cy={errPlot.sy(clamp(Math.log10(errVal), -8, 2.4))} r={3.8} fill={col} stroke="var(--card)" strokeWidth={1.2} />
            ))}
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Gradient Descent (O(κ))</span>
          <span className="cw-metric-v cw-negative">{fmtHit(race.hits.gd)}</span>
          <span className="cw-metric-k">At k={step}: <CourseMath tex={formatSciTex(cur.gd.err)} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Nesterov (O(√κ))</span>
          <span className="cw-metric-v cw-contrast">{fmtHit(race.hits.nag)}</span>
          <span className="cw-metric-k">At k={step}: <CourseMath tex={formatSciTex(cur.nag.err)} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Newton (κ-invariant)</span>
          <span className="cw-metric-v cw-positive">{fmtHit(race.hits.newton)}</span>
          <span className="cw-metric-k">At k={step}: <CourseMath tex={formatSciTex(cur.newton.err)} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Log-Barrier (μ={mu})</span>
          <span className="cw-metric-v cw-accent">{fmtHit(race.hits.barrier)}</span>
          <span className="cw-metric-k">{race.outerCount} outer stages · {race.barrierDoneSteps} total NT steps</span>
        </div>
      </div>

      <p className="cw-note">
        Raise <CourseMath tex="\kappa" /> from <CourseMath tex="4" /> to <CourseMath tex="60" />: GD slows linearly with{" "}
        <CourseMath tex="\kappa" />, Nesterov scales as <CourseMath tex="\sqrt{\kappa}" />, while Newton and the Log-Barrier Central Path stay invariant to conditioning (hollow circles mark outer centering updates <CourseMath tex="t \leftarrow \mu t" />, with gap bound <CourseMath tex="m/t = 4/t" />).
      </p>
    </div>
  );
}
