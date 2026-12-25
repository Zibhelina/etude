import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type LabTab = "zigzag" | "cantor";
interface ZigCell { step: number; p: number; q: number; g: number; kept: boolean; enumIdx: number | null }

const TAP = { minHeight: 44 };
const SUB = ["₁", "₂", "₃", "₄", "₅", "₆"] as const;
const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, var(--card))`;

function gcdInt(a: number, b: number): number {
  let [x, y] = [a, b];
  while (y !== 0) { const t = y; y = x % y; x = t; }
  return x;
}

function buildZigZag(): ZigCell[] {
  const out: ZigCell[] = [];
  let [enumCount, step] = [0, 0];
  for (let s = 2; s <= 10; s++) {
    const diag: Array<[number, number]> = [];
    for (let p = 1; p <= 5; p++) {
      const q = s - p;
      if (q >= 1 && q <= 5) diag.push([p, q]);
    }
    if (s % 2 === 1) diag.reverse();
    for (const [p, q] of diag) {
      step++;
      const g = gcdInt(p, q);
      const kept = g === 1;
      if (kept) enumCount++;
      out.push({ step, p, q, g, kept, enumIdx: kept ? enumCount : null });
    }
  }
  return out;
}

const ZIG_PATH = buildZigZag();
const INITIAL_BITS: number[][] = [
  [0, 1, 0, 1, 1, 0],
  [1, 1, 0, 0, 1, 0],
  [0, 0, 1, 1, 0, 1],
  [1, 0, 1, 0, 1, 1],
  [0, 1, 1, 1, 0, 0],
  [1, 0, 0, 1, 1, 1],
];

export function DmCardinalityBijectionLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<LabTab>(config?.defaultTab === "cantor" ? "cantor" : "zigzag");
  const [step, setStep] = useState<number>(6);
  const [rows, setRows] = useState<number[][]>(() => INITIAL_BITS.map((r) => [...r]));
  const [catchCount, setCatchCount] = useState<number>(0);

  const visited = useMemo(() => ZIG_PATH.slice(0, step), [step]);
  const active = visited[visited.length - 1] ?? ZIG_PATH[0];
  const keptList = useMemo(() => visited.filter((c) => c.kept), [visited]);
  const skippedCount = visited.length - keptList.length;

  const diagBits = useMemo(() => rows.map((r, i) => r[i]), [rows]);
  const antiDiag = useMemo(() => diagBits.map((b) => 1 - b), [diagBits]);

  const toggleBit = (rIdx: number, cIdx: number) =>
    setRows((prev) => prev.map((row, r) => (r === rIdx ? row.map((v, c) => (c === cIdx ? 1 - v : v)) : row)));

  const tryCatchAntiDiag = () => {
    setRows((prev) => prev.map((row, r) => (r === 5 ? [...antiDiag] : row)));
    setCatchCount((c) => c + 1);
  };

  const jumpNextSkip = () => {
    const next = ZIG_PATH.find((c) => c.step > step && !c.kept) ?? ZIG_PATH.find((c) => !c.kept);
    if (next) setStep(next.step);
  };

  const gx = (p: number) => 68 + (p - 1) * 58;
  const gy = (q: number) => 52 + (q - 1) * 46;
  const polyPts = visited.map((c) => `${gx(c.p)},${gy(c.q)}`).join(" ");
  const tapeTail = keptList.slice(-10);

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Cardinality explorer mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "zigzag"} onClick={() => setTab("zigzag")}>ℚ⁺ Zig-Zag</button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "cantor"} onClick={() => setTab("cantor")}>Cantor Diagonal</button>
        </div>

        <div className="cw-row">
          {tab === "zigzag" ? (
            <>
              <button type="button" className="cw-btn" style={TAP} disabled={step <= 1} onClick={() => setStep((s) => Math.max(1, s - 1))}>−1 Step</button>
              <button type="button" className="cw-btn" style={TAP} disabled={step >= 25} onClick={() => setStep((s) => Math.min(25, s + 1))}>+1 Step</button>
              <button type="button" className="cw-btn" style={TAP} onClick={jumpNextSkip}>Next Skip</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => setStep(1)}>Reset</button>
            </>
          ) : (
            <>
              <button type="button" className="cw-btn" style={TAP} onClick={tryCatchAntiDiag}>Try to Catch D</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setRows(Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0])); setCatchCount(0); }}>All Zeros</button>
              <button type="button" className="cw-btn" style={TAP} onClick={() => { setRows(INITIAL_BITS.map((r) => [...r])); setCatchCount(0); }}>Reset</button>
            </>
          )}
        </div>
      </div>

      {tab === "zigzag" ? (
        <>
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Zig-zag lattice step (<CourseMath tex="p/q" /> for <CourseMath tex="1 \le p,q \le 5" />)</span>
              <span className="cw-control-val">Step {step} / 25 · <CourseMath tex={`\\frac{${active.p}}{${active.q}}`} /> ({active.kept ? `n = ${active.enumIdx}` : "skipped"})</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={1} max={25} step={1} value={step} aria-label="Zig-zag enumeration step" onChange={(e) => setStep(Number(e.target.value))} />
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 264" className="cw-svg" role="img" aria-label="5 by 5 rational zig-zag lattice skipping unreduced fractions">
              {[1, 2, 3, 4, 5].map((n) => (
                <g key={`hdr-${n}`}>
                  <text x={gx(n)} y={22} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>p={n}</text>
                  <text x={22} y={gy(n) + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>q={n}</text>
                </g>
              ))}
              {visited.length > 1 && <polyline points={polyPts} fill="none" stroke="var(--cw-accent)" strokeWidth={2} strokeLinejoin="round" strokeOpacity={0.75} />}

              {ZIG_PATH.map((cell) => {
                const [cx, cy] = [gx(cell.p), gy(cell.q)];
                const [isVis, isAct] = [cell.step <= step, cell.step === step];
                const isSkip = isVis && !cell.kept;
                const tone = isAct ? "var(--cw-contrast)" : isSkip ? "var(--cw-negative)" : isVis ? "var(--cw-accent)" : "var(--border)";
                const fill = isAct ? mix("var(--cw-contrast)", 18) : isSkip ? mix("var(--cw-negative)", 12) : isVis ? mix("var(--cw-accent)", 14) : "var(--card)";
                return (
                  <g key={`z-${cell.p}-${cell.q}`}>
                    <rect x={cx - 22} y={cy - 14} width={44} height={28} rx={6} fill={fill} stroke={tone} strokeWidth={isAct ? 2 : 1.2} strokeDasharray={isSkip ? "3 2" : undefined} />
                    <text x={cx} y={cy + 4} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 11.5, fontWeight: isVis ? 700 : 400, fill: isAct ? "var(--cw-contrast)" : isSkip ? "var(--cw-negative)" : isVis ? "var(--foreground)" : "var(--muted-foreground)" }}>
                      {cell.p}/{cell.q}{isSkip ? "×" : ""}
                    </text>
                  </g>
                );
              })}

              <rect x={346} y={16} width={276} height={74} rx={8} fill="var(--card)" stroke={active.kept ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.3} />
              <text x={362} y={38} className="cw-svg-tag" style={{ fill: active.kept ? "var(--cw-positive)" : "var(--cw-negative)", fontWeight: 700 }}>
                {active.kept ? `KEPT: f(${active.enumIdx}) = ${active.p}/${active.q}` : `SKIPPED DUPLICATE: ${active.p}/${active.q}`}
              </text>
              <text x={362} y={59} className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11.5 }}>
                {active.kept ? `gcd(${active.p}, ${active.q}) = 1 (lowest terms — new rational)` : `gcd(${active.p}, ${active.q}) = ${active.g} → reduces to ${active.p / active.g}/${active.q / active.g}`}
              </text>
              <text x={362} y={78} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                Diagonal sum p + q = {active.p + active.q} · {keptList.length} kept, {skippedCount} skipped
              </text>

              <rect x={346} y={102} width={276} height={146} rx={8} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.2} />
              <text x={362} y={122} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>
                BIJECTION TAPE ℕ → ℚ⁺ {keptList.length > 10 ? `(latest 10 of ${keptList.length})` : ""}
              </text>
              {tapeTail.map((c, idx) => (
                <text key={`tp-${c.enumIdx}`} x={364 + (idx < 5 ? 0 : 130)} y={144 + (idx % 5) * 21} className="cw-svg-tick" style={{ fill: c.step === active.step ? "var(--cw-contrast)" : "var(--foreground)", fontWeight: c.step === active.step ? 700 : 500, fontSize: 11.5 }}>
                  {c.enumIdx} ↦ {c.p}/{c.q}
                </text>
              ))}
            </svg>
          </div>
        </>
      ) : (
        <>
          <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
            <div role="group" aria-label="Editable 6 by 6 binary sequence table" style={{ display: "grid", gridTemplateColumns: "36px repeat(6, minmax(44px, 1fr))", gap: 5, alignItems: "center" }}>
              <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", textAlign: "center", fontWeight: 600 }}>Seq</div>
              {[0, 1, 2, 3, 4, 5].map((c) => <div key={`bh-${c}`} style={{ fontSize: 11.5, textAlign: "center", color: "var(--muted-foreground)", fontWeight: 600 }}>b{SUB[c]}</div>)}
              {rows.map((row, ri) => (
                <div key={`br-${ri}`} style={{ display: "contents" }}>
                  <div style={{ fontSize: 12, textAlign: "center", fontWeight: 600, color: "var(--foreground)" }}>s{SUB[ri]}</div>
                  {row.map((bit, ci) => {
                    const isDiag = ri === ci;
                    return (
                      <button
                        key={`bc-${ri}-${ci}`}
                        type="button"
                        aria-pressed={bit === 1}
                        aria-label={`Sequence s${ri + 1} bit ${ci + 1} is ${bit}${isDiag ? " (diagonal)" : ""}`}
                        onClick={() => toggleBit(ri, ci)}
                        style={{ ...TAP, borderRadius: 7, border: `1.5px solid ${isDiag ? "var(--cw-contrast)" : "var(--border)"}`, background: isDiag ? mix("var(--cw-contrast)", 18) : bit === 1 ? mix("var(--cw-accent)", 10) : "var(--card)", color: isDiag ? "var(--cw-contrast)" : "var(--foreground)", fontWeight: isDiag ? 700 : 500, fontSize: 14, fontVariantNumeric: "tabular-nums", cursor: "pointer" }}
                      >
                        {bit}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 164" className="cw-svg" role="img" aria-label="Cantor diagonal extraction and bit-flipped anti-diagonal sequence">
              <text x={20} y={24} className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>Diagonal d = (s₁₁, …, s₆₆)</text>
              <text x={20} y={108} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>Anti-Diagonal D (flip every bit)</text>

              {diagBits.map((b, i) => {
                const x = 22 + i * 58;
                return (
                  <g key={`cd-${i}`}>
                    <rect x={x} y={34} width={44} height={30} rx={6} fill={mix("var(--cw-contrast)", 16)} stroke="var(--cw-contrast)" strokeWidth={1.4} />
                    <text x={x + 22} y={54} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: "var(--cw-contrast)" }}>{b}</text>
                    <line x1={x + 22} y1={66} x2={x + 22} y2={112} stroke="var(--cw-axis)" strokeWidth={1.4} strokeDasharray="3 2" />
                    <text x={x + 34} y={92} className="cw-svg-tick" style={{ fontSize: 10, fill: "var(--muted-foreground)" }}>≠</text>
                    <rect x={x} y={116} width={44} height={32} rx={6} fill={mix("var(--cw-positive)", 18)} stroke="var(--cw-positive)" strokeWidth={1.6} />
                    <text x={x + 22} y={137} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: "var(--cw-positive)" }}>{antiDiag[i]}</text>
                  </g>
                );
              })}

              <rect x={382} y={18} width={240} height={130} rx={8} fill="var(--card)" stroke="var(--cw-positive)" strokeWidth={1.3} />
              <text x={398} y={40} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>ESCAPE PROOF VERIFIED</text>
              <text x={398} y={62} className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11.5 }}>D = {antiDiag.join("")}…</text>
              <text x={398} y={84} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>Differs from row sᵢ at bit bᵢ for all i:</text>
              <text x={398} y={106} className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600, fontSize: 11 }}>D ≠ s₁, s₂, s₃, s₄, s₅, s₆ (6 / 6 distinct!)</text>
              <text x={398} y={128} className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontSize: 10.5 }}>
                {catchCount > 0 ? `Catch attempts thwarted: ${catchCount} (s₆ ≠ D at b₆!)` : "Tap 'Try to Catch D' to copy D into s₆"}
              </text>
            </svg>
          </div>
        </>
      )}

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "zigzag" ? "Active Lattice Cell" : "Extracted Diagonal"}</span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={tab === "zigzag" ? `\\frac{${active.p}}{${active.q}} \\;(\\gcd = ${active.g})` : `d = (${diagBits.join(",")},\\ldots)`} />
          </span>
          <span className="cw-metric-k">{tab === "zigzag" ? (active.kept ? `Assigned index n = ${active.enumIdx}` : `Skipped — equals ${active.p / active.g}/${active.q / active.g}`) : "Diagonal entries (i, i)"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "zigzag" ? "Enumerated / Skipped" : "Anti-Diagonal D"}</span>
          <span className="cw-metric-v cw-positive">
            <CourseMath tex={tab === "zigzag" ? `${keptList.length}\\text{ kept},\\; ${skippedCount}\\text{ skipped}` : `D = (${antiDiag.join(",")},\\ldots)`} />
          </span>
          <span className="cw-metric-k">{tab === "zigzag" ? "Every positive rational appears once" : "Guaranteed missing from every row"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Cardinality Theorem</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={tab === "zigzag" ? "|\\mathbb{Q}^+| = |\\mathbb{N}| = \\aleph_0" : "|\\mathbb{N}| < |\\mathcal{P}(\\mathbb{N})| = |\\mathbb{R}|"} />
          </span>
          <span className="cw-metric-k">{tab === "zigzag" ? "Countably infinite via zig-zag bijection" : "No surjection ℕ → {0,1}ℕ can exist"}</span>
        </div>
      </div>
    </div>
  );
}
