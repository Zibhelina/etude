import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface BayesChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface BayesRound {
  mode: "slider" | "choice";
  title: string;
  hLabel: string;
  promptMd: string;
  prior: number;
  sens: number;
  fpr: number;
  exactPct: number;
  tolerance?: number;
  choices?: BayesChoice[];
  explanation: string;
}

const ROUNDS: BayesRound[] = [
  {
    mode: "slider", title: "Rare Disease Screening", hLabel: "Disease",
    prior: 0.01, sens: 0.99, fpr: 0.05, exactPct: 16.7, tolerance: 4,
    promptMd: "A rare condition affects **$1\\%$** of people. A test has **$99\\%$** sensitivity and a **$5\\%$** false-positive rate. Given a positive test, estimate $P(\\text{Disease} \\mid +)$.",
    explanation: "Out of $10{,}000$ people, $99$ are true positives ($1\\% \\times 99\\%$) while $495$ are false positives ($99\\% \\times 5\\%$). So $P(D \\mid +) = \\frac{99}{99+495} = \\frac{1}{6} \\approx 16.7\\%$.",
  },
  {
    mode: "choice", title: "Security Sensor Alarm", hLabel: "Intrusion",
    prior: 0.005, sens: 0.98, fpr: 0.02, exactPct: 19.8,
    promptMd: "True intrusions occur on **$0.5\\%$** of nights ($1$ in $200$). The sensor catches **$98\\%$** of intrusions and false-alarms on **$2\\%$** of quiet nights. The alarm fires — pick the closest $P(\\text{Intrusion} \\mid \\text{Alarm})$.",
    choices: [
      { id: "a", label: "~20% (about 1 : 4 odds)", correct: true },
      { id: "b", label: "~50% (1 : 1 even odds)", correct: false },
      { id: "c", label: "~80% (4 : 1 odds)", correct: false },
      { id: "d", label: "~98% (sensor sensitivity)", correct: false },
    ],
    explanation: "$\\text{TP} = 0.005 \\times 0.98 = 0.0049$ while $\\text{FP} = 0.995 \\times 0.02 = 0.0199$, giving $P(I \\mid \\text{Alarm}) = \\frac{0.0049}{0.0248} \\approx 19.8\\%$ (roughly $1$ true alarm per $4$ false alarms).",
  },
  {
    mode: "slider", title: "Two-Urn Draw", hLabel: "Urn A",
    prior: 0.5, sens: 0.8, fpr: 0.2, exactPct: 80.0, tolerance: 4,
    promptMd: "You pick Urn A or Urn B at random (**$50\\%$** each). Urn A holds $4$ teal and $1$ blank ball (**$80\\%$**); Urn B holds $1$ teal and $4$ blank (**$20\\%$**). You draw one teal ball — estimate $P(\\text{Urn A} \\mid \\text{Teal})$.",
    explanation: "With equal $50\\%$ priors, the posterior follows the $4:1$ likelihood ratio directly: $P(A \\mid \\text{Teal}) = \\frac{0.5(0.8)}{0.5(0.8) + 0.5(0.2)} = \\frac{0.4}{0.5} = 80.0\\%$.",
  },
  {
    mode: "choice", title: "Monty Hall Reveal", hLabel: "Door 2 (Switch)",
    prior: 0.5, sens: 1.0, fpr: 0.5, exactPct: 66.7,
    promptMd: "You pick Door $1$ (each door starts at $\\frac{1}{3}$). Knowing where the car is, the host opens Door $3$ to reveal a goat. Between the two surviving doors, what is the exact posterior $P(\\text{Car at Door 2} \\mid \\text{Host opens 3})$?",
    choices: [
      { id: "a", label: "33.3% (1 : 2 odds)", correct: false },
      { id: "b", label: "50.0% (1 : 1 even odds)", correct: false },
      { id: "c", label: "66.7% (2 : 1 odds)", correct: true },
      { id: "d", label: "75.0% (3 : 1 odds)", correct: false },
    ],
    explanation: "If the car is behind Door $2$, the host *must* open Door $3$ ($P = 1$). If behind Door $1$, the host picks Door $3$ only half the time ($P = \\frac{1}{2}$). By Bayes' rule, $P(D_2 \\mid E_3) = \\frac{1/3}{1/3 + 1/6} = \\frac{2}{3} \\approx 66.7\\%$.",
  },
  {
    mode: "slider", title: "Sequential Two-Test Update", hLabel: "Disease",
    prior: 1 / 6, sens: 0.99, fpr: 0.05, exactPct: 79.8, tolerance: 5,
    promptMd: "Back to Round 1 ($1\\%$ prevalence, $99\\%$ sensitivity, $5\\%$ FPR). After the first positive test raised your prior to **$16.7\\%$**, a **2nd independent test** is also positive. Estimate $P(\\text{Disease} \\mid +_1, +_2)$.",
    explanation: "Yesterday's posterior ($1/6$) becomes today's prior: $P(D \\mid +_1,+_2) = \\frac{(1/6)(0.99)}{(1/6)(0.99) + (5/6)(0.05)} = \\frac{0.99}{1.24} \\approx 79.8\\%$. Two independent tests multiply the odds by $(99/5)^2 \\approx 392\\times$.",
  },
  {
    mode: "choice", title: "Bayesian Spam Filter", hLabel: "Spam",
    prior: 0.2, sens: 0.4, fpr: 0.02, exactPct: 83.3,
    promptMd: "**$20\\%$** of emails are spam. The word *\"lottery\"* appears in **$40\\%$** of spam emails but only **$2\\%$** of legitimate emails. An email contains *\"lottery\"* — what is $P(\\text{Spam} \\mid \\text{Word})$?",
    choices: [
      { id: "a", label: "40.0% (2 : 3 odds)", correct: false },
      { id: "b", label: "66.7% (2 : 1 odds)", correct: false },
      { id: "c", label: "83.3% (5 : 1 odds)", correct: true },
      { id: "d", label: "95.0% (19 : 1 odds)", correct: false },
    ],
    explanation: "$\\text{TP} = 0.20 \\times 0.40 = 0.080$ and $\\text{FP} = 0.80 \\times 0.02 = 0.016$. Thus $P(\\text{Spam} \\mid W) = \\frac{0.080}{0.080 + 0.016} = \\frac{5}{6} \\approx 83.3\\%$ ($5:1$ odds).",
  },
];

const TAP = { minHeight: 44 };

export function ProbBayesDetectiveGame({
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
  const [guess, setGuess] = useState(50);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    setGuess(50);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx]);

  const recordAnswer = (isCorrect: boolean) => {
    setSubmitted({ correct: isCorrect });
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  };

  const submitSlider = () => {
    if (round.mode !== "slider" || submitted) return;
    recordAnswer(Math.abs(guess - round.exactPct) <= (round.tolerance ?? 4) + 1e-9);
  };

  const submitChoice = (choice: BayesChoice) => {
    if (round.mode !== "choice" || submitted) return;
    setPickedId(choice.id);
    recordAnswer(choice.correct);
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
    setGuess(50);
    setPickedId(null);
    setSubmitted(null);
    setDone(false);
  };

  const sqX = 24;
  const sqY = 24;
  const sqS = 132;
  const wH = Math.max(3, Math.min(sqS - 3, round.prior * sqS));
  const wHc = sqS - wH;
  const hTP = Math.max(2, round.sens * sqS);
  const hFP = Math.max(2, round.fpr * sqS);
  const tpArea = round.prior * round.sens;
  const fpArea = (1 - round.prior) * round.fpr;
  const barX = 188;
  const barW = 308;

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Probability Mini-Game · Bayes Detective</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && (
            <div className="cb-subtitle">
              <Markdown className="cb-md cb-md-inline">{subtitle}</Markdown>
            </div>
          )}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && (
            <span className="cb-pill cb-pill-teal cb-tabular">
              <Flame size={12} aria-hidden />
              <span>{streak} streak</span>
            </span>
          )}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You navigated base-rate traps, Monty Hall updates, and sequential tests using exact Bayesian area proofs."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 520 176" role="img" aria-label={`Bayesian area diagram for ${round.title}`}>
              <text x={sqX} y={15} fill="var(--cb-teal)" fontSize="11" fontWeight={600}>
                H: {(round.prior * 100).toFixed(1)}%
              </text>
              <text x={sqX + sqS} y={15} textAnchor="end" fill="var(--muted-foreground)" fontSize="11">
                Hᶜ: {((1 - round.prior) * 100).toFixed(1)}%
              </text>

              <rect x={sqX} y={sqY} width={sqS} height={sqS} rx={0} fill="transparent" stroke="var(--border)" strokeWidth={1.2} />
              <rect
                x={sqX} y={sqY} width={wH} height={hTP} rx={0}
                fill={submitted ? "var(--cb-teal-soft)" : "color-mix(in oklab, var(--foreground) 8%, transparent)"}
                stroke={submitted ? "var(--cb-teal)" : "var(--muted-foreground)"}
                strokeWidth={1.2}
              />
              <rect
                x={sqX + wH} y={sqY} width={wHc} height={hFP} rx={0}
                fill={submitted ? "var(--cb-amber-soft)" : "color-mix(in oklab, var(--foreground) 5%, transparent)"}
                stroke={submitted ? "var(--cb-amber)" : "var(--muted-foreground)"}
                strokeDasharray={submitted ? undefined : "3 3"}
                strokeWidth={1.2}
              />
              <line x1={sqX + wH} x2={sqX + wH} y1={sqY} y2={sqY + sqS} stroke="var(--foreground)" strokeWidth={1.2} />
              <text x={sqX + sqS / 2} y={sqY + sqS + 14} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5">
                {submitted ? "Area Proof (TP vs FP)" : "Unit Square Blueprint"}
              </text>

              <text x={barX} y={32} fill="var(--foreground)" fontSize="12" fontWeight={600}>
                Case {roundIdx + 1}: {round.title}
              </text>
              <text x={barX} y={52} fill="var(--muted-foreground)" fontSize="11" fontFamily="var(--font-mono)">
                H={round.hLabel} · Sens={(round.sens * 100).toFixed(0)}% · FPR={(round.fpr * 100).toFixed(1)}%
              </text>

              <text x={barX} y={84} fill="var(--muted-foreground)" fontSize="11">
                {submitted ? "Exact Posterior P(H | E)" : round.mode === "slider" ? "Your Posterior Estimate P(H | E)" : "Posterior Share P(H | E)"}
              </text>
              <text x={barX + barW} y={84} textAnchor="end" fill={submitted ? "var(--cb-teal)" : "var(--foreground)"} fontSize="12" fontWeight={600} fontFamily="var(--font-mono)">
                {submitted ? `${round.exactPct.toFixed(1)}%` : round.mode === "slider" ? `${guess}%` : "? %"}
              </text>

              <rect x={barX} y={92} width={barW} height={22} rx={0} fill={submitted ? "var(--cb-amber-soft)" : "var(--muted)"} stroke={submitted ? "var(--cb-amber)" : "var(--border)"} strokeWidth={1} />
              <rect x={barX} y={92} width={submitted ? (round.exactPct / 100) * barW : round.mode === "slider" ? (guess / 100) * barW : 0} height={22} rx={0} fill={submitted ? "var(--cb-teal)" : "color-mix(in oklab, var(--cb-teal) 55%, transparent)"} />

              {submitted && round.mode === "slider" && (
                <>
                  <line x1={barX + (guess / 100) * barW} x2={barX + (guess / 100) * barW} y1={88} y2={118} stroke={submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)"} strokeWidth={2} />
                  <text x={Math.min(barX + barW - 26, Math.max(barX + 26, barX + (guess / 100) * barW))} y={131} textAnchor="middle" fill={submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)"} fontSize="10.5" fontFamily="var(--font-mono)">
                    You: {guess}%
                  </text>
                </>
              )}

              {submitted && (
                <text x={barX} y={154} fill="var(--muted-foreground)" fontSize="11" fontFamily="var(--font-mono)">
                  TP = {(tpArea * 100).toFixed(2)}%   ·   FP = {(fpArea * 100).toFixed(2)}%
                </text>
              )}
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">{round.promptMd}</Markdown>
          </div>

          {round.mode === "slider" ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess <= 1} aria-label="Decrease posterior estimate" onClick={() => setGuess((v) => Math.max(1, v - 1))}>−</button>
                <input type="range" className="cb-game-slider" style={TAP} min={1} max={99} step={1} value={guess} disabled={Boolean(submitted)} aria-label="Posterior probability estimate percent" onChange={(e) => setGuess(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess >= 99} aria-label="Increase posterior estimate" onClick={() => setGuess((v) => Math.min(99, v + 1))}>+</button>
                <span className="cb-game-readout">{guess}%</span>
              </div>
              {!submitted && (
                <div>
                  <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={submitSlider}>
                    Lock Belief (±{round.tolerance ?? 4}% tolerance)
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Posterior odds choices">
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Case"}</span>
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
