import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, RotateCcw, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface FaultRound {
  title: string;
  capacity: 3 | 4;
  stream: number[];
  promptMd: string;
  optExplanation: string;
}

interface SimSnapshot {
  cursor: number;
  frames: number[];
  loadedAt: number[];
  lastUsed: number[];
  faults: number;
  outcomes: Array<"hit" | "fault" | null>;
  waitingEvict: boolean;
}

interface EvictLog {
  step: number;
  incoming: number;
  pickedPage: number;
  optPages: number[];
}

const ROUNDS: FaultRound[] = [
  {
    title: "Hot Loop Rescue",
    capacity: 3,
    stream: [1, 2, 3, 4, 1, 2, 1, 2, 4],
    promptMd: "Pages **1** and **2** form an active inner loop while **3** is dead weight. Pick the victim frame on each fault to beat FIFO and match **Belady OPT**.",
    optExplanation: "At step 4 (incoming **P4**), **P3** never appears again while **P1** and **P2** are needed immediately. Evicting **P3** holds faults at **$4$** (OPT), whereas FIFO blindly evicts oldest page **P1** and suffers **$6$** faults.",
  },
  {
    title: "Sequential Scan Guard",
    capacity: 3,
    stream: [1, 2, 3, 4, 5, 1, 2, 1, 2],
    promptMd: "One-shot scan pages **4** and **5** stream through a hot `{1, 2}` working set. Protect the hot pages to keep faults at **OPT = 5**.",
    optExplanation: "Evicting **P3** for **P4** and then immediately evicting one-shot **P4** for **P5** preserves `{1, 2}` intact for the trailing loop (**$5$** faults vs FIFO's **$7$**).",
  },
  {
    title: "Phase Shift",
    capacity: 3,
    stream: [1, 2, 3, 4, 2, 3, 5, 2, 3, 5],
    promptMd: "The program leaves **P1** behind and shifts into a `{2, 3, 5}` working set. Spot the dead pages before they force extra faults.",
    optExplanation: "Evict dead **P1** when **P4** arrives, then evict one-shot **P4** when **P5** arrives. Holding `{2, 3, 5}` hits every remaining access (**$5$** faults vs FIFO's **$7$**).",
  },
  {
    title: "Belady's 4-Frame Anomaly",
    capacity: 4,
    stream: [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5],
    promptMd: "The famous **Belady sequence** with **4 physical frames**: FIFO degrades to **10 faults** here (worse than with 3 frames!). Beat FIFO and chase **OPT = 6**.",
    optExplanation: "At step 7 (**P5**), **P4** is used farthest in the future (step 11), while **P1, P2, P3** return sooner! Evicting **P4** (then **P1** or **P2** on step 11) achieves **$6$** faults vs FIFO's catastrophic **$10$**.",
  },
  {
    title: "Working Set Pivot",
    capacity: 3,
    stream: [1, 2, 3, 1, 4, 1, 2, 5, 4, 5, 4],
    promptMd: "Mid-trace the workload pivots hard from `{1, 2}` to `{4, 5}`. Look ahead in the stream and abandon pages whose loop is over!",
    optExplanation: "Evict dead **P3** on **P4**, then evict finished **P1** (or **P2**) when **P5** arrives so `{4, 5}` stays resident for the closing loop (**$5$** faults vs FIFO's **$8$**).",
  },
  {
    title: "Mixed Thrash Defense",
    capacity: 4,
    stream: [1, 2, 3, 4, 5, 1, 2, 6, 3, 1, 2, 6],
    promptMd: "Six pages compete for **4 frames**. Protect `{1, 2}` and **P3** while letting transient pages **4** and **5** bounce cleanly out of RAM.",
    optExplanation: "Evicting **P4** (never reused) on **P5**, and then evicting **P5** (never reused) on **P6**, keeps `{1, 2, 3, 6}` completely hit-clean through the finish (**$6$** faults vs FIFO's **$9$**).",
  },
];

function calcFifoFaults(stream: number[], cap: number): number {
  const frames: number[] = [];
  let faults = 0;
  let ptr = 0;
  for (const p of stream) {
    if (frames.includes(p)) continue;
    faults += 1;
    if (frames.length < cap) frames.push(p);
    else { frames[ptr] = p; ptr = (ptr + 1) % cap; }
  }
  return faults;
}

function getOptVictimPages(stream: number[], cursor: number, frames: number[]): number[] {
  let maxDist = -1;
  const dists = frames.map((p) => {
    const next = stream.indexOf(p, cursor + 1);
    const d = next === -1 ? Number.POSITIVE_INFINITY : next;
    if (d > maxDist) maxDist = d;
    return { p, d };
  });
  return dists.filter((x) => x.d === maxDist).map((x) => x.p);
}

function calcOptFaults(stream: number[], cap: number): number {
  const frames: number[] = [];
  let faults = 0;
  for (let i = 0; i < stream.length; i++) {
    const p = stream[i];
    if (frames.includes(p)) continue;
    faults += 1;
    if (frames.length < cap) frames.push(p);
    else {
      const optPage = getOptVictimPages(stream, i, frames)[0];
      frames[frames.indexOf(optPage)] = p;
    }
  }
  return faults;
}

function advanceTrace(round: FaultRound, start: SimSnapshot): SimSnapshot {
  const frames = [...start.frames];
  const loadedAt = [...start.loadedAt];
  const lastUsed = [...start.lastUsed];
  const outcomes = [...start.outcomes];
  let { cursor, faults } = start;

  while (cursor < round.stream.length) {
    const p = round.stream[cursor];
    const hitIdx = frames.indexOf(p);
    if (hitIdx !== -1) {
      lastUsed[hitIdx] = cursor;
      outcomes[cursor] = "hit";
      cursor += 1;
    } else if (frames.length < round.capacity) {
      frames.push(p);
      loadedAt.push(cursor);
      lastUsed.push(cursor);
      outcomes[cursor] = "fault";
      faults += 1;
      cursor += 1;
    } else {
      return { cursor, frames, loadedAt, lastUsed, faults, outcomes, waitingEvict: true };
    }
  }
  return { cursor, frames, loadedAt, lastUsed, faults, outcomes, waitingEvict: false };
}

function initRoundSnap(round: FaultRound): SimSnapshot {
  return advanceTrace(round, {
    cursor: 0, frames: [], loadedAt: [], lastUsed: [], faults: 0,
    outcomes: round.stream.map(() => null), waitingEvict: false,
  });
}

export function OsPageFaultDefenderGame({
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
  const [snap, setSnap] = useState<SimSnapshot>(() => initRoundSnap(ROUNDS[0]));
  const [logs, setLogs] = useState<EvictLog[]>([]);
  const [roundResult, setRoundResult] = useState<{ won: boolean; matchedOpt: boolean } | null>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const fifoFaults = useMemo(() => calcFifoFaults(round.stream, round.capacity), [round]);
  const optFaults = useMemo(() => calcOptFaults(round.stream, round.capacity), [round]);

  const fifoVictimSlot = useMemo(() => {
    if (snap.loadedAt.length === 0) return -1;
    let best = 0;
    for (let i = 1; i < snap.loadedAt.length; i++) if (snap.loadedAt[i] < snap.loadedAt[best]) best = i;
    return best;
  }, [snap.loadedAt]);

  const lruVictimSlot = useMemo(() => {
    if (snap.lastUsed.length === 0) return -1;
    let best = 0;
    for (let i = 1; i < snap.lastUsed.length; i++) if (snap.lastUsed[i] < snap.lastUsed[best]) best = i;
    return best;
  }, [snap.lastUsed]);

  const handleEvict = (slotIdx: number) => {
    if (!snap.waitingEvict || roundResult) return;
    const incoming = round.stream[snap.cursor];
    const pickedPage = snap.frames[slotIdx];
    const optPages = getOptVictimPages(round.stream, snap.cursor, snap.frames);
    const nextFrames = [...snap.frames];
    const nextLoaded = [...snap.loadedAt];
    const nextUsed = [...snap.lastUsed];
    const nextOutcomes = [...snap.outcomes];

    nextFrames[slotIdx] = incoming;
    nextLoaded[slotIdx] = snap.cursor;
    nextUsed[slotIdx] = snap.cursor;
    nextOutcomes[snap.cursor] = "fault";

    const nextSnap = advanceTrace(round, {
      cursor: snap.cursor + 1,
      frames: nextFrames,
      loadedAt: nextLoaded,
      lastUsed: nextUsed,
      faults: snap.faults + 1,
      outcomes: nextOutcomes,
      waitingEvict: false,
    });
    setSnap(nextSnap);
    setLogs((prev) => [...prev, { step: snap.cursor + 1, incoming, pickedPage, optPages }]);

    if (!nextSnap.waitingEvict) {
      const won = nextSnap.faults < fifoFaults;
      const matchedOpt = nextSnap.faults <= optFaults;
      setRoundResult({ won, matchedOpt });
      if (won) { setScore((s) => s + 1); setStreak((st) => st + 1); }
      else setStreak(0);
    }
  };

  const loadRound = (idx: number) => {
    setRoundIdx(idx);
    setSnap(initRoundSnap(ROUNDS[idx]));
    setLogs([]);
    setRoundResult(null);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else loadRound(roundIdx + 1);
  };

  const handleRestart = () => {
    setScore(0); setStreak(0); setDone(false); loadRound(0);
  };

  const firstMiss = logs.find((l) => !l.optPages.includes(l.pickedPage));
  const tileGap = Math.floor(528 / round.stream.length);
  const tileW = Math.min(38, tileGap - 5);
  const frameW = Math.floor((528 - (round.capacity - 1) * 14) / round.capacity);

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>OS Mini-Game · Page Fault Defender</span></div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle || "Evict the smartest physical frame on each fault to beat FIFO and approach Belady's Optimal (OPT)."}</Markdown></div>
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
          summary="You outsmarted FIFO across hot loops, streaming scans, working-set shifts, and Belady's 4-frame anomaly using Belady's farthest-next-use rule."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.title}</span>
            <span className="cb-pill cb-tabular">{round.capacity} RAM Frames</span>
            <span className="cb-pill cb-pill-warn cb-tabular">Faults: {snap.faults} · Goal &lt; {fifoFaults} (FIFO) · OPT = {optFaults}</span>
          </div>

          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 560 198" role="img" aria-label={`Memory stream and ${round.capacity} RAM frames for ${round.title}`}>
              <text x={16} y={18} fontSize="11" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>
                Reference Stream {snap.waitingEvict ? `— Incoming Page P${round.stream[snap.cursor]} FAULT!` : "— Trace Complete"}
              </text>

              {round.stream.map((p, i) => {
                const x = 16 + i * tileGap;
                const isCur = snap.waitingEvict && i === snap.cursor;
                const out = snap.outcomes[i];
                const fill = isCur ? "var(--cb-rose)" : out === "hit" ? "color-mix(in oklab, var(--cb-sage) 18%, var(--card))" : out === "fault" ? "color-mix(in oklab, var(--cb-amber) 18%, var(--card))" : "var(--card)";
                return (
                  <g key={i}>
                    <rect x={x} y={26} width={tileW} height={32} rx={4} fill={fill} stroke={isCur ? "var(--cb-rose)" : out ? "var(--border)" : "color-mix(in oklab, var(--foreground) 16%, transparent)"} strokeWidth={isCur ? 2 : 1} />
                    <text x={x + tileW / 2} y={46} textAnchor="middle" fontSize="12.5" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: isCur ? "var(--card)" : "var(--foreground)" }}>P{p}</text>
                    <text x={x + tileW / 2} y={71} textAnchor="middle" fontSize="9.5" fontWeight={650} style={{ fill: isCur ? "var(--cb-rose)" : out === "hit" ? "var(--cb-sage)" : out === "fault" ? "var(--cb-amber)" : "var(--muted-foreground)" }}>
                      {isCur ? "NOW" : out === "hit" ? "H" : out === "fault" ? "F" : `#${i + 1}`}
                    </text>
                  </g>
                );
              })}

              <text x={16} y={97} fontSize="11" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>
                {snap.waitingEvict ? `Tap a RAM frame below to evict and load P${round.stream[snap.cursor]}:` : "Final Resident Physical RAM Frames:"}
              </text>

              {snap.frames.map((page, slot) => {
                const x = 16 + slot * (frameW + 14);
                const isFifo = slot === fifoVictimSlot;
                const isLru = slot === lruVictimSlot;
                const clickable = snap.waitingEvict && !roundResult;
                const tag = isFifo && isLru ? "FIFO · LRU" : isFifo ? "FIFO oldest" : isLru ? "LRU" : "recent";
                return (
                  <g key={slot} role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined} aria-label={clickable ? `Evict Frame F${slot} holding Page P${page}` : `Frame F${slot} holds Page P${page}`} style={{ cursor: clickable ? "pointer" : "default" }} onClick={() => clickable && handleEvict(slot)} onKeyDown={(e) => { if (clickable && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); handleEvict(slot); } }}>
                    <rect x={x} y={108} width={frameW} height={78} rx={6} fill="var(--card)" stroke={clickable ? "var(--cb-teal)" : "var(--border)"} strokeWidth={clickable ? 1.8 : 1.1} />
                    <text x={x + 10} y={126} fontSize="10.5" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>Frame F{slot}</text>
                    <text x={x + frameW - 10} y={126} textAnchor="end" fontSize="9.5" fontWeight={600} style={{ fill: isFifo ? "var(--cb-amber)" : "var(--muted-foreground)" }}>{tag}</text>
                    <text x={x + frameW / 2} y={156} textAnchor="middle" fontSize="18" fontWeight={700} fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>P{page}</text>
                    <text x={x + frameW / 2} y={175} textAnchor="middle" fontSize="10" style={{ fill: clickable ? "var(--cb-rose)" : "var(--muted-foreground)" }}>{clickable ? "Click to evict" : "Resident"}</text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          {snap.waitingEvict && !roundResult && (
            <div className="cb-deck-actions" role="group" aria-label="Choose victim frame to evict">
              {snap.frames.map((page, slot) => (
                <button key={slot} type="button" className="cb-btn" style={{ minHeight: 44 }} onClick={() => handleEvict(slot)}>
                  Evict F{slot} (P{page})
                </button>
              ))}
              <button type="button" className="cb-btn cb-btn-ghost" style={{ minHeight: 44 }} onClick={() => loadRound(roundIdx)}>
                <RotateCcw size={14} aria-hidden /><span>Reset Trace</span>
              </button>
            </div>
          )}

          {roundResult && (
            <>
              <div className="cb-feedback" data-tone={roundResult.won ? "correct" : "wrong"} role="status">
                {roundResult.won ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">
                    {`${roundResult.matchedOpt ? `**Belady OPT Match!** You hit **$${snap.faults}$ faults** (beating FIFO's $${fifoFaults}$)!` : roundResult.won ? `**Beat FIFO!** You got **$${snap.faults}$ faults** vs FIFO's **$${fifoFaults}$** (OPT was $${optFaults}$).` : `**Caught by FIFO!** You took **$${snap.faults}$ faults** (FIFO: $${fifoFaults}$, OPT: $${optFaults}$).`}${firstMiss ? ` Key turning point: on step ${firstMiss.step} (incoming **P${firstMiss.incoming}**), you evicted **P${firstMiss.pickedPage}** while OPT evicted **P${firstMiss.optPages.join(" or P")}**.` : ""} ${round.optExplanation}`}
                  </Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Memory Trace"}</span>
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
