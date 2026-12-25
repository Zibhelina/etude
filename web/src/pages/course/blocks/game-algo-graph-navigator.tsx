import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface NavNode { id: string; x: number; y: number; lx?: number; ly?: number; }
interface NavEdge { id: string; u: string; v: string; w: number; }

interface DijkstraRound {
  kind: "dijkstra";
  title: string;
  promptMd: string;
  nodes: NavNode[];
  edges: NavEdge[];
  settled: string[];
  treeEdges: string[];
  dist: Record<string, number | null>;
  answer: string;
  explanation: string;
}

interface KruskalRound {
  kind: "kruskal";
  title: string;
  promptMd: string;
  nodes: NavNode[];
  edges: NavEdge[];
  mstEdges: string[];
  cycleEdges: string[];
  componentsLabel: string;
  answer: string;
  explanation: string;
}

type NavRound = DijkstraRound | KruskalRound;

const NODES_DIJK: NavNode[] = [
  { id: "S", x: 78, y: 128, lx: 30, ly: 132 },
  { id: "A", x: 192, y: 54, lx: 192, ly: 22 },
  { id: "B", x: 192, y: 202, lx: 192, ly: 236 },
  { id: "C", x: 318, y: 128, lx: 318, ly: 164 },
  { id: "D", x: 452, y: 54, lx: 452, ly: 22 },
  { id: "E", x: 452, y: 202, lx: 452, ly: 236 },
];

const NODES_KRUSK_5: NavNode[] = [
  { id: "A", x: 86, y: 62 },
  { id: "B", x: 86, y: 194 },
  { id: "C", x: 270, y: 128 },
  { id: "D", x: 454, y: 62 },
  { id: "E", x: 454, y: 194 },
];

const NODES_KRUSK_6: NavNode[] = [
  { id: "A", x: 82, y: 62 },
  { id: "B", x: 82, y: 194 },
  { id: "C", x: 212, y: 128 },
  { id: "D", x: 328, y: 128 },
  { id: "E", x: 458, y: 194 },
  { id: "F", x: 458, y: 62 },
];

const NAV_ROUNDS: NavRound[] = [
  {
    kind: "dijkstra",
    title: "Dijkstra Min-PQ Pop I",
    promptMd: "Source **$S$** is settled ($d[S]=0$). Tap directly on the **next vertex** Dijkstra pops from the priority queue.",
    nodes: NODES_DIJK,
    edges: [
      { id: "S-A", u: "S", v: "A", w: 4 }, { id: "S-B", u: "S", v: "B", w: 2 }, { id: "S-C", u: "S", v: "C", w: 7 },
      { id: "A-C", u: "A", v: "C", w: 3 }, { id: "B-C", u: "B", v: "C", w: 5 }, { id: "A-D", u: "A", v: "D", w: 6 },
      { id: "C-D", u: "C", v: "D", w: 2 }, { id: "C-E", u: "C", v: "E", w: 4 }, { id: "B-E", u: "B", v: "E", w: 8 },
    ],
    settled: ["S"],
    treeEdges: [],
    dist: { S: 0, A: 4, B: 2, C: 7, D: null, E: null },
    answer: "B",
    explanation: "Vertex **$B$** holds the smallest unsettled distance $d[B] = 2$ in the min-PQ (below $d[A] = 4$ and $d[C] = 7$). Because all edge weights are non-negative, no future detour can undercut $2$.",
  },
  {
    kind: "kruskal",
    title: "Kruskal Safe Edge I",
    promptMd: "Edge **$(A, B)$** ($w=1$) is in the MST. Tap directly on the **next safe edge** Kruskal adds.",
    nodes: NODES_KRUSK_5,
    edges: [
      { id: "A-B", u: "A", v: "B", w: 1 }, { id: "B-C", u: "B", v: "C", w: 2 }, { id: "C-D", u: "C", v: "D", w: 3 },
      { id: "A-C", u: "A", v: "C", w: 4 }, { id: "B-E", u: "B", v: "E", w: 5 }, { id: "A-D", u: "A", v: "D", w: 6 },
      { id: "D-E", u: "D", v: "E", w: 6 }, { id: "C-E", u: "C", v: "E", w: 7 },
    ],
    mstEdges: ["A-B"],
    cycleEdges: [],
    componentsLabel: "{A, B} · {C} · {D} · {E}",
    answer: "B-C",
    explanation: "Edge **$(B, C)$** ($w = 2$) is the globally lightest remaining edge and joins distinct Union-Find sets $\\{A, B\\}$ and $\\{C\\}$ without forming a cycle.",
  },
  {
    kind: "dijkstra",
    title: "Dijkstra Min-PQ Pop II",
    promptMd: "**$S, B, A$** are settled; edge $(A, C)$ just relaxed $d[C]$ down to $6$. Tap the **next vertex** Dijkstra pops.",
    nodes: NODES_DIJK,
    edges: [
      { id: "S-A", u: "S", v: "A", w: 4 }, { id: "S-B", u: "S", v: "B", w: 2 }, { id: "S-C", u: "S", v: "C", w: 8 },
      { id: "A-C", u: "A", v: "C", w: 2 }, { id: "B-C", u: "B", v: "C", w: 5 }, { id: "A-D", u: "A", v: "D", w: 6 },
      { id: "B-E", u: "B", v: "E", w: 3 }, { id: "C-D", u: "C", v: "D", w: 1 }, { id: "C-E", u: "C", v: "E", w: 4 },
    ],
    settled: ["S", "B", "A"],
    treeEdges: ["S-B", "S-A"],
    dist: { S: 0, B: 2, A: 4, E: 5, C: 6, D: 10 },
    answer: "E",
    explanation: "Even though $C$ was just relaxed to $6$, the min-PQ always pops the global minimum unsettled key: **$d[E] = 5$** beats $d[C] = 6$ and $d[D] = 10$.",
  },
  {
    kind: "kruskal",
    title: "Kruskal Cycle Trap",
    promptMd: "MST has **$(A,B), (B,C), (C,D)$**. Watch for cycles — tap the **next safe edge** Kruskal accepts.",
    nodes: NODES_KRUSK_5,
    edges: [
      { id: "A-B", u: "A", v: "B", w: 1 }, { id: "B-C", u: "B", v: "C", w: 2 }, { id: "A-C", u: "A", v: "C", w: 3 },
      { id: "C-D", u: "C", v: "D", w: 4 }, { id: "D-E", u: "D", v: "E", w: 5 }, { id: "C-E", u: "C", v: "E", w: 6 },
      { id: "B-E", u: "B", v: "E", w: 7 },
    ],
    mstEdges: ["A-B", "B-C", "C-D"],
    cycleEdges: ["A-C"],
    componentsLabel: "{A, B, C, D} · {E}",
    answer: "D-E",
    explanation: "Edge $(A, C)$ ($w=3$) is lighter, but `find(A) === find(C)` so it closes cycle $A\\text{–}B\\text{–}C\\text{–}A$. Kruskal rejects it and adds the lightest safe edge **$(D, E)$** ($w=5$).",
  },
  {
    kind: "dijkstra",
    title: "Dijkstra Multi-Hop Beat",
    promptMd: "**$S, A, C$** are settled; $(C, D)$ just lowered $d[D]$ from $9$ to $4$. Tap the **next vertex** popped.",
    nodes: NODES_DIJK,
    edges: [
      { id: "S-A", u: "S", v: "A", w: 1 }, { id: "S-B", u: "S", v: "B", w: 5 }, { id: "S-C", u: "S", v: "C", w: 9 },
      { id: "A-C", u: "A", v: "C", w: 2 }, { id: "B-C", u: "B", v: "C", w: 6 }, { id: "A-D", u: "A", v: "D", w: 8 },
      { id: "C-D", u: "C", v: "D", w: 1 }, { id: "C-E", u: "C", v: "E", w: 3 }, { id: "B-E", u: "B", v: "E", w: 4 },
    ],
    settled: ["S", "A", "C"],
    treeEdges: ["S-A", "A-C"],
    dist: { S: 0, A: 1, C: 3, D: 4, B: 5, E: 6 },
    answer: "D",
    explanation: "Relaxing $(C, D)$ updated $d[D] = 3 + 1 = 4$, pushing **$D$** ahead of $B$ ($5$) and $E$ ($6$) at the top of the priority queue.",
  },
  {
    kind: "kruskal",
    title: "Kruskal Dual-Cycle Forest Bridge",
    promptMd: "Two trees exist: $\\{A,B,C\\}$ and $\\{D,E,F\\}$. Skip internal cycles and tap the **safe bridge edge** Kruskal adds.",
    nodes: NODES_KRUSK_6,
    edges: [
      { id: "A-B", u: "A", v: "B", w: 1 }, { id: "B-C", u: "B", v: "C", w: 2 }, { id: "A-C", u: "A", v: "C", w: 3 },
      { id: "C-D", u: "C", v: "D", w: 4 }, { id: "D-E", u: "D", v: "E", w: 1 }, { id: "E-F", u: "E", v: "F", w: 2 },
      { id: "D-F", u: "D", v: "F", w: 3 }, { id: "B-E", u: "B", v: "E", w: 6 },
    ],
    mstEdges: ["A-B", "B-C", "D-E", "E-F"],
    cycleEdges: ["A-C", "D-F"],
    componentsLabel: "{A, B, C} · {D, E, F}",
    answer: "C-D",
    explanation: "Both weight-$3$ edges $(A, C)$ and $(D, F)$ stay inside already-connected trees. By the Cut Property, Kruskal skips them and merges the forest via bridge **$(C, D)$** ($w=4$).",
  },
];

function buildClickFeedback(round: NavRound, picked: string): { correct: boolean; message: string } {
  if (picked === round.answer) return { correct: true, message: round.explanation };
  if (round.kind === "dijkstra") {
    if (round.settled.includes(picked)) return { correct: false, message: `**${picked}** is already settled — Dijkstra settles each vertex once. ${round.explanation}` };
    const d = round.dist[picked];
    if (d === null) return { correct: false, message: `**${picked}** still has $d[${picked}] = \\infty$ (not yet in the frontier PQ). ${round.explanation}` };
    return { correct: false, message: `**${picked}** has $d[${picked}] = ${d}$, larger than $d[${round.answer}] = ${round.dist[round.answer]}$. ${round.explanation}` };
  }
  const edge = round.edges.find((e) => e.id === picked);
  if (round.mstEdges.includes(picked)) return { correct: false, message: `Edge **(${edge?.u}, ${edge?.v})** is already in the MST. ${round.explanation}` };
  if (round.cycleEdges.includes(picked)) return { correct: false, message: `**Cycle trap!** (${edge?.u}, ${edge?.v}) has weight $${edge?.w}$, but \`find(${edge?.u}) === find(${edge?.v})\`, closing a cycle. ${round.explanation}` };
  const ansEdge = round.edges.find((e) => e.id === round.answer);
  return { correct: false, message: `Edge **(${edge?.u}, ${edge?.v})** ($w=${edge?.w}$) is heavier than safe edge **(${ansEdge?.u}, ${ansEdge?.v})** ($w=${ansEdge?.w}$). ${round.explanation}` };
}

export function AlgoGraphNavigatorGame({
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
  const [picked, setPicked] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ correct: boolean; message: string } | null>(null);
  const [done, setDone] = useState(false);

  const round = NAV_ROUNDS[roundIdx];
  const maxScore = NAV_ROUNDS.length;
  const nodeMap = new Map(round.nodes.map((n) => [n.id, n]));

  useEffect(() => {
    setPicked(null);
    setFeedback(null);
  }, [roundIdx]);

  const handleSelect = (id: string) => {
    if (feedback) return;
    const result = buildClickFeedback(round, id);
    setPicked(id);
    setFeedback(result);
    if (result.correct) { setScore((s) => s + 1); setStreak((st) => st + 1); }
    else setStreak(0);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0); setPicked(null); setFeedback(null); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Algorithms Mini-Game · Graph Navigator</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle">
            <Markdown className="cb-md cb-md-inline">
              {subtitle || "Tap directly on the SVG graph to pick Dijkstra's next priority-queue pop or Kruskal's next safe MST edge."}
            </Markdown>
          </div>
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && (
            <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>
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
          summary="You navigated Dijkstra's greedy min-PQ invariant and Kruskal's Cut Property + cycle rejection directly on weighted graphs."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.kind === "dijkstra" ? "Tap a Vertex" : "Tap an Edge"}</span>
            <span className="cb-pill">{round.title}</span>
            <span className="cb-pill cb-tabular">
              {round.kind === "dijkstra" ? `Settled: {${round.settled.join(", ")}}` : `Sets: ${round.componentsLabel}`}
            </span>
          </div>

          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 540 256" role="img" aria-label={`${round.title} interactive graph`}>
              {round.edges.map((e) => {
                const u = nodeMap.get(e.u)!;
                const v = nodeMap.get(e.v)!;
                const mx = (u.x + v.x) / 2;
                const my = (u.y + v.y) / 2;
                const isKruskal = round.kind === "kruskal";
                const inCommitted = isKruskal ? round.mstEdges.includes(e.id) : round.treeEdges.includes(e.id);
                const isAns = Boolean(feedback) && isKruskal && e.id === round.answer;
                const isWrongPick = Boolean(feedback) && isKruskal && picked === e.id && !feedback?.correct;
                const stroke = isAns ? "var(--cb-sage)" : isWrongPick ? "var(--cb-rose)" : inCommitted ? "var(--cb-teal)" : "color-mix(in oklab, var(--foreground) 34%, transparent)";
                const clickable = isKruskal && !feedback;
                return (
                  <g key={e.id} role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined} aria-label={isKruskal ? `Select edge ${e.u}-${e.v} with weight ${e.w}` : undefined} style={{ cursor: clickable ? "pointer" : "default" }} onClick={() => clickable && handleSelect(e.id)} onKeyDown={(ev) => { if (clickable && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); handleSelect(e.id); } }}>
                    {clickable && <line x1={u.x} y1={u.y} x2={v.x} y2={v.y} stroke="transparent" strokeWidth={28} />}
                    <line x1={u.x} y1={u.y} x2={v.x} y2={v.y} stroke={stroke} strokeWidth={isAns || isWrongPick ? 3.5 : inCommitted ? 2.8 : 1.7} strokeDasharray={isWrongPick ? "5 3" : undefined} />
                    <text x={mx} y={my + 4} textAnchor="middle" fill={isAns ? "var(--cb-sage)" : isWrongPick ? "var(--cb-rose)" : inCommitted ? "var(--cb-teal)" : "var(--foreground)"} stroke="var(--card)" strokeWidth={5} paintOrder="stroke" fontSize="12" fontWeight={600} fontFamily="var(--font-mono)">
                      {e.w}
                    </text>
                  </g>
                );
              })}

              {round.nodes.map((n) => {
                const isDijk = round.kind === "dijkstra";
                const isSettled = isDijk && round.settled.includes(n.id);
                const dVal = isDijk ? round.dist[n.id] : null;
                const isFrontier = isDijk && !isSettled && dVal !== null;
                const isAns = Boolean(feedback) && isDijk && n.id === round.answer;
                const isWrongPick = Boolean(feedback) && isDijk && picked === n.id && !feedback?.correct;
                const fill = isAns ? "var(--cb-sage)" : isWrongPick ? "var(--cb-rose)" : isSettled ? "var(--cb-teal)" : isFrontier ? "var(--cb-amber-soft)" : "var(--card)";
                const stroke = isAns ? "var(--cb-sage)" : isWrongPick ? "var(--cb-rose)" : isSettled ? "var(--cb-teal)" : isFrontier ? "var(--cb-amber)" : "var(--border)";
                const clickable = isDijk && !feedback;
                return (
                  <g key={n.id} role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined} aria-label={isDijk ? `Select vertex ${n.id}, distance ${dVal === null ? "infinity" : dVal}` : undefined} style={{ cursor: clickable ? "pointer" : "default" }} onClick={() => clickable && handleSelect(n.id)} onKeyDown={(ev) => { if (clickable && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); handleSelect(n.id); } }}>
                    {clickable && <circle cx={n.x} cy={n.y} r={26} fill="transparent" />}
                    <circle cx={n.x} cy={n.y} r={19} fill={fill} stroke={stroke} strokeWidth={isFrontier || isAns || isWrongPick ? 2.2 : 1.5} />
                    <text x={n.x} y={n.y + 4.5} textAnchor="middle" fill={isSettled || isAns || isWrongPick ? "var(--card)" : "var(--foreground)"} fontSize="13" fontWeight={620} fontFamily="var(--font-mono)">
                      {n.id}
                    </text>
                    {isDijk && n.lx !== undefined && n.ly !== undefined && (
                      <text x={n.lx} y={n.ly} textAnchor="middle" fill={isAns ? "var(--cb-sage)" : isSettled ? "var(--cb-teal)" : isFrontier ? "var(--cb-amber)" : "var(--muted-foreground)"} fontSize="11.5" fontWeight={560} fontFamily="var(--font-mono)">
                        d={dVal === null ? "∞" : dVal}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">{round.promptMd}</Markdown>
          </div>

          {feedback && (
            <>
              <div className="cb-feedback" data-tone={feedback.correct ? "correct" : "wrong"} role="status">
                {feedback.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{feedback.message}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Challenge"}</span>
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
