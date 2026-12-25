import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const RT_F_LN10 = 61.5; // mV at 37 °C
const K_IN = 140;
const NA_IN = 15;
const NA_OUT = 145;
const CL_OUT = 110;
const V_TH = -55.0;

interface ClinicalPreset { id: string; label: string; kOut: number; clIn: number; pNa: number; pCl: number }
interface LadderItem { id: string; rawY: number; y: number; sym: string; sub: string; val: string; color: string; bold?: boolean }

const PRESETS: readonly ClinicalPreset[] = [
  { id: "phys", label: "Physiologic", kOut: 5, clIn: 7, pNa: 0.04, pCl: 0.45 },
  { id: "hyperk", label: "Hyperkalemia [K⁺]ₒ=12", kOut: 12, clIn: 7, pNa: 0.04, pCl: 0.45 },
  { id: "kcc2", label: "Epilepsy KCC2 [Cl⁻]ᵢ=30", kOut: 5, clIn: 30, pNa: 0.04, pCl: 0.45 },
];

const nernst = (outC: number, inC: number, z: number) => (RT_F_LN10 / z) * Math.log10(outC / inC);
const ghkVoltage = (kOut: number, clIn: number, pNa: number, pCl: number) =>
  RT_F_LN10 * Math.log10((kOut + pNa * NA_OUT + pCl * clIn) / (K_IN + pNa * NA_IN + pCl * CL_OUT));
const signedMv = (v: number) => (v >= 0 ? "+" : "") + fmtNum(v, 1) + " mV";

function resolveLabelY(items: LadderItem[], minGap: number, yMin: number, yMax: number): LadderItem[] {
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY).map((it) => ({ ...it, y: clamp(it.rawY, yMin, yMax) }));
  for (let pass = 0; pass < 14; pass++) {
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i].y - sorted[i - 1].y;
      if (gap < minGap) {
        const push = (minGap - gap) * 0.5;
        sorted[i - 1].y = clamp(sorted[i - 1].y - push, yMin, yMax);
        sorted[i].y = clamp(sorted[i].y + push, yMin, yMax);
      }
    }
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) sorted[i].y = clamp(sorted[i + 1].y - minGap, yMin, yMax);
    }
  }
  return sorted;
}

export function NeuNernstGhkLabWidget({ config }: WidgetProps) {
  const clipCurve = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const [kOut, setKOut] = useState(typeof config?.defaultKOut === "number" ? clamp(config.defaultKOut, 2, 25) : 5);
  const [clIn, setClIn] = useState(typeof config?.defaultClIn === "number" ? clamp(config.defaultClIn, 4, 40) : 7);
  const [pNa, setPNa] = useState(0.04);
  const [pCl, setPCl] = useState(0.45);
  const [gabaOpen, setGabaOpen] = useState(false);

  const effPCl = gabaOpen ? pCl + 1.4 : pCl;
  const eK = nernst(kOut, K_IN, 1);
  const eNa = nernst(NA_OUT, NA_IN, 1);
  const eCl = nernst(CL_OUT, clIn, -1);
  const vm = ghkVoltage(kOut, clIn, pNa, effPCl);
  const gabaExcitatory = eCl > V_TH;
  const nearThreshold = vm >= -60;
  const gabaShift = ghkVoltage(kOut, clIn, pNa, pCl + 1.4) - ghkVoltage(kOut, clIn, pNa, pCl);

  const curvePlot = useMemo(
    () => createPlot({ width: 332, height: 264, padLeft: 46, padRight: 16, padTop: 30, padBottom: 40, xMin: 2, xMax: 25, yMin: -105, yMax: 15 }),
    [],
  );
  const ghkPath = useMemo(() => samplePath((ko) => ghkVoltage(ko, clIn, pNa, effPCl), 2, 25, 110, curvePlot), [clIn, pNa, effPCl, curvePlot]);
  const ekPath = useMemo(() => samplePath((ko) => nernst(ko, K_IN, 1), 2, 25, 110, curvePlot), [curvePlot]);

  const ladderY = (mv: number) => 30 + ((70 - clamp(mv, -100, 70)) / 170) * 194;
  const ladderItems = useMemo(
    () =>
      resolveLabelY(
        [
          { id: "ena", rawY: ladderY(eNa), y: 0, sym: "E", sub: "Na", val: signedMv(eNa), color: "var(--cw-contrast)" },
          { id: "vth", rawY: ladderY(V_TH), y: 0, sym: "V", sub: "th", val: "−55.0 mV", color: "var(--muted-foreground)" },
          { id: "vm", rawY: ladderY(vm), y: 0, sym: "V", sub: "m", val: signedMv(vm), color: "var(--cw-accent)", bold: true },
          { id: "ecl", rawY: ladderY(eCl), y: 0, sym: "E", sub: "Cl", val: signedMv(eCl), color: gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)" },
          { id: "ek", rawY: ladderY(eK), y: 0, sym: "E", sub: "K", val: signedMv(eK), color: "var(--cw-accent-blue)" },
        ],
        21,
        36,
        228,
      ),
    [eNa, vm, eCl, eK, gabaExcitatory],
  );

  const updateKFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const localX = ((e.clientX - rect.left) / rect.width) * 620 - 280;
    if (localX < curvePlot.padLeft - 14 || localX > curvePlot.padLeft + curvePlot.plotW + 14) return;
    setKOut(clamp(Math.round(curvePlot.invX(localX) * 2) / 2, 2, 25));
  };

  const activePreset = PRESETS.find(
    (p) => Math.abs(p.kOut - kOut) < 0.25 && Math.abs(p.clIn - clIn) < 0.5 && Math.abs(p.pNa - pNa) < 0.005,
  )?.id;

  const vmCurY = clamp(curvePlot.sy(vm), curvePlot.padTop, curvePlot.padTop + curvePlot.plotH);
  const vthCurveY = curvePlot.sy(V_TH);
  const railX = 72;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Clinical biophysics presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="cw-btn"
              style={TAP}
              aria-pressed={activePreset === p.id}
              onClick={() => { setKOut(p.kOut); setClIn(p.clIn); setPNa(p.pNa); setPCl(p.pCl); }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cw-btn"
          style={{
            ...TAP,
            borderColor: gabaOpen ? (gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)") : undefined,
            color: gabaOpen ? (gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)") : undefined,
          }}
          aria-pressed={gabaOpen}
          onClick={() => setGabaOpen((v) => !v)}
        >
          <span>{gabaOpen ? <>GABA<sub>A</sub> Open</> : <>Pulse GABA<sub>A</sub></>}</span>
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Extracellular <CourseMath tex="[\text{K}^+]_o" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(kOut, 1)} mM</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={2} max={25} step={0.5} value={kOut} aria-label="Extracellular potassium concentration" onChange={(e) => setKOut(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Intracellular <CourseMath tex="[\text{Cl}^-]_i" /></span>
            <span className={`cw-control-val ${gabaExcitatory ? "cw-negative" : "cw-positive"}`}>{clIn} mM</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={4} max={40} step={1} value={clIn} aria-label="Intracellular chloride concentration" onChange={(e) => setClIn(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Relative <CourseMath tex="P_{\text{Na}} / P_{\text{K}}" /></span>
            <span className="cw-control-val cw-contrast">{fmtNum(pNa, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.01} max={2.0} step={0.01} value={pNa} aria-label="Relative sodium permeability" onChange={(e) => setPNa(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Resting <CourseMath tex="P_{\text{Cl}} / P_{\text{K}}" /></span>
            <span className="cw-control-val">{fmtNum(effPCl, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.05} max={2.0} step={0.05} value={pCl} aria-label="Relative chloride permeability" onChange={(e) => setPCl(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg
          ref={svgRef}
          viewBox="0 0 620 264"
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Ion equilibrium voltage ladder and Goldman-Hodgkin-Katz curve versus extracellular potassium"
          onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateKFromPointer(e); }}
          onPointerMove={(e) => { if (draggingRef.current) updateKFromPointer(e); }}
          onPointerUp={() => { draggingRef.current = false; }}
          onPointerCancel={() => { draggingRef.current = false; }}
        >
          <defs>
            <clipPath id={clipCurve}><rect x={curvePlot.padLeft} y={curvePlot.padTop} width={curvePlot.plotW} height={curvePlot.plotH} /></clipPath>
          </defs>

          <text x={14} y={18} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>Equilibrium Ladder (37 °C)</text>
          <rect x={railX - 10} y={ladderY(70)} width={20} height={ladderY(V_TH) - ladderY(70)} fill="var(--cw-contrast-soft)" />
          <line x1={railX} x2={railX} y1={30} y2={224} stroke="var(--cw-axis)" strokeWidth={2} />
          {[-100, -70, -55, -30, 0, 30, 60].map((mv) => {
            const y = ladderY(mv);
            return (
              <g key={mv}>
                <line x1={railX - 5} x2={railX + 5} y1={y} y2={y} stroke="var(--cw-axis)" strokeWidth={1.1} />
                <text x={railX - 9} y={y + 3.5} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 10.5 }}>
                  {mv > 0 ? "+" + mv : String(mv)}
                </text>
              </g>
            );
          })}
          <line x1={railX - 10} x2={railX + 24} y1={ladderY(V_TH)} y2={ladderY(V_TH)} stroke="var(--cw-negative)" strokeWidth={1.3} strokeDasharray="3 2" />
          <line x1={railX + 12} x2={railX + 12} y1={ladderY(vm)} y2={ladderY(eCl)} stroke={gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)"} strokeWidth={2.2} />
          <circle cx={railX + 12} cy={ladderY(eCl)} r={3} fill={gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)"} />

          {ladderItems.map((it) => (
            <g key={it.id}>
              <line x1={railX + 5} y1={it.rawY} x2={railX + 28} y2={it.y} stroke={it.color} strokeWidth={1.1} opacity={0.75} />
              <circle cx={railX} cy={it.rawY} r={it.bold ? 5.2 : 3.6} fill={it.color} stroke="var(--card)" strokeWidth={1.5} />
              <text x={railX + 33} y={it.y + 4} className="cw-svg-tag" style={{ fill: it.color, fontSize: it.bold ? 12 : 11, fontWeight: it.bold ? 700 : 600 }}>
                {it.sym}<tspan dy={3} style={{ fontSize: 8.5 }}>{it.sub}</tspan><tspan dy={-3}>{" " + it.val}</tspan>
              </text>
            </g>
          ))}

          <rect x={14} y={236} width={244} height={20} rx={4} fill="var(--card)" stroke={gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)"} />
          <text x={136} y={250} textAnchor="middle" className="cw-svg-tag" style={{ fill: gabaExcitatory ? "var(--cw-negative)" : "var(--cw-positive)", fontSize: 10.5, fontWeight: 700 }}>
            {gabaExcitatory ? (
              <>GABA<tspan dy={2.5} style={{ fontSize: 8 }}>A</tspan><tspan dy={-2.5}> Paradox: Cl⁻ exits → Excitatory!</tspan></>
            ) : (
              <>Healthy GABA<tspan dy={2.5} style={{ fontSize: 8 }}>A</tspan><tspan dy={-2.5}>: Cl⁻ clamps below threshold</tspan></>
            )}
          </text>

          <line x1={270} x2={270} y1={12} y2={252} stroke="var(--cw-hairline)" />

          <g transform="translate(280, 0)">
            <PlotGridAndAxes plot={curvePlot} xTicks={[2, 5, 10, 15, 20, 25]} yTicks={[-100, -75, -50, -25, 0]} xAxisLabel="Extracellular [K⁺] (mM · drag plot)" xAxisLabelAlign="center" yAxisLabel="Voltage (mV)" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${clipCurve})`}>
              <line x1={curvePlot.padLeft} x2={curvePlot.padLeft + curvePlot.plotW} y1={vthCurveY} y2={vthCurveY} stroke="var(--cw-negative)" strokeWidth={1.2} strokeDasharray="4 3" />
              <path d={ekPath} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={1.9} strokeDasharray="5 3" />
              <path d={ghkPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.5} />
              <line x1={curvePlot.sx(kOut)} x2={curvePlot.sx(kOut)} y1={curvePlot.padTop} y2={curvePlot.padTop + curvePlot.plotH} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={curvePlot.sx(kOut)} cy={vmCurY} r={5.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={2} />
            </g>
            <text x={curvePlot.padLeft + curvePlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>— GHK V</tspan>
              <tspan dy={2.5} style={{ fill: "var(--cw-accent)", fontSize: 8.5 }}>m</tspan>
              <tspan dy={-2.5} style={{ fill: "var(--cw-accent-blue)" }}>{"  --- Nernst E"}</tspan>
              <tspan dy={2.5} style={{ fill: "var(--cw-accent-blue)", fontSize: 8.5 }}>K</tspan>
            </text>
            <text x={curvePlot.padLeft + 6} y={vthCurveY - 5} className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 10, fontWeight: 600 }}>Threshold = −55 mV</text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">GHK Membrane V<sub>m</sub></span>
          <span className={`cw-metric-v ${nearThreshold ? "cw-negative" : "cw-accent"}`}>{signedMv(vm)}</span>
          <span className="cw-metric-k">{vm >= V_TH ? "Above spike threshold!" : nearThreshold ? "Depolarized / hyperexcitable" : "Stable resting state"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Nernst E<sub>K</sub> · E<sub>Na</sub></span>
          <span className="cw-metric-v">{fmtNum(eK, 1)} · +{fmtNum(eNa, 1)} mV</span>
          <span className="cw-metric-k">K⁺ drive: {fmtNum(vm - eK, 1)} mV out</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Chloride E<sub>Cl</sub></span>
          <span className={`cw-metric-v ${gabaExcitatory ? "cw-negative" : "cw-positive"}`}>{fmtNum(eCl, 1)} mV</span>
          <span className="cw-metric-k">{gabaExcitatory ? "KCC2 loss → excitatory GABA!" : "Inhibitory (below −55 mV)"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">GABA<sub>A</sub> Opening Shift</span>
          <span className={`cw-metric-v ${gabaShift > 0.5 ? "cw-negative" : "cw-positive"}`}>{signedMv(gabaShift)}</span>
          <span className="cw-metric-k">When P<sub>Cl</sub> jumps +1.4</span>
        </div>
      </div>

      <p className="cw-note">
        At <CourseMath tex="37^\circ\text{C}" />, <CourseMath tex="V_m = 61.5\log_{10}\!\left(\frac{P_{\text{K}}[\text{K}^+]_o + P_{\text{Na}}[\text{Na}^+]_o + P_{\text{Cl}}[\text{Cl}^-]_i}{P_{\text{K}}[\text{K}^+]_i + P_{\text{Na}}[\text{Na}^+]_i + P_{\text{Cl}}[\text{Cl}^-]_o}\right)" />. Because <CourseMath tex="[\text{Cl}^-]_i" /> sits in the numerator (<CourseMath tex="z = -1" />), losing KCC2 raises <CourseMath tex="[\text{Cl}^-]_i" /> to <CourseMath tex="30\text{ mM}" /> and lifts <CourseMath tex="E_{\text{Cl}}" /> to <CourseMath tex="-34.7\text{ mV}" />, flipping GABA paradoxically excitatory.
      </p>
    </div>
  );
}
