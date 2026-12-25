import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, RotateCcw, Scale, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface ProofBlock { id: string; tag: string; labelMd: string; isTrap?: boolean }
interface ProofRound {
  id: string;
  title: string;
  strategy: string;
  theoremSvg: string;
  promptMd: string;
  blocks: readonly ProofBlock[];
  solutionIds: readonly [string, string, string];
  trapName: string;
  explanation: string;
}

const TAP = { minHeight: 44 };
const KEYS = ["A", "B", "C", "D"] as const;

const ROUNDS: readonly ProofRound[] = [
  {
    id: "direct-parity",
    title: "Theorem 1 · Sum of Two Odd Integers",
    strategy: "DIRECT PROOF",
    theoremSvg: "m, n odd ⇒ m + n even",
    promptMd: "Assemble a **3-step direct proof** that if $m, n \\in \\mathbb{Z}$ are odd, then $m + n$ is even. Click 3 blocks in exact logical order and reject the **variable-collision trap**.",
    blocks: [
      { id: "b2", tag: "Factor sum", labelMd: "Add both expressions: $m + n = (2j + 1) + (2k + 1) = 2(j + k + 1)$." },
      { id: "trap", tag: "Same k trap", labelMd: "Write $m = 2k + 1$ and $n = 2k + 1$ using the same integer $k$, giving $m + n = 4k + 2$.", isTrap: true },
      { id: "b1", tag: "Distinct j, k", labelMd: "Assume $m, n \\in \\mathbb{Z}$ are odd; pick **independent** $j, k \\in \\mathbb{Z}$ with $m = 2j + 1$ and $n = 2k + 1$." },
      { id: "b3", tag: "Conclude even", labelMd: "Since $j + k + 1 \\in \\mathbb{Z}$, $m + n$ is twice an integer, so $m + n$ is even." },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "Variable collision (forces m = n)",
    explanation: "Using the same symbol $k$ for both $m$ and $n$ silently restricts the proof to $m = n$. Instantiating **distinct** witnesses $j, k$ proves $m + n = 2(j + k + 1)$ for *every* pair of odd integers.",
  },
  {
    id: "contrapositive-sq",
    title: "Theorem 2 · Even Square Implies Even Root",
    strategy: "CONTRAPOSITIVE",
    theoremSvg: "n² even ⇒ n even",
    promptMd: "Assemble a **3-step contrapositive proof** ($\\neg Q \\to \\neg P$) for: *if $n^2$ is even, then $n$ is even.* Reject the **converse trap**.",
    blocks: [
      { id: "b1", tag: "Assume n odd", labelMd: "Prove the contrapositive: assume $n$ is odd, so $n = 2k + 1$ for some $k \\in \\mathbb{Z}$." },
      { id: "trap", tag: "Converse trap", labelMd: "Assume $n$ is even ($n = 2k$); then $n^2 = 4k^2 = 2(2k^2)$ is even, completing the proof.", isTrap: true },
      { id: "b3", tag: "Apply ¬Q→¬P", labelMd: "Since $2k^2 + 2k \\in \\mathbb{Z}$, $n^2$ is odd; by contraposition, $n^2$ even $\\implies n$ even." },
      { id: "b2", tag: "Expand (2k+1)²", labelMd: "Square both sides: $n^2 = (2k + 1)^2 = 4k^2 + 4k + 1 = 2(2k^2 + 2k) + 1$." },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "Converse fallacy (proves Q → P)",
    explanation: "Assuming $n$ is even proves the **converse** ($n \\text{ even} \\to n^2 \\text{ even}$), not the target statement! The **contrapositive** ($n \\text{ odd} \\to n^2 \\text{ odd}$) is logically equivalent to the goal.",
  },
  {
    id: "contradiction-sqrt2",
    title: "Theorem 3 · Irrationality of √2",
    strategy: "CONTRADICTION",
    theoremSvg: "√2 ∉ ℚ (lowest terms)",
    promptMd: "Assemble the **3-step proof by contradiction** that $\\sqrt{2} \\notin \\mathbb{Q}$. Reject the **circular-reasoning trap**.",
    blocks: [
      { id: "b3", tag: "Contradict gcd=1", labelMd: "Both $p$ and $q$ are divisible by $2$, contradicting $\\gcd(p, q) = 1$; thus $\\sqrt{2} \\notin \\mathbb{Q}$." },
      { id: "b1", tag: "Assume p/q", labelMd: "Suppose $\\sqrt{2} = p/q$ for integers $p, q$ with $q \\neq 0$ reduced to lowest terms, $\\gcd(p, q) = 1$." },
      { id: "trap", tag: "Circular trap", labelMd: "Assume $\\sqrt{2}$ is irrational; hence no integers satisfy $p^2 = 2q^2$, so $\\sqrt{2} \\notin \\mathbb{Q}$.", isTrap: true },
      { id: "b2", tag: "Show 2|p & 2|q", labelMd: "Then $p^2 = 2q^2$ is even, so $p = 2k$; substituting gives $2q^2 = 4k^2 \\implies q^2 = 2k^2$, so $q$ is even." },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "Circular reasoning (assumes goal)",
    explanation: "Assuming $\\sqrt{2}$ is irrational begs the question! Contradiction assumes the **negation** ($\\sqrt{2} = p/q$ with $\\gcd(p, q) = 1$) and forces both $p$ and $q$ to share factor $2$.",
  },
  {
    id: "disjunction-zero",
    title: "Theorem 4 · Zero-Product Property",
    strategy: "DISJUNCTIVE GOAL",
    theoremSvg: "xy = 0 ⇒ x = 0 ∨ y = 0",
    promptMd: "Assemble a **3-step proof** of the disjunctive goal $x = 0 \\lor y = 0$ from $xy = 0$ over $\\mathbb{R}$. Reject the **unguarded division trap**.",
    blocks: [
      { id: "trap", tag: "Divide by 0 trap", labelMd: "Divide both sides of $xy = 0$ by $x$ immediately to get $y = 0/x = 0$, proving $y = 0$.", isTrap: true },
      { id: "b2", tag: "Invert x ≠ 0", labelMd: "Because $x \\neq 0$, the reciprocal $x^{-1} \\in \\mathbb{R}$ exists; multiply both sides of $xy = 0$ by $x^{-1}$." },
      { id: "b1", tag: "Assume ¬(x=0)", labelMd: "Assume $xy = 0$. To prove $x = 0 \\lor y = 0$, assume the first disjunct fails: $x \\neq 0$." },
      { id: "b3", tag: "Derive y = 0", labelMd: "By associativity, $y = (x^{-1}x)y = x^{-1}(xy) = x^{-1}\\cdot 0 = 0$, completing the proof." },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "Division by zero without guard",
    explanation: "Dividing by $x$ without first assuming $x \\neq 0$ fails whenever $x = 0$. To prove $A \\lor B$, assume $\\neg A$ ($x \\neq 0$) and deduce $B$ ($y = 0$): now $x^{-1}$ is legally guaranteed.",
  },
  {
    id: "euclid-primes",
    title: "Theorem 5 · Euclid's Infinitude of Primes",
    strategy: "EUCLID REDUCTION",
    theoremSvg: "Infinitely many primes",
    promptMd: "Assemble Euclid's **3-step contradiction proof** that primes are infinite. Reject the **composite-$N$ misconception**.",
    blocks: [
      { id: "b1", tag: "Build N = Πp + 1", labelMd: "Suppose only finitely many primes $p_1, \\dots, p_k$ exist, and form $N = p_1 p_2 \\cdots p_k + 1 > 1$." },
      { id: "b2", tag: "Pick prime q | N", labelMd: "Since $N > 1$, some prime $q$ divides $N$; by our finite list, $q = p_i$ for some $i$, so $q \\mid (p_1 \\cdots p_k)$." },
      { id: "trap", tag: "N-is-prime trap", labelMd: "Because $N$ leaves remainder $1$ upon division by every $p_i$, $N$ itself is always a new prime.", isTrap: true },
      { id: "b3", tag: "Force q | 1", labelMd: "Then $q \\mid (N - p_1 \\cdots p_k) = 1$, impossible for a prime $q \\ge 2$; hence infinitely many primes exist." },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "False claim that Πpᵢ + 1 is always prime",
    explanation: "$N = p_1 \\cdots p_k + 1$ is **not** always prime ($2\\cdot 3\\cdot 5\\cdot 7\\cdot 11\\cdot 13 + 1 = 30031 = 59 \\times 509$)! Euclid's proof only requires $N > 1$ to have *some* prime divisor $q$, which forces $q \\mid 1$.",
  },
  {
    id: "unique-zero",
    title: "Theorem 6 · Uniqueness of Additive Identity",
    strategy: "EXISTENCE + ∃!",
    theoremSvg: "∃! x ∈ ℝ: a + x = a",
    promptMd: "Assemble a **3-step existence-and-uniqueness proof** ($\\exists! x$) that for each $a \\in \\mathbb{R}$, a unique $x \\in \\mathbb{R}$ satisfies $a + x = a$. Reject the **example-only trap**.",
    blocks: [
      { id: "b2", tag: "Two solutions", labelMd: "Uniqueness: suppose $x_1, x_2 \\in \\mathbb{R}$ both satisfy $a + x_1 = a$ and $a + x_2 = a$." },
      { id: "b1", tag: "Witness x = 0", labelMd: "Existence: exhibit $x = 0 \\in \\mathbb{R}$; directly, $a + 0 = a$ holds for arbitrary $a$." },
      { id: "b3", tag: "Force x₁ = x₂", labelMd: "Equating gives $a + x_1 = a + x_2$; subtracting $a$ yields $x_1 = x_2$, proving $\\exists! x$." },
      { id: "trap", tag: "Example trap", labelMd: "Check $a = 5$: $5 + 0 = 5$ works whereas $5 + 1 \\neq 5$, so $x = 0$ is unique for every $a$.", isTrap: true },
    ],
    solutionIds: ["b1", "b2", "b3"],
    trapName: "Proof by single example (ignores arbitrary a)",
    explanation: "Checking $a = 5$ and one rival $x = 1$ proves neither universal validity nor uniqueness. A valid $\\exists!$ proof gives a general witness ($x = 0$) and proves all solutions $x_1, x_2$ must coincide.",
  },
];

function ProofBlueprintSvg({
  round,
  picked,
  submitted,
}: {
  round: ProofRound;
  picked: string[];
  submitted: { correct: boolean; reason: string } | null;
}) {
  const blockMap = new Map(round.blocks.map((b, i) => [b.id, { block: b, key: KEYS[i] }]));
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 156" role="img" aria-label={`Structured proof blueprint for ${round.title}`}>
      <rect x={12} y={10} width={132} height={24} rx={5} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" strokeWidth={1.1} />
      <text x={78} y={26} textAnchor="middle" fontSize="10.5" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>{round.strategy}</text>
      <text x={156} y={26} fontSize="12" fontWeight={600} style={{ fill: "var(--foreground)" }}>Goal: {round.theoremSvg}</text>

      {[0, 1, 2].map((slot) => {
        const x = 14 + slot * 150;
        const pid = picked[slot];
        const entry = pid ? blockMap.get(pid) : null;
        const isTrap = Boolean(entry?.block.isTrap);
        const isRight = Boolean(submitted) && pid === round.solutionIds[slot];
        const isWrong = Boolean(submitted) && !isRight;
        const stroke = isRight ? "var(--cb-sage)" : isWrong ? "var(--cb-rose)" : entry ? "var(--cb-teal)" : "var(--border)";
        const fill = isRight ? "var(--cb-sage-soft)" : isWrong ? "var(--cb-rose-soft)" : entry ? "var(--cb-teal-soft)" : "var(--card)";
        return (
          <g key={`sl-${slot}`}>
            <rect x={x} y={50} width={128} height={74} rx={8} fill={fill} stroke={stroke} strokeWidth={entry || submitted ? 1.6 : 1.1} strokeDasharray={!entry && !submitted ? "4 3" : undefined} />
            <text x={x + 64} y={70} textAnchor="middle" fontSize="10.5" fontWeight={700} style={{ fill: entry ? stroke : "var(--muted-foreground)" }}>STEP {slot + 1} {entry ? `· [${entry.key}]` : ""}</text>
            <text x={x + 64} y={92} textAnchor="middle" fontSize="11.5" fontWeight={600} style={{ fill: entry ? "var(--foreground)" : "var(--muted-foreground)" }}>{entry ? entry.block.tag : "Select block"}</text>
            <text x={x + 64} y={111} textAnchor="middle" fontSize="10" style={{ fill: isRight ? "var(--cb-sage)" : isWrong ? "var(--cb-rose)" : "var(--muted-foreground)" }}>
              {submitted ? (isTrap ? "TRAP!" : isRight ? "Valid ✓" : "Out of order") : entry ? "Placed" : "Empty slot"}
            </text>
            <line x1={x + 128} y1={87} x2={x + 148} y2={87} stroke={stroke} strokeWidth={1.6} />
            <polygon points={`${x + 150},87 ${x + 143},83 ${x + 143},91`} fill={stroke} />
          </g>
        );
      })}

      <rect x={464} y={58} width={62} height={58} rx={8} fill={submitted?.correct ? "var(--cb-sage-soft)" : submitted ? "var(--cb-rose-soft)" : "var(--card)"} stroke={submitted?.correct ? "var(--cb-sage)" : submitted ? "var(--cb-rose)" : "var(--border)"} strokeWidth={1.5} />
      <text x={495} y={84} textAnchor="middle" fontSize="12" fontWeight={700} style={{ fill: submitted?.correct ? "var(--cb-sage)" : submitted ? "var(--cb-rose)" : "var(--muted-foreground)" }}>⊢ QED</text>
      <text x={495} y={102} textAnchor="middle" fontSize="10" style={{ fill: "var(--muted-foreground)" }}>{submitted ? (submitted.correct ? "Airtight" : "Broken") : `${picked.length}/3`}</text>
      <text x={14} y={145} fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>
        {submitted ? `Rejected trap: ${round.trapName}` : "Tap candidate blocks below in logical order (tap again to unslot)."}
      </text>
    </svg>
  );
}

export function DmProofArchitectGame({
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
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; reason: string }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => { setPicked([]); setSubmitted(null); }, [roundIdx]);

  const toggleBlock = (id: string) => {
    if (submitted) return;
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev));
  };

  const verifyProof = () => {
    if (submitted || picked.length !== 3) return;
    const usedTrap = picked.some((id) => round.blocks.find((b) => b.id === id)?.isTrap);
    const exactOrder = round.solutionIds.every((id, i) => picked[i] === id);
    const ok = !usedTrap && exactOrder;
    const reason = ok
      ? `**Airtight deduction!** ${round.explanation}`
      : usedTrap
        ? `**Logical trap detected (${round.trapName})!** ${round.explanation}`
        : `**Valid steps, wrong deductive order!** Check which hypothesis must be instantiated before algebraic expansion. ${round.explanation}`;
    setSubmitted({ correct: ok, reason });
    setScore((s) => (ok ? s + 1 : s));
    setStreak((st) => (ok ? st + 1 : 0));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => { setRoundIdx(0); setScore(0); setStreak(0); setPicked([]); setSubmitted(null); setDone(false); };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Scale size={13} aria-hidden /><span>Discrete Math Mini-Game · Proof Architect</span></div>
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
          summary="You assembled direct, contrapositive, contradiction, disjunctive, Euclid-prime, and uniqueness proofs while rejecting variable-collision, converse, circular, and zero-division traps."
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{round.title}</span>
            <span className="cb-pill cb-pill-teal">{round.strategy}</span>
          </div>
          <div className="cb-game-stage"><ProofBlueprintSvg round={round} picked={picked} submitted={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="Candidate proof blocks">
            {round.blocks.map((blk, idx) => {
              const slotIdx = picked.indexOf(blk.id);
              const isSelected = slotIdx >= 0;
              const solIdx = round.solutionIds.indexOf(blk.id);
              const state = !submitted ? (isSelected ? "selected" : "idle") : blk.isTrap ? (isSelected ? "wrong" : "idle") : slotIdx === solIdx ? "correct" : "wrong";
              return (
                <button key={blk.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => toggleBlock(blk.id)}>
                  <span className="cb-ex-key">{isSelected ? `${slotIdx + 1}` : KEYS[idx]}</span>
                  <div className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{blk.labelMd}</Markdown></div>
                  {submitted && !blk.isTrap && <span className="cb-pill cb-pill-success cb-tabular">Step {solIdx + 1}</span>}
                  {submitted && blk.isTrap && <span className="cb-pill cb-pill-warn">Trap</span>}
                </button>
              );
            })}
          </div>

          {!submitted && (
            <div className="cb-deck-actions">
              <button type="button" className="cb-btn cb-btn-primary" style={TAP} disabled={picked.length !== 3} onClick={verifyProof}>Verify 3-Step Proof</button>
              <button type="button" className="cb-btn" style={TAP} disabled={picked.length === 0} onClick={() => setPicked([])}><RotateCcw size={13} aria-hidden /><span>Clear Slots</span></button>
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{submitted.reason}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Proof Score" : "Next Theorem"}</span>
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
