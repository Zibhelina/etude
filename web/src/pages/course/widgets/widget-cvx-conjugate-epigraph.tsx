import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

type CurveId = "quad" | "entropy" | "abs" | "double-well";

interface CurveSpec {
  id: CurveId;
  tab: string;
  fTex: string;
  fStarTex: string;
  xDom: readonly [number, number];
  xRange: readonly [number, number];
  tRange: readonly [number, number];
  yRange: readonly [number, number];
  fsRange: readonly [number, number];
  xTicks: number[];
  tTicks: number[];
  yTicks: number[];
  fsTicks: number[];
  f: (x: number) => number;
  fStar: (y: number) => number;
  contactX: (y: number) => number[];
  biconjugate?: boolean;
}

const TAP = { minHeight: 44 };
const SQRT2 = Math.SQRT2;
const DOUBLE_WELL_F = (x: number) => 0.25 * (x * x - 2) ** 2;

function solveDoubleWellX(y: number): number {
  if (Math.abs(y) < 1e-9) return SQRT2;
  const s = y > 0 ? 1 : -1;
  const ay = Math.abs(y);
  let x = Math.max(SQRT2 + 0.3, Math.cbrt(ay) + 0.8);
  for (let i = 0; i < 14; i++) {
    x = Math.max(SQRT2, x - (x * x * x - 2 * x - ay) / (3 * x * x - 2));
  }
  return s * x;
}

const CURVES: CurveSpec[] = [
  {
    id: "quad", tab: "Quadratic", fTex: "f(x) = \\tfrac{1}{2}x^2", fStarTex: "f^*(y) = \\tfrac{1}{2}y^2",
    xDom: [-2.4, 2.4], xRange: [-2.6, 2.6], tRange: [-2.6, 3.6], yRange: [-2.2, 2.2], fsRange: [-0.5, 3.0],
    xTicks: [-2, -1, 0, 1, 2], tTicks: [-2, -1, 0, 1, 2, 3], yTicks: [-2, -1, 0, 1, 2], fsTicks: [0, 1, 2, 3],
    f: (x) => 0.5 * x * x, fStar: (y) => 0.5 * y * y, contactX: (y) => [y],
  },
  {
    id: "entropy", tab: "Neg-Entropy", fTex: "f(x) = x\\ln x\\;(x\\ge 0)", fStarTex: "f^*(y) = e^{y-1}",
    xDom: [0.04, 3.0], xRange: [-0.45, 3.15], tRange: [-3.0, 3.6], yRange: [-2.0, 2.0], fsRange: [-0.4, 3.0],
    xTicks: [0, 1, 2, 3], tTicks: [-2, -1, 0, 1, 2, 3], yTicks: [-2, -1, 0, 1, 2], fsTicks: [0, 1, 2, 3],
    f: (x) => (x <= 1e-9 ? 0 : x * Math.log(x)), fStar: (y) => Math.exp(y - 1), contactX: (y) => [Math.exp(y - 1)],
  },
  {
    id: "abs", tab: "Abs Value", fTex: "f(x) = |x|", fStarTex: "f^*(y) = I_{[-1,1]}(y)",
    xDom: [-2.4, 2.4], xRange: [-2.6, 2.6], tRange: [-1.5, 3.3], yRange: [-2.2, 2.2], fsRange: [-0.5, 2.5],
    xTicks: [-2, -1, 0, 1, 2], tTicks: [-1, 0, 1, 2, 3], yTicks: [-2, -1, 0, 1, 2], fsTicks: [0, 1, 2],
    f: (x) => Math.abs(x),
    fStar: (y) => (Math.abs(y) <= 1 + 1e-9 ? 0 : Number.POSITIVE_INFINITY),
    contactX: (y) => (Math.abs(y) <= 1 + 1e-9 ? [0] : []),
  },
  {
    id: "double-well", tab: "Double-Well", fTex: "f(x) = \\tfrac{1}{4}(x^2-2)^2", fStarTex: "f^*(y) = yx^*(y) - f(x^*(y))",
    xDom: [-2.35, 2.35], xRange: [-2.55, 2.55], tRange: [-3.6, 3.6], yRange: [-2.0, 2.0], fsRange: [-0.4, 3.6],
    xTicks: [-2, -1, 0, 1, 2], tTicks: [-3, -2, -1, 0, 1, 2, 3], yTicks: [-2, -1, 0, 1, 2], fsTicks: [0, 1, 2, 3],
    f: DOUBLE_WELL_F,
    fStar: (y) => { const xs = solveDoubleWellX(y); return y * xs - DOUBLE_WELL_F(xs); },
    contactX: (y) => (Math.abs(y) < 0.03 ? [-SQRT2, SQRT2] : [solveDoubleWellX(y)]),
    biconjugate: true,
  },
];

export function CvxConjugateEpigraphLabWidget({ config }: WidgetProps) {
  const clipL = useId();
  const clipR = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<"x" | "y" | null>(null);

  const initId: CurveId =
    config?.defaultCurve === "entropy" || config?.defaultCurve === "abs" || config?.defaultCurve === "double-well"
      ? config.defaultCurve : "quad";

  const [curveId, setCurveId] = useState<CurveId>(initId);
  const [slopeY, setSlopeY] = useState<number>(0.8);
  const [probeX, setProbeX] = useState<number>(-0.7);

  const curve = CURVES.find((c) => c.id === curveId) ?? CURVES[0];
  const xClamped = clamp(probeX, curve.xDom[0], curve.xDom[1]);
  const yClamped = clamp(slopeY, curve.yRange[0], curve.yRange[1]);

  const leftPlot = useMemo(
    () => createPlot({
      width: 304, height: 266, padLeft: 44, padRight: 12, padTop: 32, padBottom: 38,
      xMin: curve.xRange[0], xMax: curve.xRange[1], yMin: curve.tRange[0], yMax: curve.tRange[1],
    }),
    [curve],
  );
  const rightPlot = useMemo(
    () => createPlot({
      width: 304, height: 266, padLeft: 44, padRight: 14, padTop: 32, padBottom: 38,
      xMin: curve.yRange[0], xMax: curve.yRange[1], yMin: curve.fsRange[0], yMax: curve.fsRange[1],
    }),
    [curve],
  );

  const fx = curve.f(xClamped);
  const fsY = curve.fStar(yClamped);
  const isFiniteConj = Number.isFinite(fsY);
  const contacts = useMemo(() => curve.contactX(yClamped), [curve, yClamped]);
  const supportAtX = isFiniteConj ? yClamped * xClamped - fsY : Number.NaN;
  const fyGap = isFiniteConj ? Math.max(0, fx + fsY - yClamped * xClamped) : Number.POSITIVE_INFINITY;
  const isExactSubgrad = isFiniteConj && fyGap < 0.015;
  const inNonconvexWell = curve.id === "double-well" && Math.abs(xClamped) < SQRT2 - 0.02;

  const curvePath = useMemo(() => {
    const start = curve.id === "entropy" ? 0.001 : curve.xRange[0];
    return samplePath(curve.f, start, curve.xRange[1], 160, leftPlot);
  }, [curve, leftPlot]);

  const epiPoly = useMemo(() => {
    const [start, end, topY] = [curve.id === "entropy" ? 0.001 : curve.xRange[0], curve.xRange[1], leftPlot.padTop];
    const pts: string[] = [`M${leftPlot.sx(start).toFixed(1)},${topY.toFixed(1)}`];
    for (let i = 0; i <= 120; i++) {
      const x = start + ((end - start) * i) / 120;
      const y = clamp(curve.f(x), curve.tRange[0] - 0.5, curve.tRange[1] + 0.5);
      pts.push(`L${leftPlot.sx(x).toFixed(1)},${leftPlot.sy(y).toFixed(1)}`);
    }
    pts.push(`L${leftPlot.sx(end).toFixed(1)},${topY.toFixed(1)} Z`);
    return pts.join(" ");
  }, [curve, leftPlot]);

  const conjPath = useMemo(
    () => curve.id === "abs"
      ? `M${rightPlot.sx(-1).toFixed(1)},${rightPlot.sy(0).toFixed(1)} L${rightPlot.sx(1).toFixed(1)},${rightPlot.sy(0).toFixed(1)}`
      : samplePath(curve.fStar, curve.yRange[0], curve.yRange[1], 140, rightPlot),
    [curve, rightPlot],
  );

  const biconjPath = useMemo(
    () => (curve.biconjugate ? `M${leftPlot.sx(-SQRT2).toFixed(1)},${leftPlot.sy(0).toFixed(1)} L${leftPlot.sx(SQRT2).toFixed(1)},${leftPlot.sy(0).toFixed(1)}` : ""),
    [curve, leftPlot],
  );

  const applyDrag = (e: ReactPointerEvent<SVGSVGElement>, target: "x" | "y") => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * 620;
    if (target === "x") setProbeX(clamp(Math.round(leftPlot.invX(svgX) * 20) / 20, curve.xDom[0], curve.xDom[1]));
    else setSlopeY(clamp(Math.round(rightPlot.invX(svgX - 316) * 20) / 20, curve.yRange[0], curve.yRange[1]));
  };

  const handleSelectCurve = (next: CurveSpec) => {
    setCurveId(next.id);
    setProbeX((prev) => clamp(prev, next.xDom[0], next.xDom[1]));
    setSlopeY((prev) => clamp(prev, next.id === "abs" ? -1.6 : next.yRange[0], next.id === "abs" ? 1.6 : next.yRange[1]));
  };

  const snapToContact = () => {
    if (contacts.length === 0) return;
    const nearest = contacts.reduce((best, c) => (Math.abs(c - xClamped) < Math.abs(best - xClamped) ? c : best), contacts[0]);
    setProbeX(clamp(Math.round(nearest * 20) / 20, curve.xDom[0], curve.xDom[1]));
  };

  const [supX0, supX1] = curve.xRange;
  const supY0 = isFiniteConj ? yClamped * supX0 - fsY : yClamped * supX0;
  const supY1 = isFiniteConj ? yClamped * supX1 - fsY : yClamped * supX1;
  const interceptLbl = fsY < 1e-4 ? "0.00" : `−${fmtNum(fsY, 2)}`;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Function family">
        {CURVES.map((c) => (
          <button key={c.id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={c.id === curve.id} onClick={() => handleSelectCurve(c)}>
            {c.tab}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Supporting slope <CourseMath tex="y" /></span>
            <span className="cw-control-val cw-contrast">{fmtNum(yClamped, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={curve.yRange[0]} max={curve.yRange[1]} step={0.05} value={yClamped} aria-label="Supporting slope y" onChange={(e) => setSlopeY(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Probe point <CourseMath tex="x" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(xClamped, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={curve.xDom[0]} max={curve.xDom[1]} step={0.05} value={xClamped} aria-label="Primal probe x" onChange={(e) => setProbeX(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head"><span className="cw-control-label">Quick align</span></div>
          <div className="cw-row">
            <button type="button" className="cw-btn" style={TAP} disabled={contacts.length === 0} onClick={snapToContact}>Snap x = x*(y)</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setSlopeY(0)}>y = 0</button>
          </div>
        </div>
      </div>

      <div className="cw-stage cw-stage-interactive">
        <svg
          ref={svgRef}
          viewBox="0 0 620 266"
          className="cw-svg"
          style={{ touchAction: "none" }}
          role="img"
          aria-label="Primal epigraph with supporting line and live Fenchel conjugate plot"
          onPointerDown={(e) => {
            const rect = svgRef.current?.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const target: "x" | "y" = ((e.clientX - rect.left) / rect.width) * 620 < 310 ? "x" : "y";
            dragRef.current = target;
            e.currentTarget.setPointerCapture(e.pointerId);
            applyDrag(e, target);
          }}
          onPointerMove={(e) => { if (dragRef.current) applyDrag(e, dragRef.current); }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          <defs>
            <clipPath id={clipL}><rect x={leftPlot.padLeft} y={leftPlot.padTop} width={leftPlot.plotW} height={leftPlot.plotH} /></clipPath>
            <clipPath id={clipR}><rect x={rightPlot.padLeft} y={rightPlot.padTop} width={rightPlot.plotW} height={rightPlot.plotH} /></clipPath>
          </defs>

          <g>
            <text x={leftPlot.padLeft} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Epigraph epi(f) · drag x</text>
            <text x={leftPlot.padLeft + leftPlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>— f</tspan>
              <tspan style={{ fill: "var(--cw-contrast)" }}>{"  — yx−f*(y)"}</tspan>
            </text>
            <PlotGridAndAxes plot={leftPlot} xTicks={curve.xTicks} yTicks={curve.tTicks} xAxisLabel="x" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={12} />
            <g clipPath={`url(#${clipL})`}>
              <path d={epiPoly} fill="var(--cw-accent-soft)" />
              {biconjPath && <path d={biconjPath} fill="none" stroke="var(--cw-positive)" strokeWidth={2} strokeDasharray="5 3" />}
              <path d={curvePath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
              <line x1={leftPlot.sx(supX0)} y1={leftPlot.sy(supY0)} x2={leftPlot.sx(supX1)} y2={leftPlot.sy(supY1)} stroke={isFiniteConj ? "var(--cw-contrast)" : "var(--cw-negative)"} strokeWidth={2} strokeDasharray={isFiniteConj ? undefined : "5 4"} />
              {isFiniteConj && (
                <>
                  <line x1={leftPlot.sx(xClamped)} x2={leftPlot.sx(xClamped)} y1={leftPlot.sy(supportAtX)} y2={leftPlot.sy(fx)} stroke={isExactSubgrad ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={2.2} strokeDasharray="4 2" />
                  <circle cx={leftPlot.sx(0)} cy={leftPlot.sy(-fsY)} r={4.5} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={2} />
                  {contacts.map((cx, i) => <circle key={i} cx={leftPlot.sx(cx)} cy={leftPlot.sy(curve.f(cx))} r={6.5} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} />)}
                  <circle cx={leftPlot.sx(xClamped)} cy={leftPlot.sy(supportAtX)} r={3.5} fill="var(--cw-contrast)" />
                </>
              )}
              <circle cx={leftPlot.sx(xClamped)} cy={leftPlot.sy(fx)} r={5.2} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.6} />
            </g>
            {isFiniteConj ? (
              <g>
                <rect x={leftPlot.padLeft + 6} y={leftPlot.padTop + leftPlot.plotH - 24} width={118} height={19} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
                <text x={leftPlot.padLeft + 65} y={leftPlot.padTop + leftPlot.plotH - 11} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: "var(--cw-contrast)" }}>
                  intercept = {interceptLbl}
                </text>
              </g>
            ) : (
              <g>
                <rect x={leftPlot.padLeft + 6} y={leftPlot.padTop + 6} width={136} height={20} rx={4} fill="var(--card)" stroke="var(--cw-negative)" />
                <text x={leftPlot.padLeft + 74} y={leftPlot.padTop + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: "var(--cw-negative)" }}>
                  No support: f*(y) = +∞
                </text>
              </g>
            )}
          </g>

          <g transform="translate(316, 0)">
            <text x={rightPlot.padLeft} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>Conjugate f*(y) · drag y</text>
            <text x={rightPlot.padLeft + rightPlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--cw-contrast)" }}>
              {curve.id === "abs" ? "dom f* = [−1, 1]" : "sup (yx − f(x))"}
            </text>
            <PlotGridAndAxes plot={rightPlot} xTicks={curve.yTicks} yTicks={curve.fsTicks} xAxisLabel="slope y" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={12} />
            <g clipPath={`url(#${clipR})`}>
              {curve.id === "abs" && (
                <>
                  <rect x={rightPlot.sx(-2.2)} y={rightPlot.padTop} width={rightPlot.sx(-1) - rightPlot.sx(-2.2)} height={rightPlot.plotH} fill="color-mix(in oklab, var(--cw-negative) 12%, transparent)" />
                  <rect x={rightPlot.sx(1)} y={rightPlot.padTop} width={rightPlot.sx(2.2) - rightPlot.sx(1)} height={rightPlot.plotH} fill="color-mix(in oklab, var(--cw-negative) 12%, transparent)" />
                  <line x1={rightPlot.sx(-1)} x2={rightPlot.sx(-1)} y1={rightPlot.padTop} y2={rightPlot.padTop + rightPlot.plotH} stroke="var(--cw-negative)" strokeDasharray="4 3" />
                  <line x1={rightPlot.sx(1)} x2={rightPlot.sx(1)} y1={rightPlot.padTop} y2={rightPlot.padTop + rightPlot.plotH} stroke="var(--cw-negative)" strokeDasharray="4 3" />
                </>
              )}
              <path d={conjPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.5} />
              <line x1={rightPlot.sx(yClamped)} x2={rightPlot.sx(yClamped)} y1={rightPlot.padTop} y2={rightPlot.padTop + rightPlot.plotH} stroke="var(--cw-contrast)" strokeWidth={1.2} strokeDasharray="3 3" opacity={0.7} />
              {isFiniteConj && <circle cx={rightPlot.sx(yClamped)} cy={rightPlot.sy(fsY)} r={5.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />}
            </g>
            <rect x={rightPlot.padLeft + rightPlot.plotW - 108} y={rightPlot.padTop + 6} width={102} height={20} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
            <text x={rightPlot.padLeft + rightPlot.plotW - 57} y={rightPlot.padTop + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: isFiniteConj ? "var(--cw-contrast)" : "var(--cw-negative)" }}>
              f*({fmtNum(yClamped, 1)}) = {isFiniteConj ? fmtNum(fsY, 2) : "+∞"}
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Primal &amp; conjugate pair</span>
          <span className="cw-metric-v"><CourseMath tex={curve.fTex} /></span>
          <span className="cw-metric-k"><CourseMath tex={curve.fStarTex} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Conjugate value <CourseMath tex="f^*(y)" /></span>
          <span className={`cw-metric-v ${isFiniteConj ? "cw-contrast" : "cw-negative"}`}>{isFiniteConj ? fmtNum(fsY, 3) : "+∞"}</span>
          <span className="cw-metric-k">{contacts.length > 0 ? `Contact x* = ${contacts.map((v) => fmtNum(v, 2)).join(", ")}` : "Unbounded supremum"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Fenchel-Young gap <CourseMath tex="f(x)+f^*(y)-xy" /></span>
          <span className={`cw-metric-v ${isExactSubgrad ? "cw-positive" : "cw-negative"}`}>{isFiniteConj ? fmtNum(fyGap, 3) : "+∞"}</span>
          <span className="cw-metric-k">Always ≥ 0; vertical segment at x</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Subgradient certificate</span>
          <span className={`cw-metric-v ${isExactSubgrad ? "cw-positive" : ""}`}>
            {!isFiniteConj ? "Outside dom f*" : isExactSubgrad ? "y ∈ ∂f(x) (Tight)" : inNonconvexWell ? "f(x) > f**(x)" : "Strict gap > 0"}
          </span>
          <span className="cw-metric-k">{inNonconvexWell ? "Nonconvex hump: no supporting line touches" : "Zero gap ⇔ y ∈ ∂f(x)"}</span>
        </div>
      </div>

      <p className="cw-note">
        For any slope <CourseMath tex="y" />, the supporting line <CourseMath tex="L_y(x) = yx - f^*(y)" /> lies below{" "}
        <CourseMath tex="\operatorname{epi}(f)" /> and hits the vertical axis at <CourseMath tex="-f^*(y)" />. On{" "}
        <strong>Double-Well</strong>, the dashed green bridge traces <CourseMath tex="f^{**}(x)" />, revealing the irreducible nonconvex gap.
      </p>
    </div>
  );
}
