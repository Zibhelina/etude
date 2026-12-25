import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { clamp, type WidgetProps } from "./calc-plot";

type ConcMode = "unlocked" | "mutex" | "condvar";
type PreemptMode = "afterLoad" | "afterAdd" | "none";
type CvGuard = "if" | "while";

interface TraceStep {
  lane: number; // 0, 1, or 2
  op: string;
  stateLabel: string;
  sharedVal: string;
  lockOwner: string;
  regs: string;
  kind: "run" | "block" | "fault" | "ok";
  note: string;
}

const MODES: Array<{ id: ConcMode; label: string }> = [
  { id: "unlocked", label: "Unlocked counter++" },
  { id: "mutex", label: "Mutex Lock" },
  { id: "condvar", label: "Bounded Buffer CV (while vs if)" },
];

const LANE_COLORS = ["var(--cw-accent)", "var(--cw-accent-blue)", "var(--cw-contrast)"];

function buildConcurrencyTrace(mode: ConcMode, preempt: PreemptMode, cvGuard: CvGuard): { lanes: string[]; steps: TraceStep[] } {
  if (mode === "unlocked") {
    if (preempt === "none") {
      return {
        lanes: ["Thread 1", "Thread 2"],
        steps: [
          { lane: 0, op: "LOAD R1", stateLabel: "T1 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=0 · R2=—", kind: "run", note: "T1 loads shared counter (0) into private register R1." },
          { lane: 0, op: "ADD R1,1", stateLabel: "T1 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=1 · R2=—", kind: "run", note: "T1 increments its register R1 from 0 to 1." },
          { lane: 0, op: "STORE 1", stateLabel: "T1 DONE", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=1 · R2=—", kind: "run", note: "T1 stores 1 back to memory before any context switch." },
          { lane: 1, op: "LOAD R2", stateLabel: "T2 RUN", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=1 · R2=1", kind: "run", note: "T2 now loads the updated counter (1) into R2." },
          { lane: 1, op: "ADD R2,1", stateLabel: "T2 RUN", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=1 · R2=2", kind: "run", note: "T2 increments R2 from 1 to 2." },
          { lane: 1, op: "STORE 2", stateLabel: "SAFE (2)", sharedVal: "counter = 2", lockOwner: "none", regs: "R1=1 · R2=2", kind: "ok", note: "Sequential schedule happened to finish counter = 2 — safe only by luck!" },
        ],
      };
    }
    if (preempt === "afterLoad") {
      return {
        lanes: ["Thread 1", "Thread 2"],
        steps: [
          { lane: 0, op: "LOAD R1", stateLabel: "T1 PREEMPT", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=0 · R2=—", kind: "run", note: "T1 loads counter (0) into R1 — timer interrupt preempts T1!" },
          { lane: 1, op: "LOAD R2", stateLabel: "T2 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=0 · R2=0", kind: "run", note: "T2 also loads stale counter = 0 into R2 (T1's increment isn't stored yet)." },
          { lane: 1, op: "ADD R2,1", stateLabel: "T2 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=0 · R2=1", kind: "run", note: "T2 computes R2 = 1 in its own register." },
          { lane: 1, op: "STORE 1", stateLabel: "T2 DONE", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=0 · R2=1", kind: "run", note: "T2 writes counter = 1 to RAM and finishes." },
          { lane: 0, op: "ADD R1,1", stateLabel: "T1 RESUME", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=1 · R2=1", kind: "run", note: "T1 resumes with saved stale R1 = 0 and computes R1 = 1." },
          { lane: 0, op: "STORE 1!", stateLabel: "LOST UPDATE", sharedVal: "counter = 1 (≠2)", lockOwner: "none", regs: "R1=1 · R2=1", kind: "fault", note: "RACE CONDITION! T1 overwrites counter with 1 — T2's increment is silently lost!" },
        ],
      };
    }
    return {
      lanes: ["Thread 1", "Thread 2"],
      steps: [
        { lane: 0, op: "LOAD R1", stateLabel: "T1 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=0 · R2=—", kind: "run", note: "T1 loads counter (0) into R1." },
        { lane: 0, op: "ADD R1,1", stateLabel: "T1 PREEMPT", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=1 · R2=—", kind: "run", note: "T1 computes R1 = 1 — timer interrupt preempts right before STORE!" },
        { lane: 1, op: "LOAD R2", stateLabel: "T2 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=1 · R2=0", kind: "run", note: "T2 still reads counter = 0 from memory." },
        { lane: 1, op: "ADD R2,1", stateLabel: "T2 RUN", sharedVal: "counter = 0", lockOwner: "none", regs: "R1=1 · R2=1", kind: "run", note: "T2 increments R2 to 1." },
        { lane: 1, op: "STORE 1", stateLabel: "T2 DONE", sharedVal: "counter = 1", lockOwner: "none", regs: "R1=1 · R2=1", kind: "run", note: "T2 writes counter = 1 to memory." },
        { lane: 0, op: "STORE 1!", stateLabel: "LOST UPDATE", sharedVal: "counter = 1 (≠2)", lockOwner: "none", regs: "R1=1 · R2=1", kind: "fault", note: "RACE CONDITION! T1 writes its stale R1 = 1 over T2's update — final counter = 1!" },
      ],
    };
  }

  if (mode === "mutex") {
    return {
      lanes: ["Thread 1", "Thread 2"],
      steps: [
        { lane: 0, op: "lock(m)", stateLabel: "T1 CS", sharedVal: "counter = 0", lockOwner: "T1", regs: "R1=— · R2=—", kind: "run", note: "T1 atomically acquires mutex m and enters the critical section." },
        { lane: 0, op: "LOAD R1", stateLabel: "T1 PREEMPT", sharedVal: "counter = 0", lockOwner: "T1", regs: "R1=0 · R2=—", kind: "run", note: "T1 loads counter = 0 — timer interrupt switches CPU to T2!" },
        { lane: 1, op: "lock→BLK", stateLabel: "T2 BLOCKED", sharedVal: "counter = 0", lockOwner: "T1", regs: "R1=0 · R2=—", kind: "block", note: "T2 calls lock(m) while T1 holds m → OS parks T2 on m's wait queue." },
        { lane: 0, op: "ADD+ST 1", stateLabel: "T1 CS", sharedVal: "counter = 1", lockOwner: "T1", regs: "R1=1 · R2=—", kind: "run", note: "T1 resumes alone inside the critical section and stores counter = 1." },
        { lane: 0, op: "unlock", stateLabel: "WAKE T2", sharedVal: "counter = 1", lockOwner: "free", regs: "R1=1 · R2=—", kind: "run", note: "T1 releases mutex m and wakes sleeping T2." },
        { lane: 1, op: "lock(m)", stateLabel: "T2 CS", sharedVal: "counter = 1", lockOwner: "T2", regs: "R1=1 · R2=—", kind: "run", note: "T2 acquires mutex m and enters the serialized critical section." },
        { lane: 1, op: "LD+ADD 2", stateLabel: "T2 CS", sharedVal: "counter = 1", lockOwner: "T2", regs: "R1=1 · R2=2", kind: "run", note: "T2 reads counter = 1 and computes R2 = 2." },
        { lane: 1, op: "ST 2; unl", stateLabel: "SAFE (2)", sharedVal: "counter = 2", lockOwner: "free", regs: "R1=1 · R2=2", kind: "ok", note: "Mutual exclusion guarantees counter = 2 under EVERY timer interleaving!" },
      ],
    };
  }

  const base: TraceStep[] = [
    { lane: 1, op: "wait(fill)", stateLabel: "C1 SLEEP", sharedVal: "buf = 0 / 1", lockOwner: "free", regs: "C1:SLEEP · C2:RDY", kind: "block", note: "Consumer C1 sees count == 0, atomically releases m and sleeps on CV fill." },
    { lane: 0, op: "put(item)", stateLabel: "P PRODUCE", sharedVal: "buf = 1 / 1", lockOwner: "Prod", regs: "C1:SLEEP · C2:RDY", kind: "run", note: "Producer locks m, writes 1 item into the bounded buffer (count = 1)." },
    { lane: 0, op: "sig+unl", stateLabel: "C1 READY", sharedVal: "buf = 1 / 1", lockOwner: "free", regs: "C1:READY · C2:RDY", kind: "run", note: "Mesa signal(&fill) moves C1 to READY (does NOT hand off mutex m) and unlocks." },
    { lane: 2, op: "steal get", stateLabel: "C2 STOLE!", sharedVal: "buf = 0 / 1", lockOwner: "free", regs: "C1:READY · C2:OK", kind: "run", note: "Consumer C2 acquires m BEFORE C1 runs, consumes the item (count → 0), and unlocks!" },
  ];

  if (cvGuard === "if") {
    return {
      lanes: ["Producer", "Cons C1", "Cons C2"],
      steps: [
        ...base,
        { lane: 1, op: "wake(if)", stateLabel: "NO RECHECK", sharedVal: "buf = 0 / 1", lockOwner: "C1", regs: "C1:RUN · count=0", kind: "run", note: "C1 wakes from wait(&fill, &m) holding m — broken `if` skips re-checking count!" },
        { lane: 1, op: "get() !!", stateLabel: "UNDERFLOW", sharedVal: "buf = -1 (BUG)", lockOwner: "C1", regs: "C1:CRASH!", kind: "fault", note: "MESA BUG! C1 reads from an empty buffer because `if` trusted stale state across wakeup." },
      ],
    };
  }

  return {
    lanes: ["Producer", "Cons C1", "Cons C2"],
    steps: [
      ...base,
      { lane: 1, op: "while==0", stateLabel: "RE-CHECK", sharedVal: "buf = 0 / 1", lockOwner: "C1", regs: "C1:RUN · count=0", kind: "run", note: "C1 wakes holding m, loops to `while (count == 0)` — detects C2 emptied the buffer!" },
      { lane: 1, op: "re-wait", stateLabel: "C1 SLEEP", sharedVal: "buf = 0 / 1", lockOwner: "free", regs: "C1:SLEEP", kind: "block", note: "C1 safely goes back to sleep on CV fill and releases m." },
      { lane: 0, op: "put+sig", stateLabel: "P PRODUCE", sharedVal: "buf = 1 / 1", lockOwner: "free", regs: "C1:READY", kind: "run", note: "Producer adds a fresh item (count = 1), signals fill, and unlocks m." },
      { lane: 1, op: "get() OK", stateLabel: "SAFE CONSUME", sharedVal: "buf = 0 / 1", lockOwner: "free", regs: "C1:DONE", kind: "ok", note: "C1 re-checks `while (count == 0)` → false! Safely consumes the item with zero underflow." },
    ],
  };
}

export function OsConcurrencyLabWidget({ config }: WidgetProps) {
  const initMode: ConcMode =
    config?.defaultMode === "unlocked" || config?.defaultMode === "mutex" || config?.defaultMode === "condvar"
      ? config.defaultMode : "unlocked";

  const [mode, setMode] = useState<ConcMode>(initMode);
  const [preempt, setPreempt] = useState<PreemptMode>("afterLoad");
  const [cvGuard, setCvGuard] = useState<CvGuard>("if");
  const [step, setStep] = useState(5);
  const [playing, setPlaying] = useState(false);

  const trace = useMemo(() => buildConcurrencyTrace(mode, preempt, cvGuard), [mode, preempt, cvGuard]);
  const maxStep = trace.steps.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const cur = trace.steps[safeStep];

  useEffect(() => {
    if (!playing) return;
    if (safeStep >= maxStep) { setPlaying(false); return; }
    const timer = window.setInterval(() => {
      setStep((s) => { if (s + 1 >= maxStep) { setPlaying(false); return maxStep; } return s + 1; });
    }, 850);
    return () => window.clearInterval(timer);
  }, [playing, safeStep, maxStep]);

  const switchMode = (next: ConcMode) => {
    setPlaying(false);
    setMode(next);
    setStep(next === "mutex" ? 7 : 5);
  };

  const n = trace.steps.length;
  const padL = 74;
  const padR = 16;
  const usableW = 640 - padL - padR;
  const colW = usableW / n;
  const pillW = Math.min(76, colW - 8);
  const laneCount = trace.lanes.length;
  const laneGap = laneCount === 2 ? 70 : 52;
  const topY = laneCount === 2 ? 64 : 52;
  const svgH = topY + (laneCount - 1) * laneGap + 56;
  const laneY = (l: number) => topY + l * laneGap;
  const colCx = (i: number) => padL + colW * (i + 0.5);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Concurrency scenario">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={mode === m.id} onClick={() => switchMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>

      {mode === "unlocked" && (
        <div className="cw-row" role="group" aria-label="Interleaving preemption point">
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={preempt === "afterLoad"} onClick={() => { setPlaying(false); setPreempt("afterLoad"); setStep(5); }}>Preempt after T1 LOAD (Race!)</button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={preempt === "afterAdd"} onClick={() => { setPlaying(false); setPreempt("afterAdd"); setStep(5); }}>Preempt after T1 ADD (Race!)</button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={preempt === "none"} onClick={() => { setPlaying(false); setPreempt("none"); setStep(5); }}>No Preemption (Lucky)</button>
        </div>
      )}

      {mode === "condvar" && (
        <div className="cw-row" role="group" aria-label="Condition variable loop guard">
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={cvGuard === "if"} onClick={() => { setPlaying(false); setCvGuard("if"); setStep(5); }}>Broken if (count == 0)</button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={cvGuard === "while"} onClick={() => { setPlaying(false); setCvGuard("while"); setStep(7); }}>Safe while (count == 0)</button>
        </div>
      )}

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Execution step</span>
            <span className="cw-control-val">{safeStep + 1} / {trace.steps.length}</span>
          </div>
          <input type="range" className="cw-slider" min={0} max={maxStep} step={1} value={safeStep} aria-label="Concurrency trace step" onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} />
        </div>
        <div className="cw-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous step" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}><SkipBack size={14} aria-hidden /></button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= maxStep) setStep(0); setPlaying((p) => !p); }}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : safeStep >= maxStep ? "Replay" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next step" disabled={safeStep >= maxStep} onClick={() => { setPlaying(false); setStep((s) => Math.min(maxStep, s + 1)); }}><SkipForward size={14} aria-hidden /></button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset trace" onClick={() => { setPlaying(false); setStep(0); }}><RotateCcw size={14} aria-hidden /></button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 640 ${svgH}`} className="cw-svg" role="img" aria-label={`Concurrency interleaving diagram for ${mode} at step ${safeStep + 1}`}>
          {/* Layer 1: Lane rails, active time cursor, and context-switch connectors */}
          {trace.lanes.map((lbl, idx) => (
            <g key={lbl}>
              <line x1={padL} x2={640 - padR} y1={laneY(idx)} y2={laneY(idx)} stroke="var(--cw-grid)" strokeWidth={1.5} />
              <text x={padL - 10} y={laneY(idx) + 4} textAnchor="end" className="cw-svg-tag" style={{ fill: LANE_COLORS[idx], fontWeight: 650, fontSize: 11.5 }}>{lbl}</text>
            </g>
          ))}

          <line x1={colCx(safeStep)} x2={colCx(safeStep)} y1={28} y2={svgH - 18} stroke="var(--cw-contrast)" strokeWidth={1.3} strokeDasharray="3 3" />

          {trace.steps.map((st, i) => {
            if (i === 0) return null;
            const prev = trace.steps[i - 1];
            const activeEdge = i <= safeStep;
            return (
              <line
                key={`e-${i}`}
                x1={colCx(i - 1)} y1={laneY(prev.lane)}
                x2={colCx(i)} y2={laneY(st.lane)}
                stroke={prev.lane !== st.lane ? "var(--cw-contrast)" : "var(--cw-axis)"}
                strokeWidth={activeEdge ? 1.8 : 1}
                strokeDasharray={prev.lane !== st.lane ? "4 3" : undefined}
                strokeOpacity={activeEdge ? 0.9 : 0.3}
              />
            );
          })}

          {/* Layer 2: Opaque step pills painted ABOVE all lines */}
          {trace.steps.map((st, i) => {
            const cx = colCx(i);
            const cy = laneY(st.lane);
            const isCur = i === safeStep;
            const reached = i <= safeStep;
            const laneCol = LANE_COLORS[st.lane];
            const stroke = st.kind === "fault" ? "var(--cw-negative)" : st.kind === "ok" ? "var(--cw-positive)" : st.kind === "block" ? "var(--cw-contrast)" : isCur ? "var(--foreground)" : laneCol;
            const fill = !reached
              ? "var(--card)"
              : st.kind === "fault"
                ? "color-mix(in oklab, var(--cw-negative) 22%, var(--card))"
                : st.kind === "ok"
                  ? "color-mix(in oklab, var(--cw-positive) 22%, var(--card))"
                  : isCur
                    ? laneCol
                    : "color-mix(in oklab, var(--cw-accent) 12%, var(--card))";
            const textFill = isCur && st.kind !== "fault" && st.kind !== "ok" ? "var(--card)" : st.kind === "fault" ? "var(--cw-negative)" : st.kind === "ok" ? "var(--cw-positive)" : "var(--foreground)";
            return (
              <g key={`st-${i}`} role="button" tabIndex={0} aria-label={`Step ${i + 1}: ${trace.lanes[st.lane]} ${st.op}`} style={{ cursor: "pointer" }} onClick={() => { setPlaying(false); setStep(i); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPlaying(false); setStep(i); } }}>
                <text x={cx} y={18} textAnchor="middle" className="cw-svg-tick" style={{ fill: isCur ? "var(--foreground)" : "var(--muted-foreground)", fontSize: 10.5, fontWeight: isCur ? 700 : 400 }}>t{i + 1}</text>
                <rect x={cx - pillW / 2} y={cy - 15} width={pillW} height={30} rx={5} fill={fill} stroke={stroke} strokeWidth={isCur || st.kind === "fault" ? 2 : 1.2} strokeDasharray={st.kind === "block" ? "4 2" : undefined} />
                <text x={cx} y={cy + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: textFill, fontSize: pillW < 62 ? 9.5 : 10.5, fontWeight: 650 }}>{st.op}</text>
              </g>
            );
          })}
          <text x={624} y={svgH - 6} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>dashed jump = context switch · click any step to inspect</text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric"><span className="cw-metric-k">Shared Memory</span><span className={`cw-metric-v ${cur.kind === "fault" ? "cw-negative" : cur.kind === "ok" ? "cw-positive" : "cw-accent"}`}>{cur.sharedVal}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Mutex Lock Owner</span><span className="cw-metric-v">{cur.lockOwner}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Registers / Threads</span><span className="cw-metric-v">{cur.regs}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Step Verdict</span><span className={`cw-metric-v ${cur.kind === "fault" ? "cw-negative" : cur.kind === "ok" ? "cw-positive" : "cw-contrast"}`}>{cur.stateLabel}</span></div>
      </div>
      <p className="cw-note">{cur.note}</p>
    </div>
  );
}
