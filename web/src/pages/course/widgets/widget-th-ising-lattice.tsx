import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, StepForward } from "lucide-react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const L = 24;
const N = L * L;
const TC_EXACT = 2 / Math.log(1 + Math.SQRT2); // ≈ 2.2691853
const HISTORY_LEN = 80;
const BASE_SEED = 539402675;

interface TracePoint {
  mAbs: number;
  energy: number;
}

interface SimState {
  spins: Int8Array;
  rng: number;
  sweeps: number;
  history: TracePoint[];
}

interface ViewSnapshot {
  upPath: string;
  mSigned: number;
  mAbs: number;
  energy: number;
  sweeps: number;
  history: TracePoint[];
}

const TEMP_PRESETS = [
  { label: "Ordered (0.70)", ratio: 0.7 },
  { label: "Critical (1.00)", ratio: 1.0 },
  { label: "Disordered (1.50)", ratio: 1.5 },
] as const;

function nextRand(sim: SimState): number {
  let t = (sim.rng += 1831565813);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function measureLattice(spins: Int8Array, fieldB: number): { mSigned: number; mAbs: number; energy: number } {
  let sumS = 0;
  let bondSum = 0;
  for (let r = 0; r < L; r++) {
    const rDown = r + 1 < L ? r + 1 : 0;
    const rowOff = r * L;
    const downOff = rDown * L;
    for (let c = 0; c < L; c++) {
      const s = spins[rowOff + c];
      const cRight = c + 1 < L ? c + 1 : 0;
      sumS += s;
      bondSum += s * (spins[rowOff + cRight] + spins[downOff + c]);
    }
  }
  const mSigned = sumS / N;
  return { mSigned, mAbs: Math.abs(mSigned), energy: (-bondSum - fieldB * sumS) / N };
}

function runSweep(sim: SimState, tempRatio: number, fieldB: number): void {
  const beta = 1 / Math.max(0.05, tempRatio * TC_EXACT);
  const spins = sim.spins;
  for (let step = 0; step < N; step++) {
    const idx = Math.floor(nextRand(sim) * N);
    const r = Math.floor(idx / L);
    const c = idx - r * L;
    const up = spins[((r === 0 ? L - 1 : r - 1) * L) + c];
    const dn = spins[((r === L - 1 ? 0 : r + 1) * L) + c];
    const lt = spins[r * L + (c === 0 ? L - 1 : c - 1)];
    const rt = spins[r * L + (c === L - 1 ? 0 : c + 1)];
    const s = spins[idx];
    const dE = 2 * s * (up + dn + lt + rt + fieldB);
    if (dE <= 0 || nextRand(sim) < Math.exp(-beta * dE)) {
      spins[idx] = -s;
    }
  }
  sim.sweeps += 1;
  const m = measureLattice(spins, fieldB);
  sim.history = [...sim.history.slice(-(HISTORY_LEN - 1)), { mAbs: m.mAbs, energy: m.energy }];
}

function buildSnapshot(sim: SimState, fieldB: number): ViewSnapshot {
  const cell = 9;
  const ox = 16;
  const oy = 30;
  const parts: string[] = [];
  for (let r = 0; r < L; r++) {
    const y = oy + r * cell;
    const off = r * L;
    for (let c = 0; c < L; c++) {
      if (sim.spins[off + c] > 0) parts.push(`M${ox + c * cell},${y}h${cell}v${cell}h-${cell}Z`);
    }
  }
  const m = measureLattice(sim.spins, fieldB);
  return { upPath: parts.join(""), mSigned: m.mSigned, mAbs: m.mAbs, energy: m.energy, sweeps: sim.sweeps, history: sim.history };
}

function createSim(cold: boolean, tempRatio: number, fieldB: number, warmup: number): SimState {
  const sim: SimState = { spins: new Int8Array(N), rng: BASE_SEED, sweeps: 0, history: [] };
  for (let i = 0; i < N; i++) sim.spins[i] = cold ? 1 : nextRand(sim) < 0.5 ? 1 : -1;
  const m0 = measureLattice(sim.spins, fieldB);
  sim.history.push({ mAbs: m0.mAbs, energy: m0.energy });
  for (let k = 0; k < warmup; k++) runSweep(sim, tempRatio, fieldB);
  return sim;
}

function onsagerMag(tempRatio: number): number {
  if (tempRatio >= 1) return 0;
  const s = Math.sinh(2 / (tempRatio * TC_EXACT));
  const val = 1 - Math.pow(s, -4);
  return val > 0 ? Math.pow(val, 0.125) : 0;
}

export function ThIsingLatticeLabWidget({ config }: WidgetProps) {
  const clipM = useId();
  const clipE = useId();

  const initRatio = typeof config?.defaultTempRatio === "number" ? clamp(config.defaultTempRatio, 0.4, 2.0) : 0.96;
  const initField = typeof config?.defaultField === "number" ? clamp(config.defaultField, -1.0, 1.0) : 0;

  const [tempRatio, setTempRatio] = useState(initRatio);
  const [fieldB, setFieldB] = useState(initField);
  const [running, setRunning] = useState(true);

  const paramsRef = useRef({ tempRatio: initRatio, fieldB: initField });
  const simRef = useRef<SimState | null>(null);

  const [snap, setSnap] = useState<ViewSnapshot>(() =>
    buildSnapshot(createSim(false, initRatio, initField, 18), initField),
  );

  useEffect(() => {
    paramsRef.current = { tempRatio, fieldB };
  }, [tempRatio, fieldB]);

  const stepSweep = useCallback(() => {
    const { tempRatio: tr, fieldB: fb } = paramsRef.current;
    if (!simRef.current) simRef.current = createSim(false, tr, fb, 18);
    runSweep(simRef.current, tr, fb);
    setSnap(buildSnapshot(simRef.current, fb));
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(stepSweep, 130);
    return () => window.clearInterval(id);
  }, [running, stepSweep]);

  const resetLattice = (cold: boolean) => {
    simRef.current = createSim(cold, paramsRef.current.tempRatio, paramsRef.current.fieldB, 0);
    setSnap(buildSnapshot(simRef.current, paramsRef.current.fieldB));
  };

  const mPlot = useMemo(
    () => createPlot({ width: 356, height: 118, padLeft: 44, padRight: 14, padTop: 22, padBottom: 22, xMin: 0, xMax: HISTORY_LEN, yMin: 0, yMax: 1.05 }),
    [],
  );
  const ePlot = useMemo(
    () => createPlot({ width: 356, height: 124, padLeft: 44, padRight: 14, padTop: 22, padBottom: 32, xMin: 0, xMax: HISTORY_LEN, yMin: -2.6, yMax: 0.4 }),
    [],
  );

  const traces = useMemo(() => {
    const pts = snap.history;
    const offset = HISTORY_LEN - pts.length + 1;
    const mLine = pts.map((p, i) => `${i === 0 ? "M" : "L"}${mPlot.sx(offset + i).toFixed(1)},${mPlot.sy(p.mAbs).toFixed(1)}`).join(" ");
    const eLine = pts.map((p, i) => `${i === 0 ? "M" : "L"}${ePlot.sx(offset + i).toFixed(1)},${ePlot.sy(clamp(p.energy, -2.55, 0.35)).toFixed(1)}`).join(" ");
    return { mLine, eLine };
  }, [snap.history, mPlot, ePlot]);

  const kbT = tempRatio * TC_EXACT;
  const exactM = Math.abs(fieldB) < 0.01 ? onsagerMag(tempRatio) : null;
  const nearCrit = Math.abs(tempRatio - 1) <= 0.08 && Math.abs(fieldB) < 0.08;
  const phaseLabel =
    Math.abs(fieldB) >= 0.15
      ? fieldB > 0 ? "Field-Aligned (+B)" : "Field-Aligned (−B)"
      : nearCrit
        ? "Critical Fluctuations"
        : tempRatio < 1
          ? "Ferromagnetic Order"
          : "Paramagnetic Disorder";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Simulation playback controls">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={running} onClick={() => setRunning((r) => !r)}>
            {running ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{running ? "Pause" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={stepSweep}>
            <StepForward size={14} aria-hidden />
            <span>Step Sweep</span>
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => resetLattice(false)}>
            <RotateCcw size={14} aria-hidden />
            <span>Hot Reset</span>
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => resetLattice(true)}>
            <span>Cold Reset</span>
          </button>
        </div>
        <div className="cw-row" role="group" aria-label="Temperature regime presets">
          {TEMP_PRESETS.map((p) => (
            <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={Math.abs(tempRatio - p.ratio) < 0.025} onClick={() => setTempRatio(p.ratio)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Temperature <CourseMath tex="T / T_c" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(tempRatio, 2)} (<CourseMath tex={`k_B T/J = ${fmtNum(kbT, 2)}`} />)</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.4} max={2.0} step={0.02} value={tempRatio} aria-label="Temperature ratio T over Tc" onChange={(e) => setTempRatio(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">External field <CourseMath tex="B / J" /></span>
            <span className="cw-control-val cw-contrast">{fieldB > 0 ? `+${fmtNum(fieldB, 2)}` : fmtNum(fieldB, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-1.0} max={1.0} step={0.05} value={fieldB} aria-label="External magnetic field B over J" onChange={(e) => setFieldB(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 620 264" className="cw-svg" role="img" aria-label="Live 24 by 24 Ising spin lattice alongside magnetization and energy traces">
          <defs>
            <clipPath id={clipM}><rect x={mPlot.padLeft} y={mPlot.padTop} width={mPlot.plotW} height={mPlot.plotH} /></clipPath>
            <clipPath id={clipE}><rect x={ePlot.padLeft} y={ePlot.padTop} width={ePlot.plotW} height={ePlot.plotH} /></clipPath>
          </defs>

          <g>
            <text x={16} y={18} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>24×24 Spin Lattice</text>
            <text x={232} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11 }}>
              <tspan style={{ fill: "var(--cw-accent)" }}>■ ↑ (+1)</tspan>
              <tspan style={{ fill: "color-mix(in oklab, var(--cw-contrast) 55%, var(--card))" }}>{"  ■"}</tspan>
              <tspan style={{ fill: "var(--muted-foreground)" }}>{" ↓ (−1)"}</tspan>
            </text>
            <rect x={16} y={30} width={216} height={216} fill="color-mix(in oklab, var(--cw-contrast) 55%, var(--card))" stroke="var(--cw-hairline)" strokeWidth={1.2} />
            <path d={snap.upPath} fill="var(--cw-accent)" />
            <text x={124} y={259} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>
              Periodic boundaries · Sweep t = {snap.sweeps}
            </text>
          </g>

          <g transform="translate(256, 6)">
            <PlotGridAndAxes plot={mPlot} xTicks={[0, 40, 80]} yTicks={[0, 0.5, 1]} yAxisLabel="|M(t)|" tickFontSize={10.5} labelFontSize={11} />
            <g clipPath={`url(#${clipM})`}>
              {exactM !== null && (
                <line x1={mPlot.sx(0)} y1={mPlot.sy(exactM)} x2={mPlot.sx(HISTORY_LEN)} y2={mPlot.sy(exactM)} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="4 3" />
              )}
              <path d={traces.mLine} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} />
            </g>
            <text x={mPlot.padLeft + mPlot.plotW} y={15} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>
              {exactM !== null ? `Onsager exact |M| = ${fmtNum(exactM, 2)}` : `Field B/J = ${fmtNum(fieldB, 2)}`}
            </text>
          </g>

          <g transform="translate(256, 134)">
            <PlotGridAndAxes plot={ePlot} xTicks={[0, 40, 80]} yTicks={[-2, -1, 0]} xAxisLabel="Recent 80 Monte Carlo sweeps" xAxisLabelAlign="center" yAxisLabel="E(t) / J" tickFontSize={10.5} labelFontSize={11} />
            <g clipPath={`url(#${clipE})`}>
              <path d={traces.eLine} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.2} />
            </g>
            <text x={ePlot.padLeft + ePlot.plotW} y={15} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>
              Ground E/J = −2.00
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Onsager Ratio <CourseMath tex="T / T_c" /></span>
          <span className={`cw-metric-v ${nearCrit ? "cw-contrast" : "cw-accent"}`}>{fmtNum(tempRatio, 2)}</span>
          <span className="cw-metric-k"><CourseMath tex="k_B T_c/J \approx 2.269" /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Magnetization <CourseMath tex="|M(t)|" /></span>
          <span className="cw-metric-v cw-accent">{fmtNum(snap.mAbs, 3)}</span>
          <span className="cw-metric-k">Signed <CourseMath tex={`M = ${snap.mSigned >= 0 ? "+" : ""}${fmtNum(snap.mSigned, 2)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Energy per Spin <CourseMath tex="E(t)/J" /></span>
          <span className="cw-metric-v cw-contrast">{fmtNum(snap.energy, 3)}</span>
          <span className="cw-metric-k">Sweeps: {snap.sweeps} ({snap.sweeps * N} trials)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Phase Regime</span>
          <span className={`cw-metric-v ${nearCrit ? "cw-contrast" : "cw-positive"}`}>{phaseLabel}</span>
          <span className="cw-metric-k">{nearCrit ? "Fractal clusters & slow drift" : "Metropolis detailed balance"}</span>
        </div>
      </div>

      <p className="cw-note">
        Hold <CourseMath tex="B = 0" /> and slide <CourseMath tex="T/T_c" /> right onto{" "}
        <strong>1.00</strong>: large fractal clusters of <CourseMath tex="\uparrow" /> and <CourseMath tex="\downarrow" />{" "}
        spins span the lattice and drift sluggishly (<strong>critical slowing down</strong>), while below{" "}
        <CourseMath tex="T_c" /> domains coalesce onto Onsager&apos;s spontaneous magnetization curve.
      </p>
    </div>
  );
}
