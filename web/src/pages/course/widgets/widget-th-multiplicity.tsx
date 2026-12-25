import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps,
} from "./calc-plot";

const TAP = { minHeight: 44 };
const MAX_FACT = 2048;

const LOG_FACT: Float64Array = (() => {
  const arr = new Float64Array(MAX_FACT + 1);
  for (let i = 2; i <= MAX_FACT; i++) arr[i] = arr[i - 1] + Math.log(i);
  return arr;
})();

function logOmega(n: number, q: number): number {
  if (n <= 0 || q < 0) return 0;
  return LOG_FACT[q + n - 1] - LOG_FACT[q] - LOG_FACT[n - 1];
}

function invTempSlope(n: number, q: number): number {
  if (q <= 0) return Math.log(Math.max(1, n));
  const fwd = Math.log((q + n) / (q + 1));
  const bwd = Math.log((q + n - 1) / q);
  return 0.5 * (fwd + bwd);
}

const PRESETS = [
  { label: "Small (3+3)", na: 3, nb: 3, q: 6 },
  { label: "Medium (30+30)", na: 30, nb: 30, q: 60 },
  { label: "Skew (40+120)", na: 40, nb: 120, q: 100 },
  { label: "Macro (300+300)", na: 300, nb: 300, q: 300 },
] as const;

function niceTicks(maxVal: number, count = 5): number[] {
  if (maxVal <= 0) return [0];
  const raw = maxVal / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * pow;
  const ticks: number[] = [];
  for (let v = 0; v <= maxVal + step * 0.01; v += step) {
    if (v <= maxVal * 1.001) ticks.push(Number(v.toFixed(4)));
  }
  return ticks;
}

export function ThMultiplicityLabWidget({ config }: WidgetProps) {
  const clipPeak = useId();
  const clipEnt = useId();
  const peakSvgRef = useRef<SVGSVGElement | null>(null);
  const entSvgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef(false);

  const [na, setNa] = useState(typeof config?.defaultNa === "number" ? clamp(Math.round(config.defaultNa), 2, 300) : 30);
  const [nb, setNb] = useState(typeof config?.defaultNb === "number" ? clamp(Math.round(config.defaultNb), 2, 300) : 30);
  const [qTot, setQTot] = useState(typeof config?.defaultQ === "number" ? clamp(Math.round(config.defaultQ), 4, 300) : 60);
  const [probeQ, setProbeQ] = useState(typeof config?.defaultProbe === "number" ? clamp(Math.round(config.defaultProbe), 0, 300) : 22);

  const qA = clamp(probeQ, 0, qTot);
  const qB = qTot - qA;

  const model = useMemo(() => {
    const sA = new Float64Array(qTot + 1);
    const sB = new Float64Array(qTot + 1);
    const sTot = new Float64Array(qTot + 1);
    let maxS = -Infinity;
    let eqQ = 0;
    for (let k = 0; k <= qTot; k++) {
      const a = logOmega(na, k);
      const b = logOmega(nb, qTot - k);
      const tot = a + b;
      sA[k] = a;
      sB[k] = b;
      sTot[k] = tot;
      if (tot > maxS) {
        maxS = tot;
        eqQ = k;
      }
    }
    const rel = new Float64Array(qTot + 1);
    let sumRel = 0;
    for (let k = 0; k <= qTot; k++) {
      const r = Math.exp(sTot[k] - maxS);
      rel[k] = r;
      sumRel += r;
    }
    let mean = 0;
    for (let k = 0; k <= qTot; k++) mean += (k * rel[k]) / sumRel;
    let variance = 0;
    for (let k = 0; k <= qTot; k++) {
      const dk = k - mean;
      variance += (dk * dk * rel[k]) / sumRel;
    }
    const log10Tot = (maxS + Math.log(sumRel)) / Math.LN10;
    return {
      sA, sB, sTot, rel, maxS, eqQ, sumRel,
      peakProb: 1 / sumRel,
      sigma: Math.sqrt(Math.max(0, variance)),
      log10Tot,
    };
  }, [na, nb, qTot]);

  const peakPlot = useMemo(
    () => createPlot({ width: 620, height: 186, padLeft: 48, padRight: 20, padTop: 28, padBottom: 36, xMin: 0, xMax: qTot, yMin: 0, yMax: 1.08 }),
    [qTot],
  );
  const entYMax = useMemo(() => Math.max(4, model.maxS * 1.14), [model.maxS]);
  const entPlot = useMemo(
    () => createPlot({ width: 620, height: 210, padLeft: 48, padRight: 20, padTop: 28, padBottom: 38, xMin: 0, xMax: qTot, yMin: 0, yMax: entYMax }),
    [qTot, entYMax],
  );

  const xTicks = useMemo(() => niceTicks(qTot, 5), [qTot]);
  const entYTicks = useMemo(() => niceTicks(entYMax, 4), [entYMax]);

  const paths = useMemo(() => {
    const stride = qTot > 150 ? 2 : 1;
    const buildLine = (arr: Float64Array, plot: ReturnType<typeof createPlot>) => {
      const pts: string[] = [];
      for (let k = 0; k <= qTot; k += stride) {
        pts.push(`${pts.length === 0 ? "M" : "L"}${plot.sx(k).toFixed(1)},${plot.sy(arr[k]).toFixed(1)}`);
      }
      if (qTot % stride !== 0) pts.push(`L${plot.sx(qTot).toFixed(1)},${plot.sy(arr[qTot]).toFixed(1)}`);
      return pts.join(" ");
    };
    const peakLine = buildLine(model.rel, peakPlot);
    const peakArea = `${peakLine} L${peakPlot.sx(qTot).toFixed(1)},${peakPlot.sy(0).toFixed(1)} L${peakPlot.sx(0).toFixed(1)},${peakPlot.sy(0).toFixed(1)} Z`;
    return {
      peakLine,
      peakArea,
      sALine: buildLine(model.sA, entPlot),
      sBLine: buildLine(model.sB, entPlot),
      sTotLine: buildLine(model.sTot, entPlot),
    };
  }, [model, qTot, peakPlot, entPlot]);

  const betaA = invTempSlope(na, qA);
  const betaB = invTempSlope(nb, qB);
  const tempA = betaA > 1e-6 ? 1 / betaA : 999;
  const tempB = betaB > 1e-6 ? 1 / betaB : 999;
  const probeRel = model.rel[qA];
  const probeLog10 = model.sTot[qA] / Math.LN10;

  const tanSpan = Math.max(2, qTot * 0.17);
  const tanLine = (y0: number, slope: number) => {
    const x1 = clamp(qA - tanSpan, 0, qTot);
    const x2 = clamp(qA + tanSpan, 0, qTot);
    return {
      x1: entPlot.sx(x1), y1: entPlot.sy(y0 + slope * (x1 - qA)),
      x2: entPlot.sx(x2), y2: entPlot.sy(y0 + slope * (x2 - qA)),
    };
  };
  const tanA = tanLine(model.sA[qA], betaA);
  const tanB = tanLine(model.sB[qA], -betaB);

  const updateProbeFromPointer = (e: ReactPointerEvent<SVGSVGElement>, svg: SVGSVGElement | null) => {
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * peakPlot.width;
    setProbeQ(clamp(Math.round(peakPlot.invX(px)), 0, qTot));
  };

  const flowLabel =
    Math.abs(qA - model.eqQ) <= 0
      ? "Equilibrium (TA ≈ TB)"
      : betaA > betaB
        ? "Heat flows B → A (qA rises)"
        : "Heat flows A → B (qA falls)";

  const probePx = peakPlot.sx(qA);
  const eqPx = peakPlot.sx(model.eqQ);
  const pillX = clamp(probePx, peakPlot.padLeft + 38, peakPlot.padLeft + peakPlot.plotW - 38);

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Einstein solid size presets">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="cw-btn"
              style={TAP}
              aria-pressed={na === p.na && nb === p.nb && qTot === p.q}
              onClick={() => { setNa(p.na); setNb(p.nb); setQTot(p.q); setProbeQ(Math.round((p.q * p.na) / (p.na + p.nb))); }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cw-btn"
          style={TAP}
          disabled={qA === model.eqQ}
          onClick={() => setProbeQ(model.eqQ)}
        >
          Snap to Eq. (<CourseMath tex={`q_A^* = ${model.eqQ}`} />)
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Oscillators <CourseMath tex="N_A" /></span>
            <span className="cw-control-val cw-accent">{na}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={2} max={300} step={1} value={na} aria-label="Oscillator count N A" onChange={(e) => setNa(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Oscillators <CourseMath tex="N_B" /></span>
            <span className="cw-control-val cw-contrast">{nb}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={2} max={300} step={1} value={nb} aria-label="Oscillator count N B" onChange={(e) => setNb(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Total quanta <CourseMath tex="q_{\text{tot}}" /></span>
            <span className="cw-control-val">{qTot}</span>
          </div>
          <input
            type="range" className="cw-slider" style={TAP} min={4} max={300} step={1} value={qTot}
            aria-label="Total energy quanta"
            onChange={(e) => {
              const next = Number(e.target.value);
              setQTot(next);
              setProbeQ((cur) => clamp(Math.round((cur / Math.max(1, qTot)) * next), 0, next));
            }}
          />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Probe macrostate <CourseMath tex="q_A" /></span>
            <span className="cw-control-val">{qA} / {qTot}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={qTot} step={1} value={qA} aria-label="Probe macrostate q A" onChange={(e) => setProbeQ(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          ref={peakSvgRef}
          viewBox={`0 0 ${peakPlot.width} ${peakPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Normalized multiplicity peak versus energy quanta in solid A"
          onPointerDown={(e) => { dragRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateProbeFromPointer(e, peakSvgRef.current); }}
          onPointerMove={(e) => { if (dragRef.current) updateProbeFromPointer(e, peakSvgRef.current); }}
          onPointerUp={() => { dragRef.current = false; }}
          onPointerCancel={() => { dragRef.current = false; }}
        >
          <defs><clipPath id={clipPeak}><rect x={peakPlot.padLeft} y={peakPlot.padTop} width={peakPlot.plotW} height={peakPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={peakPlot} xTicks={xTicks} yTicks={[0, 0.5, 1]} xAxisLabel="Quanta in Solid A (drag to probe)" xAxisLabelAlign="center" yAxisLabel="Ω(qA) / Ωmax" tickFontSize={11.5} labelFontSize={12} />
          <g clipPath={`url(#${clipPeak})`}>
            <path d={paths.peakArea} fill="var(--cw-accent-fill)" />
            <path d={paths.peakLine} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
            <line x1={eqPx} x2={eqPx} y1={peakPlot.padTop} y2={peakPlot.sy(0)} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="4 3" />
            <line x1={probePx} x2={probePx} y1={peakPlot.padTop} y2={peakPlot.sy(0)} stroke="var(--foreground)" strokeWidth={1.8} />
            <circle cx={probePx} cy={peakPlot.sy(probeRel)} r={5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.8} />
          </g>
          <rect x={pillX - 35} y={peakPlot.padTop + 4} width={70} height={20} rx={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1} />
          <text x={pillX} y={peakPlot.padTop + 18} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--foreground)" }}>qA = {qA}</text>
          <text x={peakPlot.padLeft + peakPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fill: "var(--muted-foreground)" }}>
            Peak qA* = {model.eqQ} · σ / qtot = {((model.sigma / qTot) * 100).toFixed(1)}%
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg
          ref={entSvgRef}
          viewBox={`0 0 ${entPlot.width} ${entPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Entropy curves SA, SB, and Stot with live inverse-temperature tangent slopes"
          onPointerDown={(e) => { dragRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateProbeFromPointer(e, entSvgRef.current); }}
          onPointerMove={(e) => { if (dragRef.current) updateProbeFromPointer(e, entSvgRef.current); }}
          onPointerUp={() => { dragRef.current = false; }}
          onPointerCancel={() => { dragRef.current = false; }}
        >
          <defs><clipPath id={clipEnt}><rect x={entPlot.padLeft} y={entPlot.padTop} width={entPlot.plotW} height={entPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={entPlot} xTicks={xTicks} yTicks={entYTicks} xAxisLabel="Quanta in Solid A (qB = qtot − qA)" xAxisLabelAlign="center" yAxisLabel="S / kB = ln Ω" tickFontSize={11.5} labelFontSize={12} />
          <g clipPath={`url(#${clipEnt})`}>
            <path d={paths.sTotLine} fill="none" stroke="var(--foreground)" strokeWidth={2.2} />
            <path d={paths.sALine} fill="none" stroke="var(--cw-accent)" strokeWidth={2} />
            <path d={paths.sBLine} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} />
            <line x1={eqPx} x2={eqPx} y1={entPlot.padTop} y2={entPlot.sy(0)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 3" />
            <line x1={probePx} x2={probePx} y1={entPlot.padTop} y2={entPlot.sy(0)} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="2 2" />
            <line x1={tanA.x1} y1={tanA.y1} x2={tanA.x2} y2={tanA.y2} stroke="var(--cw-accent)" strokeWidth={2.4} strokeLinecap="round" />
            <line x1={tanB.x1} y1={tanB.y1} x2={tanB.x2} y2={tanB.y2} stroke="var(--cw-contrast)" strokeWidth={2.4} strokeLinecap="round" />
            <circle cx={probePx} cy={entPlot.sy(model.sA[qA])} r={4.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.6} />
            <circle cx={probePx} cy={entPlot.sy(model.sB[qA])} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
            <circle cx={eqPx} cy={entPlot.sy(model.maxS)} r={4.5} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.6} />
          </g>
          <text x={entPlot.padLeft + entPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--foreground)" }}>— Stot</tspan>
            <tspan style={{ fill: "var(--cw-accent)" }}>{"   — SA (slope +1/TA)"}</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"   — SB (slope −1/TB)"}</tspan>
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Equilibrium Peak <CourseMath tex="q_A^*" /></span>
          <span className="cw-metric-v cw-positive">{model.eqQ} · <CourseMath tex={`P = ${(model.peakProb * 100).toFixed(1)}\\%`} /></span>
          <span className="cw-metric-k">Width <CourseMath tex={`\\sigma = ${fmtNum(model.sigma, 1)}`} /> (<CourseMath tex={`${((model.sigma / qTot) * 100).toFixed(1)}\\%`} />)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Probe Multiplicity</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`10^{${fmtNum(probeLog10, 2)}}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={`\\Omega/\\Omega_{\\max} = ${probeRel < 0.001 ? probeRel.toExponential(1) : fmtNum(probeRel, 3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Tangent Slopes (<CourseMath tex="\varepsilon / k_B T" />)</span>
          <span className="cw-metric-v">
            <span className="cw-accent">{fmtNum(betaA, 2)}</span> vs <span className="cw-contrast">{fmtNum(betaB, 2)}</span>
          </span>
          <span className="cw-metric-k"><CourseMath tex={`k_B T_A/\\varepsilon = ${fmtNum(tempA, 2)}`} /> · <CourseMath tex={`T_B = ${fmtNum(tempB, 2)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Spontaneous Direction</span>
          <span className={`cw-metric-v ${qA === model.eqQ ? "cw-positive" : "cw-contrast"}`}>{flowLabel}</span>
          <span className="cw-metric-k">Total states <CourseMath tex={`\\approx 10^{${fmtNum(model.log10Tot, 2)}}`} /></span>
        </div>
      </div>

      <p className="cw-note">
        Switch from <strong>Small (3+3)</strong> to <strong>Macro (300+300)</strong>: the fractional peak width{" "}
        <CourseMath tex="\sigma / q_{\text{tot}}" /> collapses like <CourseMath tex="1/\sqrt{N}" /> while the total entropy{" "}
        <CourseMath tex="S_{\text{tot}} = S_A + S_B" /> peaks right where the opposite tangent slopes satisfy{" "}
        <CourseMath tex="\partial S_A/\partial U_A = \partial S_B/\partial U_B" /> (<CourseMath tex="T_A = T_B" />).
      </p>
    </div>
  );
}
