import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

type SystemKind = "two-level" | "harmonic" | "rotor";

interface LevelBar {
  tag: string;
  energy: number;
  deg: number;
  prob: number;
}

interface ThermoPoint {
  z: number;
  meanE: number;
  cv: number;
  sigmaE: number;
  levels: LevelBar[];
  tailProb: number;
}

const TAP = { minHeight: 44 };
const TAU_MIN = 0.08;
const TAU_MAX = 4.0;

const TEMP_PRESETS = [
  { label: "Frozen (0.20)", tau: 0.2 },
  { label: "Schottky (0.42)", tau: 0.42 },
  { label: "Warm (1.20)", tau: 1.2 },
  { label: "Classical (3.50)", tau: 3.5 },
] as const;

function evalSystem(kind: SystemKind, tau: number): ThermoPoint {
  const t = Math.max(1e-4, tau);
  const invT = 1 / t;

  if (kind === "two-level") {
    const em = invT > 500 ? 0 : Math.exp(-invT);
    const z = 1 + em;
    const p0 = 1 / z;
    const p1 = em / z;
    const varE = p1 * (1 - p1);
    return {
      z,
      meanE: p1,
      cv: invT > 500 ? 0 : invT * invT * varE,
      sigmaE: Math.sqrt(Math.max(0, varE)),
      levels: [
        { tag: "n = 0", energy: 0, deg: 1, prob: p0 },
        { tag: "n = 1", energy: 1, deg: 1, prob: p1 },
      ],
      tailProb: 0,
    };
  }

  if (kind === "harmonic") {
    const em = invT > 500 ? 0 : Math.exp(-invT);
    const oneMinus = Math.max(1e-12, 1 - em);
    const z = 1 / oneMinus;
    const meanE = em / oneMinus;
    const varE = em / (oneMinus * oneMinus);
    const cv = invT > 500 ? 0 : invT * invT * varE;
    const levels: LevelBar[] = [];
    let shown = 0;
    for (let n = 0; n < 7; n++) {
      const p = n * invT > 500 ? 0 : oneMinus * Math.exp(-n * invT);
      shown += p;
      levels.push({ tag: `n = ${n}`, energy: n, deg: 1, prob: p });
    }
    return { z, meanE, cv, sigmaE: Math.sqrt(Math.max(0, varE)), levels, tailProb: Math.max(0, 1 - shown) };
  }

  // Rigid rotor: E_j = j(j+1), degeneracy g_j = 2j + 1
  let z = 0;
  let sumE = 0;
  let sumE2 = 0;
  const rawW: number[] = [];
  for (let j = 0; j <= 64; j++) {
    const e = j * (j + 1);
    const arg = e * invT;
    const w = arg > 700 ? 0 : (2 * j + 1) * Math.exp(-arg);
    if (j < 7) rawW.push(w);
    z += w;
    sumE += e * w;
    sumE2 += e * e * w;
    if (j > 8 && w < 1e-16 * z) break;
  }
  const safeZ = Math.max(1e-12, z);
  const meanE = sumE / safeZ;
  const varE = Math.max(0, sumE2 / safeZ - meanE * meanE);
  let shown = 0;
  const levels: LevelBar[] = rawW.map((w, j) => {
    const p = w / safeZ;
    shown += p;
    return { tag: `j = ${j}`, energy: j * (j + 1), deg: 2 * j + 1, prob: p };
  });
  return { z: safeZ, meanE, cv: varE / (t * t), sigmaE: Math.sqrt(varE), levels, tailProb: Math.max(0, 1 - shown) };
}

export function ThBoltzmannPartitionLabWidget({ config }: WidgetProps) {
  const clipCv = useId();
  const clipE = useId();
  const curvesSvgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef(false);

  const [kind, setKind] = useState<SystemKind>("two-level");
  const [tau, setTau] = useState(
    typeof config?.defaultTau === "number" ? clamp(config.defaultTau, TAU_MIN, TAU_MAX) : 0.42,
  );

  const cur = useMemo(() => evalSystem(kind, tau), [kind, tau]);

  const cvPlot = useMemo(
    () =>
      createPlot({
        width: 298, height: 214, padLeft: 46, padRight: 14, padTop: 28, padBottom: 38,
        xMin: 0, xMax: TAU_MAX, yMin: 0, yMax: kind === "two-level" ? 0.54 : 1.24,
      }),
    [kind],
  );
  const ePlot = useMemo(
    () =>
      createPlot({
        width: 298, height: 214, padLeft: 46, padRight: 14, padTop: 28, padBottom: 38,
        xMin: 0, xMax: TAU_MAX, yMin: 0, yMax: kind === "two-level" ? 0.6 : 4.2,
      }),
    [kind],
  );

  const cvPath = useMemo(() => samplePath((x) => evalSystem(kind, x).cv, 0.04, TAU_MAX, 160, cvPlot), [kind, cvPlot]);
  const ePath = useMemo(() => samplePath((x) => evalSystem(kind, x).meanE, 0.04, TAU_MAX, 160, ePlot), [kind, ePlot]);

  const updateTauFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = curvesSvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * 620;
    const localX = svgX > 310 ? svgX - 318 : svgX;
    const nextTau = cvPlot.invX(localX);
    setTau(clamp(Math.round(nextTau * 50) / 50, TAU_MIN, TAU_MAX));
  };

  const regimeText =
    kind === "two-level"
      ? tau < 0.22
        ? "Quantum Freeze-Out"
        : tau <= 0.72
          ? "Schottky Peak Zone"
          : "Saturated (P₀ ≈ P₁)"
      : tau < 0.35
        ? "Quantum Freeze-Out"
        : tau < 1.5
          ? "Activation Ramp"
          : "Classical Equipartition";

  const cvTicks = kind === "two-level" ? [0, 0.2, 0.4] : [0, 0.5, 1.0];
  const eTicks = kind === "two-level" ? [0, 0.25, 0.5] : [0, 1, 2, 3, 4];
  const rowCount = cur.levels.length;
  const barTop = rowCount === 2 ? 56 : 32;
  const rowGap = rowCount === 2 ? 46 : 21;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Quantum energy ladder model">
          {(
            [
              ["two-level", "Two-Level"],
              ["harmonic", "Harmonic"],
              ["rotor", "Rigid Rotor"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={kind === id} onClick={() => setKind(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="cw-row" role="group" aria-label="Temperature presets">
          {TEMP_PRESETS.map((p) => (
            <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={Math.abs(tau - p.tau) < 0.025} onClick={() => setTau(p.tau)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Dimensionless temperature <CourseMath tex="\tau = k_B T / \varepsilon" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(tau, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={TAU_MIN} max={TAU_MAX} step={0.02} value={tau} aria-label="Dimensionless temperature k B T over epsilon" onChange={(e) => setTau(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Active spectrum</span>
            <span className="cw-control-val">
              {kind === "two-level" && <CourseMath tex="E \in \{0, \varepsilon\},\; g = 1" />}
              {kind === "harmonic" && <CourseMath tex="E_n = n\varepsilon,\; g_n = 1" />}
              {kind === "rotor" && <CourseMath tex="E_j = j(j+1)\varepsilon,\; g_j = 2j+1" />}
            </span>
          </div>
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox="0 0 620 186" className="cw-svg" role="img" aria-label="Boltzmann occupancy probabilities across quantum energy levels">
          <text x={18} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>
            Boltzmann Level Populations P(E) at kBT/ε = {fmtNum(tau, 2)}
          </text>
          <text x={602} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fill: "var(--muted-foreground)" }}>
            {cur.tailProb > 0.005 ? `Higher levels: ${(cur.tailProb * 100).toFixed(1)}%` : "All populated states shown"}
          </text>
          {cur.levels.map((lv, idx) => {
            const y = barTop + idx * rowGap;
            const barX = 166;
            const maxW = 368;
            const barW = Math.max(2, lv.prob * maxW);
            const barH = rowCount === 2 ? 24 : 14;
            return (
              <g key={lv.tag}>
                <text x={18} y={y + barH * 0.76} className="cw-svg-tick" style={{ fontSize: 11.5, fill: "var(--foreground)", fontWeight: 600 }}>{lv.tag}</text>
                <text x={156} y={y + barH * 0.76} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 11 }}>
                  {lv.energy}ε{lv.deg > 1 ? ` · g=${lv.deg}` : ""}
                </text>
                <rect x={barX} y={y} width={maxW} height={barH} fill="var(--cw-grid)" />
                <rect x={barX} y={y} width={barW} height={barH} fill={idx === 0 ? "var(--cw-accent)" : "var(--cw-contrast)"} />
                <text x={barX + maxW + 8} y={y + barH * 0.76} className="cw-svg-tick" style={{ fontSize: 11, fill: "var(--foreground)" }}>
                  {(lv.prob * 100).toFixed(1)}%
                </text>
              </g>
            );
          })}
        </svg>

        <div className="cw-stage-divider" />

        <svg
          ref={curvesSvgRef}
          viewBox="0 0 620 214"
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Heat capacity CV and mean energy versus temperature"
          onPointerDown={(e) => { dragRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateTauFromPointer(e); }}
          onPointerMove={(e) => { if (dragRef.current) updateTauFromPointer(e); }}
          onPointerUp={() => { dragRef.current = false; }}
          onPointerCancel={() => { dragRef.current = false; }}
        >
          <defs>
            <clipPath id={clipCv}><rect x={cvPlot.padLeft} y={cvPlot.padTop} width={cvPlot.plotW} height={cvPlot.plotH} /></clipPath>
            <clipPath id={clipE}><rect x={ePlot.padLeft} y={ePlot.padTop} width={ePlot.plotW} height={ePlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={cvPlot} xTicks={[0, 1, 2, 3, 4]} yTicks={cvTicks} xAxisLabel="kBT / ε (drag to sweep)" xAxisLabelAlign="center" yAxisLabel="CV / kB" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${clipCv})`}>
              {kind !== "two-level" && (
                <line x1={cvPlot.sx(0)} y1={cvPlot.sy(1)} x2={cvPlot.sx(TAU_MAX)} y2={cvPlot.sy(1)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 3" />
              )}
              {kind === "two-level" && (
                <line x1={cvPlot.sx(0.417)} y1={cvPlot.sy(0)} x2={cvPlot.sx(0.417)} y2={cvPlot.sy(0.439)} stroke="var(--cw-contrast)" strokeWidth={1.1} strokeDasharray="3 3" />
              )}
              <path d={cvPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} />
              <line x1={cvPlot.sx(tau)} x2={cvPlot.sx(tau)} y1={cvPlot.padTop} y2={cvPlot.sy(0)} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="2 2" />
              <circle cx={cvPlot.sx(tau)} cy={cvPlot.sy(cur.cv)} r={5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <text x={cvPlot.padLeft + cvPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fill: "var(--muted-foreground)" }}>
              {kind === "two-level" ? "Schottky peak ≈ 0.44 at τ = 0.42" : kind === "rotor" ? "Peak ≈ 1.10 → classical 1.0" : "Einstein curve → classical 1.0"}
            </text>
          </g>

          <g transform="translate(318, 0)">
            <PlotGridAndAxes plot={ePlot} xTicks={[0, 1, 2, 3, 4]} yTicks={eTicks} xAxisLabel="kBT / ε" xAxisLabelAlign="center" yAxisLabel="⟨E⟩ / ε" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${clipE})`}>
              {kind === "two-level" ? (
                <line x1={ePlot.sx(0)} y1={ePlot.sy(0.5)} x2={ePlot.sx(TAU_MAX)} y2={ePlot.sy(0.5)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 3" />
              ) : (
                <line x1={ePlot.sx(0)} y1={ePlot.sy(0)} x2={ePlot.sx(TAU_MAX)} y2={ePlot.sy(TAU_MAX)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 3" />
              )}
              <path d={ePath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.4} />
              <line x1={ePlot.sx(tau)} x2={ePlot.sx(tau)} y1={ePlot.padTop} y2={ePlot.sy(0)} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="2 2" />
              <circle cx={ePlot.sx(tau)} cy={ePlot.sy(cur.meanE)} r={5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <text x={ePlot.padLeft + ePlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fill: "var(--muted-foreground)" }}>
              {kind === "two-level" ? "Ceiling ⟨E⟩ → 0.5ε" : "Classical ⟨E⟩ → kBT"}
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Partition Function <CourseMath tex="Z(\tau)" /></span>
          <span className="cw-metric-v cw-accent">{fmtNum(cur.z, 3)}</span>
          <span className="cw-metric-k">Accessible states at <CourseMath tex={`\\beta\\varepsilon = ${fmtNum(1 / tau, 2)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Mean Energy <CourseMath tex="\langle E \rangle / \varepsilon" /></span>
          <span className="cw-metric-v cw-contrast">{fmtNum(cur.meanE, 3)}</span>
          <span className="cw-metric-k">Spread <CourseMath tex={`\\sigma_E/\\varepsilon = ${fmtNum(cur.sigmaE, 3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Heat Capacity <CourseMath tex="C_V / k_B" /></span>
          <span className="cw-metric-v cw-positive">{fmtNum(cur.cv, 3)}</span>
          <span className="cw-metric-k"><CourseMath tex="\text{Var}(E)/(k_B T)^2" /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Thermal Regime</span>
          <span className="cw-metric-v">{regimeText}</span>
          <span className="cw-metric-k">Ground <CourseMath tex={`P_0 = ${(cur.levels[0].prob * 100).toFixed(1)}\\%`} /></span>
        </div>
      </div>

      <p className="cw-note">
        Heat capacity measures energy fluctuations:{" "}
        <CourseMath tex="C_V / k_B = (\langle E^2 \rangle - \langle E \rangle^2)/(k_B T)^2" />. A bounded{" "}
        <strong>Two-Level</strong> system produces a <strong>Schottky peak</strong> then drops back to zero as both
        levels saturate, while unbounded <strong>Harmonic</strong> and <strong>Rigid Rotor</strong> ladders climb to
        classical equipartition (<CourseMath tex="C_V \to k_B" />).
      </p>
    </div>
  );
}
