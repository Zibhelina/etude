import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, sampleCurvePath, type PlotViewport } from "./game-shared";

interface SlopeTangentRound {
  mode: "tangent";
  label: string;
  formulaMd: string;
  x0: number;
  fn: (x: number) => number;
  exactSlope: number;
  domain: [number, number];
  range: [number, number];
  sliderMin: number;
  sliderMax: number;
  explanation: string;
}

interface SlopeMatchRound {
  mode: "match";
  label: string;
  formulaMd: string;
  fn: (x: number) => number;
  df: (x: number) => number;
  domain: [number, number];
  range: [number, number];
  dRange: [number, number];
  choices: Array<{ id: string; label: string; fn: (x: number) => number; correct: boolean }>;
  explanation: string;
}

type SlopeRound = SlopeTangentRound | SlopeMatchRound;

const SLOPE_ROUNDS: SlopeRound[] = [
  {
    mode: "tangent",
    label: "Parabolic Slope",
    formulaMd: "Align the tangent blade to the slope of $f(x) = \\frac{1}{2}x^2$ at $x_0 = 2$.",
    x0: 2,
    fn: (x) => 0.5 * x * x,
    exactSlope: 2,
    domain: [-1.5, 3.5],
    range: [-0.8, 5.2],
    sliderMin: -3,
    sliderMax: 3,
    explanation: "Since $f(x) = \\frac{1}{2}x^2$, its derivative is $f'(x) = x$, so the exact tangent slope at $x_0 = 2$ is $f'(2) = 2$.",
  },
  {
    mode: "match",
    label: "Derivative Shape I",
    formulaMd: "Which graph below shows the derivative $f'(x)$ of the shifted parabola $f(x) = x^2 - 2x$?",
    fn: (x) => x * x - 2 * x,
    df: (x) => 2 * x - 2,
    domain: [-1.5, 3.5],
    range: [-1.8, 5.2],
    dRange: [-5.5, 5.5],
    choices: [
      { id: "a", label: "Graph A", fn: (x) => 2 * x - 2, correct: true },
      { id: "b", label: "Graph B", fn: (x) => -2 * x + 2, correct: false },
      { id: "c", label: "Graph C", fn: (x) => x * x - 1, correct: false },
    ],
    explanation: "$f(x) = x^2 - 2x$ decreases for $x < 1$, hits a flat minimum at $x = 1$, and increases for $x > 1$ — matching the upward line $f'(x) = 2x - 2$ crossing $0$ at $x = 1$.",
  },
  {
    mode: "tangent",
    label: "Cubic Inflection",
    formulaMd: "Align the tangent blade to the slope of $f(x) = \\frac{1}{3}x^3 - x$ at the origin $x_0 = 0$.",
    x0: 0,
    fn: (x) => (x * x * x) / 3 - x,
    exactSlope: -1,
    domain: [-2.4, 2.4],
    range: [-2.2, 2.2],
    sliderMin: -3,
    sliderMax: 3,
    explanation: "$f'(x) = x^2 - 1$, so at $x_0 = 0$ the curve slices downward at slope $f'(0) = -1$.",
  },
  {
    mode: "match",
    label: "Wave Derivative",
    formulaMd: "Match $f(x) = \\sin(x)$ on $[-\\pi, \\pi]$ to its derivative graph $f'(x)$.",
    fn: (x) => Math.sin(x),
    df: (x) => Math.cos(x),
    domain: [-Math.PI, Math.PI],
    range: [-1.45, 1.45],
    dRange: [-1.45, 1.45],
    choices: [
      { id: "a", label: "Graph A", fn: (x) => -Math.sin(x), correct: false },
      { id: "b", label: "Graph B", fn: (x) => Math.cos(x), correct: true },
      { id: "c", label: "Graph C", fn: (x) => -Math.cos(x), correct: false },
    ],
    explanation: "$\\sin(x)$ climbs steepest ($+1$) at $x = 0$ and flattens ($0$) at $x = \\pm \\frac{\\pi}{2}$ — which is exactly $f'(x) = \\cos(x)$.",
  },
  {
    mode: "tangent",
    label: "Exponential Growth",
    formulaMd: "Match the tangent slope of $f(x) = e^{0.5x}$ at $x_0 = 0$.",
    x0: 0,
    fn: (x) => Math.exp(0.5 * x),
    exactSlope: 0.5,
    domain: [-2.5, 2.5],
    range: [-0.4, 3.8],
    sliderMin: -2,
    sliderMax: 3,
    explanation: "By the chain rule, $f'(x) = 0.5 e^{0.5x}$, so at $x_0 = 0$ the slope is $0.5 e^0 = 0.5$.",
  },
  {
    mode: "match",
    label: "Cubic to Parabola",
    formulaMd: "Match the S-curve $f(x) = \\frac{1}{3}x^3 - x$ to its first derivative $f'(x)$.",
    fn: (x) => (x * x * x) / 3 - x,
    df: (x) => x * x - 1,
    domain: [-2.2, 2.2],
    range: [-2.0, 2.0],
    dRange: [-1.8, 4.0],
    choices: [
      { id: "a", label: "Graph A", fn: (x) => 1 - x * x, correct: false },
      { id: "b", label: "Graph B", fn: (x) => 2 * x, correct: false },
      { id: "c", label: "Graph C", fn: (x) => x * x - 1, correct: true },
    ],
    explanation: "$f(x)$ has horizontal tangents at $x = -1$ and $x = 1$ and slopes downward between them, so $f'(x) = x^2 - 1$ is negative on $(-1, 1)$ and positive outside.",
  },
];

function computeIntegerTicks(min: number, max: number, maxTicks: number): number[] {
  const start = Math.ceil(min);
  const end = Math.floor(max);
  if (end < start) return [];
  const count = end - start + 1;
  const step = count > maxTicks ? 2 : 1;
  const ticks: number[] = [];
  for (let v = start; v <= end; v += step) ticks.push(v);
  return ticks;
}

const SLOPE_SLICER_SUBTITLE =
  "Rotate the tangent blade to match the exact derivative slope $f'(x)$ at each target point.";

export function SlopeSlicerGame({
  gameId,
  title,
  subtitle,
  savedBest,
  onComplete,
}: {
  gameId: string;
  title: string;
  subtitle: string;
  savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const clipId = useId();
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [slopeGuess, setSlopeGuess] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = SLOPE_ROUNDS[roundIdx];
  const maxScore = SLOPE_ROUNDS.length;
  const cleanSubtitle =
    !subtitle || /before the wave passes/i.test(subtitle) ? SLOPE_SLICER_SUBTITLE : subtitle;

  useEffect(() => {
    setSlopeGuess(0);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx]);

  const vp = useMemo<PlotViewport>(() => {
    const width = 520;
    const height = 260;
    const padL = 38;
    const padR = 20;
    const padT = 22;
    const padB = 28;
    const yMin = round.range[0];
    const yMax = round.range[1];
    if (round.mode === "tangent") {
      // True 1:1 visual aspect scaling (pxPerUnitX === pxPerUnitY) so visual blade angle matches numeric slope.
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const xCenter = (round.domain[0] + round.domain[1]) / 2;
      const xSpan = ((yMax - yMin) * plotW) / plotH;
      return {
        width,
        height,
        padL,
        padR,
        padT,
        padB,
        xMin: xCenter - xSpan / 2,
        xMax: xCenter + xSpan / 2,
        yMin,
        yMax,
      };
    }
    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      xMin: round.domain[0],
      xMax: round.domain[1],
      yMin,
      yMax,
    };
  }, [round]);

  const { toX, toY } = makeProjector(vp);
  const curveD = useMemo(() => sampleCurvePath(round.fn, vp), [round, vp]);
  const xTicks = useMemo(() => computeIntegerTicks(vp.xMin, vp.xMax, 11), [vp.xMin, vp.xMax]);
  const yTicks = useMemo(() => computeIntegerTicks(vp.yMin, vp.yMax, 7), [vp.yMin, vp.yMax]);
  const zeroX = toX(0);
  const zeroY = toY(0);
  const plotW = vp.width - vp.padL - vp.padR;
  const plotH = vp.height - vp.padT - vp.padB;

  const submitTangent = () => {
    if (round.mode !== "tangent" || submitted) return;
    const isCorrect = Math.abs(slopeGuess - round.exactSlope) <= 0.25 + 1e-9;
    setSubmitted({ correct: isCorrect });
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  };

  const submitMatch = (choiceId: string, isCorrect: boolean) => {
    if (round.mode !== "match" || submitted) return;
    setPickedId(choiceId);
    setSubmitted({ correct: isCorrect });
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
    }
  };

  const handleRestart = () => {
    setRoundIdx(0);
    setScore(0);
    setStreak(0);
    setSlopeGuess(0);
    setPickedId(null);
    setSubmitted(null);
    setDone(false);
  };

  const buildTangentSegment = (x0: number, y0: number, slope: number) => {
    // Fixed visual length in world units under 1:1 aspect scaling so rotating the blade stays proportional.
    const segLen = (vp.yMax - vp.yMin) * 0.36;
    const dx = segLen / Math.hypot(1, slope);
    const dy = slope * dx;
    return { x1: toX(x0 - dx), y1: toY(y0 - dy), x2: toX(x0 + dx), y2: toY(y0 + dy) };
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Calculus Mini-Game · Slope Slicer</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          {cleanSubtitle && (
            <div className="cb-subtitle">
              <Markdown className="cb-md cb-md-inline">{cleanSubtitle}</Markdown>
            </div>
          )}
        </div>
        <div className="cb-game-stats">
          {!done && (
            <span className="cb-pill cb-tabular">
              Round {roundIdx + 1} / {maxScore}
            </span>
          )}
          {streak > 0 && !done && (
            <span className="cb-pill cb-pill-teal cb-tabular">
              <Flame size={12} aria-hidden />
              <span>{streak} streak</span>
            </span>
          )}
          <span className="cb-pill cb-tabular">
            Score {score} / {maxScore}
          </span>
          {savedBest > 0 && (
            <span className="cb-pill cb-tabular">
              Best {Math.max(savedBest, done ? score : 0)}/{maxScore}
            </span>
          )}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You traced tangent slopes and matched derivative curves across polynomials, waves, and exponentials."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg
              className="cb-game-svg"
              viewBox={`0 0 ${vp.width} ${vp.height}`}
              role="img"
              aria-label={`Plot of ${round.label}`}
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x={vp.padL} y={vp.padT} width={plotW} height={plotH} />
                </clipPath>
              </defs>

              {/* Coordinate gridlines & integer ticks */}
              {xTicks.map((t) => {
                const px = toX(t);
                return (
                  <g key={`xt-${t}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={vp.padT}
                      y2={vp.padT + plotH}
                      stroke="color-mix(in oklab, var(--foreground) 9%, transparent)"
                      strokeWidth={1}
                    />
                    <line
                      x1={px}
                      x2={px}
                      y1={vp.padT + plotH}
                      y2={vp.padT + plotH + 4}
                      stroke="color-mix(in oklab, var(--foreground) 32%, transparent)"
                      strokeWidth={1}
                    />
                    <text
                      x={px}
                      y={vp.padT + plotH + 17}
                      textAnchor="middle"
                      fill="var(--muted-foreground)"
                      fontSize="11"
                      fontFamily="var(--font-mono)"
                    >
                      {t}
                    </text>
                  </g>
                );
              })}

              {yTicks.map((t) => {
                const py = toY(t);
                return (
                  <g key={`yt-${t}`}>
                    <line
                      x1={vp.padL}
                      x2={vp.padL + plotW}
                      y1={py}
                      y2={py}
                      stroke="color-mix(in oklab, var(--foreground) 9%, transparent)"
                      strokeWidth={1}
                    />
                    <line
                      x1={vp.padL - 4}
                      x2={vp.padL}
                      y1={py}
                      y2={py}
                      stroke="color-mix(in oklab, var(--foreground) 32%, transparent)"
                      strokeWidth={1}
                    />
                    <text
                      x={vp.padL - 8}
                      y={py + 3.5}
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                      fontSize="11"
                      fontFamily="var(--font-mono)"
                    >
                      {t}
                    </text>
                  </g>
                );
              })}

              <rect
                x={vp.padL}
                y={vp.padT}
                width={plotW}
                height={plotH}
                fill="none"
                stroke="var(--border)"
                strokeWidth={1}
              />

              {/* Axes */}
              {zeroY >= vp.padT && zeroY <= vp.padT + plotH && (
                <line
                  x1={vp.padL}
                  y1={zeroY}
                  x2={vp.padL + plotW}
                  y2={zeroY}
                  stroke="color-mix(in oklab, var(--foreground) 34%, transparent)"
                  strokeWidth={1.3}
                />
              )}
              {zeroX >= vp.padL && zeroX <= vp.padL + plotW && (
                <line
                  x1={zeroX}
                  y1={vp.padT}
                  x2={zeroX}
                  y2={vp.padT + plotH}
                  stroke="color-mix(in oklab, var(--foreground) 34%, transparent)"
                  strokeWidth={1.3}
                />
              )}

              <g clipPath={`url(#${clipId})`}>
                {/* Function curve f(x) */}
                <path
                  d={curveD}
                  fill="none"
                  stroke="var(--foreground)"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />

                {/* Revealed derivative overlay for match rounds */}
                {round.mode === "match" && submitted && (
                  <path
                    d={sampleCurvePath(round.df, { ...vp, yMin: round.dRange[0], yMax: round.dRange[1] })}
                    fill="none"
                    stroke="var(--cb-teal)"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                )}

                {/* Interactive tangent blade & exact reveal for tangent rounds */}
                {round.mode === "tangent" && (() => {
                  const y0 = round.fn(round.x0);
                  const cx = toX(round.x0);
                  const cy = toY(y0);
                  const userSeg = buildTangentSegment(round.x0, y0, slopeGuess);
                  const exactSeg = buildTangentSegment(round.x0, y0, round.exactSlope);
                  // Place x₀ label below-right for rising curves (below-left for falling curves) so the curve never slices through it.
                  const labelRight = round.exactSlope >= 0;
                  const labelX = labelRight ? cx + 13 : cx - 13;
                  const labelY = Math.min(vp.padT + plotH - 8, cy + 20);
                  return (
                    <>
                      {submitted && (
                        <line
                          x1={exactSeg.x1}
                          y1={exactSeg.y1}
                          x2={exactSeg.x2}
                          y2={exactSeg.y2}
                          stroke="var(--cb-sage)"
                          strokeWidth={2.5}
                        />
                      )}
                      <line
                        x1={userSeg.x1}
                        y1={userSeg.y1}
                        x2={userSeg.x2}
                        y2={userSeg.y2}
                        stroke={
                          submitted
                            ? submitted.correct
                              ? "var(--cb-sage)"
                              : "var(--cb-rose)"
                            : "var(--cb-teal)"
                        }
                        strokeWidth={2.2}
                        strokeDasharray={submitted ? "5 4" : undefined}
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5.5}
                        fill="var(--card)"
                        stroke="var(--cb-teal)"
                        strokeWidth={2.5}
                      />
                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor={labelRight ? "start" : "end"}
                        fill="var(--foreground)"
                        stroke="var(--card)"
                        strokeWidth={4}
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        fontSize="12"
                        fontFamily="var(--font-mono)"
                      >
                        x₀ = {round.x0}
                      </text>
                    </>
                  );
                })()}
              </g>

              {/* Legend label */}
              <text
                x={vp.padL + 2}
                y={vp.padT - 7}
                fill="var(--muted-foreground)"
                fontSize="11.5"
                fontWeight={560}
              >
                f(x) — {round.label}
              </text>
              {round.mode === "match" && submitted && (
                <text
                  x={vp.padL + plotW - 2}
                  y={vp.padT - 7}
                  textAnchor="end"
                  fill="var(--cb-teal)"
                  fontSize="11.5"
                  fontWeight={560}
                >
                  --- f&apos;(x)
                </text>
              )}
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">{round.formulaMd}</Markdown>
          </div>

          {round.mode === "tangent" ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || slopeGuess <= round.sliderMin}
                  aria-label="Decrease slope"
                  onClick={() => setSlopeGuess((v) => Math.max(round.sliderMin, Number((v - 0.25).toFixed(2))))}
                >
                  −
                </button>
                <input
                  type="range"
                  className="cb-game-slider"
                  min={round.sliderMin}
                  max={round.sliderMax}
                  step={0.25}
                  value={slopeGuess}
                  disabled={Boolean(submitted)}
                  aria-label="Tangent slope guess"
                  onChange={(e) => setSlopeGuess(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || slopeGuess >= round.sliderMax}
                  aria-label="Increase slope"
                  onClick={() => setSlopeGuess((v) => Math.min(round.sliderMax, Number((v + 0.25).toFixed(2))))}
                >
                  +
                </button>
                <span className="cb-game-readout">
                  m = {slopeGuess >= 0 ? `+${slopeGuess.toFixed(2)}` : slopeGuess.toFixed(2)}
                </span>
              </div>

              {!submitted && (
                <div>
                  <button type="button" className="cb-btn cb-btn-primary" onClick={submitTangent}>
                    Lock Slope
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="cb-curve-grid" role="group" aria-label="Derivative graph options">
              {round.choices.map((ch) => {
                const miniVp: PlotViewport = {
                  width: 180,
                  height: 100,
                  padL: 10,
                  padR: 10,
                  padT: 10,
                  padB: 10,
                  xMin: round.domain[0],
                  xMax: round.domain[1],
                  yMin: round.dRange[0],
                  yMax: round.dRange[1],
                };
                const miniProj = makeProjector(miniVp);
                let state: "idle" | "correct" | "wrong" = "idle";
                if (submitted) {
                  if (ch.correct) state = "correct";
                  else if (pickedId === ch.id) state = "wrong";
                }
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className="cb-curve-choice"
                    data-state={state}
                    disabled={Boolean(submitted)}
                    onClick={() => submitMatch(ch.id, ch.correct)}
                  >
                    <div className="cb-curve-choice-label">
                      <span>{ch.label}</span>
                      {state === "correct" && <CheckCircle2 size={14} style={{ color: "var(--cb-sage)" }} aria-hidden />}
                      {state === "wrong" && <XCircle size={14} style={{ color: "var(--cb-rose)" }} aria-hidden />}
                    </div>
                    <svg className="cb-game-svg" viewBox={`0 0 ${miniVp.width} ${miniVp.height}`} aria-hidden>
                      <line
                        x1={miniVp.padL}
                        y1={miniProj.toY(0)}
                        x2={miniVp.width - miniVp.padR}
                        y2={miniProj.toY(0)}
                        stroke="var(--border)"
                        strokeWidth={1}
                      />
                      <line
                        x1={miniProj.toX(0)}
                        y1={miniVp.padT}
                        x2={miniProj.toX(0)}
                        y2={miniVp.height - miniVp.padB}
                        stroke="var(--border)"
                        strokeWidth={1}
                      />
                      <path
                        d={sampleCurvePath(ch.fn, miniVp, 80)}
                        fill="none"
                        stroke={state === "correct" ? "var(--cb-sage)" : "var(--cb-teal)"}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? (
                  <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden />
                ) : (
                  <XCircle size={17} className="cb-feedback-icon" aria-hidden />
                )}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Round"}</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
