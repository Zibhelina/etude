import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  samplePath,
  type WidgetProps,
} from "./calc-plot";

const V_RMS = 12; // 12 V RMS AC source
const F_MIN = 20;
const F_MAX = 400;

function vecArrow(x1: number, y1: number, x2: number, y2: number, head = 6) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 3) return null;
  const ux = dx / len;
  const uy = dy / len;
  const hx1 = x2 - ux * head - uy * (head * 0.55);
  const hy1 = y2 - uy * head + ux * (head * 0.55);
  const hx2 = x2 - ux * head + uy * (head * 0.55);
  const hy2 = y2 - uy * head - ux * (head * 0.55);
  return `M${hx1.toFixed(1)},${hy1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}L${hx2.toFixed(1)},${hy2.toFixed(1)}`;
}

export function EmCircuitRlcWidget({ config }: WidgetProps) {
  const clipId = useId();
  const [freq, setFreq] = useState<number>(typeof config?.defaultFreq === "number" ? clamp(config.defaultFreq, F_MIN, F_MAX) : 195);
  const [res, setRes] = useState<number>(typeof config?.defaultR === "number" ? clamp(config.defaultR, 10, 150) : 40);
  const [indMh, setIndMh] = useState<number>(typeof config?.defaultL === "number" ? clamp(config.defaultL, 30, 200) : 100);
  const [capUf, setCapUf] = useState<number>(typeof config?.defaultC === "number" ? clamp(config.defaultC, 6, 40) : 10);
  const [dragging, setDragging] = useState(false);

  const lH = indMh * 1e-3;
  const cF = capUf * 1e-6;
  const f0 = 1 / (2 * Math.PI * Math.sqrt(lH * cF));
  const omega = 2 * Math.PI * freq;
  const xL = omega * lH;
  const xC = 1 / (omega * cF);
  const xNet = xL - xC;
  const zMag = Math.hypot(res, xNet);
  const currentA = V_RMS / zMag;
  const currentMa = currentA * 1000;
  const peakMa = (V_RMS / res) * 1000;
  const phiRad = Math.atan2(xNet, res);
  const phiDeg = (phiRad * 180) / Math.PI;
  const cosPhi = res / zMag;
  const qFactor = (1 / res) * Math.sqrt(lH / cF);
  const bwHz = f0 / qFactor;

  const vR = currentA * res;
  const vL = currentA * xL;
  const vC = currentA * xC;
  const vNet = vL - vC;

  // Half-power frequencies f_1, f_2 where |X(f)| = R
  const halfDelta = res / (4 * Math.PI * lH);
  const fHalfCenter = Math.hypot(halfDelta, f0);
  const fLow = clamp(fHalfCenter - halfDelta, F_MIN, F_MAX);
  const fHigh = clamp(fHalfCenter + halfDelta, F_MIN, F_MAX);

  const iAxisMax = peakMa <= 260 ? 300 : peakMa <= 540 ? 600 : 1300;
  const yTicks = iAxisMax === 300 ? [0, 100, 200, 300] : iAxisMax === 600 ? [0, 200, 400, 600] : [0, 400, 800, 1200];

  const plot = useMemo(
    () =>
      createPlot({
        width: 420,
        height: 250,
        padLeft: 48,
        padRight: 18,
        padTop: 24,
        padBottom: 34,
        xMin: F_MIN,
        xMax: F_MAX,
        yMin: 0,
        yMax: iAxisMax,
      }),
    [iAxisMax],
  );

  const iOfF = useMemo(
    () => (f: number) => {
      const w = 2 * Math.PI * f;
      const z = Math.hypot(res, w * lH - 1 / (w * cF));
      return (V_RMS / z) * 1000;
    },
    [res, lH, cF],
  );

  const curvePath = useMemo(() => samplePath(iOfF, F_MIN, F_MAX, 200, plot), [iOfF, plot]);

  // Phasor diagram projection
  const ox = 56;
  const oy = 128;
  const maxVertV = Math.max(vL, vC, V_RMS * 0.85, 6);
  const pxPerV = Math.min(92 / maxVertV, 160 / Math.max(vR, V_RMS));
  const vrX = ox + vR * pxPerV;
  const vlY = oy - vL * pxPerV;
  const vcY = oy + vC * pxPerV;
  const vTotY = oy - vNet * pxPerV;

  const vlHead = vecArrow(ox, oy, ox, vlY);
  const vcHead = vecArrow(ox, oy, ox, vcY);
  const vrHead = vecArrow(ox, oy, vrX, oy);
  const vTotHead = vecArrow(ox, oy, vrX, vTotY, 7);

  // Phase angle arc
  const arcR = clamp(Math.hypot(vrX - ox, vTotY - oy) * 0.42, 16, 36);
  const arcEndX = ox + arcR * Math.cos(phiRad);
  const arcEndY = oy - arcR * Math.sin(phiRad);
  const arcSweep = phiRad >= 0 ? 0 : 1;
  const arcPath = Math.abs(phiDeg) > 2 ? `M${(ox + arcR).toFixed(1)},${oy} A${arcR.toFixed(1)},${arcR.toFixed(1)} 0 0 ${arcSweep} ${arcEndX.toFixed(1)},${arcEndY.toFixed(1)}` : "";

  const updateFreqFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    setFreq(Math.round(clamp(plot.invX(svgX), F_MIN, F_MAX)));
  };

  const regimeLabel =
    Math.abs(phiDeg) < 2.5 ? (
      <>Resonant (<CourseMath tex="V_L = V_C" />)</>
    ) : phiDeg > 0 ? (
      <>Inductive (<CourseMath tex="V_L > V_C" />)</>
    ) : (
      <>Capacitive (<CourseMath tex="V_C > V_L" />)</>
    );

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row">
          <button
            type="button"
            className="cw-btn"
            style={{ minHeight: 44 }}
            aria-pressed={Math.abs(freq - f0) <= 1.5}
            onClick={() => setFreq(Math.round(clamp(f0, F_MIN, F_MAX)))}
          >
            Snap to resonance <CourseMath tex={`f_0 = ${f0.toFixed(0)}\\;\\text{Hz}`} />
          </button>
          <button
            type="button"
            className="cw-btn"
            style={{ minHeight: 44 }}
            onClick={() => {
              setRes(40);
              setIndMh(100);
              setCapUf(10);
              setFreq(195);
            }}
          >
            Reset defaults
          </button>
        </div>
        <span className="cw-metric-k">{regimeLabel}</span>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Drive frequency <CourseMath tex="f" /></span>
            <span className="cw-control-val">{freq} Hz</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={F_MIN}
            max={F_MAX}
            step={1}
            value={freq}
            aria-label="Drive frequency in Hertz"
            onChange={(e) => setFreq(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Resistance <CourseMath tex="R" /></span>
            <span className="cw-control-val">{res} Ω</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={10}
            max={150}
            step={2}
            value={res}
            aria-label="Resistance in Ohms"
            onChange={(e) => setRes(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Inductance <CourseMath tex="L" /></span>
            <span className="cw-control-val">{indMh} mH</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={30}
            max={200}
            step={2}
            value={indMh}
            aria-label="Inductance in millihenries"
            onChange={(e) => setIndMh(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Capacitance <CourseMath tex="C" /></span>
            <span className="cw-control-val">{capUf} μF</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={6}
            max={40}
            step={1}
            value={capUf}
            aria-label="Capacitance in microfarads"
            onChange={(e) => setCapUf(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-atom-layout" style={{ alignItems: "stretch" }}>
        {/* (a) Phasor Diagram */}
        <div className="cw-stage" style={{ display: "flex", alignItems: "center" }}>
          <svg viewBox="0 0 260 250" className="cw-svg" role="img" aria-label="RLC voltage phasor diagram">
            <line x1={18} x2={244} y1={oy} y2={oy} stroke="var(--cw-grid)" strokeWidth={1.2} />
            <line x1={ox} x2={ox} y1={22} y2={232} stroke="var(--cw-grid)" strokeWidth={1.2} />
            <text x={14} y={18} className="cw-svg-tag">Phasor Diagram (V<tspan dy="3" fontSize="9">rms</tspan><tspan dy="-3"> = 12 V)</tspan></text>

            {/* V_L upward */}
            <line x1={ox} y1={oy} x2={ox} y2={vlY} stroke="var(--cw-contrast)" strokeWidth={2.2} strokeLinecap="round" />
            {vlHead && <path d={vlHead} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={ox - 8} y={clamp(vlY + 12, 34, oy - 8)} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)" }}>V<tspan dy="3" fontSize="9">L</tspan></text>

            {/* V_C downward */}
            <line x1={ox} y1={oy} x2={ox} y2={vcY} stroke="var(--cw-accent-blue)" strokeWidth={2.2} strokeLinecap="round" />
            {vcHead && <path d={vcHead} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={ox - 8} y={clamp(vcY - 4, oy + 14, 234)} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--cw-accent-blue)" }}>V<tspan dy="3" fontSize="9">C</tspan></text>

            {/* V_R rightward */}
            <line x1={ox} y1={oy} x2={vrX} y2={oy} stroke="var(--cw-accent)" strokeWidth={2.4} strokeLinecap="round" />
            {vrHead && <path d={vrHead} fill="none" stroke="var(--cw-accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={clamp(vrX + 6, ox + 20, 246)} y={oy + 14} className="cw-svg-tick" style={{ fill: "var(--cw-accent)" }}>V<tspan dy="3" fontSize="9">R</tspan></text>

            {/* Dashed reactive projection & phase arc */}
            <line x1={vrX} y1={oy} x2={vrX} y2={vTotY} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 3" />
            {arcPath && <path d={arcPath} fill="none" stroke="var(--foreground)" strokeWidth={1.3} opacity={0.7} />}

            {/* Resultant V_total */}
            <line x1={ox} y1={oy} x2={vrX} y2={vTotY} stroke="var(--foreground)" strokeWidth={2.6} strokeLinecap="round" />
            {vTotHead && <path d={vTotHead} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={clamp(vrX + 7, ox + 28, 224)} y={clamp(vTotY + (vNet >= 0 ? -6 : 14), 32, 238)} className="cw-svg-tag" style={{ fill: "var(--foreground)" }} stroke="var(--card)" strokeWidth={3} paintOrder="stroke">
              V<tspan dy="3" fontSize="9">tot</tspan>
            </text>
            <text x={246} y={240} textAnchor="end" className="cw-svg-tick">φ = {phiDeg >= 0 ? `+${phiDeg.toFixed(1)}` : phiDeg.toFixed(1)}°</text>
          </svg>
        </div>

        {/* (b) Resonance Response Curve I(f) */}
        <div className="cw-stage" style={{ display: "flex", alignItems: "center" }}>
          <svg
            viewBox={`0 0 ${plot.width} ${plot.height}`}
            className="cw-svg cw-svg-interactive"
            role="img"
            aria-label="RLC current resonance curve I of f"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              updateFreqFromPointer(e);
            }}
            onPointerMove={(e) => {
              if (dragging) updateFreqFromPointer(e);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
          >
            <defs>
              <clipPath id={clipId}>
                <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
              </clipPath>
            </defs>

            <PlotGridAndAxes plot={plot} xTicks={[50, 100, 150, 200, 250, 300, 350, 400]} yTicks={yTicks} xAxisLabel="f (Hz)" yAxisLabel="I(f) (mA)" />

            <g clipPath={`url(#${clipId})`}>
              {/* Half-power bandwidth band */}
              <rect x={plot.sx(fLow)} y={plot.padTop} width={Math.max(1, plot.sx(fHigh) - plot.sx(fLow))} height={plot.plotH} fill="var(--cw-accent-soft)" />

              {/* Resonance peak vertical reference */}
              <line x1={plot.sx(f0)} x2={plot.sx(f0)} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-accent)" strokeWidth={1.2} strokeDasharray="4 4" opacity={0.85} />

              {/* Current curve */}
              <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

              {/* Active drive frequency marker */}
              <line x1={plot.sx(freq)} x2={plot.sx(freq)} y1={plot.sy(currentMa)} y2={plot.padTop + plot.plotH} stroke="var(--cw-contrast)" strokeWidth={1.3} strokeDasharray="2 3" />
              <circle cx={plot.sx(f0)} cy={plot.sy(peakMa)} r={3.8} fill="var(--cw-accent)" />
              <circle cx={plot.sx(freq)} cy={plot.sy(currentMa)} r={5.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
            </g>

            <text x={clamp(plot.sx(f0), plot.padLeft + 26, plot.width - 36)} y={plot.padTop - 6} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)" }}>
              f₀ = {f0.toFixed(0)} Hz
            </text>
          </svg>
        </div>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Impedance <CourseMath tex="|Z|" /></span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`${fmtNum(zMag, 1)}\\;\\Omega`} />
          </span>
          <span className="cw-metric-k">
            <CourseMath tex={`I(f) = ${currentMa.toFixed(0)}\\;\\text{mA}`} /> (at <CourseMath tex="f_0" />: {peakMa.toFixed(0)} mA)
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Resonance &amp; Quality</span>
          <span className="cw-metric-v">
            <CourseMath tex={`f_0 = ${f0.toFixed(1)}\\;\\text{Hz},\\; Q = ${fmtNum(qFactor, 2)}`} />
          </span>
          <span className="cw-metric-k">
            Bandwidth <CourseMath tex={`\\Delta f = ${bwHz.toFixed(1)}\\;\\text{Hz}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Power factor <CourseMath tex="\cos\phi" /></span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={`${fmtNum(cosPhi, 3)}`} />
          </span>
          <span className="cw-metric-k">
            Phase <CourseMath tex={`\\phi = ${phiDeg >= 0 ? "+" : ""}${phiDeg.toFixed(1)}^\\circ`} />
          </span>
        </div>
      </div>
    </div>
  );
}
