import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface RagNode { id: string; label: string; kind: "thread" | "resource"; x: number; y: number; dots?: number; safeWing?: boolean; }
interface RagEdge { from: string; to: string; kind: "held" | "wait"; inCycle?: boolean; }
interface Choice { id: string; label: string; correct: boolean; }
interface BankerRow { pid: string; alloc: string; max: string; need: string; order?: string; blocked?: boolean; }

interface RagRound {
  kind: "rag"; title: string; tag: string; nodes: RagNode[]; edges: RagEdge[];
  promptMd: string; choices: Choice[]; explanation: string;
}
interface BankerRound {
  kind: "banker"; title: string; tag: string; available: string; requestNote: string;
  rows: BankerRow[]; promptMd: string; choices: Choice[]; explanation: string;
}

type DeadlockRound = RagRound | BankerRound;

const ROUNDS: DeadlockRound[] = [
  {
    kind: "rag",
    title: "AB-BA Lock Inversion",
    tag: "2 Threads · 2 Locks",
    nodes: [
      { id: "L1", label: "Lock L1", kind: "resource", x: 270, y: 42, dots: 1 },
      { id: "T1", label: "T1", kind: "thread", x: 132, y: 100 },
      { id: "T2", label: "T2", kind: "thread", x: 408, y: 100 },
      { id: "L2", label: "Lock L2", kind: "resource", x: 270, y: 158, dots: 1 },
    ],
    edges: [
      { from: "L1", to: "T1", kind: "held", inCycle: true },
      { from: "T1", to: "L2", kind: "wait", inCycle: true },
      { from: "L2", to: "T2", kind: "held", inCycle: true },
      { from: "T2", to: "L1", kind: "wait", inCycle: true },
    ],
    promptMd: "`T1` locks `L1` then `L2`, while `T2` locks `L2` then `L1`. Which **minimal Coffman fix** prevents this circular wait?",
    choices: [
      { id: "a", label: "**Total Lock Ordering** — force both threads to acquire `L1` before `L2` (breaks *Circular Wait*)", correct: true },
      { id: "b", label: "**Remove Mutual Exclusion** — let `T1` and `T2` mutate shared state without locks", correct: false },
      { id: "c", label: "**Switch to Spinlocks** — replace sleeping mutexes with busy-wait spinlocks", correct: false },
      { id: "d", label: "**No Deadlock Exists** — `T1` will eventually finish and release `L1`", correct: false },
    ],
    explanation: "Cycle $T_1 \\to L_2 \\to T_2 \\to L_1 \\to T_1$ satisfies all four Coffman conditions. Enforcing a global lock order (`L1 < L2`) breaks **Circular Wait** with zero extra locks or data races.",
  },
  {
    kind: "rag",
    title: "Three-Thread Ring Wait",
    tag: "3 Threads · 3 Locks",
    nodes: [
      { id: "A", label: "Lock A", kind: "resource", x: 270, y: 36, dots: 1 },
      { id: "T1", label: "T1", kind: "thread", x: 112, y: 58 },
      { id: "T3", label: "T3", kind: "thread", x: 428, y: 58 },
      { id: "B", label: "Lock B", kind: "resource", x: 112, y: 146, dots: 1 },
      { id: "T2", label: "T2", kind: "thread", x: 270, y: 168 },
      { id: "C", label: "Lock C", kind: "resource", x: 428, y: 146, dots: 1 },
    ],
    edges: [
      { from: "A", to: "T1", kind: "held", inCycle: true },
      { from: "T1", to: "B", kind: "wait", inCycle: true },
      { from: "B", to: "T2", kind: "held", inCycle: true },
      { from: "T2", to: "C", kind: "wait", inCycle: true },
      { from: "C", to: "T3", kind: "held", inCycle: true },
      { from: "T3", to: "A", kind: "wait", inCycle: true },
    ],
    promptMd: "Three workers form a 3-lock ring (`A → T1 → B → T2 → C → T3 → A`). What is the **smallest code change** that breaks deadlock forever?",
    choices: [
      { id: "a", label: "Add a 4th lock `D` around `T2` so it waits before grabbing `C`", correct: false },
      { id: "b", label: "Reverse **only `T3`** to acquire `A` before `C` (total order `A < B < C`, breaking *Circular Wait*)", correct: true },
      { id: "c", label: "Raise `T1`'s scheduler priority in MLFQ so it preempts `T2`", correct: false },
      { id: "d", label: "Use `trylock()` with zero backoff so threads retry immediately in lockstep", correct: false },
    ],
    explanation: "Just like Dijkstra's Dining Philosophers, reversing **one** thread (`T3`: acquire `A` then `C`) enforces `A < B < C` across all three threads, making any cycle mathematically impossible!",
  },
  {
    kind: "rag",
    title: "Multi-Instance False Alarm",
    tag: "2 Instances Each · Cycle Check",
    nodes: [
      { id: "T3", label: "T3", kind: "thread", x: 74, y: 54, safeWing: true },
      { id: "R1", label: "R1 (×2)", kind: "resource", x: 204, y: 54, dots: 2 },
      { id: "T1", label: "T1", kind: "thread", x: 336, y: 54 },
      { id: "T2", label: "T2", kind: "thread", x: 204, y: 148 },
      { id: "R2", label: "R2 (×2)", kind: "resource", x: 336, y: 148, dots: 2 },
      { id: "T4", label: "T4", kind: "thread", x: 466, y: 148, safeWing: true },
    ],
    edges: [
      { from: "R1", to: "T3", kind: "held" },
      { from: "R1", to: "T1", kind: "held" },
      { from: "T1", to: "R2", kind: "wait" },
      { from: "R2", to: "T2", kind: "held" },
      { from: "T2", to: "R1", kind: "wait" },
      { from: "R2", to: "T4", kind: "held" },
    ],
    promptMd: "`R1` and `R2` each have **2 identical instances** (2 dots). There is a visible cycle `T1 → R2 → T2 → R1`. Is the system deadlocked?",
    choices: [
      { id: "a", label: "**Deadlocked** — any cycle in a resource-allocation graph guarantees deadlock", correct: false },
      { id: "b", label: "**No Deadlock (Safe!)** — `T3` and `T4` wait on nothing, finish, and release their instances of `R1` and `R2`", correct: true },
      { id: "c", label: "**Deadlocked** — must kill `T1` to break Hold-and-Wait immediately", correct: false },
      { id: "d", label: "**Livelocked** — `T3` and `T4` starve `T1` and `T2` forever", correct: false },
    ],
    explanation: "A cycle is **necessary** for deadlock, but **sufficient ONLY for single-instance resources**! Here `T3` and `T4` hold the 2nd copies of `R1`/`R2` with zero outgoing waits, so they finish and unblock `T1` and `T2`.",
  },
  {
    kind: "rag",
    title: "Bounded-Buffer Semaphore Trap",
    tag: "Producer-Consumer · Hold-and-Wait",
    nodes: [
      { id: "M", label: "mutex", kind: "resource", x: 270, y: 42, dots: 1 },
      { id: "P", label: "Prod", kind: "thread", x: 132, y: 100 },
      { id: "C", label: "Cons", kind: "thread", x: 408, y: 100 },
      { id: "E", label: "empty=0", kind: "resource", x: 270, y: 158, dots: 1 },
    ],
    edges: [
      { from: "M", to: "P", kind: "held", inCycle: true },
      { from: "P", to: "E", kind: "wait", inCycle: true },
      { from: "E", to: "C", kind: "held", inCycle: true },
      { from: "C", to: "M", kind: "wait", inCycle: true },
    ],
    promptMd: "Buffer is full (`empty = 0`). `Prod` ran `sem_wait(mutex)` then slept on `sem_wait(empty)` while `Cons` waits for `mutex`. Pick the **minimal fix**.",
    choices: [
      { id: "a", label: "Swap order in `Prod`/`Cons`: run `sem_wait(empty/full)` **before** `sem_wait(mutex)` (breaks *Hold-and-Wait*)", correct: true },
      { id: "b", label: "Initialize `mutex = 2` so both `Prod` and `Cons` enter the buffer simultaneously", correct: false },
      { id: "c", label: "Double the buffer capacity so `empty` is larger", correct: false },
      { id: "d", label: "Call `sem_post(empty)` inside `Prod` before calling `put()`", correct: false },
    ],
    explanation: "Sleeping on `sem_wait(empty)` while holding `mutex` prevents `Cons` from ever entering to drain an item! Tightening `mutex` scope around `put()`/`get()` eliminates **Hold-and-Wait** completely.",
  },
  {
    kind: "banker",
    title: "Banker's Safety Verification",
    tag: "Banker's Algorithm · 4 Processes",
    available: "(2, 1)",
    requestNote: "Check if a complete safe sequence exists from Available = (2, 1)",
    rows: [
      { pid: "P0", alloc: "(1, 0)", max: "(5, 5)", need: "(4, 5)", order: "#4" },
      { pid: "P1", alloc: "(2, 1)", max: "(3, 2)", need: "(1, 1)", order: "#1" },
      { pid: "P2", alloc: "(1, 2)", max: "(4, 3)", need: "(3, 1)", order: "#2" },
      { pid: "P3", alloc: "(0, 1)", max: "(5, 4)", need: "(5, 3)", order: "#3" },
    ],
    promptMd: "With `Available = (2, 1)`, run **Banker's Safety Check** (`Need <= Work`, reclaim `Alloc`). Is the state safe, and what is the unique safe sequence?",
    choices: [
      { id: "a", label: "**UNSAFE** — `P0` needs `(4, 5)` which exceeds `Available = (2, 1)`", correct: false },
      { id: "b", label: "**SAFE** — unique safe sequence $\\langle P_1, P_2, P_3, P_0 \\rangle$", correct: true },
      { id: "c", label: "**SAFE** — sequence $\\langle P_2, P_1, P_0, P_3 \\rangle$", correct: false },
      { id: "d", label: "**SAFE** — sequence $\\langle P_1, P_0, P_2, P_3 \\rangle$", correct: false },
    ],
    explanation: "Start `Work=(2,1)`: only **$P_1$** (`Need=(1,1)`) fits → `Work=(4,2)`. Next only **$P_2$** (`(3,1)`) fits → `Work=(5,4)`. Next only **$P_3$** (`(5,3)`) fits → `Work=(5,5)`. Finally **$P_0$** (`(4,5)`) finishes! State is **SAFE**.",
  },
  {
    kind: "banker",
    title: "Banker's Admission Gate",
    tag: "Banker's Algorithm · Request Test",
    available: "(2, 2)",
    requestNote: "Pending Request: P0 asks for (1, 1) — Available' would drop to (1, 1)",
    rows: [
      { pid: "P0", alloc: "(1, 0)", max: "(4, 3)", need: "(3, 3) → (2, 2)", blocked: true },
      { pid: "P1", alloc: "(1, 1)", max: "(3, 2)", need: "(2, 1)", blocked: true },
      { pid: "P2", alloc: "(1, 1)", max: "(4, 2)", need: "(3, 1)", blocked: true },
    ],
    promptMd: "Current state is SAFE (`P1` can finish). Now **`P0` requests `(1, 1)`**, which is $\\le$ `Available = (2, 2)`. What must **Banker's Algorithm** do?",
    choices: [
      { id: "a", label: "**Grant immediately** because `(1, 1) <= Available (2, 2)`", correct: false },
      { id: "b", label: "**Deny (block `P0`)** — granting leaves `Available' = (1, 1)`, where **zero** processes satisfy `Need <= (1, 1)` (**UNSAFE**)", correct: true },
      { id: "c", label: "**Grant and preempt `P1`** to steal 1 unit of resource `A`", correct: false },
      { id: "d", label: "**Kill `P2`** to create a safe sequence for `P0`", correct: false },
    ],
    explanation: "Even though `(1, 1)` units are free right now, granting them leaves `Available' = (1, 1)` while every process still needs at least `2` units of `A` (`P0:(2,2), P1:(2,1), P2:(3,1)`). Banker's **blocks `P0`** to stay in a safe state!",
  },
];

export function OsDeadlockBreakerGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const picked = round.choices.find((c) => c.id === pickedId) ?? null;
  const submitted = picked !== null;

  useEffect(() => { setPickedId(null); }, [roundIdx]);

  const choose = (ch: Choice) => {
    if (submitted) return;
    setPickedId(ch.id);
    if (ch.correct) { setScore((s) => s + 1); setStreak((st) => st + 1); }
    else setStreak(0);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>OS Mini-Game · Deadlock Breaker</span></div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle || "Spot circular-wait cycles, verify Banker's safety proofs, and pick minimal Coffman-condition fixes."}</Markdown></div>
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
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You diagnosed lock-inversion rings, multi-instance false alarms, semaphore hold-and-wait traps, and Banker's Algorithm safety checks."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.title}</span>
            <span className="cb-pill">{round.tag}</span>
          </div>

          <div className="cb-game-stage">
            {round.kind === "rag" ? (
              <svg className="cb-game-svg" viewBox="0 0 540 202" role="img" aria-label={`Resource allocation graph for ${round.title}`}>
                <text x={270} y={14} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>
                  solid arrow = holds lock/resource · dashed arrow = blocked waiting
                </text>
                {/* Layer 1: Directed edges painted BEFORE opaque nodes */}
                {round.edges.map((e, idx) => {
                  const u = round.nodes.find((n) => n.id === e.from)!;
                  const v = round.nodes.find((n) => n.id === e.to)!;
                  const dx = v.x - u.x, dy = v.y - u.y, len = Math.hypot(dx, dy) || 1;
                  const ux = dx / len, uy = dy / len;
                  const x1 = u.x + ux * (u.kind === "thread" ? 24 : 30);
                  const y1 = u.y + uy * (u.kind === "thread" ? 24 : 30);
                  const x2 = v.x - ux * (v.kind === "thread" ? 26 : 32);
                  const y2 = v.y - uy * (v.kind === "thread" ? 26 : 32);
                  const bx = x2 - ux * 9, by = y2 - uy * 9;
                  const pts = `${x2.toFixed(1)},${y2.toFixed(1)} ${(bx - uy * 4.5).toFixed(1)},${(by + ux * 4.5).toFixed(1)} ${(bx + uy * 4.5).toFixed(1)},${(by - ux * 4.5).toFixed(1)}`;
                  const stroke = submitted && e.inCycle ? "var(--cb-rose)" : e.kind === "wait" ? "var(--cb-amber)" : "var(--cb-teal)";
                  return (
                    <g key={idx}>
                      <line x1={x1} y1={y1} x2={bx} y2={by} stroke={stroke} strokeWidth={submitted && e.inCycle ? 2.8 : 2} strokeDasharray={e.kind === "wait" ? "5 3" : undefined} />
                      <polygon points={pts} fill={stroke} />
                    </g>
                  );
                })}
                {/* Layer 2: Opaque thread circles and resource boxes painted ABOVE edges */}
                {round.nodes.map((n) => {
                  const hiSafe = submitted && Boolean(n.safeWing);
                  if (n.kind === "thread") {
                    return (
                      <g key={n.id}>
                        <circle cx={n.x} cy={n.y} r={22} fill={hiSafe ? "color-mix(in oklab, var(--cb-sage) 22%, var(--card))" : "var(--card)"} stroke={hiSafe ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={hiSafe ? 2.2 : 1.7} />
                        <text x={n.x} y={n.y + 4.5} textAnchor="middle" fontSize="12.5" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: hiSafe ? "var(--cb-sage)" : "var(--foreground)" }}>{n.label}</text>
                      </g>
                    );
                  }
                  const dots = n.dots ?? 1;
                  return (
                    <g key={n.id}>
                      <rect x={n.x - 32} y={n.y - 21} width={64} height={42} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.6} />
                      <text x={n.x} y={n.y - 2} textAnchor="middle" fontSize="11" fontWeight={650} fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>{n.label}</text>
                      {Array.from({ length: dots }, (_, di) => (
                        <circle key={di} cx={n.x + (dots === 1 ? 0 : di === 0 ? -8 : 8)} cy={n.y + 11} r={3.5} fill="var(--cb-teal)" />
                      ))}
                    </g>
                  );
                })}
              </svg>
            ) : (
              <svg className="cb-game-svg" viewBox="0 0 540 192" role="img" aria-label={`Banker's algorithm state matrix for ${round.title}`}>
                <rect x={12} y={8} width={516} height={28} rx={4} fill="var(--card)" stroke="var(--border)" strokeWidth={1.1} />
                <text x={22} y={26} fontSize="11.5" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: "var(--cb-teal)" }}>Available = {round.available}</text>
                <text x={518} y={26} textAnchor="end" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>{round.requestNote}</text>

                <text x={28} y={54} fontSize="10.5" fontWeight={650} style={{ fill: "var(--muted-foreground)" }}>Proc</text>
                <text x={115} y={54} textAnchor="middle" fontSize="10.5" fontWeight={650} style={{ fill: "var(--muted-foreground)" }}>Alloc (A,B)</text>
                <text x={225} y={54} textAnchor="middle" fontSize="10.5" fontWeight={650} style={{ fill: "var(--muted-foreground)" }}>Max (A,B)</text>
                <text x={355} y={54} textAnchor="middle" fontSize="10.5" fontWeight={650} style={{ fill: "var(--muted-foreground)" }}>Need = Max − Alloc</text>
                <text x={514} y={54} textAnchor="end" fontSize="10.5" fontWeight={650} style={{ fill: "var(--muted-foreground)" }}>Check</text>

                {round.rows.map((r, idx) => {
                  const ry = 64 + idx * 30;
                  const fill = submitted ? (r.blocked ? "color-mix(in oklab, var(--cb-rose) 14%, var(--card))" : "color-mix(in oklab, var(--cb-sage) 14%, var(--card))") : "var(--card)";
                  const stroke = submitted ? (r.blocked ? "var(--cb-rose)" : "var(--cb-sage)") : "var(--border)";
                  return (
                    <g key={r.pid}>
                      <rect x={12} y={ry} width={516} height={25} rx={3} fill={fill} stroke={stroke} strokeWidth={1} />
                      <text x={28} y={ry + 17} fontSize="12" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>{r.pid}</text>
                      <text x={115} y={ry + 17} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>{r.alloc}</text>
                      <text x={225} y={ry + 17} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>{r.max}</text>
                      <text x={355} y={ry + 17} textAnchor="middle" fontSize="12" fontWeight={650} fontFamily="var(--font-mono)" style={{ fill: "var(--cb-amber)" }}>{r.need}</text>
                      <text x={514} y={ry + 17} textAnchor="end" fontSize="11" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: submitted ? (r.blocked ? "var(--cb-rose)" : "var(--cb-sage)") : "var(--muted-foreground)" }}>
                        {submitted ? (r.blocked ? "Need > (1,1)" : `Safe ${r.order}`) : "?"}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="Deadlock diagnosis choices">
            {round.choices.map((ch, idx) => {
              let state: "idle" | "correct" | "wrong" = "idle";
              if (submitted) {
                if (ch.correct) state = "correct";
                else if (ch.id === pickedId) state = "wrong";
              }
              return (
                <button key={ch.id} type="button" className="cb-ex-option" data-state={state} disabled={submitted} onClick={() => choose(ch)}>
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
              <div className="cb-feedback" data-tone={picked.correct ? "correct" : "wrong"} role="status">
                {picked.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Deadlock Scenario"}</span>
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
