import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import {
  GameCompleteView,
  buildSignedAreaPolygons,
  makeProjector,
  sampleCurvePath,
  type PlotViewport,
} from "./game-shared";

interface AreaPuzzleRound {
  label: string;
  promptMd: string;
  fn: (x: number) => number;
  antideriv: (x: number) => number;
  domain: [number, number];
  range: [number, number];
  initA: number;
  initB: number;
  target: number;
  targetDisplay: string;
  tolerance: number;
  minWidth?: number;
  explanation: string;
}

const AREA_ROUNDS: AreaPuzzleRound[] = [
  {
    label: "Linear Ramp",
    promptMd: "Adjust $[a, b]$ so the definite integral $\\int_a^b 2x\\,dx = 9$.",
    fn: (x) => 2 * x,
    antideriv: (x) => x * x,
    domain: [-1, 4],
    range: [-2.5, 8.5],
    initA: 0,
    initB: 1,
    target: 9,
    targetDisplay: "9.00",
    tolerance: 0.06,
    explanation: "$\\int_a^b 2x\\,dx = [x^2]_a^b = b^2 - a^2$. With $[0, 3]$, $3^2 - 0^2 = 9$.",
  },
  {
    label: "Parabolic Growth",
    promptMd: "Carve an exact area of $\\int_a^b 3x^2\\,dx = 8$.",
    fn: (x) => 3 * x * x,
    antideriv: (x) => x * x * x,
    domain: [-1, 3],
    range: [-1, 14],
    initA: 0,
    initB: 1,
    target: 8,
    targetDisplay: "8.00",
    tolerance: 0.06,
    explanation: "The antiderivative of $3x^2$ is $F(x) = x^3$. On $[0, 2]$, $F(2) - F(0) = 2^3 - 0 = 8$.",
  },
  {
    label: "Odd Symmetry Cancellation",
    promptMd: "Make the **net signed area** $\\int_a^b (x^3 - x)\\,dx = 0$ with interval width $b - a \\ge 2$.",
    fn: (x) => x * x * x - x,
    antideriv: (x) => 0.25 * Math.pow(x, 4) - 0.5 * x * x,
    domain: [-2, 2],
    range: [-6.5, 6.5],
    initA: -0.5,
    initB: 1.5,
    target: 0,
    targetDisplay: "0.00",
    tolerance: 0.06,
    minWidth: 2,
    explanation: "Because $f(x) = x^3 - x$ is odd, any symmetric interval $[-c, c]$ balances equal teal positive and rose negative area to give net signed area $0$.",
  },
  {
    label: "Full Arch Area",
    promptMd: "Maximize the positive arch under $f(x) = 4 - x^2$ to hit $\\int_a^b (4 - x^2)\\,dx = \\frac{32}{3} \\approx 10.67$.",
    fn: (x) => 4 - x * x,
    antideriv: (x) => 4 * x - (x * x * x) / 3,
    domain: [-3, 3],
    range: [-5.5, 4.8],
    initA: -1,
    initB: 0.5,
    target: 32 / 3,
    targetDisplay: "10.67 (32/3)",
    tolerance: 0.06,
    explanation: "The roots of $4 - x^2 = 0$ sit at $x = -2$ and $x = 2$, yielding $\\left[4x - \\frac{x^3}{3}\\right]_{-2}^{2} = \\frac{32}{3} \\approx 10.67$.",
  },
  {
    label: "Signed Area Balance",
    promptMd: "Combine negative (rose) and positive (teal) area on $f(x) = x - 1$ to hit $\\int_a^b (x - 1)\\,dx = 4$.",
    fn: (x) => x - 1,
    antideriv: (x) => 0.5 * x * x - x,
    domain: [-2, 4],
    range: [-3.5, 3.5],
    initA: 0,
    initB: 1,
    target: 4,
    targetDisplay: "4.00",
    tolerance: 0.06,
    explanation: "On $[0, 4]$, the small triangle on $[0, 1]$ contributes $-0.5$ while $[1, 4]$ contributes $+4.5$, summing to $+4.00$.",
  },
];

export function AreaForgeGame({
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
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [a, setA] = useState(AREA_ROUNDS[0].initA);
  const [b, setB] = useState(AREA_ROUNDS[0].initB);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; note: string }>(null);
  const [done, setDone] = useState(false);

  const round = AREA_ROUNDS[roundIdx];
  const maxScore = AREA_ROUNDS.length;

  useEffect(() => {
    setA(round.initA);
    setB(round.initB);
    setSubmitted(null);
  }, [roundIdx, round]);

  const computed = round.antideriv(b) - round.antideriv(a);
  const widthOk = !round.minWidth || b - a >= round.minWidth - 1e-9;

  const vp: PlotViewport = {
    width: 520,
    height: 220,
    padL: 34,
    padR: 18,
    padT: 16,
    padB: 26,
    xMin: round.domain[0],
    xMax: round.domain[1],
    yMin: round.range[0],
    yMax: round.range[1],
  };

  const { toX, toY } = makeProjector(vp);
  const curveD = useMemo(() => sampleCurvePath(round.fn, vp), [round]);
  const polygons = useMemo(() => buildSignedAreaPolygons(round.fn, a, b, vp), [round, a, b]);
  const zeroY = toY(0);
  const zeroX = toX(0);

  const stepBound = (which: "a" | "b", delta: number) => {
    if (submitted) return;
    if (which === "a") {
      const next = Math.max(round.domain[0], Math.min(b, Number((a + delta).toFixed(2))));
      setA(next);
    } else {
      const next = Math.min(round.domain[1], Math.max(a, Number((b + delta).toFixed(2))));
      setB(next);
    }
  };

  const handleLockIn = () => {
    if (submitted) return;
    if (!widthOk && round.minWidth) {
      setSubmitted({
        correct: false,
        note: `Your interval width $b - a = ${(b - a).toFixed(1)}$ is smaller than the required minimum width $${round.minWidth}$. ${round.explanation}`,
      });
      return;
    }
    const isCorrect = Math.abs(computed - round.target) <= round.tolerance;
    if (isCorrect) setScore((s) => s + 1);
    setSubmitted({
      correct: isCorrect,
      note: isCorrect
        ? `Exact match! ${round.explanation}`
        : `You locked in **${computed.toFixed(2)}** vs target **${round.targetDisplay}**. ${round.explanation}`,
    });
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
    setA(AREA_ROUNDS[0].initA);
    setB(AREA_ROUNDS[0].initB);
    setSubmitted(null);
    setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Calculus Mini-Game · Area Forge</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && (
            <div className="cb-subtitle">
              <Markdown className="cb-md cb-md-inline">{subtitle}</Markdown>
            </div>
          )}
        </div>
        <div className="cb-game-stats">
          {!done && (
            <span className="cb-pill cb-tabular">
              Round {roundIdx + 1} / {maxScore}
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
          summary="You forged exact definite integrals and balanced positive teal vs negative rose signed areas."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg
              className="cb-game-svg"
              viewBox={`0 0 ${vp.width} ${vp.height}`}
              role="img"
              aria-label={`Definite integral plot for ${round.label}`}
            >
              {/* Positive shaded area (mineral teal) */}
              {polygons.positive.map((d, idx) => (
                <path key={`p-${idx}`} d={d} fill="var(--cb-teal)" fillOpacity={0.32} />
              ))}
              {/* Negative shaded area (rose) */}
              {polygons.negative.map((d, idx) => (
                <path key={`n-${idx}`} d={d} fill="var(--cb-rose)" fillOpacity={0.32} />
              ))}

              {/* Axes */}
              <line
                x1={vp.padL}
                y1={zeroY}
                x2={vp.width - vp.padR}
                y2={zeroY}
                stroke="var(--border)"
                strokeWidth={1.2}
              />
              {zeroX >= vp.padL && zeroX <= vp.width - vp.padR && (
                <line
                  x1={zeroX}
                  y1={vp.padT}
                  x2={zeroX}
                  y2={vp.height - vp.padB}
                  stroke="var(--border)"
                  strokeWidth={1.2}
                />
              )}

              {/* Bound vertical guides */}
              <line
                x1={toX(a)}
                y1={vp.padT}
                x2={toX(a)}
                y2={vp.height - vp.padB}
                stroke="var(--cb-teal)"
                strokeWidth={1.4}
                strokeDasharray="4 3"
              />
              <line
                x1={toX(b)}
                y1={vp.padT}
                x2={toX(b)}
                y2={vp.height - vp.padB}
                stroke="var(--cb-teal)"
                strokeWidth={1.4}
                strokeDasharray="4 3"
              />

              {/* Curve f(x) */}
              <path d={curveD} fill="none" stroke="var(--foreground)" strokeWidth={2.4} strokeLinecap="round" />

              {/* Bound labels along bottom */}
              <text
                x={toX(a)}
                y={vp.height - 8}
                textAnchor="middle"
                fill="var(--cb-teal)"
                fontSize="11.5"
                fontWeight={600}
                fontFamily="var(--font-mono)"
              >
                a={a}
              </text>
              <text
                x={toX(b)}
                y={vp.height - 8}
                textAnchor="middle"
                fill="var(--cb-teal)"
                fontSize="11.5"
                fontWeight={600}
                fontFamily="var(--font-mono)"
              >
                b={b}
              </text>
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">{round.promptMd}</Markdown>
          </div>

          {/* Interactive [a, b] bound steppers + sliders */}
          <div className="cb-bounds-grid">
            <div className="cb-bound-ctrl">
              <div className="cb-bound-head">
                <span>Lower bound a</span>
                <span className="cb-bound-val">{a.toFixed(1)}</span>
              </div>
              <div className="cb-stepper-row">
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || a <= round.domain[0]}
                  aria-label="Decrease lower bound a"
                  onClick={() => stepBound("a", -0.5)}
                >
                  −
                </button>
                <input
                  type="range"
                  className="cb-game-slider"
                  min={round.domain[0]}
                  max={round.domain[1]}
                  step={0.5}
                  value={a}
                  disabled={Boolean(submitted)}
                  aria-label="Lower bound a"
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setA(Math.min(next, b));
                  }}
                />
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || a >= b}
                  aria-label="Increase lower bound a"
                  onClick={() => stepBound("a", 0.5)}
                >
                  +
                </button>
              </div>
            </div>

            <div className="cb-bound-ctrl">
              <div className="cb-bound-head">
                <span>Upper bound b</span>
                <span className="cb-bound-val">{b.toFixed(1)}</span>
              </div>
              <div className="cb-stepper-row">
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || b <= a}
                  aria-label="Decrease upper bound b"
                  onClick={() => stepBound("b", -0.5)}
                >
                  −
                </button>
                <input
                  type="range"
                  className="cb-game-slider"
                  min={round.domain[0]}
                  max={round.domain[1]}
                  step={0.5}
                  value={b}
                  disabled={Boolean(submitted)}
                  aria-label="Upper bound b"
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setB(Math.max(next, a));
                  }}
                />
                <button
                  type="button"
                  className="cb-step-btn"
                  disabled={Boolean(submitted) || b >= round.domain[1]}
                  aria-label="Increase upper bound b"
                  onClick={() => stepBound("b", 0.5)}
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Live integral readout vs target */}
          <div className="cb-area-meter">
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>Current ∫ f(x) dx = </span>
              <strong style={{ fontFamily: "var(--font-mono)" }}>{computed.toFixed(2)}</strong>
            </div>
            <div>
              <span style={{ color: "var(--muted-foreground)" }}>Target: </span>
              <strong style={{ fontFamily: "var(--font-mono)", color: "var(--cb-teal)" }}>
                {round.targetDisplay}
              </strong>
            </div>
            {!submitted && (
              <button type="button" className="cb-btn cb-btn-primary" onClick={handleLockIn}>
                Lock In
              </button>
            )}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? (
                  <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden />
                ) : (
                  <XCircle size={17} className="cb-feedback-icon" aria-hidden />
                )}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{submitted.note}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Puzzle"}</span>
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
