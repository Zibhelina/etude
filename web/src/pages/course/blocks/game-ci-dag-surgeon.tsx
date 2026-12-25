import { useId, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface GNode {
  id: string; label: string; sub: string; x: number; y: number;
  subPos: "top" | "bottom"; kind: "treat" | "outcome" | "obs" | "unobs";
}
interface GEdge { from: string; to: string; kind: "causal" | "backdoor" | "trap" }
interface Choice { id: string; label: string; correct: boolean }
interface DagCase {
  id: string; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  nodes: GNode[]; edges: GEdge[]; validSet: string[]; trapSet: string[];
  promptMd: string; choices: Choice[]; explanation: string;
}

const TAP = { minHeight: 44 };
const R = 17;

const CASES: DagCase[] = [
  {
    id: "conf-med", title: "Case #1 · Job Training & Certification",
    pills: [{ text: "Goal: Total Effect D → Y", tone: "teal" }, { text: "X Pre-Tx · M Post-Tx" }],
    nodes: [
      { id: "X", label: "X", sub: "Prior Skills", x: 270, y: 54, subPos: "top", kind: "obs" },
      { id: "D", label: "D", sub: "Training", x: 108, y: 112, subPos: "bottom", kind: "treat" },
      { id: "M", label: "M", sub: "Certificate", x: 270, y: 154, subPos: "bottom", kind: "obs" },
      { id: "Y", label: "Y", sub: "Earnings", x: 432, y: 112, subPos: "bottom", kind: "outcome" },
    ],
    edges: [
      { from: "X", to: "D", kind: "backdoor" }, { from: "X", to: "Y", kind: "backdoor" },
      { from: "D", to: "Y", kind: "causal" }, { from: "D", to: "M", kind: "causal" }, { from: "M", to: "Y", kind: "causal" },
    ],
    validSet: ["X"], trapSet: ["M"],
    promptMd: "Estimate the **total causal effect** of job training ($D$) on earnings ($Y$). Prior skills ($X$) confound enrollment, while earning a certificate ($M$) is a post-training mediator. Select the minimal valid back-door set:",
    choices: [
      { id: "a", label: "∅ (adjust for nothing)", correct: false },
      { id: "b", label: "{X} only — close D ← X → Y and leave mediator M untouched", correct: true },
      { id: "c", label: "{X, M} — adjust for every observed covariate", correct: false },
      { id: "d", label: "{M} only — isolate the direct training channel", correct: false },
    ],
    explanation: "Adjusting for **$X$** blocks the sole back-door path $D \\leftarrow X \\rightarrow Y$. Conditioning on post-treatment mediator **$M$** violates Pearl's Back-Door Criterion (no descendants of $D$) and blocks the indirect causal gain $D \\to M \\to Y$.",
  },
  {
    id: "mbias", title: "Case #2 · The Pre-Treatment M-Bias Trap",
    pills: [{ text: "U₁, U₂ Unobserved", tone: "warn" }, { text: "M Pre-Treatment" }],
    nodes: [
      { id: "U1", label: "U₁", sub: "Genetics", x: 118, y: 54, subPos: "top", kind: "unobs" },
      { id: "U2", label: "U₂", sub: "Diet", x: 422, y: 54, subPos: "top", kind: "unobs" },
      { id: "M", label: "M", sub: "Lab Panel", x: 270, y: 98, subPos: "bottom", kind: "obs" },
      { id: "D", label: "D", sub: "Statin", x: 118, y: 152, subPos: "bottom", kind: "treat" },
      { id: "Y", label: "Y", sub: "Cardiac Event", x: 422, y: 152, subPos: "bottom", kind: "outcome" },
    ],
    edges: [
      { from: "U1", to: "D", kind: "trap" }, { from: "U1", to: "M", kind: "trap" },
      { from: "U2", to: "M", kind: "trap" }, { from: "U2", to: "Y", kind: "trap" }, { from: "D", to: "Y", kind: "causal" },
    ],
    validSet: [], trapSet: ["M"],
    promptMd: "Baseline lab panel ($M$) is measured **before** statin therapy ($D$), yet it is caused by both unobserved genetics ($U_1$) and unobserved diet ($U_2$). Pick the minimal valid adjustment set:",
    choices: [
      { id: "a", label: "∅ (empty set) — leave pre-treatment collider M unconditioned", correct: true },
      { id: "b", label: "{M} — always control for every pre-treatment covariate", correct: false },
      { id: "c", label: "{M, Y} — stabilize variance across cardiac outcomes", correct: false },
      { id: "d", label: "Not identifiable without observing both U₁ and U₂", correct: false },
    ],
    explanation: "The back-door path $D \\leftarrow U_1 \\rightarrow M \\leftarrow U_2 \\rightarrow Y$ is **already blocked** at collider $M$! Adjusting for $M$ opens that path and injects M-bias—so the empty set $\\emptyset$ is exact and unbiased.",
  },
  {
    id: "post-col", title: "Case #3 · Hospital ICU Selection Collider",
    pills: [{ text: "U Unobserved Frailty", tone: "warn" }, { text: "C Post-Tx ICU Flag", tone: "warn" }],
    nodes: [
      { id: "W", label: "W", sub: "Severity", x: 270, y: 54, subPos: "top", kind: "obs" },
      { id: "D", label: "D", sub: "Antibiotic", x: 108, y: 108, subPos: "bottom", kind: "treat" },
      { id: "Y", label: "Y", sub: "Recovery", x: 432, y: 108, subPos: "bottom", kind: "outcome" },
      { id: "C", label: "C", sub: "ICU Admit", x: 214, y: 154, subPos: "bottom", kind: "obs" },
      { id: "U", label: "U", sub: "Frailty", x: 344, y: 154, subPos: "bottom", kind: "unobs" },
    ],
    edges: [
      { from: "W", to: "D", kind: "backdoor" }, { from: "W", to: "Y", kind: "backdoor" }, { from: "D", to: "Y", kind: "causal" },
      { from: "D", to: "C", kind: "trap" }, { from: "U", to: "C", kind: "trap" }, { from: "U", to: "Y", kind: "trap" },
    ],
    validSet: ["W"], trapSet: ["C"],
    promptMd: "Initial severity ($W$) drives both rapid antibiotics ($D$) and recovery ($Y$). ICU admission ($C$) depends on both $D$ and unobserved frailty ($U \\to Y$). Choose the valid adjustment set:",
    choices: [
      { id: "a", label: "{W, C} — restrict to ICU patients and control for severity", correct: false },
      { id: "b", label: "{C} only — ICU admission summarizes patient risk", correct: false },
      { id: "c", label: "{W} only — close D ← W → Y and do NOT condition on collider C", correct: true },
      { id: "d", label: "∅ — frailty U cancels out automatically", correct: false },
    ],
    explanation: "Controlling for **$W$** closes $D \\leftarrow W \\rightarrow Y$. Because $C$ is a collider on $D \\to C \\leftarrow U \\to Y$, restricting to ICU patients or adding $C$ as a control opens a spurious link between $D$ and unobserved frailty $U$.",
  },
  {
    id: "z-bias", title: "Case #4 · Instrument Bias Amplification (Z-Bias)",
    pills: [{ text: "Z Pure Instrument", tone: "teal" }, { text: "Weak Latent U", tone: "warn" }],
    nodes: [
      { id: "Z", label: "Z", sub: "Proximity", x: 74, y: 126, subPos: "bottom", kind: "obs" },
      { id: "X", label: "X", sub: "Income", x: 214, y: 54, subPos: "top", kind: "obs" },
      { id: "U", label: "U", sub: "Ability", x: 356, y: 54, subPos: "top", kind: "unobs" },
      { id: "D", label: "D", sub: "College", x: 196, y: 132, subPos: "bottom", kind: "treat" },
      { id: "Y", label: "Y", sub: "Wages", x: 438, y: 132, subPos: "bottom", kind: "outcome" },
    ],
    edges: [
      { from: "Z", to: "D", kind: "trap" }, { from: "X", to: "D", kind: "backdoor" }, { from: "X", to: "Y", kind: "backdoor" },
      { from: "U", to: "D", kind: "trap" }, { from: "U", to: "Y", kind: "trap" }, { from: "D", to: "Y", kind: "causal" },
    ],
    validSet: ["X"], trapSet: ["Z"],
    promptMd: "In an OLS regression of wages ($Y$) on college ($D$), family income ($X$) is an observed confounder, ability ($U$) is a mild unobserved confounder, and proximity ($Z \\to D$) is a strong pure predictor of $D$. Which OLS control choice avoids **Z-bias amplification**?",
    choices: [
      { id: "a", label: "Control for {X, Z} to maximize first-stage treatment R²", correct: false },
      { id: "b", label: "Control for {X} only — never put pure instrument Z inside OLS controls", correct: true },
      { id: "c", label: "Control for {Z} only and drop family income X", correct: false },
      { id: "d", label: "Add Z² and Z × X interactions into OLS to absorb U", correct: false },
    ],
    explanation: "Conditioning on pure instrument **$Z$** inside OLS strips away *exogenous* variation in $D$, increasing the share of remaining variance driven by unobserved $U$ and **amplifying bias**! Keep $X$ in OLS (or use $Z$ in 2SLS, never as an OLS control).",
  },
  {
    id: "double-bd", title: "Case #5 · Double Back-Door with Latent Ancestor",
    pills: [{ text: "2 Open Back-Doors", tone: "warn" }, { text: "U Unobserved · M Mediator" }],
    nodes: [
      { id: "A", label: "A", sub: "Site Visits", x: 168, y: 56, subPos: "top", kind: "obs" },
      { id: "U", label: "U", sub: "Intent", x: 270, y: 54, subPos: "top", kind: "unobs" },
      { id: "B", label: "B", sub: "Cart Ready", x: 372, y: 56, subPos: "top", kind: "obs" },
      { id: "D", label: "D", sub: "Ad Shown", x: 88, y: 114, subPos: "bottom", kind: "treat" },
      { id: "M", label: "M", sub: "Ad Click", x: 270, y: 114, subPos: "top", kind: "obs" },
      { id: "Y", label: "Y", sub: "Purchase", x: 452, y: 114, subPos: "bottom", kind: "outcome" },
      { id: "W", label: "W", sub: "Device", x: 270, y: 164, subPos: "bottom", kind: "obs" },
    ],
    edges: [
      { from: "U", to: "A", kind: "backdoor" }, { from: "U", to: "B", kind: "backdoor" },
      { from: "A", to: "D", kind: "backdoor" }, { from: "B", to: "Y", kind: "backdoor" },
      { from: "D", to: "M", kind: "causal" }, { from: "M", to: "Y", kind: "causal" },
      { from: "W", to: "D", kind: "backdoor" }, { from: "W", to: "Y", kind: "backdoor" },
    ],
    validSet: ["W", "A"], trapSet: ["M"],
    promptMd: "To identify the total effect of ad exposure ($D$) on purchase ($Y$) across $D \\to M \\to Y$, you must close **both** $D \\leftarrow W \\rightarrow Y$ and $D \\leftarrow A \\leftarrow U \\rightarrow B \\rightarrow Y$ while $U$ is unobserved. Pick a valid minimal back-door set:",
    choices: [
      { id: "a", label: "{W} only — device type blocks all observed confounding", correct: false },
      { id: "b", label: "{W, M} — control for device and whether the user clicked", correct: false },
      { id: "c", label: "{W, A} — blocks both back-door paths without touching mediator M", correct: true },
      { id: "d", label: "{A, B, M} — control for every upper and middle node", correct: false },
    ],
    explanation: "**$\\{W, A\\}$** (or equivalently $\\{W, B\\}$) is minimal and exact: $W$ blocks $D \\leftarrow W \\rightarrow Y$, $A$ intercepts the latent intent path $D \\leftarrow A \\leftarrow U \\rightarrow B \\rightarrow Y$, and leaving $M$ open preserves the causal effect $D \\to M \\to Y$.",
  },
  {
    id: "desc-col", title: "Case #6 · Descendant-of-Collider Trap",
    pills: [{ text: "C Collider · K Descendant", tone: "warn" }, { text: "X Pre-Tx Confounder" }],
    nodes: [
      { id: "X", label: "X", sub: "Team Size", x: 270, y: 54, subPos: "top", kind: "obs" },
      { id: "D", label: "D", sub: "Remote Work", x: 108, y: 106, subPos: "top", kind: "treat" },
      { id: "Y", label: "Y", sub: "Output", x: 432, y: 106, subPos: "top", kind: "outcome" },
      { id: "C", label: "C", sub: "Badge Swipes", x: 230, y: 158, subPos: "bottom", kind: "obs" },
      { id: "U", label: "U", sub: "Burnout", x: 364, y: 158, subPos: "bottom", kind: "unobs" },
      { id: "K", label: "K", sub: "Cafe Spend", x: 108, y: 162, subPos: "bottom", kind: "obs" },
    ],
    edges: [
      { from: "X", to: "D", kind: "backdoor" }, { from: "X", to: "Y", kind: "backdoor" }, { from: "D", to: "Y", kind: "causal" },
      { from: "D", to: "C", kind: "trap" }, { from: "U", to: "C", kind: "trap" }, { from: "U", to: "Y", kind: "trap" }, { from: "C", to: "K", kind: "trap" },
    ],
    validSet: ["X"], trapSet: ["K", "C"],
    promptMd: "You leave collider badge swipes ($C$) out of the regression, but a colleague adds cafeteria spend ($K$, caused by $C$) alongside team size ($X$). What is the exact minimal valid adjustment set?",
    choices: [
      { id: "a", label: "{X, K} — K is safe because K is not itself a collider", correct: false },
      { id: "b", label: "{X} only — conditioning on descendant K still opens collider C!", correct: true },
      { id: "c", label: "{X, C, K} — control for both collider and descendant together", correct: false },
      { id: "d", label: "∅ — K cancels out team size confounding", correct: false },
    ],
    explanation: "By $d$-separation, conditioning on any **descendant** ($K$) of a collider ($C$) partially pins down $C$ and **re-opens** $D \\to C \\leftarrow U \\to Y$! Adjust strictly for **$\\{X\\}$**.",
  },
];

function DagSurgeonSvg({ spec, submitted }: { spec: DagCase; submitted: boolean }) {
  const uid = useId();
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const valid = new Set(spec.validSet);
  const traps = new Set(spec.trapSet);

  return (
    <svg className="cb-game-svg" viewBox="0 0 540 202" role="img" aria-label={`Causal DAG diagram for ${spec.title}`}>
      <defs>
        {[
          { id: `${uid}-t`, fill: "var(--cb-teal)" },
          { id: `${uid}-a`, fill: "var(--cb-amber)" },
          { id: `${uid}-r`, fill: "var(--cb-rose)" },
          { id: `${uid}-m`, fill: "var(--muted-foreground)" },
        ].map((m) => (
          <marker key={m.id} id={m.id} viewBox="0 0 10 10" refX={8.5} refY={5} markerWidth={6} markerHeight={6} orient="auto-start-reverse">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill={m.fill} />
          </marker>
        ))}
      </defs>

      <text x={14} y={16} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Causal Graph Blueprint</text>
      <text x={526} y={16} textAnchor="end" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>
        <tspan style={{ fill: "var(--cb-teal)" }}>— Causal</tspan>
        <tspan style={{ fill: "var(--cb-amber)" }}>{"  — Back-door"}</tspan>
        <tspan style={{ fill: "var(--muted-foreground)" }}>{"  ○ Dashed = Unobs"}</tspan>
      </text>

      {spec.edges.map((e) => {
        const a = byId.get(e.from)!, b = byId.get(e.to)!;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const col = e.kind === "causal" ? "var(--cb-teal)" : e.kind === "backdoor" ? "var(--cb-amber)" : "var(--muted-foreground)";
        const mk = e.kind === "causal" ? `${uid}-t` : e.kind === "backdoor" ? `${uid}-a` : `${uid}-m`;
        return (
          <line key={`${e.from}-${e.to}`} x1={a.x + ux * (R + 2)} y1={a.y + uy * (R + 2)} x2={b.x - ux * (R + 5)} y2={b.y - uy * (R + 5)} stroke={col} strokeWidth={e.kind === "causal" ? 2.2 : 1.7} strokeDasharray={e.kind === "trap" ? "4 3" : undefined} markerEnd={`url(#${mk})`} />
        );
      })}

      {spec.nodes.map((n) => {
        const isVal = submitted && valid.has(n.id);
        const isTrap = submitted && traps.has(n.id);
        const stroke = isVal ? "var(--cb-sage)" : isTrap ? "var(--cb-rose)" : n.kind === "treat" ? "var(--cb-teal)" : n.kind === "outcome" ? "var(--cb-amber)" : "var(--foreground)";
        const fill = isVal
          ? "color-mix(in oklab, var(--cb-sage) 18%, var(--card))"
          : isTrap
            ? "color-mix(in oklab, var(--cb-rose) 14%, var(--card))"
            : n.kind === "treat"
              ? "color-mix(in oklab, var(--cb-teal) 14%, var(--card))"
              : n.kind === "outcome"
                ? "color-mix(in oklab, var(--cb-amber) 14%, var(--card))"
                : "var(--card)";
        const subY = n.subPos === "top" ? n.y - 23 : n.y + 29;
        return (
          <g key={n.id}>
            {isVal && <rect x={n.x - 22} y={n.y - 22} width={44} height={44} rx={5} fill="none" stroke="var(--cb-sage)" strokeWidth={2} />}
            <circle cx={n.x} cy={n.y} r={R} fill={fill} stroke={stroke} strokeWidth={n.kind === "treat" || n.kind === "outcome" || isVal ? 2 : 1.5} strokeDasharray={n.kind === "unobs" ? "4 3" : undefined} />
            <text x={n.x} y={n.y + 4.5} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12.5, fontWeight: 700 }}>
              {isVal ? `[${n.label}]` : n.label}
            </text>
            <text x={n.x} y={subY} textAnchor="middle" style={{ fill: isTrap ? "var(--cb-rose)" : "var(--muted-foreground)", fontSize: 9.8, fontWeight: isTrap ? 600 : 400 }}>
              {isTrap ? `${n.sub} (skip)` : n.sub}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function CiDagSurgeonGame({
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

  const submitChoice = (ch: Choice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Causal Inference Mini-Game · DAG Surgery</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Graph {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You navigated confounders, downstream mediators, pre-treatment M-bias colliders, post-treatment selection, Z-bias amplification, multi-path latent forks, and collider descendants."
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
          <div className="cb-game-stage"><DagSurgeonSvg spec={cur} submitted={Boolean(submitted)} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Minimal back-door adjustment options">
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Graph"}</span>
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
