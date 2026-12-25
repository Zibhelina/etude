import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

type VisualKind = "leakage" | "ridge" | "vif" | "tree" | "baserate" | "phack";
interface SurgeonChoice { id: string; label: string; correct: boolean }
interface SurgeonCase {
  id: string; visual: VisualKind; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  promptMd: string; choices: SurgeonChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const CASES: SurgeonCase[] = [
  {
    id: "cv-leakage", visual: "leakage", title: "Case #1 · Vanishing Cross-Validation AUC",
    pills: [{ text: "n = 180 · p = 2,000 genes" }, { text: "5-Fold CV AUC 0.94", tone: "teal" }, { text: "Holdout AUC 0.53", tone: "warn" }],
    promptMd: "A genomics classifier scored **$0.94$ AUC** in 5-fold CV after selecting the top 50 correlated genes on the full matrix, then collapsed to **$0.53$ (random)** on fresh patients. Diagnose the root failure:",
    choices: [
      { id: "a", label: "5 folds is too small — switch to 20-fold CV on the same pre-selected 50 genes", correct: false },
      { id: "b", label: "Preprocessing leakage: move feature screening & scaling strictly inside each CV training fold", correct: true },
      { id: "c", label: "Replace Logistic Regression with an unpruned depth-12 tree on the same 50 genes", correct: false },
      { id: "d", label: "Standardize the binary target Y before computing ROC AUC", correct: false },
    ],
    explanation: "Selecting top-$50$ genes using **all $180$ labels** peeks at validation-fold outcomes before splitting, manufacturing spurious correlation ($0.94$ CV vs $0.53$ true). Every scaler, imputer, and selector must fit **only** inside each training fold.",
  },
  {
    id: "unscaled-ridge", visual: "ridge", title: "Case #2 · Unit-Sensitive Ridge Collapse",
    pills: [{ text: "Ridge λ = 50 · Raw Units" }, { text: "LotSqFt σ = 4,200" }, { text: "Bedrooms β̂ crushed 9×", tone: "warn" }],
    promptMd: "Fitting Ridge on raw features (`LotSqFt` in $10^4$ sq ft vs `Bedrooms` in $1$–$5$) crushes `Bedrooms` from $38$ to $4.2$ while leaving `LotSqFt` unshrunk. Converting `LotSqFt` to acres changes every prediction!",
    choices: [
      { id: "a", label: "Standardize every predictor to zero mean and unit variance before applying λ∑βⱼ²", correct: true },
      { id: "b", label: "Drop the intercept β₀ so Ridge penalizes only slopes", correct: false },
      { id: "c", label: "Increase λ to 5,000 so both features shrink equally toward zero", correct: false },
      { id: "d", label: "Switch from L2 Ridge to unscaled L1 Lasso without touching units", correct: false },
    ],
    explanation: "Because Ridge penalizes $\\lambda\\sum_j \\beta_j^2$, a large-unit predictor has a tiny $\\beta_j$ and dodges shrinkage while small-unit predictors carry large $\\beta_j$ and get crushed. Standardizing predictors (inside CV folds) makes shrinkage scale-invariant.",
  },
  {
    id: "collinear-vif", visual: "vif", title: "Case #3 · Significant F-Test, Non-Significant Slopes",
    pills: [{ text: "OLS · R² = 0.91 · F p < 10⁻⁶", tone: "teal" }, { text: "r(X₁, X₂) = 0.992", tone: "warn" }, { text: "VIF = 64.2", tone: "warn" }],
    promptMd: "An OLS model explains $91\\%$ of variance ($F$-test $p < 10^{-6}$), yet **both** sensor predictors have individual $t$-test $p > 0.40$ and wildly wide, opposite-sign confidence intervals spanning zero.",
    choices: [
      { id: "a", label: "Drop both predictors because neither individual t-test passes p < 0.05", correct: false },
      { id: "b", label: "Add cubic polynomial interactions X₁³ and X₂³ to boost R²", correct: false },
      { id: "c", label: "Address severe multicollinearity: drop one redundant sensor, combine via PCA, or fit Ridge", correct: true },
      { id: "d", label: "Collect 10 more duplicate copies of X₁ to stabilize its standard error", correct: false },
    ],
    explanation: "With $r = 0.992$, $\\text{VIF} = (1 - R_j^2)^{-1} \\approx 64.2$ inflates slope standard errors by $\\sqrt{64.2} \\approx 8\\times$, destroying individual $t$-power even though the pair jointly predicts $Y$ strongly. Removing redundancy, PCA, or Ridge restores stability.",
  },
  {
    id: "deep-tree", visual: "tree", title: "Case #4 · Memorized Decision Tree",
    pills: [{ text: "Single CART · depth = 14" }, { text: "Train MSE 0.01", tone: "teal" }, { text: "Test MSE 1.48", tone: "warn" }],
    promptMd: "An unpruned regression tree (`depth = 14`, `min_leaf = 1`) hits near-zero training error ($0.01$) while test MSE explodes to **$1.48$** and predictions swing dramatically across resamples.",
    choices: [
      { id: "a", label: "Raise max depth to 24 so every residual reaches exact zero", correct: false },
      { id: "b", label: "Apply cost-complexity pruning (α|T| via CV) or average trees with Random Forest / shallow boosting", correct: true },
      { id: "c", label: "Standardize X features — tree splits require unit-variance inputs", correct: false },
      { id: "d", label: "Evaluate MSE on the training set instead of a noisy test split", correct: false },
    ],
    explanation: "Unpruned deep trees partition down to single noisy points (**extreme variance**). Cost-complexity pruning via CV cuts spurious leaves, while Random Forests or shallow boosted trees slash variance while keeping nonlinear flexibility.",
  },
  {
    id: "base-rate", visual: "baserate", title: "Case #5 · The 99.5% Accuracy Trap",
    pills: [{ text: "Fraud Rate π = 0.5%", tone: "warn" }, { text: "Accuracy 99.5%", tone: "teal" }, { text: "Recall 4% · F₁ 0.07", tone: "warn" }],
    promptMd: "A fraud classifier celebrates **$99.5\\%$ test accuracy** on $10{,}000$ transactions ($50$ frauds), yet misses **$48$ of $50$ real frauds** (`Recall = 4%`). What went wrong?",
    choices: [
      { id: "a", label: "Accuracy is dominated by the 99.5% negative base rate — optimize PR-AUC and cost-sensitive threshold τ", correct: true },
      { id: "b", label: "99.5% accuracy proves the model converged — deploy as-is", correct: false },
      { id: "c", label: "Increase the classification threshold from τ = 0.50 to τ = 0.99", correct: false },
      { id: "d", label: "Remove all negative transactions from the test set before reporting accuracy", correct: false },
    ],
    explanation: "At $0.5\\%$ prevalence, a trivial **always-predict-legit** classifier already gets $99.5\\%$ accuracy with $0\\%$ recall! Rare-event models must be judged by **Precision-Recall curves** and tuned to a cost-optimal threshold $\\tau$.",
  },
  {
    id: "p-hacking", visual: "phack", title: "Case #6 · 48 'Significant' Genes Under Pure Noise",
    pills: [{ text: "m = 1,000 Tests · α = 0.05" }, { text: "48 Hits (p < 0.05)", tone: "warn" }, { text: "Flat Uniform p-Histogram" }],
    promptMd: "A screen tests $m = 1{,}000$ biomarkers at raw $\\alpha = 0.05$ and publishes the **$48$ hits** with $p < 0.05$ — even though the full $p$-value histogram is completely flat across $[0, 1]$.",
    choices: [
      { id: "a", label: "Keep all 48 genes because each passed the gold-standard p < 0.05 threshold", correct: false },
      { id: "b", label: "Re-run the same 1,000 t-tests with one-sided p-values to double discovery count", correct: false },
      { id: "c", label: "Apply Benjamini–Hochberg FDR (or Bonferroni FWER) correction and confirm on an independent cohort", correct: true },
      { id: "d", label: "Discard the 952 non-significant p-values before computing adjusted p-values", correct: false },
    ],
    explanation: "Under $m = 1{,}000$ true nulls, $p$-values follow $\\text{Uniform}(0,1)$, creating $0.05 \\times 1000 = 50$ false hits by chance! **Benjamini–Hochberg (FDR)** or **Bonferroni (FWER)** prevents flooding downstream validation with noise.",
  },
];

function DiagnosticSvg({ kind }: { kind: VisualKind }) {
  if (kind === "leakage") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Cross-validation preprocessing leakage flow and AUC collapse">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Leaked Pipeline Trace vs Holdout Reality</text>
        <rect x={16} y={32} width={116} height={42} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={74} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>All 180 Rows</text>
        <text x={74} y={65} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>p = 2,000 genes</text>
        <line x1={132} y1={53} x2={156} y2={53} stroke="var(--cb-rose)" strokeWidth={2} />
        <rect x={158} y={28} width={186} height={50} rx={7} fill="color-mix(in oklab, var(--cb-rose) 14%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.6} />
        <text x={251} y={48} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>Top-50 Filter + Scale</text>
        <text x={251} y={64} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10 }}>Uses ALL labels before split!</text>
        <line x1={344} y1={53} x2={368} y2={53} stroke="var(--cb-rose)" strokeWidth={2} />
        <rect x={370} y={32} width={152} height={42} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={446} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>5-Fold CV Loop</text>
        <text x={446} y={65} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 600 }}>Reports 0.94 AUC</text>
        <text x={16} y={108} style={{ fill: "var(--muted-foreground)", fontSize: 11, fontWeight: 600 }}>5-Fold CV AUC (leaked)</text>
        <rect x={170} y={96} width={282} height={18} rx={3} fill="var(--cb-teal)" />
        <text x={460} y={109} style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>0.94</text>
        <text x={16} y={142} style={{ fill: "var(--muted-foreground)", fontSize: 11, fontWeight: 600 }}>Fresh Holdout AUC</text>
        <rect x={170} y={130} width={159} height={18} rx={3} fill="var(--cb-rose)" />
        <text x={337} y={143} style={{ fill: "var(--cb-rose)", fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>0.53 (chance = 0.50)</text>
        <line x1={320} y1={90} x2={320} y2={158} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <text x={320} y={172} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>0.50 random baseline</text>
      </svg>
    );
  }
  if (kind === "ridge") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Unscaled Ridge regression penalizing small-unit predictors unevenly">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Predictor Scale vs Ridge Shrinkage (λ = 50, Raw Units)</text>
        <rect x={16} y={32} width={246} height={138} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={30} y={54} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Lot Area (sq ft · σ = 4,200)</text>
        <text x={30} y={76} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>OLS β̂₁ = 0.042 → Ridge β̂₁ = 0.041</text>
        <rect x={30} y={88} width={212} height={14} rx={2} fill="var(--cb-teal)" opacity={0.35} />
        <rect x={30} y={108} width={206} height={14} rx={2} fill="var(--cb-teal)" />
        <text x={30} y={142} style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 600 }}>98% retained · λβ₁² ≈ 0.08</text>
        <text x={30} y={158} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Tiny slope dodges L2 penalty</text>
        <rect x={278} y={32} width={246} height={138} rx={8} fill="color-mix(in oklab, var(--cb-rose) 8%, var(--card))" stroke="var(--cb-rose)" />
        <text x={292} y={54} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Bedrooms (count · σ = 0.9)</text>
        <text x={292} y={76} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>OLS β̂₂ = 38.0 → Ridge β̂₂ = 4.2</text>
        <rect x={292} y={88} width={212} height={14} rx={2} fill="var(--cb-rose)" opacity={0.28} />
        <rect x={292} y={108} width={24} height={14} rx={2} fill="var(--cb-rose)" />
        <text x={292} y={142} style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 600 }}>89% crushed · λβ₂² = 72,200!</text>
        <text x={292} y={158} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Arbitrary units dictate shrinkage</text>
      </svg>
    );
  }
  if (kind === "vif") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Collinear predictors inflating VIF and confidence intervals across zero">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>95% Slope Confidence Intervals &amp; Variance Inflation (r = 0.992)</text>
        <line x1={182} y1={34} x2={182} y2={154} stroke="var(--muted-foreground)" strokeDasharray="4 3" />
        <text x={182} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>β = 0 (null)</text>
        <text x={16} y={66} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Temp_A (p=0.51)</text>
        <line x1={116} y1={62} x2={278} y2={62} stroke="var(--cb-rose)" strokeWidth={3} />
        <circle cx={197} cy={62} r={5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.5} />
        <text x={16} y={114} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Temp_B (p=0.44)</text>
        <line x1={96} y1={110} x2={252} y2={110} stroke="var(--cb-amber)" strokeWidth={3} />
        <circle cx={174} cy={110} r={5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.5} />
        <text x={16} y={148} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Overall: R² = 0.91 · F p &lt; 10⁻⁶</text>
        <rect x={324} y={36} width={198} height={134} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={338} y={56} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>VIF = 1 / (1 − R²ⱼ)</text>
        <rect x={338} y={76} width={166} height={20} rx={3} fill="var(--cb-rose)" />
        <text x={421} y={90} textAnchor="middle" style={{ fill: "var(--card)", fontSize: 11, fontWeight: 700 }}>VIF = 64.2 (8× SE!)</text>
        <line x1={352} y1={70} x2={352} y2={114} stroke="var(--cb-sage)" strokeWidth={1.5} strokeDasharray="3 2" />
        <text x={356} y={114} style={{ fill: "var(--cb-sage)", fontSize: 10, fontWeight: 600 }}>Safe VIF &lt; 5</text>
        <text x={338} y={142} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Collinear slopes cancel out &amp; swing</text>
      </svg>
    );
  }
  if (kind === "tree") {
    const vp: PlotViewport = { width: 540, height: 184, padL: 48, padR: 22, padT: 28, padB: 30, xMin: 1, xMax: 14, yMin: 0, yMax: 1.65 };
    const { toX, toY } = makeProjector(vp);
    const depths = [1, 2, 3, 4, 5, 6, 8, 10, 12, 14];
    const tr = [0.85, 0.48, 0.28, 0.19, 0.12, 0.08, 0.04, 0.02, 0.015, 0.01];
    const te = [0.92, 0.54, 0.34, 0.28, 0.36, 0.52, 0.88, 1.18, 1.36, 1.48];
    const dPath = (ys: number[]) => depths.map((d, i) => `${i === 0 ? "M" : "L"}${toX(d).toFixed(1)},${toY(ys[i]).toFixed(1)}`).join(" ");
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Decision tree depth versus Train and Test MSE">
        <text x={48} y={16} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>CART Tree Depth vs MSE</text>
        <text x={518} y={16} textAnchor="end" style={{ fontSize: 11, fontWeight: 600 }}>
          <tspan style={{ fill: "var(--cb-teal)" }}>— Train MSE</tspan>
          <tspan style={{ fill: "var(--cb-rose)" }}>{"   --- Test MSE"}</tspan>
        </text>
        {[0, 0.5, 1.0, 1.5].map((v) => (
          <g key={v}>
            <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(v)} y2={toY(v)} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" />
            <text x={vp.padL - 8} y={toY(v) + 4} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}>{v.toFixed(1)}</text>
          </g>
        ))}
        {[1, 4, 8, 12, 14].map((d) => <text key={d} x={toX(d)} y={172} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}>d={d}</text>)}
        <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="none" stroke="var(--border)" />
        <path d={dPath(tr)} fill="none" stroke="var(--cb-teal)" strokeWidth={2.3} />
        <path d={dPath(te)} fill="none" stroke="var(--cb-rose)" strokeWidth={2.3} strokeDasharray="6 4" />
        <circle cx={toX(4)} cy={toY(0.28)} r={5} fill="var(--card)" stroke="var(--cb-sage)" strokeWidth={2.2} />
        <circle cx={toX(14)} cy={toY(1.48)} r={5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.6} />
        <rect x={toX(4) - 42} y={toY(0.28) - 28} width={84} height={18} rx={4} fill="var(--card)" stroke="var(--cb-sage)" />
        <text x={toX(4)} y={toY(0.28) - 15} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 10, fontWeight: 600 }}>Sweet spot d=4</text>
      </svg>
    );
  }
  if (kind === "baserate") {
    const bars = [
      { label: "Reported Accuracy", val: 99.5, fill: "var(--cb-amber)" },
      { label: "Null All-Legit Acc", val: 99.5, fill: "var(--muted-foreground)" },
      { label: "Fraud Recall (TPR)", val: 4.0, fill: "var(--cb-rose)" },
      { label: "Fraud F₁ Score", val: 7.4, fill: "var(--cb-rose)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Rare-event accuracy trap versus fraud recall and F1">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>0.5% Prevalence Audit (10,000 Transactions · 50 True Frauds)</text>
        {bars.map((b, i) => (
          <g key={b.label}>
            <text x={16} y={51 + i * 34} style={{ fill: "var(--foreground)", fontSize: 11 }}>{b.label}</text>
            <rect x={154} y={38 + i * 34} width={220} height={18} rx={3} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
            <rect x={154} y={38 + i * 34} width={Math.max(4, (b.val / 100) * 220)} height={18} rx={3} fill={b.fill} />
            <text x={382} y={51 + i * 34} style={{ fill: b.fill, fontSize: 11, fontWeight: 700, fontFamily: "var(--font-mono)" }}>{b.val.toFixed(1)}%</text>
          </g>
        ))}
        <rect x={436} y={38} width={90} height={122} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={481} y={56} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }}>Confusion</text>
        <text x={481} y={80} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 600 }}>TP = 2</text>
        <text x={481} y={102} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>FN = 48!</text>
        <text x={481} y={124} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>FP = 1</text>
        <text x={481} y={146} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>TN = 9,949</text>
      </svg>
    );
  }
  const bins = [48, 53, 47, 51, 49, 52, 46, 54, 50, 48, 51, 49, 53, 47, 52, 50, 48, 51, 49, 52];
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Uniform p-value histogram across 1,000 null hypothesis tests">
      <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>p-Value Histogram across m = 1,000 Tests (Uniform Null Signature)</text>
      {bins.map((cnt, i) => {
        const h = (cnt / 65) * 112;
        return <rect key={i} x={43 + i * 23} y={148 - h} width={21} height={h} rx={1} fill={i === 0 ? "var(--cb-rose)" : "color-mix(in oklab, var(--cb-teal) 35%, var(--card))"} stroke={i === 0 ? "var(--cb-rose)" : "var(--cb-teal)"} strokeWidth={0.8} />;
      })}
      <line x1={42} y1={148 - (50 / 65) * 112} x2={502} y2={148 - (50 / 65) * 112} stroke="var(--foreground)" strokeDasharray="4 3" />
      <text x={502} y={54} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Expected null = 50 / bin</text>
      <rect x={46} y={32} width={150} height={22} rx={4} fill="var(--card)" stroke="var(--cb-rose)" />
      <text x={121} y={47} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>p &lt; 0.05: 48 false hits!</text>
      {[0, 0.25, 0.5, 0.75, 1].map((v) => <text key={v} x={42 + v * 460} y={166} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}>{v.toFixed(2)}</text>)}
    </svg>
  );
}

export function SlOverfitSurgeonGame({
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

  const cur = CASES[roundIdx];
  const maxScore = CASES.length;

  const submitChoice = (ch: SurgeonChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Statistical Learning Mini-Game · Diagnostic Surgery</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Case {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You diagnosed CV preprocessing leakage, unscaled Ridge penalties, collinear VIF blowup, deep-tree variance, base-rate accuracy traps, and multiple-testing p-hacking."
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
          <div className="cb-game-stage"><DiagnosticSvg kind={cur.visual} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Statistical fix options">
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
