import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface DuelChoice {
  id: string;
  label: string;
  classTag: string;
  correct: boolean;
}

interface DuelRound {
  title: string;
  nLabel: string;
  targetN: number;
  budgetLabel: string;
  budgetOps: number;
  promptMd: string;
  curves: Array<{ id: string; label: string; ops: (n: number) => number }>;
  choices: DuelChoice[];
  explanation: string;
}

const DUEL_ROUNDS: DuelRound[] = [
  {
    title: "Streaming Top-100 Leaderboard",
    nLabel: "N = 10^7",
    targetN: 1e7,
    budgetLabel: "200 ms (~10^8 ops)",
    budgetOps: 1e8,
    promptMd: "Extract the **top $k = 100$** scores from a live stream of $N = 10^7$ events in one pass using $O(k)$ memory within **200 ms**.",
    curves: [
      { id: "nk", label: "O(N log k)", ops: (n) => n * Math.log2(100) },
      { id: "nlogn", label: "O(N log N)", ops: (n) => n * Math.log2(Math.max(2, n)) },
      { id: "kn", label: "O(k · N)", ops: (n) => 100 * n },
      { id: "n2", label: "O(N²)", ops: (n) => n * n },
    ],
    choices: [
      { id: "a", label: "**Full Mergesort** on all $N$ records — $O(N \\log N)$ time, $O(N)$ RAM", classTag: "nlogn", correct: false },
      { id: "b", label: "**Bounded Min-Heap** of size $k = 100$ — $O(N \\log k)$ time, $O(k)$ RAM", classTag: "nk", correct: true },
      { id: "c", label: "**Unsorted Array** with $k$ linear max scans — $O(kN)$ time", classTag: "kn", correct: false },
      { id: "d", label: "**Insertion Sort** on the incoming stream — $O(N^2)$ worst-case", classTag: "n2", correct: false },
    ],
    explanation: "A size-$k$ min-heap holds the current top $100$ in $O(k)$ RAM and compares each incoming score against the heap root in $O(\\log 100) \\approx 6.6$ ops ($\\approx 6.6\\times 10^7$ total ops), beating $O(N \\log N)$ sorting in both time and memory.",
  },
  {
    title: "Dynamic Network Connectivity",
    nLabel: "N = 10^6",
    targetN: 1e6,
    budgetLabel: "50 ms (~2×10^7 ops)",
    budgetOps: 2e7,
    promptMd: "Process **$Q = 2 \\times 10^6$** interleaved `union(u, v)` and `connected(u, v)` operations across $N = 10^6$ servers within **50 ms**.",
    curves: [
      { id: "alpha", label: "O(Q · α(N))", ops: (n) => 2 * n * 4 },
      { id: "qlog", label: "O(Q log N)", ops: (n) => 2 * n * Math.log2(Math.max(2, n)) },
      { id: "qn", label: "O(Q · N)", ops: (n) => 2 * n * n },
      { id: "n3", label: "O(N³)", ops: (n) => n * n * n },
    ],
    choices: [
      { id: "a", label: "**Weighted Quick-Union + Path Compression (DSU)** — $O(\\alpha(N))$ amortized/op", classTag: "alpha", correct: true },
      { id: "b", label: "**Adjacency-List BFS** on every connectivity query — $O(V + E)$ per query", classTag: "qn", correct: false },
      { id: "c", label: "**Quick-Find component array** — $O(N)$ per `union`", classTag: "qn", correct: false },
      { id: "d", label: "**Floyd-Warshall transitive closure** matrix — $O(N^3)$", classTag: "n3", correct: false },
    ],
    explanation: "Union-Find with union-by-size and path compression achieves $O(\\alpha(N)) \\le 5$ pointer steps per operation — finishing $2\\times 10^6$ ops in under 10 ms, whereas per-query BFS or Quick-Find explodes to $O(QN) \\sim 10^{12}$.",
  },
  {
    title: "Live Order-Book Floor & Range Queries",
    nLabel: "N = 10^6",
    targetN: 1e6,
    budgetLabel: "10 μs/query (~10^3 ops)",
    budgetOps: 1e3,
    promptMd: "Maintain $N = 10^6$ live limit-order prices under inserts, deletes, `floor(p)`, and range `[p_1, p_2]` queries within **10 μs per op**.",
    curves: [
      { id: "log", label: "O(log N)", ops: (n) => Math.log2(Math.max(2, n)) },
      { id: "sqrt", label: "O(√N)", ops: (n) => Math.sqrt(n) },
      { id: "lin", label: "O(N)", ops: (n) => n },
      { id: "nlog", label: "O(N log N)", ops: (n) => n * Math.log2(Math.max(2, n)) },
    ],
    choices: [
      { id: "a", label: "**Chained Hash Table** — $O(1)$ exact lookup, $O(N)$ for `floor(p)`", classTag: "lin", correct: false },
      { id: "b", label: "**Unbalanced BST** — degrades to $O(N)$ on monotonic price ticks", classTag: "lin", correct: false },
      { id: "c", label: "**Balanced Red-Black / 2-3 BST** — $O(\\log N)$ worst-case ordered ops", classTag: "log", correct: true },
      { id: "d", label: "**Sorted Dynamic Array** — $O(\\log N)$ search, $O(N)$ per order insert", classTag: "lin", correct: false },
    ],
    explanation: "Hashing destroys key order (forcing an $O(N)$ scan for `floor`), and sorted arrays shift $O(N)$ elements on insert. A balanced Red-Black/2-3 tree guarantees $\\le 2\\log_2(10^6) \\approx 40$ steps for every insert, delete, and predecessor query.",
  },
  {
    title: "Currency Arbitrage Detection (Negative Weights)",
    nLabel: "V = 500, E = 25k",
    targetN: 500,
    budgetLabel: "150 ms (~2×10^7 ops)",
    budgetOps: 2e7,
    promptMd: "Given $V = 500$ currencies and $E = 25{,}000$ directed rates weighted by $-\\log(r)$ (**some weights negative**), detect a negative-weight arbitrage cycle within **150 ms**.",
    curves: [
      { id: "ve", label: "O(V + E)", ops: (n) => n + 50 * n },
      { id: "dijk", label: "O(E log V)", ops: (n) => 50 * n * Math.log2(Math.max(2, n)) },
      { id: "bf", label: "O(V · E)", ops: (n) => n * 50 * n },
      { id: "v3", label: "O(V³)", ops: (n) => n * n * n },
    ],
    choices: [
      { id: "a", label: "**Dijkstra (Binary Heap)** — $O(E \\log V)$, assumes non-negative weights", classTag: "dijk", correct: false },
      { id: "b", label: "**Bellman-Ford Relaxation** — $O(VE)$, relaxes all edges $V$ rounds", classTag: "bf", correct: true },
      { id: "c", label: "**Unweighted BFS** — $O(V + E)$, minimizes edge hop count", classTag: "ve", correct: false },
      { id: "d", label: "**All-Pairs Floyd-Warshall** — $O(V^3)$ dense matrix relaxation", classTag: "v3", correct: false },
    ],
    explanation: "Speed never overrides correctness: Dijkstra's greedy settling invariant fails on negative edges. Bellman-Ford needs $V\\cdot E = 1.25\\times 10^7$ relaxations (well inside 150 ms) and flags an arbitrage cycle on the $V$-th pass.",
  },
  {
    title: "Prefix Autocomplete on 2M Dictionary Keys",
    nLabel: "N = 2×10^6, L = 8",
    targetN: 2e6,
    budgetLabel: "1 ms/keystroke (~10^5 ops)",
    budgetOps: 1e5,
    promptMd: "Return top completions for an $L = 8$ character prefix across $N = 2 \\times 10^6$ English/code tokens within **1 ms per keystroke**.",
    curves: [
      { id: "trie", label: "O(L)", ops: () => 8 },
      { id: "log", label: "O(L log N)", ops: (n) => 8 * Math.log2(Math.max(2, n)) },
      { id: "lin", label: "O(N · L)", ops: (n) => 8 * n },
      { id: "n2", label: "O(N²)", ops: (n) => n * n },
    ],
    choices: [
      { id: "a", label: "**Hash Table** — $O(1)$ exact match, $O(N)$ to enumerate prefix matches", classTag: "lin", correct: false },
      { id: "b", label: "**Linear Regex Scan** over string array — $O(N \\cdot L)$", classTag: "lin", correct: false },
      { id: "c", label: "**Trie (Prefix / Radix Tree)** — $O(L)$ prefix descent independent of $N$", classTag: "trie", correct: true },
      { id: "d", label: "**Unsorted Linked List** — $O(N \\cdot L)$ pointer chase", classTag: "lin", correct: false },
    ],
    explanation: "A Trie follows one branch per input character ($L = 8$ hops regardless of whether $N$ is $10^3$ or $10^7$), landing directly on the subtree of matching completions in microseconds.",
  },
  {
    title: "Static Telemetry Range-Sum Analytics",
    nLabel: "N = 5×10^6, Q = 10^6",
    targetN: 5e6,
    budgetLabel: "30 ms total (~10^7 ops)",
    budgetOps: 1e7,
    promptMd: "After ingesting $N = 5 \\times 10^6$ immutable sensor readings, answer $Q = 10^6$ range-sum queries `sum(l, r)` in **30 ms total**.",
    curves: [
      { id: "pre", label: "O(N + Q)", ops: (n) => n + 1e6 },
      { id: "seg", label: "O(N + Q log N)", ops: (n) => n + 1e6 * Math.log2(Math.max(2, n)) },
      { id: "qn", label: "O(Q · N)", ops: (n) => 1e6 * n },
      { id: "n2", label: "O(N²)", ops: (n) => n * n },
    ],
    choices: [
      { id: "a", label: "**Direct Array Loop** per query — $O(N)$ per query ($O(QN)$ total)", classTag: "qn", correct: false },
      { id: "b", label: "**Prefix-Sum Array** `P[r+1] - P[l]` — $O(N)$ build + $O(1)$ per query", classTag: "pre", correct: true },
      { id: "c", label: "**Min-Heap** over readings — $O(N \\log N)$ build, $O(N)$ range sum", classTag: "qn", correct: false },
      { id: "d", label: "**Insertion-Sorted Array** + linear range scan — $O(N^2)$", classTag: "n2", correct: false },
    ],
    explanation: "Because the array is immutable, one $O(N)$ prefix-sum pass lets every query return `P[r+1] - P[l]` in $O(1)$ (1 subtraction!) — completing all $10^6$ queries in $6\\times 10^6$ total ops.",
  },
];

const SCALE_MULT = [0.01, 0.1, 1, 10];
const SCALE_LABELS = ["0.01× N", "0.1× N", "1× Target N", "10× N"];

function fmtOps(val: number): string {
  if (val < 1000) return `${Math.round(val)}`;
  const exp = Math.floor(Math.log10(val));
  const man = val / Math.pow(10, exp);
  return `${man.toFixed(1)}e${exp}`;
}

export function AlgoComplexityDuelGame({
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
  const [scaleIdx, setScaleIdx] = useState(2);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const round = DUEL_ROUNDS[roundIdx];
  const maxScore = DUEL_ROUNDS.length;
  const pickedChoice = round.choices.find((c) => c.id === pickedId) ?? null;
  const correctChoice = round.choices.find((c) => c.correct) ?? round.choices[0];
  const submitted = pickedChoice !== null;

  useEffect(() => {
    setPickedId(null);
    setScaleIdx(2);
  }, [roundIdx]);

  const scaledN = Math.max(10, round.targetN * SCALE_MULT[scaleIdx]);
  const maxLog = 14;
  const plotX = 104;
  const plotW = 356;
  const toBarW = (ops: number) => Math.max(4, Math.min(plotW, (Math.log10(Math.max(1, ops)) / maxLog) * plotW));
  const budgetX = plotX + toBarW(round.budgetOps);

  const curveRows = useMemo(
    () =>
      round.curves.map((c) => {
        const ops = c.ops(scaledN);
        return { ...c, ops, width: toBarW(ops), over: ops > round.budgetOps };
      }),
    [round, scaledN],
  );

  const pickOption = (choice: DuelChoice) => {
    if (submitted) return;
    setPickedId(choice.id);
    if (choice.correct) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setScaleIdx(2); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Algorithms Mini-Game · Complexity Duel</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle">
            <Markdown className="cb-md cb-md-inline">
              {subtitle || "Match each production workload and latency ceiling to the optimal data structure and asymptotic bound."}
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
          summary="You matched streaming heaps, union-find, balanced trees, Bellman-Ford, tries, and prefix sums to real engineering latency budgets."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.title}</span>
            <span className="cb-pill cb-tabular">Scale: {round.nLabel}</span>
            <span className="cb-pill cb-pill-warn cb-tabular">Budget: {round.budgetLabel}</span>
          </div>

          <div className="cb-game-stage">
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: "var(--muted-foreground)", fontWeight: 560 }}>
                Live log₁₀ operation scaling probe
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Dataset scale multiplier">
                {SCALE_LABELS.map((lbl, idx) => (
                  <button key={lbl} type="button" className={`cb-btn cb-btn-sm ${idx === scaleIdx ? "cb-btn-primary" : ""}`} style={{ minHeight: 44 }} aria-pressed={idx === scaleIdx} onClick={() => setScaleIdx(idx)}>
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <svg className="cb-game-svg" viewBox="0 0 540 162" role="img" aria-label={`Asymptotic scaling chart for ${round.title}`}>
              {[0, 4, 8, 12].map((exp) => {
                const gx = plotX + (exp / maxLog) * plotW;
                return (
                  <g key={exp}>
                    <line x1={gx} x2={gx} y1={24} y2={140} stroke="color-mix(in oklab, var(--foreground) 10%, transparent)" strokeWidth={1} />
                    <text x={gx} y={154} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">
                      10^{exp}
                    </text>
                  </g>
                );
              })}

              {curveRows.map((row, idx) => {
                const y = 32 + idx * 27;
                const isAnswerClass = submitted && row.id === correctChoice.classTag;
                const isPickedWrong = submitted && !pickedChoice.correct && row.id === pickedChoice.classTag;
                const fill = isAnswerClass
                  ? "var(--cb-sage)"
                  : isPickedWrong
                    ? "var(--cb-rose)"
                    : row.over
                      ? "color-mix(in oklab, var(--cb-rose) 58%, transparent)"
                      : "var(--cb-teal)";
                return (
                  <g key={row.id}>
                    <text x={plotX - 8} y={y + 12} textAnchor="end" fill="var(--foreground)" fontSize="11.5" fontFamily="var(--font-mono)">
                      {row.label}
                    </text>
                    <rect x={plotX} y={y} width={plotW} height={16} rx={0} ry={0} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
                    <rect x={plotX} y={y} width={row.width} height={16} rx={0} ry={0} fill={fill} />
                    <text x={plotX + plotW + 8} y={y + 12} textAnchor="start" fill={row.over ? "var(--cb-rose)" : "var(--muted-foreground)"} fontSize="11" fontFamily="var(--font-mono)">
                      {fmtOps(row.ops)}
                    </text>
                  </g>
                );
              })}

              <line x1={budgetX} x2={budgetX} y1={22} y2={142} stroke="var(--cb-rose)" strokeWidth={1.6} strokeDasharray="4 3" />
              <text x={Math.min(plotX + plotW - 4, budgetX)} y={15} textAnchor="middle" fill="var(--cb-rose)" fontSize="11" fontWeight={600}>
                Latency ceiling
              </text>
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">{round.promptMd}</Markdown>
          </div>

          <div className="cb-ex-options" role="group" aria-label="Algorithm choices">
            {round.choices.map((ch, idx) => {
              let state: "idle" | "correct" | "wrong" = "idle";
              if (submitted) {
                if (ch.correct) state = "correct";
                else if (ch.id === pickedId) state = "wrong";
              }
              return (
                <button key={ch.id} type="button" className="cb-ex-option" data-state={state} disabled={submitted} onClick={() => pickOption(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <div className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{ch.label}</Markdown></div>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={pickedChoice.correct ? "correct" : "wrong"} role="status">
                {pickedChoice.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Duel"}</span>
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
