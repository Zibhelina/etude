import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const A_PLUS = 60;
const A_MINUS = 40;
const TAU_STDP = 20;
const CA_LTD_TH = 0.25;
const CA_LTP_TH = 0.85;
const BASE_EPSP = 4.0;
const BASE_AMPA = 7;

function evalStdp(dt: number, apv: boolean) {
  if (apv) return { dw: 0, ca: 0.1 };
  if (Math.abs(dt) < 0.5) return { dw: 0, ca: 0.12 };
  return dt > 0
    ? { dw: A_PLUS * Math.exp(-dt / TAU_STDP), ca: 0.12 + 1.48 * Math.exp(-dt / 24) }
    : { dw: -A_MINUS * Math.exp(dt / TAU_STDP), ca: 0.12 + 0.62 * Math.exp(dt / 24) };
}

function evalFreq(freqHz: number, apv: boolean) {
  if (apv) return { dw: 0, ca: 0.1 };
  const lf = Math.log10(Math.max(0.1, freqHz));
  const ca = 0.1 + 1.5 / (1 + Math.exp(-(lf - 1.0) * 1.65));
  let dw = 0;
  if (ca > CA_LTD_TH && ca < CA_LTP_TH) dw = -36 * Math.sin(Math.PI * ((ca - CA_LTD_TH) / (CA_LTP_TH - CA_LTD_TH)));
  else if (ca >= CA_LTP_TH) dw = 62 * (1 - Math.exp(-3.4 * ((ca - CA_LTP_TH) / 0.75)));
  return { dw, ca };
}

const epspWaveform = (t: number, amp: number) => (t <= 4 ? 0 : amp * ((t - 4) / 6.0) * Math.exp(1 - (t - 4) / 6.0));

export function NeuLtpPlasticityLabWidget({ config }: WidgetProps) {
  const clipTop = useId();
  const clipEpsp = useId();
  const topSvgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const [tab, setTab] = useState<"stdp" | "freq">(config?.defaultTab === "freq" ? "freq" : "stdp");
  const [deltaT, setDeltaT] = useState(10);
  const [freqLog, setFreqLog] = useState(2.0);
  const [apv, setApv] = useState(false);

  const freqHz = Math.pow(10, freqLog);
  const state = useMemo(() => (tab === "stdp" ? evalStdp(deltaT, apv) : evalFreq(freqHz, apv)), [tab, deltaT, freqHz, apv]);

  const ampaCount = clamp(Math.round(BASE_AMPA * (1 + state.dw / 100)), 2, 12);
  const afterEpsp = BASE_EPSP * (1 + state.dw / 100);
  const regime = apv ? "NMDA Blocked (APV)" : state.dw > 5 ? "CaMKII → LTP" : state.dw < -5 ? "Calcineurin → LTD" : "Subthreshold / Neutral";
  const toneVar = apv ? "var(--muted-foreground)" : state.dw > 5 ? "var(--cw-positive)" : state.dw < -5 ? "var(--cw-negative)" : "var(--cw-accent)";
  const toneCls = apv ? "" : state.dw > 5 ? "cw-positive" : state.dw < -5 ? "cw-negative" : "cw-accent";

  const topPlot = useMemo(
    () => createPlot({ width: 620, height: 198, padLeft: 50, padRight: 20, padTop: 28, padBottom: 38, xMin: tab === "stdp" ? -60 : -1, xMax: tab === "stdp" ? 60 : 2, yMin: -50, yMax: 70 }),
    [tab],
  );
  const epspPlot = useMemo(() => createPlot({ width: 306, height: 196, padLeft: 44, padRight: 14, padTop: 26, padBottom: 34, xMin: 0, xMax: 36, yMin: 0, yMax: 7.5 }), []);

  const topCurves = useMemo(() => {
    if (tab === "stdp") {
      const posPts: string[] = [];
      const negPts: string[] = [];
      for (let t = 1; t <= 60; t++) posPts.push(`${posPts.length === 0 ? "M" : "L"}${topPlot.sx(t).toFixed(1)},${topPlot.sy(evalStdp(t, apv).dw).toFixed(1)}`);
      for (let t = -60; t <= -1; t++) negPts.push(`${negPts.length === 0 ? "M" : "L"}${topPlot.sx(t).toFixed(1)},${topPlot.sy(evalStdp(t, apv).dw).toFixed(1)}`);
      const y0 = topPlot.sy(0).toFixed(1);
      return {
        posLine: posPts.join(" "),
        negLine: negPts.join(" "),
        posArea: `${posPts.join(" ")} L${topPlot.sx(60).toFixed(1)},${y0} L${topPlot.sx(1).toFixed(1)},${y0} Z`,
        negArea: `${negPts.join(" ")} L${topPlot.sx(-1).toFixed(1)},${y0} L${topPlot.sx(-60).toFixed(1)},${y0} Z`,
        freqLine: "",
      };
    }
    const fPts = Array.from({ length: 121 }, (_, i) => {
      const lf = -1 + (3 * i) / 120;
      return `${i === 0 ? "M" : "L"}${topPlot.sx(lf).toFixed(1)},${topPlot.sy(evalFreq(Math.pow(10, lf), apv).dw).toFixed(1)}`;
    });
    return { posLine: "", negLine: "", posArea: "", negArea: "", freqLine: fPts.join(" ") };
  }, [tab, apv, topPlot]);

  const buildEpspPath = (amp: number) =>
    Array.from({ length: 91 }, (_, i) => {
      const t = (36 * i) / 90;
      return `${i === 0 ? "M" : "L"}${epspPlot.sx(t).toFixed(1)},${epspPlot.sy(epspWaveform(t, amp)).toFixed(1)}`;
    }).join(" ");

  const epspBeforePath = useMemo(() => buildEpspPath(BASE_EPSP), [epspPlot]);
  const epspAfterPath = useMemo(() => buildEpspPath(afterEpsp), [epspPlot, afterEpsp]);

  const updateFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = topSvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const xVal = topPlot.invX(((e.clientX - rect.left) / rect.width) * topPlot.width);
    if (tab === "stdp") {
      const rounded = clamp(Math.round(xVal), -60, 60);
      setDeltaT(rounded === 0 ? 1 : rounded);
    } else {
      setFreqLog(clamp(Math.round(xVal * 20) / 20, -1, 2));
    }
  };

  const curX = tab === "stdp" ? topPlot.sx(deltaT) : topPlot.sx(freqLog);
  const curY = topPlot.sy(state.dw);
  const spineR = 46 + (ampaCount - BASE_AMPA) * 2.2;
  const caBarW = clamp((state.ca / 1.7) * 240, 2, 240);
  const afterLegend = "   — After " + fmtNum(afterEpsp, 1) + " mV";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Synaptic plasticity protocol" style={{ borderBottom: 0 }}>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "stdp"} onClick={() => setTab("stdp")}>STDP Timing (Δt)</button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "freq"} onClick={() => setTab("freq")}>Frequency (Ca²⁺)</button>
        </div>
        <button type="button" className="cw-btn" style={{ ...TAP, borderColor: apv ? "var(--cw-negative)" : undefined, color: apv ? "var(--cw-negative)" : undefined }} aria-pressed={apv} onClick={() => setApv((v) => !v)}>
          {apv ? "APV Active (NMDA Blocked)" : "Apply APV (Block NMDA)"}
        </button>
      </div>

      {tab === "stdp" ? (
        <div className="cw-row-between">
          <div className="cw-row" role="group" aria-label="STDP timing presets">
            <button type="button" className="cw-btn" style={TAP} onClick={() => setDeltaT(10)}>Pre→Post (+10 ms)</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setDeltaT(-10)}>Post→Pre (−10 ms)</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setDeltaT(45)}>Far (+45 ms)</button>
          </div>
          <div className="cw-control" style={{ flex: "1 1 210px" }}>
            <div className="cw-control-head">
              <span className="cw-control-label">Spike interval <CourseMath tex="\Delta t = t_{\text{post}} - t_{\text{pre}}" /></span>
              <span className={`cw-control-val ${toneCls}`}>{deltaT > 0 ? `+${deltaT}` : deltaT} ms</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={-60} max={60} step={1} value={deltaT} aria-label="STDP spike timing interval delta t" onChange={(e) => setDeltaT(Number(e.target.value))} />
          </div>
        </div>
      ) : (
        <div className="cw-row-between">
          <div className="cw-row" role="group" aria-label="Frequency protocol presets">
            <button type="button" className="cw-btn" style={TAP} onClick={() => setFreqLog(0)}>1 Hz LFS (LTD)</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setFreqLog(0.48)}>3 Hz Peak LTD</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setFreqLog(1)}>10 Hz Neutral</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setFreqLog(2)}>100 Hz Tetanus</button>
          </div>
          <div className="cw-control" style={{ flex: "1 1 200px" }}>
            <div className="cw-control-head">
              <span className="cw-control-label">Stimulation frequency <CourseMath tex="f" /></span>
              <span className={`cw-control-val ${toneCls}`}>{freqHz >= 10 ? freqHz.toFixed(0) : freqHz.toFixed(1)} Hz</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={-1} max={2} step={0.05} value={freqLog} aria-label="Presynaptic stimulation frequency" onChange={(e) => setFreqLog(Number(e.target.value))} />
          </div>
        </div>
      )}

      <div className="cw-stage cw-stage-stack">
        <svg
          ref={topSvgRef}
          viewBox="0 0 620 198"
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Synaptic weight change curve across STDP timing or stimulation frequency"
          onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateFromPointer(e); }}
          onPointerMove={(e) => { if (draggingRef.current) updateFromPointer(e); }}
          onPointerUp={() => { draggingRef.current = false; }}
          onPointerCancel={() => { draggingRef.current = false; }}
        >
          <defs><clipPath id={clipTop}><rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes
            plot={topPlot}
            xTicks={tab === "stdp" ? [-60, -40, -20, 0, 20, 40, 60] : [-1, 0, 1, 2]}
            yTicks={[-40, -20, 0, 20, 40, 60]}
            xAxisLabel={tab === "stdp" ? "Δt = t(post) − t(pre) (ms · drag plot)" : "log Frequency (0 = 1 Hz, 1 = 10 Hz, 2 = 100 Hz)"}
            xAxisLabelAlign="center"
            yAxisLabel="Δw (%)"
            tickFontSize={11}
            labelFontSize={11.5}
          />
          <g clipPath={`url(#${clipTop})`}>
            {tab === "stdp" ? (
              <>
                <path d={topCurves.posArea} fill="var(--cw-accent-soft)" />
                <path d={topCurves.negArea} fill="var(--cw-contrast-soft)" />
                <path d={topCurves.posLine} fill="none" stroke="var(--cw-positive)" strokeWidth={2.4} />
                <path d={topCurves.negLine} fill="none" stroke="var(--cw-negative)" strokeWidth={2.4} />
              </>
            ) : (
              <path d={topCurves.freqLine} fill="none" stroke="var(--cw-accent)" strokeWidth={2.5} />
            )}
            <line x1={curX} x2={curX} y1={topPlot.padTop} y2={topPlot.padTop + topPlot.plotH} stroke="var(--cw-axis)" strokeDasharray="3 3" strokeWidth={1.1} />
            <circle cx={curX} cy={curY} r={5.8} fill={toneVar} stroke="var(--card)" strokeWidth={2} />
          </g>
          <text x={topPlot.padLeft + 10} y={topPlot.padTop + 15} className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 10.5, fontWeight: 600 }}>
            {tab === "stdp" ? "Acausal (Post→Pre): LTD" : "Low Freq (1–5 Hz): LTD"}
          </text>
          <text x={topPlot.padLeft + topPlot.plotW - 8} y={topPlot.padTop + 15} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 10.5, fontWeight: 600 }}>
            {tab === "stdp" ? "Causal (Pre→Post): LTP" : "High Freq (50–100 Hz): LTP"}
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 196" className="cw-svg" role="img" aria-label="Dendritic spine AMPA receptor density, calcium threshold bar, and before-versus-after EPSP trace">
          <defs><clipPath id={clipEpsp}><rect x={epspPlot.padLeft} y={epspPlot.padTop} width={epspPlot.plotW} height={epspPlot.plotH} /></clipPath></defs>
          <text x={16} y={18} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>Dendritic Spine: {ampaCount} / 12 AMPA Slots</text>
          <path d={`M 134,132 L 134,106 C ${134 - spineR},106 ${134 - spineR},34 152,34 C ${170 + spineR},34 ${170 + spineR},106 170,106 L 170,132`} fill="var(--card)" stroke={toneVar} strokeWidth={1.8} />
          <text x={152} y={84} textAnchor="middle" className="cw-svg-tag" style={{ fill: toneVar, fontSize: 9.8, fontWeight: 700 }}>
            {apv ? "NMDA Blocked" : state.ca >= CA_LTP_TH ? "Mg²⁺ Out → CaMKII" : state.ca > CA_LTD_TH ? "Modest Ca²⁺ → PP2B" : "Mg²⁺ Plugged"}
          </text>
          {Array.from({ length: 12 }, (_, idx) => {
            const active = idx < ampaCount;
            return <rect key={idx} x={101.4 + idx * 8.8} y={29} width={5.2} height={11} rx={1.5} fill={active ? toneVar : "var(--card)"} stroke={active ? toneVar : "var(--cw-hairline)"} strokeWidth={1} />;
          })}

          <text x={16} y={154} className="cw-svg-tag" style={{ fontSize: 10.5 }}>Spine [Ca²⁺]: {fmtNum(state.ca, 2)} μM</text>
          <text x={256} y={154} textAnchor="end" className="cw-svg-tag" style={{ fill: toneVar, fontSize: 10.5, fontWeight: 700 }}>
            {apv ? "NMDA Blocked" : state.ca >= CA_LTP_TH ? "LTP (CaMKII)" : state.ca > CA_LTD_TH ? "LTD (PP2B)" : "Baseline"}
          </text>
          <rect x={16} y={160} width={240} height={14} rx={2} fill="var(--card)" stroke="var(--cw-hairline)" />
          <rect x={16} y={160} width={caBarW} height={14} rx={2} fill={toneVar} />
          <line x1={16 + (CA_LTD_TH / 1.7) * 240} x2={16 + (CA_LTD_TH / 1.7) * 240} y1={156} y2={178} stroke="var(--cw-negative)" strokeWidth={1.4} />
          <line x1={16 + (CA_LTP_TH / 1.7) * 240} x2={16 + (CA_LTP_TH / 1.7) * 240} y1={156} y2={178} stroke="var(--cw-positive)" strokeWidth={1.4} />
          <text x={16 + (CA_LTD_TH / 1.7) * 240} y={190} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 9.5 }}>LTD θ</text>
          <text x={16 + (CA_LTP_TH / 1.7) * 240} y={190} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 9.5 }}>LTP θ</text>
          <line x1={296} x2={296} y1={12} y2={186} stroke="var(--cw-hairline)" />

          <g transform="translate(306, 0)">
            <PlotGridAndAxes plot={epspPlot} xTicks={[0, 10, 20, 30]} yTicks={[0, 2, 4, 6]} xAxisLabel="Time (ms)" xAxisLabelAlign="center" yAxisLabel="EPSP (mV)" tickFontSize={10.5} labelFontSize={11} />
            <g clipPath={`url(#${clipEpsp})`}>
              <path d={epspBeforePath} fill="none" stroke="var(--cw-axis)" strokeWidth={1.8} strokeDasharray="4 3" />
              <path d={epspAfterPath} fill="none" stroke={toneVar} strokeWidth={2.5} />
            </g>
            <text x={epspPlot.padLeft + epspPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5 }}>
              <tspan style={{ fill: "var(--muted-foreground)" }}>--- Before {fmtNum(BASE_EPSP, 1)} mV</tspan>
              <tspan style={{ fill: toneVar, fontWeight: 700 }}>{afterLegend}</tspan>
            </text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Synaptic Weight Δw</span>
          <span className={`cw-metric-v ${toneCls}`}>{state.dw >= 0 ? "+" : ""}{fmtNum(state.dw, 1)}%</span>
          <span className="cw-metric-k">{regime}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Spine Peak [Ca²⁺]</span>
          <span className="cw-metric-v">{fmtNum(state.ca, 2)} μM</span>
          <span className="cw-metric-k">LTD ≥ 0.25 · LTP ≥ 0.85 μM</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Postsynaptic AMPA</span>
          <span className={`cw-metric-v ${toneCls}`}>{ampaCount} receptors</span>
          <span className="cw-metric-k">{ampaCount > BASE_AMPA ? `+${ampaCount - BASE_AMPA} inserted` : ampaCount < BASE_AMPA ? `${ampaCount - BASE_AMPA} endocytosed` : "Baseline density (7)"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">EPSP Amplitude</span>
          <span className="cw-metric-v">{fmtNum(BASE_EPSP, 1)} → {fmtNum(afterEpsp, 1)} mV</span>
          <span className="cw-metric-k">{apv ? "APV prevents plasticity" : "Measured at soma"}</span>
        </div>
      </div>

      <p className="cw-note">
        Asymmetric STDP obeys <CourseMath tex="\Delta w(\Delta t) = +60\%\,e^{-\Delta t/20}" /> for <CourseMath tex="\Delta t > 0" /> and <CourseMath tex="-40\%\,e^{\Delta t/20}" /> for <CourseMath tex="\Delta t < 0" />. NMDA coincidence detection translates spike timing or stimulation frequency into spine <CourseMath tex="[\text{Ca}^{2+}]" />: moderate entry recruits <strong>calcineurin (LTD)</strong>, while large bursts activate <strong>CaMKII (LTP)</strong> to insert AMPA receptors.
      </p>
    </div>
  );
}
