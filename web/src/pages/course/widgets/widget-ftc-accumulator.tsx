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
  numericIntegral,
  sampleAreaPath,
  samplePath,
  type PlotMapper,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";

interface FtcPreset {
  id: string;
  tex: string;
  fn: (t: number) => number;
  xMin: number;
  xMax: number;
  fMin: number;
  fMax: number;
  aMin: number;
  aMax: number;
  xTicks: number[];
  fTicks: number[];
  aTicks: number[];
}

const DEFAULT_FTC_PRESETS: FtcPreset[] = [
  {
    id: "quad",
    tex: "f(t) = 0.35t^2 + 0.5",
    fn: (t) => 0.35 * t * t + 0.5,
    xMin: 0,
    xMax: 3.2,
    fMin: -0.05,
    fMax: 4.4,
    aMin: -0.1,
    aMax: 5.8,
    xTicks: [0, 1, 2, 3],
    fTicks: [0, 1, 2, 3, 4],
    aTicks: [0, 2, 4],
  },
  {
    id: "cos",
    tex: "f(t) = \\cos(t) + 1.2",
    fn: (t) => Math.cos(t) + 1.2,
    xMin: 0,
    xMax: 2 * Math.PI,
    fMin: -0.05,
    fMax: 2.5,
    aMin: -0.1,
    aMax: 8.2,
    xTicks: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, 2 * Math.PI],
    fTicks: [0, 1, 2],
    aTicks: [0, 2, 4, 6, 8],
  },
  {
    id: "velocity",
    tex: "v(t) = 2.4\\sin(0.9t) - 0.35t",
    fn: (t) => 2.4 * Math.sin(0.9 * t) - 0.35 * t,
    xMin: 0,
    xMax: 5.0,
    fMin: -4.2,
    fMax: 2.4,
    aMin: -1.6,
    aMax: 4.0,
    xTicks: [0, 1, 2, 3, 4, 5],
    fTicks: [-4, -2, 0, 2],
    aTicks: [-1, 0, 1, 2, 3, 4],
  },
];

function buildCustomFtcPreset(fnStr: string, config?: Record<string, unknown>): FtcPreset | null {
  const fn = compileMathExpr(fnStr);
  if (!fn) return null;
  const xMin = typeof config?.xMin === "number" ? config.xMin : typeof config?.a === "number" ? config.a : 0;
  const xMax = typeof config?.xMax === "number" && config.xMax > xMin ? config.xMax : xMin + 5;
  let fLo = 0;
  let fHi = 0.5;
  let aLo = 0;
  let aHi = 0.5;
  let acc = 0;
  const steps = 120;
  const dt = (xMax - xMin) / steps;
  for (let i = 0; i <= steps; i++) {
    const t = xMin + i * dt;
    const y = fn(t);
    if (Number.isFinite(y)) {
      if (y < fLo) fLo = y;
      if (y > fHi) fHi = y;
      if (i > 0) acc += 0.5 * (fn(t - dt) + y) * dt;
      if (acc < aLo) aLo = acc;
      if (acc > aHi) aHi = acc;
    }
  }
  const fPad = Math.max(0.3, (fHi - fLo) * 0.16);
  const aPad = Math.max(0.4, (aHi - aLo) * 0.16);
  const fMin = fLo < 0 ? fLo - fPad : -0.05;
  const fMax = fHi + fPad;
  const aMin = aLo < 0 ? aLo - aPad : -0.1;
  const aMax = aHi + aPad;
  return {
    id: "custom",
    tex: typeof config?.tex === "string" ? config.tex : `f(t) = ${fnStr.replace(/\*/g, "\\cdot ")}`,
    fn,
    xMin,
    xMax,
    fMin,
    fMax,
    aMin,
    aMax,
    xTicks: autoTicks(xMin, xMax, 5),
    fTicks: autoTicks(fMin, fMax, 4),
    aTicks: autoTicks(aMin, aMax, 4),
  };
}

export function FtcAccumulatorWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const topClipId = useId();
  const botClipId = useId();
  const isPeakChallenge = challenge?.mode === "locate-peak";
  const isSqueezeChallenge = challenge?.mode === "squeeze-strip";
  const allowJumpToggle =
    !isPeakChallenge && !isSqueezeChallenge && config?.showJumpToggle !== false;

  const presets = useMemo<FtcPreset[]>(() => {
    const fnStr =
      typeof config?.defaultFn === "string"
        ? config.defaultFn
        : typeof config?.defaultFunction === "string"
          ? config.defaultFunction
          : null;
    if (fnStr) {
      const built = buildCustomFtcPreset(fnStr, config);
      if (built) return [built];
    }
    if (isPeakChallenge) return [DEFAULT_FTC_PRESETS[2]];
    return DEFAULT_FTC_PRESETS;
  }, [config, isPeakChallenge]);

  const [presetId, setPresetId] = useState<string>(presets[0].id);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];

  const [jumpEnabled, setJumpEnabled] = useState<boolean>(Boolean(config?.defaultJump));
  const jumpX = preset.xMin + (preset.xMax - preset.xMin) * 0.5;
  const jumpDelta = 1.4;

  const [xVal, setXVal] = useState<number>(() =>
    typeof config?.defaultX === "number"
      ? clamp(config.defaultX, preset.xMin + 0.1, preset.xMax - 0.1)
      : isSqueezeChallenge
        ? preset.xMin + (preset.xMax - preset.xMin) * 0.52
        : preset.xMin + (preset.xMax - preset.xMin) * 0.55,
  );
  const [dxVal, setDxVal] = useState<number>(isSqueezeChallenge ? 0.65 : 0.25);
  const [dragging, setDragging] = useState(false);

  // Locate-peak challenge state + curtain sweep animation
  const [pickedX, setPickedX] = useState<number | null>(null);
  const [curtainX, setCurtainX] = useState<number>(preset.xMin);

  useEffect(() => {
    if (!isPeakChallenge || pickedX === null) return;
    const reduced =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setCurtainX(preset.xMax);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 850;
    const tick = (now: number) => {
      const u = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - u, 3);
      setCurtainX(preset.xMin + (preset.xMax - preset.xMin) * eased);
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPeakChallenge, pickedX, preset.xMin, preset.xMax]);

  const rateFn = useMemo(() => {
    if (!jumpEnabled) return preset.fn;
    return (t: number) => preset.fn(t) + (t >= jumpX ? jumpDelta : 0);
  }, [preset, jumpEnabled, jumpX]);

  const areaFn = useMemo(() => {
    return (x: number) => {
      if (!jumpEnabled || x <= jumpX) return numericIntegral(preset.fn, preset.xMin, x, 64);
      return numericIntegral(preset.fn, preset.xMin, x, 64) + jumpDelta * (x - jumpX);
    };
  }, [preset, jumpEnabled, jumpX]);

  // Precompute true peaks for locate-peak challenge
  const { trueAreaPeakX, velocityPeakX } = useMemo(() => {
    let bestA = Number.NEGATIVE_INFINITY;
    let bestAX = preset.xMin;
    let bestV = Number.NEGATIVE_INFINITY;
    let bestVX = preset.xMin;
    const steps = 200;
    let acc = 0;
    const dt = (preset.xMax - preset.xMin) / steps;
    for (let i = 0; i <= steps; i++) {
      const t = preset.xMin + i * dt;
      const v = rateFn(t);
      if (i > 0) acc += 0.5 * (rateFn(t - dt) + v) * dt;
      if (v > bestV) {
        bestV = v;
        bestVX = t;
      }
      if (acc > bestA) {
        bestA = acc;
        bestAX = t;
      }
    }
    return { trueAreaPeakX: bestAX, velocityPeakX: bestVX };
  }, [preset.xMin, preset.xMax, rateFn]);

  const safeX = isPeakChallenge
    ? clamp(curtainX, preset.xMin, preset.xMax)
    : clamp(xVal, preset.xMin + 0.05, preset.xMax - dxVal);

  const fx = rateFn(safeX);
  const ax = areaFn(safeX);
  const exactDeltaA = areaFn(Math.min(preset.xMax, safeX + dxVal)) - ax;
  const approxDeltaA = fx * dxVal;
  const capRatioErr = Math.abs(exactDeltaA / Math.max(1e-4, dxVal) - fx);

  const fMaxAdj = jumpEnabled ? preset.fMax + jumpDelta * 0.9 : preset.fMax;
  const aMaxAdj = jumpEnabled ? preset.aMax + jumpDelta * (preset.xMax - jumpX) * 0.85 : preset.aMax;

  const topPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 192,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 26,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.fMin,
        yMax: fMaxAdj,
      }),
    [preset, fMaxAdj],
  );

  const botPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 192,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 30,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.aMin,
        yMax: aMaxAdj,
      }),
    [preset, aMaxAdj],
  );

  const fPathLeft = useMemo(
    () => samplePath(rateFn, preset.xMin, jumpEnabled ? jumpX - 1e-4 : preset.xMax, 160, topPlot),
    [rateFn, preset.xMin, preset.xMax, jumpEnabled, jumpX, topPlot],
  );
  const fPathRight = useMemo(
    () => (jumpEnabled ? samplePath(rateFn, jumpX + 1e-4, preset.xMax, 90, topPlot) : ""),
    [rateFn, preset.xMax, jumpEnabled, jumpX, topPlot],
  );
  const aFullPath = useMemo(() => samplePath(areaFn, preset.xMin, preset.xMax, 180, botPlot), [areaFn, preset.xMin, preset.xMax, botPlot]);
  const aDonePath = useMemo(() => samplePath(areaFn, preset.xMin, safeX, 120, botPlot), [areaFn, preset.xMin, safeX, botPlot]);

  const posAreaPath = useMemo(
    () => sampleAreaPath((t) => Math.max(0, rateFn(t)), preset.xMin, safeX, 120, topPlot),
    [rateFn, preset.xMin, safeX, topPlot],
  );
  const negAreaPath = useMemo(
    () => sampleAreaPath((t) => Math.min(0, rateFn(t)), preset.xMin, safeX, 120, topPlot),
    [rateFn, preset.xMin, safeX, topPlot],
  );
  const sliceArea = useMemo(
    () => (isPeakChallenge ? "" : sampleAreaPath(rateFn, safeX, Math.min(preset.xMax, safeX + dxVal), 28, topPlot)),
    [rateFn, safeX, dxVal, preset.xMax, topPlot, isPeakChallenge],
  );

  // Telemetry for locate-peak and squeeze-strip challenges
  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!challenge) return null;
    if (isPeakChallenge) {
      const targetX = typeof challenge.target === "number" ? challenge.target : trueAreaPeakX;
      const tol = challenge.tolerance ?? 0.28;
      if (pickedX === null) {
        return { progress: 0, satisfied: false, readout: "Click on v(t) where altitude peaks" };
      }
      const err = Math.abs(pickedX - targetX);
      const satisfied = err <= tol;
      const hitVelPeakTrap = !satisfied && Math.abs(pickedX - velocityPeakX) <= 0.55;
      const progress = satisfied ? 1 : clamp(1 - err / (preset.xMax - preset.xMin), 0.1, 0.85);
      return {
        progress,
        satisfied,
        readout: satisfied
          ? `t = ${fmtNum(pickedX, 2)} · v(t) crosses 0 here`
          : hitVelPeakTrap
            ? `t = ${fmtNum(pickedX, 2)} · v(t) peaks, but A(x) still climbs`
            : `t = ${fmtNum(pickedX, 2)} · try where v(t) changes sign`,
        misconceptionId: hitVelPeakTrap ? "M15-peak-velocity-trap" : undefined,
        snapshot: { pickedX: Number(pickedX.toFixed(3)), targetX: Number(targetX.toFixed(3)) },
      };
    }
    if (isSqueezeChallenge) {
      const tol = challenge.tolerance ?? 0.05;
      const satisfied = capRatioErr <= tol;
      const progress = satisfied ? 1 : clamp(1 - (capRatioErr - tol) / 0.8, 0.08, 0.94);
      return {
        progress,
        satisfied,
        readout: satisfied
          ? `h = ${fmtNum(dxVal, 2)} · cap error ${fmtNum(capRatioErr, 3)} ≤ ${tol}`
          : `h = ${fmtNum(dxVal, 2)} · cap error ${fmtNum(capRatioErr, 3)}`,
        snapshot: { h: Number(dxVal.toFixed(3)), capRatioErr: Number(capRatioErr.toFixed(4)) },
      };
    }
    return null;
  }, [challenge, isPeakChallenge, isSqueezeChallenge, trueAreaPeakX, velocityPeakX, pickedX, preset.xMin, preset.xMax, capRatioErr, dxVal]);

  const onGoalRef = useRef(onGoalChange);
  onGoalRef.current = onGoalChange;
  useEffect(() => {
    if (telemetry && onGoalRef.current) onGoalRef.current(telemetry);
  }, [telemetry?.progress, telemetry?.satisfied, telemetry?.readout, telemetry?.misconceptionId]);

  // Tangent segment on A(x) at safeX (hidden right on jump corner where A'(x) DNE)
  const atCorner = jumpEnabled && Math.abs(safeX - jumpX) < 0.08;
  const tanHalf = (preset.xMax - preset.xMin) * 0.14;
  const tX1 = Math.max(preset.xMin, safeX - tanHalf);
  const tX2 = Math.min(preset.xMax, safeX + tanHalf);
  const tY1 = ax + fx * (tX1 - safeX);
  const tY2 = ax + fx * (tX2 - safeX);

  const handlePlotPointer = (e: ReactPointerEvent<SVGSVGElement>, plot: PlotMapper) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    const wx = clamp(plot.invX(svgX), preset.xMin + 0.05, preset.xMax - 0.05);
    if (isPeakChallenge) {
      setPickedX(Math.round(wx * 20) / 20);
      return;
    }
    if (!isSqueezeChallenge || config?.variableUpperBound !== false) {
      setXVal(clamp(Math.round(wx * 20) / 20, preset.xMin + 0.05, preset.xMax - dxVal));
    }
  };

  // Squeeze-strip crimson cap rectangle coordinates
  const sliceX0 = topPlot.sx(safeX);
  const sliceX1 = topPlot.sx(Math.min(preset.xMax, safeX + dxVal));
  const fSliceEnd = rateFn(Math.min(preset.xMax, safeX + dxVal));
  const capYTop = topPlot.sy(Math.max(fx, fSliceEnd));
  const capYBot = topPlot.sy(Math.min(fx, fSliceEnd));

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      <div className="cw-row-between">
        {!isPeakChallenge && !isSqueezeChallenge && presets.length > 1 ? (
          <div className="cw-tabs" role="tablist" aria-label="FTC function presets">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                className="cw-tab"
                aria-selected={p.id === preset.id}
                onClick={() => {
                  setPresetId(p.id);
                  setXVal(p.xMin + (p.xMax - p.xMin) * 0.55);
                }}
              >
                <CourseMath tex={p.tex} />
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        {allowJumpToggle && (
          <button
            type="button"
            className="cw-btn"
            aria-pressed={jumpEnabled}
            onClick={() => setJumpEnabled((v) => !v)}
          >
            {jumpEnabled ? "Jump active (corner on A)" : "Break continuity (Jump)"}
          </button>
        )}
      </div>

      {!isPeakChallenge && (
        <div className={isSqueezeChallenge ? "cw-controls cw-controls-single" : "cw-controls"}>
          {!isSqueezeChallenge && (
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">
                  Upper bound <CourseMath tex="x" /> (or drag plot)
                </span>
                <span className="cw-control-val" style={{ color: CALC_COLORS.area }}>
                  {fmtNum(safeX, 2)}
                </span>
              </div>
              <input
                type="range"
                className="cw-slider cw-slider-area"
                data-swipe-lock="true"
                min={Number((preset.xMin + 0.05).toFixed(2))}
                max={Math.max(preset.xMin + 0.2, Number((preset.xMax - dxVal).toFixed(2)))}
                step={0.05}
                value={safeX}
                aria-label="Upper bound x"
                onChange={(e) => setXVal(Number(e.target.value))}
              />
            </div>
          )}

          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Strip width <CourseMath tex="h" />
              </span>
              <span className="cw-control-val" style={{ color: CALC_COLORS.input }}>
                {fmtNum(dxVal, 2)}
              </span>
            </div>
            <input
              type="range"
              className="cw-slider cw-slider-input"
              data-swipe-lock="true"
              min={0.02}
              max={0.8}
              step={0.01}
              value={dxVal}
              aria-label="Strip width h"
              onChange={(e) => setDxVal(Number(e.target.value))}
            />
          </div>
        </div>
      )}

      <div className="cw-stage cw-stage-stack">
        <svg
          viewBox={`0 0 ${topPlot.width} ${topPlot.height}`}
          className="cw-svg cw-svg-interactive"
          data-swipe-lock="true"
          role="img"
          aria-label="Rate curve with signed accumulated area"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            handlePlotPointer(e, topPlot);
          }}
          onPointerMove={(e) => {
            if (dragging && !isPeakChallenge) handlePlotPointer(e, topPlot);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={topClipId}>
              <rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes
            plot={topPlot}
            xTicks={preset.xTicks}
            yTicks={preset.fTicks}
            yAxisLabel={isPeakChallenge ? "v(t) — click where altitude peaks" : "f(t) — height = rate"}
          />

          <g clipPath={`url(#${topClipId})`}>
            <path d={posAreaPath} fill={CALC_COLORS.areaFill} />
            <path d={negAreaPath} fill={CALC_COLORS.errorFill} />

            {sliceArea && (
              <>
                <path d={sliceArea} fill={CALC_COLORS.outputSoft} stroke={CALC_COLORS.output} strokeWidth={1.3} />
                {/* Crimson cap showing |ΔA - f(x)h| error */}
                <rect
                  x={sliceX0}
                  y={capYTop}
                  width={Math.max(1, sliceX1 - sliceX0)}
                  height={Math.max(0, capYBot - capYTop)}
                  fill={CALC_COLORS.errorFill}
                  stroke={CALC_COLORS.error}
                  strokeWidth={1.1}
                />
              </>
            )}

            <line
              x1={topPlot.sx(safeX)}
              x2={topPlot.sx(safeX)}
              y1={topPlot.padTop}
              y2={topPlot.padTop + topPlot.plotH}
              stroke={CALC_COLORS.area}
              strokeWidth={1.4}
            />

            <path d={fPathLeft} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
            {fPathRight && <path d={fPathRight} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />}

            {jumpEnabled && (
              <>
                <circle cx={topPlot.sx(jumpX)} cy={topPlot.sy(preset.fn(jumpX))} r={4.5} fill="var(--card)" stroke={CALC_COLORS.error} strokeWidth={1.8} />
                <circle cx={topPlot.sx(jumpX)} cy={topPlot.sy(preset.fn(jumpX) + jumpDelta)} r={4.5} fill={CALC_COLORS.error} />
              </>
            )}

            {isPeakChallenge && pickedX !== null && (
              <g>
                <line
                  x1={topPlot.sx(pickedX)}
                  x2={topPlot.sx(pickedX)}
                  y1={topPlot.padTop}
                  y2={topPlot.padTop + topPlot.plotH}
                  stroke={telemetry?.satisfied ? CALC_COLORS.slope : CALC_COLORS.error}
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                />
                <circle
                  cx={topPlot.sx(pickedX)}
                  cy={topPlot.sy(rateFn(pickedX))}
                  r={5.5}
                  fill={telemetry?.satisfied ? CALC_COLORS.slope : CALC_COLORS.error}
                  stroke="var(--card)"
                  strokeWidth={1.6}
                />
              </g>
            )}

            {!isPeakChallenge && (
              <circle cx={topPlot.sx(safeX)} cy={topPlot.sy(fx)} r={4.8} fill={CALC_COLORS.output} stroke="var(--card)" strokeWidth={1.5} />
            )}
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg
          viewBox={`0 0 ${botPlot.width} ${botPlot.height}`}
          className={isPeakChallenge ? "cw-svg" : "cw-svg cw-svg-interactive"}
          data-swipe-lock={!isPeakChallenge ? "true" : undefined}
          role="img"
          aria-label="Accumulated area curve A of x with live tangent slope"
          onPointerDown={
            isPeakChallenge
              ? undefined
              : (e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragging(true);
                  handlePlotPointer(e, botPlot);
                }
          }
          onPointerMove={
            isPeakChallenge
              ? undefined
              : (e) => {
                  if (dragging) handlePlotPointer(e, botPlot);
                }
          }
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={botClipId}>
              <rect x={botPlot.padLeft} y={botPlot.padTop} width={botPlot.plotW} height={botPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes
            plot={botPlot}
            xTicks={preset.xTicks}
            yTicks={preset.aTicks}
            xAxisLabel="x"
            yAxisLabel={isPeakChallenge ? "A(x) = ∫ v(t) dt (altitude)" : "A(x) — tangent slope = f(x)"}
          />

          <g clipPath={`url(#${botClipId})`}>
            {(!isPeakChallenge || pickedX !== null) && (
              <>
                {!isPeakChallenge && (
                  <path d={aFullPath} fill="none" stroke="var(--foreground)" strokeWidth={1.5} opacity={0.24} />
                )}
                <path d={aDonePath} fill="none" stroke={CALC_COLORS.area} strokeWidth={2.4} strokeLinecap="round" />

                {jumpEnabled && (
                  <circle cx={botPlot.sx(jumpX)} cy={botPlot.sy(areaFn(jumpX))} r={5} fill="var(--card)" stroke={CALC_COLORS.error} strokeWidth={2} />
                )}

                {!isPeakChallenge && !atCorner && (
                  <line
                    x1={botPlot.sx(tX1)}
                    y1={botPlot.sy(tY1)}
                    x2={botPlot.sx(tX2)}
                    y2={botPlot.sy(tY2)}
                    stroke={CALC_COLORS.slope}
                    strokeWidth={2.1}
                    strokeLinecap="round"
                  />
                )}

                {isPeakChallenge && pickedX !== null && (
                  <line
                    x1={botPlot.sx(pickedX)}
                    x2={botPlot.sx(pickedX)}
                    y1={botPlot.padTop}
                    y2={botPlot.padTop + botPlot.plotH}
                    stroke={telemetry?.satisfied ? CALC_COLORS.slope : CALC_COLORS.error}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                )}

                <circle cx={botPlot.sx(safeX)} cy={botPlot.sy(ax)} r={5} fill={CALC_COLORS.area} stroke="var(--card)" strokeWidth={1.5} />
              </>
            )}

            {isPeakChallenge && pickedX === null && (
              <text
                x={botPlot.padLeft + botPlot.plotW / 2}
                y={botPlot.padTop + botPlot.plotH / 2 + 4}
                textAnchor="middle"
                className="cw-svg-tag"
              >
                Click on the top v(t) curve to reveal the altitude curve
              </text>
            )}
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Accumulated area</span>
          <span className="cw-metric-v" style={{ color: CALC_COLORS.area }}>
            <CourseMath tex={`A(${fmtNum(safeX, 2)}) = ${fmtNum(ax, 3)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Rate = slope</span>
          <span className="cw-metric-v" style={{ color: atCorner ? CALC_COLORS.error : CALC_COLORS.slope }}>
            {atCorner ? (
              <span>Sharp corner — A&apos;(x) DNE</span>
            ) : (
              <CourseMath tex={`A'(x) = f(x) = ${fmtNum(fx, 3)}`} />
            )}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{isSqueezeChallenge ? "Cap ratio error" : "Strip estimate"}</span>
          <span className="cw-metric-v" style={{ color: isSqueezeChallenge && capRatioErr <= (challenge?.tolerance ?? 0.05) ? CALC_COLORS.slope : CALC_COLORS.error }}>
            {isSqueezeChallenge ? (
              <CourseMath tex={`\\left|\\tfrac{\\Delta A}{h} - f(x)\\right| = ${fmtNum(capRatioErr, 4)}`} />
            ) : (
              <CourseMath tex={`f(x)h = ${fmtNum(approxDeltaA, 3)}`} />
            )}
          </span>
          {!isSqueezeChallenge && (
            <span className="cw-metric-k">
              Exact <CourseMath tex={`\\Delta A = ${fmtNum(exactDeltaA, 3)}`} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
