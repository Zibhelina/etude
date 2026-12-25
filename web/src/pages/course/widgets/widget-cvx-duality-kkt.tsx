import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const U_PRESETS = [
  { label: "Tight (u = −0.5)", u: -0.5 },
  { label: "Active (u = 0)", u: 0 },
  { label: "Slack (u = 1.4)", u: 1.4 },
] as const;

const f0 = (x: number) => 0.5 * (x - 2) ** 2 + 0.5;
const pStarOf = (u: number) => 0.5 + 0.5 * Math.max(0, 1 - u) ** 2;
const lamStarOf = (u: number) => Math.max(0, 1 - u);
const gOf = (lam: number, u: number) => -0.5 * lam * lam + (1 - u) * lam + 0.5;

export function CvxDualityKktLabWidget({ config }: WidgetProps) {
  const clipP = useId();
  const clipD = useId();
  const clipS = useId();
  const topSvgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<"u" | "lam" | null>(null);

  const [u, setU] = useState<number>(typeof config?.defaultU === "number" ? clamp(config.defaultU, -1.2, 1.8) : 0);
  const [lam, setLam] = useState<number>(typeof config?.defaultLambda === "number" ? clamp(config.defaultLambda, 0, 3) : 0.4);

  const primalPlot = useMemo(
    () => createPlot({ width: 304, height: 228, padLeft: 44, padRight: 12, padTop: 32, padBottom: 38, xMin: -0.8, xMax: 3.4, yMin: -1.0, yMax: 4.2 }),
    [],
  );
  const dualPlot = useMemo(
    () => createPlot({ width: 304, height: 228, padLeft: 44, padRight: 14, padTop: 32, padBottom: 38, xMin: 0, xMax: 3.0, yMin: -1.2, yMax: 3.4 }),
    [],
  );
  const sensPlot = useMemo(
    () => createPlot({ width: 620, height: 138, padLeft: 48, padRight: 18, padTop: 26, padBottom: 34, xMin: -1.3, xMax: 1.9, yMin: 0, yMax: 3.3 }),
    [],
  );

  const wall = 1 + u;
  const active = u < 1 - 1e-6;
  const xStar = active ? wall : 2;
  const pStar = pStarOf(u);
  const lamStar = lamStarOf(u);
  const xLam = 2 - lam;
  const gLam = gOf(lam, u);
  const gap = Math.max(0, pStar - gLam);
  const isTight = gap < 0.015;
  const slack = xStar - wall;
  const compSlackTrial = lam * slack;

  const f0Path = useMemo(() => samplePath(f0, -0.8, 3.4, 140, primalPlot), [primalPlot]);
  const lagPath = useMemo(() => samplePath((x) => f0(x) + lam * (x - wall), -0.8, 3.4, 140, primalPlot), [lam, wall, primalPlot]);
  const dualPath = useMemo(() => samplePath((l) => gOf(l, u), 0, 3.0, 120, dualPlot), [u, dualPlot]);
  const pCurvePath = useMemo(() => samplePath(pStarOf, -1.3, 1.9, 140, sensPlot), [sensPlot]);

  const applyTopDrag = (e: ReactPointerEvent<SVGSVGElement>, target: "u" | "lam") => {
    const rect = topSvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * 620;
    if (target === "u") {
      setU(clamp(Math.round((primalPlot.invX(svgX) - 1) * 20) / 20, -1.2, 1.8));
    } else {
      setLam(clamp(Math.round(dualPlot.invX(svgX - 316) * 20) / 20, 0, 3.0));
    }
  };

  const tanY0 = pStar - lamStar * (-1.3 - u);
  const tanY1 = pStar - lamStar * (1.9 - u);
  const badgeOnLeft = u > 0.3;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Constraint perturbation presets">
          {U_PRESETS.map((p) => (
            <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={Math.abs(u - p.u) < 0.04} onClick={() => setU(p.u)}>
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" className="cw-btn" style={TAP} onClick={() => setLam(Number(lamStar.toFixed(2)))}>
          Snap λ = λ* ({fmtNum(lamStar, 2)})
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Constraint shift <CourseMath tex="u" /> (<CourseMath tex="x \le 1+u" />)</span>
            <span className="cw-control-val cw-accent">u = {fmtNum(u, 2)} (wall {fmtNum(wall, 2)})</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-1.2} max={1.8} step={0.05} value={u} aria-label="Constraint perturbation u" onChange={(e) => setU(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Dual price <CourseMath tex="\lambda \ge 0" /></span>
            <span className="cw-control-val cw-contrast">λ = {fmtNum(lam, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={3.0} step={0.05} value={lam} aria-label="Dual multiplier lambda" onChange={(e) => setLam(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          ref={topSvgRef}
          viewBox="0 0 620 228"
          className="cw-svg cw-stage-interactive"
          style={{ touchAction: "none" }}
          role="img"
          aria-label="Primal objective and Lagrangian on left, concave dual function g of lambda on right"
          onPointerDown={(e) => {
            const rect = topSvgRef.current?.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const svgX = ((e.clientX - rect.left) / rect.width) * 620;
            const target: "u" | "lam" = svgX < 310 ? "u" : "lam";
            dragRef.current = target;
            e.currentTarget.setPointerCapture(e.pointerId);
            applyTopDrag(e, target);
          }}
          onPointerMove={(e) => { if (dragRef.current) applyTopDrag(e, dragRef.current); }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          <defs>
            <clipPath id={clipP}><rect x={primalPlot.padLeft} y={primalPlot.padTop} width={primalPlot.plotW} height={primalPlot.plotH} /></clipPath>
            <clipPath id={clipD}><rect x={dualPlot.padLeft} y={dualPlot.padTop} width={dualPlot.plotW} height={dualPlot.plotH} /></clipPath>
          </defs>

          <g>
            <text x={primalPlot.padLeft} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Primal x · drag wall</text>
            <text x={primalPlot.padLeft + primalPlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>— f₀</tspan>
              <tspan style={{ fill: "var(--cw-contrast)" }}>{"  — L(x,λ)"}</tspan>
            </text>
            <PlotGridAndAxes plot={primalPlot} xTicks={[0, 1, 2, 3]} yTicks={[-1, 0, 1, 2, 3, 4]} xAxisLabel="x" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={12} />
            <g clipPath={`url(#${clipP})`}>
              <rect x={primalPlot.sx(wall)} y={primalPlot.padTop} width={Math.max(0, primalPlot.padLeft + primalPlot.plotW - primalPlot.sx(wall))} height={primalPlot.plotH} fill="color-mix(in oklab, var(--cw-negative) 12%, transparent)" />
              <line x1={primalPlot.sx(wall)} x2={primalPlot.sx(wall)} y1={primalPlot.padTop} y2={primalPlot.padTop + primalPlot.plotH} stroke="var(--cw-negative)" strokeWidth={active ? 2 : 1.5} strokeDasharray={active ? undefined : "5 4"} />
              <line x1={primalPlot.padLeft} x2={primalPlot.padLeft + primalPlot.plotW} y1={primalPlot.sy(gLam)} y2={primalPlot.sy(gLam)} stroke="var(--cw-contrast)" strokeWidth={1.1} strokeDasharray="3 3" opacity={0.75} />
              <path d={f0Path} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
              <path d={lagPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} />
              <circle cx={primalPlot.sx(wall)} cy={primalPlot.sy(f0(wall))} r={3.5} fill="var(--card)" stroke="var(--cw-negative)" strokeWidth={1.6} />
              <circle cx={primalPlot.sx(xLam)} cy={primalPlot.sy(gLam)} r={4.8} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
              <circle cx={primalPlot.sx(xStar)} cy={primalPlot.sy(pStar)} r={5.4} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <rect x={primalPlot.padLeft + 6} y={primalPlot.padTop + primalPlot.plotH - 25} width={118} height={19} rx={4} fill="var(--card)" stroke={active ? "var(--cw-negative)" : "var(--cw-positive)"} />
            <text x={primalPlot.padLeft + 65} y={primalPlot.padTop + primalPlot.plotH - 12} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: active ? "var(--cw-negative)" : "var(--cw-positive)" }}>
              {active ? "Active: x* = 1+u" : "Slack: x* = 2.00"}
            </text>
          </g>

          <g transform="translate(316, 0)">
            <text x={dualPlot.padLeft} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Dual g(λ) · drag λ</text>
            <text x={dualPlot.padLeft + dualPlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--cw-positive)" }}>--- p*</tspan>
              <tspan style={{ fill: "var(--cw-contrast)" }}>{"  — g(λ)"}</tspan>
            </text>
            <PlotGridAndAxes plot={dualPlot} xTicks={[0, 1, 2, 3]} yTicks={[-1, 0, 1, 2, 3]} xAxisLabel="λ ≥ 0" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={12} />
            <g clipPath={`url(#${clipD})`}>
              <line x1={dualPlot.padLeft} x2={dualPlot.padLeft + dualPlot.plotW} y1={dualPlot.sy(pStar)} y2={dualPlot.sy(pStar)} stroke="var(--cw-positive)" strokeWidth={1.5} strokeDasharray="5 4" />
              <path d={dualPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.4} />
              <line x1={dualPlot.sx(lam)} x2={dualPlot.sx(lam)} y1={dualPlot.sy(gLam)} y2={dualPlot.sy(pStar)} stroke={isTight ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={2.2} strokeDasharray="4 2" />
              <circle cx={dualPlot.sx(lamStar)} cy={dualPlot.sy(pStar)} r={6.5} fill="none" stroke="var(--cw-positive)" strokeWidth={2} />
              <circle cx={dualPlot.sx(lam)} cy={dualPlot.sy(gLam)} r={5.4} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <rect x={dualPlot.padLeft + dualPlot.plotW - 114} y={dualPlot.padTop + dualPlot.plotH - 25} width={108} height={19} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
            <text x={dualPlot.padLeft + dualPlot.plotW - 60} y={dualPlot.padTop + dualPlot.plotH - 12} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: isTight ? "var(--cw-positive)" : "var(--cw-negative)" }}>
              gap = {fmtNum(gap, 3)}
            </text>
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox={`0 0 ${sensPlot.width} ${sensPlot.height}`} className="cw-svg" role="img" aria-label="Optimal value perturbation curve p star of u with shadow price tangent slope minus lambda star">
          <defs><clipPath id={clipS}><rect x={sensPlot.padLeft} y={sensPlot.padTop} width={sensPlot.plotW} height={sensPlot.plotH} /></clipPath></defs>
          <text x={sensPlot.padLeft} y={16} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Perturbation Sensitivity p*(u) &amp; Shadow Price Tangent</text>
          <text x={sensPlot.padLeft + sensPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>— p*(u)</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"   --- slope = −λ*"}</tspan>
          </text>
          <PlotGridAndAxes plot={sensPlot} xTicks={[-1, 0, 1, 1.8]} yTicks={[0, 1, 2, 3]} xAxisLabel="perturbation u (constraint x − 1 ≤ u)" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={11.5} />
          <g clipPath={`url(#${clipS})`}>
            <line x1={sensPlot.sx(1)} x2={sensPlot.sx(1)} y1={sensPlot.padTop} y2={sensPlot.padTop + sensPlot.plotH} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 3" />
            <line x1={sensPlot.sx(-1.3)} y1={sensPlot.sy(tanY0)} x2={sensPlot.sx(1.9)} y2={sensPlot.sy(tanY1)} stroke="var(--cw-contrast)" strokeWidth={1.8} strokeDasharray="5 3" />
            <path d={pCurvePath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
            <circle cx={sensPlot.sx(u)} cy={sensPlot.sy(pStar)} r={5.4} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.8} />
          </g>
          <rect x={badgeOnLeft ? sensPlot.padLeft + 10 : sensPlot.padLeft + sensPlot.plotW - 154} y={sensPlot.padTop + 6} width={144} height={20} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
          <text x={badgeOnLeft ? sensPlot.padLeft + 82 : sensPlot.padLeft + sensPlot.plotW - 82} y={sensPlot.padTop + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--cw-contrast)" }}>
            −∂p*/∂u = λ* = {fmtNum(lamStar, 2)}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Primal <CourseMath tex="p^*" /> vs Dual <CourseMath tex="g(\lambda)" /></span>
          <span className={`cw-metric-v ${isTight ? "cw-positive" : "cw-contrast"}`}>
            {fmtNum(pStar, 3)} vs {fmtNum(gLam, 3)}
          </span>
          <span className="cw-metric-k">Weak duality: g(λ) ≤ p* (gap {fmtNum(gap, 3)})</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Complementary slackness</span>
          <span className={`cw-metric-v ${active ? "cw-negative" : "cw-positive"}`}>
            {active ? "Active (slack = 0)" : `Slack (${fmtNum(slack, 2)})`}
          </span>
          <span className="cw-metric-k">At KKT: λ*·slack = 0 · trial: {fmtNum(compSlackTrial, 2)}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Shadow price <CourseMath tex="-\partial p^*/\partial u" /></span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`\\lambda^* = ${fmtNum(lamStar, 2)}`} />
          </span>
          <span className="cw-metric-k">
            ∂p*/∂u = {lamStar > 1e-4 ? `−${fmtNum(lamStar, 2)}` : "0.00"} ({active ? "matches −λ*" : "loose → 0"})
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Stationarity <CourseMath tex="x(\lambda)=2-\lambda" /></span>
          <span className="cw-metric-v">{fmtNum(xLam, 2)} vs x* = {fmtNum(xStar, 2)}</span>
          <span className="cw-metric-k">{Math.abs(xLam - xStar) < 0.02 ? "Exact KKT match!" : "Slide λ toward λ* to close gap"}</span>
        </div>
      </div>

      <p className="cw-note">
        Problem <CourseMath tex="\min \tfrac{1}{2}(x-2)^2 + 0.5" /> s.t. <CourseMath tex="x - 1 \le u" />. Drag the wall past{" "}
        <CourseMath tex="u = 1" /> to watch <CourseMath tex="\lambda^*" /> snap to zero via complementary slackness; below{" "}
        <CourseMath tex="u = 1" />, <CourseMath tex="\lambda^* = 1 - u" /> equals the exact shadow price <CourseMath tex="-\partial p^*/\partial u" />.
      </p>
    </div>
  );
}
