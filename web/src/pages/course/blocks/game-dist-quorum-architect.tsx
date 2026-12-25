import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface ChoiceOpt { id: string; label: string; correct: boolean; }
type SceneId = "quorum-read" | "raft-fig8" | "write-skew" | "quorum-write" | "crdt-cart" | "twopc-raft";

interface ArchitectRound {
  id: SceneId;
  mode: "quorum" | "choice";
  title: string;
  tag: string;
  promptMd: string;
  n?: number;
  initW?: number;
  initR?: number;
  minWriteTol?: number;
  minReadTol?: number;
  maxR?: number;
  choices?: ChoiceOpt[];
  explanation: string;
}

const ROUNDS: ArchitectRound[] = [
  {
    id: "quorum-read", mode: "quorum", title: "Read-Optimized Strong Quorum", tag: "N = 5 · Overlap + Fast Reads",
    n: 5, initW: 3, initR: 2, minWriteTol: 1, minReadTol: 3, maxR: 2,
    promptMd: "Configure an **$N=5$** Dynamo quorum for a read-heavy ledger: **(1)** strict overlap ($W + R > 5$), **(2)** tolerate at least **1** failed replica on writes ($N - W \\ge 1$), and **(3)** keep read fanout minimal ($R \\le 2$).",
    explanation: "With $N=5$, choosing **$W=4, R=2$** is the unique solution: $W+R = 6 > 5$ forces every read to intersect the latest write, writes survive $5-4=1$ dead node, and reads query only $R=2$ replicas.",
  },
  {
    id: "raft-fig8", mode: "choice", title: "Raft Figure-8 Commit Rule", tag: "Leader S1 · Term 4",
    promptMd: "Leader **S1 (Term 4)** replicated an older **Term 2** entry onto $3/5$ nodes, while no **Term 4** entry is on a majority yet. What must Raft do before marking **T2** committed?",
    choices: [
      { id: "a", label: "Commit T2 immediately since 3/5 nodes already store it", correct: false },
      { id: "b", label: "Wait until a Term-4 entry reaches a majority, indirectly committing T2", correct: true },
      { id: "c", label: "Erase T2 on S1–S3 and pull T3 from S4 instead", correct: false },
      { id: "d", label: "Drop quorum to 2/5 until S4 and S5 reconnect", correct: false },
    ],
    explanation: "In Raft's **Figure 8** scenario, committing a prior-term entry by replica count alone risks a future leader overwriting it. Raft only commits entries from its **current term** by counting, safely committing earlier entries via Log Matching.",
  },
  {
    id: "write-skew", mode: "choice", title: "On-Call Doctor Write Skew", tag: "ACID Isolation · MVCC",
    promptMd: "Two doctors concurrently read `on_call = 2` from the same snapshot and each updates their **own** row to `off`, leaving **0** doctors on duty. Which isolation level stops this **write skew** without global single-threading?",
    choices: [
      { id: "a", label: "Read Committed (RC) — blocks dirty reads and dirty writes", correct: false },
      { id: "b", label: "Snapshot Isolation (SI) — blocks write-write conflicts on the same row", correct: false },
      { id: "c", label: "Serializable Snapshot Isolation (SSI) — detects rw-antidependency cycles", correct: true },
      { id: "d", label: "Eventual Consistency with Last-Write-Wins timestamps", correct: false },
    ],
    explanation: "Because $T_1$ and $T_2$ modify **disjoint rows**, Snapshot Isolation sees zero write-write collision and commits both. **SSI** tracks read-write antidependencies across snapshots and aborts one transaction to preserve serializability.",
  },
  {
    id: "quorum-write", mode: "quorum", title: "Write-Heavy High-Availability Quorum", tag: "N = 5 · Fast Tolerant Writes",
    n: 5, initW: 3, initR: 3, minWriteTol: 3, minReadTol: 1,
    promptMd: "Configure an **$N=5$** telemetry store: **(1)** strict overlap ($W + R > 5$), **(2)** tolerate **3** failed replicas on writes ($N - W \\ge 3$), and **(3)** tolerate at least **1** failed replica on reads ($N - R \\ge 1$).",
    explanation: "Surviving $3$ failures on writes forces $W \\le 2$; surviving $1$ failure on reads forces $R \\le 4$; strict overlap $W+R > 5$ uniquely pins **$W=2, R=4$** ($2+4=6 > 5$, trading slower reads for resilient writes).",
  },
  {
    id: "crdt-cart", mode: "choice", title: "Partitioned Global Shopping Cart", tag: "CAP / CALM · Multi-Region",
    promptMd: "A WAN partition splits **US-East** and **EU-West**. Both regions must accept local cart adds/removes in **$< 15\\,\\text{ms}$** and converge without losing concurrent adds once healed. Pick the best design:",
    choices: [
      { id: "a", label: "Cross-region Two-Phase Commit (2PC) on every cart mutation", correct: false },
      { id: "b", label: "Single Raft leader pinned in US-East for all writes", correct: false },
      { id: "c", label: "LWW-Register overwriting the entire cart JSON blob", correct: false },
      { id: "d", label: "OR-Set CRDT (Observed-Remove Set, add-wins join-semilattice)", correct: true },
    ],
    explanation: "2PC and single-leader Raft block or violate the $15\\,\\text{ms}$ WAN SLA under partition, while LWW-Register silently drops concurrent items. An **OR-Set CRDT** merges locally via associative, commutative, idempotent joins (CALM theorem).",
  },
  {
    id: "twopc-raft", mode: "choice", title: "2PC Coordinator Crash Recovery", tag: "Distributed Transactions · NewSQL",
    promptMd: "Shard A (`-$500`) and Shard B (`+$500`) both voted **`PREPARE-OK`** and hold locks, then the single **2PC Coordinator** crashes before sending `COMMIT`. How do Spanner and CockroachDB eliminate this blocking SPOF?",
    choices: [
      { id: "a", label: "Let each shard unilaterally abort after a 5-second timeout", correct: false },
      { id: "b", label: "Replicate the 2PC coordinator log inside a Raft / Paxos consensus group", correct: true },
      { id: "c", label: "Skip the PREPARE phase and issue fire-and-forget COMMIT RPCs", correct: false },
      { id: "d", label: "Downgrade balance transfers to Read Committed without locks", correct: false },
    ],
    explanation: "Unilateral abort after `PREPARE-OK` breaks atomicity (one shard may have already committed). Replicating the **2PC coordinator via Raft/Paxos** ensures a surviving leader broadcasts the exact commit/abort outcome.",
  },
];

const TAP = { minHeight: 44 };
const TAP_SQ = { minHeight: 44, minWidth: 44 };

function SceneDiagram({ round, w, r, submitted }: { round: ArchitectRound; w: number; r: number; submitted: null | { correct: boolean } }) {
  if (round.mode === "quorum") {
    const n = round.n ?? 5;
    const overlap = Math.max(0, w + r - n);
    const hasOverlap = w + r > n;
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 172" role="img" aria-label={`Quorum diagram for N=${n}, W=${w}, R=${r}`}>
        <text x={18} y={20} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Replica Set (N = {n}) · Write W={w} · Read R={r}</text>
        <text x={502} y={20} textAnchor="end" fontSize="11" fontWeight={600} style={{ fill: hasOverlap ? "var(--cb-sage)" : "var(--cb-rose)" }}>
          {hasOverlap ? `Overlap: ${overlap} node${overlap > 1 ? "s" : ""} (W+R > N)` : "No Overlap (Stale Reads!)"}
        </text>
        <rect x={40} y={36} width={w * 88 - 18} height={10} rx={0} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" strokeWidth={1} />
        <text x={40} y={32} fontSize="10" fontWeight={600} style={{ fill: "var(--cb-teal)" }}>Write Quorum (W={w})</text>
        <rect x={40 + (n - r) * 88} y={118} width={r * 88 - 18} height={10} rx={0} fill="var(--cb-amber-soft)" stroke="var(--cb-amber)" strokeWidth={1} />
        <text x={40 + n * 88 - 18} y={142} textAnchor="end" fontSize="10" fontWeight={600} style={{ fill: "var(--cb-amber)" }}>Read Quorum (R={r})</text>
        {Array.from({ length: n }, (_, i) => {
          const cx = 75 + i * 88;
          const inW = i < w;
          const inR = i >= n - r;
          const both = inW && inR;
          const fill = both ? "var(--cb-sage)" : inW ? "color-mix(in oklab, var(--cb-teal) 24%, var(--card))" : inR ? "color-mix(in oklab, var(--cb-amber) 24%, var(--card))" : "var(--card)";
          const stroke = both ? "var(--cb-sage)" : inW ? "var(--cb-teal)" : inR ? "var(--cb-amber)" : "var(--border)";
          return (
            <g key={`rep-${i}`}>
              <circle cx={cx} cy={82} r={22} fill={fill} stroke={stroke} strokeWidth={both ? 2.4 : 1.6} />
              <text x={cx} y={81} textAnchor="middle" fontSize="12" fontWeight={700} style={{ fill: both ? "var(--primary-foreground)" : "var(--foreground)" }}>R{i + 1}</text>
              <text x={cx} y={94} textAnchor="middle" fontSize="9.5" fontWeight={600} style={{ fill: both ? "var(--primary-foreground)" : "var(--muted-foreground)" }}>{both ? "W∩R" : inW ? "W" : inR ? "R" : "idle"}</text>
            </g>
          );
        })}
        <text x={18} y={162} fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>
          W+R = {w + r} {hasOverlap ? ">" : "≤"} {n}  ·  Write tol. = {n - w}  ·  Read tol. = {n - r}{submitted ? (submitted.correct ? "  ·  VERIFIED" : "  ·  MISSED") : ""}
        </text>
      </svg>
    );
  }

  if (round.id === "raft-fig8") {
    const rows = [
      { id: "S1 (LDR T4)", slots: ["T1", "T2", "T4?"], hi: true },
      { id: "S2 (FLW T4)", slots: ["T1", "T2"], hi: true },
      { id: "S3 (FLW T4)", slots: ["T1", "T2"], hi: true },
      { id: "S4 (OLD T3)", slots: ["T1", "T3"], hi: false },
      { id: "S5 (OLD T3)", slots: ["T1", "T3"], hi: false },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 170" role="img" aria-label="Raft Figure-8 replicated log state">
        <text x={16} y={18} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Raft Log State — Term 2 on 3/5 nodes, Term 4 on 1/5</text>
        {rows.map((row, idx) => {
          const y = 30 + idx * 27;
          return (
            <g key={row.id}>
              <text x={16} y={y + 15} fontSize="11" fontFamily="var(--font-mono)" style={{ fill: row.hi ? "var(--foreground)" : "var(--muted-foreground)" }}>{row.id}</text>
              {row.slots.map((slot, si) => {
                const bx = 132 + si * 74;
                const isT2 = slot === "T2";
                const isT4 = slot === "T4?";
                return (
                  <g key={`${row.id}-${si}`}>
                    <rect x={bx} y={y} width={64} height={21} rx={3} fill={isT4 ? "var(--cb-teal-soft)" : isT2 ? "var(--cb-amber-soft)" : "var(--card)"} stroke={isT4 ? "var(--cb-teal)" : isT2 ? "var(--cb-amber)" : "var(--border)"} strokeWidth={1.3} strokeDasharray={isT2 || isT4 ? "4 2" : undefined} />
                    <text x={bx + 32} y={y + 14} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" fontWeight={600} style={{ fill: isT4 ? "var(--cb-teal)" : isT2 ? "var(--cb-amber)" : "var(--foreground)" }}>{slot}</text>
                  </g>
                );
              })}
            </g>
          );
        })}
        <text x={378} y={76} fontSize="11" fontWeight={600} style={{ fill: "var(--cb-amber)" }}>T2 count = 3/5</text>
        <text x={378} y={94} fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>Past term (unsafe!)</text>
        <text x={378} y={120} fontSize="11" fontWeight={600} style={{ fill: "var(--cb-teal)" }}>T4 count = 1/5</text>
        <text x={378} y={138} fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>Current term</text>
      </svg>
    );
  }

  if (round.id === "write-skew") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 158" role="img" aria-label="Concurrent transactions causing write skew anomaly">
        <text x={16} y={18} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Concurrent MVCC Transactions · Invariant: on_call ≥ 1</text>
        <line x1={142} y1={58} x2={198} y2={58} stroke="var(--cb-teal)" strokeWidth={1.6} />
        <line x1={142} y1={114} x2={198} y2={114} stroke="var(--cb-amber)" strokeWidth={1.6} />
        <line x1={358} y1={58} x2={396} y2={86} stroke="var(--cb-rose)" strokeWidth={1.6} />
        <line x1={358} y1={114} x2={396} y2={86} stroke="var(--cb-rose)" strokeWidth={1.6} />
        <rect x={16} y={32} width={126} height={110} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.3} />
        <text x={79} y={53} textAnchor="middle" fontSize="11" fontWeight={600} style={{ fill: "var(--cb-teal)" }}>Snapshot t=0</text>
        <text x={79} y={78} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>Alice: ON</text>
        <text x={79} y={100} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>Bob:   ON</text>
        <text x={79} y={126} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--cb-sage)" }}>COUNT = 2</text>
        <rect x={198} y={32} width={160} height={50} rx={6} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.3} />
        <text x={278} y={53} textAnchor="middle" fontSize="11" fontWeight={600} style={{ fill: "var(--foreground)" }}>T1: sees COUNT=2</text>
        <text x={278} y={71} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-teal)" }}>SET Alice = OFF</text>
        <rect x={198} y={90} width={160} height={50} rx={6} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.3} />
        <text x={278} y={111} textAnchor="middle" fontSize="11" fontWeight={600} style={{ fill: "var(--foreground)" }}>T2: sees COUNT=2</text>
        <text x={278} y={129} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-amber)" }}>SET Bob = OFF</text>
        <rect x={396} y={46} width={110} height={80} rx={6} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.5} />
        <text x={451} y={72} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>BOTH COMMIT</text>
        <text x={451} y={94} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>on_call = 0</text>
        <text x={451} y={112} textAnchor="middle" fontSize="10" style={{ fill: "var(--cb-rose)" }}>Invariant Broken!</text>
      </svg>
    );
  }

  if (round.id === "crdt-cart") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 520 154" role="img" aria-label="US-East and EU-West partitioned regions accepting local writes">
        <text x={16} y={18} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Transatlantic Partition · Local Write SLA &lt; 15 ms</text>
        <line x1={260} y1={32} x2={260} y2={142} stroke="var(--cb-rose)" strokeWidth={2} strokeDasharray="6 4" />
        <rect x={24} y={36} width={186} height={100} rx={8} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.5} />
        <text x={117} y={58} textAnchor="middle" fontSize="12" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>US-East Region</text>
        <text x={117} y={82} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>+ add(&quot;book&quot;)</text>
        <text x={117} y={102} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>− remove(&quot;pen&quot;)</text>
        <text x={117} y={122} textAnchor="middle" fontSize="10" style={{ fill: "var(--cb-sage)" }}>Local ack: 4 ms</text>
        <rect x={224} y={72} width={72} height={24} rx={4} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.2} />
        <text x={260} y={88} textAnchor="middle" fontSize="10.5" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>WAN CUT</text>
        <rect x={310} y={36} width={186} height={100} rx={8} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.5} />
        <text x={403} y={58} textAnchor="middle" fontSize="12" fontWeight={700} style={{ fill: "var(--cb-amber)" }}>EU-West Region</text>
        <text x={403} y={82} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>+ add(&quot;mug&quot;)</text>
        <text x={403} y={102} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>+ add(&quot;pen&quot;)</text>
        <text x={403} y={122} textAnchor="middle" fontSize="10" style={{ fill: "var(--cb-sage)" }}>Local ack: 5 ms</text>
      </svg>
    );
  }

  return (
    <svg className="cb-game-svg" viewBox="0 0 520 156" role="img" aria-label="2PC Coordinator crashed after PREPARE-OK leaving shards locked">
      <text x={16} y={18} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Two-Phase Commit · Coordinator Crashed Post-Prepare</text>
      <line x1={260} y1={72} x2={132} y2={106} stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="4 3" />
      <line x1={260} y1={72} x2={388} y2={106} stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="4 3" />
      <rect x={166} y={30} width={188} height={44} rx={6} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.6} strokeDasharray="5 3" />
      <text x={260} y={49} textAnchor="middle" fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>2PC Coordinator (DOWN ×)</text>
      <text x={260} y={65} textAnchor="middle" fontSize="10" style={{ fill: "var(--muted-foreground)" }}>Decision log unreachable</text>
      <rect x={44} y={102} width={176} height={44} rx={6} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.5} />
      <text x={132} y={121} textAnchor="middle" fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Shard A (−$500)</text>
      <text x={132} y={137} textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-amber)" }}>PREPARE-OK · LOCKED</text>
      <rect x={300} y={102} width={176} height={44} rx={6} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.5} />
      <text x={388} y={121} textAnchor="middle" fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>Shard B (+$500)</text>
      <text x={388} y={137} textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-amber)" }}>PREPARE-OK · LOCKED</text>
    </svg>
  );
}

export function DistQuorumArchitectGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [wVal, setWVal] = useState(ROUNDS[0].initW ?? 3);
  const [rVal, setRVal] = useState(ROUNDS[0].initR ?? 2);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const cur = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    setWVal(cur.initW ?? 3);
    setRVal(cur.initR ?? 2);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx, cur.initW, cur.initR]);

  const record = (ok: boolean) => {
    setSubmitted({ correct: ok });
    setScore((s) => (ok ? s + 1 : s));
    setStreak((st) => (ok ? st + 1 : 0));
  };

  const deployQuorum = () => {
    if (cur.mode !== "quorum" || submitted) return;
    const n = cur.n ?? 5;
    record(wVal + rVal > n && n - wVal >= (cur.minWriteTol ?? 0) && n - rVal >= (cur.minReadTol ?? 0) && (cur.maxR === undefined || rVal <= cur.maxR));
  };

  const pickChoice = (ch: ChoiceOpt) => {
    if (cur.mode !== "choice" || submitted) return;
    setPickedId(ch.id);
    record(ch.correct);
  };

  const nextRound = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Distributed Systems Mini-Game · Quorum Architect</span></div>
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
          summary="You tuned strict (N, W, R) quorums, enforced Raft Figure-8 safety, blocked write skew with SSI, and selected CRDTs and Raft-backed 2PC coordinators."
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setSubmitted(null); setPickedId(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{cur.title}</span>
            <span className="cb-pill cb-pill-teal">{cur.tag}</span>
          </div>
          <div className="cb-game-stage"><SceneDiagram round={cur} w={wVal} r={rVal} submitted={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{cur.promptMd}</Markdown></div>

          {cur.mode === "quorum" ? (
            <div className="cb-game-controls">
              <div className="cb-bounds-grid">
                {[
                  { label: "Write Quorum (W)", key: "W", val: wVal, set: setWVal },
                  { label: "Read Quorum (R)", key: "R", val: rVal, set: setRVal },
                ].map((ctrl) => (
                  <div key={ctrl.key} className="cb-bound-ctrl">
                    <div className="cb-bound-head">
                      <span>{ctrl.label}</span>
                      <span className="cb-bound-val">{ctrl.key} = {ctrl.val} / {cur.n ?? 5}</span>
                    </div>
                    <div className="cb-stepper-row">
                      <button type="button" className="cb-step-btn" style={TAP_SQ} disabled={Boolean(submitted) || ctrl.val <= 1} aria-label={`Decrease ${ctrl.label}`} onClick={() => ctrl.set((v) => Math.max(1, v - 1))}>−</button>
                      <input type="range" className="cb-game-slider" style={TAP} min={1} max={cur.n ?? 5} step={1} value={ctrl.val} disabled={Boolean(submitted)} aria-label={ctrl.label} onChange={(e) => ctrl.set(Number(e.target.value))} />
                      <button type="button" className="cb-step-btn" style={TAP_SQ} disabled={Boolean(submitted) || ctrl.val >= (cur.n ?? 5)} aria-label={`Increase ${ctrl.label}`} onClick={() => ctrl.set((v) => Math.min(cur.n ?? 5, v + 1))}>+</button>
                    </div>
                  </div>
                ))}
              </div>
              {!submitted && (
                <div>
                  <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={deployQuorum}>
                    Deploy Quorum (W={wVal}, R={rVal})
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Consistency strategy options">
              {(cur.choices ?? []).map((ch, idx) => {
                const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
                return (
                  <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => pickChoice(ch)}>
                    <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                    <span className="cb-ex-option-body">{ch.label}</span>
                    {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                    {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={nextRound}>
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
