import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, sampleAreaPath, samplePath, type WidgetProps } from "./calc-plot";

type GasId = "He" | "N2" | "CO2";

interface GasPreset {
  id: GasId;
  name: string;
  tex: string;
  molarMassG: number;
  vdwA: number;
  vdwB: number;
  vMax: number;
  fMax: number;
  xTicks: number[];
  yTicks: number[];
}

const R_SI = 8.3145; // J/(mol*K)
const R_ATM = 0.082057; // L*atm/(mol*K)

const GAS_PRESETS: GasPreset[] = [
  { id: "He", name: "Helium", tex: "\\mathrm{He}", molarMassG: 4, vdwA: 0.0346, vdwB: 0.0238, vMax: 3600, fMax: 1.3, xTicks: [0, 900, 1800, 2700, 3600], yTicks: [0, 0.4, 0.8, 1.2] },
  { id: "N2", name: "Nitrogen", tex: "\\mathrm{N_2}", molarMassG: 28, vdwA: 1.37, vdwB: 0.0387, vMax: 1600, fMax: 3.4, xTicks: [0, 400, 800, 1200, 1600], yTicks: [0, 1, 2, 3] },
  { id: "CO2", name: "Carbon dioxide", tex: "\\mathrm{CO_2}", molarMassG: 44, vdwA: 3.658, vdwB: 0.0429, vMax: 1600, fMax: 4.0, xTicks: [0, 400, 800, 1200, 1600], yTicks: [0, 1, 2, 3, 4] },
];

// Deterministic low-discrepancy seeds: [ux, uy, angleRad, speedFactor]
const PARTICLE_SEEDS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.24, 0.34, 0.45, 0.96], [0.72, 0.62, 2.55, 1.18], [0.48, 0.24, -1.05, 0.78],
  [0.18, 0.72, -0.42, 1.34], [0.80, 0.28, 2.85, 0.88], [0.56, 0.78, -2.2, 1.04],
  [0.34, 0.54, 1.15, 0.66], [0.64, 0.42, -0.78, 1.26], [0.14, 0.50, 0.22, 0.92],
  [0.86, 0.52, 3.02, 1.12], [0.42, 0.80, -1.65, 0.74], [0.60, 0.20, 1.92, 1.40],
  [0.28, 0.20, 0.88, 1.06], [0.76, 0.78, -2.65, 0.84], [0.50, 0.52, -0.28, 1.22],
  [0.20, 0.84, -0.95, 0.70], [0.84, 0.18, 2.25, 0.98], [0.38, 0.38, 1.62, 1.30],
  [0.68, 0.56, -2.05, 0.82], [0.12, 0.28, 0.12, 1.10], [0.88, 0.70, 2.75, 0.64],
  [0.46, 0.66, -1.32, 1.16], [0.70, 0.26, 2.42, 0.90], [0.30, 0.70, -0.58, 1.02],
];

// Exact Maxwell-Boltzmann speed PDF in units of 10^-3 s/m
function maxwellPdfMilli(v: number, molarMassKg: number, tempK: number): number {
  const a = molarMassKg / (2 * R_SI * tempK);
  const pref = 4 * Math.PI * Math.pow(a / Math.PI, 1.5);
  return pref * v * v * Math.exp(-a * v * v) * 1000;
}

function arrowHeadPoints(x2: number, y2: number, ux: number, uy: number, size = 4): string {
  const bx = x2 - ux * size;
  const by = y2 - uy * size;
  const px = -uy * (size * 0.55);
  const py = ux * (size * 0.55);
  return `${x2.toFixed(1)},${y2.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

export function GasLawLabWidget({ config }: WidgetProps) {
  const chamberClipId = useId();
  const plotClipId = useId();

  const initGas: GasId =
    config?.defaultGas === "He" || config?.defaultGas === "N2" || config?.defaultGas === "CO2"
      ? config.defaultGas
      : "N2";
  const [gasId, setGasId] = useState<GasId>(initGas);
  const [tempK, setTempK] = useState<number>(typeof config?.defaultT === "number" ? clamp(config.defaultT, 150, 900) : 300);
  const [volL, setVolL] = useState<number>(typeof config?.defaultV === "number" ? clamp(config.defaultV, 5, 40) : 20);
  const [moles, setMoles] = useState<number>(typeof config?.defaultN === "number" ? clamp(config.defaultN, 0.5, 4.0) : 1.0);

  const gas = GAS_PRESETS.find((g) => g.id === gasId) ?? GAS_PRESETS[1];
  const molarMassKg = gas.molarMassG / 1000;

  // Ideal gas & kinetic molecular theory quantities
  const pressureAtm = (moles * R_ATM * tempK) / volL;
  const vMp = Math.sqrt((2 * R_SI * tempK) / molarMassKg);
  const vRms = Math.sqrt((3 * R_SI * tempK) / molarMassKg);
  const meanEkKj = (1.5 * R_SI * tempK) / 1000;

  // Real-gas van der Waals compressibility factor Z = P_vdW / P_ideal
  const pVdw = (moles * R_ATM * tempK) / (volL - moles * gas.vdwB) - (gas.vdwA * moles * moles) / (volL * volL);
  const zFactor = pVdw / pressureAtm;
  const zDev = zFactor - 1;
  const compressibilityNote =
    Math.abs(zDev) < 0.015
      ? `Ideal-gas regime (Z = ${zFactor.toFixed(3)}): low density and weak intermolecular forces keep PV ≈ nRT accurate within 1.5%.`
      : zDev < 0
        ? `Attraction-dominated real gas (Z = ${zFactor.toFixed(3)} < 1): at higher density and lower T, intermolecular attractions in ${gas.name} pull real pressure below nRT/V.`
        : `Excluded-volume regime (Z = ${zFactor.toFixed(3)} > 1): finite molecular volume reduces free space, nudging real pressure above the ideal prediction.`;

  // Cylinder geometry (viewBox 0 0 240 232)
  const cylLeft = 50;
  const cylRight = 212;
  const cylWidth = cylRight - cylLeft;
  const cylFloor = 202;
  const minChamberH = 34;
  const maxChamberH = 144;
  const chamberH = minChamberH + ((volL - 5) / 35) * (maxChamberH - minChamberH);
  const pistonBottom = cylFloor - chamberH;
  const pistonTop = pistonBottom - 12;

  const visibleCount = clamp(Math.round(moles * 6), 3, PARTICLE_SEEDS.length);
  const baseArrowLen = clamp(6 + (vRms / 2400) * 19, 7, 25);

  // Maxwell-Boltzmann plot (viewBox 0 0 440 232)
  const mbPlot = useMemo(
    () =>
      createPlot({
        width: 440, height: 232, padLeft: 44, padRight: 18, padTop: 26, padBottom: 34,
        xMin: 0, xMax: gas.vMax, yMin: 0, yMax: gas.fMax,
      }),
    [gas],
  );

  const liveCurve = useMemo(
    () => samplePath((v) => maxwellPdfMilli(v, molarMassKg, tempK), 0, gas.vMax, 160, mbPlot),
    [gas.vMax, mbPlot, molarMassKg, tempK],
  );
  const liveArea = useMemo(
    () => sampleAreaPath((v) => maxwellPdfMilli(v, molarMassKg, tempK), 0, gas.vMax, 140, mbPlot),
    [gas.vMax, mbPlot, molarMassKg, tempK],
  );
  const refCurve300 = useMemo(
    () => samplePath((v) => maxwellPdfMilli(v, molarMassKg, 300), 0, gas.vMax, 140, mbPlot),
    [gas.vMax, mbPlot, molarMassKg],
  );

  const fAtMp = maxwellPdfMilli(vMp, molarMassKg, tempK);
  const fAtRms = maxwellPdfMilli(vRms, molarMassKg, tempK);
  const xMp = mbPlot.sx(vMp);
  const xRms = mbPlot.sx(vRms);
  const showRef300 = Math.abs(tempK - 300) >= 10;

  const sliderSpecs = [
    { key: "T", label: "Temperature", tex: "T", val: `${tempK} K`, min: 150, max: 900, step: 10, value: tempK, aria: "Temperature in Kelvin", onChange: setTempK },
    { key: "V", label: "Volume", tex: "V", val: `${volL.toFixed(1)} L`, min: 5, max: 40, step: 0.5, value: volL, aria: "Volume in liters", onChange: setVolL },
    { key: "n", label: "Amount", tex: "n", val: `${moles.toFixed(1)} mol`, min: 0.5, max: 4.0, step: 0.1, value: moles, aria: "Moles of gas", onChange: setMoles },
  ];

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Gas species presets">
        {GAS_PRESETS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            className="cw-tab"
            aria-selected={g.id === gas.id}
            onClick={() => setGasId(g.id)}
          >
            <CourseMath tex={g.tex} /> ({g.molarMassG} g/mol)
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

      <div className="cw-stage" style={{ padding: "8px 10px" }}>
        <div className="cw-atom-layout" style={{ gap: "12px 14px" }}>
          {/* (a) Schematic Piston-Cylinder Chamber */}
          <svg
            viewBox="0 0 240 232"
            className="cw-svg"
            role="img"
            aria-label={`Movable piston cylinder at ${volL.toFixed(1)} liters containing ${gas.name} particles`}
          >
            <defs>
              <clipPath id={chamberClipId}>
                <rect x={cylLeft + 2} y={pistonBottom + 1} width={cylWidth - 4} height={Math.max(0, chamberH - 2)} />
              </clipPath>
            </defs>

            {[10, 20, 30, 40].map((vTick) => {
              const tickY = cylFloor - (minChamberH + ((vTick - 5) / 35) * (maxChamberH - minChamberH));
              return (
                <g key={vTick}>
                  <line x1={cylLeft - 7} x2={cylLeft - 1} y1={tickY} y2={tickY} stroke="var(--cw-axis)" strokeWidth={1} />
                  <text x={cylLeft - 10} y={tickY + 3.5} textAnchor="end" className="cw-svg-tick">{vTick}L</text>
                </g>
              );
            })}

            <rect x={cylLeft + 1} y={pistonBottom} width={cylWidth - 2} height={chamberH} fill="var(--cw-accent-soft)" />
            <line x1={131} y1={14} x2={131} y2={pistonTop} stroke="var(--cw-axis)" strokeWidth={3.2} />
            <line x1={104} y1={14} x2={158} y2={14} stroke="var(--foreground)" strokeWidth={3} strokeLinecap="round" />
            <rect
              x={cylLeft + 2} y={pistonTop} width={cylWidth - 4} height={12}
              fill="color-mix(in oklab, var(--foreground) 16%, var(--card))"
              stroke="var(--foreground)" strokeWidth={1.4}
            />
            <path
              d={`M ${cylLeft},36 L ${cylLeft},${cylFloor} L ${cylRight},${cylFloor} L ${cylRight},36`}
              fill="none" stroke="var(--foreground)" strokeWidth={1.8} strokeLinejoin="round"
            />

            <g clipPath={`url(#${chamberClipId})`}>
              {PARTICLE_SEEDS.slice(0, visibleCount).map(([ux, uy, ang, speedMul], idx) => {
                const cx = cylLeft + 8 + ux * (cylWidth - 16);
                const cy = pistonBottom + 6 + uy * Math.max(8, chamberH - 12);
                const len = baseArrowLen * speedMul;
                const dx = Math.cos(ang);
                const dy = Math.sin(ang);
                const x2 = cx + dx * len;
                const y2 = cy + dy * len;
                const color = speedMul > 1.2 ? "var(--cw-contrast)" : "var(--cw-accent)";
                return (
                  <g key={idx}>
                    <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={color} strokeWidth={1.35} opacity={0.9} />
                    <polygon points={arrowHeadPoints(x2, y2, dx, dy)} fill={color} opacity={0.95} />
                    <circle cx={cx} cy={cy} r={3.1} fill={color} stroke="var(--card)" strokeWidth={0.9} />
                  </g>
                );
              })}
            </g>

            <text x={131} y={222} textAnchor="middle" className="cw-svg-tag">
              V = {volL.toFixed(1)} L · P = {pressureAtm.toFixed(2)} atm
            </text>
          </svg>

          {/* (b) Exact Maxwell-Boltzmann Speed Distribution Curve */}
          <svg
            viewBox={`0 0 ${mbPlot.width} ${mbPlot.height}`}
            className="cw-svg"
            role="img"
            aria-label={`Maxwell-Boltzmann speed distribution for ${gas.name} at ${tempK} Kelvin`}
          >
            <defs>
              <clipPath id={plotClipId}>
                <rect x={mbPlot.padLeft} y={mbPlot.padTop} width={mbPlot.plotW} height={mbPlot.plotH} />
              </clipPath>
            </defs>

            <PlotGridAndAxes
              plot={mbPlot} xTicks={gas.xTicks} yTicks={gas.yTicks}
              xAxisLabel="Speed v (m/s)" yAxisLabel="f(v) (×10⁻³ s/m)"
            />

            {showRef300 && (
              <text x={mbPlot.padLeft + mbPlot.plotW - 4} y={mbPlot.padTop - 6} textAnchor="end" className="cw-svg-tag">
                dashed: 300 K ref
              </text>
            )}

            <g clipPath={`url(#${plotClipId})`}>
              {showRef300 && (
                <path d={refCurve300} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="4 3" opacity={0.65} />
              )}
              <path d={liveArea} fill="var(--cw-accent-fill)" />
              <path d={liveCurve} fill="none" stroke="var(--foreground)" strokeWidth={2.1} strokeLinecap="round" />

              <line x1={xMp} x2={xMp} y1={mbPlot.sy(fAtMp)} y2={mbPlot.padTop + mbPlot.plotH} stroke="var(--cw-accent)" strokeWidth={1.5} strokeDasharray="3 3" />
              <circle cx={xMp} cy={mbPlot.sy(fAtMp)} r={4} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.3} />

              <line x1={xRms} x2={xRms} y1={mbPlot.sy(fAtRms)} y2={mbPlot.padTop + mbPlot.plotH} stroke="var(--cw-contrast)" strokeWidth={1.5} strokeDasharray="3 3" />
              <circle cx={xRms} cy={mbPlot.sy(fAtRms)} r={4} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.3} />

              <text x={Math.max(mbPlot.padLeft + 34, xMp - 6)} y={mbPlot.padTop + 12} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-accent)" }}>
                v<tspan dy="2.5" fontSize="9">mp</tspan>
              </text>
              <text x={Math.min(mbPlot.padLeft + mbPlot.plotW - 38, xRms + 6)} y={mbPlot.padTop + 12} textAnchor="start" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)" }}>
                v<tspan dy="2.5" fontSize="9">rms</tspan>
              </text>
            </g>
          </svg>
        </div>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Ideal gas pressure</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`P = ${pressureAtm.toFixed(2)}\\,\\mathrm{atm}`} /></span>
          <span className="cw-metric-k"><CourseMath tex="P = nRT/V" /> ({(pressureAtm * 101.325).toFixed(0)} kPa)</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">RMS molecular speed</span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={`v_{\\text{rms}} = ${Math.round(vRms)}\\,\\mathrm{m/s}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={`v_{\\text{mp}} = ${Math.round(vMp)}\\,\\mathrm{m/s}`} /></span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Mean kinetic energy</span>
          <span className="cw-metric-v"><CourseMath tex={`\\overline{E}_k = ${meanEkKj.toFixed(2)}\\,\\mathrm{kJ/mol}`} /></span>
          <span className="cw-metric-k"><CourseMath tex="\tfrac{3}{2}RT" /> (depends only on <CourseMath tex="T" />)</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Real-gas compressibility</span>
          <span className={`cw-metric-v ${Math.abs(zDev) < 0.015 ? "cw-positive" : "cw-contrast"}`}>
            <CourseMath tex={`Z = ${zFactor.toFixed(3)}`} />
          </span>
          <span className="cw-metric-k">
            {Math.abs(zDev) < 0.015 ? "Near-ideal" : zDev < 0 ? "Attractions dominate" : "Volume excluded"}
          </span>
        </div>
      </div>

      <p className="cw-note">{compressibilityNote}</p>
    </div>
  );
}
