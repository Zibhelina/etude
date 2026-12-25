import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type PlotMapper, type WidgetProps } from "./calc-plot";

type GaussPresetId = "solid" | "shell" | "line";

interface GaussPreset {
  id: GaussPresetId;
  label: string;
  qUnitTex: string;
  eMax: number;
  vMin: number;
  vMax: number;
  eTicks: number[];
  vTicks: number[];
  qEncFrac: (u: number) => number;
  eNorm: (u: number) => number;
  vNorm: (u: number) => number;
  eFormulaTex: (u: number) => string;
  vFormulaTex: (u: number) => string;
}

const FLUX_PER_UC = 112.94; // (1 uC) / eps_0 in kN*m^2/C
const SOLID_PLUS: Array<[number, number]> = [[0, 0], [17, 0], [-17, 0], [0, 17], [0, -17], [12, 12], [-12, -12], [12, -12], [-12, 12]];
const RAD_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

const GAUSS_PRESETS: GaussPreset[] = [
  {
    id: "solid",
    label: "Solid Insulating Sphere",
    qUnitTex: "Q",
    eMax: 1.35,
    vMin: 0,
    vMax: 1.7,
    eTicks: [0, 0.5, 1],
    vTicks: [0, 0.5, 1, 1.5],
    qEncFrac: (u) => (u <= 1 ? u * u * u : 1),
    eNorm: (u) => (u <= 1 ? u : 1 / (u * u)),
    vNorm: (u) => (u <= 1 ? 0.5 * (3 - u * u) : 1 / u),
    eFormulaTex: (u) => (u <= 1 ? "E \\propto r" : "E \\propto 1/r^2"),
    vFormulaTex: (u) => (u <= 1 ? "V = \\tfrac{V_R}{2}(3 - r^2/R^2)" : "V = V_R\\,R/r"),
  },
  {
    id: "shell",
    label: "Hollow Conducting Shell",
    qUnitTex: "Q",
    eMax: 1.35,
    vMin: 0,
    vMax: 1.35,
    eTicks: [0, 0.5, 1],
    vTicks: [0, 0.5, 1],
    qEncFrac: (u) => (u < 1 ? 0 : 1),
    eNorm: (u) => (u < 1 ? 0 : 1 / (u * u)),
    vNorm: (u) => (u <= 1 ? 1 : 1 / u),
    eFormulaTex: (u) => (u < 1 ? "E = 0\\;(\\text{shielded})" : "E \\propto 1/r^2"),
    vFormulaTex: (u) => (u <= 1 ? "V = V_R\\;(\\text{equipotential})" : "V = V_R\\,R/r"),
  },
  {
    id: "line",
    label: "Infinite Line Charge",
    qUnitTex: "\\lambda L",
    eMax: 3.6,
    vMin: -1.35,
    vMax: 2.5,
    eTicks: [0, 1, 2, 3],
    vTicks: [-1, 0, 1, 2],
    qEncFrac: () => 1,
    eNorm: (u) => 1 / u,
    vNorm: (u) => -Math.log(u),
    eFormulaTex: () => "E = \\frac{\\lambda}{2\\pi\\varepsilon_0 r}",
    vFormulaTex: () => "V(r) - V(R) = -\\frac{\\lambda}{2\\pi\\varepsilon_0}\\ln(r/R)",
  },
];

export function EmGaussPotentialWidget({ config }: WidgetProps) {
  const eClipId = useId();
  const vClipId = useId();
  const initId: GaussPresetId =
    typeof config?.defaultPreset === "string" && GAUSS_PRESETS.some((p) => p.id === config.defaultPreset)
      ? (config.defaultPreset as GaussPresetId)
      : "solid";

  const [presetId, setPresetId] = useState<GaussPresetId>(initId);
  const [rRatio, setRRatio] = useState<number>(typeof config?.defaultR === "number" ? clamp(config.defaultR, 0.1, 3.0) : 0.7);
  const [dragging, setDragging] = useState(false);

  const preset = GAUSS_PRESETS.find((p) => p.id === presetId) ?? GAUSS_PRESETS[0];
  const u = clamp(rRatio, 0.1, 3.0);
  const qFrac = preset.qEncFrac(u);
  const eVal = preset.eNorm(u);
  const vVal = preset.vNorm(u);
  const flux = qFrac * FLUX_PER_UC;

  const ePlot = useMemo(
    () => createPlot({ width: 420, height: 152, padLeft: 44, padRight: 18, padTop: 22, padBottom: 24, xMin: 0, xMax: 3.05, yMin: -0.05, yMax: preset.eMax }),
    [preset],
  );
  const vPlot = useMemo(
    () => createPlot({ width: 420, height: 152, padLeft: 44, padRight: 18, padTop: 22, padBottom: 28, xMin: 0, xMax: 3.05, yMin: preset.vMin, yMax: preset.vMax }),
    [preset],
  );

  const eInnerPath = useMemo(() => samplePath(preset.eNorm, 0.1, 0.995, 70, ePlot), [preset, ePlot]);
  const eOuterPath = useMemo(() => samplePath(preset.eNorm, 1.0, 3.0, 100, ePlot), [preset, ePlot]);
  const eLinePath = useMemo(() => samplePath(preset.eNorm, 0.27, 3.0, 130, ePlot), [preset, ePlot]);
  const vFullPath = useMemo(() => samplePath(preset.vNorm, 0.1, 3.0, 140, vPlot), [preset, vPlot]);

  const updateR = (e: ReactPointerEvent<SVGSVGElement>, plot: PlotMapper) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    setRRatio(Math.round(clamp(plot.invX(svgX), 0.1, 3.0) * 20) / 20);
  };

  const cx = 130;
  const cy = 130;
  const rRefPx = 36;
  const rGaussPx = u * rRefPx;
  const arrowLen = eVal > 0.01 ? clamp(eVal * 17, 6, 24) : 0;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Gaussian symmetry presets">
        {GAUSS_PRESETS.map((p) => (
          <button key={p.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={p.id === preset.id} onClick={() => setPresetId(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Gaussian surface radius <CourseMath tex="r / R" /> (or drag plot)</span>
            <span className="cw-control-val"><CourseMath tex={`r = ${u.toFixed(2)}R`} /></span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={0.1} max={3.0} step={0.05} value={u} aria-label="Gaussian radius r over R" onChange={(e) => setRRatio(Number(e.target.value))} />
          <div className="cw-row">
            {[0.5, 1.0, 2.0, 3.0].map((val) => (
              <button key={val} type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44 }} aria-pressed={Math.abs(u - val) < 0.03} onClick={() => setRRatio(val)}>
                {val.toFixed(1)}R
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="cw-atom-layout">
        <div className="cw-stage">
          <svg viewBox="0 0 260 260" className="cw-svg" role="img" aria-label={`Cross section of ${preset.label} and Gaussian surface`}>
            <circle cx={cx} cy={cy} r={rRefPx * 2} fill="none" stroke="var(--cw-grid)" strokeWidth={1} />
            <circle cx={cx} cy={cy} r={rRefPx * 3} fill="none" stroke="var(--cw-grid)" strokeWidth={1} />

            {preset.id === "solid" && (
              <>
                <circle cx={cx} cy={cy} r={rRefPx} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.8} />
                {SOLID_PLUS.map(([dx, dy], i) => (
                  <text key={i} x={cx + dx} y={cy + dy + 3.5} textAnchor="middle" fill="var(--cw-contrast)" fontSize={10.5} fontWeight={700}>+</text>
                ))}
              </>
            )}

            {preset.id === "shell" && (
              <>
                <circle cx={cx} cy={cy} r={rRefPx} fill="none" stroke="var(--cw-contrast)" strokeWidth={4.5} />
                <text x={cx} y={cy + 4} textAnchor="middle" className="cw-svg-tag">E = 0</text>
              </>
            )}

            {preset.id === "line" && (
              <>
                <circle cx={cx} cy={cy} r={rRefPx} fill="none" stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="2 3" opacity={0.6} />
                <circle cx={cx} cy={cy} r={7.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
                <text x={cx} y={cy + 3.5} textAnchor="middle" fill="var(--card)" fontSize={11} fontWeight={700}>+</text>
              </>
            )}

            <circle cx={cx} cy={cy} r={rGaussPx} fill="none" stroke="var(--cw-accent)" strokeWidth={7} opacity={0.18} />
            <circle cx={cx} cy={cy} r={rGaussPx} fill="none" stroke="var(--cw-accent)" strokeWidth={2} strokeDasharray="6 4" />

            {arrowLen > 0 &&
              RAD_ANGLES.map((deg) => {
                const rad = (deg * Math.PI) / 180;
                const ux = Math.cos(rad);
                const uy = Math.sin(rad);
                const x1 = cx + ux * rGaussPx;
                const y1 = cy + uy * rGaussPx;
                const x2 = x1 + ux * arrowLen;
                const y2 = y1 + uy * arrowLen;
                return (
                  <g key={deg} stroke="var(--cw-accent)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                    <line x1={x1} y1={y1} x2={x2} y2={y2} />
                    <path d={`M${(x2 - ux * 5 - uy * 3).toFixed(1)},${(y2 - uy * 5 + ux * 3).toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}L${(x2 - ux * 5 + uy * 3).toFixed(1)},${(y2 - uy * 5 - ux * 3).toFixed(1)}`} fill="none" />
                  </g>
                );
              })}

            <line x1={cx} y1={cy} x2={cx + rGaussPx} y2={cy} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="2 2" opacity={0.7} />
            <text x={12} y={20} className="cw-svg-tag" fill="var(--cw-accent)">Gaussian r = {u.toFixed(2)}R</text>
            <text x={248} y={248} textAnchor="end" className="cw-svg-tick">R ref circle</text>
          </svg>
        </div>

        <div className="cw-stage cw-stage-stack">
          <svg
            viewBox={`0 0 ${ePlot.width} ${ePlot.height}`}
            className="cw-svg cw-svg-interactive"
            role="img"
            aria-label="Radial electric field plot E of r"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              updateR(e, ePlot);
            }}
            onPointerMove={(e) => { if (dragging) updateR(e, ePlot); }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
          >
            <defs><clipPath id={eClipId}><rect x={ePlot.padLeft} y={ePlot.padTop} width={ePlot.plotW} height={ePlot.plotH} /></clipPath></defs>
            <PlotGridAndAxes plot={ePlot} xTicks={[0, 1, 2, 3]} yTicks={preset.eTicks} yAxisLabel="E(r) / E_R" />
            <g clipPath={`url(#${eClipId})`}>
              <line x1={ePlot.sx(1)} x2={ePlot.sx(1)} y1={ePlot.padTop} y2={ePlot.padTop + ePlot.plotH} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" />
              <line x1={ePlot.sx(u)} x2={ePlot.sx(u)} y1={ePlot.padTop} y2={ePlot.padTop + ePlot.plotH} stroke="var(--cw-accent)" strokeWidth={1.3} opacity={0.75} />
              {preset.id === "line" ? (
                <path d={eLinePath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" />
              ) : (
                <>
                  <path d={eInnerPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" />
                  <path d={eOuterPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" />
                  {preset.id === "shell" && (
                    <>
                      <circle cx={ePlot.sx(1)} cy={ePlot.sy(0)} r={3.8} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.8} />
                      <circle cx={ePlot.sx(1)} cy={ePlot.sy(1)} r={3.8} fill="var(--cw-accent)" />
                    </>
                  )}
                </>
              )}
              <circle cx={ePlot.sx(u)} cy={clamp(ePlot.sy(eVal), ePlot.padTop + 4, ePlot.padTop + ePlot.plotH - 4)} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
            </g>
          </svg>

          <div className="cw-stage-divider" />

          <svg
            viewBox={`0 0 ${vPlot.width} ${vPlot.height}`}
            className="cw-svg cw-svg-interactive"
            role="img"
            aria-label="Radial electric potential plot V of r"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              updateR(e, vPlot);
            }}
            onPointerMove={(e) => { if (dragging) updateR(e, vPlot); }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
          >
            <defs><clipPath id={vClipId}><rect x={vPlot.padLeft} y={vPlot.padTop} width={vPlot.plotW} height={vPlot.plotH} /></clipPath></defs>
            <PlotGridAndAxes plot={vPlot} xTicks={[0, 1, 2, 3]} yTicks={preset.vTicks} xAxisLabel="r / R" yAxisLabel="V(r) / V_R" />
            <g clipPath={`url(#${vClipId})`}>
              <line x1={vPlot.sx(1)} x2={vPlot.sx(1)} y1={vPlot.padTop} y2={vPlot.padTop + vPlot.plotH} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" />
              <line x1={vPlot.sx(u)} x2={vPlot.sx(u)} y1={vPlot.padTop} y2={vPlot.padTop + vPlot.plotH} stroke="var(--cw-accent)" strokeWidth={1.3} opacity={0.75} />
              <path d={vFullPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.2} strokeLinecap="round" />
              <circle cx={vPlot.sx(u)} cy={clamp(vPlot.sy(vVal), vPlot.padTop + 4, vPlot.padTop + vPlot.plotH - 4)} r={4.8} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
            </g>
          </svg>
        </div>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Enclosed charge <CourseMath tex="Q_{\text{enc}}(r)" /></span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={`${fmtNum(qFrac, 3)}\\,${preset.qUnitTex}`} /></span>
          <span className="cw-metric-k">For <CourseMath tex={`${preset.qUnitTex} = 1.0\\;\\mu\\text{C}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Gaussian flux <CourseMath tex="\Phi_E = Q_{\text{enc}}/\varepsilon_0" /></span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`${fmtNum(flux, 1)}\\;\\text{kN}\\cdot\\text{m}^2/\\text{C}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={preset.eFormulaTex(u)} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Field &amp; Potential at <CourseMath tex={`r = ${u.toFixed(2)}R`} /></span>
          <span className="cw-metric-v"><CourseMath tex={`E = ${fmtNum(eVal, 2)}E_R,\\; V = ${fmtNum(vVal, 2)}V_R`} /></span>
          <span className="cw-metric-k"><CourseMath tex={preset.vFormulaTex(u)} /></span>
        </div>
      </div>
    </div>
  );
}
