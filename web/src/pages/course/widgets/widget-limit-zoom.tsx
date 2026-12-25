import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
  samplePath,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";

interface LimitPreset {
  id: string;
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

function numericDeltaFor(fn: (x: number) => number, a: number, limit: number, eps: number, maxSpan: number): number {
  const step = maxSpan / 240;
  let valid = 0;
  for (let d = step; d <= maxSpan; d += step) {
    const yl = fn(a - d);
    const yr = fn(a + d);
    if (!Number.isFinite(yl) || !Number.isFinite(yr)) break;
    if (Math.abs(yl - limit) > eps || Math.abs(yr - limit) > eps) break;
    valid = d;
  }
  return valid;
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

const DEFAULT_PRESETS: LimitPreset[] = [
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

function buildCustomPreset(raw: Record<string, unknown>, idx: number): LimitPreset | null {
  const expr = typeof raw.expr === "string" ? raw.expr : typeof raw.fn === "string" ? raw.fn : "";
  const fn = compileMathExpr(expr);
  if (!fn) return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `custom-${idx}`;
  const a = typeof raw.a === "number" && Number.isFinite(raw.a) ? raw.a : 1;
  const xMin = typeof raw.xMin === "number" ? raw.xMin : a - 1.5;
  const xMax = typeof raw.xMax === "number" ? raw.xMax : a + 1.5;
  const leftProbe = fn(a - 1e-4);
  const rightProbe = fn(a + 1e-4);
  const exists =
    typeof raw.exists === "boolean"
      ? raw.exists
      : raw.limit !== null && Number.isFinite(leftProbe) && Number.isFinite(rightProbe) && Math.abs(leftProbe - rightProbe) < 0.05;
  const limit =
    exists
      ? typeof raw.limit === "number" && Number.isFinite(raw.limit)
        ? raw.limit
        : 0.5 * (leftProbe + rightProbe)
      : null;

  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= 80; i++) {
    const x = xMin + ((xMax - xMin) * i) / 80;
    if (Math.abs(x - a) < 1e-4) continue;
    const y = fn(x);
    if (Number.isFinite(y) && Math.abs(y) < 1e3) {
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = -2;
    hi = 2;
  }
  const padY = Math.max(0.5, (hi - lo) * 0.22);
  const yMin = typeof raw.yMin === "number" ? raw.yMin : lo - padY;
  const yMax = typeof raw.yMax === "number" ? raw.yMax : hi + padY;
  const tex =
    typeof raw.tex === "string"
      ? raw.tex
      : `${expr.replace(/\*/g, "\\cdot ")}\\;\\text{at}\\;a = ${a}`;

  return {
    id,
    tex,
    a,
    limit,
    leftLimit: Number.isFinite(leftProbe) ? leftProbe : 0,
    rightLimit: Number.isFinite(rightProbe) ? rightProbe : 0,
    xMin,
    xMax,
    yMin,
    yMax,
    xTicks: autoTicks(xMin, xMax, 5),
    yTicks: autoTicks(yMin, yMax, 4),
    fn,
    deltaFor: (eps) => (limit === null ? null : numericDeltaFor(fn, a, limit, eps, Math.min(a - xMin, xMax - a))),
  };
}

const DX_STEPS = [0.5, 0.1, 0.01, 0.001];

export function LimitZoomWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const clipId = useId();
  const isEpsDeltaChallenge = challenge?.mode === "epsilon-delta-band";
  const isApproachChallenge = challenge?.mode === "approach-limit";

  const presets = useMemo<LimitPreset[]>(() => {
    const fnStr =
      typeof config?.defaultFn === "string"
        ? config.defaultFn
        : typeof config?.defaultFunction === "string"
          ? config.defaultFunction
          : null;
    if (fnStr) {
      const built = buildCustomPreset(
        {
          id: "custom",
          expr: fnStr,
          tex: typeof config?.tex === "string" ? config.tex : undefined,
          a: config?.defaultA ?? config?.a,
          limit: config?.limit,
          xMin: config?.xMin,
          xMax: config?.xMax,
          yMin: config?.yMin,
          yMax: config?.yMax,
        },
        0,
      );
      if (built) return [built];
    }
    if (Array.isArray(config?.presets) && config.presets.length > 0) {
      const parsed: LimitPreset[] = [];
      for (let i = 0; i < config.presets.length; i++) {
        const item = config.presets[i];
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const matchDefault = typeof rec.id === "string" ? DEFAULT_PRESETS.find((p) => p.id === rec.id) : null;
        if (matchDefault && (!rec.expr || (rec.id === "hole" && rec.a === 1) || (rec.id === "sinc" && rec.a === 0) || (rec.id === "jump" && rec.a === 1))) {
          parsed.push(matchDefault);
        } else {
          const built = buildCustomPreset(rec, i);
          if (built) parsed.push(built);
        }
      }
      if (parsed.length > 0) return parsed;
    }
    return DEFAULT_PRESETS;
  }, [config]);

  const initialId =
    typeof config?.defaultPreset === "string" && presets.some((p) => p.id === config.defaultPreset)
      ? config.defaultPreset
      : presets[0].id;

  const lockedEps =
    isEpsDeltaChallenge && typeof challenge?.target === "number" && challenge.target > 0
      ? challenge.target
      : typeof config?.defaultEps === "number" && config.defaultEps > 0
        ? config.defaultEps
        : 0.3;

  const [presetId, setPresetId] = useState<string>(initialId);
  const [zoomU, setZoomU] = useState<number>(() =>
    typeof config?.defaultZoomU === "number" && Number.isFinite(config.defaultZoomU)
      ? clamp(config.defaultZoomU, 0, 100)
      : 22,
  );
  const [epsilon, setEpsilon] = useState<number>(lockedEps);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];
  const maxDelta = Math.max(0.2, Math.min(preset.a - preset.xMin, preset.xMax - preset.a) * 0.92);
  const [userDelta, setUserDelta] = useState<number>(() =>
    typeof config?.defaultDelta === "number"
      ? clamp(config.defaultDelta, 0.02, maxDelta)
      : clamp(maxDelta * 0.72, 0.05, maxDelta),
  );
  const [draggingDelta, setDraggingDelta] = useState(false);

  const activeEps = isEpsDeltaChallenge ? lockedEps : epsilon;
  const dx = useMemo(() => Math.pow(10, (-3 * zoomU) / 100), [zoomU]);

  const xLeft = preset.a - dx;
  const xRight = preset.a + dx;
  const yLeft = preset.fn(xLeft);
  const yRight = preset.fn(xRight);
  const inducedDelta = preset.deltaFor(activeEps);
  const activeDelta = isEpsDeltaChallenge ? clamp(userDelta, 0.01, maxDelta) : inducedDelta;

  const plot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 288,
        padLeft: 48,
        padRight: 64,
        padTop: 28,
        padBottom: 34,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.yMin,
        yMax: preset.yMax,
      }),
    [preset],
  );

  const leftCurve = useMemo(() => samplePath(preset.fn, preset.xMin, preset.a - 1e-4, 120, plot), [preset, plot]);
  const rightCurve = useMemo(() => samplePath(preset.fn, preset.a + 1e-4, preset.xMax, 120, plot), [preset, plot]);

  // Evaluate ε-band violations across (a - activeDelta, a + activeDelta) \ {a}
  const { violationPath, maxViolation } = useMemo(() => {
    if (preset.limit === null || activeDelta === null || activeDelta <= 0) {
      return { violationPath: "", maxViolation: 0 };
    }
    const pts: string[] = [];
    let worst = 0;
    let pen = false;
    const samples = 160;
    for (let i = 0; i <= samples; i++) {
      const t = -activeDelta + (2 * activeDelta * i) / samples;
      if (Math.abs(t) < 1e-4) {
        pen = false;
        continue;
      }
      const x = preset.a + t;
      const y = preset.fn(x);
      if (!Number.isFinite(y)) {
        pen = false;
        continue;
      }
      const excess = Math.abs(y - preset.limit) - activeEps;
      if (excess > 1e-6) {
        if (excess > worst) worst = excess;
        pts.push(`${pen ? "L" : "M"}${plot.sx(x).toFixed(2)},${plot.sy(y).toFixed(2)}`);
        pen = true;
      } else {
        pen = false;
      }
    }
    return { violationPath: pts.join(" "), maxViolation: worst };
  }, [preset, activeDelta, activeEps, plot]);

  const withinEpsilon =
    preset.limit !== null &&
    Math.abs(yLeft - preset.limit) <= activeEps + 1e-9 &&
    Math.abs(yRight - preset.limit) <= activeEps + 1e-9;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!challenge) return null;
    if (isEpsDeltaChallenge && preset.limit !== null && activeDelta !== null) {
      const satisfied = maxViolation <= 1e-6 && activeDelta > 0;
      const ideal = Math.max(0.02, inducedDelta ?? activeEps);
      const progress = satisfied
        ? 1
        : clamp(1 - Math.min(1, maxViolation / Math.max(0.25, activeEps * 2)), 0.08, 0.92);
      return {
        progress,
        satisfied,
        readout: satisfied
          ? `δ = ${activeDelta.toFixed(3)} · 0 violations`
          : `δ = ${activeDelta.toFixed(3)} · pokes out by ${maxViolation.toFixed(3)}`,
        misconceptionId: satisfied ? undefined : activeDelta > ideal * 1.1 ? "M-eps-delta-too-wide" : undefined,
        snapshot: { delta: Number(activeDelta.toFixed(4)), epsilon: activeEps, maxViolation: Number(maxViolation.toFixed(4)) },
      };
    }
    if (isApproachChallenge && preset.limit !== null) {
      const tol = challenge.tolerance ?? 0.02;
      const gap = Math.max(Math.abs(yLeft - preset.limit), Math.abs(yRight - preset.limit));
      const satisfied = gap <= tol;
      const progress = satisfied ? 1 : clamp(1 - gap / Math.max(0.5, tol * 20), 0.05, 0.95);
      return {
        progress,
        satisfied,
        readout: satisfied ? `|f(x) − L| = ${gap.toFixed(4)} ≤ ${tol}` : `|f(x) − L| = ${gap.toFixed(4)}`,
        snapshot: { dx: Number(dx.toFixed(5)), gap: Number(gap.toFixed(5)) },
      };
    }
    return null;
  }, [challenge, isEpsDeltaChallenge, isApproachChallenge, preset.limit, activeDelta, maxViolation, inducedDelta, activeEps, yLeft, yRight, dx]);

  const onGoalRef = useRef(onGoalChange);
  onGoalRef.current = onGoalChange;
  useEffect(() => {
    if (telemetry && onGoalRef.current) onGoalRef.current(telemetry);
  }, [telemetry?.progress, telemetry?.satisfied, telemetry?.readout, telemetry?.misconceptionId]);

  const setExactDx = (targetDx: number) => {
    setZoomU(clamp((-Math.log10(targetDx) / 3) * 100, 0, 100));
  };

  const updateDeltaFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    const x = plot.invX(svgX);
    setUserDelta(clamp(Math.round(Math.abs(x - preset.a) * 100) / 100, 0.02, maxDelta));
  };

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isEpsDeltaChallenge && presets.length > 1 && (
        <div className="cw-tabs" role="tablist" aria-label="Limit function presets">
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

      {isEpsDeltaChallenge ? (
        <div className="cw-controls cw-controls-single">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Corridor half-width <CourseMath tex="\delta" /> (drag slider or plot walls)
              </span>
              <span className="cw-control-val" style={{ color: CALC_COLORS.input }}>
                <CourseMath tex={`\\delta = ${(activeDelta ?? 0).toFixed(3)}`} />
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-input"
              data-swipe-lock="true"
              min={0.02}
              max={Number(maxDelta.toFixed(2))}
              step={0.01}
              value={activeDelta ?? 0.2}
              aria-label="Corridor half-width delta"
              onChange={(e) => setUserDelta(Number(e.target.value))}
            />
          </div>
        </div>
      ) : (
        <div className="cw-controls">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Approach offset <CourseMath tex="\Delta x" />
              </span>
              <span className="cw-control-val" style={{ color: CALC_COLORS.input }}>
                <CourseMath tex={`\\pm ${dx >= 0.01 ? dx.toFixed(3) : dx.toFixed(4)}`} />
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-input"
              data-swipe-lock="true"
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

          {!isApproachChallenge && (
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">
                  Output band <CourseMath tex="\varepsilon" />
                </span>
                <span className="cw-control-val" style={{ color: CALC_COLORS.output }}>
                  {activeEps.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                className="cw-slider cw-slider-output"
                data-swipe-lock="true"
                min={0.05}
                max={0.8}
                step={0.01}
                value={activeEps}
                aria-label="Epsilon tolerance band"
                onChange={(e) => setEpsilon(Number(e.target.value))}
              />
              <div className="cw-control-head">
                <span className="cw-control-label">
                  {inducedDelta !== null ? (
                    <>
                      Safe window <CourseMath tex={`\\delta \\approx ${inducedDelta.toFixed(3)}`} />
                    </>
                  ) : (
                    <>
                      Jump gap is 2.00 — no single <CourseMath tex="\delta" /> traps both sides
                    </>
                  )}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${plot.width} ${plot.height}`}
          className={isEpsDeltaChallenge ? "cw-svg cw-svg-interactive" : "cw-svg"}
          data-swipe-lock={isEpsDeltaChallenge ? "true" : undefined}
          role="img"
          aria-label="Limit coordinate plot"
          onPointerDown={
            isEpsDeltaChallenge
              ? (e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDraggingDelta(true);
                  updateDeltaFromPointer(e);
                }
              : undefined
          }
          onPointerMove={
            isEpsDeltaChallenge
              ? (e) => {
                  if (draggingDelta) updateDeltaFromPointer(e);
                }
              : undefined
          }
          onPointerUp={() => setDraggingDelta(false)}
          onPointerCancel={() => setDraggingDelta(false)}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={plot} xTicks={preset.xTicks} yTicks={preset.yTicks} yAxisLabel="f(x)" />

          <g clipPath={`url(#${clipId})`}>
            {preset.limit !== null && (
              <>
                <rect
                  x={plot.padLeft}
                  y={plot.sy(preset.limit + activeEps)}
                  width={plot.plotW}
                  height={Math.max(1, plot.sy(preset.limit - activeEps) - plot.sy(preset.limit + activeEps))}
                  fill={CALC_COLORS.outputSoft}
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.limit + activeEps)}
                  y2={plot.sy(preset.limit + activeEps)}
                  stroke={CALC_COLORS.output}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.82}
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.limit - activeEps)}
                  y2={plot.sy(preset.limit - activeEps)}
                  stroke={CALC_COLORS.output}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.82}
                />
                {activeDelta !== null && (
                  <>
                    <rect
                      x={plot.sx(preset.a - activeDelta)}
                      y={plot.padTop}
                      width={Math.max(1, plot.sx(preset.a + activeDelta) - plot.sx(preset.a - activeDelta))}
                      height={plot.plotH}
                      fill={maxViolation > 1e-6 ? CALC_COLORS.errorSoft : CALC_COLORS.inputSoft}
                    />
                    <line
                      x1={plot.sx(preset.a - activeDelta)}
                      x2={plot.sx(preset.a - activeDelta)}
                      y1={plot.padTop}
                      y2={plot.padTop + plot.plotH}
                      stroke={maxViolation > 1e-6 ? CALC_COLORS.error : CALC_COLORS.input}
                      strokeWidth={isEpsDeltaChallenge ? 1.8 : 1}
                      strokeDasharray={isEpsDeltaChallenge ? undefined : "3 3"}
                    />
                    <line
                      x1={plot.sx(preset.a + activeDelta)}
                      x2={plot.sx(preset.a + activeDelta)}
                      y1={plot.padTop}
                      y2={plot.padTop + plot.plotH}
                      stroke={maxViolation > 1e-6 ? CALC_COLORS.error : CALC_COLORS.input}
                      strokeWidth={isEpsDeltaChallenge ? 1.8 : 1}
                      strokeDasharray={isEpsDeltaChallenge ? undefined : "3 3"}
                    />
                  </>
                )}
              </>
            )}

            {preset.limit === null && (
              <>
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.rightLimit)}
                  y2={plot.sy(preset.rightLimit)}
                  stroke={CALC_COLORS.error}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.5}
                />
                <line
                  x1={plot.padLeft}
                  x2={plot.padLeft + plot.plotW}
                  y1={plot.sy(preset.leftLimit)}
                  y2={plot.sy(preset.leftLimit)}
                  stroke={CALC_COLORS.error}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.5}
                />
              </>
            )}

            <line
              x1={plot.sx(preset.a)}
              x2={plot.sx(preset.a)}
              y1={plot.padTop}
              y2={plot.padTop + plot.plotH}
              stroke="var(--cw-axis)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />

            <path d={leftCurve} fill="none" stroke="var(--foreground)" strokeWidth={2.1} strokeLinecap="round" />
            <path d={rightCurve} fill="none" stroke="var(--foreground)" strokeWidth={2.1} strokeLinecap="round" />

            {/* Live crimson highlight wherever the curve escapes the ε-corridor */}
            {violationPath && (
              <path d={violationPath} fill="none" stroke={CALC_COLORS.error} strokeWidth={3.2} strokeLinecap="round" />
            )}

            {!isEpsDeltaChallenge && (
              <>
                <line x1={plot.sx(xLeft)} x2={plot.sx(xLeft)} y1={plot.sy(yLeft)} y2={plot.sy(0)} stroke={CALC_COLORS.input} strokeWidth={1} strokeDasharray="2 3" opacity={0.75} />
                <line x1={plot.sx(xRight)} x2={plot.sx(xRight)} y1={plot.sy(yRight)} y2={plot.sy(0)} stroke={CALC_COLORS.output} strokeWidth={1} strokeDasharray="2 3" opacity={0.75} />
                <circle cx={plot.sx(xLeft)} cy={plot.sy(yLeft)} r={5} fill={CALC_COLORS.input} stroke="var(--card)" strokeWidth={1.5} />
                <circle cx={plot.sx(xRight)} cy={plot.sy(yRight)} r={5} fill={CALC_COLORS.output} stroke="var(--card)" strokeWidth={1.5} />
              </>
            )}

            {preset.limit !== null ? (
              <circle cx={plot.sx(preset.a)} cy={plot.sy(preset.limit)} r={5.5} fill="var(--card)" stroke="var(--foreground)" strokeWidth={2} />
            ) : (
              <>
                <circle cx={plot.sx(preset.a)} cy={plot.sy(preset.leftLimit)} r={5.5} fill="var(--card)" stroke={CALC_COLORS.error} strokeWidth={2} />
                <circle cx={plot.sx(preset.a)} cy={plot.sy(preset.rightLimit)} r={5.5} fill="var(--card)" stroke={CALC_COLORS.error} strokeWidth={2} />
              </>
            )}
          </g>

          {preset.limit !== null ? (
            <>
              <text
                x={plot.padLeft + plot.plotW + 6}
                y={clamp(plot.sy(preset.limit + activeEps) + 3.5, plot.padTop + 10, plot.padTop + plot.plotH - 22)}
                className="cw-svg-tick"
                fill={CALC_COLORS.output}
              >
                L + ε
              </text>
              <text
                x={plot.padLeft + plot.plotW + 6}
                y={clamp(plot.sy(preset.limit - activeEps) + 3.5, plot.padTop + 24, plot.padTop + plot.plotH - 4)}
                className="cw-svg-tick"
                fill={CALC_COLORS.output}
              >
                L − ε
              </text>
              {activeDelta !== null && (
                <text
                  x={plot.sx(preset.a)}
                  y={plot.padTop - 8}
                  textAnchor="middle"
                  className="cw-svg-tag"
                  fill={maxViolation > 1e-6 ? CALC_COLORS.error : CALC_COLORS.input}
                >
                  2δ = {(2 * activeDelta).toFixed(2)}
                </text>
              )}
            </>
          ) : (
            <text x={plot.padLeft + plot.plotW + 6} y={plot.sy(0) + 4} className="cw-svg-tag" fill={CALC_COLORS.error}>
              Jump
            </text>
          )}
        </svg>
      </div>

      {!isEpsDeltaChallenge && (
        <div className="cw-readout">
          <div className="cw-metric">
            <span className="cw-metric-k">
              Left approach <CourseMath tex="x^-" />
            </span>
            <span className="cw-metric-v" style={{ color: CALC_COLORS.input }}>
              <CourseMath tex={`f(${fmtNum(xLeft, 3)}) = ${fmtNum(yLeft, 4)}`} />
            </span>
          </div>

          <div className="cw-metric">
            <span className="cw-metric-k">
              Right approach <CourseMath tex="x^+" />
            </span>
            <span className="cw-metric-v" style={{ color: CALC_COLORS.output }}>
              <CourseMath tex={`f(${fmtNum(xRight, 3)}) = ${fmtNum(yRight, 4)}`} />
            </span>
          </div>

          <div className="cw-metric">
            <span className="cw-metric-k">Two-sided limit</span>
            <span className="cw-metric-v" style={{ color: preset.limit !== null ? CALC_COLORS.slope : CALC_COLORS.error }}>
              {preset.limit !== null ? (
                <CourseMath tex={`\\lim_{x \\to ${preset.a}} f(x) = ${fmtNum(preset.limit, 2)}`} />
              ) : (
                <CourseMath tex={`\\lim_{x \\to ${preset.a}} f(x)\\;\\text{DNE}`} />
              )}
            </span>
            <span className="cw-metric-k">
              {preset.limit !== null
                ? withinEpsilon
                  ? "Inside ε-corridor"
                  : "Shrink Δx below δ"
                : "Left ≠ right limit"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
