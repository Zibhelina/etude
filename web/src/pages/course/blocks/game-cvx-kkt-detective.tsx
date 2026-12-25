import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type KktCaseKind = "dual-neg" | "comp-slack" | "stationarity" | "primal-viol" | "opt-box" | "opt-eq-nu";
type KktPillar = "primal" | "dual" | "slack" | "stat" | "optimal";

interface KktChoice { id: string; label: string; correct: boolean }
interface KktCase {
  id: string; kind: KktCaseKind; verdict: KktPillar; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  dossier: Array<{ key: KktPillar; label: string; value: string }>;
  promptMd: string; choices: KktChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const CASES: KktCase[] = [
  {
    id: "dual-feas",
    kind: "dual-neg",
    verdict: "dual",
    title: "Case #1 · Pinned Against a Loose Wall",
    pills: [{ text: "1D Convex QP" }, { text: "Candidate x = 3", tone: "teal" }, { text: "λ = −2", tone: "warn" }],
    dossier: [
      { key: "primal", label: "Primal f₁(x)", value: "3 − 3 = 0" },
      { key: "dual", label: "Dual λ", value: "λ = −2" },
      { key: "slack", label: "Product λ·f₁", value: "(−2)(0) = 0" },
      { key: "stat", label: "Gradient ∇L", value: "(3−1) + (−2) = 0" },
    ],
    promptMd: "Problem: $\\min_x \\tfrac{1}{2}(x - 1)^2$ subject to $f_1(x) = x - 3 \\le 0$. Candidate point: **$x = 3,\\; \\lambda = -2$**. Inspect the four KKT diagnostics:",
    choices: [
      { id: "a", label: "Fails **Primal Feasibility** ($f_1(x) > 0$)", correct: false },
      { id: "b", label: "Fails **Dual Feasibility** (inequality multiplier $\\lambda = -2 < 0$)", correct: true },
      { id: "c", label: "Fails **Complementary Slackness** ($\\lambda f_1(x) \\neq 0$)", correct: false },
      { id: "d", label: "**Certifies Exact Global Optimality** (all KKT equations hold)", correct: false },
    ],
    explanation: "Even though $f_1(3) = 0$, $\\lambda f_1(3) = 0$, and $\\nabla_x L = 0$ all pass, an inequality multiplier must satisfy **$\\lambda \\ge 0$**. Here $\\lambda = -2 < 0$ pulls $x$ away from the true interior optimum $x^* = 1$ onto the boundary $x = 3$.",
  },
  {
    id: "comp-slack",
    kind: "comp-slack",
    verdict: "slack",
    title: "Case #2 · Shadow Price on Unused Capacity",
    pills: [{ text: "1D Convex QP" }, { text: "Candidate x = 3", tone: "teal" }, { text: "λ = 1" }],
    dossier: [
      { key: "primal", label: "Primal f₁(x)", value: "3 − 5 = −2" },
      { key: "dual", label: "Dual λ", value: "λ = +1" },
      { key: "slack", label: "Product λ·f₁", value: "(1)(−2) = −2" },
      { key: "stat", label: "Gradient ∇L", value: "(3−4) + 1 = 0" },
    ],
    promptMd: "Problem: $\\min_x \\tfrac{1}{2}x^2 - 4x$ subject to $f_1(x) = x - 5 \\le 0$. Candidate point: **$x = 3,\\; \\lambda = 1$**. Diagnose this primal-dual pair:",
    choices: [
      { id: "a", label: "Fails **Complementary Slackness** ($\\lambda f_1(x) = -2 \\neq 0$)", correct: true },
      { id: "b", label: "Fails **Stationarity** ($\\nabla_x L(x, \\lambda) \\neq 0$)", correct: false },
      { id: "c", label: "Fails **Dual Feasibility** ($\\lambda < 0$)", correct: false },
      { id: "d", label: "**Certifies Exact Global Optimality** (strictly feasible with $\\nabla L = 0$)", correct: false },
    ],
    explanation: "At $x = 3$, the constraint $x \\le 5$ is strictly slack ($f_1(3) = -2 < 0$), yet $\\lambda = 1 > 0$ charges a nonzero price, violating **complementary slackness** $\\lambda f_1(x) = 0$. The true optimum is unconstrained at $x^* = 4,\\; \\lambda^* = 0$.",
  },
  {
    id: "stationarity",
    kind: "stationarity",
    verdict: "stat",
    title: "Case #3 · Over-Scaled Dual Multiplier",
    pills: [{ text: "2D Euclidean Projection" }, { text: "x = (2, 1)", tone: "teal" }, { text: "λ = 2", tone: "warn" }],
    dossier: [
      { key: "primal", label: "Primal f₁(x)", value: "2 + 1 − 3 = 0" },
      { key: "dual", label: "Dual λ", value: "λ = +2" },
      { key: "slack", label: "Product λ·f₁", value: "2·0 = 0" },
      { key: "stat", label: "Gradient ∇L", value: "(−1,−1) + (2,2) = (1,1)" },
    ],
    promptMd: "Problem: $\\min_{x \\in \\mathbb{R}^2} \\tfrac{1}{2}(x_1 - 3)^2 + \\tfrac{1}{2}(x_2 - 2)^2$ s.t. $f_1(x) = x_1 + x_2 - 3 \\le 0$. Candidate: **$x = (2, 1),\\; \\lambda = 2$**. What fails?",
    choices: [
      { id: "a", label: "Fails **Primal Feasibility** ($x_1 + x_2 > 3$)", correct: false },
      { id: "b", label: "Fails **Complementary Slackness** ($\\lambda f_1(x) \\neq 0$)", correct: false },
      { id: "c", label: "Fails **Stationarity** ($\\nabla f_0(x) + \\lambda \\nabla f_1(x) = (1, 1) \\neq 0$)", correct: true },
      { id: "d", label: "**Certifies Exact Global Optimality** because $x = (2, 1)$ is the true projection", correct: false },
    ],
    explanation: "Even though $x = (2, 1)$ happens to be the optimal primal point, the **pair** $(x, \\lambda)$ fails **stationarity**: $\\nabla_x L = (-1, -1) + 2(1, 1) = (1, 1) \\neq (0, 0)$. The certifying dual multiplier is $\\lambda^* = 1$.",
  },
  {
    id: "primal-feas",
    kind: "primal-viol",
    verdict: "primal",
    title: "Case #4 · Trespassing Unconstrained Minimum",
    pills: [{ text: "1D Convex QP" }, { text: "Candidate x = 3", tone: "warn" }, { text: "λ = 0" }],
    dossier: [
      { key: "primal", label: "Primal f₁(x)", value: "3 − 1 = +2" },
      { key: "dual", label: "Dual λ", value: "λ = 0" },
      { key: "slack", label: "Product λ·f₁", value: "0·(+2) = 0" },
      { key: "stat", label: "Gradient ∇L", value: "(3−3) + 0 = 0" },
    ],
    promptMd: "Problem: $\\min_x \\tfrac{1}{2}(x - 3)^2$ subject to $f_1(x) = x - 1 \\le 0$. Candidate point: **$x = 3,\\; \\lambda = 0$**. Identify the exact failure:",
    choices: [
      { id: "a", label: "Fails **Primal Feasibility** ($f_1(3) = +2 > 0$ violates $x \\le 1$)", correct: true },
      { id: "b", label: "Fails **Dual Feasibility** ($\\lambda$ must be strictly positive)", correct: false },
      { id: "c", label: "Fails **Complementary Slackness** ($\\lambda f_1(x) \\neq 0$)", correct: false },
      { id: "d", label: "Fails **Stationarity** ($\\nabla_x L \\neq 0$)", correct: false },
    ],
    explanation: "Setting $\\lambda = 0$ makes dual feasibility, complementary slackness, and stationarity pass automatically at the unconstrained minimizer $x = 3$ — yet $f_1(3) = +2 > 0$ fails **primal feasibility**. The true solution is $x^* = 1,\\; \\lambda^* = 2$.",
  },
  {
    id: "opt-box",
    kind: "opt-box",
    verdict: "optimal",
    title: "Case #5 · Two-Constraint Active/Inactive Split",
    pills: [{ text: "2D Box QP" }, { text: "x = (2, 1)", tone: "teal" }, { text: "λ = (1, 0)", tone: "teal" }],
    dossier: [
      { key: "primal", label: "Primal f₁, f₂", value: "f₁ = 0, f₂ = −2" },
      { key: "dual", label: "Dual λ₁, λ₂", value: "λ₁ = 1, λ₂ = 0" },
      { key: "slack", label: "Products λᵢfᵢ", value: "1·0 = 0, 0·(−2) = 0" },
      { key: "stat", label: "Gradient ∇L", value: "(−1,0)+(1,0) = (0,0)" },
    ],
    promptMd: "Problem: $\\min_{x \\in \\mathbb{R}^2} \\tfrac{1}{2}(x_1 - 3)^2 + \\tfrac{1}{2}(x_2 - 1)^2$ s.t. $f_1(x) = x_1 - 2 \\le 0,\\; f_2(x) = x_2 - 3 \\le 0$. Candidate: **$x = (2, 1),\\; \\lambda = (1, 0)$**.",
    choices: [
      { id: "a", label: "Fails **Complementary Slackness** because $f_2(2, 1) = -2 < 0$", correct: false },
      { id: "b", label: "Fails **Dual Feasibility** because $\\lambda_2 = 0$ is not strictly positive", correct: false },
      { id: "c", label: "Fails **Stationarity** along the $x_2$ coordinate", correct: false },
      { id: "d", label: "**Certifies Exact Global Optimality** — all 4 KKT conditions hold on a convex problem", correct: true },
    ],
    explanation: "All four KKT pillars hold simultaneously: $f_1 = 0$ is active with $\\lambda_1 = 1 \\ge 0$, $f_2 = -2 < 0$ is inactive with $\\lambda_2 = 0$, both products vanish, and $\\nabla_x L = (0, 0)$. Because the problem is convex, KKT is **sufficient for global optimality**!",
  },
  {
    id: "opt-eq-nu",
    kind: "opt-eq-nu",
    verdict: "optimal",
    title: "Case #6 · Negative Equality Multiplier Trap",
    pills: [{ text: "Equality + Inequality" }, { text: "x = (2, 2)", tone: "teal" }, { text: "ν = −2 · λ₁ = 0", tone: "warn" }],
    dossier: [
      { key: "primal", label: "Primal h, f₁", value: "h = 0, f₁ = −2" },
      { key: "dual", label: "Dual λ₁, ν", value: "λ₁ = 0, ν = −2" },
      { key: "slack", label: "Product λ₁f₁", value: "0·(−2) = 0" },
      { key: "stat", label: "Gradient ∇L", value: "(2,2)+(−2)(1,1) = (0,0)" },
    ],
    promptMd: "Problem: $\\min_{x \\in \\mathbb{R}^2} \\tfrac{1}{2}(x_1^2 + x_2^2)$ subject to equality **$h(x) = x_1 + x_2 - 4 = 0$** and inequality $f_1(x) = -x_1 \\le 0$. Candidate: **$x = (2, 2),\\; \\nu = -2,\\; \\lambda_1 = 0$**.",
    choices: [
      { id: "a", label: "Fails **Dual Feasibility** because $\\nu = -2 < 0$", correct: false },
      { id: "b", label: "Fails **Complementary Slackness** because $\\nu \\cdot h(x)$ needs $\\nu \\ge 0$", correct: false },
      { id: "c", label: "**Certifies Exact Global Optimality** — equality multipliers $\\nu \\in \\mathbb{R}$ are unrestricted in sign", correct: true },
      { id: "d", label: "Fails **Stationarity** because $\\nabla f_0(2, 2) = (2, 2) \\neq 0$", correct: false },
    ],
    explanation: "Classic KKT trap! Nonnegativity ($\\lambda_i \\ge 0$) applies **only to inequality multipliers**. An equality multiplier $\\nu \\in \\mathbb{R}$ is completely unrestricted in sign, and $\\nabla f_0 + \\nu\\nabla h = (2, 2) - 2(1, 1) = (0, 0)$ **certifies global optimality**.",
  },
];

function KktDossierSvg({ item, submitted }: { item: KktCase; submitted: boolean }) {
  const pillColor = (key: KktPillar) => {
    if (!submitted) return "var(--foreground)";
    if (item.verdict === "optimal") return "var(--cb-sage)";
    return item.verdict === key ? "var(--cb-rose)" : "var(--cb-sage)";
  };
  const pillBorder = (key: KktPillar) => {
    if (!submitted) return "var(--border)";
    if (item.verdict === "optimal") return "var(--cb-sage)";
    return item.verdict === key ? "var(--cb-rose)" : "var(--border)";
  };

  return (
    <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label={`KKT geometric diagram and numerical dossier for ${item.title}`}>
      <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Geometry &amp; Candidate Point</text>
      <text x={286} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>KKT Numerical Dossier</text>

      {item.kind === "dual-neg" && (
        <g>
          <rect x={182} y={32} width={76} height={134} fill="color-mix(in oklab, var(--cb-rose) 12%, transparent)" />
          <line x1={182} y1={32} x2={182} y2={166} stroke="var(--cb-rose)" strokeWidth={1.8} />
          <line x1={26} y1={152} x2={258} y2={152} stroke="var(--border)" />
          <path d="M 38 66 Q 108 190 218 46" fill="none" stroke="var(--cb-teal)" strokeWidth={2.3} />
          <circle cx={112} cy={136} r={4} fill="var(--cb-sage)" />
          <text x={112} y={150} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 10 }}>min x=1</text>
          <circle cx={182} cy={88} r={5.5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={174} y={76} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 700 }}>cand x=3</text>
          <text x={188} y={46} style={{ fill: "var(--cb-rose)", fontSize: 10 }}>x &gt; 3</text>
          <text x={188} y={58} style={{ fill: "var(--cb-rose)", fontSize: 9.5 }}>infeasible</text>
        </g>
      )}

      {item.kind === "comp-slack" && (
        <g>
          <rect x={212} y={32} width={48} height={134} fill="color-mix(in oklab, var(--cb-rose) 12%, transparent)" />
          <line x1={212} y1={32} x2={212} y2={166} stroke="var(--cb-rose)" strokeWidth={1.8} />
          <line x1={26} y1={152} x2={258} y2={152} stroke="var(--border)" />
          <path d="M 42 54 Q 148 192 238 68" fill="none" stroke="var(--cb-teal)" strokeWidth={2.3} />
          <line x1={124} y1={116} x2={212} y2={116} stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="4 3" />
          <text x={168} y={110} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>slack = 2</text>
          <circle cx={124} cy={116} r={5.5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={116} y={136} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 700 }}>x=3 (λ=1)</text>
          <text x={216} y={46} style={{ fill: "var(--cb-rose)", fontSize: 10 }}>x=5</text>
        </g>
      )}

      {item.kind === "stationarity" && (
        <g>
          <polygon points="49,37 256,37 256,167 179,167" fill="color-mix(in oklab, var(--cb-rose) 11%, transparent)" />
          <line x1={49} y1={37} x2={179} y2={167} stroke="var(--cb-rose)" strokeWidth={1.8} />
          <circle cx={168} cy={84} r={25} fill="none" stroke="var(--cb-teal)" strokeWidth={1.3} opacity={0.55} />
          <circle cx={168} cy={84} r={50.9} fill="none" stroke="var(--cb-teal)" strokeWidth={1.8} />
          <circle cx={168} cy={84} r={3.5} fill="var(--cb-teal)" />
          <line x1={132} y1={120} x2={168} y2={84} stroke="var(--cb-teal)" strokeWidth={2.2} />
          <line x1={132} y1={120} x2={204} y2={48} stroke="var(--cb-amber)" strokeWidth={2} strokeDasharray="4 2" />
          <circle cx={132} cy={120} r={5.2} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={24} y={162} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Feasible: x₁ + x₂ ≤ 3</text>
          <text x={122} y={136} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 700 }}>(2, 1)</text>
          <text x={208} y={54} style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>λ∇f₁</text>
          <text x={174} y={96} style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 600 }}>−∇f₀</text>
        </g>
      )}

      {item.kind === "primal-viol" && (
        <g>
          <rect x={112} y={32} width={146} height={134} fill="color-mix(in oklab, var(--cb-rose) 12%, transparent)" />
          <line x1={112} y1={32} x2={112} y2={166} stroke="var(--cb-rose)" strokeWidth={1.8} />
          <line x1={26} y1={152} x2={258} y2={152} stroke="var(--border)" />
          <path d="M 76 48 Q 186 218 248 76" fill="none" stroke="var(--cb-teal)" strokeWidth={2.3} />
          <circle cx={184} cy={136} r={5.5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={184} y={124} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>cand x=3</text>
          <text x={68} y={48} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 10, fontWeight: 600 }}>x ≤ 1 valid</text>
          <text x={186} y={48} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10 }}>x &gt; 1 forbidden</text>
        </g>
      )}

      {item.kind === "opt-box" && (
        <g>
          <rect x={26} y={56} width={142} height={108} fill="color-mix(in oklab, var(--cb-sage) 10%, transparent)" stroke="var(--cb-sage)" strokeWidth={1.6} />
          <circle cx={218} cy={112} r={24} fill="none" stroke="var(--cb-teal)" strokeWidth={1.3} opacity={0.5} />
          <circle cx={218} cy={112} r={50} fill="none" stroke="var(--cb-teal)" strokeWidth={1.8} />
          <circle cx={218} cy={112} r={3.5} fill="var(--cb-teal)" />
          <line x1={168} y1={112} x2={206} y2={112} stroke="var(--cb-sage)" strokeWidth={2.2} />
          <circle cx={168} cy={112} r={5.5} fill="var(--cb-sage)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={160} y={102} textAnchor="end" style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 700 }}>(2, 1)</text>
          <text x={36} y={72} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>x₂ ≤ 3 (slack)</text>
          <text x={162} y={156} textAnchor="end" style={{ fill: "var(--cb-sage)", fontSize: 10, fontWeight: 600 }}>x₁ = 2 active</text>
        </g>
      )}

      {item.kind === "opt-eq-nu" && (
        <g>
          <line x1={48} y1={154} x2={244} y2={154} stroke="var(--border)" />
          <line x1={68} y1={32} x2={68} y2={166} stroke="var(--border)" />
          <path d="M 68 108 A 46 46 0 0 1 114 154" fill="none" stroke="var(--cb-teal)" strokeWidth={1.3} opacity={0.45} />
          <path d="M 68 74.8 A 79.2 79.2 0 0 1 147.2 154" fill="none" stroke="var(--cb-teal)" strokeWidth={2} />
          <line x1={68} y1={42} x2={180} y2={154} stroke="var(--cb-amber)" strokeWidth={2.2} />
          <line x1={124} y1={98} x2={156} y2={66} stroke="var(--cb-teal)" strokeWidth={2} />
          <line x1={124} y1={98} x2={92} y2={130} stroke="var(--cb-amber)" strokeWidth={2} />
          <circle cx={124} cy={98} r={5.4} fill="var(--cb-sage)" stroke="var(--card)" strokeWidth={1.6} />
          <text x={160} y={66} style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 600 }}>∇f₀</text>
          <text x={88} y={140} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>ν∇h</text>
          <text x={232} y={148} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>x₁+x₂=4</text>
        </g>
      )}

      {item.dossier.map((row, i) => {
        const y = 30 + i * 35;
        return (
          <g key={row.label}>
            <rect x={286} y={y} width={238} height={29} rx={5} fill="var(--card)" stroke={pillBorder(row.key)} strokeWidth={submitted && item.verdict === row.key ? 1.8 : 1} />
            <text x={296} y={y + 18} style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontWeight: 600 }}>{row.label}</text>
            <text x={514} y={y + 18} textAnchor="end" style={{ fill: pillColor(row.key), fontSize: 11, fontWeight: 700, fontFamily: "var(--font-mono)" }}>{row.value}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function CvxKktDetectiveGame({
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

  const submitChoice = (ch: KktChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Convex Optimization Mini-Game · KKT Verification</span></div>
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
          summary="You audited all four KKT pillars — primal feasibility, dual nonnegativity, complementary slackness, and stationarity — and caught the classic negative equality-multiplier ν trap."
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
          <div className="cb-game-stage"><KktDossierSvg item={cur} submitted={Boolean(submitted)} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="KKT diagnostic verdicts">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{ch.label}</Markdown></span>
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
