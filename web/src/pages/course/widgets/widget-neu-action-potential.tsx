import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const DT = 0.02;
const DURATION = 30;
const PULSE_START = 3.0;
const PULSE_DUR = 1.5;
const V_REST = -65.0;

interface HhSample { t: number; v: number; gNa: number; gK: number; h: number }
interface HhResult {
  samples: HhSample[];
  p1Peak: number;
  p2Peak: number;
  minV: number;
  peakGNa: number;
  peakGK: number;
  hAtP2: number;
  p1Fired: boolean;
  p2Fired: boolean;
}

const vtrap = (x: number, y: number) => (Math.abs(x / y) < 1e-5 ? y * (1 - x / (2 * y)) : x / (Math.exp(x / y) - 1));
const am = (v: number) => 0.1 * vtrap(-(v + 40), 10);
const bm = (v: number) => 4 * Math.exp(-(v + 65) / 18);
const ah = (v: number) => 0.07 * Math.exp(-(v + 65) / 20);
const bh = (v: number) => 1 / (1 + Math.exp(-(v + 35) / 10));
const an = (v: number) => 0.01 * vtrap(-(v + 55), 10);
const bn = (v: number) => 0.125 * Math.exp(-(v + 65) / 80);

function simulateHH(i1: number, paired: boolean, i2: number, deltaT: number, ttx: boolean, tea: boolean): HhResult {
  const gNaBar = ttx ? 0 : 120;
  const gKBar = tea ? 0 : 36;
  const gL = 0.3;
  const eNa = 50;
  const eK = -77;
  const eL = -54.387;

  let v = V_REST;
  let m = am(v) / (am(v) + bm(v));
  let h = ah(v) / (ah(v) + bh(v));
  let n = an(v) / (an(v) + bn(v));

  const iHold = gNaBar * m * m * m * h * (v - eNa) + gKBar * n * n * n * n * (v - eK) + gL * (v - eL);
  const p2Start = PULSE_START + deltaT;
  const iExt = (t: number) =>
    iHold +
    (t >= PULSE_START && t < PULSE_START + PULSE_DUR ? i1 : 0) +
    (paired && t >= p2Start && t < p2Start + PULSE_DUR ? i2 : 0);

  const deriv = (vv: number, mm: number, hh: number, nn: number, t: number): [number, number, number, number] => [
    iExt(t) - gNaBar * mm * mm * mm * hh * (vv - eNa) - gKBar * nn * nn * nn * nn * (vv - eK) - gL * (vv - eL),
    am(vv) * (1 - mm) - bm(vv) * mm,
    ah(vv) * (1 - hh) - bh(vv) * hh,
    an(vv) * (1 - nn) - bn(vv) * nn,
  ];

  const steps = Math.round(DURATION / DT);
  const samples: HhSample[] = [];
  let p1Peak = -100;
  let p2Peak = -100;
  let minV = 100;
  let peakGNa = 0;
  let peakGK = 0;
  let hAtP2 = h;

  for (let k = 0; k <= steps; k++) {
    const t = k * DT;
    const gNa = gNaBar * m * m * m * h;
    const gK = gKBar * n * n * n * n;
    if (k % 5 === 0) samples.push({ t, v, gNa, gK, h });
    if (gNa > peakGNa) peakGNa = gNa;
    if (gK > peakGK) peakGK = gK;
    if (v < minV) minV = v;
    if (t >= PULSE_START && t < PULSE_START + Math.min(deltaT - 0.2, 6.5) && v > p1Peak) p1Peak = v;
    if (paired && t >= p2Start && t < p2Start + 7.0 && v > p2Peak) p2Peak = v;
    if (paired && Math.abs(t - p2Start) < DT * 0.6) hAtP2 = h;

    const [dv1, dm1, dh1, dn1] = deriv(v, m, h, n, t);
    const [dv2, dm2, dh2, dn2] = deriv(v + 0.5 * DT * dv1, m + 0.5 * DT * dm1, h + 0.5 * DT * dh1, n + 0.5 * DT * dn1, t + 0.5 * DT);
    v = clamp(v + DT * dv2, -95, 65);
    m = clamp(m + DT * dm2, 0, 1);
    h = clamp(h + DT * dh2, 0, 1);
    n = clamp(n + DT * dn2, 0, 1);
  }

  return { samples, p1Peak, p2Peak, minV, peakGNa, peakGK, hAtP2, p1Fired: p1Peak > 0, p2Fired: paired && p2Peak > 0 };
}

export function NeuActionPotentialLabWidget({ config }: WidgetProps) {
  const clipV = useId();
  const clipG = useId();
  const [i1, setI1] = useState(typeof config?.defaultI1 === "number" ? clamp(config.defaultI1, 0, 30) : 12);
  const [paired, setPaired] = useState(true);
  const [deltaT, setDeltaT] = useState(11.0);
  const [i2, setI2] = useState(18);
  const [ttx, setTtx] = useState(false);
  const [tea, setTea] = useState(false);

  const vPlot = useMemo(() => createPlot({ width: 620, height: 204, padLeft: 48, padRight: 18, padTop: 28, padBottom: 34, xMin: 0, xMax: DURATION, yMin: -88, yMax: 56 }), []);
  const gPlot = useMemo(() => createPlot({ width: 620, height: 158, padLeft: 48, padRight: 18, padTop: 24, padBottom: 34, xMin: 0, xMax: DURATION, yMin: 0, yMax: 42 }), []);
  const sim = useMemo(() => simulateHH(i1, paired, i2, deltaT, ttx, tea), [i1, paired, i2, deltaT, ttx, tea]);

  const vPath = useMemo(() => sim.samples.map((s, idx) => `${idx === 0 ? "M" : "L"}${vPlot.sx(s.t).toFixed(1)},${vPlot.sy(s.v).toFixed(1)}`).join(" "), [sim.samples, vPlot]);
  const gNaPath = useMemo(() => sim.samples.map((s, idx) => `${idx === 0 ? "M" : "L"}${gPlot.sx(s.t).toFixed(1)},${gPlot.sy(s.gNa).toFixed(1)}`).join(" "), [sim.samples, gPlot]);
  const gNaArea = useMemo(() => (sim.samples.length ? `${gNaPath} L${gPlot.sx(DURATION).toFixed(1)},${gPlot.sy(0).toFixed(1)} L${gPlot.sx(0).toFixed(1)},${gPlot.sy(0).toFixed(1)} Z` : ""), [gNaPath, gPlot, sim.samples.length]);
  const gKPath = useMemo(() => sim.samples.map((s, idx) => `${idx === 0 ? "M" : "L"}${gPlot.sx(s.t).toFixed(1)},${gPlot.sy(s.gK).toFixed(1)}`).join(" "), [sim.samples, gPlot]);

  const p2Status = !paired ? "Off" : ttx ? "Blocked (TTX)" : tea ? "Plateau (TEA)" : !sim.p1Fired ? (sim.p2Fired ? "Fired (No P1 Ref.)" : "Subthreshold") : deltaT <= 6.5 ? "Absolute Refractory" : sim.p2Fired ? (deltaT < 15 ? "Relative Ref. (Overcome)" : "Full Twin Spike") : "Relative Ref. (Blocked)";
  const p2Tone = p2Status.includes("Absolute") || p2Status.includes("Blocked") ? "cw-negative" : p2Status.includes("Overcome") || p2Status.includes("Twin") || p2Status.includes("Fired") ? "cw-positive" : "cw-contrast";
  const channelStatus = "   ·   " + (ttx ? "TTX Active" : tea ? "TEA Active" : "Intact HH Channels");

  const applyPreset = (kind: "single" | "sub" | "arp" | "rrp") => {
    setTtx(false);
    setTea(false);
    if (kind === "single") { setI1(12); setPaired(false); }
    else if (kind === "sub") { setI1(4); setPaired(false); }
    else if (kind === "arp") { setI1(12); setPaired(true); setDeltaT(5.0); setI2(35); }
    else { setI1(12); setPaired(true); setDeltaT(10.0); setI2(26); }
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Stimulus protocol presets">
          <button type="button" className="cw-btn" style={TAP} onClick={() => applyPreset("sub")}>Subthreshold</button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => applyPreset("single")}>Single Spike</button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => applyPreset("arp")}>Paired: Abs. Ref.</button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => applyPreset("rrp")}>Paired: Rel. Ref.</button>
        </div>
        <div className="cw-row" role="group" aria-label="Channel blockers and paired pulse">
          <button type="button" className="cw-btn" style={{ ...TAP, borderColor: ttx ? "var(--cw-negative)" : undefined, color: ttx ? "var(--cw-negative)" : undefined }} aria-pressed={ttx} onClick={() => setTtx((v) => !v)}>
            TTX (Block Na⁺)
          </button>
          <button type="button" className="cw-btn" style={{ ...TAP, borderColor: tea ? "var(--cw-contrast)" : undefined, color: tea ? "var(--cw-contrast)" : undefined }} aria-pressed={tea} onClick={() => setTea((v) => !v)}>
            TEA (Block K⁺)
          </button>
          <button type="button" className="cw-btn" style={TAP} aria-pressed={paired} onClick={() => setPaired((v) => !v)}>
            Pulse 2 {paired ? "On" : "Off"}
          </button>
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Pulse 1 current <CourseMath tex="I_1" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(i1, 1)} μA/cm²</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={30} step={0.5} value={i1} aria-label="Pulse 1 current amplitude" onChange={(e) => setI1(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Paired interval <CourseMath tex="\Delta t" /></span>
            <span className="cw-control-val">{paired ? `${fmtNum(deltaT, 1)} ms` : "Off"}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={4} max={20} step={0.5} value={deltaT} aria-label="Paired-pulse interval delta t" onChange={(e) => { setPaired(true); setDeltaT(Number(e.target.value)); }} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Pulse 2 current <CourseMath tex="I_2" /></span>
            <span className="cw-control-val cw-contrast">{paired ? `${fmtNum(i2, 1)} μA/cm²` : "Off"}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={40} step={0.5} value={i2} aria-label="Pulse 2 current amplitude" onChange={(e) => { setPaired(true); setI2(Number(e.target.value)); }} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox="0 0 620 204" className="cw-svg" role="img" aria-label="Hodgkin-Huxley membrane voltage trace over 30 milliseconds">
          <defs><clipPath id={clipV}><rect x={vPlot.padLeft} y={vPlot.padTop} width={vPlot.plotW} height={vPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={vPlot} xTicks={[0, 5, 10, 15, 20, 25, 30]} yTicks={[-80, -65, -40, 0, 40]} xAxisLabel="Time t (ms)" yAxisLabel="V (mV)" tickFontSize={11} labelFontSize={11.5} />
          <g clipPath={`url(#${clipV})`}>
            <rect x={vPlot.sx(PULSE_START)} y={vPlot.padTop} width={vPlot.sx(PULSE_START + PULSE_DUR) - vPlot.sx(PULSE_START)} height={vPlot.plotH} fill="var(--cw-accent-soft)" />
            {paired && <rect x={vPlot.sx(PULSE_START + deltaT)} y={vPlot.padTop} width={vPlot.sx(PULSE_START + deltaT + PULSE_DUR) - vPlot.sx(PULSE_START + deltaT)} height={vPlot.plotH} fill="var(--cw-contrast-soft)" />}
            <line x1={vPlot.padLeft} x2={vPlot.padLeft + vPlot.plotW} y1={vPlot.sy(V_REST)} y2={vPlot.sy(V_REST)} stroke="var(--cw-axis)" strokeDasharray="4 3" strokeWidth={1.1} />
            <path d={vPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} />
          </g>
          <text x={vPlot.sx(PULSE_START + 0.75)} y={vPlot.padTop + 13} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 10, fontWeight: 700 }}>P1</text>
          {paired && <text x={vPlot.sx(PULSE_START + deltaT + 0.75)} y={vPlot.padTop + 13} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 10, fontWeight: 700 }}>P2</text>}
          <text x={vPlot.padLeft + vPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>— V</tspan>
            <tspan dy={2.5} style={{ fill: "var(--cw-accent)", fontSize: 8.5 }}>m</tspan>
            <tspan dy={-2.5} style={{ fill: "var(--muted-foreground)" }}>{channelStatus}</tspan>
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 158" className="cw-svg" role="img" aria-label="Sodium and potassium channel conductances over 30 milliseconds">
          <defs><clipPath id={clipG}><rect x={gPlot.padLeft} y={gPlot.padTop} width={gPlot.plotW} height={gPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={gPlot} xTicks={[0, 5, 10, 15, 20, 25, 30]} yTicks={[0, 10, 20, 30, 40]} xAxisLabel="Time t (ms)" yAxisLabel="g (mS/cm²)" tickFontSize={11} labelFontSize={11.5} />
          <g clipPath={`url(#${clipG})`}>
            <path d={gNaArea} fill="var(--cw-accent-soft)" />
            <path d={gNaPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} />
            <path d={gKPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.1} strokeDasharray="5 3" />
          </g>
          <text x={gPlot.padLeft + gPlot.plotW} y={15} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>— g</tspan>
            <tspan dy={2.5} style={{ fill: "var(--cw-accent)", fontSize: 8.5 }}>Na</tspan>
            <tspan dy={-2.5} style={{ fill: "var(--cw-contrast)" }}>{"   --- g"}</tspan>
            <tspan dy={2.5} style={{ fill: "var(--cw-contrast)", fontSize: 8.5 }}>K</tspan>
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Pulse 1 Peak</span>
          <span className={`cw-metric-v ${sim.p1Fired ? "cw-positive" : ""}`}>{sim.p1Peak >= 0 ? "+" : ""}{fmtNum(sim.p1Peak, 1)} mV</span>
          <span className="cw-metric-k">{ttx ? "TTX abolishes upstroke" : sim.p1Fired ? "All-or-none spike!" : "Subthreshold passive decay"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Peak g<sub>Na</sub> · g<sub>K</sub></span>
          <span className="cw-metric-v cw-accent">{fmtNum(sim.peakGNa, 1)} · {fmtNum(sim.peakGK, 1)} mS/cm²</span>
          <span className="cw-metric-k">AHP trough: {fmtNum(sim.minV, 1)} mV</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Pulse 2 Outcome</span>
          <span className={`cw-metric-v ${p2Tone}`}>{p2Status}</span>
          <span className="cw-metric-k">{paired ? `Peak ${sim.p2Peak >= 0 ? "+" : ""}${fmtNum(sim.p2Peak, 1)} mV` : "Toggle Pulse 2 to test"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Na⁺ Gate h at P2</span>
          <span className="cw-metric-v">{paired ? `${(sim.hAtP2 * 100).toFixed(0)}% open` : "60% rest"}</span>
          <span className="cw-metric-k">{paired && sim.hAtP2 < 0.25 ? "Inactivation plug blocks spike" : "Channels recovering / ready"}</span>
        </div>
      </div>

      <p className="cw-note">
        4-ODE RK2 integration (<CourseMath tex="\Delta t = 0.02\text{ ms}" />): <CourseMath tex="C_m\dot{V} = I_{\text{ext}} - \bar{g}_{\text{Na}}m^3h(V - E_{\text{Na}}) - \bar{g}_{\text{K}}n^4(V - E_{\text{K}}) - g_L(V - E_L)" />. Try <strong>Paired: Abs. Ref.</strong> (<CourseMath tex="\Delta t = 5\text{ ms}" />): even <CourseMath tex="I_2 = 35\ \mu\text{A/cm}^2" /> fails while <CourseMath tex="h" /> is plugged; at <CourseMath tex="\Delta t = 10\text{ ms}" />, stronger <CourseMath tex="I_2" /> overcomes elevated threshold.
      </p>
    </div>
  );
}
