import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type DesignVisual = "rct" | "did" | "iv" | "sharp-rdd" | "fuzzy-rdd" | "synth";
interface DesignChoice { id: string; label: string; correct: boolean }
interface ScenarioSpec {
  id: string; visual: DesignVisual; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  bars: Array<{ label: string; pct: number; tone: "teal" | "amber" | "rose" }>;
  promptMd: string; choices: DesignChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const SCENARIOS: ScenarioSpec[] = [
  {
    id: "school-rct", visual: "rct", title: "Scenario #1 · Classroom Math Tutor Rollout",
    pills: [{ text: "120 Schools Available", tone: "teal" }, { text: "Peer Note-Sharing Risk", tone: "warn" }, { text: "Pre-Test Scores Logged" }],
    bars: [{ label: "Randomization", pct: 96, tone: "teal" }, { label: "Spillover Risk", pct: 88, tone: "rose" }, { label: "Cutoff Rule", pct: 8, tone: "amber" }, { label: "Pre-Covariates", pct: 84, tone: "teal" }],
    promptMd: "An education nonprofit can assign a new math tutor across $120$ schools, but students in the same classroom copy study sheets from treated classmates. Choose the strongest design and primary validity threat:",
    choices: [
      { id: "a", label: "Cluster-Randomized RCT (at school level + Lin pre-test adjustment) — guards against SUTVA interference", correct: true },
      { id: "b", label: "Individual student-level 50/50 coin flip inside every classroom — ignores peer spillovers", correct: false },
      { id: "c", label: "Sharp Regression Discontinuity using school zip codes as the running variable", correct: false },
      { id: "d", label: "Synthetic Control matching one school against the national average", correct: false },
    ],
    explanation: "Assigning treatment at the **school cluster** level contains classroom spillovers (**SUTVA no-interference**), while **Lin's interacted pre-test adjustment** cuts variance and cluster-robust SEs account for intra-school correlation $\\rho$.",
  },
  {
    id: "minwage-did", visual: "did", title: "Scenario #2 · State Minimum-Wage Panel",
    pills: [{ text: "1 Treated vs 14 Control States" }, { text: "20 Pre & Post Quarters", tone: "teal" }, { text: "Level Gap Allowed" }],
    bars: [{ label: "Panel Depth", pct: 92, tone: "teal" }, { label: "Donor Pool", pct: 72, tone: "teal" }, { label: "Randomization", pct: 10, tone: "rose" }, { label: "Parallel Risk", pct: 78, tone: "amber" }],
    promptMd: "One state raises its minimum wage in $t = 0$ while $14$ neighboring states keep wages unchanged across $5$ years of quarterly county payroll data. Treated counties start higher in levels but track neighbor trends closely pre-law:",
    choices: [
      { id: "a", label: "Cross-sectional post-only OLS comparing treated vs neighboring states", correct: false },
      { id: "b", label: "Difference-in-Differences + event-study leads — fatal threat: non-parallel trends or post shocks", correct: true },
      { id: "c", label: "Fuzzy RDD around the state border latitude coordinate", correct: false },
      { id: "d", label: "Instrumental Variables using post-law unemployment as an instrument", correct: false },
    ],
    explanation: "Multi-period treated and control panels call for **Difference-in-Differences** with an **event-study** check of leads $k < -1$. Its identifying assumption is **Parallel Trends** (plus No Anticipation); concurrent post-policy state shocks remain the key threat.",
  },
  {
    id: "voucher-iv", visual: "iv", title: "Scenario #3 · Voluntary Training Voucher Lottery",
    pills: [{ text: "Randomized Voucher Z", tone: "teal" }, { text: "Uptake +28 pp (F = 64)", tone: "teal" }, { text: "Strong Self-Selection", tone: "warn" }],
    bars: [{ label: "Self-Selection", pct: 92, tone: "rose" }, { label: "Exogenous Z", pct: 95, tone: "teal" }, { label: "First-Stage F", pct: 86, tone: "teal" }, { label: "Cutoff Rule", pct: 10, tone: "amber" }],
    promptMd: "Motivated workers self-select into a voluntary coding bootcamp ($D$), biasing OLS. A fair lottery awarded tuition vouchers ($Z$), raising bootcamp completion by $28\\%$ ($F = 64$) with no direct wage channel outside attendance:",
    choices: [
      { id: "a", label: "Naive OLS adjusting for lottery status Z as a control covariate", correct: false },
      { id: "b", label: "Sharp RDD using applicant lottery ticket numbers as the cutoff", correct: false },
      { id: "c", label: "Instrumental Variables (2SLS / Wald LATE via Z) — fatal threat: exclusion violation or weak F", correct: true },
      { id: "d", label: "Difference-in-Differences comparing lottery losers before and after", correct: false },
    ],
    explanation: "Lottery voucher **$Z$** is a textbook instrument: random independence + strong relevance ($F = 64 \\gg 10$). **2SLS / Wald** recovers the complier **LATE** ($\\Delta Y / \\Delta D$), provided the **exclusion restriction** holds (no direct $Z \\to Y$ path).",
  },
  {
    id: "grant-sharp", visual: "sharp-rdd", title: "Scenario #4 · Automatic Poverty-Index Federal Grant",
    pills: [{ text: "Cutoff c = 50.0", tone: "teal" }, { text: "0% Below → 100% Above", tone: "teal" }, { text: "Locked Census Formula" }],
    bars: [{ label: "Cutoff Rule", pct: 100, tone: "teal" }, { label: "Compliance", pct: 100, tone: "teal" }, { label: "Randomization", pct: 14, tone: "rose" }, { label: "Sorting Check", pct: 74, tone: "amber" }],
    promptMd: "Every city with a centrally computed census poverty score $R_i \\ge 50.0$ automatically receives an infrastructure grant ($100\\%$ uptake above $50.0$, $0\\%$ below). Choose the optimal strategy and core validity audit:",
    choices: [
      { id: "a", label: "Sharp RDD (local linear around c = 50.0 + McCrary check) — fatal threat: score sorting or compound cutoffs", correct: true },
      { id: "b", label: "Global degree-5 polynomial regression across all scores from 0 to 100", correct: false },
      { id: "c", label: "Fuzzy RDD dividing by a 50% estimated compliance jump", correct: false },
      { id: "d", label: "Simple difference-in-means comparing all cities ≥ 50 against all cities < 50", correct: false },
    ],
    explanation: "Deterministic treatment jumping from $0\\%$ to $100\\%$ at $c = 50.0$ defines **Sharp RDD**. Estimate locally near $c$ with **local linear regression** (avoiding global high-order polynomials) and run a **McCrary density test** against score manipulation.",
  },
  {
    id: "scholar-fuzzy", visual: "fuzzy-rdd", title: "Scenario #5 · Exam-Threshold Honors Scholarship",
    pills: [{ text: "Cutoff c = 80 Points", tone: "teal" }, { text: "Uptake 18% → 72%", tone: "warn" }, { text: "Appeals & Declines" }],
    bars: [{ label: "Cutoff Rule", pct: 95, tone: "teal" }, { label: "Imperfect D", pct: 84, tone: "amber" }, { label: "Local IV Fit", pct: 92, tone: "teal" }, { label: "Sorting Risk", pct: 76, tone: "rose" }],
    promptMd: "Scoring $\\ge 80$ on a placement exam grants eligibility for an honors scholarship, jumping actual enrollment from $18\\%$ just below $80$ to $72\\%$ just above $80$ because some students appeal or decline:",
    choices: [
      { id: "a", label: "Sharp RDD reporting raw ΔY at c = 80 as the scholarship effect on recipients", correct: false },
      { id: "b", label: "Drop all non-compliers and run OLS on students who obeyed the threshold", correct: false },
      { id: "c", label: "Fuzzy RDD (Local IV ratio ΔY / ΔD at c = 80) — fatal threat: sorting or confusing ITT with LATE", correct: true },
      { id: "d", label: "Cluster-randomized trial across exam testing rooms", correct: false },
    ],
    explanation: "When treatment probability jumps discontinuously by less than $1$ ($\\Delta D = 0.72 - 0.18 = 0.54$), **Fuzzy RDD** acts as **Local IV** right at $c = 80$, dividing the reduced-form jump $\\Delta Y$ by $\\Delta D$ to identify the local complier effect.",
  },
  {
    id: "carbon-synth", visual: "synth", title: "Scenario #6 · Single-Region Landmark Carbon Tax",
    pills: [{ text: "1 Treated Region", tone: "warn" }, { text: "24 Donor Regions · 15 Yrs", tone: "teal" }, { text: "Unweighted Trends Diverge", tone: "warn" }],
    bars: [{ label: "Pre-Period Yrs", pct: 96, tone: "teal" }, { label: "Single Unit", pct: 95, tone: "rose" }, { label: "Raw DiD Fit", pct: 22, tone: "rose" }, { label: "Donor Pool", pct: 88, tone: "teal" }],
    promptMd: "A single province enacts a bold carbon tax in $2018$ with $15$ years of pre-policy emissions data across $24$ unaffected donor provinces—yet the treated province's pre-2018 trend diverges steeply from the unweighted donor average:",
    choices: [
      { id: "a", label: "Standard unweighted 2×2 DiD ignoring diverging pre-2018 trends", correct: false },
      { id: "b", label: "Sharp RDD using the year 2018 as a cross-sectional running variable", correct: false },
      { id: "c", label: "Instrumental Variables using 2018 temperature anomalies", correct: false },
      { id: "d", label: "Synthetic Control (convex donor weights + placebo inference) — threat: poor pre-fit or donor spillovers", correct: true },
    ],
    explanation: "With **one treated macro unit**, many pre-periods, and a large donor pool whose unweighted mean fails parallel trends, **Synthetic Control** builds a convex weighted donor blend matching pre-2018 history, evaluated via **in-space placebo permutations**.",
  },
];

const toneColor = (t: "teal" | "amber" | "rose") => (t === "teal" ? "var(--cb-teal)" : t === "amber" ? "var(--cb-amber)" : "var(--cb-rose)");

function ScenarioSchematic({ kind }: { kind: DesignVisual }) {
  if (kind === "rct") {
    const boxes = [
      { x: 306, y: 52, lbl: "School A", treat: true }, { x: 416, y: 52, lbl: "School B", treat: false },
      { x: 306, y: 112, lbl: "School C", treat: false }, { x: 416, y: 112, lbl: "School D", treat: true },
    ];
    return (
      <g>
        <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Cluster-Level Assignment (SUTVA Guard)</text>
        {boxes.map((b) => (
          <g key={b.lbl}>
            <rect x={b.x} y={b.y} width={98} height={46} rx={6} fill={b.treat ? "color-mix(in oklab, var(--cb-teal) 14%, var(--card))" : "var(--card)"} stroke={b.treat ? "var(--cb-teal)" : "var(--border)"} strokeWidth={1.5} />
            <text x={b.x + 49} y={b.y + 19} textAnchor="middle" style={{ fill: b.treat ? "var(--cb-teal)" : "var(--foreground)", fontSize: 10.5, fontWeight: 700 }}>{b.lbl}</text>
            <text x={b.x + 49} y={b.y + 35} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>{b.treat ? "All Treated (D=1)" : "All Control (D=0)"}</text>
          </g>
        ))}
        <text x={410} y={173} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 9.8, fontWeight: 600 }}>Spillovers contained inside clusters</text>
      </g>
    );
  }
  if (kind === "did") {
    return (
      <g>
        <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Multi-Quarter Panel &amp; Counterfactual</text>
        <line x1={408} y1={48} x2={408} y2={156} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <polyline points="312,138 358,128 402,118 452,108 506,98" fill="none" stroke="var(--cb-amber)" strokeWidth={2.2} />
        <polyline points="312,104 358,94 402,84 452,74 506,64" fill="none" stroke="var(--cb-teal)" strokeWidth={1.8} strokeDasharray="4 3" />
        <polyline points="312,104 358,94 402,84 452,58 506,48" fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} />
        <text x={408} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.8 }}>Law Launch (t = 0)</text>
        <text x={508} y={46} textAnchor="end" style={{ fill: "var(--cb-teal)", fontSize: 9.8, fontWeight: 700 }}>Treated</text>
        <text x={508} y={114} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 9.8, fontWeight: 600 }}>Neighbors</text>
      </g>
    );
  }
  if (kind === "iv") {
    return (
      <g>
        <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Encouragement Lottery Structure</text>
        <rect x={306} y={78} width={54} height={36} rx={6} fill="color-mix(in oklab, var(--cb-teal) 15%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.5} />
        <text x={333} y={100} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 700 }}>Z</text>
        <rect x={386} y={78} width={54} height={36} rx={6} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.5} />
        <text x={413} y={100} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>D</text>
        <rect x={466} y={78} width={54} height={36} rx={6} fill="color-mix(in oklab, var(--cb-amber) 14%, var(--card))" stroke="var(--cb-amber)" strokeWidth={1.5} />
        <text x={493} y={100} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11.5, fontWeight: 700 }}>Y</text>
        <line x1={360} y1={96} x2={384} y2={96} stroke="var(--cb-teal)" strokeWidth={2.2} />
        <line x1={440} y1={96} x2={464} y2={96} stroke="var(--foreground)" strokeWidth={2.2} />
        <circle cx={453} cy={146} r={16} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.5} strokeDasharray="3 2" />
        <text x={453} y={150} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>U</text>
        <line x1={440} y1={134} x2={420} y2={116} stroke="var(--cb-rose)" strokeWidth={1.4} strokeDasharray="3 2" />
        <line x1={466} y1={134} x2={486} y2={116} stroke="var(--cb-rose)" strokeWidth={1.4} strokeDasharray="3 2" />
        <text x={372} y={70} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 9.8, fontWeight: 600 }}>F = 64</text>
        <text x={333} y={132} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>No Z → Y</text>
      </g>
    );
  }
  if (kind === "sharp-rdd") {
    return (
      <g>
        <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Deterministic Cutoff (0% → 100%)</text>
        <rect x={308} y={50} width={210} height={102} fill="none" stroke="var(--border)" />
        <line x1={413} y1={50} x2={413} y2={152} stroke="var(--foreground)" strokeDasharray="4 3" />
        <line x1={314} y1={144} x2={413} y2={144} stroke="var(--cb-amber)" strokeWidth={3} />
        <line x1={413} y1={60} x2={512} y2={60} stroke="var(--cb-teal)" strokeWidth={3} />
        <circle cx={413} cy={144} r={4.2} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={2} />
        <circle cx={413} cy={60} r={4.2} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.5} />
        <text x={360} y={136} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>P(D=1) = 0%</text>
        <text x={464} y={76} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 700 }}>P(D=1) = 100%</text>
        <text x={413} y={168} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Poverty Index c = 50.0</text>
      </g>
    );
  }
  if (kind === "fuzzy-rdd") {
    return (
      <g>
        <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Imperfect Cutoff Jump (ΔD = +54%)</text>
        <rect x={308} y={50} width={210} height={102} fill="none" stroke="var(--border)" />
        <line x1={413} y1={50} x2={413} y2={152} stroke="var(--foreground)" strokeDasharray="4 3" />
        <line x1={314} y1={134} x2={413} y2={130} stroke="var(--cb-amber)" strokeWidth={2.6} />
        <line x1={413} y1={76} x2={512} y2={72} stroke="var(--cb-teal)" strokeWidth={2.6} />
        <line x1={413} y1={130} x2={413} y2={76} stroke="var(--cb-rose)" strokeWidth={2.4} />
        <circle cx={413} cy={130} r={4} fill="var(--cb-amber)" />
        <circle cx={413} cy={76} r={4} fill="var(--cb-teal)" />
        <text x={360} y={122} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>18% uptake</text>
        <text x={466} y={66} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 700 }}>72% uptake</text>
        <text x={413} y={168} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Exam Score c = 80 (LATE = ΔY/ΔD)</text>
      </g>
    );
  }
  return (
    <g>
      <text x={304} y={36} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Treated vs Weighted Synthetic Blend</text>
      <line x1={426} y1={48} x2={426} y2={156} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
      <polyline points="310,136 350,130 390,126 426,122 470,118 514,114" fill="none" stroke="var(--cb-rose)" strokeWidth={1.6} strokeDasharray="3 3" />
      <polyline points="310,112 350,96 390,82 426,70 470,62 514,56" fill="none" stroke="var(--cb-amber)" strokeWidth={2.1} strokeDasharray="5 3" />
      <polyline points="310,113 350,97 390,83 426,70 470,94 514,106" fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} />
      <text x={426} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.8 }}>2018 Carbon Tax</text>
      <text x={516} y={53} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 9.5, fontWeight: 600 }}>Synth CF</text>
      <text x={516} y={102} textAnchor="end" style={{ fill: "var(--cb-teal)", fontSize: 9.5, fontWeight: 700 }}>Treated</text>
      <text x={352} y={148} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 9.2 }}>Raw avg (poor fit)</text>
    </g>
  );
}

export function CiDesignMatcherGame({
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

  const cur = SCENARIOS[roundIdx];
  const maxScore = SCENARIOS.length;

  const submitChoice = (ch: DesignChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Causal Inference Mini-Game · Empirical Strategy Arena</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Scenario {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You matched all 6 empirical designs—Cluster RCT, Difference-in-Differences, Instrumental Variables, Sharp RDD, Fuzzy RDD, and Synthetic Control—to their exact identification assumptions and threats."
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
            <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label={`Empirical design profile for ${cur.title}`}>
              <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Empirical Design Fingerprint</text>
              {cur.bars.map((b, i) => (
                <g key={b.label}>
                  <text x={16} y={49 + i * 33} style={{ fill: "var(--foreground)", fontSize: 11 }}>{b.label}</text>
                  <rect x={118} y={37 + i * 33} width={152} height={15} rx={3} fill="color-mix(in oklab, var(--foreground) 8%, transparent)" />
                  <rect x={118} y={37 + i * 33} width={(b.pct / 100) * 152} height={15} rx={3} fill={toneColor(b.tone)} />
                </g>
              ))}
              <line x1={288} y1={24} x2={288} y2={168} stroke="var(--border)" />
              <ScenarioSchematic kind={cur.visual} />
            </svg>
          </div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Causal identification strategy options">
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Scenario"}</span>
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
