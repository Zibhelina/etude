import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

type CycleMode = "engine" | "fridge" | "heatpump";

const TAP = { minHeight: 44 };
const R_GAS = 8.3145; // J / (mol K)
const GAMMA = 5 / 3; // Monatomic ideal gas
const V1 = 1.0; // L (1e-3 m^3)

const PRESETS = [
  { label: "Steam (600/300 K)", th: 600, tc: 300, r: 2.2, mode: "engine" as CycleMode },
  { label: "Turbine (760/300 K)", th: 760, tc: 300, r: 2.6, mode: "engine" as CycleMode },
  { label: "AC / Pump (310/270 K)", th: 310, tc: 270, r: 2.0, mode: "fridge" as CycleMode },
] as const;

function arrowPolygon(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const tipX = x2;
  const tipY = y2;
  const bx = tipX - ux * 8.5;
  const by = tipY - uy * 8.5;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(bx + px * 4).toFixed(1)},${(by + py * 4).toFixed(1)} ${(bx - px * 4).toFixed(1)},${(by - py * 4).toFixed(1)}`;
}

export function ThCarnotEngineLabWidget({ config }: WidgetProps) {
  const clipPv = useId();
  const clipTs = useId();

  const [mode, setMode] = useState<CycleMode>("engine");
  const [th, setTh] = useState(typeof config?.defaultTh === "number" ? clamp(Math.round(config.defaultTh), 300, 800) : 600);
  const [tc, setTc] = useState(typeof config?.defaultTc === "number" ? clamp(Math.round(config.defaultTc), 200, 500) : 300);
  const [rIso, setRIso] = useState(typeof config?.defaultRatio === "number" ? clamp(config.defaultRatio, 1.4, 3.2) : 2.2);

  const handleThChange = (val: number) => {
    setTh(val);
    if (tc > val - 20) setTc(clamp(val - 20, 200, 500));
  };
  const handleTcChange = (val: number) => {
    setTc(val);
    if (th < val + 20) setTh(clamp(val + 20, 300, 800));
  };

  const state = useMemo(() => {
    const adFactor = Math.pow(th / tc, 1 / (GAMMA - 1));
    const v1 = V1;
    const v2 = V1 * rIso;
    const v4 = V1 * adFactor;
    const v3 = v2 * adFactor;
    // P in MPa for 1 mol at V in L: P[kPa] = R*T/V => P[MPa] = R*T/(1000*V)
    const p1 = (R_GAS * th) / (1000 * v1);
    const p2 = (R_GAS * th) / (1000 * v2);
    const p3 = (R_GAS * tc) / (1000 * v3);
    const p4 = (R_GAS * tc) / (1000 * v4);
    const dS = R_GAS * Math.log(rIso); // J/K
    const qH = (th * dS) / 1000; // kJ
    const qC = (tc * dS) / 1000; // kJ
    const work = ((th - tc) * dS) / 1000; // kJ
    const eta = 1 - tc / th;
    const copR = tc / (th - tc);
    const copHp = th / (th - tc);
    return { v1, v2, v3, v4, p1, p2, p3, p4, dS, qH, qC, work, eta, copR, copHp };
  }, [th, tc, rIso]);

  const vMax = state.v3 <= 10.5 ? 12 : state.v3 <= 18.5 ? 20 : 30;
  const pvPlot = useMemo(
    () => createPlot({ width: 298, height: 236, padLeft: 44, padRight: 14, padTop: 28, padBottom: 40, xMin: 0, xMax: vMax, yMin: 0, yMax: 7.2 }),
    [vMax],
  );
  const tsPlot = useMemo(
    () => createPlot({ width: 298, height: 236, padLeft: 46, padRight: 14, padTop: 28, padBottom: 40, xMin: 0, xMax: 12, yMin: 0, yMax: 850 }),
    [],
  );

  const pvPaths = useMemo(() => {
    const { v1, v2, v3, v4, p2, p4 } = state;
    const steps = 40;
    const sampleSeg = (va: number, vb: number, pFn: (v: number) => number) => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= steps; i++) {
        const v = va + ((vb - va) * i) / steps;
        pts.push([pvPlot.sx(v), pvPlot.sy(pFn(v))]);
      }
      return pts;
    };
    const isoHot = sampleSeg(v1, v2, (v) => (R_GAS * th) / (1000 * v));
    const adExp = sampleSeg(v2, v3, (v) => p2 * Math.pow(v2 / v, GAMMA));
    const isoCold = sampleSeg(v3, v4, (v) => (R_GAS * tc) / (1000 * v));
    const adComp = sampleSeg(v4, v1, (v) => p4 * Math.pow(v4 / v, GAMMA));
    const toD = (pts: Array<[number, number]>) =>
      pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const allPts = [...isoHot, ...adExp.slice(1), ...isoCold.slice(1), ...adComp.slice(1)];
    const fillD = `${toD(allPts)} Z`;
    const midArrow = (pts: Array<[number, number]>, reverse: boolean) => {
      const m = Math.floor(pts.length / 2);
      const a = reverse ? pts[m + 2] : pts[m - 2];
      const b = reverse ? pts[m - 2] : pts[m + 2];
      return arrowPolygon(a[0], a[1], b[0], b[1]);
    };
    const rev = mode !== "engine";
    return {
      fillD,
      hotD: toD(isoHot),
      coldD: toD(isoCold),
      adExpD: toD(adExp),
      adCompD: toD(adComp),
      arrows: [
        { pts: midArrow(isoHot, rev), fill: "var(--cw-contrast)" },
        { pts: midArrow(adExp, rev), fill: "var(--foreground)" },
        { pts: midArrow(isoCold, rev), fill: "var(--cw-accent)" },
        { pts: midArrow(adComp, rev), fill: "var(--foreground)" },
      ],
    };
  }, [state, th, tc, pvPlot, mode]);

  const s1 = 1.2;
  const s2 = s1 + state.dS;
  const tsLeft = tsPlot.sx(s1);
  const tsRight = tsPlot.sx(s2);
  const tsTop = tsPlot.sy(th);
  const tsBot = tsPlot.sy(tc);
  const tsMidX = 0.5 * (tsLeft + tsRight);
  const tsMidY = 0.5 * (tsTop + tsBot);
  const isEngine = mode === "engine";

  const vTicks = vMax === 12 ? [0, 3, 6, 9, 12] : vMax === 20 ? [0, 5, 10, 15, 20] : [0, 10, 20, 30];

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Thermodynamic cycle mode">
          {(
            [
              ["engine", "Engine"],
              ["fridge", "Fridge"],
              ["heatpump", "Heat Pump"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="cw-tab"
              style={TAP}
              aria-selected={mode === id}
              onClick={() => setMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="cw-row" role="group" aria-label="Carnot presets">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="cw-btn"
              style={TAP}
              aria-pressed={th === p.th && tc === p.tc && Math.abs(rIso - p.r) < 0.05}
              onClick={() => { setTh(p.th); setTc(p.tc); setRIso(p.r); setMode(p.mode); }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Hot reservoir <CourseMath tex="T_h" /></span>
            <span className="cw-control-val cw-contrast">{th} K</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={300} max={800} step={5} value={th} aria-label="Hot reservoir temperature Th" onChange={(e) => handleThChange(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Cold reservoir <CourseMath tex="T_c" /></span>
            <span className="cw-control-val cw-accent">{tc} K</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={200} max={500} step={5} value={tc} aria-label="Cold reservoir temperature Tc" onChange={(e) => handleTcChange(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Isothermal ratio <CourseMath tex="V_2 / V_1" /></span>
            <span className="cw-control-val">{fmtNum(rIso, 2)}×</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={1.4} max={3.2} step={0.05} value={rIso} aria-label="Isothermal expansion ratio" onChange={(e) => setRIso(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 620 242" className="cw-svg" role="img" aria-label="Carnot cycle P-V diagram and T-S rectangle side by side">
          <defs>
            <clipPath id={clipPv}><rect x={pvPlot.padLeft} y={pvPlot.padTop} width={pvPlot.plotW} height={pvPlot.plotH} /></clipPath>
            <clipPath id={clipTs}><rect x={tsPlot.padLeft} y={tsPlot.padTop} width={tsPlot.plotW} height={tsPlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={pvPlot} xTicks={vTicks} yTicks={[0, 2, 4, 6]} xAxisLabel="Volume V (L)" xAxisLabelAlign="center" yAxisLabel="P (MPa)" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${clipPv})`}>
              <path d={pvPaths.fillD} fill={isEngine ? "var(--cw-accent-fill)" : "var(--cw-contrast-soft)"} />
              <path d={pvPaths.hotD} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.5} />
              <path d={pvPaths.coldD} fill="none" stroke="var(--cw-accent)" strokeWidth={2.5} />
              <path d={pvPaths.adExpD} fill="none" stroke="var(--foreground)" strokeWidth={1.9} strokeDasharray="5 3" />
              <path d={pvPaths.adCompD} fill="none" stroke="var(--foreground)" strokeWidth={1.9} strokeDasharray="5 3" />
              {pvPaths.arrows.map((a, i) => <polygon key={i} points={a.pts} fill={a.fill} />)}
              {[
                { v: state.v1, p: state.p1, n: "1", dx: 6, dy: -6 },
                { v: state.v2, p: state.p2, n: "2", dx: 7, dy: -5 },
                { v: state.v3, p: state.p3, n: "3", dx: 5, dy: -6 },
                { v: state.v4, p: state.p4, n: "4", dx: -11, dy: 12 },
              ].map((pt) => (
                <g key={pt.n}>
                  <circle cx={pvPlot.sx(pt.v)} cy={pvPlot.sy(pt.p)} r={3.6} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.6} />
                  <text x={pvPlot.sx(pt.v) + pt.dx} y={pvPlot.sy(pt.p) + pt.dy} className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: "var(--foreground)" }}>{pt.n}</text>
                </g>
              ))}
            </g>
            <text x={pvPlot.padLeft + pvPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fill: "var(--muted-foreground)" }}>
              P–V ({isEngine ? "CW Engine" : "CCW Reverse"} · γ = 5/3)
            </text>
          </g>

          <g transform="translate(318, 0)">
            <PlotGridAndAxes plot={tsPlot} xTicks={[0, 3, 6, 9, 12]} yTicks={[0, 200, 400, 600, 800]} xAxisLabel="Entropy S − S₀ (J/K)" xAxisLabelAlign="center" yAxisLabel="T (K)" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${clipTs})`}>
              <rect x={tsLeft} y={tsBot} width={tsRight - tsLeft} height={tsPlot.sy(0) - tsBot} fill="var(--cw-accent-soft)" />
              <rect x={tsLeft} y={tsTop} width={tsRight - tsLeft} height={tsBot - tsTop} fill={isEngine ? "var(--cw-contrast-soft)" : "var(--cw-accent-fill)"} />
              <line x1={tsLeft} y1={tsTop} x2={tsRight} y2={tsTop} stroke="var(--cw-contrast)" strokeWidth={2.6} />
              <line x1={tsLeft} y1={tsBot} x2={tsRight} y2={tsBot} stroke="var(--cw-accent)" strokeWidth={2.6} />
              <line x1={tsLeft} y1={tsTop} x2={tsLeft} y2={tsBot} stroke="var(--foreground)" strokeWidth={1.8} strokeDasharray="5 3" />
              <line x1={tsRight} y1={tsTop} x2={tsRight} y2={tsBot} stroke="var(--foreground)" strokeWidth={1.8} strokeDasharray="5 3" />
              <polygon points={isEngine ? arrowPolygon(tsMidX - 6, tsTop, tsMidX + 6, tsTop) : arrowPolygon(tsMidX + 6, tsTop, tsMidX - 6, tsTop)} fill="var(--cw-contrast)" />
              <polygon points={isEngine ? arrowPolygon(tsMidX + 6, tsBot, tsMidX - 6, tsBot) : arrowPolygon(tsMidX - 6, tsBot, tsMidX + 6, tsBot)} fill="var(--cw-accent)" />
              {tsBot - tsTop > 22 && (
                <text x={tsMidX} y={tsMidY + 4} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--foreground)" }}>
                  |W| = {fmtNum(state.work, 2)} kJ
                </text>
              )}
              {tsPlot.sy(0) - tsBot > 24 && (
                <text x={tsMidX} y={0.5 * (tsBot + tsPlot.sy(0)) + 4} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--cw-accent)" }}>
                  |Qc| = {fmtNum(state.qC, 2)} kJ
                </text>
              )}
            </g>
            <text x={tsPlot.padLeft + tsPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fill: "var(--muted-foreground)" }}>
              T–S Area = |W| = (Th − Tc)ΔS
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">
            {mode === "engine" ? "Carnot Efficiency" : mode === "fridge" ? "Refrigerator COP" : "Heat Pump COP"}
          </span>
          <span className="cw-metric-v cw-positive">
            {mode === "engine" && <CourseMath tex={`\\eta = ${(state.eta * 100).toFixed(1)}\\%`} />}
            {mode === "fridge" && <CourseMath tex={`\\text{COP}_R = ${fmtNum(state.copR, 2)}`} />}
            {mode === "heatpump" && <CourseMath tex={`\\text{COP}_{HP} = ${fmtNum(state.copHp, 2)}`} />}
          </span>
          <span className="cw-metric-k">
            {mode === "engine" && <CourseMath tex="1 - T_c / T_h" />}
            {mode === "fridge" && <CourseMath tex="T_c / (T_h - T_c)" />}
            {mode === "heatpump" && <CourseMath tex="T_h / (T_h - T_c)" />}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{isEngine ? "Heat Absorbed |Qh|" : "Heat Delivered |Qh|"}</span>
          <span className="cw-metric-v cw-contrast">{fmtNum(state.qH, 2)} kJ/mol</span>
          <span className="cw-metric-k"><CourseMath tex={`\\Delta S = ${fmtNum(state.dS, 2)}\\,\\text{J/K}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{isEngine ? "Heat Rejected |Qc|" : "Heat Extracted |Qc|"}</span>
          <span className="cw-metric-v cw-accent">{fmtNum(state.qC, 2)} kJ/mol</span>
          <span className="cw-metric-k"><CourseMath tex={`|Q_c|/|Q_h| = ${fmtNum(tc / th, 3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{isEngine ? "Net Work Out |W|" : "Work Required |W|"}</span>
          <span className="cw-metric-v">{fmtNum(state.work, 2)} kJ/mol</span>
          <span className="cw-metric-k">Total <CourseMath tex="\Delta S_{\text{univ}} = 0" /></span>
        </div>
      </div>

      <p className="cw-note">
        Notice the inverse design trade-off: a <strong>Heat Engine</strong> wants a wide gap{" "}
        <CourseMath tex="T_h - T_c" /> to boost <CourseMath tex="\eta = 1 - T_c/T_h" />, whereas a{" "}
        <strong>Fridge</strong> or <strong>Heat Pump</strong> thrives on a narrow gap where{" "}
        <CourseMath tex="\text{COP}_{HP} = \text{COP}_R + 1" /> climbs far above <CourseMath tex="1" />.
      </p>
    </div>
  );
}
