import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, sampleCurvePath, type PlotViewport } from "./game-shared";

type VisualKind = "ev-balance" | "se-decay" | "sum-vs-mean" | "poisson-zero" | "normal-tail" | "clt-band";
interface ChoiceOpt { id: string; label: string; correct: boolean }
interface SliderCfg { min: number; max: number; step: number; init: number; exact: number; tol: number; unit: string; prefix?: string }

interface GamblerRound {
  mode: "slider" | "choice";
  visual: VisualKind;
  title: string;
  promptMd: string;
  slider?: SliderCfg;
  choices?: ChoiceOpt[];
  explanation: string;
}

const ROUNDS: GamblerRound[] = [
  {
    mode: "slider", visual: "ev-balance", title: "Fair Wager Balance",
    slider: { min: 1, max: 12, step: 0.5, init: 8, exact: 5, tol: 0.25, unit: "", prefix: "$" },
    promptMd: "A weighted 4-sided die pays **$\\$2$** with probability $\\frac{3}{4}$ and **$\\$14$** with probability $\\frac{1}{4}$. Set the balance fulcrum to the exact fair entry price $\\mathbb{E}[X]$.",
    explanation: "Expectation is the center of mass: $\\mathbb{E}[X] = \\frac{3}{4}(2) + \\frac{1}{4}(14) = 1.50 + 3.50 = \\$5.00$.",
  },
  {
    mode: "choice", visual: "se-decay", title: "The √n Noise Barrier",
    promptMd: "Each independent trade has standard deviation $\\sigma = \\$100$. To shrink the standard error of your **average** return $\\bar{X}_n$ down to **$\\$25$** (one quarter as noisy), how many independent trades $n$ do you need?",
    choices: [
      { id: "a", label: "n = 4 trades (linear scaling)", correct: false },
      { id: "b", label: "n = 8 trades", correct: false },
      { id: "c", label: "n = 16 trades (4²)", correct: true },
      { id: "d", label: "n = 64 trades", correct: false },
    ],
    explanation: "Standard error drops as $\\text{SE} = \\frac{\\sigma}{\\sqrt{n}}$. Solving $\\frac{100}{\\sqrt{n}} = 25$ gives $\\sqrt{n} = 4 \\implies n = 16$. Cutting noise by $k\\times$ always costs $k^2\\times$ more samples.",
  },
  {
    mode: "choice", visual: "sum-vs-mean", title: "Sum vs. Average Volatility",
    promptMd: "You roll $n = 25$ independent fair dice (each with std dev $\\sigma$). Compared to a single die, how large is the standard deviation of the **total sum** $S_{25} = \\sum_{i=1}^{25} X_i$?",
    choices: [
      { id: "a", label: "5× larger (√25 · σ)", correct: true },
      { id: "b", label: "25× larger (25 · σ)", correct: false },
      { id: "c", label: "5× smaller (σ / √25)", correct: false },
      { id: "d", label: "Unchanged (σ)", correct: false },
    ],
    explanation: "Variances of independent variables add: $\\text{Var}(S_{25}) = 25\\sigma^2$, so $\\text{SD}(S_{25}) = \\sqrt{25}\\,\\sigma = 5\\sigma$. Averages shrink by $\\frac{1}{\\sqrt{n}}$, while sums grow by $\\sqrt{n}$.",
  },
  {
    mode: "slider", visual: "poisson-zero", title: "Poisson Quiet Hour",
    slider: { min: 0, max: 60, step: 1, init: 30, exact: 13.5, tol: 3, unit: "%" },
    promptMd: "Server errors arrive as a Poisson process at mean rate **$\\lambda = 2$** per hour. Estimate the probability (in %) of observing **zero errors** ($X = 0$) during the next hour.",
    explanation: "For $X \\sim \\text{Pois}(\\lambda)$, $P(X = 0) = e^{-\\lambda}$. With $\\lambda = 2$, $P(X = 0) = e^{-2} \\approx 0.1353 = 13.5\\%$.",
  },
  {
    mode: "choice", visual: "normal-tail", title: "One-Sided +2 SE Tail",
    promptMd: "By the CLT, an average of $n = 100$ readings follows $\\bar{X} \\approx \\mathcal{N}(\\mu = 50,\\, \\text{SE} = 2)$. What is the approximate probability that $\\bar{X}$ exceeds **$54$** (more than $+2\\,\\text{SE}$ above $\\mu$)?",
    choices: [
      { id: "a", label: "~2.3% (single upper tail beyond +2 SE)", correct: true },
      { id: "b", label: "~5.0% (both tails combined)", correct: false },
      { id: "c", label: "~16.0% (beyond +1 SE)", correct: false },
      { id: "d", label: "~32.0% (outside ±1 SE)", correct: false },
    ],
    explanation: "$z = \\frac{54 - 50}{2} = +2.0$. Roughly $95.4\\%$ of normal mass sits inside $[-2, +2]$, leaving $4.6\\%$ split evenly across both tails — so the upper tail alone is $P(Z > 2) \\approx 2.3\\%$.",
  },
  {
    mode: "slider", visual: "clt-band", title: "100-Flip CLT Corridor",
    slider: { min: 10, max: 99, step: 1, init: 50, exact: 68.3, tol: 4, unit: "%" },
    promptMd: "A fair coin wager pays $+\\$1$ or $-\\$1$ equally ($\\mu = 0,\\, \\sigma = 1$). Over $n = 100$ plays, the total gain $S_{100} \\approx \\mathcal{N}(0, 10^2)$. Estimate the probability (in %) that $S_{100}$ finishes inside **$[-\\$10, +\\$10]$**.",
    explanation: "Since $\\text{SD}(S_{100}) = \\sqrt{100}\\cdot 1 = \\$10$, the window $[-\\$10, +\\$10]$ is exact $[-1\\sigma, +1\\sigma]$, capturing $\\Phi(1) - \\Phi(-1) \\approx 68.3\\%$ of outcomes.",
  },
];

const TAP = { minHeight: 44 };
const VP_BASE = { width: 520, height: 164, padL: 42, padR: 22, padT: 22, padB: 26 };

function normalPdf(x: number, mu: number, sd: number): number {
  const z = (x - mu) / sd;
  return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
}

function areaPoly(fn: (x: number) => number, a: number, b: number, vp: PlotViewport): string {
  const { toX, toY } = makeProjector(vp);
  const pts: string[] = [`M${toX(a).toFixed(1)},${toY(0).toFixed(1)}`];
  for (let i = 0; i <= 70; i++) {
    const x = a + ((b - a) * i) / 70;
    pts.push(`L${toX(x).toFixed(1)},${toY(fn(x)).toFixed(1)}`);
  }
  pts.push(`L${toX(b).toFixed(1)},${toY(0).toFixed(1)} Z`);
  return pts.join(" ");
}

function RoundStageSvg({ round, guess, submitted }: { round: GamblerRound; guess: number; submitted: { correct: boolean } | null }) {
  if (round.visual === "ev-balance") {
    const vp: PlotViewport = { ...VP_BASE, xMin: 0, xMax: 16, yMin: 0, yMax: 0.9 };
    const { toX, toY } = makeProjector(vp);
    const gx = toX(guess);
    const ex = toX(5);
    const baseY = toY(0);
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 164" role="img" aria-label="Expected value probability mass balance diagram">
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={baseY} y2={baseY} stroke="var(--border)" strokeWidth={1.4} />
        {[{ x: 2, p: 0.75, lbl: "$2 (3/4)" }, { x: 14, p: 0.25, lbl: "$14 (1/4)" }].map((b) => (
          <g key={b.x}>
            <rect x={toX(b.x) - 16} y={toY(b.p)} width={32} height={baseY - toY(b.p)} rx={0} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" strokeWidth={1.3} />
            <text x={toX(b.x)} y={toY(b.p) - 6} textAnchor="middle" fill="var(--foreground)" fontSize="11" fontFamily="var(--font-mono)">{b.lbl}</text>
          </g>
        ))}
        <polygon points={`${gx},${baseY + 2} ${gx - 8},${baseY + 16} ${gx + 8},${baseY + 16}`} fill={submitted ? (submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)") : "var(--cb-teal)"} />
        <text x={gx} y={160} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">${guess.toFixed(1)}</text>
        {submitted && (
          <>
            <line x1={ex} x2={ex} y1={vp.padT} y2={baseY} stroke="var(--cb-sage)" strokeWidth={1.6} strokeDasharray="4 3" />
            <text x={ex + 6} y={vp.padT + 10} fill="var(--cb-sage)" fontSize="11" fontWeight={600}>E[X] = $5.00</text>
          </>
        )}
      </svg>
    );
  }

  if (round.visual === "se-decay") {
    const vp: PlotViewport = { ...VP_BASE, xMin: 1, xMax: 24, yMin: 0, yMax: 110 };
    const { toX, toY } = makeProjector(vp);
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 164" role="img" aria-label="Standard error decay curve 100 over square root of n">
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(0)} y2={toY(0)} stroke="var(--border)" strokeWidth={1.2} />
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(25)} y2={toY(25)} stroke="var(--cb-amber)" strokeWidth={1.3} strokeDasharray="5 4" />
        <text x={vp.width - vp.padR} y={toY(25) - 6} textAnchor="end" fill="var(--cb-amber)" fontSize="11">Target SE = $25</text>
        <path d={sampleCurvePath((n) => 100 / Math.sqrt(Math.max(1, n)), vp)} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
        <text x={vp.padL + 6} y={vp.padT + 4} fill="var(--muted-foreground)" fontSize="11">SE(n) = $100 / √n</text>
        {[1, 4, 8, 16, 24].map((t) => (
          <text key={t} x={toX(t)} y={156} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">n={t}</text>
        ))}
        {submitted && (
          <>
            <line x1={toX(16)} x2={toX(16)} y1={toY(25)} y2={toY(0)} stroke="var(--cb-teal)" strokeWidth={1.4} strokeDasharray="3 3" />
            <circle cx={toX(16)} cy={toY(25)} r={5} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.5} />
          </>
        )}
      </svg>
    );
  }

  if (round.visual === "sum-vs-mean") {
    const vp: PlotViewport = { ...VP_BASE, xMin: 1, xMax: 25, yMin: 0, yMax: 5.8 };
    const { toX, toY } = makeProjector(vp);
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 164" role="img" aria-label="Scaling of sum standard deviation versus mean standard error">
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(0)} y2={toY(0)} stroke="var(--border)" strokeWidth={1.2} />
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(1)} y2={toY(1)} stroke="var(--border)" strokeWidth={1} strokeDasharray="3 3" />
        <path d={sampleCurvePath((n) => Math.sqrt(n), vp)} fill="none" stroke="var(--cb-teal)" strokeWidth={2.2} />
        <path d={sampleCurvePath((n) => 1 / Math.sqrt(n), vp)} fill="none" stroke="var(--cb-amber)" strokeWidth={1.8} strokeDasharray="5 3" />
        <text x={toX(25) - 6} y={toY(5) - 6} textAnchor="end" fill="var(--cb-teal)" fontSize="11" fontWeight={600}>SD(Sum) = √n · σ</text>
        <text x={toX(25) - 6} y={toY(0.2) - 8} textAnchor="end" fill="var(--cb-amber)" fontSize="11">SD(Mean) = σ / √n</text>
        {[1, 5, 10, 16, 25].map((t) => (
          <text key={t} x={toX(t)} y={156} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">n={t}</text>
        ))}
        {submitted && <circle cx={toX(25)} cy={toY(5)} r={5} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.5} />}
      </svg>
    );
  }

  if (round.visual === "poisson-zero") {
    const vp: PlotViewport = { ...VP_BASE, xMin: -0.6, xMax: 7.6, yMin: 0, yMax: 0.65 };
    const { toX, toY } = makeProjector(vp);
    const probs = [Math.exp(-2)];
    for (let k = 1; k <= 7; k++) probs.push((probs[k - 1] * 2) / k);
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 164" role="img" aria-label="Poisson lambda equals 2 PMF bars">
        <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(0)} y2={toY(0)} stroke="var(--border)" strokeWidth={1.2} />
        {probs.map((p, k) => {
          const isZero = k === 0;
          const y = toY(isZero && !submitted ? guess / 100 : p);
          return (
            <g key={k}>
              <rect
                x={toX(k) - 14} y={y} width={28} height={Math.max(1, toY(0) - y)} rx={0}
                fill={isZero ? "var(--cb-teal-soft)" : "color-mix(in oklab, var(--foreground) 10%, transparent)"}
                stroke={isZero ? "var(--cb-teal)" : "var(--border)"}
                strokeDasharray={isZero && !submitted ? "4 3" : undefined}
                strokeWidth={isZero ? 1.5 : 1}
              />
              <text x={toX(k)} y={156} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">k={k}</text>
            </g>
          );
        })}
        <text x={vp.width - vp.padR} y={vp.padT + 4} textAnchor="end" fill="var(--cb-teal)" fontSize="11" fontFamily="var(--font-mono)">
          {submitted ? "Exact P(X=0) = e⁻² = 13.5%" : `Your P(X=0) = ${guess}%`}
        </text>
      </svg>
    );
  }

  const isTail = round.visual === "normal-tail";
  const mu = isTail ? 50 : 0;
  const sd = isTail ? 2 : 10;
  const xMin = isTail ? 43 : -32;
  const xMax = isTail ? 57 : 32;
  const vp: PlotViewport = { ...VP_BASE, xMin, xMax, yMin: 0, yMax: normalPdf(mu, mu, sd) * 1.24 };
  const { toX, toY } = makeProjector(vp);
  const fn = (x: number) => normalPdf(x, mu, sd);
  const ticks = isTail ? [44, 46, 48, 50, 52, 54, 56] : [-30, -20, -10, 0, 10, 20, 30];

  return (
    <svg className="cb-game-svg" viewBox="0 0 520 164" role="img" aria-label={isTail ? "Normal upper tail beyond plus 2 SE" : "Normal central 1 sigma interval"}>
      <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(0)} y2={toY(0)} stroke="var(--border)" strokeWidth={1.2} />
      <path d={areaPoly(fn, isTail ? 54 : -10, isTail ? xMax : 10, vp)} fill="var(--cb-teal)" fillOpacity={0.34} />
      <path d={sampleCurvePath(fn, vp)} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
      <line x1={toX(mu)} x2={toX(mu)} y1={vp.padT} y2={toY(0)} stroke="var(--border)" strokeWidth={1} strokeDasharray="3 3" />
      {ticks.map((t) => (
        <text key={t} x={toX(t)} y={156} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">{t}</text>
      ))}
      <text x={vp.width - vp.padR} y={vp.padT + 4} textAnchor="end" fill="var(--cb-teal)" fontSize="11" fontWeight={600}>
        {isTail ? (submitted ? "P(X̄ > 54) ≈ 2.3%" : "Shaded: X̄ > 54 (+2 SE)") : (submitted ? "Exact: 68.3% (±1σ)" : `Your guess: ${guess}%`)}
      </text>
    </svg>
  );
}

export function ProbCltGamblerGame({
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
  const [streak, setStreak] = useState(0);
  const [guess, setGuess] = useState(ROUNDS[0].slider?.init ?? 50);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const sl = round.slider;

  useEffect(() => {
    setGuess(round.slider?.init ?? 50);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx, round]);

  const recordAnswer = (ok: boolean) => {
    setSubmitted({ correct: ok });
    setScore((s) => (ok ? s + 1 : s));
    setStreak((st) => (ok ? st + 1 : 0));
  };

  const submitSlider = () => {
    if (sl && !submitted) recordAnswer(Math.abs(guess - sl.exact) <= sl.tol + 1e-9);
  };

  const submitChoice = (ch: ChoiceOpt) => {
    if (submitted) return;
    setPickedId(ch.id);
    recordAnswer(ch.correct);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0);
    setGuess(ROUNDS[0].slider?.init ?? 50);
    setPickedId(null); setSubmitted(null); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Probability Mini-Game · CLT Gambler</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest} onRestart={handleRestart}
          summary="You mastered expected value, √n variance scaling, Poisson quiet-window odds, and CLT normal tail bounds."
        />
      ) : (
        <>
          <div className="cb-game-stage"><RoundStageSvg round={round} guess={guess} submitted={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          {sl ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess <= sl.min} aria-label="Decrease estimate" onClick={() => setGuess((v) => Math.max(sl.min, Number((v - sl.step).toFixed(2))))}>−</button>
                <input type="range" className="cb-game-slider" style={TAP} min={sl.min} max={sl.max} step={sl.step} value={guess} disabled={Boolean(submitted)} aria-label="Numerical probability estimate" onChange={(e) => setGuess(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess >= sl.max} aria-label="Increase estimate" onClick={() => setGuess((v) => Math.min(sl.max, Number((v + sl.step).toFixed(2))))}>+</button>
                <span className="cb-game-readout">{sl.prefix ?? ""}{sl.step < 1 ? guess.toFixed(1) : guess}{sl.unit}</span>
              </div>
              {!submitted && (
                <div>
                  <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={submitSlider}>
                    Lock Answer (±{sl.prefix ?? ""}{sl.tol}{sl.unit} tolerance)
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Probability puzzle choices">
              {(round.choices ?? []).map((ch, idx) => {
                const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
                return (
                  <button key={ch.id} type="button" className="cb-ex-option" data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                    <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                    <span className="cb-ex-option-body">{ch.label}</span>
                    {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                    {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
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
