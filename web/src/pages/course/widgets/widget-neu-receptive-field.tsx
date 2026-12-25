import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

const TAP = { minHeight: 44 };
const BASE_RGC_HZ = 20;
const SIG_C = 0.72;
const SIG_S = 1.62;
const K_SURROUND = 0.19;
const DOG_SCALE = 38.0;
const R_ZERO = Math.sqrt(Math.log(1 / K_SURROUND) / (1 / (2 * SIG_C * SIG_C) - 1 / (2 * SIG_S * SIG_S)));

function evalRetinalDoG(sx: number, sy: number, r: number) {
  if (r <= 0.05) return { excHz: 0, inhHz: 0, rate: BASE_RGC_HZ };
  const n = 22;
  const dx = (2 * r) / n;
  const dA = dx * dx;
  let exc = 0;
  let inh = 0;
  for (let i = 0; i < n; i++) {
    const x = sx - r + (i + 0.5) * dx;
    for (let j = 0; j < n; j++) {
      const y = sy - r + (j + 0.5) * dx;
      if ((x - sx) ** 2 + (y - sy) ** 2 > r * r) continue;
      const r2 = x * x + y * y;
      exc += Math.exp(-r2 / (2 * SIG_C * SIG_C)) * dA;
      inh += K_SURROUND * Math.exp(-r2 / (2 * SIG_S * SIG_S)) * dA;
    }
  }
  const excHz = exc * DOG_SCALE;
  const inhHz = inh * DOG_SCALE;
  return { excHz, inhHz, rate: clamp(BASE_RGC_HZ + excHz - inhHz, 0, 100) };
}

function evalV1SimpleCell(thetaDeg: number, prefDeg: number): number {
  const th = (thetaDeg * Math.PI) / 180;
  const pr = (prefDeg * Math.PI) / 180;
  const cosT = Math.cos(th), sinT = Math.sin(th), cosP = Math.cos(pr), sinP = Math.sin(pr);
  const dU = 4.6 / 20, dV = 0.9 / 7;
  let sum = 0;
  for (let i = 0; i < 20; i++) {
    const u = -2.3 + (i + 0.5) * dU;
    for (let j = 0; j < 7; j++) {
      const v = -0.45 + (j + 0.5) * dV;
      const x = u * cosT - v * sinT;
      const y = u * sinT + v * cosT;
      const xp = x * cosP + y * sinP;
      const yp = -x * sinP + y * cosP;
      sum += Math.exp(-(xp * xp) / 7.22 - (yp * yp) / 2.645) * Math.cos(2.1 * yp) * dU * dV;
    }
  }
  return clamp(5 + 34 * sum, 0, 100);
}

function deterministicSpikes(rateHz: number, windowMs = 500): number[] {
  if (rateHz < 1.5) return [];
  const isi = 1000 / rateHz;
  const spikes: number[] = [];
  for (let k = 0; k < 60; k++) {
    const t = (k + 0.5) * isi + Math.sin(k * 2.37) * Math.min(isi * 0.16, 4);
    if (t >= 4 && t <= windowMs - 4) spikes.push(t);
  }
  return spikes;
}

export function NeuReceptiveFieldLabWidget({ config }: WidgetProps) {
  const clipRf = useId();
  const clipV1 = useId();
  const clipTune = useId();
  const rfSvgRef = useRef<SVGSVGElement | null>(null);
  const v1SvgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const [tab, setTab] = useState<"retina" | "v1">(config?.defaultTab === "v1" ? "v1" : "retina");
  const [spotX, setSpotX] = useState(0);
  const [spotY, setSpotY] = useState(0);
  const [spotR, setSpotR] = useState(1.4);
  const [barDeg, setBarDeg] = useState(90);
  const [prefDeg, setPrefDeg] = useState(90);

  const dog = useMemo(() => evalRetinalDoG(spotX, spotY, spotR), [spotX, spotY, spotR]);
  const peakCenterRate = useMemo(() => evalRetinalDoG(0, 0, 1.4).rate, []);
  const spikes = useMemo(() => deterministicSpikes(dog.rate), [dog.rate]);
  const v1Rate = useMemo(() => evalV1SimpleCell(barDeg, prefDeg), [barDeg, prefDeg]);
  const v1TunePlot = useMemo(() => createPlot({ width: 340, height: 256, padLeft: 46, padRight: 16, padTop: 28, padBottom: 40, xMin: 0, xMax: 180, yMin: 0, yMax: 105 }), []);

  const v1Curve = useMemo(() => {
    const pts: Array<[number, number]> = [];
    for (let a = 0; a <= 180; a += 3) pts.push([a, evalV1SimpleCell(a, prefDeg)]);
    const line = pts.map(([a, r], idx) => `${idx === 0 ? "M" : "L"}${v1TunePlot.sx(a).toFixed(1)},${v1TunePlot.sy(r).toFixed(1)}`).join(" ");
    const area = `${line} L${v1TunePlot.sx(180).toFixed(1)},${v1TunePlot.sy(0).toFixed(1)} L${v1TunePlot.sx(0).toFixed(1)},${v1TunePlot.sy(0).toFixed(1)} Z`;
    return { line, area };
  }, [prefDeg, v1TunePlot]);

  const rfCx = 146, rfCy = 134, rfScale = 27.5;

  const updateSpot = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = rfSvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const xPx = ((e.clientX - rect.left) / rect.width) * 620;
    const yPx = ((e.clientY - rect.top) / rect.height) * 256;
    if (xPx > 292) return;
    setSpotX(clamp(Math.round(((xPx - rfCx) / rfScale) * 10) / 10, -3.2, 3.2));
    setSpotY(clamp(Math.round(((rfCy - yPx) / rfScale) * 10) / 10, -3.2, 3.2));
  };

  const updateAngle = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = v1SvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const xPx = ((e.clientX - rect.left) / rect.width) * 620;
    const yPx = ((e.clientY - rect.top) / rect.height) * 256;
    if (xPx > 272) return;
    const deg = Math.round(((Math.atan2(rfCy - yPx, xPx - 136) * 180) / Math.PI + 360) % 180);
    setBarDeg(clamp(Math.round(deg / 2) * 2, 0, 180));
  };

  const angDiff = Math.min(Math.abs(barDeg - prefDeg), 180 - Math.abs(barDeg - prefDeg));
  const suppressionPct = Math.max(0, Math.round((1 - dog.rate / peakCenterRate) * 100));
  const dogTone = dog.rate >= 45 ? "var(--cw-positive)" : dog.rate < 18 ? "var(--cw-negative)" : "var(--cw-accent)";

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Visual receptive field stage">
        <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "retina"} onClick={() => setTab("retina")}>Retinal ON-Center</button>
        <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "v1"} onClick={() => setTab("v1")}>V1 Orientation</button>
      </div>

      {tab === "retina" ? (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Retinal spotlight presets">
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setSpotX(0); setSpotY(0); setSpotR(1.4); }}>Center Spot</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setSpotX(2.3); setSpotY(0); setSpotR(1.2); }}>Surround Hit</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setSpotX(0); setSpotY(0); setSpotR(4.0); }}>Full Field</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setSpotX(0); setSpotY(0); setSpotR(0.05); }}>Dark</button>
            </div>
            <span className="cw-control-label">Drag spotlight on retinal map</span>
          </div>

          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Spotlight radius <CourseMath tex="r" /></span>
                <span className="cw-control-val cw-accent">{fmtNum(spotR, 1)}°</span>
              </div>
              <input type="range" className="cw-slider" style={TAP} min={0.1} max={4.2} step={0.1} value={spotR} aria-label="Spotlight radius in visual degrees" onChange={(e) => setSpotR(Number(e.target.value))} />
            </div>
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Spotlight offset <CourseMath tex="x" /></span>
                <span className="cw-control-val">({fmtNum(spotX, 1)}°, {fmtNum(spotY, 1)}°)</span>
              </div>
              <input type="range" className="cw-slider" style={TAP} min={-3.2} max={3.2} step={0.1} value={spotX} aria-label="Spotlight horizontal position" onChange={(e) => setSpotX(Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-stage cw-stage-interactive">
            <svg
              ref={rfSvgRef}
              viewBox="0 0 620 256"
              className="cw-svg"
              role="img"
              aria-label="ON-center OFF-surround retinal ganglion cell receptive field with draggable light spotlight and firing-rate meter"
              onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateSpot(e); }}
              onPointerMove={(e) => { if (draggingRef.current) updateSpot(e); }}
              onPointerUp={() => { draggingRef.current = false; }}
              onPointerCancel={() => { draggingRef.current = false; }}
            >
              <defs><clipPath id={clipRf}><circle cx={rfCx} cy={rfCy} r={108} /></clipPath></defs>
              <text x={146} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>ON-Center / OFF-Surround RF (Drag Light)</text>
              <circle cx={rfCx} cy={rfCy} r={108} fill="var(--card)" stroke="var(--cw-hairline)" />
              <circle cx={rfCx} cy={rfCy} r={3.2 * rfScale} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.3} strokeDasharray="4 3" />
              <circle cx={rfCx} cy={rfCy} r={R_ZERO * rfScale} fill="var(--cw-accent-soft)" stroke="var(--cw-accent)" strokeWidth={1.8} />
              <text x={rfCx} y={rfCy + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 13, fontWeight: 700 }}>+</text>
              {[0, 90, 180, 270].map((a) => {
                const rad = (a * Math.PI) / 180;
                return <text key={a} x={rfCx + Math.cos(rad) * 66} y={rfCy + Math.sin(rad) * 66 + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 13, fontWeight: 700 }}>−</text>;
              })}
              <g clipPath={`url(#${clipRf})`}>
                <circle cx={rfCx + spotX * rfScale} cy={rfCy - spotY * rfScale} r={Math.max(4, spotR * rfScale)} fill="var(--cw-accent-fill)" stroke="var(--foreground)" strokeWidth={2} strokeDasharray="5 3" />
                <circle cx={rfCx + spotX * rfScale} cy={rfCy - spotY * rfScale} r={4.2} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.5} />
              </g>
              <line x1={296} x2={296} y1={14} y2={244} stroke="var(--cw-hairline)" />

              <text x={316} y={24} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>RGC Firing Rate</text>
              <text x={602} y={24} textAnchor="end" className="cw-svg-tag" style={{ fill: dogTone, fontSize: 14, fontWeight: 700 }}>{fmtNum(dog.rate, 1)} Hz</text>
              <rect x={316} y={40} width={286} height={24} rx={3} fill="var(--card)" stroke="var(--cw-hairline)" />
              <rect x={316} y={40} width={(dog.rate / 100) * 286} height={24} rx={3} fill={dogTone} />
              <line x1={316 + (BASE_RGC_HZ / 100) * 286} x2={316 + (BASE_RGC_HZ / 100) * 286} y1={35} y2={70} stroke="var(--foreground)" strokeWidth={1.3} strokeDasharray="3 2" />
              <text x={316 + (BASE_RGC_HZ / 100) * 286 + 4} y={81} className="cw-svg-tag" style={{ fontSize: 10 }}>Baseline 20 Hz</text>

              <text x={316} y={108} className="cw-svg-tag" style={{ fontSize: 11 }}>Center Excitation (+)</text>
              <text x={602} y={108} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 11, fontWeight: 600 }}>+{fmtNum(dog.excHz, 1)} Hz</text>
              <rect x={316} y={114} width={286} height={11} rx={2} fill="var(--card)" stroke="var(--cw-hairline)" />
              <rect x={316} y={114} width={clamp((dog.excHz / 130) * 286, 0, 286)} height={11} rx={2} fill="var(--cw-accent)" />

              <text x={316} y={146} className="cw-svg-tag" style={{ fontSize: 11 }}>Surround Inhibition (−)</text>
              <text x={602} y={146} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 11, fontWeight: 600 }}>−{fmtNum(dog.inhHz, 1)} Hz</text>
              <rect x={316} y={152} width={286} height={11} rx={2} fill="var(--card)" stroke="var(--cw-hairline)" />
              <rect x={316} y={152} width={clamp((dog.inhHz / 130) * 286, 0, 286)} height={11} rx={2} fill="var(--cw-contrast)" />

              <text x={316} y={190} className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--foreground)" }}>Optic Nerve Spike Train (500 ms)</text>
              <rect x={316} y={198} width={286} height={38} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
              <line x1={322} x2={596} y1={226} y2={226} stroke="var(--cw-grid)" strokeWidth={1.2} />
              {spikes.map((tMs, idx) => <line key={idx} x1={322 + (tMs / 500) * 274} x2={322 + (tMs / 500) * 274} y1={206} y2={226} stroke="var(--cw-accent)" strokeWidth={1.8} />)}
              {spikes.length === 0 && <text x={459} y={221} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 11, fontWeight: 600 }}>Silenced by OFF-surround inhibition</text>}
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Net RGC Firing Rate</span>
              <span className={`cw-metric-v ${dog.rate >= 45 ? "cw-positive" : dog.rate < 18 ? "cw-negative" : "cw-accent"}`}>{fmtNum(dog.rate, 1)} Hz</span>
              <span className="cw-metric-k">{dog.rate >= 65 ? "Optimal center match!" : dog.rate < 18 ? "Suppressed below rest" : "Partial / suppressed response"}</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Center vs Surround</span>
              <span className="cw-metric-v">+{fmtNum(dog.excHz, 1)} / −{fmtNum(dog.inhHz, 1)} Hz</span>
              <span className="cw-metric-k">Zero-crossing r<sub>0</sub> = {fmtNum(R_ZERO, 2)}°</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Suppression vs Peak</span>
              <span className="cw-metric-v cw-contrast">{suppressionPct}%</span>
              <span className="cw-metric-k">Peak center burst: {fmtNum(peakCenterRate, 1)} Hz</span>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Preferred V1 orientation presets">
              {[0, 45, 90, 135].map((deg) => (
                <button key={deg} type="button" className="cw-btn" style={TAP} aria-pressed={prefDeg === deg} onClick={() => setPrefDeg(deg)}>Pref {deg}°</button>
              ))}
            </div>
            <span className="cw-control-label">Drag dial or slide bar angle <CourseMath tex="\theta" /></span>
          </div>

          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Stimulus bar angle <CourseMath tex="\theta" /></span>
                <span className="cw-control-val cw-accent">{barDeg}°</span>
              </div>
              <input type="range" className="cw-slider" style={TAP} min={0} max={180} step={2} value={barDeg} aria-label="Stimulus bar orientation in degrees" onChange={(e) => setBarDeg(Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-stage cw-stage-interactive">
            <svg
              ref={v1SvgRef}
              viewBox="0 0 620 256"
              className="cw-svg"
              role="img"
              aria-label="V1 simple cell Gabor receptive field with rotatable bar stimulus and live orientation tuning curve"
              onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateAngle(e); }}
              onPointerMove={(e) => { if (draggingRef.current) updateAngle(e); }}
              onPointerUp={() => { draggingRef.current = false; }}
              onPointerCancel={() => { draggingRef.current = false; }}
            >
              <defs>
                <clipPath id={clipV1}><circle cx={136} cy={134} r={96} /></clipPath>
                <clipPath id={clipTune}><rect x={v1TunePlot.padLeft} y={v1TunePlot.padTop} width={v1TunePlot.plotW} height={v1TunePlot.plotH} /></clipPath>
              </defs>
              <text x={136} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>V1 Simple Cell Gabor RF (Rotate Bar)</text>
              <circle cx={136} cy={134} r={96} fill="var(--card)" stroke="var(--cw-hairline)" />
              <g clipPath={`url(#${clipV1})`} transform={`translate(136, 134) rotate(${-prefDeg})`}>
                <ellipse cx={0} cy={-38} rx={72} ry={18} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.1} strokeDasharray="3 3" />
                <ellipse cx={0} cy={38} rx={72} ry={18} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.1} strokeDasharray="3 3" />
                <ellipse cx={0} cy={0} rx={76} ry={18} fill="var(--cw-accent-soft)" stroke="var(--cw-accent)" strokeWidth={1.6} />
                <text x={0} y={4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>+</text>
                <text x={0} y={-34} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>−</text>
                <text x={0} y={42} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>−</text>
              </g>
              <g transform={`translate(136, 134) rotate(${-barDeg})`}>
                <rect x={-78} y={-10} width={156} height={20} rx={3} fill="var(--cw-accent-fill)" stroke="var(--foreground)" strokeWidth={2} />
                <circle cx={78} cy={0} r={5} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.5} />
              </g>
              <text x={242} y={138} className="cw-svg-tick" style={{ fontSize: 10 }}>0°</text>
              <text x={136} y={33} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 10 }}>90°</text>
              <line x1={266} x2={266} y1={14} y2={244} stroke="var(--cw-hairline)" />

              <g transform="translate(274, 0)">
                <PlotGridAndAxes plot={v1TunePlot} xTicks={[0, 45, 90, 135, 180]} yTicks={[0, 25, 50, 75, 100]} xAxisLabel="Bar Orientation θ (deg)" xAxisLabelAlign="center" yAxisLabel="Firing Rate (Hz)" tickFontSize={11} labelFontSize={11.5} />
                <g clipPath={`url(#${clipTune})`}>
                  <line x1={v1TunePlot.sx(prefDeg)} x2={v1TunePlot.sx(prefDeg)} y1={v1TunePlot.padTop} y2={v1TunePlot.sy(0)} stroke="var(--cw-axis)" strokeDasharray="4 3" strokeWidth={1.2} />
                  <path d={v1Curve.area} fill="var(--cw-accent-soft)" />
                  <path d={v1Curve.line} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} />
                  <circle cx={v1TunePlot.sx(barDeg)} cy={v1TunePlot.sy(v1Rate)} r={5.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={2} />
                </g>
                <text x={v1TunePlot.padLeft + v1TunePlot.plotW} y={17} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 11, fontWeight: 600 }}>
                  θ = {barDeg}° → {fmtNum(v1Rate, 1)} Hz
                </text>
              </g>
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">V1 Firing Rate</span>
              <span className={`cw-metric-v ${v1Rate >= 70 ? "cw-positive" : "cw-accent"}`}>{fmtNum(v1Rate, 1)} Hz</span>
              <span className="cw-metric-k">{angDiff <= 10 ? "Aligned with preferred axis!" : angDiff >= 65 ? "Null / orthogonal orientation" : "Partial flank overlap"}</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Orientation Mismatch</span>
              <span className="cw-metric-v">{angDiff}°</span>
              <span className="cw-metric-k">Preferred axis: {prefDeg}°</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Hubel–Wiesel Mechanism</span>
              <span className="cw-metric-v">Aligned LGN ON/OFF</span>
              <span className="cw-metric-k">Elongated Gabor selectivity</span>
            </div>
          </div>
        </>
      )}

      <p className="cw-note">
        Retinal ganglion cells compute a Difference-of-Gaussians (<CourseMath tex="\text{DoG}(r) = e^{-r^2/2\sigma_c^2} - k\,e^{-r^2/2\sigma_s^2}" />), suppressing uniform full-field light while amplifying local edges. In primary visual cortex (V1), pooling aligned LGN receptive fields builds an elongated Gabor simple cell sharply tuned to bar orientation <CourseMath tex="\theta" />.
      </p>
    </div>
  );
}
