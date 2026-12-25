import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  samplePath,
  type WidgetProps,
} from "./calc-plot";

type PresetId = "bump" | "wave" | "custom";

interface ReluUnit {
  phi: number;
  theta0: number;
  theta1: number;
}

interface ReluPreset {
  id: PresetId;
  label: string;
  targetTex: string | null;
  targetFn: ((x: number) => number) | null;
  phi0: number;
  units: [ReluUnit, ReluUnit, ReluUnit];
}

const UNIT_COLORS = ["var(--cw-accent)", "var(--cw-accent-blue)", "var(--cw-positive)"] as const;

const PRESETS: ReluPreset[] = [
  {
    id: "bump",
    label: "Fit Bump",
    targetTex: "t(x) = 1.55\\,e^{-2x^2}",
    targetFn: (x) => 1.55 * Math.exp(-2 * x * x),
    phi0: 0,
    units: [
      { phi: 1.4, theta0: 1.1, theta1: 1 },
      { phi: -2.8, theta0: 0.0, theta1: 1 },
      { phi: 1.4, theta0: -1.1, theta1: 1 },
    ],
  },
  {
    id: "wave",
    label: "Fit Wave",
    targetTex: "t(x) = 0.95\\,\\sin(1.6x)",
    targetFn: (x) => 0.95 * Math.sin(1.6 * x),
    phi0: -0.1,
    units: [
      { phi: -1.2, theta0: 1.6, theta1: 1 },
      { phi: 2.2, theta0: 0.9, theta1: 1 },
      { phi: -2.2, theta0: -1.0, theta1: 1 },
    ],
  },
  {
    id: "custom",
    label: "Custom",
    targetTex: null,
    targetFn: null,
    phi0: -0.3,
    units: [
      { phi: 1.3, theta0: 1.2, theta1: 1 },
      { phi: -2.1, theta0: 0.1, theta1: 1 },
      { phi: 1.6, theta0: -1.0, theta1: 1 },
    ],
  },
];

const relu = (z: number) => (z > 0 ? z : 0);
const cloneUnits = (u: [ReluUnit, ReluUnit, ReluUnit]): [ReluUnit, ReluUnit, ReluUnit] => [
  { ...u[0] },
  { ...u[1] },
  { ...u[2] },
];

export function DlReluPiecewiseWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initialId: PresetId =
    config?.defaultPreset === "wave" || config?.defaultPreset === "custom"
      ? config.defaultPreset
      : "bump";
  const initialPreset = PRESETS.find((p) => p.id === initialId) ?? PRESETS[0];

  const [presetId, setPresetId] = useState<PresetId>(initialId);
  const [phi0, setPhi0] = useState<number>(initialPreset.phi0);
  const [units, setUnits] = useState<[ReluUnit, ReluUnit, ReluUnit]>(() => cloneUnits(initialPreset.units));
  const [showBasis, setShowBasis] = useState<boolean>(true);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];

  const applyPreset = (nextId: PresetId) => {
    const p = PRESETS.find((item) => item.id === nextId) ?? PRESETS[0];
    setPresetId(nextId);
    setPhi0(p.phi0);
    setUnits(cloneUnits(p.units));
  };

  const updateUnit = (idx: 0 | 1 | 2, key: "phi" | "theta0", value: number) => {
    setUnits((prev) => {
      const next = cloneUnits(prev);
      next[idx][key] = value;
      return next;
    });
  };

  const evalNet = useMemo(
    () => (x: number) =>
      phi0 +
      units[0].phi * relu(units[0].theta0 + units[0].theta1 * x) +
      units[1].phi * relu(units[1].theta0 + units[1].theta1 * x) +
      units[2].phi * relu(units[2].theta0 + units[2].theta1 * x),
    [phi0, units],
  );

  const plot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 274,
        padLeft: 46,
        padRight: 20,
        padTop: 26,
        padBottom: 32,
        xMin: -2,
        xMax: 2,
        yMin: -1.5,
        yMax: 2.2,
      }),
    [],
  );

  const sumPath = useMemo(() => samplePath(evalNet, -2, 2, 200, plot), [evalNet, plot]);
  const targetPath = useMemo(
    () => (preset.targetFn ? samplePath(preset.targetFn, -2, 2, 160, plot) : ""),
    [preset, plot],
  );
  const basisPaths = useMemo(
    () => units.map((u) => samplePath((x) => u.phi * relu(u.theta0 + u.theta1 * x), -2, 2, 140, plot)),
    [units, plot],
  );

  const { mse, minY, maxY, activeRegions } = useMemo(() => {
    const samples = 81;
    let sqErr = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < samples; i++) {
      const x = -2 + (4 * i) / (samples - 1);
      const y = evalNet(x);
      if (y < lo) lo = y;
      if (y > hi) hi = y;
      if (preset.targetFn) sqErr += (y - preset.targetFn(x)) ** 2;
    }
    const knots = units
      .filter((u) => Math.abs(u.phi) > 0.01)
      .map((u) => -u.theta0 / u.theta1)
      .filter((xk) => xk > -1.98 && xk < 1.98)
      .sort((a, b) => a - b);
    const distinct = knots.filter((k, i) => i === 0 || k - knots[i - 1] > 0.05).length;
    return { mse: preset.targetFn ? sqErr / samples : null, minY: lo, maxY: hi, activeRegions: distinct + 1 };
  }, [evalNet, preset, units]);

  const mseScorePct = mse === null ? 0 : clamp((1 - Math.min(mse, 1.0)) * 100, 4, 100);

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Target curve presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              className="cw-tab"
              style={{ minHeight: 44 }}
              aria-selected={p.id === preset.id}
              onClick={() => applyPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="cw-row">
          <button
            type="button"
            className="cw-btn"
            style={{ minHeight: 44 }}
            aria-pressed={showBasis}
            onClick={() => setShowBasis((v) => !v)}
          >
            3 ReLU basis units
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} onClick={() => applyPreset(preset.id)}>
            Reset
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Piecewise-linear shallow ReLU network plot">
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={plot} xTicks={[-2, -1, 0, 1, 2]} yTicks={[-1, 0, 1, 2]} xAxisLabel="x" yAxisLabel="y(x)" />

          <g clipPath={`url(#${clipId})`}>
            {targetPath && (
              <path d={targetPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeDasharray="6 4" opacity={0.9} />
            )}
            {showBasis &&
              basisPaths.map((d, idx) => (
                <path key={`b-${idx}`} d={d} fill="none" stroke={UNIT_COLORS[idx]} strokeWidth={1.6} strokeDasharray="3 3" opacity={0.8} />
              ))}
            {units.map((u, idx) => {
              const xk = -u.theta0 / u.theta1;
              if (xk < -2 || xk > 2) return null;
              const px = plot.sx(xk);
              const py = plot.sy(evalNet(xk));
              return (
                <g key={`k-${idx}`}>
                  <line x1={px} x2={px} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke={UNIT_COLORS[idx]} strokeWidth={1} strokeDasharray="2 3" opacity={0.45} />
                  <circle cx={px} cy={py} r={4.5} fill={UNIT_COLORS[idx]} stroke="var(--card)" strokeWidth={1.5} />
                  <text
                    x={px}
                    y={clamp(py - 10, plot.padTop + 13, plot.padTop + plot.plotH - 6)}
                    textAnchor="middle"
                    className="cw-svg-tag"
                    fill={UNIT_COLORS[idx]}
                    stroke="var(--card)"
                    strokeWidth={3.5}
                    paintOrder="stroke"
                  >
                    h{idx + 1}
                  </text>
                </g>
              );
            })}
            <path d={sumPath} fill="none" stroke="var(--foreground)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </g>

          <text x={plot.padLeft + plot.plotW} y={16} textAnchor="end" className="cw-svg-tag">
            <tspan fill="var(--foreground)">— Sum y(x)</tspan>
            {preset.targetFn && <tspan fill="var(--cw-contrast)">{"   --- Target t(x)"}</tspan>}
            {showBasis && <tspan fill="var(--cw-accent)">{"   ··· φₖ ReLU"}</tspan>}
          </text>
        </svg>
      </div>

      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">
            Output bias <CourseMath tex="\phi_0" />
          </span>
          <span className="cw-control-val">{fmtNum(phi0, 2)}</span>
        </div>
        <input
          type="range"
          className="cw-slider"
          style={{ minHeight: 44 }}
          min={-1.5}
          max={1.5}
          step={0.05}
          value={phi0}
          aria-label="Output bias phi 0"
          onChange={(e) => setPhi0(Number(e.target.value))}
        />
      </div>

      <div className="cw-controls">
        {units.map((u, i) => {
          const idx = i as 0 | 1 | 2;
          const xk = -u.theta0 / u.theta1;
          return (
            <div key={idx} className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">
                  <span className="cw-swatch" style={{ background: UNIT_COLORS[idx] }} />
                  Unit {idx + 1} · <CourseMath tex={`\\phi_${idx + 1}`} />
                </span>
                <span className="cw-control-val">{fmtNum(u.phi, 1)}</span>
              </div>
              <input
                type="range"
                className="cw-slider"
                style={{ minHeight: 44 }}
                min={-3.0}
                max={3.0}
                step={0.1}
                value={u.phi}
                aria-label={`Unit ${idx + 1} weight phi ${idx + 1}`}
                onChange={(e) => updateUnit(idx, "phi", Number(e.target.value))}
              />
              <div className="cw-control-head">
                <span className="cw-control-label">
                  Hinge <CourseMath tex={`\\theta_{${idx + 1}0}`} /> (<CourseMath tex={`x_${idx + 1}=${fmtNum(xk, 1)}`} />)
                </span>
                <span className="cw-control-val">{fmtNum(u.theta0, 1)}</span>
              </div>
              <input
                type="range"
                className="cw-slider"
                style={{ minHeight: 44 }}
                min={-1.8}
                max={1.8}
                step={0.1}
                value={u.theta0}
                aria-label={`Unit ${idx + 1} hinge bias theta ${idx + 1} 0`}
                onChange={(e) => updateUnit(idx, "theta0", Number(e.target.value))}
              />
            </div>
          );
        })}
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Shallow ReLU net</span>
          <span className="cw-metric-v">
            <CourseMath tex="y = \phi_0 + \sum_{k=1}^{3}\phi_k\,\mathrm{ReLU}(\theta_{k0}+x)" />
          </span>
          <span className="cw-metric-k">{activeRegions} linear regions on [−2, 2]</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Hinge knots</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`(${fmtNum(-units[0].theta0, 1)},\\; ${fmtNum(-units[1].theta0, 1)},\\; ${fmtNum(-units[2].theta0, 1)})`} />
          </span>
          <span className="cw-metric-k">
            Slope bends by <CourseMath tex="\phi_k" /> at <CourseMath tex="x_k=-\theta_{k0}" />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">
            {mse !== null ? (
              <>
                Live MSE vs. <CourseMath tex={preset.targetTex ?? ""} />
              </>
            ) : (
              "Output range on [−2, 2]"
            )}
          </span>
          <span className={`cw-metric-v ${mse === null ? "" : mse < 0.05 ? "cw-positive" : mse < 0.2 ? "cw-accent" : "cw-contrast"}`}>
            {mse !== null ? (
              <CourseMath tex={`\\mathcal{L}_{\\text{MSE}} = ${fmtNum(mse, 4)}`} />
            ) : (
              <CourseMath tex={`[${fmtNum(minY, 2)},\\; ${fmtNum(maxY, 2)}]`} />
            )}
          </span>
          {mse !== null && (
            <div className="cw-bar-track" aria-hidden="true">
              <div className="cw-bar-fill" style={{ width: `${mseScorePct}%` }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
