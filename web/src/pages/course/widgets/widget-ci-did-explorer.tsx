import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const PERIODS = [-3, -2, -1, 0, 1, 2, 3] as const;
const SHOCK_MAG = 2.2;
const BASE_GAP = 2.0;

const PRESETS = [
  { label: "Parallel Trends", tau: 3.0, trend: 0.0, shock: false },
  { label: "Pre-Trend Drift", tau: 3.0, trend: 0.55, shock: false },
  { label: "Post Shock Trap", tau: 2.0, trend: 0.0, shock: true },
] as const;

export function CiDidExplorerLabWidget({ config }: WidgetProps) {
  const uid = useId();
  const [tau, setTau] = useState(typeof config?.defaultTau === "number" ? clamp(config.defaultTau, -2.5, 4.5) : 3.0);
  const [preTrend, setPreTrend] = useState(typeof config?.defaultPreTrend === "number" ? clamp(config.defaultPreTrend, -0.8, 0.8) : 0.0);
  const [postShock, setPostShock] = useState(Boolean(config?.defaultPostShock));

  const leftPlot = useMemo(
    () => createPlot({ width: 298, height: 242, padLeft: 42, padRight: 16, padTop: 34, padBottom: 40, xMin: -3.4, xMax: 3.4, yMin: 0, yMax: 18 }),
    [],
  );
  const rightPlot = useMemo(
    () => createPlot({ width: 298, height: 242, padLeft: 44, padRight: 14, padTop: 34, padBottom: 40, xMin: -3.4, xMax: 3.4, yMin: -6, yMax: 10 }),
    [],
  );

  const sim = useMemo(() => {
    const shockVal = postShock ? SHOCK_MAG : 0;
    const rows = PERIODS.map((t) => {
      const post = t >= 0 ? 1 : 0;
      const ctrl = 3.0 + 0.45 * (t + 3);
      const cf = ctrl + BASE_GAP;
      const untreatedT = cf + preTrend * (t + 1) + post * shockVal;
      const treat = untreatedT + post * tau;
      const beta = preTrend * (t + 1) + post * (tau + shockVal);
      const se = t === -1 ? 0 : 0.34 + 0.06 * Math.abs(t + 1);
      const ci = 1.96 * se;
      return { t, post, ctrl, cf, treat, beta, ci };
    });

    const pre = rows.filter((r) => r.t < 0);
    const postRows = rows.filter((r) => r.t >= 0);
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const tPre = mean(pre.map((r) => r.treat));
    const tPost = mean(postRows.map((r) => r.treat));
    const cPre = mean(pre.map((r) => r.ctrl));
    const cPost = mean(postRows.map((r) => r.ctrl));
    const did = (tPost - tPre) - (cPost - cPre);
    const bias = did - tau;
    const preFail = pre.some((r) => r.t < -1 && Math.abs(r.beta) > r.ci);
    const hiddenTrap = !preFail && postShock;
    return { rows, did, bias, preFail, hiddenTrap, unbiased: Math.abs(bias) < 0.05 };
  }, [tau, preTrend, postShock]);

  const toLine = (pts: Array<[number, number]>) =>
    pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${leftPlot.sx(x).toFixed(1)},${leftPlot.sy(y).toFixed(1)}`).join(" ");

  const ctrlPath = toLine(sim.rows.map((r) => [r.t, r.ctrl]));
  const treatPath = toLine(sim.rows.map((r) => [r.t, r.treat]));
  const cfPath = toLine(sim.rows.filter((r) => r.t >= -1).map((r) => [r.t, r.cf]));
  const lastRow = sim.rows[sim.rows.length - 1];
  const policyLx = leftPlot.sx(-0.5);
  const policyRx = rightPlot.sx(-0.5);

  const verdict = sim.unbiased
    ? "Parallel Trends Hold"
    : sim.hiddenTrap
      ? "Hidden Post-Shock Bias!"
      : sim.preFail
        ? "Pre-Trend Rejected"
        : "Subtle Drift Bias";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Difference-in-Differences scenarios">
          {PRESETS.map((p) => {
            const active = Math.abs(tau - p.tau) < 0.05 && Math.abs(preTrend - p.trend) < 0.03 && postShock === p.shock;
            return (
              <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={active} onClick={() => { setTau(p.tau); setPreTrend(p.trend); setPostShock(p.shock); }}>
                {p.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="cw-btn"
          style={{ ...TAP, borderColor: postShock ? "var(--cw-negative)" : undefined, color: postShock ? "var(--cw-negative)" : undefined }}
          aria-pressed={postShock}
          onClick={() => setPostShock((s) => !s)}
        >
          {postShock ? `Post Shock: ON (+${SHOCK_MAG.toFixed(1)})` : "Post-Period Shock: OFF"}
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">True ATT <CourseMath tex="\tau" /></span>
            <span className="cw-control-val cw-accent">{tau >= 0 ? "+" : ""}{fmtNum(tau, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-2.5} max={4.5} step={0.25} value={tau} aria-label="True treatment effect tau" onChange={(e) => setTau(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Differential Pre-Trend <CourseMath tex="\theta" /></span>
            <span className={`cw-control-val ${Math.abs(preTrend) > 0.02 ? "cw-negative" : ""}`}>
              {preTrend >= 0 ? "+" : ""}{fmtNum(preTrend, 2)} / period
            </span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-0.8} max={0.8} step={0.05} value={preTrend} aria-label="Differential pre-trend slope theta" onChange={(e) => setPreTrend(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 620 244" className="cw-svg" role="img" aria-label="Treated and control group trajectories alongside event-study lead and lag coefficients">
          <defs>
            <clipPath id={`${uid}-l`}><rect x={leftPlot.padLeft} y={leftPlot.padTop} width={leftPlot.plotW} height={leftPlot.plotH} /></clipPath>
            <clipPath id={`${uid}-r`}><rect x={rightPlot.padLeft} y={rightPlot.padTop} width={rightPlot.plotW} height={rightPlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={leftPlot} xTicks={[-3, -2, -1, 0, 1, 2, 3]} yTicks={[0, 4, 8, 12, 16]} xAxisLabel="Event time t (launch at 0)" xAxisLabelAlign="center" yAxisLabel="Mean Y" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${uid}-l)`}>
              <line x1={policyLx} x2={policyLx} y1={leftPlot.padTop} y2={leftPlot.padTop + leftPlot.plotH} stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="4 3" />
              <path d={ctrlPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.1} />
              <path d={cfPath} fill="none" stroke="var(--cw-accent)" strokeWidth={1.9} strokeDasharray="5 4" opacity={0.8} />
              <path d={treatPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} />
              <line x1={leftPlot.sx(3) + 5} x2={leftPlot.sx(3) + 5} y1={leftPlot.sy(lastRow.cf)} y2={leftPlot.sy(lastRow.treat)} stroke={sim.unbiased ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={2.4} />
              {sim.rows.map((r) => (
                <g key={r.t}>
                  <circle cx={leftPlot.sx(r.t)} cy={leftPlot.sy(r.ctrl)} r={3.4} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.2} />
                  <circle cx={leftPlot.sx(r.t)} cy={leftPlot.sy(r.treat)} r={3.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.3} />
                </g>
              ))}
            </g>
            <text x={leftPlot.padLeft + leftPlot.plotW} y={14} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>— Treat</tspan>
              <tspan style={{ fill: "var(--cw-accent)" }}>{"  --- CF"}</tspan>
              <tspan style={{ fill: "var(--cw-contrast)" }}>{"  — Ctrl"}</tspan>
            </text>
          </g>

          <g transform="translate(318, 0)">
            <PlotGridAndAxes plot={rightPlot} xTicks={[-3, -2, -1, 0, 1, 2, 3]} yTicks={[-4, 0, 4, 8]} xAxisLabel="Event time k (ref k = −1)" xAxisLabelAlign="center" yAxisLabel="Event-Study β" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${uid}-r)`}>
              <line x1={policyRx} x2={policyRx} y1={rightPlot.padTop} y2={rightPlot.padTop + rightPlot.plotH} stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="4 3" />
              <line x1={policyRx} x2={rightPlot.padLeft + rightPlot.plotW} y1={rightPlot.sy(tau)} y2={rightPlot.sy(tau)} stroke="var(--cw-accent)" strokeWidth={1.5} strokeDasharray="4 3" opacity={0.85} />
              {sim.rows.map((r) => {
                const px = rightPlot.sx(r.t);
                const py = rightPlot.sy(r.beta);
                const isRef = r.t === -1;
                const preBad = r.t < -1 && Math.abs(r.beta) > r.ci;
                const col = isRef
                  ? "var(--foreground)"
                  : r.t < -1
                    ? preBad ? "var(--cw-negative)" : "var(--cw-positive)"
                    : sim.unbiased ? "var(--cw-accent)" : "var(--cw-negative)";
                return (
                  <g key={r.t}>
                    {!isRef && (
                      <>
                        <line x1={px} x2={px} y1={rightPlot.sy(r.beta - r.ci)} y2={rightPlot.sy(r.beta + r.ci)} stroke={col} strokeWidth={1.8} />
                        <line x1={px - 4} x2={px + 4} y1={rightPlot.sy(r.beta - r.ci)} y2={rightPlot.sy(r.beta - r.ci)} stroke={col} strokeWidth={1.5} />
                        <line x1={px - 4} x2={px + 4} y1={rightPlot.sy(r.beta + r.ci)} y2={rightPlot.sy(r.beta + r.ci)} stroke={col} strokeWidth={1.5} />
                      </>
                    )}
                    <circle cx={px} cy={py} r={isRef ? 4.4 : 4.2} fill={isRef ? "var(--card)" : col} stroke={isRef ? "var(--foreground)" : "var(--card)"} strokeWidth={isRef ? 2 : 1.4} />
                  </g>
                );
              })}
            </g>
            <text x={rightPlot.padLeft + rightPlot.plotW} y={14} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>--- True τ = {tau >= 0 ? "+" : ""}{fmtNum(tau, 1)}</tspan>
              <tspan style={{ fill: "var(--muted-foreground)" }}>{" · 95% CI"}</tspan>
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">True ATT (<CourseMath tex="\tau" />)</span>
          <span className="cw-metric-v cw-accent">{tau >= 0 ? "+" : ""}{fmtNum(tau, 2)}</span>
          <span className="cw-metric-k">Post periods t = 0..+3</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">2×2 DiD Estimate</span>
          <span className={`cw-metric-v ${sim.unbiased ? "cw-positive" : "cw-negative"}`}>
            {sim.did >= 0 ? "+" : ""}{fmtNum(sim.did, 2)}
          </span>
          <span className="cw-metric-k">Bias: {sim.bias >= 0 ? "+" : ""}{fmtNum(sim.bias, 2)}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Pre-Trend Placebo (k &lt; −1)</span>
          <span className={`cw-metric-v ${sim.preFail ? "cw-negative" : "cw-positive"}`}>
            {sim.preFail ? "FAIL (CI ≠ 0)" : "PASS (Flat ≈ 0)"}
          </span>
          <span className="cw-metric-k">Leads k = −3, −2 vs ref −1</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Identification Verdict</span>
          <span className={`cw-metric-v ${sim.unbiased ? "cw-positive" : "cw-negative"}`}>{verdict}</span>
          <span className="cw-metric-k">
            {sim.hiddenTrap ? "Flat pre-trends missed post shock!" : "Exact 2×2 counterfactual check"}
          </span>
        </div>
      </div>

      <p className="cw-note">
        Try <strong>Post Shock Trap</strong>: leads <CourseMath tex="k = -3, -2" /> sit dead-flat on zero so the pre-trend test passes, yet a concurrent post-period shock (+{SHOCK_MAG.toFixed(1)}) still biases <CourseMath tex="\widehat{\text{DiD}} = \tau + 3.5\theta + s_{\text{post}}" />.
      </p>
    </div>
  );
}
