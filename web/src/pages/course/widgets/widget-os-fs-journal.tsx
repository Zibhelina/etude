import { useMemo, useState } from "react";
import { RotateCcw, SkipBack, SkipForward, Zap } from "lucide-react";
import { clamp, type WidgetProps } from "./calc-plot";

type FsMode = "naive" | "journal" | "cow";
type NaiveOrder = "idb" | "bdi";
type VerdictKind = "clean" | "replay" | "corrupt";

interface DiskState {
  inodeText: string;
  inodeTone: "neutral" | "good" | "bad";
  bitmapText: string;
  bitmapTone: "neutral" | "good" | "bad";
  dataText: string;
  dataTone: "neutral" | "good" | "bad";
  auxTitle: string;
  auxItems: Array<{ label: string; state: "empty" | "written" | "commit" | "discard" }>;
  verdict: string;
  verdictKind: VerdictKind;
  appendOutcome: string;
  recoveryCost: string;
  note: string;
}

interface StepDef { id: string; short: string; detail: string; }

const MODES: Array<{ id: FsMode; label: string }> = [
  { id: "naive", label: "Naive FS" },
  { id: "journal", label: "Ordered Journaling" },
  { id: "cow", label: "Copy-on-Write (CoW)" },
];

function getSteps(mode: FsMode, naiveOrder: NaiveOrder): StepDef[] {
  if (mode === "naive") {
    return naiveOrder === "idb"
      ? [
          { id: "0", short: "Start", detail: "Old consistent file" },
          { id: "1", short: "Write I", detail: "Inode → Blk 42" },
          { id: "2", short: "Write D", detail: "Data → Blk 42" },
          { id: "3", short: "Write B", detail: "Bitmap[42] = 1" },
        ]
      : [
          { id: "0", short: "Start", detail: "Old consistent file" },
          { id: "1", short: "Write B", detail: "Bitmap[42] = 1" },
          { id: "2", short: "Write D", detail: "Data → Blk 42" },
          { id: "3", short: "Write I", detail: "Inode → Blk 42" },
        ];
  }
  if (mode === "journal") {
    return [
      { id: "0", short: "Start", detail: "Old state" },
      { id: "1", short: "TxB", detail: "Log begin" },
      { id: "2", short: "Data D", detail: "Home Blk 42" },
      { id: "3", short: "Meta I,B", detail: "Log payload" },
      { id: "4", short: "TxE", detail: "Commit barrier" },
      { id: "5", short: "Ckpt", detail: "Write I,B home" },
    ];
  }
  return [
    { id: "0", short: "Start", detail: "Root = R" },
    { id: "1", short: "Write D'", detail: "Free Blk 42" },
    { id: "2", short: "Write I',B'", detail: "Shadow tree R'" },
    { id: "3", short: "Flush", detail: "Barrier durable" },
    { id: "4", short: "Swap Root", detail: "Uberblock → R'" },
  ];
}

function evaluateState(mode: FsMode, naiveOrder: NaiveOrder, step: number, crashed: boolean): DiskState {
  if (mode === "naive") {
    const done = step >= 3;
    if (step === 0) {
      return {
        inodeText: "old ptrs", inodeTone: "neutral", bitmapText: "B[42] = 0 (free)", bitmapTone: "neutral",
        dataText: "old garbage", dataTone: "neutral", auxTitle: "Consistency Check (I · B · D)",
        auxItems: [{ label: "I=old", state: "written" }, { label: "B[42]=0", state: "written" }, { label: "Clean", state: "commit" }],
        verdict: "Consistent (Old File)", verdictKind: "clean", appendOutcome: crashed ? "Cleanly Not Started" : "Pending",
        recoveryCost: "None needed", note: "No writes have reached disk yet. Advance to a write step and click Cut Power! to inject a crash.",
      };
    }
    if (done) {
      return {
        inodeText: "ptr → Blk 42", inodeTone: "good", bitmapText: "B[42] = 1 (used)", bitmapTone: "good",
        dataText: "valid Data D", dataTone: "good", auxTitle: "Consistency Check (I · B · D)",
        auxItems: [{ label: "I→42", state: "commit" }, { label: "B[42]=1", state: "commit" }, { label: "D valid", state: "commit" }],
        verdict: "Consistent (Appended)", verdictKind: "clean", appendOutcome: "Preserved",
        recoveryCost: "None needed", note: "All three writes (I, B, D) reached platters before power loss — file system is consistent.",
      };
    }
    if (naiveOrder === "idb" && step === 1) {
      return {
        inodeText: "ptr → Blk 42!", inodeTone: "bad", bitmapText: "B[42] = 0 (FREE!)", bitmapTone: "bad",
        dataText: "GARBAGE bytes", dataTone: "bad", auxTitle: "Corruption Detected on Reboot",
        auxItems: [{ label: "Dangling I→42", state: "discard" }, { label: "B[42]=0 Mismatch", state: "discard" }, { label: "Garbage Data", state: "discard" }],
        verdict: "CORRUPT: Garbage + Alias", verdictKind: "corrupt", appendOutcome: "Corrupted Data!",
        recoveryCost: "Full fsck O(disk)",
        note: "CRASH AFTER I ONLY: Inode points to uninitialized garbage in Blk 42 AND bitmap still marks Blk 42 free! Reading the file leaks stale disk garbage.",
      };
    }
    if (naiveOrder === "idb" && step === 2) {
      return {
        inodeText: "ptr → Blk 42", inodeTone: "good", bitmapText: "B[42] = 0 (FREE!)", bitmapTone: "bad",
        dataText: "valid Data D", dataTone: "good", auxTitle: "Corruption Detected on Reboot",
        auxItems: [{ label: "I→42 (valid)", state: "written" }, { label: "B[42]=0 FREE!", state: "discard" }, { label: "Aliasing Hazard", state: "discard" }],
        verdict: "CORRUPT: Silent Aliasing", verdictKind: "corrupt", appendOutcome: "Overwrite Hazard!",
        recoveryCost: "Full fsck O(disk)",
        note: "CRASH AFTER I + D (B LOST): Inode points to valid D, but bitmap marks Blk 42 free! The next file allocated will silently overwrite this block.",
      };
    }
    return {
      inodeText: "old ptrs (no 42)", inodeTone: "neutral", bitmapText: "B[42] = 1 (LEAK!)", bitmapTone: "bad",
      dataText: step === 2 ? "unlinked Data D" : "old garbage", dataTone: step === 2 ? "neutral" : "neutral",
      auxTitle: "Corruption Detected on Reboot",
      auxItems: [{ label: "B[42]=1 Used", state: "discard" }, { label: "No Inode Ref", state: "discard" }, { label: "Space Leak", state: "discard" }],
      verdict: "CORRUPT: Space Leak", verdictKind: "corrupt", appendOutcome: "Lost + Block Leaked",
      recoveryCost: "Full fsck O(disk)",
      note: step === 1
        ? "CRASH AFTER B ONLY: Blk 42 is marked allocated in the bitmap, yet no inode references it — permanent space leak until a slow full-disk fsck scans every inode!"
        : "CRASH AFTER B + D (I LOST): Data D is on disk and Blk 42 is marked used, but Inode I was never updated — Blk 42 is leaked forever until fsck repairs it.",
    };
  }

  if (mode === "journal") {
    const committed = step >= 4;
    const checkpointed = step >= 5;
    const replayed = crashed && committed && !checkpointed;
    const homeUpdated = checkpointed || replayed;
    return {
      inodeText: homeUpdated ? (replayed ? "REPLAY → Blk 42" : "ptr → Blk 42") : "old ptrs (safe)",
      inodeTone: homeUpdated ? "good" : "neutral",
      bitmapText: homeUpdated ? (replayed ? "REPLAY B[42]=1" : "B[42] = 1") : "B[42] = 0 (safe)",
      bitmapTone: homeUpdated ? "good" : "neutral",
      dataText: step >= 2 ? (homeUpdated ? "valid Data D" : "D on free Blk 42") : "old garbage",
      dataTone: step >= 2 && homeUpdated ? "good" : "neutral",
      auxTitle: crashed ? (committed ? "Journal Recovery: REPLAY Tx!" : "Journal Recovery: DISCARD Tx") : "Write-Ahead Journal Log",
      auxItems: [
        { label: "TxB", state: step >= 1 ? (crashed && !committed ? "discard" : "written") : "empty" },
        { label: "Log I,B", state: step >= 3 ? (crashed && !committed ? "discard" : "written") : "empty" },
        { label: "TxE", state: committed ? "commit" : "empty" },
      ],
      verdict: replayed ? "Consistent (Replayed Tx)" : homeUpdated ? "Consistent (Checkpointed)" : "Consistent (Clean Rollback)",
      verdictKind: replayed ? "replay" : "clean",
      appendOutcome: homeUpdated ? "Preserved Atomically" : crashed ? "Cleanly Rolled Back" : "In Progress",
      recoveryCost: crashed ? (committed && !checkpointed ? "O(|log|) Journal Replay" : "O(|log|) Discard Uncommitted") : "None",
      note: !crashed
        ? "Ordered journaling writes Data D to home disk BEFORE committing TxE in the log — guaranteeing metadata can never point to garbage."
        : !committed
          ? "POWER CUT BEFORE TxE: Reboot sees no commit block TxE, so it discards the partial journal entry. Old file is 100% intact; Data D on free Blk 42 is ignored."
          : !checkpointed
            ? "POWER CUT AFTER TxE (BEFORE CHECKPOINT): Reboot finds complete TxB..I,B..TxE and replays I & B onto home disk — pointing to already-flushed Data D!"
            : "POWER CUT AFTER CHECKPOINT: Transaction was already committed and checkpointed to home disk — clean mount with zero corruption.",
    };
  }

  // Copy-on-Write
  const swapped = step >= 4;
  return {
    inodeText: swapped ? "R' → I' → Blk 42" : "R → old Inode",
    inodeTone: swapped ? "good" : "neutral",
    bitmapText: swapped ? "R' → B'[42]=1" : "R → old Bitmap",
    bitmapTone: swapped ? "good" : "neutral",
    dataText: step >= 1 ? (swapped ? "valid Data D'" : "shadow D' (unlinked)") : "free Blk 42",
    dataTone: swapped ? "good" : "neutral",
    auxTitle: swapped ? "Uberblock → New Tree R'" : "Uberblock → Old Tree R",
    auxItems: [
      { label: "Old Tree R", state: swapped ? "written" : "commit" },
      { label: "Shadow R'", state: step >= 2 ? (swapped ? "commit" : crashed ? "discard" : "written") : "empty" },
      { label: swapped ? "Uber→R'" : "Uber→R", state: "commit" },
    ],
    verdict: swapped ? "Consistent (Atomic R')" : "Consistent (Old Tree R)",
    verdictKind: "clean",
    appendOutcome: swapped ? "Preserved Atomically" : crashed ? "Cleanly Rolled Back" : "Staging Shadow Tree",
    recoveryCost: crashed ? "O(1) Instant Mount (0 Replay)" : "None",
    note: !crashed
      ? "CoW never overwrites live blocks: it writes D', I', B' into free space, flushes a barrier, then atomically flips one Uberblock pointer R → R'."
      : !swapped
        ? "POWER CUT BEFORE UBERBLOCK SWAP: Active Uberblock still points to untouched old tree R. Partial shadow blocks are simply unreferenced free space — O(1) mount!"
        : "POWER CUT AFTER UBERBLOCK SWAP: Single-sector root pointer already points to pre-flushed tree R'. Every block and pointer is 100% consistent!",
  };
}

const toneColor = (t: "neutral" | "good" | "bad") =>
  t === "good" ? "var(--cw-positive)" : t === "bad" ? "var(--cw-negative)" : "var(--cw-axis)";

const auxColor = (s: "empty" | "written" | "commit" | "discard") =>
  s === "commit" ? "var(--cw-positive)" : s === "discard" ? "var(--cw-negative)" : s === "written" ? "var(--cw-accent)" : "var(--cw-hairline)";

export function OsFsJournalLabWidget({ config }: WidgetProps) {
  const initMode: FsMode =
    config?.defaultMode === "naive" || config?.defaultMode === "journal" || config?.defaultMode === "cow"
      ? config.defaultMode : "journal";

  const [mode, setMode] = useState<FsMode>(initMode);
  const [naiveOrder, setNaiveOrder] = useState<NaiveOrder>("idb");
  const [step, setStep] = useState(initMode === "naive" ? 1 : 4);
  const [crashed, setCrashed] = useState(true);

  const steps = useMemo(() => getSteps(mode, naiveOrder), [mode, naiveOrder]);
  const maxStep = steps.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const state = useMemo(() => evaluateState(mode, naiveOrder, safeStep, crashed), [mode, naiveOrder, safeStep, crashed]);

  const switchMode = (next: FsMode) => {
    setMode(next);
    setStep(next === "naive" ? 1 : next === "journal" ? 4 : 2);
    setCrashed(true);
  };

  const stepW = Math.floor((600 - (steps.length - 1) * 14) / steps.length);
  const stepX = (i: number) => 20 + i * (stepW + 14);
  const cutLineX = safeStep < maxStep ? stepX(safeStep) + stepW + 7 : stepX(safeStep) + stepW + 6;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="File system crash consistency design">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={mode === m.id} onClick={() => switchMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>

      <div className="cw-row-between">
        <div className="cw-row">
          <button type="button" className="cw-btn" style={{ minHeight: 44, borderColor: crashed ? "var(--cw-negative)" : undefined, color: crashed ? "var(--cw-negative)" : undefined }} aria-pressed={crashed} onClick={() => setCrashed((c) => !c)}>
            <Zap size={14} aria-hidden />
            <span>{crashed ? "Power Cut Active!" : "Cut Power!"}</span>
          </button>
          {mode === "naive" && (
            <>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={naiveOrder === "idb"} onClick={() => { setNaiveOrder("idb"); setStep(1); setCrashed(true); }}>Order: I → D → B</button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={naiveOrder === "bdi"} onClick={() => { setNaiveOrder("bdi"); setStep(1); setCrashed(true); }}>Order: B → D → I</button>
            </>
          )}
        </div>
        <div className="cw-row">
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous write step" disabled={safeStep <= 0} onClick={() => setStep((s) => Math.max(0, s - 1))}><SkipBack size={14} aria-hidden /></button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next write step" disabled={safeStep >= maxStep} onClick={() => setStep((s) => Math.min(maxStep, s + 1))}><SkipForward size={14} aria-hidden /></button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset simulator" onClick={() => { setStep(0); setCrashed(false); }}><RotateCcw size={14} aria-hidden /></button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 248" className="cw-svg" role="img" aria-label={`${mode} crash consistency simulation at step ${safeStep}`}>
          <text x={20} y={18} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
            Write Pipeline — tap any step to move the {crashed ? "power-cut point" : "write cursor"}
          </text>

          {/* Layer 1: Pipeline connectors BEFORE step boxes */}
          {steps.map((_, i) => i < maxStep ? (
            <line key={`ln-${i}`} x1={stepX(i) + stepW} y1={48} x2={stepX(i + 1)} y2={48} stroke={i < safeStep ? "var(--cw-accent)" : "var(--cw-grid)"} strokeWidth={1.8} />
          ) : null)}

          {/* Layer 2: Opaque step boxes */}
          {steps.map((st, i) => {
            const x = stepX(i);
            const reached = i <= safeStep;
            const isCur = i === safeStep;
            const lostAfterCrash = crashed && i > safeStep;
            const fill = lostAfterCrash
              ? "var(--cw-stage-bg)"
              : isCur
                ? "var(--cw-accent)"
                : reached
                  ? "color-mix(in oklab, var(--cw-accent) 16%, var(--card))"
                  : "var(--card)";
            return (
              <g key={st.id} role="button" tabIndex={0} aria-label={`Step ${i}: ${st.short} (${st.detail})`} style={{ cursor: "pointer" }} onClick={() => setStep(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setStep(i); } }}>
                <rect x={x} y={26} width={stepW} height={44} rx={4} fill={fill} stroke={isCur ? "var(--foreground)" : reached ? "var(--cw-accent)" : "var(--cw-hairline)"} strokeWidth={isCur ? 1.8 : 1.1} strokeDasharray={lostAfterCrash ? "4 3" : undefined} />
                <text x={x + stepW / 2} y={45} textAnchor="middle" className="cw-svg-tag" style={{ fill: isCur ? "var(--card)" : lostAfterCrash ? "var(--muted-foreground)" : "var(--foreground)", fontWeight: 650, fontSize: 11 }}>{st.short}</text>
                <text x={x + stepW / 2} y={61} textAnchor="middle" className="cw-svg-tick" style={{ fill: isCur ? "var(--card)" : "var(--muted-foreground)", fontSize: 9.5 }}>{lostAfterCrash ? "LOST" : st.detail}</text>
              </g>
            );
          })}

          {crashed && (
            <g>
              <line x1={cutLineX} x2={cutLineX} y1={20} y2={84} stroke="var(--cw-negative)" strokeWidth={2.2} strokeDasharray="4 2" />
              <text x={Math.min(585, Math.max(55, cutLineX))} y={96} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 10.5, fontWeight: 700 }}>⚡ POWER CUT</text>
            </g>
          )}

          {/* Bottom left: Home Disk post-recovery blocks */}
          <rect x={20} y={110} width={356} height={124} rx={4} fill="var(--card)" stroke={state.verdictKind === "corrupt" ? "var(--cw-negative)" : "var(--cw-hairline)"} strokeWidth={state.verdictKind === "corrupt" ? 1.8 : 1.1} />
          <text x={34} y={130} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 650, fontSize: 11.5 }}>
            Home Disk State {crashed ? "(After Reboot Recovery)" : "(Live)"}
          </text>
          {[
            { k: "Inode I", v: state.inodeText, t: state.inodeTone, y: 142 },
            { k: "Bitmap B", v: state.bitmapText, t: state.bitmapTone, y: 170 },
            { k: "Data Blk 42", v: state.dataText, t: state.dataTone, y: 198 },
          ].map((row) => (
            <g key={row.k}>
              <rect x={34} y={row.y} width={328} height={24} rx={3} fill="var(--cw-stage-bg)" stroke={toneColor(row.t)} strokeWidth={1.1} />
              <text x={44} y={row.y + 16} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>{row.k}</text>
              <text x={352} y={row.y + 16} textAnchor="end" className="cw-svg-tick" style={{ fill: row.t === "good" ? "var(--cw-positive)" : row.t === "bad" ? "var(--cw-negative)" : "var(--foreground)", fontWeight: 650, fontSize: 11.5 }}>{row.v}</text>
            </g>
          ))}

          {/* Bottom right: Journal / CoW Uberblock / Consistency panel */}
          <rect x={392} y={110} width={228} height={124} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.1} />
          <text x={506} y={130} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 650, fontSize: 11 }}>{state.auxTitle}</text>
          {state.auxItems.map((it, idx) => {
            const ry = 142 + idx * 28;
            const col = auxColor(it.state);
            return (
              <g key={it.label}>
                <rect x={406} y={ry} width={200} height={24} rx={3} fill={it.state === "empty" ? "var(--cw-stage-bg)" : `color-mix(in oklab, ${col} 15%, var(--card))`} stroke={col} strokeWidth={1.2} />
                <text x={506} y={ry + 16} textAnchor="middle" className="cw-svg-tag" style={{ fill: it.state === "empty" ? "var(--muted-foreground)" : col, fontWeight: 650, fontSize: 11 }}>
                  {it.label} {it.state === "empty" ? "(empty)" : it.state === "commit" ? "✓" : it.state === "discard" ? "✗" : "•"}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric"><span className="cw-metric-k">Disk Verdict</span><span className={`cw-metric-v ${state.verdictKind === "corrupt" ? "cw-negative" : state.verdictKind === "replay" ? "cw-accent" : "cw-positive"}`}>{state.verdict}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Append Outcome</span><span className="cw-metric-v">{state.appendOutcome}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Recovery Work</span><span className="cw-metric-v cw-contrast">{state.recoveryCost}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Crash Point</span><span className="cw-metric-v">{crashed ? `After ${steps[safeStep].short}` : "Running (No Crash)"}</span></div>
      </div>
      <p className="cw-note">{state.note}</p>
    </div>
  );
}
