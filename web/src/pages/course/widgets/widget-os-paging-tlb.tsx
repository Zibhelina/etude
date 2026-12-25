import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type LabTab = "translate" | "replace";
type RepPolicy = "lru" | "fifo" | "clock";
interface PteEntry { present: boolean; pfn: number; perms: string; }
interface TlbSlot { vpn: number; pfn: number; }
interface RepStep {
  idx: number; page: number; hit: boolean; hand: number; faults: number; note: string;
  frames: Array<{ page: number | null; meta: string }>;
}

const PAGE_TABLE: PteEntry[] = [
  { present: true, pfn: 0x3, perms: "R-X" }, { present: true, pfn: 0x7, perms: "RW-" },
  { present: true, pfn: 0x9, perms: "RW-" }, { present: false, pfn: 0x0, perms: "---" },
  { present: true, pfn: 0x2, perms: "RW-" }, { present: true, pfn: 0xe, perms: "RW-" },
  { present: true, pfn: 0x5, perms: "R--" }, { present: true, pfn: 0xc, perms: "RW-" },
  { present: true, pfn: 0x1, perms: "RW-" }, { present: false, pfn: 0x0, perms: "---" },
  { present: true, pfn: 0xa, perms: "R-X" }, { present: false, pfn: 0x0, perms: "---" },
  { present: true, pfn: 0x4, perms: "RW-" }, { present: true, pfn: 0xf, perms: "RW-" },
  { present: true, pfn: 0x6, perms: "RW-" }, { present: true, pfn: 0x8, perms: "RW-" },
];

const INITIAL_TLB: TlbSlot[] = [
  { vpn: 0x1, pfn: 0x7 }, { vpn: 0x2, pfn: 0x9 }, { vpn: 0x4, pfn: 0x2 }, { vpn: 0x7, pfn: 0xc },
];

const ADDR_PRESETS = [
  { label: "0x21A4 (Hit)", addr: 0x21a4 },
  { label: "0x53F0 (Miss)", addr: 0x53f0 },
  { label: "0xB080 (Fault)", addr: 0xb080 },
  { label: "0x7C12 (Hit)", addr: 0x7c12 },
];

const STREAMS = [
  { id: "belady", label: "Belady Trace (4-Frame)", refs: [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5] },
  { id: "locality", label: "Loop + Scan", refs: [1, 2, 3, 1, 4, 1, 2, 5, 1, 2, 3, 4] },
];

const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, "0");
const bin = (n: number, w: number) => n.toString(2).padStart(w, "0");

function buildReplacementTrace(refs: number[], policy: RepPolicy): RepStep[] {
  const cap = 4;
  const pages: Array<number | null> = [null, null, null, null];
  const loadedAt = [0, 0, 0, 0];
  const lastUsed = [0, 0, 0, 0];
  const refBits = [0, 0, 0, 0];
  let hand = 0;
  let faults = 0;

  return refs.map((page, idx) => {
    const hitSlot = pages.indexOf(page);
    let note = "";
    if (hitSlot !== -1) {
      lastUsed[hitSlot] = idx + 1;
      refBits[hitSlot] = 1;
      note = `Access P${page}: HIT in Frame F${hitSlot} (no disk I/O${policy === "clock" ? ", set R=1" : ""}).`;
    } else {
      faults += 1;
      const emptySlot = pages.indexOf(null);
      if (emptySlot !== -1) {
        pages[emptySlot] = page; loadedAt[emptySlot] = idx + 1; lastUsed[emptySlot] = idx + 1; refBits[emptySlot] = 1;
        note = `Access P${page}: Cold FAULT — loaded into free Frame F${emptySlot}.`;
      } else {
        let victim = 0;
        if (policy === "fifo") {
          for (let i = 1; i < cap; i++) if (loadedAt[i] < loadedAt[victim]) victim = i;
        } else if (policy === "lru") {
          for (let i = 1; i < cap; i++) if (lastUsed[i] < lastUsed[victim]) victim = i;
        } else {
          while (refBits[hand] === 1) { refBits[hand] = 0; hand = (hand + 1) % cap; }
          victim = hand;
          hand = (hand + 1) % cap;
        }
        const evicted = pages[victim];
        pages[victim] = page; loadedAt[victim] = idx + 1; lastUsed[victim] = idx + 1; refBits[victim] = 1;
        note = `Access P${page}: FAULT — ${policy.toUpperCase()} evicts P${evicted} from F${victim} and loads P${page}.`;
      }
    }
    return {
      idx, page, hit: hitSlot !== -1, hand, faults, note,
      frames: pages.map((p, s) => ({
        page: p,
        meta: p === null ? "free" : policy === "fifo" ? `in@${loadedAt[s]}` : policy === "lru" ? `t=${lastUsed[s]}` : `R=${refBits[s]}`,
      })),
    };
  });
}

function countOptFaults(refs: number[], cap: number): number {
  const frames: number[] = [];
  let faults = 0;
  for (let i = 0; i < refs.length; i++) {
    const p = refs[i];
    if (frames.includes(p)) continue;
    faults += 1;
    if (frames.length < cap) frames.push(p);
    else {
      let victim = 0;
      let farthest = -1;
      for (let f = 0; f < frames.length; f++) {
        const next = refs.indexOf(frames[f], i + 1);
        const d = next === -1 ? Number.POSITIVE_INFINITY : next;
        if (d > farthest) { farthest = d; victim = f; }
      }
      frames[victim] = p;
    }
  }
  return faults;
}

export function OsPagingTlbLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<LabTab>(config?.defaultTab === "replace" ? "replace" : "translate");
  const [vAddr, setVAddr] = useState(0x53f0);
  const [tlb, setTlb] = useState<TlbSlot[]>(INITIAL_TLB);
  const [hitPct, setHitPct] = useState(98);
  const [ptLevels, setPtLevels] = useState<1 | 4>(1);
  const [streamId, setStreamId] = useState(STREAMS[0].id);
  const [repPolicy, setRepPolicy] = useState<RepPolicy>("clock");
  const [step, setStep] = useState(6);
  const [playing, setPlaying] = useState(false);

  const vpn = (vAddr >> 12) & 0xf;
  const offset = vAddr & 0xfff;
  const tlbHitIdx = tlb.findIndex((e) => e.vpn === vpn);
  const pte = PAGE_TABLE[vpn];
  const isTlbHit = tlbHitIdx !== -1;
  const isFault = !isTlbHit && !pte.present;
  const pfn = isTlbHit ? tlb[tlbHitIdx].pfn : pte.pfn;
  const physAddr = (pfn << 12) | offset;

  const h = hitPct / 100;
  const eatNs = 1 + (1 + ptLevels * (1 - h)) * 80;
  const overheadPct = ((eatNs - 80) / 80) * 100;

  const stream = STREAMS.find((s) => s.id === streamId) ?? STREAMS[0];
  const trace = useMemo(() => buildReplacementTrace(stream.refs, repPolicy), [stream.refs, repPolicy]);
  const fifoTotal = useMemo(() => buildReplacementTrace(stream.refs, "fifo").at(-1)?.faults ?? 0, [stream.refs]);
  const lruTotal = useMemo(() => buildReplacementTrace(stream.refs, "lru").at(-1)?.faults ?? 0, [stream.refs]);
  const clockTotal = useMemo(() => buildReplacementTrace(stream.refs, "clock").at(-1)?.faults ?? 0, [stream.refs]);
  const optTotal = useMemo(() => countOptFaults(stream.refs, 4), [stream.refs]);

  const safeStep = clamp(step, 0, trace.length - 1);
  const curRep = trace[safeStep];

  useEffect(() => {
    if (!playing || tab !== "replace") return;
    if (safeStep >= trace.length - 1) { setPlaying(false); return; }
    const id = window.setInterval(() => {
      setStep((s) => { if (s + 1 >= trace.length - 1) { setPlaying(false); return trace.length - 1; } return s + 1; });
    }, 750);
    return () => window.clearInterval(id);
  }, [playing, tab, safeStep, trace.length]);

  const fillTlb = () => {
    if (isTlbHit || !pte.present) return;
    setTlb((prev) => [{ vpn, pfn: pte.pfn }, ...prev.filter((e) => e.vpn !== vpn)].slice(0, 4));
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Virtual memory lab mode">
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "translate"} onClick={() => { setPlaying(false); setTab("translate"); }}>
          16-Bit Paging, TLB &amp; EAT
        </button>
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "replace"} onClick={() => setTab("replace")}>
          4-Frame Replacement (LRU · FIFO · Clock)
        </button>
      </div>

      {tab === "translate" ? (
        <>
          <div className="cw-row" role="group" aria-label="Virtual address presets">
            {ADDR_PRESETS.map((pr) => (
              <button key={pr.label} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={vAddr === pr.addr} onClick={() => setVAddr(pr.addr)}>{pr.label}</button>
            ))}
            <button type="button" className="cw-btn" style={{ minHeight: 44 }} disabled={isTlbHit || isFault} onClick={fillTlb}>Insert into TLB</button>
            <button type="button" className="cw-btn" style={{ minHeight: 44 }} onClick={() => setTlb([])}>Flush TLB</button>
            <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset TLB" onClick={() => { setTlb(INITIAL_TLB); setVAddr(0x53f0); }}>
              <RotateCcw size={14} aria-hidden />
            </button>
          </div>

          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Virtual Page Number (4-bit VPN)</span>
                <span className="cw-control-val">0x{hex(vpn, 1)} ({vpn})</span>
              </div>
              <input type="range" className="cw-slider" min={0} max={15} step={1} value={vpn} aria-label="Virtual page number" onChange={(e) => setVAddr((Number(e.target.value) << 12) | offset)} />
            </div>
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">12-bit Page Offset (4 KiB page)</span>
                <span className="cw-control-val">0x{hex(offset, 3)}</span>
              </div>
              <input type="range" className="cw-slider" min={0} max={4095} step={16} value={offset} aria-label="Page offset" onChange={(e) => setVAddr((vpn << 12) | Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 240" className="cw-svg" role="img" aria-label={`16-bit virtual address 0x${hex(vAddr, 4)} translation pipeline`}>
              <path d="M132,68 L132,102" stroke="var(--cw-accent)" strokeWidth={1.8} fill="none" />
              <path d="M236,154 L268,154" stroke={isTlbHit ? "var(--cw-grid)" : "var(--cw-contrast)"} strokeWidth={1.8} strokeDasharray={isTlbHit ? "4 3" : undefined} fill="none" />
              <path d={isTlbHit ? "M236,128 C295,94 405,94 468,136" : "M424,154 L468,154"} stroke={isFault ? "var(--cw-negative)" : isTlbHit ? "var(--cw-positive)" : "var(--cw-accent)"} strokeWidth={2} strokeDasharray={isFault ? "4 3" : undefined} fill="none" />
              <path d="M402,68 L402,88 L560,88 L560,126" stroke="var(--cw-axis)" strokeWidth={1.5} strokeDasharray="4 3" fill="none" />

              <text x={320} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11.5 }}>
                16-Bit Virtual Address: 0x{hex(vAddr, 4)} = [ 4-bit VPN | 12-bit Offset ]
              </text>
              <rect x={44} y={28} width={176} height={40} rx={4} fill="color-mix(in oklab, var(--cw-accent) 18%, var(--card))" stroke="var(--cw-accent)" strokeWidth={1.6} />
              <text x={132} y={45} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 10.5, fontWeight: 600 }}>VPN = 0x{hex(vpn, 1)} ({vpn})</text>
              <text x={132} y={61} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 12.5 }}>{bin(vpn, 4)}</text>

              <rect x={224} y={28} width={372} height={40} rx={4} fill="var(--card)" stroke="var(--cw-axis)" strokeWidth={1.3} />
              <text x={410} y={45} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>12-Bit Offset = 0x{hex(offset, 3)} (copied verbatim)</text>
              <text x={410} y={61} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 12.5 }}>{bin(offset, 12).replace(/(.{4})/g, "$1 ").trim()}</text>

              <rect x={30} y={102} width={206} height={122} rx={4} fill="var(--card)" stroke={isTlbHit ? "var(--cw-positive)" : "var(--cw-contrast)"} strokeWidth={1.6} />
              <text x={133} y={120} textAnchor="middle" className="cw-svg-tag" style={{ fill: isTlbHit ? "var(--cw-positive)" : "var(--cw-contrast)", fontWeight: 650, fontSize: 11.5 }}>
                TLB Cache ({isTlbHit ? "HIT · 1 ns" : "MISS"})
              </text>
              {[0, 1, 2, 3].map((slot) => {
                const e = tlb[slot];
                const hit = Boolean(e && e.vpn === vpn);
                const ry = 128 + slot * 22;
                return (
                  <g key={slot}>
                    <rect x={40} y={ry} width={186} height={18} rx={2} fill={hit ? "color-mix(in oklab, var(--cw-positive) 22%, var(--card))" : "var(--cw-stage-bg)"} stroke={hit ? "var(--cw-positive)" : "var(--cw-hairline)"} strokeWidth={1} />
                    <text x={133} y={ry + 13} textAnchor="middle" className="cw-svg-tick" style={{ fill: hit ? "var(--cw-positive)" : e ? "var(--foreground)" : "var(--muted-foreground)", fontSize: 11 }}>
                      {e ? `VPN 0x${hex(e.vpn, 1)} → PFN 0x${hex(e.pfn, 1)}` : "empty slot"}
                    </text>
                  </g>
                );
              })}

              <rect x={268} y={114} width={156} height={96} rx={4} fill="var(--card)" stroke={isFault ? "var(--cw-negative)" : !isTlbHit ? "var(--cw-contrast)" : "var(--cw-hairline)"} strokeWidth={!isTlbHit ? 1.8 : 1.1} />
              <text x={346} y={134} textAnchor="middle" className="cw-svg-tag" style={{ fill: isFault ? "var(--cw-negative)" : !isTlbHit ? "var(--cw-contrast)" : "var(--muted-foreground)", fontWeight: 650, fontSize: 11.5 }}>
                {isTlbHit ? "Page Table (Skipped)" : "Page Table Walk"}
              </text>
              <text x={346} y={156} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 12 }}>PTE[0x{hex(vpn, 1)}]</text>
              <text x={346} y={176} textAnchor="middle" className="cw-svg-tick" style={{ fill: pte.present ? "var(--cw-accent)" : "var(--cw-negative)", fontSize: 11.5, fontWeight: 600 }}>
                {pte.present ? `P=1 · PFN=0x${hex(pte.pfn, 1)} · ${pte.perms}` : "P=0 · PAGE FAULT!"}
              </text>
              <text x={346} y={196} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>
                {isTlbHit ? "Saved +80 ns RAM walk" : pte.present ? "+80 ns PTE read in RAM" : "Trap to OS kernel / swap"}
              </text>

              <rect x={468} y={126} width={144} height={74} rx={4} fill={isFault ? "color-mix(in oklab, var(--cw-negative) 12%, var(--card))" : "color-mix(in oklab, var(--cw-accent) 12%, var(--card))"} stroke={isFault ? "var(--cw-negative)" : "var(--cw-accent)"} strokeWidth={1.6} />
              <text x={540} y={145} textAnchor="middle" className="cw-svg-tag" style={{ fill: isFault ? "var(--cw-negative)" : "var(--cw-accent)", fontWeight: 650, fontSize: 11 }}>
                {isFault ? "OS Fault Handler" : "Physical Address"}
              </text>
              <text x={540} y={168} textAnchor="middle" className="cw-svg-label" style={{ fill: isFault ? "var(--cw-negative)" : "var(--foreground)", fontWeight: 700, fontSize: 14 }}>
                {isFault ? "SIGSEGV / Swap" : `0x${hex(physAddr, 4)}`}
              </text>
              <text x={540} y={187} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                {isFault ? "Load frame from disk" : `PFN 0x${hex(pfn, 1)} | 0x${hex(offset, 3)}`}
              </text>
            </svg>
          </div>

          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">TLB Hit Rate <CourseMath tex="h" /></span>
                <span className="cw-control-val">{hitPct.toFixed(1)}%</span>
              </div>
              <input type="range" className="cw-slider" min={50} max={99.9} step={0.1} value={hitPct} aria-label="TLB hit rate percentage" onChange={(e) => setHitPct(Number(e.target.value))} />
            </div>
            <div className="cw-row" style={{ justifyContent: "flex-end" }} role="group" aria-label="Page table depth">
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={ptLevels === 1} onClick={() => setPtLevels(1)}>1-Level PT</button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={ptLevels === 4} onClick={() => setPtLevels(4)}>4-Level (x86-64)</button>
            </div>
          </div>

          <div className="cw-readout">
            <div className="cw-metric"><span className="cw-metric-k">Translation Status</span><span className={`cw-metric-v ${isFault ? "cw-negative" : isTlbHit ? "cw-positive" : "cw-contrast"}`}>{isFault ? "Page Fault (P=0)" : isTlbHit ? "TLB Hit (81 ns)" : "TLB Miss (161 ns)"}</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Effective Access Time <CourseMath tex={"\\text{EAT}"} /></span><span className="cw-metric-v cw-accent">{eatNs.toFixed(2)} ns</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Overhead vs 80 ns RAM</span><span className="cw-metric-v">+{overheadPct.toFixed(1)}%</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Formula (<CourseMath tex={"t_{\\text{TLB}}=1, t_{\\text{mem}}=80"} />)</span><span className="cw-metric-v"><CourseMath tex={`1 + (1 + ${ptLevels}(1 - ${h.toFixed(3)}))\\cdot 80`} /></span></div>
          </div>
          <p className="cw-note">
            The 12-bit offset 0x{hex(offset, 3)} passes straight through untouched while only the 4-bit VPN 0x{hex(vpn, 1)} maps to a physical frame. Click “Insert into TLB” on a miss to cache it and turn the next lookup into a hit.
          </p>
        </>
      ) : (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Replacement policy">
              {(["lru", "fifo", "clock"] as RepPolicy[]).map((p) => (
                <button key={p} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={repPolicy === p} onClick={() => { setPlaying(false); setRepPolicy(p); }}>
                  {p === "lru" ? "LRU" : p === "fifo" ? "FIFO" : "Clock (2nd Chance)"}
                </button>
              ))}
            </div>
            <div className="cw-row" role="group" aria-label="Memory trace preset">
              {STREAMS.map((s) => (
                <button key={s.id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={streamId === s.id} onClick={() => { setPlaying(false); setStreamId(s.id); setStep(6); }}>{s.label}</button>
              ))}
            </div>
          </div>

          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head"><span className="cw-control-label">Reference step</span><span className="cw-control-val">{safeStep + 1} / {trace.length}</span></div>
              <input type="range" className="cw-slider" min={0} max={trace.length - 1} step={1} value={safeStep} aria-label="Replacement trace step" onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} />
            </div>
            <div className="cw-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous reference" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}><SkipBack size={14} aria-hidden /></button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= trace.length - 1) setStep(0); setPlaying((p) => !p); }}>
                {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                <span>{playing ? "Pause" : safeStep >= trace.length - 1 ? "Replay" : "Play"}</span>
              </button>
              <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next reference" disabled={safeStep >= trace.length - 1} onClick={() => { setPlaying(false); setStep((s) => Math.min(trace.length - 1, s + 1)); }}><SkipForward size={14} aria-hidden /></button>
              <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset trace" onClick={() => { setPlaying(false); setStep(0); }}><RotateCcw size={14} aria-hidden /></button>
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 206" className="cw-svg" role="img" aria-label={`4-frame ${repPolicy.toUpperCase()} state at step ${safeStep + 1}`}>
              <text x={24} y={20} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>Memory Reference Stream</text>
              {trace.map((st, i) => {
                const x = 24 + i * 50;
                const isCur = i === safeStep;
                const fill = isCur ? (st.hit ? "var(--cw-positive)" : "var(--cw-negative)") : i <= safeStep ? "color-mix(in oklab, var(--cw-accent) 14%, var(--card))" : "var(--card)";
                return (
                  <g key={i} role="button" tabIndex={0} aria-label={`Jump to reference ${i + 1}, page ${st.page}`} style={{ cursor: "pointer" }} onClick={() => { setPlaying(false); setStep(i); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPlaying(false); setStep(i); } }}>
                    <rect x={x} y={28} width={42} height={32} rx={3} fill={fill} stroke={isCur ? "var(--foreground)" : "var(--cw-hairline)"} strokeWidth={isCur ? 1.8 : 1} />
                    <text x={x + 21} y={48} textAnchor="middle" className="cw-svg-label" style={{ fill: isCur ? "var(--card)" : "var(--foreground)", fontWeight: 700, fontSize: 13 }}>P{st.page}</text>
                    {i <= safeStep && <text x={x + 21} y={74} textAnchor="middle" className="cw-svg-tag" style={{ fill: st.hit ? "var(--cw-positive)" : "var(--cw-negative)", fontSize: 10.5, fontWeight: 650 }}>{st.hit ? "HIT" : "FLT"}</text>}
                  </g>
                );
              })}

              <text x={24} y={102} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>4 Physical RAM Frames ({repPolicy.toUpperCase()})</text>
              {curRep.frames.map((fr, slot) => {
                const x = 24 + slot * 150;
                const isActive = fr.page === curRep.page;
                const isHand = repPolicy === "clock" && curRep.hand === slot;
                const stroke = isActive ? (curRep.hit ? "var(--cw-positive)" : "var(--cw-contrast)") : isHand ? "var(--cw-accent)" : "var(--cw-hairline)";
                return (
                  <g key={slot}>
                    <rect x={x} y={112} width={138} height={74} rx={4} fill={isActive ? (curRep.hit ? "color-mix(in oklab, var(--cw-positive) 14%, var(--card))" : "color-mix(in oklab, var(--cw-contrast) 14%, var(--card))") : "var(--card)"} stroke={stroke} strokeWidth={isActive || isHand ? 2 : 1.1} />
                    <text x={x + 12} y={131} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Frame F{slot}</text>
                    {isHand && <text x={x + 126} y={131} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 10.5, fontWeight: 700 }}>▼ Hand</text>}
                    <text x={x + 69} y={158} textAnchor="middle" className="cw-svg-label" style={{ fill: fr.page === null ? "var(--muted-foreground)" : "var(--foreground)", fontWeight: 700, fontSize: 17 }}>{fr.page === null ? "—" : `Page ${fr.page}`}</text>
                    <text x={x + 69} y={177} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>{fr.meta}</text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric"><span className="cw-metric-k">{repPolicy.toUpperCase()} Faults So Far</span><span className="cw-metric-v cw-contrast">{curRep.faults} / {trace.at(-1)?.faults ?? 0} total</span></div>
            <div className="cw-metric"><span className="cw-metric-k">LRU vs FIFO (Total)</span><span className="cw-metric-v cw-accent">LRU {lruTotal} · FIFO {fifoTotal}</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Clock (Total)</span><span className="cw-metric-v">{clockTotal} faults</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Belady OPT Benchmark</span><span className="cw-metric-v cw-positive">{optTotal} faults</span></div>
          </div>
          <p className="cw-note">{curRep.note}</p>
        </>
      )}
    </div>
  );
}
