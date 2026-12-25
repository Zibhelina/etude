import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CourseMath } from "./math-label";
import {
  CALC_COLORS,
  PlotGridAndAxes,
  WidgetGoalStrip,
  autoTicks,
  clamp,
  compileMathExpr,
  createPlot,
  fmtNum,
  numericIntegral,
  samplePath,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";

type RiemannRule = "left" | "right" | "midpoint" | "trapezoid" | "darboux";

interface RiemannPreset {
  id: string;
  tex: string;
  integralTex: string;
  a: number;
  b: number;
  exact: number;
  fn: (x: number) => number;
  yMin: number;
  yMax: number;
  xTicks: number[];
  yTicks: number[];
}

const DEFAULT_RIEMANN_PRESETS: RiemannPreset[] = [
  {
    id: "quad",
    tex: "0.4x^2 + 0.5\\;\\text{on}\\;[0,3]",
    integralTex: "\\int_0^3 (0.4x^2 + 0.5)\\,dx",
    a: 0,
    b: 3,
    exact: 5.1,
    fn: (x) => 0.4 * x * x + 0.5,
    yMin: -0.1,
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
    yMin: -0.1,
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
    yMin: -0.1,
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
  { id: "darboux", label: "Darboux", sym: "D" },
];

function isRiemannRule(v: unknown): v is RiemannRule {
  return v === "left" || v === "right" || v === "midpoint" || v === "trapezoid" || v === "darboux";
}

export function RiemannIntegralWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const clipId = useId();
  const isDarbouxChallenge = challenge?.mode === "darboux-pinch";

  const presets = useMemo<RiemannPreset[]>(() => {
    const fnStr =
      typeof config?.defaultFn === "string"
        ? config.defaultFn
        : typeof config?.defaultFunction === "string"
          ? config.defaultFunction
          : null;
    if (fnStr) {
      const fn = compileMathExpr(fnStr);
      if (fn) {
        const a = typeof config?.a === "number" ? config.a : 0;
        const b = typeof config?.b === "number" && config.b > a ? config.b : a + 3;
        const exact =
          typeof config?.exactValue === "number" && Number.isFinite(config.exactValue)
            ? config.exactValue
            : numericIntegral(fn, a, b, 200);
        let lo = 0;
        let hi = 0.5;
        for (let i = 0; i <= 100; i++) {
          const y = fn(a + ((b - a) * i) / 100);
          if (Number.isFinite(y)) {
            if (y < lo) lo = y;
            if (y > hi) hi = y;
          }
        }
        const padY = Math.max(0.3, (hi - lo) * 0.14);
        const yMin = lo < 0 ? lo - padY : -0.1;
        const yMax = hi + padY;
        const tex = typeof config?.tex === "string" ? config.tex : `${fnStr.replace(/\*/g, "\\cdot ")}\\;\\text{on}\\;[${a},${b}]`;
        return [
          {
            id: "custom",
            tex,
            integralTex: `\\int_{${a}}^{${b}} (${fnStr.replace(/\*/g, "\\cdot ")})\\,dx`,
            a,
            b,
            exact,
            fn,
            yMin,
            yMax,
            xTicks: autoTicks(a, b, 5),
            yTicks: autoTicks(Math.max(0, Math.floor(yMin)), yMax, 4),
          },
        ];
      }
    }
    return DEFAULT_RIEMANN_PRESETS;
  }, [config]);

  const initRule: RiemannRule = isDarbouxChallenge
    ? "darboux"
    : isRiemannRule(config?.mode)
      ? config.mode
      : isRiemannRule(config?.defaultRule)
        ? config.defaultRule
        : "midpoint";
  const maxN = typeof config?.maxN === "number" ? clamp(Math.round(config.maxN), 24, 120) : isDarbouxChallenge ? 80 : 48;
  const initN = typeof config?.defaultN === "number" ? clamp(Math.round(config.defaultN), 2, maxN) : isDarbouxChallenge ? 5 : 8;

  const [presetId, setPresetId] = useState<string>(presets[0].id);
  const [rule, setRule] = useState<RiemannRule>(initRule);
  const [n, setN] = useState<number>(initN);

  const activeRule: RiemannRule = isDarbouxChallenge ? "darboux" : rule;
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];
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
      yMin: preset.yMin,
      yMax: preset.yMax,
    });
  }, [preset]);

  const { slices, approx, lowerSum, upperSum } = useMemo(() => {
    let total = 0;
    let lower = 0;
    let upper = 0;
    const list: Array<{
      i: number;
      x0: number;
      x1: number;
      yL: number;
      yR: number;
      yMin: number;
      yMax: number;
      ySample: number;
      xSample: number;
    }> = [];

    for (let i = 0; i < n; i++) {
      const x0 = preset.a + i * dx;
      const x1 = x0 + dx;
      const yL = preset.fn(x0);
      const yR = preset.fn(x1);
      let sMin = Math.min(yL, yR);
      let sMax = Math.max(yL, yR);
      for (let k = 1; k < 16; k++) {
        const y = preset.fn(x0 + (dx * k) / 16);
        if (y < sMin) sMin = y;
        if (y > sMax) sMax = y;
      }
      lower += sMin * dx;
      upper += sMax * dx;

      if (activeRule === "trapezoid") {
        total += 0.5 * (yL + yR) * dx;
        list.push({ i, x0, x1, yL, yR, yMin: sMin, yMax: sMax, ySample: 0.5 * (yL + yR), xSample: 0.5 * (x0 + x1) });
      } else if (activeRule === "darboux") {
        total += 0.5 * (sMin + sMax) * dx;
        list.push({ i, x0, x1, yL, yR, yMin: sMin, yMax: sMax, ySample: sMin, xSample: 0.5 * (x0 + x1) });
      } else {
        const xSample = activeRule === "left" ? x0 : activeRule === "right" ? x1 : 0.5 * (x0 + x1);
        const ySample = preset.fn(xSample);
        total += ySample * dx;
        list.push({ i, x0, x1, yL, yR, yMin: sMin, yMax: sMax, ySample, xSample });
      }
    }
    return { slices: list, approx: total, lowerSum: lower, upperSum: upper };
  }, [preset, n, dx, activeRule]);

  const darbouxGap = Math.max(0, upperSum - lowerSum);
  const absError = activeRule === "darboux" ? darbouxGap : Math.abs(approx - preset.exact);
  const relErrorPct = (absError / Math.max(0.1, Math.abs(preset.exact))) * 100;
  const curvePath = useMemo(() => samplePath(preset.fn, preset.a, preset.b, 180, plot), [preset, plot]);
  const ruleMeta = RULES.find((r) => r.id === activeRule) ?? RULES[0];

  const tol =
    challenge?.tolerance ??
    (typeof challenge?.target === "number" && challenge.target > 0 ? challenge.target : 0.35);

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!isDarbouxChallenge) return null;
    const satisfied = darbouxGap <= tol;
    // Reference initial gap at n=2 to build calm 0..1 progress
    const approxInitialGap = Math.max(tol * 4, darbouxGap * (n / 2));
    const progress = satisfied ? 1 : clamp(1 - (darbouxGap - tol) / Math.max(0.5, approxInitialGap), 0.06, 0.94);
    return {
      progress,
      satisfied,
      readout: satisfied
        ? `U − L = ${fmtNum(darbouxGap, 3)} ≤ ${tol} (n = ${n})`
        : `U − L = ${fmtNum(darbouxGap, 3)} (target ≤ ${tol})`,
      snapshot: { n, lowerSum: Number(lowerSum.toFixed(4)), upperSum: Number(upperSum.toFixed(4)), gap: Number(darbouxGap.toFixed(4)) },
    };
  }, [isDarbouxChallenge, darbouxGap, tol, n, lowerSum, upperSum]);

  const onGoalRef = useRef(onGoalChange);
  onGoalRef.current = onGoalChange;
  useEffect(() => {
    if (telemetry && onGoalRef.current) onGoalRef.current(telemetry);
  }, [telemetry?.progress, telemetry?.satisfied, telemetry?.readout]);

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isDarbouxChallenge && presets.length > 1 && (
        <div className="cw-tabs" role="tablist" aria-label="Integral function presets">
          {presets.map((p) => (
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
      )}

      <div className={isDarbouxChallenge ? "cw-controls cw-controls-single" : "cw-controls"}>
        {!isDarbouxChallenge && (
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
                  aria-pressed={r.id === activeRule}
                  onClick={() => setRule(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Slices <CourseMath tex="n" />
            </span>
            <span className="cw-control-val" style={{ color: CALC_COLORS.input }}>
              {n} (<CourseMath tex={`\\Delta x = ${dx.toFixed(3)}`} />)
            </span>
          </div>
          <input
            type="range"
            className="cw-slider cw-slider-input"
            data-swipe-lock="true"
            min={2}
            max={maxN}
            step={1}
            value={n}
            aria-label="Number of slices n"
            onChange={(e) => setN(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Riemann and Darboux sum visualization">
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
              const w = Math.max(0.5, px1 - px0);
              const py0 = plot.sy(0);

              if (activeRule === "darboux") {
                const pyLowTop = plot.sy(Math.max(0, s.yMin));
                const pyLowBot = plot.sy(Math.min(0, s.yMin));
                const pyCapTop = plot.sy(s.yMax);
                const pyCapBot = plot.sy(s.yMin);
                return (
                  <g key={s.i}>
                    <rect
                      x={px0}
                      y={pyLowTop}
                      width={w}
                      height={Math.max(0, pyLowBot - pyLowTop)}
                      fill={CALC_COLORS.areaFill}
                      stroke={CALC_COLORS.area}
                      strokeWidth={n > 36 ? 0.5 : 0.9}
                    />
                    <rect
                      x={px0}
                      y={Math.min(pyCapTop, pyCapBot)}
                      width={w}
                      height={Math.max(0, Math.abs(pyCapBot - pyCapTop))}
                      fill={CALC_COLORS.errorFill}
                      stroke={CALC_COLORS.error}
                      strokeWidth={n > 36 ? 0.6 : 1}
                    />
                  </g>
                );
              }

              if (activeRule === "trapezoid") {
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
                    fill={CALC_COLORS.areaFill}
                    stroke={CALC_COLORS.area}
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
                  width={w}
                  height={Math.max(0, pyBot - pyTop)}
                  rx={0}
                  fill={CALC_COLORS.areaFill}
                  stroke={CALC_COLORS.area}
                  strokeWidth={n > 30 ? 0.6 : 1}
                />
              );
            })}

            <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            {activeRule !== "darboux" &&
              n <= 18 &&
              slices.map((s) =>
                activeRule === "trapezoid" ? (
                  <g key={`dot-${s.i}`}>
                    <circle cx={plot.sx(s.x0)} cy={plot.sy(s.yL)} r={2.8} fill={CALC_COLORS.output} />
                    {s.i === n - 1 && <circle cx={plot.sx(s.x1)} cy={plot.sy(s.yR)} r={2.8} fill={CALC_COLORS.output} />}
                  </g>
                ) : (
                  <circle
                    key={`dot-${s.i}`}
                    cx={plot.sx(s.xSample)}
                    cy={plot.sy(s.ySample)}
                    r={3}
                    fill={CALC_COLORS.output}
                    stroke="var(--card)"
                    strokeWidth={1}
                  />
                ),
              )}
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        {activeRule === "darboux" ? (
          <>
            <div className="cw-metric">
              <span className="cw-metric-k">Lower Darboux sum</span>
              <span className="cw-metric-v" style={{ color: CALC_COLORS.area }}>
                <CourseMath tex={`L_{${n}} = ${fmtNum(lowerSum, 4)}`} />
              </span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Upper Darboux sum</span>
              <span className="cw-metric-v">
                <CourseMath tex={`U_{${n}} = ${fmtNum(upperSum, 4)}`} />
              </span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Crimson error strip</span>
              <span className="cw-metric-v" style={{ color: darbouxGap <= tol ? CALC_COLORS.slope : CALC_COLORS.error }}>
                <CourseMath tex={`U_{${n}} - L_{${n}} = ${fmtNum(darbouxGap, 4)}`} />
              </span>
              <div className="cw-bar-track" aria-hidden="true">
                <div
                  className="cw-bar-fill"
                  style={{
                    width: `${clamp(relErrorPct * 2.4, 0, 100)}%`,
                    background: darbouxGap <= tol ? CALC_COLORS.slope : CALC_COLORS.error,
                  }}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="cw-metric">
              <span className="cw-metric-k">Approximation</span>
              <span className="cw-metric-v" style={{ color: CALC_COLORS.area }}>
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
              <span className="cw-metric-v" style={{ color: absError < 0.03 ? CALC_COLORS.slope : CALC_COLORS.output }}>
                <CourseMath tex={`|S_n - I| = ${fmtNum(absError, 4)}`} />
              </span>
              <div className="cw-bar-track" aria-hidden="true">
                <div className="cw-bar-fill" style={{ width: `${clamp(relErrorPct * 4, 0, 100)}%`, background: CALC_COLORS.area }} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
