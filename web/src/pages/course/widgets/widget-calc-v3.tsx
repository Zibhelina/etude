// Masterwork Calculus v3 interactive widgets (Ciechanowski / 3B1B / Spivak craft).
// Single-slider discipline, color-matched controls, spatial contiguity, zero legend clutter.
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CourseMath } from "./math-label";
import {
  CALC_COLORS,
  PlotGridAndAxes,
  WidgetGoalStrip,
  clamp,
  compileMathExpr,
  createPlot,
  fmtNum,
  numericDerivative,
  samplePath,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";

function useEmitGoal(telemetry: WidgetGoalTelemetry | null, onGoalChange?: (t: WidgetGoalTelemetry) => void) {
  const ref = useRef(onGoalChange);
  ref.current = onGoalChange;
  useEffect(() => {
    if (telemetry && ref.current) ref.current(telemetry);
  }, [telemetry?.progress, telemetry?.satisfied, telemetry?.readout, telemetry?.misconceptionId]);
}

function SingleSlider({
  label,
  valueNode,
  min,
  max,
  step,
  value,
  ariaLabel,
  onChange,
  color = CALC_COLORS.input,
  variant = "cw-slider-input",
}: {
  label: ReactNode;
  valueNode: ReactNode;
  min: number;
  max: number;
  step: number;
  value: number;
  ariaLabel: string;
  onChange: (v: number) => void;
  color?: string;
  variant?: string;
}) {
  return (
    <div className="cw-controls cw-controls-single">
      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">{label}</span>
          <span className="cw-control-val" style={{ color }}>{valueNode}</span>
        </div>
        <input
          type="range"
          className={`cw-slider ${variant}`}
          data-swipe-lock="true"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={ariaLabel}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
    </div>
  );
}

// ================================================================== 1. Bottle Covariation (Carlson's Flasks)

type FlaskShape = "sphere" | "cone" | "cylinder";

function flaskHeight(shape: FlaskShape, vNorm: number): number {
  const v = clamp(vNorm, 0, 1);
  if (shape === "cylinder") return v;
  if (shape === "cone") return Math.cbrt(v);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid * mid * (3 - 2 * mid) < v) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function flaskSlope(shape: FlaskShape, hNorm: number): number {
  const h = clamp(hNorm, 0.04, 0.96);
  if (shape === "cylinder") return 1;
  if (shape === "cone") return 1 / (3 * h * h);
  return 1 / (6 * h * (1 - h));
}

function flaskOutlinePath(shape: FlaskShape, cx: number, yTop: number, yBot: number, maxR: number): string {
  const midY = 0.5 * (yTop + yBot);
  const r = 0.5 * (yBot - yTop);
  if (shape === "sphere") {
    const neckR = 16;
    const joinY = midY - Math.sqrt(Math.max(1, r * r - neckR * neckR));
    return `M ${(cx - neckR).toFixed(1)},${(yTop - 16).toFixed(1)} L ${(cx - neckR).toFixed(1)},${joinY.toFixed(1)} A ${r.toFixed(1)},${r.toFixed(1)} 0 1,0 ${(cx + neckR).toFixed(1)},${joinY.toFixed(1)} L ${(cx + neckR).toFixed(1)},${(yTop - 16).toFixed(1)}`;
  }
  if (shape === "cone") {
    return `M ${(cx - maxR).toFixed(1)},${yTop.toFixed(1)} L ${cx.toFixed(1)},${yBot.toFixed(1)} L ${(cx + maxR).toFixed(1)},${yTop.toFixed(1)}`;
  }
  const cw = maxR * 0.62;
  return `M ${(cx - cw).toFixed(1)},${yTop.toFixed(1)} L ${(cx - cw).toFixed(1)},${yBot.toFixed(1)} L ${(cx + cw).toFixed(1)},${yBot.toFixed(1)} L ${(cx + cw).toFixed(1)},${yTop.toFixed(1)}`;
}

function flaskHalfWidthAt(shape: FlaskShape, hNorm: number, maxR: number): number {
  const h = clamp(hNorm, 0, 1);
  if (shape === "cylinder") return maxR * 0.62;
  if (shape === "cone") return Math.max(2, maxR * h);
  return Math.max(4, maxR * Math.sqrt(Math.max(0, 4 * h * (1 - h))));
}

export function BottleCovariationWidget({ config, challenge, onGoalChange, frameless, solved }: WidgetProps) {
  const bottleClipId = useId();
  const plotClipId = useId();
  const isInflectionChallenge = challenge?.mode === "find-inflection";
  const initShape: FlaskShape =
    config?.defaultShape === "cone" || config?.defaultShape === "cylinder" ? config.defaultShape : "sphere";

  const [shape, setShape] = useState<FlaskShape>(isInflectionChallenge ? "sphere" : initShape);
  const [vol, setVol] = useState<number>(typeof config?.defaultV === "number" ? clamp(config.defaultV, 0.02, 0.98) : 0.24);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [dragging, setDragging] = useState(false);

  const setVolumeInteractive = (next: number) => {
    setHasInteracted(true);
    setVol(next);
  };

  const activeShape: FlaskShape = isInflectionChallenge ? "sphere" : shape;
  const h = flaskHeight(activeShape, vol);
  const dhDv = flaskSlope(activeShape, h);

  const plot = useMemo(
    () => createPlot({ width: 640, height: 224, padLeft: 256, padRight: 24, padTop: 28, padBottom: 36, xMin: 0, xMax: 1, yMin: 0, yMax: 1 }),
    [],
  );

  const bottleCx = 112;
  const bottleYTop = plot.padTop;
  const bottleYBot = plot.padTop + plot.plotH;
  const bottleMaxR = 0.5 * (bottleYBot - bottleYTop);
  const outlineD = useMemo(() => flaskOutlinePath(activeShape, bottleCx, bottleYTop, bottleYBot, bottleMaxR), [activeShape, bottleYTop, bottleYBot, bottleMaxR]);
  const fullCurve = useMemo(() => samplePath((v) => flaskHeight(activeShape, v), 0, 1, 120, plot), [activeShape, plot]);
  const doneCurve = useMemo(() => samplePath((v) => flaskHeight(activeShape, v), 0, vol, 80, plot), [activeShape, vol, plot]);

  const targetV = typeof challenge?.target === "number" ? challenge.target : 0.5;
  const tol = challenge?.tolerance ?? 0.06;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!isInflectionChallenge) return null;
    const err = Math.abs(vol - targetV);
    const satisfied = err <= tol;
    const misconceptionId =
      satisfied || !hasInteracted
        ? undefined
        : vol < 0.2
          ? "M-bottle-bottom-trap"
          : vol > 0.8
            ? "M-bottle-top-trap"
            : undefined;
    return {
      progress: satisfied ? 1 : clamp(1 - err / 0.5, 0.06, 0.92),
      satisfied,
      readout: satisfied
        ? `V = ${(vol * 100).toFixed(0)}% · slowest rise (rate ${dhDv.toFixed(2)})`
        : `V = ${(vol * 100).toFixed(0)}%`,
      misconceptionId,
      snapshot: { volume: Number(vol.toFixed(3)), height: Number(h.toFixed(3)), slope: Number(dhDv.toFixed(3)) },
    };
  }, [isInflectionChallenge, vol, targetV, tol, dhDv, h, hasInteracted]);

  useEmitGoal(telemetry, onGoalChange);

  const waterY = plot.sy(h);
  const meniscusHalfW = flaskHalfWidthAt(activeShape, h, bottleMaxR);
  const arrowLen = clamp(dhDv * 22, 10, 46);
  const arrowX = bottleCx + meniscusHalfW + 12;
  const tV1 = Math.max(0, vol - 0.16);
  const tV2 = Math.min(1, vol + 0.16);

  const updateFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    if (svgX >= plot.padLeft - 14) setVolumeInteractive(clamp(Math.round(plot.invX(svgX) * 100) / 100, 0.02, 0.98));
  };

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isInflectionChallenge && (
        <div className="cw-tabs" role="tablist" aria-label="Flask geometry">
          {(["sphere", "cone", "cylinder"] as const).map((s) => (
            <button key={s} type="button" role="tab" className="cw-tab" aria-selected={activeShape === s} onClick={() => setShape(s)}>
              {s === "sphere" ? "Sphere" : s === "cone" ? "Cone" : "Cylinder"}
            </button>
          ))}
        </div>
      )}

      <SingleSlider
        label={frameless && isInflectionChallenge ? "Poured volume" : <>Poured volume <CourseMath tex="V" /> (or drag graph)</>}
        valueNode={
          frameless && isInflectionChallenge ? (
            <>{(vol * 100).toFixed(0)}%</>
          ) : (
            <>{(vol * 100).toFixed(0)}% · <CourseMath tex={`\\tfrac{dh}{dV} = ${fmtNum(dhDv, 2)}`} /></>
          )
        }
        min={0.02}
        max={0.98}
        step={0.01}
        value={vol}
        ariaLabel="Poured volume V"
        onChange={setVolumeInteractive}
      />

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${plot.width} ${plot.height}`}
          className="cw-svg cw-svg-interactive"
          data-swipe-lock="true"
          role="img"
          aria-label="Cutaway flask synchronized with height versus volume curve"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            updateFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (dragging) updateFromPointer(e);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={bottleClipId}><path d={`${outlineD} Z`} /></clipPath>
            <clipPath id={plotClipId}><rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} /></clipPath>
          </defs>

          <g clipPath={`url(#${bottleClipId})`}>
            <rect x={bottleCx - bottleMaxR - 8} y={waterY} width={2 * bottleMaxR + 16} height={Math.max(0, bottleYBot - waterY + 4)} fill={CALC_COLORS.areaFill} />
            <line x1={bottleCx - meniscusHalfW} x2={bottleCx + meniscusHalfW} y1={waterY} y2={waterY} stroke={CALC_COLORS.area} strokeWidth={2} />
          </g>
          <path d={outlineD} fill="none" stroke="var(--foreground)" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />

          <line x1={arrowX} x2={arrowX} y1={waterY} y2={Math.max(18, waterY - arrowLen)} stroke={CALC_COLORS.slope} strokeWidth={2.2} strokeLinecap="round" />
          <polygon points={`${arrowX},${Math.max(14, waterY - arrowLen - 5)} ${arrowX - 4},${Math.max(20, waterY - arrowLen + 2)} ${arrowX + 4},${Math.max(20, waterY - arrowLen + 2)}`} fill={CALC_COLORS.slope} />

          <line x1={bottleCx + meniscusHalfW} x2={plot.sx(vol)} y1={waterY} y2={waterY} stroke={CALC_COLORS.area} strokeWidth={1} strokeDasharray="3 3" opacity={0.75} />
          {(!isInflectionChallenge || solved === true) && (
            <text x={bottleCx} y={plot.height - 10} textAnchor="middle" className="cw-svg-tag">
              {isInflectionChallenge ? "Wider flask → slower rise" : "Width ∝ 1 / (dh/dV)"}
            </text>
          )}

          <PlotGridAndAxes plot={plot} xTicks={[0, 0.25, 0.5, 0.75, 1]} yTicks={[0, 0.5, 1]} xAxisLabel="Volume V" yAxisLabel="Height h(V)" />

          <g clipPath={`url(#${plotClipId})`}>
            <path d={fullCurve} fill="none" stroke="var(--foreground)" strokeWidth={1.5} opacity={0.28} />
            <path d={doneCurve} fill="none" stroke={CALC_COLORS.area} strokeWidth={2.4} strokeLinecap="round" />
            <line x1={plot.sx(tV1)} y1={plot.sy(h + dhDv * (tV1 - vol))} x2={plot.sx(tV2)} y2={plot.sy(h + dhDv * (tV2 - vol))} stroke={CALC_COLORS.slope} strokeWidth={2.2} strokeLinecap="round" />
            <circle cx={plot.sx(vol)} cy={waterY} r={5.4} fill={CALC_COLORS.input} stroke="var(--card)" strokeWidth={1.6} />
          </g>
        </svg>
      </div>
    </div>
  );
}

// ================================================================== 2. Circle Peeler (3B1B Concentric Rings)

export function CirclePeelerWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const isOverhangChallenge = challenge?.mode === "vanish-overhang";
  const [dr, setDr] = useState<number>(typeof config?.defaultDr === "number" ? clamp(config.defaultDr, 0.012, 0.25) : 0.16);

  const ringCount = clamp(Math.round(1 / dr), 4, 84);
  const actualDr = 1 / ringCount;
  const rectArea = Math.PI * (1 + 1 / ringCount);
  const overhangErrPct = (1 / ringCount) * 100;
  const targetPct = typeof challenge?.target === "number" ? challenge.target : 2;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!isOverhangChallenge) return null;
    const satisfied = overhangErrPct < targetPct;
    return {
      progress: satisfied ? 1 : clamp(1 - (overhangErrPct - targetPct) / 23, 0.06, 0.94),
      satisfied,
      readout: satisfied
        ? `dr = ${actualDr.toFixed(3)} · overhang ${overhangErrPct.toFixed(2)}% < ${targetPct}%`
        : `dr = ${actualDr.toFixed(3)} · overhang ${overhangErrPct.toFixed(1)}% (target < ${targetPct}%)`,
      snapshot: { dr: Number(actualDr.toFixed(4)), rings: ringCount, overhangPct: Number(overhangErrPct.toFixed(2)) },
    };
  }, [isOverhangChallenge, overhangErrPct, targetPct, actualDr, ringCount]);

  useEmitGoal(telemetry, onGoalChange);

  const cx = 114;
  const cy = 132;
  const rPx = 86;
  const barX0 = 258;
  const barMaxW = 350;
  const barYTop = 44;
  const barH = 176;

  const rings = useMemo(
    () => Array.from({ length: ringCount }, (_, i) => ({ k: i + 1, rIn: i / ringCount, rOut: (i + 1) / ringCount })),
    [ringCount],
  );

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      <SingleSlider
        label={<>Ring thickness <CourseMath tex="dr" /> ({ringCount} rings)</>}
        valueNode={
          <>
            <CourseMath tex={`dr = ${actualDr.toFixed(3)}`} /> ·{" "}
            <span style={{ color: overhangErrPct < targetPct ? CALC_COLORS.slope : CALC_COLORS.error }}>
              {overhangErrPct.toFixed(1)}% overhang
            </span>
          </>
        }
        min={0.012}
        max={0.25}
        step={0.002}
        value={dr}
        ariaLabel="Ring thickness dr"
        onChange={setDr}
      />

      <div className="cw-stage">
        <svg viewBox="0 0 640 262" className="cw-svg" role="img" aria-label="Concentric circle rings unrolled into horizontal bars under 2 pi r">
          {[...rings].reverse().map((ring) => (
            <circle
              key={`c-${ring.k}`}
              cx={cx}
              cy={cy}
              r={ring.rOut * rPx}
              fill={ring.k % 2 === 0 ? CALC_COLORS.areaFill : CALC_COLORS.areaSoft}
              stroke={CALC_COLORS.area}
              strokeWidth={ringCount > 45 ? 0.45 : 0.85}
            />
          ))}
          <line x1={cx} y1={cy} x2={cx + rPx} y2={cy} stroke="var(--foreground)" strokeWidth={1.6} />
          <circle cx={cx} cy={cy} r={2.6} fill="var(--foreground)" />
          <text x={cx + rPx * 0.5} y={cy - 7} textAnchor="middle" className="cw-svg-label">R = 1</text>
          <text x={cx} y={244} textAnchor="middle" className="cw-svg-tag">Area = πR² ≈ {Math.PI.toFixed(3)}</text>

          {rings.map((ring) => {
            const y0 = barYTop + ring.rIn * barH;
            const y1 = barYTop + ring.rOut * barH;
            const xIn = barX0 + ring.rIn * barMaxW;
            const xOut = barX0 + ring.rOut * barMaxW;
            const trapPts = `${barX0},${y0.toFixed(2)} ${xIn.toFixed(2)},${y0.toFixed(2)} ${xOut.toFixed(2)},${y1.toFixed(2)} ${barX0},${y1.toFixed(2)}`;
            const triPts = `${xIn.toFixed(2)},${y0.toFixed(2)} ${xOut.toFixed(2)},${y0.toFixed(2)} ${xOut.toFixed(2)},${y1.toFixed(2)}`;
            return (
              <g key={`b-${ring.k}`}>
                <polygon points={trapPts} fill={ring.k % 2 === 0 ? CALC_COLORS.areaFill : CALC_COLORS.areaSoft} stroke={CALC_COLORS.area} strokeWidth={ringCount > 45 ? 0.4 : 0.75} />
                <polygon points={triPts} fill={CALC_COLORS.errorFill} stroke={CALC_COLORS.error} strokeWidth={ringCount > 45 ? 0.5 : 0.9} />
              </g>
            );
          })}

          <line x1={barX0} y1={barYTop} x2={barX0} y2={barYTop + barH} stroke="var(--cw-axis)" strokeWidth={1.2} />
          <line x1={barX0} y1={barYTop + barH} x2={barX0 + barMaxW} y2={barYTop + barH} stroke="var(--cw-axis)" strokeWidth={1.2} />
          <line x1={barX0} y1={barYTop} x2={barX0 + barMaxW} y2={barYTop + barH} stroke="var(--foreground)" strokeWidth={2} />

          <text x={barX0 - 8} y={barYTop + barH / 2 + 4} textAnchor="end" className="cw-svg-label">R</text>
          <text x={barX0 + barMaxW * 0.5} y={barYTop + barH + 18} textAnchor="middle" className="cw-svg-label">2πR</text>
          <text x={barX0 + barMaxW * 0.56} y={barYTop + barH * 0.36} textAnchor="start" className="cw-svg-label">y = 2πr</text>
          <text x={barX0 + barMaxW} y={244} textAnchor="end" className="cw-svg-tag" fill={CALC_COLORS.error}>
            Bars sum = {rectArea.toFixed(3)} · O(dr²) tips → 0
          </text>
        </svg>
      </div>
    </div>
  );
}

// ================================================================== 3. Gearbox Chain Rule (3-Axis Sensitivity)

interface ChainPreset {
  id: string;
  labelTex: string;
  g: (x: number) => number;
  dg: (x: number) => number;
  f: (u: number) => number;
  df: (u: number) => number;
  xRange: [number, number];
  uRange: [number, number];
  yRange: [number, number];
  defaultX: number;
}

const CHAIN_PRESETS: ChainPreset[] = [
  { id: "quad-sin", labelTex: "u = x^2,\\; y = 2\\sin(u)", g: (x) => x * x, dg: (x) => 2 * x, f: (u) => 2 * Math.sin(u), df: (u) => 2 * Math.cos(u), xRange: [-2.2, 2.2], uRange: [-0.5, 5.0], yRange: [-2.5, 2.5], defaultX: 0.9 },
  { id: "linear-sq", labelTex: "u = 2x - 1,\\; y = 0.5u^2", g: (x) => 2 * x - 1, dg: () => 2, f: (u) => 0.5 * u * u, df: (u) => u, xRange: [-1.5, 2.5], uRange: [-4, 4], yRange: [-0.5, 8.5], defaultX: 1.2 },
  { id: "halfsq-exp", labelTex: "u = 0.5x^2,\\; y = e^{0.6u}", g: (x) => 0.5 * x * x, dg: (x) => x, f: (u) => Math.exp(0.6 * u), df: (u) => 0.6 * Math.exp(0.6 * u), xRange: [-2.2, 2.2], uRange: [-0.2, 2.6], yRange: [0.5, 5.2], defaultX: 1.1 },
];

export function GearboxChainWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const isAmpChallenge = challenge?.mode === "predict-amplification";
  const isNudgeChallenge = challenge?.mode === "match-nudge";

  const preset = useMemo<ChainPreset>(() => {
    const gStr = typeof config?.gExpr === "string" ? config.gExpr : null;
    const fStr = typeof config?.fExpr === "string" ? config.fExpr : null;
    if (gStr && fStr) {
      const g = compileMathExpr(gStr);
      const f = compileMathExpr(fStr);
      if (g && f) {
        return {
          id: "custom",
          labelTex: `u = ${gStr.replace(/\*/g, "\\cdot ")},\\; y = ${fStr.replace(/\*/g, "\\cdot ")}`,
          g,
          dg: (x) => numericDerivative(g, x),
          f,
          df: (u) => numericDerivative(f, u),
          xRange: [-2.2, 2.2],
          uRange: [-4, 5],
          yRange: [-4, 6],
          defaultX: typeof config?.defaultX === "number" ? config.defaultX : 1.0,
        };
      }
    }
    const wantId = typeof config?.defaultPreset === "string" ? config.defaultPreset : isAmpChallenge ? "linear-sq" : "quad-sin";
    return CHAIN_PRESETS.find((p) => p.id === wantId) ?? CHAIN_PRESETS[0];
  }, [config, isAmpChallenge]);

  const [presetId, setPresetId] = useState<string>(preset.id);
  const activePreset = preset.id === "custom" ? preset : CHAIN_PRESETS.find((p) => p.id === presetId) ?? preset;
  const [x0, setX0] = useState<number>(typeof config?.defaultX === "number" ? config.defaultX : activePreset.defaultX);
  const [dx, setDx] = useState<number>(typeof config?.defaultDx === "number" ? clamp(config.defaultDx, -0.5, 0.5) : 0.25);
  const [dragging, setDragging] = useState(false);

  const safeX0 = clamp(x0, activePreset.xRange[0] + 0.1, activePreset.xRange[1] - 0.1);
  const u0 = activePreset.g(safeX0);
  const u1 = activePreset.g(safeX0 + dx);
  const y0 = activePreset.f(u0);
  const y1 = activePreset.f(u1);
  const gPrime = activePreset.dg(safeX0);
  const fPrime = activePreset.df(u0);
  const chainDeriv = fPrime * gPrime;
  const du = u1 - u0;
  const dy = y1 - y0;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!challenge) return null;
    if (isAmpChallenge) {
      const target = typeof challenge.target === "number" ? challenge.target : 4;
      const tol = challenge.tolerance ?? 0.2;
      const err = Math.abs(chainDeriv - target);
      const satisfied = err <= tol;
      const forgotInner = !satisfied && Math.abs(fPrime - target) <= tol * 1.4;
      return {
        progress: satisfied ? 1 : clamp(1 - err / Math.max(4, Math.abs(target) + 2), 0.06, 0.94),
        satisfied,
        readout: satisfied
          ? `dy/dx = ${fmtNum(chainDeriv, 2)} (matched ${target})`
          : forgotInner
            ? `f'(u) = ${fmtNum(fPrime, 2)}, but dy/dx = f'(u)·g'(x) = ${fmtNum(chainDeriv, 2)}`
            : `dy/dx = ${fmtNum(fPrime, 2)} × ${fmtNum(gPrime, 2)} = ${fmtNum(chainDeriv, 2)}`,
        misconceptionId: forgotInner ? "M-chain-forgot-inner" : undefined,
        snapshot: { x0: Number(safeX0.toFixed(3)), gPrime: Number(gPrime.toFixed(3)), fPrime: Number(fPrime.toFixed(3)), chainDeriv: Number(chainDeriv.toFixed(3)) },
      };
    }
    if (isNudgeChallenge) {
      const target = typeof challenge.target === "number" ? challenge.target : 1.0;
      const tol = challenge.tolerance ?? 0.12;
      const err = Math.abs(dy - target);
      const satisfied = err <= tol;
      return {
        progress: satisfied ? 1 : clamp(1 - err / Math.max(2, Math.abs(target) + 1), 0.06, 0.94),
        satisfied,
        readout: `Δy = ${fmtNum(dy, 2)} (target ${target})`,
        snapshot: { dx: Number(dx.toFixed(3)), dy: Number(dy.toFixed(3)) },
      };
    }
    return null;
  }, [challenge, isAmpChallenge, isNudgeChallenge, chainDeriv, fPrime, gPrime, safeX0, dy, dx]);

  useEmitGoal(telemetry, onGoalChange);

  const trackX0 = 84;
  const trackX1 = 606;
  const mapTrack = (v: number, r: [number, number]) => clamp(trackX0 + ((v - r[0]) / (r[1] - r[0])) * (trackX1 - trackX0), trackX0, trackX1);
  const pxX0 = mapTrack(safeX0, activePreset.xRange);
  const pxX1 = mapTrack(safeX0 + dx, activePreset.xRange);
  const pxU0 = mapTrack(u0, activePreset.uRange);
  const pxU1 = mapTrack(u1, activePreset.uRange);
  const pxY0 = mapTrack(y0, activePreset.yRange);
  const pxY1 = mapTrack(y1, activePreset.yRange);
  const [yT1, yT2, yT3] = [48, 132, 216];

  const dragX0 = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = clamp((((e.clientX - rect.left) / rect.width) * 640 - trackX0) / (trackX1 - trackX0), 0.02, 0.98);
    setX0(Math.round((activePreset.xRange[0] + t * (activePreset.xRange[1] - activePreset.xRange[0])) * 20) / 20);
  };

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isAmpChallenge && !isNudgeChallenge && preset.id !== "custom" && (
        <div className="cw-tabs" role="tablist" aria-label="Composite function presets">
          {CHAIN_PRESETS.map((p) => (
            <button key={p.id} type="button" role="tab" className="cw-tab" aria-selected={activePreset.id === p.id} onClick={() => { setPresetId(p.id); setX0(p.defaultX); }}>
              <CourseMath tex={p.labelTex} />
            </button>
          ))}
        </div>
      )}

      {isAmpChallenge ? (
        <SingleSlider
          label={<>Anchor <CourseMath tex="x_0" /> (or drag top track)</>}
          valueNode={<CourseMath tex={`x_0 = ${fmtNum(safeX0, 2)},\\; \\tfrac{dy}{dx} = ${fmtNum(chainDeriv, 2)}`} />}
          min={Number((activePreset.xRange[0] + 0.1).toFixed(2))}
          max={Number((activePreset.xRange[1] - 0.1).toFixed(2))}
          step={0.05}
          value={safeX0}
          ariaLabel="Anchor x0"
          onChange={setX0}
        />
      ) : (
        <SingleSlider
          label={<>Input nudge <CourseMath tex="\Delta x" /> (drag top track to move <CourseMath tex="x_0" />)</>}
          valueNode={<CourseMath tex={`\\Delta x = ${fmtNum(dx, 2)} \\;\\Rightarrow\\; \\Delta y = ${fmtNum(dy, 2)}`} />}
          min={-0.45}
          max={0.45}
          step={0.01}
          value={dx}
          ariaLabel="Input nudge delta x"
          onChange={setDx}
        />
      )}

      <div className="cw-stage">
        <svg
          viewBox="0 0 640 256"
          className="cw-svg cw-svg-interactive"
          data-swipe-lock="true"
          role="img"
          aria-label="Three coupled number lines showing chain rule magnification"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); dragX0(e); }}
          onPointerMove={(e) => { if (dragging) dragX0(e); }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <path d={`M ${pxX0},${yT1 + 7} C ${pxX0},${yT1 + 44} ${pxU0},${yT2 - 44} ${pxU0},${yT2 - 7}`} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="3 3" />
          <path d={`M ${pxX1},${yT1 + 7} C ${pxX1},${yT1 + 44} ${pxU1},${yT2 - 44} ${pxU1},${yT2 - 7}`} fill="none" stroke={CALC_COLORS.slope} strokeWidth={1.8} />
          <path d={`M ${pxU0},${yT2 + 7} C ${pxU0},${yT2 + 44} ${pxY0},${yT3 - 44} ${pxY0},${yT3 - 7}`} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="3 3" />
          <path d={`M ${pxU1},${yT2 + 7} C ${pxU1},${yT2 + 44} ${pxY1},${yT3 - 44} ${pxY1},${yT3 - 7}`} fill="none" stroke={CALC_COLORS.output} strokeWidth={1.8} />

          {[
            { y: yT1, label: "x", color: CALC_COLORS.input, p0: pxX0, p1: pxX1, dv: dx, dName: "Δx" },
            { y: yT2, label: "u = g(x)", color: CALC_COLORS.area, p0: pxU0, p1: pxU1, dv: du, dName: "Δu" },
            { y: yT3, label: "y = f(u)", color: CALC_COLORS.output, p0: pxY0, p1: pxY1, dv: dy, dName: "Δy" },
          ].map((tr) => (
            <g key={tr.label}>
              <line x1={trackX0} x2={trackX1} y1={tr.y} y2={tr.y} stroke="var(--cw-axis)" strokeWidth={1.3} />
              <text x={trackX0 - 12} y={tr.y + 4} textAnchor="end" className="cw-svg-label">{tr.label}</text>
              <line x1={tr.p0} x2={tr.p1} y1={tr.y} y2={tr.y} stroke={tr.color} strokeWidth={4} strokeLinecap="round" />
              <circle cx={tr.p0} cy={tr.y} r={5} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.5} />
              <circle cx={tr.p1} cy={tr.y} r={4.6} fill={tr.color} stroke="var(--card)" strokeWidth={1.5} />
              <text x={clamp(0.5 * (tr.p0 + tr.p1), trackX0 + 36, trackX1 - 36)} y={tr.y - 12} textAnchor="middle" className="cw-svg-tick" fill={tr.color}>
                {tr.dName} = {fmtNum(tr.dv, 2)}
              </text>
            </g>
          ))}

          <text x={trackX1} y={0.5 * (yT1 + yT2) + 4} textAnchor="end" className="cw-svg-tag" fill={CALC_COLORS.slope}>× g&apos;(x) = {fmtNum(gPrime, 2)}</text>
          <text x={trackX1} y={0.5 * (yT2 + yT3) + 4} textAnchor="end" className="cw-svg-tag" fill={CALC_COLORS.output}>× f&apos;(u) = {fmtNum(fPrime, 2)}</text>
          <text x={trackX0} y={247} textAnchor="start" className="cw-svg-tag">
            dy/dx = f&apos;(u) · g&apos;(x) = {fmtNum(fPrime, 2)} × {fmtNum(gPrime, 2)} = {fmtNum(chainDeriv, 2)}
          </text>
        </svg>
      </div>
    </div>
  );
}

// ================================================================== 4. Pathology Zoom (Spivak Microscope)

type PathologyId = "smooth" | "corner" | "wiggle" | "wild-tangent" | "pole";

interface PathologySpecimen {
  id: PathologyId;
  labelTex: string;
  differentiableAtZero: boolean;
  fn: (x: number) => number;
  envelope?: (x: number) => number;
  note: string;
}

const PATHOLOGY_SPECIMENS: PathologySpecimen[] = [
  { id: "smooth", labelTex: "x^2", differentiableAtZero: true, fn: (x) => x * x, note: "Flattens completely to y = 0 under zoom — differentiable with f'(0) = 0." },
  { id: "corner", labelTex: "|x|", differentiableAtZero: false, fn: (x) => Math.abs(x), note: "Self-similar 90° V-corner at every zoom — left slope −1 ≠ right slope +1." },
  { id: "wiggle", labelTex: "x\\sin(1/x)", differentiableAtZero: false, fn: (x) => (Math.abs(x) < 1e-10 ? 0 : x * Math.sin(1 / x)), envelope: (x) => Math.abs(x), note: "Trapped in ±|x|, yet chord slopes swing endlessly between −1 and +1." },
  { id: "wild-tangent", labelTex: "x^2\\sin(1/x)", differentiableAtZero: true, fn: (x) => (Math.abs(x) < 1e-10 ? 0 : x * x * Math.sin(1 / x)), envelope: (x) => x * x, note: "Pinched by ±x², so f'(0) = 0 exists even while nearby slopes oscillate wildly!" },
  { id: "pole", labelTex: "1/x^2", differentiableAtZero: false, fn: (x) => (Math.abs(x) < 1e-7 ? Number.NaN : 1 / (x * x)), note: "Unbounded pole at x = 0 — neither continuous nor differentiable." },
];

export function PathologyZoomWidget({ config, challenge, onGoalChange }: WidgetProps) {
  const clipId = useId();
  const isSpotChallenge = challenge?.mode === "spot-non-differentiable";
  const initSpecId: PathologyId =
    typeof config?.defaultSpecimen === "string" && PATHOLOGY_SPECIMENS.some((s) => s.id === config.defaultSpecimen)
      ? (config.defaultSpecimen as PathologyId)
      : isSpotChallenge
        ? "corner"
        : "smooth";

  const [specId, setSpecId] = useState<PathologyId>(initSpecId);
  const [zoomU, setZoomU] = useState<number>(0);
  const [verdict, setVerdict] = useState<"diff" | "nondiff" | null>(null);

  const spec = PATHOLOGY_SPECIMENS.find((s) => s.id === specId) ?? PATHOLOGY_SPECIMENS[0];
  const zoom = Math.pow(10, (3 * zoomU) / 100);
  const halfSpan = 1.4 / zoom;

  const plot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 252,
        padLeft: 54,
        padRight: 24,
        padTop: 22,
        padBottom: 32,
        xMin: -halfSpan,
        xMax: halfSpan,
        yMin: spec.id === "pole" ? -0.4 : -halfSpan * 0.62,
        yMax: spec.id === "pole" ? Math.min(200, 12 * zoom) : halfSpan * 0.62,
      }),
    [spec.id, halfSpan, zoom],
  );

  const { leftPath, rightPath, envPos, envNeg } = useMemo(() => {
    const eps = halfSpan * 1e-4;
    const steps = spec.id === "wiggle" || spec.id === "wild-tangent" ? 420 : 140;
    return {
      leftPath: samplePath(spec.fn, -halfSpan, -eps, steps, plot),
      rightPath: samplePath(spec.fn, eps, halfSpan, steps, plot),
      envPos: spec.envelope ? samplePath(spec.envelope, -halfSpan, halfSpan, 120, plot) : "",
      envNeg: spec.envelope ? samplePath((x) => -(spec.envelope?.(x) ?? 0), -halfSpan, halfSpan, 120, plot) : "",
    };
  }, [spec, halfSpan, plot]);

  const probe = halfSpan * 0.25;
  const leftSlope = spec.id === "pole" ? Number.NaN : (0 - spec.fn(-probe)) / probe;
  const rightSlope = spec.id === "pole" ? Number.NaN : (spec.fn(probe) - 0) / probe;

  const telemetry = useMemo<WidgetGoalTelemetry | null>(() => {
    if (!isSpotChallenge) return null;
    const inspected = zoom >= 15;
    if (!verdict) {
      return {
        progress: inspected ? 0.5 : clamp(zoomU / 65, 0.05, 0.45),
        satisfied: false,
        readout: inspected ? `${Math.round(zoom)}× zoom · choose verdict` : `Zoom in (${Math.round(zoom)}× / 1000×) then judge`,
      };
    }
    const wantDiff = spec.differentiableAtZero;
    const correct = (verdict === "diff") === wantDiff;
    const misconceptionId = correct ? undefined : !wantDiff && verdict === "diff" ? "M-spivak-continuous-implies-diff" : "M-spivak-wiggle-means-nondiff";
    return {
      progress: correct ? 1 : 0.4,
      satisfied: correct,
      readout: correct ? (wantDiff ? "Correct · flattens to y = 0" : "Correct · never flattens under zoom") : "Look closer at 100×–1000× zoom",
      misconceptionId,
      snapshot: { specimen: spec.id, zoom: Math.round(zoom), verdict },
    };
  }, [isSpotChallenge, zoom, zoomU, verdict, spec]);

  useEmitGoal(telemetry, onGoalChange);

  const curveColor = spec.differentiableAtZero ? CALC_COLORS.slope : CALC_COLORS.error;

  return (
    <div className="cw-body">
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />

      {!isSpotChallenge && (
        <div className="cw-tabs" role="tablist" aria-label="Function pathology specimens">
          {PATHOLOGY_SPECIMENS.map((s) => (
            <button key={s.id} type="button" role="tab" className="cw-tab" aria-selected={s.id === spec.id} onClick={() => { setSpecId(s.id); setVerdict(null); }}>
              <CourseMath tex={s.labelTex} />
            </button>
          ))}
        </div>
      )}

      <SingleSlider
        label="Microscope zoom around origin"
        valueNode={`${zoom >= 100 ? `${Math.round(zoom)}×` : `${zoom.toFixed(1)}×`} · window ±${halfSpan < 0.01 ? halfSpan.toExponential(1) : halfSpan.toFixed(3)}`}
        min={0}
        max={100}
        step={0.5}
        value={zoomU}
        ariaLabel="Microscope zoom level"
        onChange={setZoomU}
      />

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Microscope plot around origin">
          <defs>
            <clipPath id={clipId}><rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} /></clipPath>
          </defs>

          <PlotGridAndAxes
            plot={plot}
            xTicks={[-halfSpan, -halfSpan / 2, 0, halfSpan / 2, halfSpan]}
            yTicks={spec.id === "pole" ? [0, plot.yMax / 2, plot.yMax] : [-plot.yMax, 0, plot.yMax]}
            yAxisLabel="f(x)"
          />

          <g clipPath={`url(#${clipId})`}>
            {envPos && <path d={envPos} fill="none" stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="4 4" opacity={0.65} />}
            {envNeg && <path d={envNeg} fill="none" stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="4 4" opacity={0.65} />}
            <path d={leftPath} fill="none" stroke={curveColor} strokeWidth={2} strokeLinecap="round" />
            <path d={rightPath} fill="none" stroke={curveColor} strokeWidth={2} strokeLinecap="round" />
            {spec.id !== "pole" && <circle cx={plot.sx(0)} cy={plot.sy(0)} r={4.5} fill="var(--card)" stroke={curveColor} strokeWidth={2} />}
          </g>

          <text x={plot.padLeft + plot.plotW - 6} y={plot.padTop + 16} textAnchor="end" className="cw-svg-tag">
            {Number.isFinite(leftSlope) ? `L slope ${fmtNum(leftSlope, 2)} · R slope ${fmtNum(rightSlope, 2)}` : "Unbounded vertical blowup"}
          </text>
        </svg>
      </div>

      {isSpotChallenge ? (
        <div className="cw-row-between">
          <span className="cw-control-label">Does this curve flatten to a single tangent line at x = 0?</span>
          <div className="cw-row">
            <button type="button" className="cw-btn" aria-pressed={verdict === "diff"} onClick={() => setVerdict("diff")}>Flattens (Differentiable)</button>
            <button type="button" className="cw-btn" aria-pressed={verdict === "nondiff"} onClick={() => setVerdict("nondiff")}>Breaks (Non-differentiable)</button>
          </div>
        </div>
      ) : (
        <p className="cw-note">{spec.note}</p>
      )}
    </div>
  );
}
