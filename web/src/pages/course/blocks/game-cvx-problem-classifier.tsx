import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type ClassVisual = "lp" | "qp" | "socp" | "sdp" | "gp" | "nonconvex";

interface ClassifierChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface ClassifierRound {
  id: string;
  visual: ClassVisual;
  title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  promptMd: string;
  choices: ClassifierChoice[];
  explanation: string;
}

const TAP = { minHeight: 44 };

const ROUNDS: ClassifierRound[] = [
  {
    id: "l1-regression",
    visual: "lp",
    title: "Formulation #1 · Robust ℓ₁ Residual Fitting",
    pills: [{ text: "x ∈ ℝⁿ" }, { text: "Piecewise-Linear Objective", tone: "teal" }, { text: "Nondifferentiable", tone: "warn" }],
    promptMd: "A robust sensor calibration solves $\\min_{x \\in \\mathbb{R}^n} \\|Ax - b\\|_1 = \\sum_{i=1}^m |a_i^T x - b_i|$. Classify the problem and pick the exact convexity-preserving reformulation:",
    choices: [
      { id: "a", label: "**LP** — introduce $t \\in \\mathbb{R}^m$ and solve $\\min \\mathbf{1}^T t$ s.t. $-t \\preceq Ax - b \\preceq t$", correct: true },
      { id: "b", label: "**QP** — square each residual to $\\|Ax - b\\|_2^2$ without changing the minimizer", correct: false },
      { id: "c", label: "**SOCP** — enforce $\\|Ax - b\\|_2 \\le t$ because absolute values require Lorentz cones", correct: false },
      { id: "d", label: "**Nonconvex** — the kinks at $a_i^T x = b_i$ break convexity", correct: false },
    ],
    explanation: "Each $|r_i|$ has a polyhedral epigraph $\\{(r_i, t_i) : -t_i \\le r_i \\le t_i\\}$, so minimizing $\\|Ax - b\\|_1$ converts **losslessly into an LP** with $2m$ linear inequalities. Nondifferentiability never breaks convexity.",
  },
  {
    id: "markowitz-qp",
    visual: "qp",
    title: "Formulation #2 · Long-Only Portfolio Allocation",
    pills: [{ text: "w ∈ Δₙ" }, { text: "Covariance Σ ≽ 0", tone: "teal" }, { text: "Linear Simplex" }],
    promptMd: "A portfolio manager solves $\\min_{w \\in \\mathbb{R}^n} w^T \\Sigma w - \\gamma \\mu^T w$ subject to $\\mathbf{1}^T w = 1,\\; w \\succeq 0$ with $\\Sigma \\in \\mathbb{S}_+^n$ and $\\gamma > 0$. Identify the tightest canonical class:",
    choices: [
      { id: "a", label: "**LP** — linearize $w^T \\Sigma w$ via $\\operatorname{diag}(\\Sigma)^T w$ on the simplex", correct: false },
      { id: "b", label: "**QP** — already a convex quadratic objective ($P = 2\\Sigma \\succeq 0$) over linear constraints", correct: true },
      { id: "c", label: "**GP** — substitute $y_i = \\log w_i$ because $w \\succeq 0$ makes it posynomial", correct: false },
      { id: "d", label: "**Nonconvex** — negative off-diagonal covariances create nonconvex saddle directions", correct: false },
    ],
    explanation: "Because $\\Sigma \\succeq 0$, the Hessian $2\\Sigma$ is positive semidefinite regardless of negative off-diagonal correlations, and the probability simplex $\\{\\mathbf{1}^T w = 1, w \\succeq 0\\}$ is a polyhedron. That is a textbook **convex QP**.",
  },
  {
    id: "robust-socp",
    visual: "socp",
    title: "Formulation #3 · Robust Design Under Ellipsoidal Noise",
    pills: [{ text: "∀ a ∈ ℰ(ā, P)", tone: "warn" }, { text: "Infinitely Many Constraints" }, { text: "Linear Objective", tone: "teal" }],
    promptMd: "Minimize $c^T x$ subject to $a^T x \\le b$ holding for **every** parameter $a$ in the ellipsoid $\\mathcal{E} = \\{\\bar{a} + Pu : \\|u\\|_2 \\le 1\\}$. Classify and reformulate:",
    choices: [
      { id: "a", label: "**LP** — replace $a$ with its center $\\bar{a}$ and solve $\\bar{a}^T x \\le b$", correct: false },
      { id: "b", label: "**QP** — square both sides directly into $\\|P^T x\\|_2^2 \\le (b - \\bar{a}^T x)^2$", correct: false },
      { id: "c", label: "**SOCP** — take $\\sup_{\\|u\\|_2 \\le 1}(\\bar{a} + Pu)^T x$ to get the exact cone constraint $\\bar{a}^T x + \\|P^T x\\|_2 \\le b$", correct: true },
      { id: "d", label: "**Nonconvex** — enforcing infinitely many inequalities cannot yield a convex set", correct: false },
    ],
    explanation: "By Cauchy-Schwarz, $\\sup_{\\|u\\|_2 \\le 1} u^T (P^T x) = \\|P^T x\\|_2$, collapsing infinitely many halfspaces into the single **second-order cone (SOCP)** constraint $\\|P^T x\\|_2 \\le b - \\bar{a}^T x$. (Squaring breaks equivalence whenever $b - \\bar{a}^T x < 0$.)",
  },
  {
    id: "lambda-max-sdp",
    visual: "sdp",
    title: "Formulation #4 · Minimum Spectral Growth Rate",
    pills: [{ text: "A(x) = A₀ + ∑ xᵢAᵢ ∈ Sⁿ" }, { text: "Spectral Objective", tone: "teal" }, { text: "n × n Matrices" }],
    promptMd: "A control engineer minimizes the largest eigenvalue $\\min_{x \\in \\mathbb{R}^k} \\lambda_{\\max}\\!\\left(A_0 + \\sum_{i=1}^k x_i A_i\\right)$ where every $A_i \\in \\mathbb{S}^n$. Pick the exact class and reformulation:",
    choices: [
      { id: "a", label: "**SDP** — introduce epigraph $t \\in \\mathbb{R}$ and solve $\\min t$ s.t. $tI - A(x) \\succeq 0$", correct: true },
      { id: "b", label: "**QP** — minimize $\\operatorname{tr}(A(x)^2)$ as an exact substitute for $\\lambda_{\\max}(A(x))$", correct: false },
      { id: "c", label: "**SOCP** — rewrite $\\lambda_{\\max}(A(x)) \\le t$ as a single Euclidean norm bound for any $n$", correct: false },
      { id: "d", label: "**Nonconvex** — eigenvalues are nonlinear roots of a degree-$n$ characteristic polynomial", correct: false },
    ],
    explanation: "Because $\\lambda_{\\max}(A) \\le t \\iff v^T(tI - A)v \\ge 0\\;\\forall v \\iff tI - A \\succeq 0$, minimizing $\\lambda_{\\max}(A(x))$ is an exact **Semidefinite Program (SDP)** with one linear matrix inequality (LMI).",
  },
  {
    id: "posynomial-gp",
    visual: "gp",
    title: "Formulation #5 · Gate-Sizing Delay & Power Budget",
    pills: [{ text: "x₁, x₂ > 0" }, { text: "Monomial & Posynomial", tone: "teal" }, { text: "Looks Nonconvex in x", tone: "warn" }],
    promptMd: "Size transistor widths $x_1, x_2 > 0$ via $\\min_{x \\succ 0} x_1^{-1} x_2^{-1}$ subject to $2 x_1 x_2 + x_1^2 \\le 10$. What is its canonical class and exact convex form?",
    choices: [
      { id: "a", label: "**Nonconvex** — products like $x_1 x_2$ have indefinite Hessians so no convex form exists", correct: false },
      { id: "b", label: "**LP** — linearize $x_1 x_2$ around $(1, 1)$ to obtain an exact global LP", correct: false },
      { id: "c", label: "**QP** — rewrite $2x_1 x_2 + x_1^2 \\le 10$ directly as a convex quadratic constraint in $x$", correct: false },
      { id: "d", label: "**GP** — set $y_i = \\log x_i$ and take logs: $\\min (-y_1 - y_2)$ s.t. $\\log(2e^{y_1+y_2} + e^{2y_1}) \\le \\log 10$", correct: true },
    ],
    explanation: "Positive coefficients with arbitrary real powers define a **Geometric Program (GP)**. Although $x_1 x_2$ is nonconvex in $x$, substituting $y_i = \\log x_i$ turns every monomial into an affine function and every posynomial into convex **log-sum-exp**.",
  },
  {
    id: "cardinality-l0",
    visual: "nonconvex",
    title: "Formulation #6 · Sparse k-Sensor Selection",
    pills: [{ text: "‖x‖₀ ≤ k", tone: "warn" }, { text: "Least-Squares Fit" }, { text: "Cardinality Limit", tone: "warn" }],
    promptMd: "Select at most $k$ active sensors by solving $\\min_{x \\in \\mathbb{R}^n} \\|Ax - b\\|_2^2$ subject to $\\operatorname{card}(x) = \\|x\\|_0 \\le k$. Diagnose its convexity and standard surrogate:",
    choices: [
      { id: "a", label: "**LP** — replace $\\|x\\|_0 \\le k$ with $2n$ linear inequalities without losing exactness", correct: false },
      { id: "b", label: "**SOCP** — the cardinality ball $\\{x : \\|x\\|_0 \\le k\\}$ is a second-order cone", correct: false },
      { id: "c", label: "**Nonconvex** — averaging two $k$-sparse vectors breaks sparsity; relax $\\|x\\|_0$ to the convex $\\ell_1$ norm", correct: true },
      { id: "d", label: "**SDP** — cardinality constraints are linear matrix inequalities in $\\mathbb{S}_+^n$", correct: false },
    ],
    explanation: "For $k = 1$, $(1, 0)$ and $(0, 1)$ are feasible, yet their midpoint $(0.5, 0.5)$ has $2$ nonzeros — proving the feasible set is **Nonconvex** (and NP-hard). Replacing $\\|x\\|_0$ with $\\|x\\|_1$ yields the tightest convex relaxation (**Lasso QP**).",
  },
];

function ClassDiagram({ kind }: { kind: ClassVisual }) {
  if (kind === "lp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Epigraph of absolute value formed by two linear halfspaces">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Polyhedral Epigraph of |r|</text>
        <line x1={28} y1={150} x2={244} y2={150} stroke="var(--border)" strokeWidth={1.3} />
        <line x1={136} y1={34} x2={136} y2={162} stroke="var(--border)" strokeWidth={1.3} />
        <polygon points="56,70 136,150 216,70 216,38 56,38" fill="color-mix(in oklab, var(--cb-teal) 15%, transparent)" />
        <line x1={56} y1={70} x2={136} y2={150} stroke="var(--cb-teal)" strokeWidth={2.3} />
        <line x1={136} y1={150} x2={216} y2={70} stroke="var(--cb-teal)" strokeWidth={2.3} />
        <circle cx={168} cy={88} r={4.5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.5} />
        <text x={176} y={84} style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 600 }}>(rᵢ, tᵢ)</text>
        <text x={242} y={166} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>residual r = aᵢᵀx − bᵢ</text>
        <text x={144} y={44} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>t ≥ |r|</text>
        <rect x={274} y={36} width={248} height={126} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={290} y={60} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Epigraph Split per Residual</text>
        <text x={290} y={86} style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontFamily: "var(--font-mono)" }}>aᵢᵀx − bᵢ ≤ +tᵢ</text>
        <text x={290} y={108} style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontFamily: "var(--font-mono)" }}>aᵢᵀx − bᵢ ≥ −tᵢ</text>
        <text x={290} y={134} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Linear objective ∑ tᵢ over 2m halfspaces</text>
        <text x={290} y={150} style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 600 }}>Zero approximation error</text>
      </svg>
    );
  }
  if (kind === "qp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Quadratic risk ellipses touching the linear probability simplex">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Quadratic Risk Contours on Simplex Δ₂</text>
        <line x1={48} y1={154} x2={236} y2={154} stroke="var(--border)" strokeWidth={1.3} />
        <line x1={48} y1={34} x2={48} y2={154} stroke="var(--border)" strokeWidth={1.3} />
        <ellipse cx={148} cy={88} rx={72} ry={34} transform="rotate(-24 148 88)" fill="none" stroke="var(--cb-teal)" strokeWidth={1.3} opacity={0.45} />
        <ellipse cx={148} cy={88} rx={48} ry={22} transform="rotate(-24 148 88)" fill="none" stroke="var(--cb-teal)" strokeWidth={1.7} opacity={0.75} />
        <ellipse cx={148} cy={88} rx={24} ry={11} transform="rotate(-24 148 88)" fill="color-mix(in oklab, var(--cb-teal) 14%, transparent)" stroke="var(--cb-teal)" strokeWidth={2} />
        <line x1={48} y1={52} x2={196} y2={154} stroke="var(--cb-amber)" strokeWidth={2.6} />
        <circle cx={126} cy={106} r={5} fill="var(--cb-sage)" stroke="var(--card)" strokeWidth={1.6} />
        <text x={110} y={124} style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 700 }}>w*</text>
        <text x={200} y={168} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>w₁</text>
        <text x={32} y={42} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>w₂</text>
        <rect x={274} y={36} width={248} height={126} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={290} y={60} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Canonical Structure</text>
        <text x={290} y={86} style={{ fill: "var(--cb-teal)", fontSize: 11, fontFamily: "var(--font-mono)" }}>Hessian = 2Σ ≽ 0 (convex)</text>
        <text x={290} y={110} style={{ fill: "var(--cb-amber)", fontSize: 11, fontFamily: "var(--font-mono)" }}>w₁ + … + wₙ = 1, w ≥ 0</text>
        <text x={290} y={136} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Quadratic bowl + polyhedral feasible set</text>
        <text x={290} y={152} style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 600 }}>Unique global minimum if Σ ≻ 0</text>
      </svg>
    );
  }
  if (kind === "socp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Uncertainty ellipsoid mapping into a Lorentz second-order cone">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Ellipsoidal Uncertainty → Second-Order Cone</text>
        <ellipse cx={120} cy={104} rx={68} ry={40} transform="rotate(-18 120 104)" fill="color-mix(in oklab, var(--cb-amber) 14%, transparent)" stroke="var(--cb-amber)" strokeWidth={2} />
        <circle cx={120} cy={104} r={3.5} fill="var(--foreground)" />
        <line x1={120} y1={104} x2={176} y2={78} stroke="var(--cb-rose)" strokeWidth={2} />
        <circle cx={176} cy={78} r={4.5} fill="var(--cb-rose)" />
        <text x={108} y={120} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>ā</text>
        <text x={170} y={66} style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 600 }}>worst a ∈ ℰ</text>
        <text x={120} y={168} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>a = ā + Pu, ‖u‖₂ ≤ 1</text>
        <line x1={212} y1={104} x2={266} y2={104} stroke="var(--muted-foreground)" strokeWidth={1.8} />
        <polygon points="266,99 276,104 266,109" fill="var(--muted-foreground)" />
        <polygon points="396,156 322,58 470,58" fill="color-mix(in oklab, var(--cb-teal) 14%, transparent)" stroke="var(--cb-teal)" strokeWidth={1.8} />
        <ellipse cx={396} cy={58} rx={74} ry={16} fill="color-mix(in oklab, var(--cb-teal) 20%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.8} />
        <text x={396} y={114} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>‖Pᵀx‖₂ ≤ b − āᵀx</text>
        <text x={396} y={172} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Lorentz Ice-Cream Cone Qⁿ⁺¹</text>
      </svg>
    );
  }
  if (kind === "sdp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Maximum eigenvalue epigraph and positive semidefinite cone LMI">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Pointwise Max Eigenvalue &amp; PSD Cone S₊ⁿ</text>
        <line x1={32} y1={154} x2={244} y2={154} stroke="var(--border)" />
        <path d="M 38 134 Q 136 96 236 52" fill="none" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="4 3" />
        <path d="M 38 56 Q 136 96 236 138" fill="none" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="4 3" />
        <path d="M 38 56 Q 100 84 136 95 Q 174 82 236 52" fill="none" stroke="var(--cb-teal)" strokeWidth={2.6} />
        <line x1={38} y1={72} x2={236} y2={72} stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="5 3" />
        <text x={236} y={44} textAnchor="end" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 600 }}>λmax(A(x))</text>
        <text x={44} y={67} style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 600 }}>epigraph t</text>
        <text x={138} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>sup over ‖v‖₂ = 1 of vᵀA(x)v</text>
        <rect x={274} y={36} width={248} height={126} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={290} y={60} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Linear Matrix Inequality (LMI)</text>
        <text x={290} y={88} style={{ fill: "var(--cb-teal)", fontSize: 12, fontWeight: 700, fontFamily: "var(--font-mono)" }}>tI − A₀ − ∑ xᵢAᵢ ≽ 0</text>
        <text x={290} y={114} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Affine slice of the convex PSD cone S₊ⁿ</text>
        <text x={290} y={136} style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 600 }}>Exact for every matrix size n × n</text>
        <text x={290} y={152} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Strict superset of LP, QP, and SOCP</text>
      </svg>
    );
  }
  if (kind === "gp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Logarithmic change of variables converting a posynomial into convex log-sum-exp">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Log Change of Variables: Posynomial → Convex Log-Sum-Exp</text>
        <rect x={16} y={34} width={202} height={134} rx={8} fill="var(--card)" stroke="var(--border)" />
        <text x={117} y={54} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11, fontWeight: 600 }}>Raw x &gt; 0 Space</text>
        <path d="M 38 66 Q 62 128 196 146" fill="none" stroke="var(--cb-amber)" strokeWidth={2.2} />
        <text x={117} y={102} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11, fontFamily: "var(--font-mono)" }}>2x₁x₂ + x₁² ≤ 10</text>
        <text x={117} y={156} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Product x₁x₂ looks nonconvex</text>
        <line x1={226} y1={100} x2={302} y2={100} stroke="var(--cb-teal)" strokeWidth={2} />
        <polygon points="302,95 312,100 302,105" fill="var(--cb-teal)" />
        <text x={268} y={88} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>yᵢ = log xᵢ</text>
        <text x={268} y={118} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>+ take log</text>
        <rect x={320} y={34} width={204} height={134} rx={8} fill="color-mix(in oklab, var(--cb-teal) 8%, var(--card))" stroke="var(--cb-teal)" />
        <text x={422} y={54} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 700 }}>Convex y = log x Space</text>
        <path d="M 342 138 Q 410 132 496 66" fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} />
        <text x={422} y={102} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}>log(2eʸ¹⁺ʸ² + e²ʸ¹) ≤ log 10</text>
        <text x={422} y={156} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 10.5, fontWeight: 600 }}>Exact convex log-sum-exp!</text>
      </svg>
    );
  }
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Nonconvex 1-sparse coordinate axes failing midpoint chord test versus L1 diamond">
      <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Cardinality Set ‖x‖₀ ≤ 1 Fails Midpoint Test</text>
      <polygon points="140,42 208,104 140,166 72,104" fill="color-mix(in oklab, var(--cb-teal) 10%, transparent)" stroke="var(--cb-teal)" strokeWidth={1.3} strokeDasharray="4 3" />
      <line x1={52} y1={104} x2={228} y2={104} stroke="var(--cb-amber)" strokeWidth={3} />
      <line x1={140} y1={34} x2={140} y2={172} stroke="var(--cb-amber)" strokeWidth={3} />
      <line x1={140} y1={42} x2={208} y2={104} stroke="var(--cb-rose)" strokeWidth={2} strokeDasharray="4 3" />
      <circle cx={140} cy={42} r={4.8} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.4} />
      <circle cx={208} cy={104} r={4.8} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.4} />
      <circle cx={174} cy={73} r={5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.5} />
      <text x={184} y={68} style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>(½, ½) ∉ S!</text>
      <rect x={274} y={36} width={248} height={126} rx={8} fill="var(--card)" stroke="var(--border)" />
      <text x={290} y={60} style={{ fill: "var(--cb-rose)", fontSize: 11.5, fontWeight: 700 }}>Combinatorial / Nonconvex</text>
      <text x={290} y={86} style={{ fill: "var(--foreground)", fontSize: 10.5 }}>• (1, 0) and (0, 1) have ‖x‖₀ = 1</text>
      <text x={290} y={108} style={{ fill: "var(--cb-rose)", fontSize: 10.5 }}>• Midpoint (½, ½) has ‖x‖₀ = 2 &gt; 1</text>
      <text x={290} y={134} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Convex hull on unit box → ℓ₁ ball</text>
      <text x={290} y={152} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Standard relaxation: Lasso (QP)</text>
    </svg>
  );
}

export function CvxProblemClassifierGame({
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

  const cur = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  const submitChoice = (ch: ClassifierChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Convex Optimization Mini-Game · Canonical Hierarchy</span></div>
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
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You navigated the entire canonical convex hierarchy — LP epigraphs, Markowitz QPs, ellipsoidal SOCPs, eigenvalue LMIs (SDP), log-transformed Geometric Programs, and nonconvex cardinality relaxations."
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
          <div className="cb-game-stage"><ClassDiagram kind={cur.visual} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Canonical problem class options">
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Formulation"}</span>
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
