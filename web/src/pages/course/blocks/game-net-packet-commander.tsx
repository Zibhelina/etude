import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type StageKind = "seq-space" | "bdp-pipe" | "cwnd-drop" | "timeout-rto" | "gbn-sr" | "rwnd-cap";

interface Choice {
  id: string;
  label: string;
  correct: boolean;
}

interface CommanderRound {
  kind: StageKind;
  title: string;
  badge: string;
  budget: string;
  promptMd: string;
  choices: Choice[];
  explanation: string;
}

const ROUNDS: CommanderRound[] = [
  {
    kind: "seq-space",
    title: "Selective Repeat Sequence Wrap",
    badge: "3-bit Seq (0..7)",
    budget: "Zero duplicate ambiguity",
    promptMd: "A Selective Repeat link uses **$k = 3$-bit** sequence numbers ($2^3 = 8$ slots). Choose the **maximum safe window size $W$** so a delayed retransmission can never be mistaken for a brand-new packet.",
    choices: [
      { id: "a", label: "**$W = 4$** — satisfies $W \\le 2^{k-1} = 4$ so sender & receiver windows stay disjoint", correct: true },
      { id: "b", label: "**$W = 7$** — uses $2^k - 1 = 7$ (valid for Go-Back-N, unsafe for SR)", correct: false },
      { id: "c", label: "**$W = 8$** — fills the entire $2^k$ sequence space at once", correct: false },
      { id: "d", label: "**$W = 2$** — halves the safe limit unnecessarily ($50\\%$ pipe loss)", correct: false },
    ],
    explanation: "Selective Repeat buffers out-of-order packets, requiring $W_S + W_R \\le 2^k$. With equal windows $W_S = W_R = W$, the tight bound is **$W \\le 2^{k-1} = 4$**; at $W = 5$, lost ACKs let a retransmitted `Seq 0` collide with a new `Seq 0`.",
  },
  {
    kind: "bdp-pipe",
    title: "Transcontinental BDP Pipe Fill",
    badge: "100 Mbps · 80 ms RTT",
    budget: "100% link utilization",
    promptMd: "You manage a fiber link with **$R = 100\\text{ Mbps}$**, **$\\text{RTT} = 80\\text{ ms}$**, and **$\\text{MSS} = 1{,}000\\text{ B}$** ($8{,}000\\text{ bits}$). What minimum window $W$ keeps the pipe **$100\\%$ full** without idling?",
    choices: [
      { id: "a", label: "**$100\\text{ MSS}$** — only $0.8\\text{ Mb}$ in flight ($10\\%$ utilization)", correct: false },
      { id: "b", label: "**$500\\text{ MSS}$** — fills only the one-way propagation path ($50\\%$ utilization)", correct: false },
      { id: "c", label: "**$1{,}000\\text{ MSS}$** — matches exact $\\text{BDP} = R \\times \\text{RTT} = 8\\text{ Mb} = 1\\text{ MB}$", correct: true },
      { id: "d", label: "**$8{,}000\\text{ MSS}$** — injects $8\\times\\text{BDP}$, causing severe router bufferbloat", correct: false },
    ],
    explanation: "The Bandwidth-Delay Product is $100\\times 10^6\\text{ bit/s} \\times 0.080\\text{ s} = 8\\times 10^6\\text{ bits} = 1{,}000{,}000\\text{ B}$. Dividing by $\\text{MSS} = 1{,}000\\text{ B}$ yields exactly **$1{,}000\\text{ MSS}$** in flight to reach $100\\%$ utilization.",
  },
  {
    kind: "cwnd-drop",
    title: "TCP Reno Triple Duplicate ACK",
    badge: "cwnd = 24 · ssthresh = 16",
    budget: "Fast Recovery response",
    promptMd: "Your **TCP Reno** sender is in Congestion Avoidance at **`cwnd = 24 MSS`**, **`ssthresh = 16 MSS`**. Three duplicate ACKs arrive for one missing segment while newer packets keep arriving. What is the exact next state?",
    choices: [
      { id: "a", label: "**`ssthresh = 12`, `cwnd = 12`** — Fast Retransmit + halve window, stay in linear CA", correct: true },
      { id: "b", label: "**`ssthresh = 12`, `cwnd = 1`** — TCP Tahoe reset back into Slow Start", correct: false },
      { id: "c", label: "**`ssthresh = 16`, `cwnd = 25`** — ignore duplicate ACKs until RTO expires", correct: false },
      { id: "d", label: "**`ssthresh = 8`, `cwnd = 8`** — halve the previous `ssthresh` instead of `cwnd`", correct: false },
    ],
    explanation: "Three duplicate ACKs signal **mild** loss (packets are still exiting the network). TCP Reno sets $\\text{ssthresh} = \\lfloor 24/2 \\rfloor = 12\\text{ MSS}$ and resumes linear Congestion Avoidance at **`cwnd = 12 MSS`**, avoiding Tahoe's costly drop to `1 MSS`.",
  },
  {
    kind: "timeout-rto",
    title: "Severe Congestion Timeout & Backoff",
    badge: "cwnd = 20 · RTO = 200 ms",
    budget: "Prevent congestion collapse",
    promptMd: "A congested router drops an entire burst: **no ACKs return** and the **RTO timer (`200 ms`) expires** while `cwnd = 20 MSS` and `ssthresh = 16 MSS`. What must TCP Reno execute immediately?",
    choices: [
      { id: "a", label: "**`ssthresh = 10`, `cwnd = 10`, `RTO = 200 ms`** — Fast Recovery without backoff", correct: false },
      { id: "b", label: "**`ssthresh = 10`, `cwnd = 1`, `RTO = 400 ms`** — Slow Start reset + double RTO", correct: true },
      { id: "c", label: "**`ssthresh = 16`, `cwnd = 1`, `RTO = 100 ms`** — halve RTO to retransmit faster", correct: false },
      { id: "d", label: "**Keep `cwnd = 20`** — re-blast all 20 segments immediately", correct: false },
    ],
    explanation: "A timeout implies **severe** network congestion (nothing is getting through). Both Tahoe and Reno set $\\text{ssthresh} = \\lfloor 20/2 \\rfloor = 10$, reset **`cwnd = 1 MSS`**, retransmit the oldest unACKed segment, and **double `RTO`** to `400 ms`.",
  },
  {
    kind: "gbn-sr",
    title: "Go-Back-N vs. Selective Repeat Loss Cost",
    badge: "W = 16 (Seq 10..25)",
    budget: "Minimize retransmit waste",
    promptMd: "Packets **`Seq 10..25`** ($16$ segments) are in flight. `Seq 10, 11` are ACKed, **only `Seq 12` is corrupted**, and `Seq 13..25` arrive intact. How many data packets do **GBN** vs. **SR** retransmit?",
    choices: [
      { id: "a", label: "**GBN: $1$ pkt · SR: $14$ pkts** — SR resends all out-of-order packets", correct: false },
      { id: "b", label: "**GBN: $13$ pkts · SR: $1$ pkt** — GBN skips `Seq 12` and resends `13..25`", correct: false },
      { id: "c", label: "**GBN: $14$ pkts · SR: $1$ pkt** — GBN discards `13..25` and resends `12..25`; SR resends `12`", correct: true },
      { id: "d", label: "**GBN: $16$ pkts · SR: $2$ pkts** — GBN resends even ACKed `10, 11`", correct: false },
    ],
    explanation: "Go-Back-N uses cumulative ACKs and discards out-of-order `13..25`, forcing retransmission of all $25 - 12 + 1 = \\mathbf{14}$ packets (`12..25`). Selective Repeat buffers `13..25` and retransmits strictly **$1$ packet** (`Seq 12`).",
  },
  {
    kind: "rwnd-cap",
    title: "Flow Control (rwnd) vs. cwnd Ceiling",
    badge: "cwnd = 48 KB · rwnd = 20 KB",
    budget: "Do not overflow receiver",
    promptMd: "Network capacity looks wide open (**`cwnd = 48 KB`**), **`12 KB`** are currently unACKed in flight, and the stalled receiver advertises **`rwnd = 20 KB`**. How many **additional bytes** may TCP send right now?",
    choices: [
      { id: "a", label: "**$36\\text{ KB}$** — `cwnd − in-flight = 48 − 12`", correct: false },
      { id: "b", label: "**$8\\text{ KB}$** — `min(cwnd, rwnd) − in-flight = 20 − 12`", correct: true },
      { id: "c", label: "**$20\\text{ KB}$** — send full `rwnd` on top of in-flight data", correct: false },
      { id: "d", label: "**$0\\text{ KB}$** — must halt whenever `rwnd < cwnd`", correct: false },
    ],
    explanation: "TCP enforces $\\text{LastByteSent} - \\text{LastByteAcked} \\le \\min(\\text{cwnd}, \\text{rwnd}) = \\min(48, 20) = 20\\text{ KB}$. With $12\\text{ KB}$ already in flight, only **$20 - 12 = 8\\text{ KB}$** of new data may enter the wire.",
  },
];

function StageVisual({ kind, revealed }: { kind: StageKind; revealed: boolean }) {
  if (kind === "seq-space") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 132" role="img" aria-label="3-bit sequence number space 0 through 7">
        <text x={20} y={22} style={{ fill: "var(--muted-foreground)", fontSize: 11.5, fontWeight: 600 }}>3-bit Sequence Space (mod 8): Disjoint Sender vs. Receiver Window Test</text>
        {Array.from({ length: 8 }, (_, i) => {
          const x = 28 + i * 61;
          const inSafe = i < 4;
          const fill = inSafe ? "color-mix(in oklab, var(--cb-teal) 20%, var(--card))" : revealed ? "color-mix(in oklab, var(--cb-amber) 18%, var(--card))" : "var(--card)";
          return (
            <g key={i}>
              <rect x={x} y={38} width={52} height={42} rx={6} fill={fill} stroke={inSafe ? "var(--cb-teal)" : revealed ? "var(--cb-amber)" : "var(--border)"} strokeWidth={1.6} />
              <text x={x + 26} y={64} textAnchor="middle" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 14, fontWeight: 700 }}>{i}</text>
            </g>
          );
        })}
        <line x1={28} x2={263} y1={94} y2={94} stroke="var(--cb-teal)" strokeWidth={2.2} />
        <text x={145} y={114} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 600 }}>Sender Window [0..3] (W = 4)</text>
        <line x1={272} x2={507} y1={94} y2={94} stroke="var(--cb-amber)" strokeWidth={2.2} strokeDasharray="5 3" />
        <text x={390} y={114} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11.5, fontWeight: 600 }}>Receiver Advance [4..7] (No Wrap)</text>
      </svg>
    );
  }
  if (kind === "bdp-pipe") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 132" role="img" aria-label="Fiber pipe bandwidth-delay product schematic">
        <rect x={18} y={38} width={88} height={54} rx={7} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.6} />
        <text x={62} y={62} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>Sender</text>
        <text x={62} y={79} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>W = ? MSS</text>
        <rect x={122} y={42} width={296} height={46} rx={4} fill="color-mix(in oklab, var(--cb-teal) 14%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.5} />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={132 + i * 40} y={50} width={30} height={30} rx={3} fill="var(--cb-teal)" />)}
        <rect x={188} y={56} width={164} height={18} rx={3} fill="var(--card)" />
        <text x={270} y={69} textAnchor="middle" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 700 }}>100 Mbps × 80 ms RTT</text>
        <rect x={434} y={38} width={88} height={54} rx={7} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.6} />
        <text x={478} y={62} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>Receiver</text>
        <text x={478} y={79} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>MSS 1,000 B</text>
        <text x={270} y={114} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 11.5 }}>
          {revealed ? "Pipe capacity = 8,000,000 bits = 1,000,000 B = 1,000 MSS" : "Compute total bits in flight (R × RTT) divided by segment size"}
        </text>
      </svg>
    );
  }
  if (kind === "cwnd-drop") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 144" role="img" aria-label="TCP Reno cwnd climb to 24 MSS followed by 3 duplicate ACKs">
        <line x1={48} x2={504} y1={116} y2={116} stroke="var(--border)" strokeWidth={1.4} />
        <line x1={48} x2={48} y1={16} y2={116} stroke="var(--border)" strokeWidth={1.4} />
        <line x1={48} x2={504} y1={52} y2={52} stroke="var(--muted-foreground)" strokeWidth={1.2} strokeDasharray="4 4" />
        <text x={54} y={46} style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>ssthresh = 16</text>
        <polyline points="56,112 96,108 136,100 176,84 226,52 330,22" fill="none" stroke="var(--cb-teal)" strokeWidth={2.6} />
        <circle cx={330} cy={22} r={5.5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.5} />
        <rect x={282} y={30} width={96} height={17} rx={3} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1} />
        <text x={330} y={42} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontFamily: "var(--font-mono)", fontSize: 10, fontWeight: 700 }}>3× Dup ACK (24)</text>
        <line x1={330} y1={22} x2={376} y2={69} stroke={revealed ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={2.2} strokeDasharray="5 3" />
        <line x1={376} y1={69} x2={486} y2={48} stroke={revealed ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={2.2} strokeDasharray="5 3" />
        <text x={436} y={72} textAnchor="middle" style={{ fill: revealed ? "var(--cb-sage)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}>{revealed ? "Reno: 12 → 13 → 14" : "Branch A: ?"}</text>
        <line x1={330} y1={22} x2={376} y2={112} stroke="var(--cb-rose)" strokeWidth={1.6} strokeDasharray="3 4" />
        <text x={436} y={108} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{revealed ? "Tahoe only: 1 MSS" : "Branch B: 1 MSS?"}</text>
        <text x={42} y={26} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>24</text>
        <text x={42} y={73} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>12</text>
        <text x={42} y={118} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>1</text>
      </svg>
    );
  }
  if (kind === "timeout-rto") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 132" role="img" aria-label="RTO timer expiration during severe congestion">
        <rect x={24} y={26} width={220} height={36} rx={6} fill="color-mix(in oklab, var(--cb-rose) 15%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.6} />
        <text x={134} y={48} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontFamily: "var(--font-mono)", fontSize: 11.5, fontWeight: 700 }}>BURST DROPPED · 0 ACKs</text>
        <rect x={264} y={26} width={252} height={36} rx={6} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.5} />
        <text x={390} y={48} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontFamily: "var(--font-mono)", fontSize: 11.5, fontWeight: 700 }}>RTO EXPIRED (200 ms) → Backoff?</text>
        <rect x={24} y={80} width={492} height={24} rx={4} fill="color-mix(in oklab, var(--cb-rose) 24%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1} />
        <text x={270} y={96} textAnchor="middle" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600 }}>Pre-timeout: cwnd = 20 MSS · ssthresh = 16 MSS · RTO = 200 ms</text>
      </svg>
    );
  }
  if (kind === "gbn-sr") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 132" role="img" aria-label="16 packets in flight Seq 10 through 25 with Seq 12 lost">
        <text x={18} y={22} style={{ fill: "var(--muted-foreground)", fontSize: 11.5, fontWeight: 600 }}>Window W = 16 in flight: Seq 10–11 ACKed · Seq 12 LOST · Seq 13–25 arrived intact</text>
        {Array.from({ length: 16 }, (_, idx) => {
          const seq = 10 + idx;
          const x = 18 + idx * 31.8;
          const isAck = seq < 12;
          const isLost = seq === 12;
          return (
            <g key={seq}>
              <rect x={x} y={38} width={28} height={36} rx={4} fill={isAck ? "var(--cb-sage)" : isLost ? "var(--cb-rose)" : "color-mix(in oklab, var(--cb-teal) 24%, var(--card))"} stroke={isAck ? "var(--cb-sage)" : isLost ? "var(--cb-rose)" : "var(--cb-teal)"} strokeWidth={1.4} />
              <text x={x + 14} y={60} textAnchor="middle" style={{ fill: isAck || isLost ? "var(--card)" : "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 700 }}>{seq}</text>
            </g>
          );
        })}
        <line x1={82} x2={524} y1={90} y2={90} stroke="var(--cb-amber)" strokeWidth={2} />
        <text x={303} y={110} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600 }}>Seq 12..25 span (count how many segments GBN vs SR resend!)</text>
      </svg>
    );
  }
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 132" role="img" aria-label="Congestion window 48 KB versus receive window 20 KB with 12 KB in flight">
      <text x={20} y={24} style={{ fill: "var(--muted-foreground)", fontSize: 11.5, fontWeight: 600 }}>Network Pipe cwnd (48 KB) vs. Receiver Buffer rwnd (20 KB)</text>
      <text x={20} y={53} style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600 }}>cwnd</text>
      <rect x={72} y={39} width={432} height={20} rx={3} fill="color-mix(in oklab, var(--cb-teal) 22%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.3} />
      <text x={496} y={53} textAnchor="end" style={{ fill: "var(--cb-teal)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 700 }}>48 KB</text>
      <text x={20} y={91} style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600 }}>rwnd</text>
      <rect x={72} y={77} width={180} height={20} rx={3} fill="color-mix(in oklab, var(--cb-amber) 20%, var(--card))" stroke="var(--cb-amber)" strokeWidth={1.5} />
      <rect x={72} y={77} width={108} height={20} rx={3} fill="var(--cb-teal)" />
      <text x={126} y={91} textAnchor="middle" style={{ fill: "var(--card)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}>12 KB in flight</text>
      <text x={216} y={91} textAnchor="middle" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}>{revealed ? "+8 KB" : "+? KB"}</text>
      <line x1={252} x2={252} y1={34} y2={106} stroke="var(--cb-rose)" strokeWidth={1.8} strokeDasharray="4 3" />
      <text x={260} y={116} style={{ fill: "var(--cb-rose)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 600 }}>Receiver cap: 20 KB max unACKed</text>
    </svg>
  );
}

export function NetPacketCommanderGame({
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
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const picked = round.choices.find((c) => c.id === pickedId) ?? null;
  const submitted = picked !== null;

  useEffect(() => { setPickedId(null); }, [roundIdx]);

  const pickOption = (choice: Choice) => {
    if (submitted) return;
    setPickedId(choice.id);
    if (choice.correct) { setScore((s) => s + 1); setStreak((st) => st + 1); }
    else setStreak(0);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => { setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setDone(false); };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Networking Mini-Game · Packet Commander</span></div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle">
            <Markdown className="cb-md cb-md-inline">{subtitle || "Command a transport sender across 6 live latency, pipelining, and congestion triage challenges."}</Markdown>
          </div>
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
          summary="You mastered Selective Repeat sequence bounds, BDP pipe sizing, TCP Reno fast recovery, timeout backoff, GBN vs SR retransmission cost, and rwnd flow-control ceilings."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.title}</span>
            <span className="cb-pill cb-tabular">{round.badge}</span>
            <span className="cb-pill cb-pill-warn">{round.budget}</span>
          </div>

          <div className="cb-game-stage"><StageVisual kind={round.kind} revealed={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="Transport engineering decisions">
            {round.choices.map((ch, idx) => {
              const state: "idle" | "correct" | "wrong" = !submitted ? "idle" : ch.correct ? "correct" : ch.id === pickedId ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={{ minHeight: 44 }} data-state={state} disabled={submitted} onClick={() => pickOption(ch)}>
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Mission"}</span><ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
