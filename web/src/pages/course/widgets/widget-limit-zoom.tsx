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

interface LimitPreset {
  id: "hole" | "sinc" | "jump";
  tex: string;
  a: number;
  limit: number | null;
  leftLimit: number;
  rightLimit: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xTicks: number[];
  yTicks: number[];
  fn: (x: number) => number;
  deltaFor: (eps: number) => number | null;
}

function sincDelta(eps: number): number {
  if (eps >= 1.22) return 3.6;
  let lo = 0;
  let hi = Math.PI;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    const val = mid < 1e-8 ? 1 : Math.sin(mid) / mid;
    if (1 - val <= eps) lo = mid;
    else hi = mid;
  }
  return lo;
}

const LIMIT_PRESETS: LimitPreset[] = [
  {
    id: "hole",
    tex: "\\frac{x^2 - 1}{x - 1}\\;\\text{at}\\;a = 1",
    a: 1,
    limit: 2,
    leftLimit: 2,
    rightLimit: 2,
    xMin: -0.5,
    xMax: 2.5,
    yMin: -0.2,
    yMax: 3.8,
    xTicks: [0, 0.5, 1, 1.5, 2],
    yTicks: [0, 1, 2, 3],
    fn: (x) => (x * x - 1) / (x - 1),
    deltaFor: (eps) => eps,
  },
  {
    id: "sinc",
    tex: "\\frac{\\sin x}{x}\\;\\text{at}\\;a = 0",
    a: 0,
    limit: 1,
    leftLimit: 1,
    rightLimit: 1,
    xMin: -4.2,
    xMax: 4.2,
    yMin: -0.4,
    yMax: 1.5,
    xTicks: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
    yTicks: [-0.2, 0, 0.5, 1, 1.4],
    fn: (x) => Math.sin(x) / x,
    deltaFor: sincDelta,
  },
  {
    id: "jump",
    tex: "\\frac{|x - 1|}{x - 1}\\;\\text{at}\\;a = 1",
    a: 1,
    limit: null,
    leftLimit: -1,
    rightLimit: 1,
    xMin: -0.5,
    xMax: 2.5,
    yMin: -1.6,
    yMax: 1.6,
    xTicks: [0, 0.5, 1, 1.5, 2],
    yTicks: [-1, 0, 1],
    fn: (x) => (x < 1 ? -1 : 1),
    deltaFor: () => null,
  },
];

const DX_STEPS = [0.5, 0.1, 0.01, 0.001];

export function LimitZoomWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initialId =
    typeof config?.defaultPreset === "string" &&
    LIMIT_PRESETS.some((p) => p.id === config.defaultPreset)
      ? (config.defaultPreset as LimitPreset["id"])
      : "hole";

  const [presetId, setPresetId] = useState<LimitPreset["id"]>(initialId);
  // Slider u in [0, 100]: dx = 10^(-3 * u / 100), so u=15 => ~0.355, u=100 => 0.001
  const [zoomU, setZoomU] = useState<number>(22);
  const [epsilon, setEpsilon] = useState<number>(0.3);

  const preset = LIMIT_PRESETS.find((p) => p.id === presetId) ?? LIMIT_PRESETS[0];
  const dx = useMemo(() => Math.pow(10, (-3 * zoomU) / 100), [zoomU]);

  const xLeft = preset.a - dx;
  const xRight = preset.a + dx;
  const yLeft = preset.fn(xLeft);
  const yRight = preset.fn(xRight);
  const delta = preset.deltaFor(epsilon);
  const withinEpsilon =
    preset.limit !== null &&
    Math.abs(yLeft - preset.limit) <= epsilon + 1e-9 &&
    Math.abs(yRight - preset.limit) <= epsilon + 1e-9;

  const plot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 292,
        padLeft: 48,
        padRight: 64,
        padTop: 28,
        padBottom: 36,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.yMin,
        yMax: preset.yMax,
      }),
    [preset],
  );

  const leftCurve = useMemo(
    () => samplePath(preset.fn, preset.xMin, preset.a - 1e-4, 120, plot),
    [preset, plot],
  );
  const rightCurve = useMemo(
    () => samplePath(preset.fn, preset.a + 1e-4, preset.xMax, 120, plot),
    [preset, plot],
  );

  const setExactDx = (targetDx: number) => {
    const u = clamp((-Math.log10(targetDx) / 3) * 100, 0, 100);
    setZoomU(u);
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Limit function presets">
        {LIMIT_PRESETS.map((p) => (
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
            <span className="cw-control-label">
              Approach offset <CourseMath tex="\Delta x" />
            </span>
            <span className="cw-control-val">
              <CourseMath tex={`\\pm ${dx >= 0.01 ? dx.toFixed(3) : dx.toFixed(4)}`} />
            </span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0}
            max={100}
            step={0.5}
            value={zoomU}
            aria-label="Approach offset delta x"
            onChange={(e) => setZoomU(Number(e.target.value))}
          />
          <div className="cw-row">
            {DX_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                className="cw-btn cw-btn-compact"
                aria-pressed={Math.abs(dx - step) / step < 0.08}
                onClick={() => setExactDx(step)}
              >
                {step}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Tolerance band <CourseMath tex="\varepsilon" />
            </span>
            <span className="cw-control-val">{epsilon.toFixed(2)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0.05}
            max={0.8}
            step={0.01}
            value={epsilon}
            aria-label="Epsilon tolerance band"
            onChange={(e) => setEpsilon(Number(e.target.value))}
          />
          <div className="cw-control-head">
            <span className="cw-control-label">
              {delta !== null ? (
                <>
                  Induced corridor <CourseMath tex={`\\delta \\approx ${delta.toFixed(3)}`} />
                </>
              ) : (
                <>Jump gap is 2.00 — no single <CourseMath tex="\delta" /> traps both sides</>
              )}
            </span>
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Limit coordinate plot">
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes
            plot={plot}
            xTicks={preset.xTicks}
            yTicks={preset.yTicks}
            yAxisLabel="f(x)"
          />

          <g clipPath={`url(#${clipId})`}>
            {/* Epsilon band and delta corridor when limit exists */}
            {preset.limit !== null && (
              <>
                <rect
                  x={plot.padLeft}
                  y={plot.sy(preset.limit + epsilon)}
                  width={plot.plotW}
                  height={Math.max(1, plot.sy(preset.limit - epsilon) - plot.sy(preset.limit + epsilon))}
                  fill="var(--cw-accent-soft)"
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.limit + epsilon)}
                  y2={plot.sy(preset.limit + epsilon)}
                  stroke="var(--cw-accent)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.75}
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.limit - epsilon)}
                  y2={plot.sy(preset.limit - epsilon)}
                  stroke="var(--cw-accent)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.75}
                />
                {delta !== null && (
                  <>
                    <rect
                      x={plot.sx(preset.a - delta)}
                      y={plot.padTop}
                      width={Math.max(1, plot.sx(preset.a + delta) - plot.sx(preset.a - delta))}
                      height={plot.plotH}
                      fill="var(--cw-contrast-soft)"
                    />
                    <line
                      x1={plot.sx(preset.a - delta)}
                      x2={plot.sx(preset.a - delta)}
                      y1={plot.padTop}
                      y2={plot.padTop + plot.plotH}
                      stroke="var(--cw-contrast)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                      opacity={0.75}
                    />
                    <line
                      x1={plot.sx(preset.a + delta)}
                      x2={plot.sx(preset.a + delta)}
                      y1={plot.padTop}
                      y2={plot.padTop + plot.plotH}
                      stroke="var(--cw-contrast)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                      opacity={0.75}
                    />
                  </>
                )}
              </>
            )}

            {/* Jump reference lines */}
            {preset.limit === null && (
              <>
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(1)}
                  y2={plot.sy(1)}
                  stroke="var(--cw-negative)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.45}
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(-1)}
                  y2={plot.sy(-1)}
                  stroke="var(--cw-negative)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.45}
                />
              </>
            )}

            {/* Vertical guide at x = a */}
            <line
              x1={plot.sx(preset.a)}
              x2={plot.sx(preset.a)}
              y1={plot.padTop}
              y2={plot.padTop + plot.plotH}
              stroke="var(--cw-axis)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />

            {/* Curve branches */}
            <path d={leftCurve} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
            <path d={rightCurve} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            {/* Drop lines for approaching points */}
            <line
              x1={plot.sx(xLeft)}
              x2={plot.sx(xLeft)}
              y1={plot.sy(yLeft)}
              y2={plot.sy(0)}
              stroke="var(--cw-accent)"
              strokeWidth={1}
              strokeDasharray="2 3"
              opacity={0.7}
            />
            <line
              x1={plot.sx(xRight)}
              x2={plot.sx(xRight)}
              y1={plot.sy(yRight)}
              y2={plot.sy(0)}
              stroke="var(--cw-contrast)"
              strokeWidth={1}
              strokeDasharray="2 3"
              opacity={0.7}
            />

            {/* Open hole(s) at discontinuity x = a */}
            {preset.limit !== null ? (
              <circle
                cx={plot.sx(preset.a)}
                cy={plot.sy(preset.limit)}
                r={5.5}
                fill="var(--card)"
                stroke="var(--foreground)"
                strokeWidth={2}
              />
            ) : (
              <>
                <circle
                  cx={plot.sx(preset.a)}
                  cy={plot.sy(preset.leftLimit)}
                  r={5.5}
                  fill="var(--card)"
                  stroke="var(--cw-negative)"
                  strokeWidth={2}
                />
                <circle
                  cx={plot.sx(preset.a)}
                  cy={plot.sy(preset.rightLimit)}
                  r={5.5}
                  fill="var(--card)"
                  stroke="var(--cw-negative)"
                  strokeWidth={2}
                />
              </>
            )}

            {/* Left and right approaching dots */}
            <circle cx={plot.sx(xLeft)} cy={plot.sy(yLeft)} r={5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
            <circle cx={plot.sx(xRight)} cy={plot.sy(yRight)} r={5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
          </g>

          {/* Safe right-margin labels (outside clipped plot box — zero overlap) */}
          {preset.limit !== null ? (
            <>
              <text
                x={plot.padLeft + plot.plotW + 6}
                y={clamp(plot.sy(preset.limit + epsilon) + 3.5, plot.padTop + 10, plot.padTop + plot.plotH - 22)}
                className="cw-svg-tick"
                fill="var(--cw-accent)"
              >
                L + ε
              </text>
              <text
                x={plot.padLeft + plot.plotW + 6}
                y={clamp(plot.sy(preset.limit - epsilon) + 3.5, plot.padTop + 24, plot.padTop + plot.plotH - 4)}
                className="cw-svg-tick"
                fill="var(--cw-accent)"
              >
                L − ε
              </text>
              {delta !== null && (
                <text
                  x={plot.sx(preset.a)}
                  y={plot.padTop - 8}
                  textAnchor="middle"
                  className="cw-svg-tag"
                  fill="var(--cw-contrast)"
                >
                  2δ corridor
                </text>
              )}
            </>
          ) : (
            <text
              x={plot.padLeft + plot.plotW + 6}
              y={plot.sy(0) + 4}
              className="cw-svg-tag"
              fill="var(--cw-negative)"
            >
              Jump
            </text>
          )}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">
            Left approach <CourseMath tex="x^-" />
          </span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`x^- = ${fmtNum(xLeft, 4)}`} />
          </span>
          <span className="cw-metric-k">
            <CourseMath tex={`f(x^-) = ${fmtNum(yLeft, 5)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">
            Right approach <CourseMath tex="x^+" />
          </span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={`x^+ = ${fmtNum(xRight, 4)}`} />
          </span>
          <span className="cw-metric-k">
            <CourseMath tex={`f(x^+) = ${fmtNum(yRight, 5)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Two-sided limit</span>
          <span className={`cw-metric-v ${preset.limit !== null ? "cw-positive" : "cw-negative"}`}>
            {preset.limit !== null ? (
              <CourseMath tex={`\\lim_{x \\to ${preset.a}} f(x) = ${preset.limit}`} />
            ) : (
              <CourseMath tex={`\\lim_{x \\to ${preset.a}} f(x)\\;\\text{DNE}`} />
            )}
          </span>
          <span className="cw-metric-k">
            {preset.limit !== null
              ? withinEpsilon
                ? "Both outputs sit inside the ε-band"
                : "Shrink Δx below δ to enter the ε-band"
              : "Left limit −1 ≠ right limit +1"}
          </span>
        </div>
      </div>
    </div>
  );
}
