import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type RegimeVisual = "genomics" | "fraud" | "churn" | "survival" | "sensors" | "segments";
interface MatchChoice { id: string; label: string; correct: boolean }
interface RegimeSpec {
  id: string; visual: RegimeVisual; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  bars: Array<{ label: string; pct: number; tone: "teal" | "amber" | "rose" }>;
  promptMd: string; choices: MatchChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const REGIMES: RegimeSpec[] = [
  {
    id: "genomics", visual: "genomics", title: "Regime #1 · High-Dimensional Genomics (p ≫ n)",
    pills: [{ text: "n = 140 patients", tone: "warn" }, { text: "p = 18,400 genes", tone: "warn" }, { text: "Continuous · Sparse Signal", tone: "teal" }],
    bars: [{ label: "p / n Ratio", pct: 98, tone: "rose" }, { label: "True Sparsity", pct: 90, tone: "teal" }, { label: "Sample Size", pct: 16, tone: "amber" }, { label: "Interpretability", pct: 84, tone: "teal" }],
    promptMd: "Predict continuous drug response from $p = 18{,}400$ gene expressions across only $n = 140$ patients, expecting $\\sim 25$ active driver genes. Pick the statistically sound pipeline:",
    choices: [
      { id: "a", label: "Unregularized OLS linear regression on all 18,400 genes", correct: false },
      { id: "b", label: "Standardized Lasso / Elastic Net with nested cross-validation", correct: true },
      { id: "c", label: "K-Nearest Neighbors (K = 5) in raw 18,400-D Euclidean space", correct: false },
      { id: "d", label: "Unregularized 6-layer MLP trained for 300 epochs", correct: false },
    ],
    explanation: "When $p \\gg n$, $X^TX$ is singular (OLS has infinitely many zero-residual fits) and KNN dies in high dimensions. **Standardized Lasso / Elastic Net** (fit inside nested CV) yields a well-posed sparse model that isolates the $\\sim 25$ biomarker genes.",
  },
  {
    id: "fraud", visual: "fraud", title: "Regime #2 · 0.2% Rare Payment Fraud",
    pills: [{ text: "n = 450,000 txns", tone: "teal" }, { text: "p = 42 tabular" }, { text: "0.2% Fraud · 20× FN Cost", tone: "warn" }],
    bars: [{ label: "Class Imbalance", pct: 98, tone: "rose" }, { label: "Sample Size", pct: 92, tone: "teal" }, { label: "Nonlinearity", pct: 82, tone: "amber" }, { label: "Cost Asymmetry", pct: 90, tone: "rose" }],
    promptMd: "Flag fraudulent card authorizations (`0.2%` prevalence, $450\\text{k}$ tabular rows, nonlinear velocity interactions, missed fraud costs **$20\\times$** a manual review). Choose the optimal pipeline:",
    choices: [
      { id: "a", label: "Gradient Boosted Trees tuned on PR-AUC with a cost-optimal threshold τ", correct: true },
      { id: "b", label: "Logistic Regression maximizing raw test accuracy at fixed τ = 0.50", correct: false },
      { id: "c", label: "RBF-Kernel SVM solving the full 450,000 × 450,000 Gram matrix", correct: false },
      { id: "d", label: "Unsupervised K-Means (K = 2) on raw transaction amounts", correct: false },
    ],
    explanation: "**Gradient Boosted Trees** capture tabular interactions and scale cleanly to $450\\text{k}$ rows (unlike $O(n^3)$ kernel SVMs), while **PR-AUC + cost-sensitive thresholding** avoids the $99.8\\%$ accuracy trap and reflects the $20\\times$ miss penalty.",
  },
  {
    id: "churn", visual: "churn", title: "Regime #3 · Nonlinear Tabular Customer Churn",
    pills: [{ text: "n = 85,000 accounts", tone: "teal" }, { text: "p = 36 mixed + missing" }, { text: "28% Churn · Interactions", tone: "teal" }],
    bars: [{ label: "Sample Size", pct: 78, tone: "teal" }, { label: "Interactions", pct: 88, tone: "amber" }, { label: "Mixed Scales", pct: 85, tone: "amber" }, { label: "Missing Values", pct: 64, tone: "rose" }],
    promptMd: "Predict $28\\%$ subscription churn across $85{,}000$ accounts with mixed numeric/categorical fields, missing entries, and nonlinear tenure-by-usage threshold cliffs. Choose the strongest pipeline:",
    choices: [
      { id: "a", label: "Linear Discriminant Analysis (LDA) assuming equal Gaussian covariances", correct: false },
      { id: "b", label: "Global degree-12 multivariate polynomial regression", correct: false },
      { id: "c", label: "Gradient Boosted Trees (or Random Forest) with CV early stopping & calibration", correct: true },
      { id: "d", label: "Principal Component Analysis (PCA) alone without a target model", correct: false },
    ],
    explanation: "Tree ensembles (**GBDT / Random Forest**) are invariant to monotone feature scales, naturally model sharp threshold interactions and missingness, and curb variance via CV early stopping — beating rigid LDA or high-degree polynomials.",
  },
  {
    id: "survival", visual: "survival", title: "Regime #4 · Right-Censored Clinical Survival Trial",
    pills: [{ text: "n = 620 patients" }, { text: "38% Right-Censored", tone: "warn" }, { text: "Target: Time-to-Relapse", tone: "teal" }],
    bars: [{ label: "Censoring Rate", pct: 84, tone: "rose" }, { label: "Time Structure", pct: 95, tone: "teal" }, { label: "Covariate Effect", pct: 78, tone: "teal" }, { label: "Sample Size", pct: 40, tone: "amber" }],
    promptMd: "Estimate relapse-free survival curves and treatment hazard ratios for $620$ oncology patients when **$38\\%$ are still relapse-free or lost to follow-up** when the trial closes:",
    choices: [
      { id: "a", label: "Delete all 38% censored patients and fit OLS regression on relapse time", correct: false },
      { id: "b", label: "Treat censoring as relapse = 0 in binary classification ignoring follow-up duration", correct: false },
      { id: "c", label: "Kaplan–Meier survival curves + Log-Rank test & Cox Proportional Hazards model", correct: true },
      { id: "d", label: "Hierarchical single-linkage clustering on baseline blood counts", correct: false },
    ],
    explanation: "Dropping censored patients biases survival sharply downward because the healthiest patients survive past study close! **Kaplan–Meier** and **Cox PH** include every patient's observed event-free time inside the partial likelihood without bias.",
  },
  {
    id: "sensors", visual: "sensors", title: "Regime #5 · Highly Correlated Industrial Sensors",
    pills: [{ text: "n = 2,400 batches" }, { text: "p = 120 spectral bands" }, { text: "Adjacent r > 0.95 · Dense", tone: "warn" }],
    bars: [{ label: "Collinearity r", pct: 96, tone: "rose" }, { label: "Dense Signal", pct: 88, tone: "teal" }, { label: "Smooth Linear", pct: 82, tone: "teal" }, { label: "Noise Level", pct: 46, tone: "amber" }],
    promptMd: "Predict chemical purity from $120$ overlapping near-infrared spectrometer bands ($r > 0.95$ across neighboring channels) where the entire smooth spectrum contributes linearly:",
    choices: [
      { id: "a", label: "Standardized Ridge Regression or Partial Least Squares (PLS / PCR)", correct: true },
      { id: "b", label: "Unregularized OLS so every wavelength keeps an unbiased slope", correct: false },
      { id: "c", label: "Gaussian Naive Bayes assuming conditional independence across bands", correct: false },
      { id: "d", label: "Single depth-2 decision stump on one wavelength", correct: false },
    ],
    explanation: "When $120$ dense predictors have $r > 0.95$, OLS variances explode via massive VIF and Naive Bayes violates independence badly. **Standardized Ridge** or **PLS/PCR** shares weight evenly across correlated bands, slashing variance cleanly.",
  },
  {
    id: "segments", visual: "segments", title: "Regime #6 · Unlabeled Customer Segments",
    pills: [{ text: "n = 12,000 shoppers", tone: "teal" }, { text: "p = 18 skewed metrics", tone: "warn" }, { text: "No Target Label Y", tone: "warn" }],
    bars: [{ label: "Unsupervised", pct: 100, tone: "rose" }, { label: "Feature Skew", pct: 86, tone: "amber" }, { label: "Unit Mismatch", pct: 90, tone: "amber" }, { label: "Sample Size", pct: 66, tone: "teal" }],
    promptMd: "Discover $4$–$6$ actionable shopper personas from $18$ heavily right-skewed spend, frequency, and recency metrics with **zero outcome labels $Y$**. Choose the right pipeline:",
    choices: [
      { id: "a", label: "Train a supervised Random Forest classifier with 5-fold cross-validation", correct: false },
      { id: "b", label: "Run K-Means directly on raw unscaled dollar totals and visit counts", correct: false },
      { id: "c", label: "Log-transform & standardize features → PCA inspection + multi-start K-Means (elbow/silhouette)", correct: true },
      { id: "d", label: "Apply Benjamini–Hochberg FDR correction across the 18 columns", correct: false },
    ],
    explanation: "Without labels $Y$, supervised trees cannot train, and raw Euclidean K-Means gets hijacked by dollar-scale whales. **Log-transforming & standardizing** equalizes variance so **PCA + multi-start K-Means** (validated via silhouette/elbow) finds real segments.",
  },
];

const toneColor = (t: "teal" | "amber" | "rose") => (t === "teal" ? "var(--cb-teal)" : t === "amber" ? "var(--cb-amber)" : "var(--cb-rose)");

function RegimeSchematic({ kind }: { kind: RegimeVisual }) {
  if (kind === "genomics") {
    return (
      <g>
        <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Design Matrix Shape (X)</text>
        <rect x={304} y={54} width={212} height={32} rx={3} fill="color-mix(in oklab, var(--cb-rose) 16%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.4} />
        <text x={410} y={74} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>140 × 18,400 (Ultra-Wide)</text>
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={306 + i * 21} y={102} width={16} height={i === 2 || i === 7 ? 38 : 10} rx={2} fill={i === 2 || i === 7 ? "var(--cb-teal)" : "color-mix(in oklab, var(--foreground) 14%, var(--card))"} />
        ))}
        <text x={304} y={158} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Only ~25 sparse genes drive Y; XᵀX singular</text>
      </g>
    );
  }
  if (kind === "fraud") {
    return (
      <g>
        <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Base Rate &amp; Cost Skew</text>
        <rect x={304} y={52} width={206} height={22} rx={3} fill="color-mix(in oklab, var(--cb-teal) 26%, var(--card))" stroke="var(--cb-teal)" />
        <rect x={510} y={52} width={8} height={22} rx={1} fill="var(--cb-rose)" />
        <text x={304} y={90} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>99.8% Legit</text>
        <text x={518} y={90} textAnchor="end" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>0.2% Fraud</text>
        <rect x={304} y={106} width={100} height={46} rx={6} fill="var(--card)" stroke="var(--border)" />
        <text x={354} y={126} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>False Alarm</text>
        <text x={354} y={143} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>1× cost</text>
        <rect x={414} y={106} width={104} height={46} rx={6} fill="color-mix(in oklab, var(--cb-rose) 14%, var(--card))" stroke="var(--cb-rose)" />
        <text x={466} y={126} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 600 }}>Missed Fraud</text>
        <text x={466} y={143} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 12, fontWeight: 700 }}>20× cost!</text>
      </g>
    );
  }
  if (kind === "churn") {
    return (
      <g>
        <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Axis-Aligned Threshold Splits</text>
        <rect x={304} y={50} width={214} height={106} rx={5} fill="var(--card)" stroke="var(--border)" />
        <rect x={304} y={50} width={96} height={58} fill="color-mix(in oklab, var(--cb-rose) 16%, var(--card))" />
        <rect x={400} y={50} width={118} height={58} fill="color-mix(in oklab, var(--cb-teal) 14%, var(--card))" />
        <rect x={304} y={108} width={144} height={48} fill="color-mix(in oklab, var(--cb-teal) 14%, var(--card))" />
        <rect x={448} y={108} width={70} height={48} fill="color-mix(in oklab, var(--cb-amber) 18%, var(--card))" />
        <line x1={304} y1={108} x2={518} y2={108} stroke="var(--foreground)" strokeWidth={1.3} strokeDasharray="4 3" />
        <line x1={400} y1={50} x2={400} y2={108} stroke="var(--foreground)" strokeWidth={1.3} strokeDasharray="4 3" />
        <line x1={448} y1={108} x2={448} y2={156} stroke="var(--foreground)" strokeWidth={1.3} strokeDasharray="4 3" />
        <text x={352} y={83} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>High Churn</text>
        <text x={458} y={83} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Retained</text>
        <text x={376} y={136} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Retained</text>
        <text x={483} y={136} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 700 }}>At Risk</text>
      </g>
    );
  }
  if (kind === "survival") {
    const rows = [{ id: "Pt 1", len: 112, ev: true }, { id: "Pt 2", len: 164, ev: false }, { id: "Pt 3", len: 78, ev: true }, { id: "Pt 4", len: 164, ev: false }, { id: "Pt 5", len: 136, ev: false }];
    return (
      <g>
        <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Timelines (● Event · ○ Censored)</text>
        <line x1={506} y1={48} x2={506} y2={156} stroke="var(--cb-amber)" strokeWidth={1.3} strokeDasharray="3 3" />
        {rows.map((r, i) => (
          <g key={r.id}>
            <text x={304} y={64 + i * 21} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>{r.id}</text>
            <line x1={342} y1={60 + i * 21} x2={342 + r.len} y2={60 + i * 21} stroke={r.ev ? "var(--cb-rose)" : "var(--cb-teal)"} strokeWidth={2.2} />
            <circle cx={342 + r.len} cy={60 + i * 21} r={4.2} fill={r.ev ? "var(--cb-rose)" : "var(--card)"} stroke={r.ev ? "var(--card)" : "var(--cb-teal)"} strokeWidth={1.8} />
          </g>
        ))}
        <text x={506} y={168} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 9.5, fontWeight: 600 }}>Study Close</text>
      </g>
    );
  }
  if (kind === "sensors") {
    return (
      <g>
        <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Overlapping Spectral Bands (r &gt; 0.95)</text>
        {[0, 1, 2, 3, 4].map((k) => {
          const d = Array.from({ length: 28 }, (_, i) => {
            const u = i / 27;
            const y = 136 - 68 * Math.exp(-((u - (0.28 + k * 0.11)) ** 2) / 0.045) - 22 * Math.exp(-((u - 0.72) ** 2) / 0.05);
            return `${i === 0 ? "M" : "L"}${(306 + i * 7.8).toFixed(1)},${y.toFixed(1)}`;
          }).join(" ");
          return <path key={k} d={d} fill="none" stroke={k % 2 === 0 ? "var(--cb-teal)" : "var(--cb-amber)"} strokeWidth={1.8} opacity={0.85} />;
        })}
        <rect x={306} y={144} width={212} height={18} rx={3} fill="var(--card)" stroke="var(--cb-rose)" />
        <text x={412} y={156} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 700 }}>Dense Smooth Signal · VIF &gt; 100</text>
      </g>
    );
  }
  const clusters = [
    { cx: 348, cy: 84, rx: 32, ry: 22, tone: "var(--cb-teal)" },
    { cx: 468, cy: 78, rx: 34, ry: 22, tone: "var(--cb-amber)" },
    { cx: 368, cy: 138, rx: 36, ry: 20, tone: "var(--cb-sage)" },
    { cx: 472, cy: 136, rx: 32, ry: 20, tone: "var(--cb-rose)" },
  ];
  return (
    <g>
      <text x={304} y={38} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Unlabeled Feature Space (No Y)</text>
      {clusters.map((cl, i) => (
        <g key={i}>
          <ellipse cx={cl.cx} cy={cl.cy} rx={cl.rx} ry={cl.ry} fill="var(--card)" stroke={cl.tone} strokeWidth={1.4} strokeDasharray="4 3" />
          <circle cx={cl.cx - 10} cy={cl.cy - 4} r={2.8} fill={cl.tone} />
          <circle cx={cl.cx + 8} cy={cl.cy - 6} r={2.8} fill={cl.tone} />
          <circle cx={cl.cx - 4} cy={cl.cy + 7} r={2.8} fill={cl.tone} />
          <circle cx={cl.cx + 12} cy={cl.cy + 5} r={2.8} fill={cl.tone} />
          <text x={cl.cx} y={cl.cy + 4} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10, fontWeight: 700 }}>?</text>
        </g>
      ))}
    </g>
  );
}

export function SlModelMatchmakerGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const cur = REGIMES[roundIdx];
  const maxScore = REGIMES.length;

  const submitChoice = (ch: MatchChoice) => {
    if (submitted) return;
    setPickedId(ch.id);
    setSubmitted({ correct: ch.correct });
    setScore((s) => (ch.correct ? s + 1 : s));
    setStreak((st) => (ch.correct ? st + 1 : 0));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
      setPickedId(null);
      setSubmitted(null);
    }
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Statistical Learning Mini-Game · Pipeline Architecture</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Regime {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You matched p ≫ n genomics, rare payment fraud, nonlinear tabular churn, right-censored survival trials, collinear spectral sensors, and unlabeled customer segments to their optimal pipelines."
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setSubmitted(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{cur.title}</span>
            {cur.pills.map((p) => (
              <span key={p.text} className={`cb-pill cb-tabular ${p.tone === "teal" ? "cb-pill-teal" : p.tone === "warn" ? "cb-pill-warn" : ""}`}>{p.text}</span>
            ))}
          </div>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 540 182" role="img" aria-label={`Dataset regime profile for ${cur.title}`}>
              <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Dataset Regime Fingerprint</text>
              {cur.bars.map((b, i) => (
                <g key={b.label}>
                  <text x={16} y={49 + i * 33} style={{ fill: "var(--foreground)", fontSize: 11 }}>{b.label}</text>
                  <rect x={118} y={37 + i * 33} width={152} height={15} rx={3} fill="color-mix(in oklab, var(--foreground) 8%, transparent)" />
                  <rect x={118} y={37 + i * 33} width={(b.pct / 100) * 152} height={15} rx={3} fill={toneColor(b.tone)} />
                </g>
              ))}
              <line x1={288} y1={24} x2={288} y2={166} stroke="var(--border)" />
              <RegimeSchematic kind={cur.visual} />
            </svg>
          </div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Statistical pipeline options">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body">{ch.label}</span>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>
          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Regime"}</span>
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
