import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type StressId = "baseline" | "injectA" | "injectC" | "compress" | "heat" | "cool";

interface StressPreset {
  id: StressId;
  label: string;
  addA: number;
  addC: number;
  volRel: number;
  tempK: number;
}

const R_SI = 8.3145; // J/(mol*K)
const T_REF = 298; // K
const KC_REF = 4.0;
const DELTA_H_J = -25000; // -25.0 kJ/mol (exothermic)
const INIT_A = 0.5;
const INIT_B = 0.5;
const INIT_C = 1.0;

const STRESS_PRESETS: StressPreset[] = [
  { id: "baseline", label: "Baseline (Eq.)", addA: 0, addC: 0, volRel: 1.0, tempK: 298 },
  { id: "injectA", label: "Inject [A]", addA: 0.8, addC: 0, volRel: 1.0, tempK: 298 },
  { id: "injectC", label: "Inject [C]", addA: 0, addC: 0.8, volRel: 1.0, tempK: 298 },
  { id: "compress", label: "Compress Volume", addA: 0, addC: 0, volRel: 0.5, tempK: 298 },
  { id: "heat", label: "Raise Temp", addA: 0, addC: 0, volRel: 1.0, tempK: 388 },
  { id: "cool", label: "Lower Temp", addA: 0, addC: 0, volRel: 1.0, tempK: 243 },
];

// van 't Hoff equilibrium constant K_c(T) for exothermic A + B ⇌ 2 C
function computeKc(tempK: number): number {
  return KC_REF * Math.exp((-DELTA_H_J / R_SI) * (1 / tempK - 1 / T_REF));
}

// Singularity-free exact physical root for (c0 + 2x)^2 = K_c (a0 - x)(b0 - x)
// Holds smoothly across K_c < 4, K_c = 4 (linear), and K_c > 4 without 0/0.
function solveIceExtent(a0: number, b0: number, c0: number, kc: number): number {
  const alpha = 4 - kc;
  const beta = 4 * c0 + kc * (a0 + b0);
  const gamma = c0 * c0 - kc * a0 * b0;
  const disc = Math.max(0, beta * beta - 4 * alpha * gamma);
  const x = (-2 * gamma) / (beta + Math.sqrt(disc));
  return Math.abs(x) < 1e-6 ? 0 : x;
}

function fmtSigned(v: number, digits = 2): string {
  const clean = Math.abs(v) < 0.0005 ? 0 : v;
  return `${clean > 0 ? "+" : clean < 0 ? "−" : ""}${Math.abs(clean).toFixed(digits)}`;
}

function fmtRatio(v: number): string {
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

const TH_NUM: CSSProperties = { textAlign: "right", padding: "6px 8px", fontWeight: 500 };
const TD_NUM: CSSProperties = { textAlign: "right", padding: "5px 8px" };
const LOG_TICKS = [0.1, 0.5, 1, 4, 10, 50, 100];

export function EquilibriumShiftLabWidget({ config }: WidgetProps) {
  const initStress = STRESS_PRESETS.find((p) => p.id === config?.defaultStress) ?? STRESS_PRESETS[0];
  const initT = typeof config?.defaultT === "number" ? clamp(config.defaultT, 230, 430) : initStress.tempK;

  const [addA, setAddA] = useState<number>(initStress.addA);
  const [addC, setAddC] = useState<number>(initStress.addC);
  const [volRel, setVolRel] = useState<number>(initStress.volRel);
  const [tempK, setTempK] = useState<number>(initT);

  const aCur = (INIT_A + addA) / volRel;
  const bCur = INIT_B / volRel;
  const cCur = (INIT_C + addC) / volRel;

  const kc = computeKc(tempK);
  const qVal = (cCur * cCur) / (aCur * bCur);
  const extent = solveIceExtent(aCur, bCur, cCur, kc);

  const aEq = aCur - extent;
  const bEq = bCur - extent;
  const cEq = cCur + 2 * extent;

  const shiftKind: "forward" | "eq" | "reverse" =
    Math.abs(extent) < 0.001 ? "eq" : qVal < kc ? "forward" : "reverse";
  const shiftLabel = shiftKind === "forward" ? "Forward →" : shiftKind === "reverse" ? "Reverse ←" : "At Equilibrium =";
  const shiftClass = shiftKind === "forward" ? "cw-accent" : shiftKind === "reverse" ? "cw-contrast" : "cw-positive";
  const shiftColorVar =
    shiftKind === "forward" ? "var(--cw-accent)" : shiftKind === "reverse" ? "var(--cw-contrast)" : "var(--cw-positive)";

  const applyPreset = (p: StressPreset) => {
    setAddA(p.addA);
    setAddC(p.addC);
    setVolRel(p.volRel);
    setTempK(p.tempK);
  };

  const isPresetActive = (p: StressPreset) =>
    Math.abs(addA - p.addA) < 0.01 &&
    Math.abs(addC - p.addC) < 0.01 &&
    Math.abs(volRel - p.volRel) < 0.01 &&
    Math.abs(tempK - p.tempK) < 1;

  const barChart = useMemo(() => {
    const maxVal = Math.max(INIT_C, aCur, bCur, cCur, aEq, bEq, cEq);
    const yMax = maxVal <= 2.2 ? 2.5 : maxVal <= 3.6 ? 4.0 : maxVal <= 5.4 ? 6.0 : 8.0;
    const yTicks =
      yMax === 2.5 ? [0, 0.5, 1, 1.5, 2, 2.5] : yMax === 4.0 ? [0, 1, 2, 3, 4] : yMax === 6.0 ? [0, 2, 4, 6] : [0, 2, 4, 6, 8];
    const sy = (c: number) => 36 + ((yMax - c) / yMax) * 148;
    return { padLeft: 44, plotW: 460, yTicks, sy };
  }, [aCur, bCur, cCur, aEq, bEq, cEq]);

  const speciesGroups = [
    { label: "[A]", init: INIT_A, cur: aCur, eq: aEq, cx: 122 },
    { label: "[B]", init: INIT_B, cur: bCur, eq: bEq, cx: 274 },
    { label: "[C]", init: INIT_C, cur: cCur, eq: cEq, cx: 426 },
  ];

  // Log10 gauge geometry for Q vs K_c (viewBox 0 0 520 124 for phone legibility)
  const trackL = 36;
  const trackR = 484;
  const trackY = 64;
  const mapLogX = (val: number) =>
    trackL + clamp((Math.log10(Math.max(val, 1e-4)) + 1.2) / 3.4, 0, 1) * (trackR - trackL);
  const xQ = mapLogX(qVal);
  const xK = mapLogX(kc);

  const pureVolumeStress =
    shiftKind === "eq" && Math.abs(volRel - 1) > 0.02 && addA < 0.01 && addC < 0.01 && Math.abs(tempK - 298) < 2;

  const explanation: ReactNode = pureVolumeStress ? (
    <>
      Because <CourseMath tex="\Delta n_{\text{gas}} = 2 - (1 + 1) = 0" />, changing volume scales every concentration
      equally, leaving <CourseMath tex="Q_c = K_c" /> unchanged — concentrations shift proportionally with zero net reaction.
    </>
  ) : shiftKind === "eq" ? (
    <>System sits at dynamic equilibrium (<CourseMath tex="Q_c = K_c" />): forward and reverse rates match.</>
  ) : shiftKind === "forward" ? (
    <>
      Since <CourseMath tex={`Q_c = ${fmtRatio(qVal)} < K_c = ${fmtRatio(kc)}`} />, the mixture shifts forward (
      <CourseMath tex="\mathrm{A + B \to 2C}" />) by <CourseMath tex={`x = +${extent.toFixed(3)}\\,\\mathrm{M}`} /> to
      rebuild equilibrium.
    </>
  ) : (
    <>
      Since <CourseMath tex={`Q_c = ${fmtRatio(qVal)} > K_c = ${fmtRatio(kc)}`} />, the mixture shifts reverse (
      <CourseMath tex="\mathrm{2C \to A + B}" />) by{" "}
      <CourseMath tex={`x = -${Math.abs(extent).toFixed(3)}\\,\\mathrm{M}`} /> to consume excess product or absorb heat.
    </>
  );

  const sliderSpecs = [
    { key: "A", label: "Inject", tex: "[\\mathrm{A}]", val: `+${addA.toFixed(2)} M`, min: 0, max: 1.5, step: 0.05, value: addA, aria: "Inject concentration of A", onChange: setAddA },
    { key: "C", label: "Inject", tex: "[\\mathrm{C}]", val: `+${addC.toFixed(2)} M`, min: 0, max: 1.5, step: 0.05, value: addC, aria: "Inject concentration of C", onChange: setAddC },
    { key: "V", label: "Volume", tex: "V / V_0", val: `${volRel.toFixed(2)}×`, min: 0.5, max: 2.0, step: 0.05, value: volRel, aria: "Relative container volume", onChange: setVolRel },
    { key: "T", label: "Temperature", tex: "T", val: `${tempK} K`, min: 230, max: 430, step: 5, value: tempK, aria: "Temperature in Kelvin", onChange: setTempK },
  ];

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <span style={{ fontSize: 15, fontWeight: 600 }}>
          <CourseMath tex="\mathrm{A}(g) + \mathrm{B}(g) \;\rightleftharpoons\; 2\,\mathrm{C}(g)" />
        </span>
        <span className="cw-metric-k">
          <CourseMath tex="\Delta H^\circ = -25.0\,\mathrm{kJ/mol}" /> (exothermic) ·{" "}
          <CourseMath tex="K_c(298\,\mathrm{K}) = 4.0" />
        </span>
      </div>

      <div className="cw-row" role="group" aria-label="Le Chatelier stress presets">
        {STRESS_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="cw-btn"
            aria-pressed={isPresetActive(p)}
            onClick={() => applyPreset(p)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        {sliderSpecs.map((s) => (
          <div key={s.key} className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                {s.label} <CourseMath tex={s.tex} />
              </span>
              <span className="cw-control-val">{s.val}</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              min={s.min}
              max={s.max}
              step={s.step}
              value={s.value}
              aria-label={s.aria}
              onChange={(e) => s.onChange(Number(e.target.value))}
            />
          </div>
        ))}
      </div>

      <div className="cw-stage cw-stage-stack">
        {/* (a) Proportional Concentration Bars: Initial -> Current -> New Eq. */}
        <svg viewBox="0 0 520 232" className="cw-svg" role="img" aria-label="Proportional concentration bars comparing initial, stressed current, and new equilibrium states">
          {barChart.yTicks.map((tick) => {
            const py = barChart.sy(tick);
            return (
              <g key={tick}>
                <line x1={barChart.padLeft} x2={barChart.padLeft + barChart.plotW} y1={py} y2={py} stroke={tick === 0 ? "var(--cw-axis)" : "var(--cw-grid)"} strokeWidth={tick === 0 ? 1.2 : 1} />
                <text x={barChart.padLeft - 8} y={py + 4} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 13 }}>{tick.toFixed(tick % 1 === 0 ? 0 : 1)}</text>
              </g>
            );
          })}

          <text x={barChart.padLeft} y={20} className="cw-svg-tag" style={{ fontSize: 13 }}>Concentration (M)</text>
          <g transform="translate(268, 9)">
            <rect x={0} y={2} width={10} height={10} fill="color-mix(in oklab, var(--foreground) 12%, transparent)" stroke="var(--cw-axis)" strokeWidth={1} />
            <text x={15} y={11} className="cw-svg-tag" style={{ fontSize: 12.5 }}>Initial</text>
            <rect x={70} y={2} width={10} height={10} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.2} />
            <text x={85} y={11} className="cw-svg-tag" style={{ fontSize: 12.5 }}>Current</text>
            <rect x={152} y={2} width={10} height={10} fill="var(--cw-accent-fill)" stroke="var(--cw-accent)" strokeWidth={1.4} />
            <text x={167} y={11} className="cw-svg-tag" style={{ fontSize: 12.5 }}>New Eq.</text>
          </g>

          {speciesGroups.map((sp) => {
            const barW = 36;
            const gap = 8;
            const xInit = sp.cx - barW * 1.5 - gap;
            const xCur = sp.cx - barW * 0.5;
            const xEq = sp.cx + barW * 0.5 + gap;
            const base = barChart.sy(0);
            const yInit = barChart.sy(sp.init);
            const yCur = barChart.sy(sp.cur);
            const yEq = barChart.sy(sp.eq);
            const delta = sp.eq - sp.cur;

            return (
              <g key={sp.label}>
                <rect x={xInit} y={yInit} width={barW} height={Math.max(1, base - yInit)} fill="color-mix(in oklab, var(--foreground) 11%, transparent)" stroke="var(--cw-axis)" strokeWidth={1} />
                <text x={xInit + barW / 2} y={yInit - 6} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 12.5 }}>{sp.init.toFixed(2)}</text>

                <rect x={xCur} y={yCur} width={barW} height={Math.max(1, base - yCur)} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.3} />
                <text x={xCur + barW / 2} y={yCur - 6} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontSize: 12.5 }}>{sp.cur.toFixed(2)}</text>

                <rect x={xEq} y={yEq} width={barW} height={Math.max(1, base - yEq)} fill="var(--cw-accent-fill)" stroke="var(--cw-accent)" strokeWidth={1.6} />
                <text x={xEq + barW / 2} y={yEq - 6} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600, fontSize: 12.5 }}>{sp.eq.toFixed(2)}</text>

                {Math.abs(delta) >= 0.015 && (
                  <line x1={xCur + barW} y1={yCur} x2={xEq} y2={yEq} stroke={shiftColorVar} strokeWidth={1.4} strokeDasharray="2 2" />
                )}

                <text x={sp.cx} y={base + 20} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 600, fontSize: 14.5 }}>{sp.label}</text>
                <text x={sp.cx} y={base + 36} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 12.5 }}>
                  {Math.abs(delta) < 0.005 ? "no shift" : `Δ ${fmtSigned(delta, 2)} M`}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="cw-stage-divider" />

        {/* (b) Log-Scale Q vs K_c Shift Indicator */}
        <svg viewBox="0 0 520 124" className="cw-svg" role="img" aria-label={`Logarithmic Q versus Kc indicator showing ${shiftLabel}`}>
          <text x={16} y={18} className="cw-svg-tag" style={{ fontSize: 13 }}>
            Log₁₀ scale: Q vs K<tspan dy="2.5" fontSize="10">c</tspan>
          </text>
          <text x={504} y={18} textAnchor="end" className="cw-svg-tag" style={{ fill: shiftColorVar, fontWeight: 600, fontSize: 13 }}>
            {shiftKind === "forward" ? "Q < K" : shiftKind === "reverse" ? "Q > K" : "Q = K"}
            <tspan dy="2.5" fontSize="10">c</tspan>
            <tspan dy="-2.5">
              {shiftKind === "forward" ? " · Forward → (toward 2 C)" : shiftKind === "reverse" ? " · Reverse ← (toward A + B)" : " · At Equilibrium ="}
            </tspan>
          </text>

          <line x1={trackL} x2={trackR} y1={trackY} y2={trackY} stroke="var(--cw-axis)" strokeWidth={2} />

          {Math.abs(xK - xQ) > 4 && (
            <g>
              <line x1={xQ} x2={xK} y1={trackY} y2={trackY} stroke={shiftColorVar} strokeWidth={4.5} strokeOpacity={0.45} />
              {xK > xQ ? (
                <polygon points={`${(xK - 5).toFixed(1)},${trackY} ${(xK - 13).toFixed(1)},${trackY - 5} ${(xK - 13).toFixed(1)},${trackY + 5}`} fill={shiftColorVar} />
              ) : (
                <polygon points={`${(xK + 5).toFixed(1)},${trackY} ${(xK + 13).toFixed(1)},${trackY - 5} ${(xK + 13).toFixed(1)},${trackY + 5}`} fill={shiftColorVar} />
              )}
            </g>
          )}

          {/* K_c marker (top band) */}
          <line x1={xK} x2={xK} y1={43} y2={trackY} stroke="var(--cw-accent)" strokeWidth={1.6} />
          <polygon points={`${xK},${trackY - 6} ${xK + 5.5},${trackY} ${xK},${trackY + 6} ${xK - 5.5},${trackY}`} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.2} />
          <text x={clamp(xK, trackL + 36, trackR - 36)} y={38} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 600, fontSize: 13 }}>
            K<tspan dy="2.5" fontSize="10">c</tspan><tspan dy="-2.5"> = {fmtRatio(kc)}</tspan>
          </text>

          {/* Q marker (lower band, clear of ruler) */}
          <line x1={xQ} x2={xQ} y1={trackY} y2={79} stroke={shiftColorVar} strokeWidth={1.6} />
          <circle cx={xQ} cy={trackY} r={5.2} fill={shiftColorVar} stroke="var(--card)" strokeWidth={1.4} />
          <text x={clamp(xQ, trackL + 34, trackR - 34)} y={94} textAnchor="middle" className="cw-svg-tag" style={{ fill: shiftColorVar, fontWeight: 600, fontSize: 13 }}>
            Q = {fmtRatio(qVal)}
          </text>

          <line x1={trackL} x2={trackR} y1={104} y2={104} stroke="var(--cw-hairline)" strokeWidth={1} />
          {LOG_TICKS.map((tv) => {
            const px = mapLogX(tv);
            return (
              <g key={tv}>
                <line x1={px} x2={px} y1={101} y2={106} stroke="var(--cw-axis)" strokeWidth={1.1} />
                <text x={px} y={119} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 12.5 }}>{tv}</text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Booktabs live ICE table */}
      <div style={{ width: "100%", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums", borderTop: "1.5px solid var(--cw-axis)", borderBottom: "1.5px solid var(--cw-axis)" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--cw-hairline)", color: "var(--muted-foreground)" }}>
              <th style={{ textAlign: "left", padding: "6px 8px 6px 0", fontWeight: 500 }}>ICE Stage</th>
              <th style={TH_NUM}><CourseMath tex="[\mathrm{A}]\,(\mathrm{M})" /></th>
              <th style={TH_NUM}><CourseMath tex="[\mathrm{B}]\,(\mathrm{M})" /></th>
              <th style={{ ...TH_NUM, paddingRight: 0 }}><CourseMath tex="[\mathrm{C}]\,(\mathrm{M})" /></th>
            </tr>
          </thead>
          <tbody>
            {[
              { label: "Initial (pre-stress)", a: INIT_A.toFixed(2), b: INIT_B.toFixed(2), c: INIT_C.toFixed(2), labelColor: "var(--muted-foreground)" },
              { label: "Current (I)", a: aCur.toFixed(2), b: bCur.toFixed(2), c: cCur.toFixed(2), labelColor: "var(--cw-contrast)" },
              { label: "Change (C)", a: fmtSigned(-extent, 3), b: fmtSigned(-extent, 3), c: fmtSigned(2 * extent, 3), rowStyle: { borderBottom: "1px solid var(--cw-hairline)", color: "var(--muted-foreground)" } as CSSProperties },
              { label: "New Eq. (E)", a: aEq.toFixed(3), b: bEq.toFixed(3), c: cEq.toFixed(3), rowStyle: { fontWeight: 600, color: "var(--cw-accent)" } as CSSProperties },
            ].map((row) => (
              <tr key={row.label} style={row.rowStyle}>
                <td style={{ padding: "5px 8px 5px 0", color: row.labelColor }}>{row.label}</td>
                <td style={TD_NUM}>{row.a}</td>
                <td style={TD_NUM}>{row.b}</td>
                <td style={{ ...TD_NUM, paddingRight: 0 }}>{row.c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Reaction quotient</span>
          <span className={`cw-metric-v ${shiftClass}`}><CourseMath tex={`Q_c = ${fmtRatio(qVal)}`} /></span>
          <span className="cw-metric-k"><CourseMath tex="[\mathrm{C}]^2 / ([\mathrm{A}][\mathrm{B}])" /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Equilibrium constant</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`K_c(${tempK}\\,\\mathrm{K}) = ${fmtRatio(kc)}`} /></span>
          <span className="cw-metric-k">van &apos;t Hoff at {tempK} K</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Le Chatelier shift</span>
          <span className={`cw-metric-v ${shiftClass}`}>{shiftLabel}</span>
          <span className="cw-metric-k"><CourseMath tex={`x = ${fmtSigned(extent, 3)}\\,\\mathrm{M}`} /></span>
        </div>
      </div>

      <p className="cw-note">{explanation}</p>
    </div>
  );
}
