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

type RiemannRule = "left" | "right" | "midpoint" | "trapezoid";

interface RiemannPreset {
  id: "quad" | "sine" | "arch";
  tex: string;
  integralTex: string;
  a: number;
  b: number;
  exact: number;
  fn: (x: number) => number;
  yMax: number;
  xTicks: number[];
  yTicks: number[];
}

const RIEMANN_PRESETS: RiemannPreset[] = [
  {
    id: "quad",
    tex: "0.4x^2 + 0.5\\;\\text{on}\\;[0,3]",
    integralTex: "\\int_0^3 (0.4x^2 + 0.5)\\,dx",
    a: 0,
    b: 3,
    exact: 5.1,
    fn: (x) => 0.4 * x * x + 0.5,
    yMax: 4.5,
    xTicks: [0, 1, 2, 3],
    yTicks: [0, 1, 2, 3, 4],
  },
  {
    id: "sine",
    tex: "\\sin(x) + 1.2\\;\\text{on}\\;[0,\\pi]",
    integralTex: "\\int_0^\\pi (\\sin x + 1.2)\\,dx",
    a: 0,
    b: Math.PI,
    exact: 2 + 1.2 * Math.PI,
    fn: (x) => Math.sin(x) + 1.2,
    yMax: 2.5,
    xTicks: [0, Math.PI / 2, Math.PI],
    yTicks: [0, 1, 2],
  },
  {
    id: "arch",
    tex: "2x - 0.5x^2\\;\\text{on}\\;[0,4]",
    integralTex: "\\int_0^4 (2x - 0.5x^2)\\,dx",
    a: 0,
    b: 4,
    exact: 16 / 3,
    fn: (x) => 2 * x - 0.5 * x * x,
    yMax: 2.4,
    xTicks: [0, 1, 2, 3, 4],
    yTicks: [0, 1, 2],
  },
];

const RULES: Array<{ id: RiemannRule; label: string; sym: string }> = [
  { id: "left", label: "Left", sym: "L" },
  { id: "right", label: "Right", sym: "R" },
  { id: "midpoint", label: "Midpoint", sym: "M" },
  { id: "trapezoid", label: "Trapezoid", sym: "T" },
];

export function RiemannIntegralWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initRule: RiemannRule =
    config?.defaultRule === "left" ||
    config?.defaultRule === "right" ||
    config?.defaultRule === "midpoint" ||
    config?.defaultRule === "trapezoid"
      ? config.defaultRule
      : "midpoint";
  const initN =
    typeof config?.defaultN === "number" ? clamp(Math.round(config.defaultN), 2, 48) : 8;

  const [presetId, setPresetId] = useState<RiemannPreset["id"]>("quad");
  const [rule, setRule] = useState<RiemannRule>(initRule);
  const [n, setN] = useState<number>(initN);

  const preset = RIEMANN_PRESETS.find((p) => p.id === presetId) ?? RIEMANN_PRESETS[0];
  const dx = (preset.b - preset.a) / n;

  const plot = useMemo(() => {
    const padX = (preset.b - preset.a) * 0.06;
    return createPlot({
      width: 640,
      height: 268,
      padLeft: 48,
      padRight: 24,
      padTop: 22,
      padBottom: 32,
      xMin: preset.a - padX,
      xMax: preset.b + padX,
      yMin: -0.1,
      yMax: preset.yMax,
    });
  }, [preset]);

  const { slices, approx } = useMemo(() => {
    let total = 0;
    const list: Array<{
      i: number;
      x0: number;
      x1: number;
      yL: number;
      yR: number;
      ySample: number;
      xSample: number;
    }> = [];

    for (let i = 0; i < n; i++) {
      const x0 = preset.a + i * dx;
      const x1 = x0 + dx;
      const yL = preset.fn(x0);
      const yR = preset.fn(x1);
      if (rule === "trapezoid") {
        total += 0.5 * (yL + yR) * dx;
        list.push({ i, x0, x1, yL, yR, ySample: 0.5 * (yL + yR), xSample: 0.5 * (x0 + x1) });
      } else {
        const xSample = rule === "left" ? x0 : rule === "right" ? x1 : 0.5 * (x0 + x1);
        const ySample = preset.fn(xSample);
        total += ySample * dx;
        list.push({ i, x0, x1, yL, yR, ySample, xSample });
      }
    }
    return { slices: list, approx: total };
  }, [preset, n, dx, rule]);

  const absError = Math.abs(approx - preset.exact);
  const relErrorPct = (absError / preset.exact) * 100;
  const curvePath = useMemo(
    () => samplePath(preset.fn, preset.a, preset.b, 180, plot),
    [preset, plot],
  );
  const ruleMeta = RULES.find((r) => r.id === rule) ?? RULES[0];

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Integral function presets">
        {RIEMANN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            className="cw-tab"
            aria-selected={p.id === preset.id}
            onClick={() => setPresetId(p.id)}
          >
            <CourseMath tex={p.tex} />
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Quadrature rule</span>
          </div>
          <div className="cw-row" role="group" aria-label="Riemann sum rule">
            {RULES.map((r) => (
              <button
                key={r.id}
                type="button"
                className="cw-btn"
                aria-pressed={r.id === rule}
                onClick={() => setRule(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Slices <CourseMath tex="n" />
            </span>
            <span className="cw-control-val">
              {n} (<CourseMath tex={`\\Delta x = ${dx.toFixed(3)}`} />)
            </span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={2}
            max={48}
            step={1}
            value={n}
            aria-label="Number of slices n"
            onChange={(e) => setN(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Riemann sum visualization">
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={plot} xTicks={preset.xTicks} yTicks={preset.yTicks} yAxisLabel="f(x)" />

          <g clipPath={`url(#${clipId})`}>
            {slices.map((s) => {
              const px0 = plot.sx(s.x0);
              const px1 = plot.sx(s.x1);
              const py0 = plot.sy(0);

              if (rule === "trapezoid") {
                const pts = [
                  `${px0.toFixed(2)},${py0.toFixed(2)}`,
                  `${px0.toFixed(2)},${plot.sy(s.yL).toFixed(2)}`,
                  `${px1.toFixed(2)},${plot.sy(s.yR).toFixed(2)}`,
                  `${px1.toFixed(2)},${py0.toFixed(2)}`,
                ].join(" ");
                return (
                  <polygon
                    key={s.i}
                    points={pts}
                    fill="var(--cw-accent-fill)"
                    stroke="var(--cw-accent)"
                    strokeWidth={n > 30 ? 0.6 : 1}
                  />
                );
              }

              const pyTop = plot.sy(Math.max(0, s.ySample));
              const pyBot = plot.sy(Math.min(0, s.ySample));
              return (
                <rect
                  key={s.i}
                  x={px0}
                  y={pyTop}
                  width={Math.max(0.5, px1 - px0)}
                  height={Math.max(0, pyBot - pyTop)}
                  rx={0}
                  fill="var(--cw-accent-fill)"
                  stroke="var(--cw-accent)"
                  strokeWidth={n > 30 ? 0.6 : 1}
                />
              );
            })}

            <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            {/* Sample dots for small slice counts */}
            {n <= 18 &&
              slices.map((s) =>
                rule === "trapezoid" ? (
                  <g key={`dot-${s.i}`}>
                    <circle cx={plot.sx(s.x0)} cy={plot.sy(s.yL)} r={2.8} fill="var(--cw-contrast)" />
                    {s.i === n - 1 && (
                      <circle cx={plot.sx(s.x1)} cy={plot.sy(s.yR)} r={2.8} fill="var(--cw-contrast)" />
                    )}
                  </g>
                ) : (
                  <circle
                    key={`dot-${s.i}`}
                    cx={plot.sx(s.xSample)}
                    cy={plot.sy(s.ySample)}
                    r={3}
                    fill="var(--cw-contrast)"
                    stroke="var(--card)"
                    strokeWidth={1}
                  />
                ),
              )}
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Approximation</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`${ruleMeta.sym}_{${n}} = ${fmtNum(approx, 4)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Exact integral</span>
          <span className="cw-metric-v">
            <CourseMath tex={`${preset.integralTex} = ${fmtNum(preset.exact, 4)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Absolute error</span>
          <span className={`cw-metric-v ${absError < 0.03 ? "cw-positive" : "cw-contrast"}`}>
            <CourseMath tex={`|S_n - I| = ${fmtNum(absError, 4)}`} />
          </span>
          <div className="cw-bar-track" aria-hidden="true">
            <div className="cw-bar-fill" style={{ width: `${clamp(relErrorPct * 4, 0, 100)}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
