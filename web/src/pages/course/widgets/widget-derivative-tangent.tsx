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
  numericDerivative,
  samplePath,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";

interface DerivPreset {
  id: string;
  tex: string;
  derivTex: string;
  fn: (x: number) => number;
  df: (x: number) => number;
  xMin: number;
  xMax: number;
  xSliderMin: number;
  xSliderMax: number;
  yMin: number;
  yMax: number;
  dMin: number;
  dMax: number;
  xTicks: number[];
  yTicks: number[];
  dTicks: number[];
}

const DEFAULT_DERIV_PRESETS: DerivPreset[] = [
  {
    id: "parabola",
    tex: "f(x) = \\tfrac{1}{2}x^2",
    derivTex: "f'(x) = x",
    fn: (x) => 0.5 * x * x,
    df: (x) => x,
    xMin: -3,
    xMax: 3,
    xSliderMin: -2.2,
    xSliderMax: 2.2,
    yMin: -0.5,
    yMax: 4.8,
    dMin: -3.2,
    dMax: 3.2,
    xTicks: [-2, -1, 0, 1, 2],
    yTicks: [0, 2, 4],
    dTicks: [-2, 0, 2],
  },
  {
    id: "cubic",
    tex: "f(x) = \\tfrac{1}{3}x^3 - x",
    derivTex: "f'(x) = x^2 - 1",
    fn: (x) => (x * x * x) / 3 - x,
    df: (x) => x * x - 1,
    xMin: -2.5,
    xMax: 2.5,
    xSliderMin: -1.8,
    xSliderMax: 1.8,
    yMin: -2.4,
    yMax: 2.4,
    dMin: -1.6,
    dMax: 5.4,
    xTicks: [-2, -1, 0, 1, 2],
    yTicks: [-2, 0, 2],
    dTicks: [-1, 0, 2, 4],
  },
  {
    id: "sine",
    tex: "f(x) = \\sin(x)",
    derivTex: "f'(x) = \\cos(x)",
    fn: (x) => Math.sin(x),
    df: (x) => Math.cos(x),
    xMin: -Math.PI,
    xMax: Math.PI,
    xSliderMin: -2.4,
    xSliderMax: 2.4,
    yMin: -1.45,
    yMax: 1.45,
    dMin: -1.45,
    dMax: 1.45,
    xTicks: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
    yTicks: [-1, 0, 1],
    dTicks: [-1, 0, 1],
  },
];

function buildCustomDerivPreset(raw: Record<string, unknown>, idx: number): DerivPreset | null {
  const expr = typeof raw.expr === "string" ? raw.expr : typeof raw.fn === "string" ? raw.fn : "";
  const fn = compileMathExpr(expr);
  if (!fn) return null;
  const derivExpr = typeof raw.deriv === "string" ? raw.deriv : "";
  const compiledDf = derivExpr ? compileMathExpr(derivExpr) : null;
  const df = compiledDf ?? ((x: number) => numericDerivative(fn, x));
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `fn-${idx}`;
  const xMin = typeof raw.xMin === "number" ? raw.xMin : -3;
  const xMax = typeof raw.xMax === "number" ? raw.xMax : 3;
  let yLo = Number.POSITIVE_INFINITY;
  let yHi = Number.NEGATIVE_INFINITY;
  let dLo = Number.POSITIVE_INFINITY;
  let dHi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= 80; i++) {
    const x = xMin + ((xMax - xMin) * i) / 80;
    const y = fn(x);
    const dy = df(x);
    if (Number.isFinite(y) && Math.abs(y) < 1e3) {
      if (y < yLo) yLo = y;
      if (y > yHi) yHi = y;
    }
    if (Number.isFinite(dy) && Math.abs(dy) < 1e3) {
      if (dy < dLo) dLo = dy;
      if (dy > dHi) dHi = dy;
    }
  }
  const yPad = Math.max(0.5, (yHi - yLo) * 0.16);
  const dPad = Math.max(0.5, (dHi - dLo) * 0.16);
  const yMin = typeof raw.yMin === "number" ? raw.yMin : yLo - yPad;
  const yMax = typeof raw.yMax === "number" ? raw.yMax : yHi + yPad;
  const dMin = typeof raw.dMin === "number" ? raw.dMin : dLo - dPad;
  const dMax = typeof raw.dMax === "number" ? raw.dMax : dHi + dPad;
  const margin = (xMax - xMin) * 0.14;
  return {
    id,
    tex: typeof raw.tex === "string" ? raw.tex : `f(x) = ${expr.replace(/\*/g, "\\cdot ")}`,
    derivTex: typeof raw.derivTex === "string" ? raw.derivTex : derivExpr ? `f'(x) = ${derivExpr.replace(/\*/g, "\\cdot ")}` : "f'(x)",
    fn,
    df,
    xMin,
    xMax,
    xSliderMin: xMin + margin,
    xSliderMax: xMax - margin,
    yMin,
    yMax,
    dMin,
    dMax,
    xTicks: autoTicks(xMin, xMax, 5),
    yTicks: autoTicks(yMin, yMax, 4),
    dTicks: autoTicks(dMin, dMax, 4),
  };
}

export function DerivativeTangentWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const topClipId = useId();
  const botClipId = useId();

  const isChallenge = challenge?.mode === "match-tangent-slope";
  const isRotateMode =
    isChallenge &&
    (config?.gesture === "rotate" ||
      (typeof challenge?.target === "object" &&
        challenge.target !== null &&
        !Array.isArray(challenge.target) &&
        (challenge.target as Record<string, unknown>).gesture === "rotate"));
  const lockX0 = Boolean(config?.lockX0) || isChallenge;

  const presets = useMemo<DerivPreset[]>(() => {
    const fnStr =
      typeof config?.defaultFn === "string"
        ? config.defaultFn
        : typeof config?.defaultFunction === "string"
          ? config.defaultFunction
          : null;
    const rawList = Array.isArray(config?.presets)
      ? config.presets
      : Array.isArray(config?.functions)
        ? config.functions
        : null;

    if (rawList && rawList.length > 0) {
      const list: DerivPreset[] = [];
      for (let i = 0; i < rawList.length; i++) {
        const item = rawList[i];
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const matchDef = typeof rec.id === "string" ? DEFAULT_DERIV_PRESETS.find((p) => p.id === rec.id) : null;
        if (matchDef && (!rec.expr || rec.expr === "0.5*x^2" || rec.expr === "(1/3)*x^3 - x" || rec.expr === "sin(x)")) {
          list.push(matchDef);
        } else {
          const built = buildCustomDerivPreset(rec, i);
          if (built) list.push(built);
        }
      }
      if (list.length > 0) return list;
    }

    if (fnStr) {
      if (fnStr === "0.5*x^2") return [DEFAULT_DERIV_PRESETS[0]];
      if (fnStr === "(1/3)*x^3 - x") return [DEFAULT_DERIV_PRESETS[1]];
      if (fnStr === "sin(x)") return [DEFAULT_DERIV_PRESETS[2]];
      const built = buildCustomDerivPreset(
        {
          id: "custom",
          expr: fnStr,
          deriv: config?.deriv,
          tex: config?.tex,
          xMin: config?.xMin,
          xMax: config?.xMax,
          yMin: config?.yMin,
          yMax: config?.yMax,
        },
        0,
      );
      if (built) return [built];
    }
    return DEFAULT_DERIV_PRESETS;
  }, [config]);

  const initPresetId = useMemo(() => {
    const fnStr = typeof config?.defaultFn === "string" ? config.defaultFn : typeof config?.defaultFunction === "string" ? config.defaultFunction : "";
    if (fnStr === "(1/3)*x^3 - x" && presets.some((p) => p.id === "cubic")) return "cubic";
    if (fnStr === "sin(x)" && presets.some((p) => p.id === "sine")) return "sine";
    if (typeof config?.defaultPreset === "string" && presets.some((p) => p.id === config.defaultPreset)) {
      return config.defaultPreset;
    }
    return presets[0].id;
  }, [config, presets]);

  const [presetId, setPresetId] = useState<string>(initPresetId);
  const [x0, setX0] = useState<number>(typeof config?.defaultA === "number" ? config.defaultA : 1.0);
  const [h, setH] = useState<number>(typeof config?.defaultH === "number" ? clamp(config.defaultH, 0.01, 2) : 1.2);
  const [rotSlope, setRotSlope] = useState<number>(typeof config?.defaultSlope === "number" ? config.defaultSlope : 0);
  const [dragging, setDragging] = useState(false);

  const preset = presets.find((p) => p.id === presetId) ?? presets[0];
  const safeX0 = clamp(x0, preset.xSliderMin, preset.xSliderMax);
  const x1 = safeX0 + h;
  const y0 = preset.fn(safeX0);
  const y1 = preset.fn(x1);
  const dy = y1 - y0;
  const secantSlope = dy / h;
  const exactSlope = preset.df(safeX0);
  const activeSlope = isRotateMode ? rotSlope : secantSlope;
  const slopeErr = Math.abs(activeSlope - exactSlope);
  const isSnapped = !isRotateMode && h <= 0.02;
  const tol = challenge?.tolerance ?? (isRotateMode ? 0.12 : 0.04);
  const signInverted = Math.abs(exactSlope) > 0.15 && activeSlope * exactSlope < -0.05;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!isChallenge) return null;
    const satisfied = slopeErr <= tol;
    const progress = satisfied ? 1 : clamp(1 - slopeErr / Math.max(1.2, Math.abs(exactSlope) + 1), 0.05, 0.94);
    return {
      progress,
      satisfied,
      readout: satisfied
        ? `m = ${fmtNum(activeSlope, 3)} · matched f'(${fmtNum(safeX0, 1)})`
        : signInverted
          ? `m = ${fmtNum(activeSlope, 2)} · sign inverted`
          : `m = ${fmtNum(activeSlope, 3)} (gap ${fmtNum(slopeErr, 3)})`,
      misconceptionId: signInverted ? "M-deriv-sign-inverted" : undefined,
      snapshot: {
        x0: safeX0,
        h: Number(h.toFixed(3)),
        slope: Number(activeSlope.toFixed(4)),
        exactSlope: Number(exactSlope.toFixed(4)),
      },
    };
  }, [isChallenge, slopeErr, tol, exactSlope, activeSlope, safeX0, signInverted, h]);

  const onGoalRef = useRef(onGoalChange);
  onGoalRef.current = onGoalChange;
  useEffect(() => {
    if (telemetry && onGoalRef.current) onGoalRef.current(telemetry);
  }, [telemetry?.progress, telemetry?.satisfied, telemetry?.readout, telemetry?.misconceptionId]);

  const topPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 232,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 28,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.yMin,
        yMax: preset.yMax,
      }),
    [preset],
  );

  const botPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 150,
        padLeft: 50,
        padRight: 24,
        padTop: 20,
        padBottom: 30,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.dMin,
        yMax: preset.dMax,
      }),
    [preset],
  );

  const curvePath = useMemo(() => samplePath(preset.fn, preset.xMin, preset.xMax, 180, topPlot), [preset, topPlot]);
  const derivPath = useMemo(() => samplePath(preset.df, preset.xMin, preset.xMax, 180, botPlot), [preset, botPlot]);

  const secXStart = preset.xMin;
  const secXEnd = preset.xMax;
  const activeYStart = y0 + activeSlope * (secXStart - safeX0);
  const activeYEnd = y0 + activeSlope * (secXEnd - safeX0);
  const tanYStart = y0 + exactSlope * (secXStart - safeX0);
  const tanYEnd = y0 + exactSlope * (secXEnd - safeX0);

  const pPx = topPlot.sx(safeX0);
  const pPy = topPlot.sy(y0);
  const qPx = topPlot.sx(x1);
  const qPy = topPlot.sy(y1);
  const runPx = Math.abs(qPx - pPx);
  const risePx = Math.abs(qPy - pPy);

  // Draggable tangent handle position in rotate mode (dx = +0.75 in world units)
  const handleDx = Math.min(0.85, (preset.xMax - safeX0) * 0.55);
  const handlePx = topPlot.sx(safeX0 + handleDx);
  const handlePy = clamp(topPlot.sy(y0 + rotSlope * handleDx), topPlot.padTop + 10, topPlot.padTop + topPlot.plotH - 10);

  const handlePointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * topPlot.width;
    const svgY = ((e.clientY - rect.top) / rect.height) * topPlot.height;
    const wx = topPlot.invX(svgX);
    const wy = topPlot.invY(svgY);

    if (isRotateMode) {
      const dxWorld = wx - safeX0;
      if (Math.abs(dxWorld) > 0.12) {
        setRotSlope(clamp(Math.round(((wy - y0) / dxWorld) * 20) / 20, -4, 4));
      }
      return;
    }
    if (lockX0) {
      setH(clamp(Math.round(Math.abs(wx - safeX0) * 50) / 50, 0.01, 2.0));
    } else {
      setX0(clamp(Math.round(wx * 20) / 20, preset.xSliderMin, preset.xSliderMax));
    }
  };

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isChallenge && presets.length > 1 && (
        <div className="cw-row-between">
          <div className="cw-tabs" role="tablist" aria-label="Derivative function presets">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                className="cw-tab"
                aria-selected={p.id === preset.id}
                onClick={() => {
                  setPresetId(p.id);
                  setX0((prev) => clamp(prev, p.xSliderMin, p.xSliderMax));
                }}
              >
                <CourseMath tex={p.tex} />
              </button>
            ))}
          </div>

          <button
            type="button"
            className="cw-btn"
            aria-pressed={isSnapped}
            onClick={() => setH(isSnapped ? 1.2 : 0.01)}
          >
            {isSnapped ? (
              <>Reset <CourseMath tex="h = 1.2" /></>
            ) : (
              <>Snap <CourseMath tex="h \to 0" /></>
            )}
          </button>
        </div>
      )}

      <div className={lockX0 || isRotateMode ? "cw-controls cw-controls-single" : "cw-controls"}>
        {!lockX0 && (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Base point <CourseMath tex="x_0" /> (or drag plot)
              </span>
              <span className="cw-control-val" style={{ color: CALC_COLORS.slope }}>
                {fmtNum(safeX0, 2)}
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-slope"
              data-swipe-lock="true"
              min={preset.xSliderMin}
              max={preset.xSliderMax}
              step={0.05}
              value={safeX0}
              aria-label="Base point x0"
              onChange={(e) => setX0(Number(e.target.value))}
            />
          </div>
        )}

        {isRotateMode ? (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Tangent slope <CourseMath tex="m" /> (or drag handle)
              </span>
              <span className="cw-control-val" style={{ color: signInverted ? CALC_COLORS.error : CALC_COLORS.slope }}>
                {fmtNum(rotSlope, 2)}
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-slope"
              data-swipe-lock="true"
              min={-3.5}
              max={3.5}
              step={0.05}
              value={rotSlope}
              aria-label="Candidate tangent slope m"
              onChange={(e) => setRotSlope(Number(e.target.value))}
            />
          </div>
        ) : (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Step size <CourseMath tex="h" /> {lockX0 ? "(or drag Q toward P)" : ""}
              </span>
              <span className="cw-control-val" style={{ color: CALC_COLORS.input }}>
                {fmtNum(h, 2)}
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-input"
              data-swipe-lock="true"
              min={0.01}
              max={2.0}
              step={0.01}
              value={h}
              aria-label="Step size h"
              onChange={(e) => setH(Number(e.target.value))}
            />
          </div>
        )}
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          viewBox={`0 0 ${topPlot.width} ${topPlot.height}`}
          className="cw-svg cw-svg-interactive"
          data-swipe-lock="true"
          role="img"
          aria-label="Function curve with secant and tangent lines"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            handlePointer(e);
          }}
          onPointerMove={(e) => {
            if (dragging) handlePointer(e);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={topClipId}>
              <rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={topPlot} xTicks={preset.xTicks} yTicks={preset.yTicks} yAxisLabel="f(x)" />

          <g clipPath={`url(#${topClipId})`}>
            {!isChallenge && (
              <line
                x1={pPx}
                x2={pPx}
                y1={pPy}
                y2={topPlot.padTop + topPlot.plotH}
                stroke={CALC_COLORS.slope}
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.55}
              />
            )}

            {/* Exact tangent line (hidden in rotate challenge until matched) */}
            {(!isRotateMode || telemetry?.satisfied) && (
              <line
                x1={topPlot.sx(secXStart)}
                y1={topPlot.sy(tanYStart)}
                x2={topPlot.sx(secXEnd)}
                y2={topPlot.sy(tanYEnd)}
                stroke={CALC_COLORS.slope}
                strokeWidth={isSnapped || telemetry?.satisfied ? 2.3 : 1.4}
                strokeDasharray={isSnapped || telemetry?.satisfied ? undefined : "5 4"}
                opacity={isSnapped || telemetry?.satisfied ? 0.96 : 0.72}
              />
            )}

            {/* Active secant or candidate tangent line */}
            {!isSnapped && (
              <line
                x1={topPlot.sx(secXStart)}
                y1={topPlot.sy(activeYStart)}
                x2={topPlot.sx(secXEnd)}
                y2={topPlot.sy(activeYEnd)}
                stroke={signInverted ? CALC_COLORS.error : isRotateMode ? CALC_COLORS.slope : CALC_COLORS.output}
                strokeWidth={2}
              />
            )}

            {/* Rise / Run right triangle in secant mode */}
            {!isRotateMode && runPx > 6 && (
              <>
                <line x1={pPx} y1={pPy} x2={qPx} y2={pPy} stroke={CALC_COLORS.input} strokeWidth={1.5} strokeDasharray="3 3" />
                <line x1={qPx} y1={pPy} x2={qPx} y2={qPy} stroke={CALC_COLORS.output} strokeWidth={1.5} strokeDasharray="3 3" />
              </>
            )}

            <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            {!isRotateMode && runPx > 34 && (
              <text
                x={(pPx + qPx) / 2}
                y={dy >= 0 ? Math.min(topPlot.padTop + topPlot.plotH - 6, pPy + 15) : Math.max(topPlot.padTop + 14, pPy - 7)}
                textAnchor="middle"
                className="cw-svg-tick"
                fill={CALC_COLORS.input}
              >
                h = {h.toFixed(2)}
              </text>
            )}
            {!isRotateMode && risePx > 28 && qPx < topPlot.padLeft + topPlot.plotW - 44 && (
              <text x={qPx + 6} y={(pPy + qPy) / 2 + 4} textAnchor="start" className="cw-svg-tick" fill={CALC_COLORS.output}>
                Δy
              </text>
            )}

            {isRotateMode ? (
              <circle
                cx={handlePx}
                cy={handlePy}
                r={7}
                fill={signInverted ? CALC_COLORS.error : CALC_COLORS.slope}
                stroke="var(--card)"
                strokeWidth={2}
              />
            ) : (
              !isSnapped && <circle cx={qPx} cy={qPy} r={5} fill={CALC_COLORS.output} stroke="var(--card)" strokeWidth={1.5} />
            )}
            <circle cx={pPx} cy={pPy} r={5.4} fill={CALC_COLORS.slope} stroke="var(--card)" strokeWidth={1.6} />
          </g>
        </svg>

        {!isRotateMode && (
          <>
            <div className="cw-stage-divider" />
            <svg viewBox={`0 0 ${botPlot.width} ${botPlot.height}`} className="cw-svg" role="img" aria-label="Synchronized derivative curve f prime of x">
              <defs>
                <clipPath id={botClipId}>
                  <rect x={botPlot.padLeft} y={botPlot.padTop} width={botPlot.plotW} height={botPlot.plotH} />
                </clipPath>
              </defs>

              <PlotGridAndAxes plot={botPlot} xTicks={preset.xTicks} yTicks={preset.dTicks} yAxisLabel="f'(x)" />

              <g clipPath={`url(#${botClipId})`}>
                <line
                  x1={botPlot.sx(safeX0)}
                  x2={botPlot.sx(safeX0)}
                  y1={botPlot.padTop}
                  y2={botPlot.sy(exactSlope)}
                  stroke={CALC_COLORS.slope}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  opacity={0.55}
                />
                <path d={derivPath} fill="none" stroke={CALC_COLORS.slope} strokeWidth={2.2} strokeLinecap="round" />
                {!isSnapped && (
                  <circle cx={botPlot.sx(safeX0)} cy={botPlot.sy(secantSlope)} r={4.5} fill="var(--card)" stroke={CALC_COLORS.output} strokeWidth={2} />
                )}
                <circle cx={botPlot.sx(safeX0)} cy={botPlot.sy(exactSlope)} r={5} fill={CALC_COLORS.slope} stroke="var(--card)" strokeWidth={1.5} />
              </g>
            </svg>
          </>
        )}
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{isRotateMode ? "Your slope" : "Secant slope"}</span>
          <span className="cw-metric-v" style={{ color: signInverted ? CALC_COLORS.error : CALC_COLORS.output }}>
            <CourseMath
              tex={
                isRotateMode
                  ? `m = ${fmtNum(rotSlope, 3)}`
                  : `\\frac{f(x_0+h)-f(x_0)}{h} = ${fmtNum(secantSlope, 4)}`
              }
            />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Exact derivative</span>
          <span className="cw-metric-v" style={{ color: CALC_COLORS.slope }}>
            {isRotateMode && !telemetry?.satisfied ? (
              <span>Hidden until matched</span>
            ) : (
              <CourseMath tex={`f'(${fmtNum(safeX0, 2)}) = ${fmtNum(exactSlope, 4)}`} />
            )}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Slope gap</span>
          <span className="cw-metric-v" style={{ color: slopeErr <= tol ? CALC_COLORS.slope : undefined }}>
            <CourseMath tex={`|m - f'(x_0)| = ${fmtNum(slopeErr, 4)}`} />
          </span>
        </div>
      </div>
    </div>
  );
}
