import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type PlotMapper, type WidgetProps } from "./calc-plot";

type PenaltyMode = "lasso" | "ridge" | "compare";

const TAP = { minHeight: 44 };
const OLS_B1 = 0.65;
const OLS_B2 = 2.3;
const H_A = 0.85;
const H_B = 1.95;

interface OptSolution {
  b1: number;
  b2: number;
  loss: number;
  lambda: number;
  sparseB1: boolean;
  sparseB2: boolean;
}

function quadLoss(b1: number, b2: number, c: number): number {
  const d1 = b1 - OLS_B1;
  const d2 = b2 - OLS_B2;
  return 0.5 * (H_A * d1 * d1 + 2 * c * d1 * d2 + H_B * d2 * d2);
}

function quadGrad(b1: number, b2: number, c: number): [number, number] {
  const d1 = b1 - OLS_B1;
  const d2 = b2 - OLS_B2;
  return [H_A * d1 + c * d2, c * d1 + H_B * d2];
}

function solveRidge(s: number, c: number): OptSolution {
  const olsNorm = Math.hypot(OLS_B1, OLS_B2);
  if (s >= olsNorm - 1e-9) {
    return { b1: OLS_B1, b2: OLS_B2, loss: 0, lambda: 0, sparseB1: false, sparseB2: false };
  }
  const g1 = H_A * OLS_B1 + c * OLS_B2;
  const g2 = c * OLS_B1 + H_B * OLS_B2;
  const evalAt = (lam: number): [number, number] => {
    const det = (H_A + lam) * (H_B + lam) - c * c;
    return [((H_B + lam) * g1 - c * g2) / det, (-c * g1 + (H_A + lam) * g2) / det];
  };
  let lo = 0;
  let hi = 250;
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    const [x1, x2] = evalAt(mid);
    if (Math.hypot(x1, x2) > s) lo = mid;
    else hi = mid;
  }
  const lam = 0.5 * (lo + hi);
  const [b1, b2] = evalAt(lam);
  return { b1, b2, loss: quadLoss(b1, b2, c), lambda: lam, sparseB1: Math.abs(b1) < 1e-4, sparseB2: Math.abs(b2) < 1e-4 };
}

function solveLasso(s: number, c: number): OptSolution {
  if (Math.abs(OLS_B1) + Math.abs(OLS_B2) <= s + 1e-9) {
    return { b1: OLS_B1, b2: OLS_B2, loss: 0, lambda: 0, sparseB1: false, sparseB2: false };
  }
  let bestB1 = 0;
  let bestB2 = s;
  let bestLoss = Number.POSITIVE_INFINITY;
  const signs: Array<[number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [s1, s2] of signs) {
    const d1 = s1;
    const d2 = -s2;
    const p1 = -OLS_B1;
    const p2 = s2 * s - OLS_B2;
    const hd1 = H_A * d1 + c * d2;
    const hd2 = c * d1 + H_B * d2;
    const denom = d1 * hd1 + d2 * hd2;
    const numer = p1 * hd1 + p2 * hd2;
    const t = clamp(denom > 1e-12 ? -numer / denom : 0, 0, s);
    const cand1 = t < 1e-8 ? 0 : s1 * t;
    const cand2 = s - t < 1e-8 ? 0 : s2 * (s - t);
    const loss = quadLoss(cand1, cand2, c);
    if (loss < bestLoss) {
      bestLoss = loss;
      bestB1 = cand1;
      bestB2 = cand2;
    }
  }
  const [gr1, gr2] = quadGrad(bestB1, bestB2, c);
  return {
    b1: bestB1,
    b2: bestB2,
    loss: bestLoss,
    lambda: Math.max(Math.abs(gr1), Math.abs(gr2)),
    sparseB1: bestB1 === 0,
    sparseB2: bestB2 === 0,
  };
}

function ellipsePath(level: number, c: number, plot: PlotMapper): string {
  if (level <= 1e-9) return "";
  const tr = H_A + H_B;
  const disc = Math.sqrt((H_A - H_B) ** 2 + 4 * c * c);
  const mu1 = 0.5 * (tr + disc);
  const mu2 = 0.5 * (tr - disc);
  let u1x = 1;
  let u1y = 0;
  if (Math.abs(c) > 1e-9) {
    const len = Math.hypot(c, mu1 - H_A);
    u1x = c / len;
    u1y = (mu1 - H_A) / len;
  } else if (H_B > H_A) {
    u1x = 0;
    u1y = 1;
  }
  const u2x = -u1y;
  const u2y = u1x;
  const r1 = Math.sqrt((2 * level) / mu1);
  const r2 = Math.sqrt((2 * level) / mu2);
  const pts: string[] = [];
  const segs = 72;
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const bx = OLS_B1 + r1 * Math.cos(th) * u1x + r2 * Math.sin(th) * u2x;
    const by = OLS_B2 + r1 * Math.cos(th) * u1y + r2 * Math.sin(th) * u2y;
    pts.push(`${i === 0 ? "M" : "L"}${plot.sx(bx).toFixed(1)},${plot.sy(by).toFixed(1)}`);
  }
  return `${pts.join(" ")} Z`;
}

export function SlRidgeLassoLabWidget({ config }: WidgetProps) {
  const clipGeo = useId();
  const clipPath = useId();

  const initMode: PenaltyMode =
    config?.defaultMode === "ridge" || config?.defaultMode === "compare" ? config.defaultMode : "lasso";
  const initS = typeof config?.defaultBudget === "number" ? clamp(config.defaultBudget, 0.2, 3.2) : 1.5;

  const [mode, setMode] = useState<PenaltyMode>(initMode);
  const [budget, setBudget] = useState(initS);
  const [rho, setRho] = useState(0.4);

  const c = useMemo(() => rho * Math.sqrt(H_A * H_B), [rho]);
  const lasso = useMemo(() => solveLasso(budget, c), [budget, c]);
  const ridge = useMemo(() => solveRidge(budget, c), [budget, c]);

  const geoPlot = useMemo(
    () =>
      createPlot({
        width: 296, height: 296, padLeft: 44, padRight: 20, padTop: 26, padBottom: 38,
        xMin: -1.6, xMax: 3.0, yMin: -1.6, yMax: 3.0,
      }),
    [],
  );

  const pathPlot = useMemo(
    () =>
      createPlot({
        width: 306, height: 296, padLeft: 46, padRight: 18, padTop: 26, padBottom: 38,
        xMin: 0, xMax: 3.2, yMin: -0.2, yMax: 2.6,
      }),
    [],
  );

  const bgContours = useMemo(
    () => [0.12, 0.4, 0.9, 1.65, 2.7, 4.1].map((lv) => ellipsePath(lv, c, geoPlot)),
    [c, geoPlot],
  );
  const lassoContour = useMemo(() => ellipsePath(lasso.loss, c, geoPlot), [lasso.loss, c, geoPlot]);
  const ridgeContour = useMemo(() => ellipsePath(ridge.loss, c, geoPlot), [ridge.loss, c, geoPlot]);

  const regPaths = useMemo(() => {
    const steps = 64;
    const toD = (pts: Array<[number, number]>) =>
      pts.map(([s, b], i) => `${i === 0 ? "M" : "L"}${pathPlot.sx(s).toFixed(1)},${pathPlot.sy(b).toFixed(1)}`).join(" ");
    const l1: Array<[number, number]> = [];
    const l2: Array<[number, number]> = [];
    const r1: Array<[number, number]> = [];
    const r2: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const s = (3.2 * i) / steps;
      const sl = solveLasso(s, c);
      const sr = solveRidge(s, c);
      l1.push([s, sl.b1]);
      l2.push([s, sl.b2]);
      r1.push([s, sr.b1]);
      r2.push([s, sr.b2]);
    }
    return { l1: toD(l1), l2: toD(l2), r1: toD(r1), r2: toD(r2) };
  }, [c, pathPlot]);

  const diamondPts = `${geoPlot.sx(0).toFixed(1)},${geoPlot.sy(budget).toFixed(1)} ${geoPlot.sx(budget).toFixed(1)},${geoPlot.sy(0).toFixed(1)} ${geoPlot.sx(0).toFixed(1)},${geoPlot.sy(-budget).toFixed(1)} ${geoPlot.sx(-budget).toFixed(1)},${geoPlot.sy(0).toFixed(1)}`;
  const radiusPx = Math.abs(geoPlot.sx(budget) - geoPlot.sx(0));
  const active = mode === "ridge" ? ridge : lasso;
  const activeLabel = mode === "ridge" ? "Ridge (L₂)" : "Lasso (L₁)";
  const showLasso = mode === "lasso" || mode === "compare";
  const showRidge = mode === "ridge" || mode === "compare";

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Regularization penalty geometry">
        {([
          ["lasso", "Lasso (L₁ Diamond)"],
          ["ridge", "Ridge (L₂ Circle)"],
          ["compare", "Compare L₁ vs L₂"],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === id} onClick={() => setMode(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Penalty budget <CourseMath tex="s" /></span>
            <span className="cw-control-val cw-accent">
              s = {fmtNum(budget, 2)} (<CourseMath tex={`\\lambda = ${fmtNum(active.lambda, 2)}`} />)
            </span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.2} max={3.2} step={0.02} value={budget} aria-label="Penalty constraint budget s" onChange={(e) => setBudget(Number(e.target.value))} />
          <div className="cw-row">
            {([["Tight 0.9", 0.9], ["Snap 1.5", 1.5], ["OLS 3.0", 3.0]] as const).map(([lbl, val]) => (
              <button key={lbl} type="button" className="cw-btn cw-btn-compact" style={TAP} aria-pressed={Math.abs(budget - val) < 0.03} onClick={() => setBudget(val)}>
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Predictor correlation <CourseMath tex="\rho(X_1, X_2)" /></span>
            <span className="cw-control-val">{fmtNum(rho, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-0.7} max={0.7} step={0.05} value={rho} aria-label="Predictor correlation rho" onChange={(e) => setRho(Number(e.target.value))} />
          <span className="cw-metric-k">Tilts the elliptical RSS contours relative to the axes</span>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 620 296" className="cw-svg" role="img" aria-label="2D Ridge and Lasso constraint geometry and coefficient shrinkage paths">
          <defs>
            <clipPath id={clipGeo}><rect x={geoPlot.padLeft} y={geoPlot.padTop} width={geoPlot.plotW} height={geoPlot.plotH} /></clipPath>
            <clipPath id={clipPath}><rect x={pathPlot.padLeft} y={pathPlot.padTop} width={pathPlot.plotW} height={pathPlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={geoPlot} xTicks={[-1, 0, 1, 2, 3]} yTicks={[-1, 0, 1, 2, 3]} xAxisLabel="β₁" xAxisLabelAlign="center" yAxisLabel="β₂" tickFontSize={11.5} labelFontSize={12.5} />
            <g clipPath={`url(#${clipGeo})`}>
              {bgContours.map((d, i) => (
                <path key={`e-${i}`} d={d} fill="none" stroke="var(--cw-axis)" strokeWidth={1} opacity={0.28} />
              ))}
              {showRidge && (
                <>
                  <circle cx={geoPlot.sx(0)} cy={geoPlot.sy(0)} r={radiusPx} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.9} />
                  {ridgeContour && <path d={ridgeContour} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.5} strokeDasharray="5 3" />}
                </>
              )}
              {showLasso && (
                <>
                  <polygon points={diamondPts} fill="var(--cw-accent-fill)" stroke="var(--cw-accent)" strokeWidth={2} />
                  {lassoContour && <path d={lassoContour} fill="none" stroke="var(--cw-accent)" strokeWidth={1.6} strokeDasharray="5 3" />}
                </>
              )}

              <circle cx={geoPlot.sx(OLS_B1)} cy={geoPlot.sy(OLS_B2)} r={4.5} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
              {showRidge && (
                <circle cx={geoPlot.sx(ridge.b1)} cy={geoPlot.sy(ridge.b2)} r={5.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
              )}
              {showLasso && (
                <circle cx={geoPlot.sx(lasso.b1)} cy={geoPlot.sy(lasso.b2)} r={5.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.8} />
              )}
            </g>

            <rect x={geoPlot.sx(OLS_B1) + 9} y={geoPlot.sy(OLS_B2) - 10} width={44} height={18} rx={3} fill="var(--card)" stroke="var(--cw-hairline)" />
            <text x={geoPlot.sx(OLS_B1) + 31} y={geoPlot.sy(OLS_B2) + 3} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--foreground)" }}>
              OLS
            </text>
            {showLasso && lasso.sparseB1 && (
              <>
                <rect x={geoPlot.padLeft + 6} y={geoPlot.padTop + 6} width={92} height={20} rx={4} fill="var(--card)" stroke="var(--cw-accent)" />
                <text x={geoPlot.padLeft + 52} y={geoPlot.padTop + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--cw-accent)" }}>
                  Snap: β₁ = 0.00
                </text>
              </>
            )}
            <text x={geoPlot.padLeft + geoPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fill: "var(--muted-foreground)" }}>
              RSS contours &amp; feasible ball
            </text>
          </g>

          <g transform="translate(314, 0)">
            <PlotGridAndAxes plot={pathPlot} xTicks={[0, 1, 2, 3]} yTicks={[0, 0.5, 1, 1.5, 2, 2.5]} xAxisLabel="Budget s (tight → OLS)" xAxisLabelAlign="center" yAxisLabel="Estimate βⱼ(s)" tickFontSize={11.5} labelFontSize={12} />
            <g clipPath={`url(#${clipPath})`}>
              <line x1={pathPlot.sx(budget)} x2={pathPlot.sx(budget)} y1={pathPlot.padTop} y2={pathPlot.padTop + pathPlot.plotH} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="3 3" opacity={0.65} />
              {showRidge && (
                <>
                  <path d={regPaths.r2} fill="none" stroke="var(--cw-contrast)" strokeWidth={mode === "compare" ? 1.8 : 2.3} strokeDasharray={mode === "compare" ? "5 3" : undefined} />
                  <path d={regPaths.r1} fill="none" stroke="var(--cw-contrast)" strokeWidth={mode === "compare" ? 1.6 : 2.1} strokeDasharray={mode === "compare" ? "2 3" : "6 3"} />
                  <circle cx={pathPlot.sx(budget)} cy={pathPlot.sy(ridge.b2)} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
                  <circle cx={pathPlot.sx(budget)} cy={pathPlot.sy(ridge.b1)} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
                </>
              )}
              {showLasso && (
                <>
                  <path d={regPaths.l2} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
                  <path d={regPaths.l1} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeDasharray="6 3" />
                  <circle cx={pathPlot.sx(budget)} cy={pathPlot.sy(lasso.b2)} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.6} />
                  <circle cx={pathPlot.sx(budget)} cy={pathPlot.sy(lasso.b1)} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.6} />
                </>
              )}
            </g>
            <text x={pathPlot.padLeft + pathPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
              <tspan style={{ fill: showLasso ? "var(--cw-accent)" : "var(--cw-contrast)" }}>— β₂</tspan>
              <tspan style={{ fill: showLasso ? "var(--cw-accent)" : "var(--cw-contrast)" }}>{"   --- β₁"}</tspan>
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{mode === "compare" ? "Lasso (L₁) optimum" : `${activeLabel} optimum`}</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`(\\hat{\\beta}_1, \\hat{\\beta}_2) = (${fmtNum(active.b1, 2)},\\, ${fmtNum(active.b2, 2)})`} />
          </span>
          <span className="cw-metric-k">
            {active.sparseB1 ? "Exact zero! Corner hit drops X₁" : "Both predictors remain active"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{mode === "compare" ? "Ridge (L₂) optimum" : "Equivalent Lagrange penalty"}</span>
          <span className="cw-metric-v cw-contrast">
            {mode === "compare" ? (
              <CourseMath tex={`(${fmtNum(ridge.b1, 2)},\\, ${fmtNum(ridge.b2, 2)})`} />
            ) : (
              <CourseMath tex={`\\lambda = ${fmtNum(active.lambda, 2)}`} />
            )}
          </span>
          <span className="cw-metric-k">
            {mode === "compare" ? <>Smooth circle keeps <CourseMath tex="\hat{\beta}_1 \neq 0" /></> : "Dual penalty strength"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Excess RSS above OLS</span>
          <span className="cw-metric-v">
            <CourseMath tex={`\\Delta\\text{RSS} = ${fmtNum(active.loss, 3)}`} />
          </span>
          <span className="cw-metric-k">OLS = ({fmtNum(OLS_B1, 2)}, {fmtNum(OLS_B2, 2)})</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Sparsity status</span>
          <span className={`cw-metric-v ${lasso.sparseB1 ? "cw-positive" : ""}`}>
            {mode === "ridge" ? "2 / 2 nonzero" : `${(lasso.sparseB1 ? 0 : 1) + (lasso.sparseB2 ? 0 : 1)} / 2 nonzero`}
          </span>
          <span className="cw-metric-k">
            {lasso.sparseB1 ? "L₁ diamond performs variable selection" : "Increase penalty (lower s) for sparsity"}
          </span>
        </div>
      </div>

      <p className="cw-note">
        The <CourseMath tex="L_1" /> diamond has sharp corners along the coordinate axes, so expanding RSS ellipses strike{" "}
        <CourseMath tex="\hat{\beta}_1 = 0" /> cleanly across a whole interval of budgets <CourseMath tex="s" />; the smooth{" "}
        <CourseMath tex="L_2" /> circle shrinks both weights without hitting zero.
      </p>
    </div>
  );
}
