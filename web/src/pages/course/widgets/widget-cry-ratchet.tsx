import { useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type Party = "A" | "B";
type MsgVerdict = "safe" | "fs-safe" | "leaked" | "healed";

interface RatchetMsg {
  id: number;
  sender: Party;
  epoch: number;
  aVer: number;
  bVer: number;
  dhRotated: boolean;
  verdict: MsgVerdict;
  mkHex: string;
  ckHex: string;
  rkHex: string;
}

interface RatchetState {
  msgs: RatchetMsg[];
  epoch: number;
  aVer: number;
  bVer: number;
  lastSender: Party;
  eveHasRK: boolean;
  eveHasChain: boolean;
  eveAliceDh: number | null;
  eveBobDh: number | null;
  compromisedAfterMsg: number | null;
  compromisedParty: Party | null;
  hadCompromise: boolean;
  healed: boolean;
  seed: number;
}

const TAP = { minHeight: 44 };
const SUB_MAP: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉" };
const toSub = (n: number): string => String(n).replace(/[0-9]/g, (d) => SUB_MAP[d] ?? d);

function toyHex(seed: number, salt: number): string {
  const h = (Math.imul((seed ^ salt) >>> 0, 2654435761) >>> 16) & 0xffff;
  return h.toString(16).toUpperCase().padStart(4, "0");
}

function sendNext(prev: RatchetState, sender: Party): RatchetState {
  const nextId = prev.msgs.length + 1;
  const dhRotated = prev.msgs.length > 0 && sender !== prev.lastSender;
  const nextEpoch = dhRotated ? prev.epoch + 1 : prev.epoch;
  const nextAVer = dhRotated && sender === "A" ? prev.aVer + 1 : prev.aVer;
  const nextBVer = dhRotated && sender === "B" ? prev.bVer + 1 : prev.bVer;

  let nextEveRK = prev.eveHasRK;
  let nextEveChain = prev.eveHasChain;
  if (dhRotated) {
    // By CDH, passive Eve computes DH(DHs_new, DHp_peer) iff Eve stole the peer's active DH private key
    const peerPrivateKnown = sender === "B" ? prev.eveAliceDh === nextAVer : prev.eveBobDh === nextBVer;
    nextEveRK = prev.eveHasRK && peerPrivateKnown;
    nextEveChain = nextEveRK;
  }

  const nextHealed = prev.healed || (prev.hadCompromise && !nextEveRK);
  const verdict: MsgVerdict = nextEveChain ? "leaked" : nextHealed ? "healed" : "safe";
  const nextSeed = (prev.seed * 1103515245 + 12345 + nextId * 17) >>> 0;

  const msg: RatchetMsg = {
    id: nextId,
    sender,
    epoch: nextEpoch,
    aVer: nextAVer,
    bVer: nextBVer,
    dhRotated,
    verdict,
    mkHex: toyHex(nextSeed, 0x1a2b),
    ckHex: toyHex(nextSeed, 0x5c3d),
    rkHex: toyHex(nextEpoch * 97 + 13, 0x9e7f),
  };

  return {
    ...prev,
    msgs: [...prev.msgs, msg],
    epoch: nextEpoch,
    aVer: nextAVer,
    bVer: nextBVer,
    lastSender: sender,
    eveHasRK: nextEveRK,
    eveHasChain: nextEveChain,
    healed: nextHealed,
    seed: nextSeed,
  };
}

function createInitialState(): RatchetState {
  const base: RatchetState = {
    msgs: [],
    epoch: 0,
    aVer: 1,
    bVer: 1,
    lastSender: "A",
    eveHasRK: false,
    eveHasChain: false,
    eveAliceDh: null,
    eveBobDh: null,
    compromisedAfterMsg: null,
    compromisedParty: null,
    hadCompromise: false,
    healed: false,
    seed: 0x42a91c,
  };
  return sendNext(sendNext(base, "A"), "A");
}

function verdictColor(v: MsgVerdict): string {
  if (v === "leaked") return "var(--cw-negative)";
  if (v === "fs-safe") return "var(--cw-positive)";
  if (v === "healed") return "var(--cw-accent)";
  return "var(--foreground)";
}

function verdictLabel(v: MsgVerdict): string {
  if (v === "leaked") return "LEAKED";
  if (v === "fs-safe") return "FS SAFE";
  if (v === "healed") return "HEALED";
  return "SAFE";
}

export function CryRatchetLabWidget(_props: WidgetProps) {
  const [state, setState] = useState<RatchetState>(() => createInitialState());

  const handleSend = (sender: Party) => setState((s) => sendNext(s, sender));

  const handleCompromise = () => {
    setState((prev) => {
      const last = prev.msgs[prev.msgs.length - 1];
      if (!last) return prev;
      const victim = prev.lastSender;
      return {
        ...prev,
        msgs: prev.msgs.map((m) => (m.verdict === "safe" || m.verdict === "healed" ? { ...m, verdict: "fs-safe" } : m)),
        eveHasRK: true,
        eveHasChain: true,
        eveAliceDh: victim === "A" ? prev.aVer : prev.eveAliceDh,
        eveBobDh: victim === "B" ? prev.bVer : prev.eveBobDh,
        compromisedAfterMsg: last.id,
        compromisedParty: victim,
        hadCompromise: true,
        healed: false,
      };
    });
  };

  const handleReset = () => setState(createInitialState());

  const visible = state.msgs.slice(-7);
  const latest = state.msgs[state.msgs.length - 1];
  const fsCount = state.msgs.filter((m) => m.verdict === "fs-safe").length;
  const leakCount = state.msgs.filter((m) => m.verdict === "leaked").length;
  const healCount = state.msgs.filter((m) => m.verdict === "healed").length;

  // Group visible messages into contiguous DH root epochs for the top track
  const epochs: Array<{ epoch: number; startIdx: number; endIdx: number; aVer: number; bVer: number; leaked: boolean; healed: boolean }> = [];
  visible.forEach((m, idx) => {
    const prevEp = epochs[epochs.length - 1];
    if (!prevEp || prevEp.epoch !== m.epoch) {
      epochs.push({
        epoch: m.epoch,
        startIdx: idx,
        endIdx: idx,
        aVer: m.aVer,
        bVer: m.bVer,
        leaked: m.verdict === "leaked",
        healed: m.verdict === "healed",
      });
    } else {
      prevEp.endIdx = idx;
      if (m.verdict === "leaked") prevEp.leaked = true;
      if (m.verdict === "healed") prevEp.healed = true;
    }
  });

  const colX = (idx: number) => {
    const n = visible.length;
    if (n <= 1) return 320;
    const span = Math.min(540, (n - 1) * 86);
    const start = 320 - span / 2;
    return start + (idx * span) / (n - 1);
  };

  const victim = state.compromisedParty;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} onClick={() => handleSend("A")}>
            Alice Sends {state.lastSender === "B" ? "(DH Turn)" : "(KDF Step)"}
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => handleSend("B")}>
            Bob Replies {state.lastSender === "A" ? "(DH Turn)" : "(KDF Step)"}
          </button>
        </div>
        <div className="cw-row">
          <button
            type="button"
            className="cw-btn"
            style={TAP}
            aria-pressed={state.eveHasChain}
            disabled={state.compromisedAfterMsg === latest?.id}
            onClick={handleCompromise}
          >
            Compromise Current Key
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={handleReset}>
            Reset
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 248" className="cw-svg" role="img" aria-label="Signal Double Ratchet root chain, symmetric chain, and message security timeline">
          <text x={16} y={20} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)" }}>
            Outer DH Root Ratchet (Post-Compromise Healing)
          </text>
          <text x={624} y={20} textAnchor="end" className="cw-svg-tag" style={{ fill: state.eveHasChain ? "var(--cw-negative)" : state.healed ? "var(--cw-positive)" : "var(--cw-accent)", fontWeight: 600 }}>
            {state.eveHasChain
              ? `Eve active · holds ${state.compromisedParty === "A" ? `DHs_A${state.eveAliceDh}` : `DHs_B${state.eveBobDh}`} + RK`
              : state.healed
                ? "Post-Compromise Security Restored"
                : "Channel Confidential"}
          </text>

          {/* Layer 1: Root chain arrows + feed-down links */}
          {epochs.slice(1).map((ep, idx) => {
            const x1 = (colX(epochs[idx].startIdx) + colX(epochs[idx].endIdx)) / 2;
            const x2 = (colX(ep.startIdx) + colX(ep.endIdx)) / 2;
            return <line key={`rk-e-${ep.epoch}`} x1={x1} y1={52} x2={x2} y2={52} stroke="var(--cw-axis)" strokeWidth={1.6} />;
          })}
          {epochs.map((ep) => {
            const cx = (colX(ep.startIdx) + colX(ep.endIdx)) / 2;
            const targetX = colX(ep.startIdx);
            return <line key={`feed-${ep.epoch}`} x1={cx} y1={68} x2={targetX} y2={112} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="3 3" />;
          })}

          {/* Layer 2: Opaque Root Key epoch pills */}
          {epochs.map((ep) => {
            const cx = (colX(ep.startIdx) + colX(ep.endIdx)) / 2;
            const stroke = ep.leaked ? "var(--cw-negative)" : ep.healed ? "var(--cw-positive)" : "var(--cw-accent)";
            return (
              <g key={`rk-${ep.epoch}`}>
                <rect x={cx - 38} y={35} width={76} height={34} rx={6} fill="var(--card)" stroke={stroke} strokeWidth={1.5} />
                <text x={cx} y={50} textAnchor="middle" className="cw-svg-tag" style={{ fill: stroke, fontWeight: 700, fontSize: 11.5 }}>
                  RK{toSub(ep.epoch)}
                </text>
                <text x={cx} y={63} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>
                  DH(A{ep.aVer}, B{ep.bVer})
                </text>
              </g>
            );
          })}

          {/* Layer 3: Inner symmetric KDF horizontal arrows */}
          <text
            x={16}
            y={96}
            className="cw-svg-tag"
            stroke="var(--cw-stage-bg)"
            strokeWidth={6}
            paintOrder="stroke"
            style={{ fill: "var(--muted-foreground)" }}
          >
            Inner Symmetric KDF Ratchet (Past MK deleted → Forward Secrecy)
          </text>
          {visible.slice(1).map((m, idx) => {
            const x1 = colX(idx);
            const x2 = colX(idx + 1);
            const sameChain = !m.dhRotated;
            return (
              <line
                key={`ck-e-${m.id}`}
                x1={x1}
                y1={132}
                x2={x2}
                y2={132}
                stroke={sameChain ? "var(--cw-accent)" : "var(--cw-hairline)"}
                strokeWidth={sameChain ? 1.8 : 1}
                strokeDasharray={sameChain ? undefined : "3 3"}
              />
            );
          })}

          {/* Compromise vertical marker right after stolen snapshot */}
          {state.compromisedAfterMsg !== null && (() => {
            const idx = visible.findIndex((m) => m.id === state.compromisedAfterMsg);
            if (idx < 0) return null;
            const mx = idx < visible.length - 1 ? (colX(idx) + colX(idx + 1)) / 2 : Math.min(596, colX(idx) + 42);
            return (
              <g>
                <line x1={mx} y1={104} x2={mx} y2={218} stroke="var(--cw-negative)" strokeWidth={1.8} strokeDasharray="4 3" />
                <rect x={mx - 35} y={154} width={70} height={17} rx={4} fill="var(--card)" stroke="var(--cw-negative)" strokeWidth={1.2} />
                <text x={mx} y={166} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-negative)", fontWeight: 700, fontSize: 9.5 }}>
                  RAM STOLEN
                </text>
              </g>
            );
          })()}

          {/* Layer 4: Opaque CK nodes + vertical MK drops + verdict pills */}
          {visible.map((m, idx) => {
            const cx = colX(idx);
            const isLatest = m.id === latest?.id;
            const col = verdictColor(m.verdict);
            return (
              <g key={`m-${m.id}`}>
                <line x1={cx} y1={148} x2={cx} y2={176} stroke={col} strokeWidth={1.3} strokeOpacity={0.7} />
                <rect
                  x={cx - 28}
                  y={114}
                  width={56}
                  height={34}
                  rx={6}
                  fill="var(--card)"
                  stroke={isLatest ? col : "var(--cw-hairline)"}
                  strokeWidth={isLatest ? 1.8 : 1.1}
                  strokeDasharray={isLatest ? undefined : "3 2"}
                />
                <text x={cx} y={129} textAnchor="middle" className="cw-svg-tag" style={{ fill: m.sender === "A" ? "var(--cw-accent)" : "var(--cw-contrast)", fontWeight: 700, fontSize: 11 }}>
                  #{m.id} {m.sender === "A" ? "Alice" : "Bob"}
                </text>
                <text x={cx} y={142} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>
                  {isLatest ? `CK:${m.ckHex}` : "CK erased"}
                </text>

                <rect x={cx - 32} y={176} width={64} height={38} rx={6} fill="var(--card)" stroke={col} strokeWidth={1.4} />
                <text x={cx} y={192} textAnchor="middle" className="cw-svg-tag" style={{ fill: col, fontWeight: 700, fontSize: 10.5 }}>
                  {verdictLabel(m.verdict)}
                </text>
                <text x={cx} y={206} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>
                  MK{toSub(m.id)} del
                </text>
              </g>
            );
          })}

          <text x={320} y={238} textAnchor="middle" className="cw-svg-tick" style={{ fill: state.eveHasChain ? "var(--cw-contrast)" : "var(--muted-foreground)", fontSize: 10.5 }}>
            {!state.hadCompromise && "Click 'Compromise Current Key' to snapshot RAM, then step Alice & Bob for FS + PCS."}
            {state.eveHasChain && victim === "A" && state.lastSender === "A" && "Eve stole Alice's RAM (DHs_A, RK). Click 'Bob Replies', then 'Alice Sends' to heal."}
            {state.eveHasChain && victim === "A" && state.lastSender === "B" && "Bob used leaked DHp_A (still readable). Click 'Alice Sends' for fresh DH_A to heal!"}
            {state.eveHasChain && victim === "B" && state.lastSender === "B" && "Eve stole Bob's RAM (DHs_B, RK). Click 'Alice Sends', then 'Bob Replies' to heal."}
            {state.eveHasChain && victim === "B" && state.lastSender === "A" && "Alice used leaked DHp_B (still readable). Click 'Bob Replies' for fresh DH_B to heal!"}
            {state.healed && "Fresh ephemeral DH pairs from both sides locked passive Eve out — PCS restored!"}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Ratchet state</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`\\text{RK}_{${state.epoch}},\\; \\text{DH}(A_{${state.aVer}}, B_{${state.bVer}})`} />
          </span>
          <span className="cw-metric-k">Active keys: RK {latest?.rkHex} · CK {latest?.ckHex}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Forward Secrecy (past)</span>
          <span className="cw-metric-v cw-positive">
            {state.hadCompromise ? `${fsCount} past msg(s) protected` : `${state.msgs.length} MK(s) zeroized`}
          </span>
          <span className="cw-metric-k">One-way <CourseMath tex="\mathrm{KDF\_CK}" /> cannot rewind</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Compromise &amp; PCS healing</span>
          <span className={`cw-metric-v ${state.eveHasChain ? "cw-negative" : state.healed ? "cw-positive" : "cw-accent"}`}>
            {state.eveHasChain ? `${leakCount} leaked · healing pending` : state.healed ? `${healCount} healed (Eve locked out)` : "No compromise triggered"}
          </span>
          <span className="cw-metric-k">Full DH round-trip restores secrecy</span>
        </div>
      </div>
    </div>
  );
}
