import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

interface HuffNode {
  id: number;
  sym: string | null;
  freq: number;
  left: HuffNode | null;
  right: HuffNode | null;
  order: number;
}

interface PlacedNode {
  id: number;
  sym: string | null;
  freq: number;
  x: number;
  y: number;
  px: number | null;
  py: number | null;
  bit: "0" | "1" | null;
  code: string;
}

interface SymbolRow {
  sym: string;
  freq: number;
  prob: number;
  code: string;
  bits: number;
}

const PRESETS = ["ABRACADABRA", "MISSISSIPPI", "ETUDE ALGORITHMS"];

const fmtSym = (ch: string) => (ch === " " ? "␣" : ch);

function buildHuffman(raw: string) {
  const counts = new Map<string, number>();
  for (const ch of raw) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const entries = [...counts.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) {
    return { root: null, rows: [] as SymbolRow[], totalBits: 0, fixedBits: 0, entropy: 0, maxDepth: 0 };
  }

  let nextId = 1;
  const pool: HuffNode[] = entries.map(([sym, freq], idx) => ({
    id: nextId++,
    sym,
    freq,
    left: null,
    right: null,
    order: idx,
  }));

  while (pool.length > 1) {
    pool.sort((a, b) => a.freq - b.freq || a.order - b.order);
    const left = pool.shift()!;
    const right = pool.shift()!;
    pool.push({
      id: nextId++,
      sym: null,
      freq: left.freq + right.freq,
      left,
      right,
      order: Math.min(left.order, right.order),
    });
  }

  const root = pool[0];
  const codeMap = new Map<string, string>();
  let maxDepth = 0;
  const walk = (n: HuffNode, prefix: string, depth: number) => {
    if (depth > maxDepth) maxDepth = depth;
    if (n.sym !== null) {
      codeMap.set(n.sym, prefix || "0");
      return;
    }
    if (n.left) walk(n.left, `${prefix}0`, depth + 1);
    if (n.right) walk(n.right, `${prefix}1`, depth + 1);
  };
  walk(root, "", 0);

  const n = raw.length;
  let entropy = 0;
  let totalBits = 0;
  const rows: SymbolRow[] = entries
    .map(([sym, freq]) => {
      const prob = freq / n;
      entropy -= prob * Math.log2(prob);
      const code = codeMap.get(sym) ?? "0";
      const bits = freq * code.length;
      totalBits += bits;
      return { sym, freq, prob, code, bits };
    })
    .sort((a, b) => b.freq - a.freq || a.sym.localeCompare(b.sym));

  return { root, rows, totalBits, fixedBits: n * 8, entropy, maxDepth };
}

function layoutHuffman(root: HuffNode | null, maxDepth: number): { nodes: PlacedNode[]; leafCount: number } {
  if (!root) return { nodes: [], leafCount: 0 };
  const leaves: number[] = [];
  const collectLeaves = (n: HuffNode) => {
    if (n.sym !== null) { leaves.push(n.id); return; }
    if (n.left) collectLeaves(n.left);
    if (n.right) collectLeaves(n.right);
  };
  collectLeaves(root);

  const leafX = new Map<number, number>();
  const span = 588;
  leaves.forEach((id, i) => {
    leafX.set(id, leaves.length === 1 ? 320 : 26 + (i / (leaves.length - 1)) * span);
  });

  const xPos = new Map<number, number>();
  const computeX = (n: HuffNode): number => {
    const existing = leafX.get(n.id);
    if (existing !== undefined) { xPos.set(n.id, existing); return existing; }
    const lx = n.left ? computeX(n.left) : 320;
    const rx = n.right ? computeX(n.right) : 320;
    const mid = (lx + rx) / 2;
    xPos.set(n.id, mid);
    return mid;
  };
  computeX(root);

  const stepY = Math.min(44, 178 / Math.max(1, maxDepth));
  const nodes: PlacedNode[] = [];
  const place = (n: HuffNode, depth: number, px: number | null, py: number | null, bit: "0" | "1" | null, code: string) => {
    const x = xPos.get(n.id) ?? 320;
    const y = 26 + depth * stepY;
    nodes.push({ id: n.id, sym: n.sym, freq: n.freq, x, y, px, py, bit, code: n.sym !== null && !code ? "0" : code });
    if (n.left) place(n.left, depth + 1, x, y, "0", `${code}0`);
    if (n.right) place(n.right, depth + 1, x, y, "1", `${code}1`);
  };
  place(root, 0, null, null, null, "");
  return { nodes, leafCount: leaves.length };
}

export function AlgoStringCompressionWidget({ config }: WidgetProps) {
  const initText = typeof config?.defaultText === "string" && config.defaultText.trim()
    ? config.defaultText.slice(0, 32)
    : PRESETS[0];

  const [text, setText] = useState(initText);
  const [selectedSym, setSelectedSym] = useState<string | null>(null);

  const model = useMemo(() => buildHuffman(text), [text]);
  const { nodes, leafCount } = useMemo(() => layoutHuffman(model.root, model.maxDepth), [model.root, model.maxDepth]);

  const activeRow = model.rows.find((r) => r.sym === selectedSym) ?? null;
  const activeCode = activeRow?.code ?? null;
  const shannonFloor = text.length * model.entropy;
  const avgBits = text.length > 0 ? model.totalBits / text.length : 0;
  const savedPct = model.fixedBits > 0 ? ((1 - model.totalBits / model.fixedBits) * 100) : 0;

  const leafW = clamp(Math.floor(548 / Math.max(1, leafCount)) - 3, 15, 36);
  const compact = leafCount > 14;
  const nodeR = compact ? 9 : 13;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Sample string presets">
          {PRESETS.map((sample) => (
            <button
              key={sample}
              type="button"
              className="cw-btn"
              style={{ minHeight: 44 }}
              aria-pressed={text === sample}
              onClick={() => { setText(sample); setSelectedSym(null); }}
            >
              {sample}
            </button>
          ))}
        </div>

        <div className="cw-control" style={{ flex: "1 1 200px", maxWidth: 280 }}>
          <div className="cw-control-head">
            <span className="cw-control-label">Input text</span>
            <span className="cw-control-val">{text.length} / 32</span>
          </div>
          <input
            type="text"
            maxLength={32}
            value={text}
            aria-label="Editable text to compress with Huffman coding"
            placeholder="Type up to 32 chars..."
            onChange={(e) => { setText(e.target.value.slice(0, 32)); setSelectedSym(null); }}
            style={{ width: "100%", minHeight: 44, padding: "0 11px", border: "1px solid var(--border)", borderRadius: "var(--cw-control-r)", background: "var(--background)", color: "var(--foreground)", fontFamily: "var(--font-mono, ui-monospace, monospace)", fontSize: 13.5 }}
          />
        </div>
      </div>

      <div className="cw-stage">
        {nodes.length === 0 ? (
          <div className="cw-fallback">Type 1 to 32 characters to build a live Huffman tree and compute Shannon entropy.</div>
        ) : (
          <svg viewBox="0 0 640 244" className="cw-svg" role="img" aria-label={`Optimal Huffman tree for ${text}`}>
            {nodes.map((n) => {
              if (n.px === null || n.py === null) return null;
              const onPath = activeCode !== null && activeCode.startsWith(n.code);
              const mx = (n.px + n.x) / 2;
              const my = (n.py + n.y) / 2;
              const offX = n.bit === "0" ? -8 : 8;
              const stroke = onPath ? "var(--cw-contrast)" : "var(--cw-axis)";
              return (
                <g key={`e-${n.id}`}>
                  <line x1={n.px} y1={n.py} x2={n.x} y2={n.y} stroke={stroke} strokeWidth={onPath ? 2.4 : 1.3} opacity={activeCode && !onPath ? 0.35 : 0.9} />
                  {!compact && (
                    <text x={mx + offX} y={my + 2} textAnchor="middle" className="cw-svg-tick" fill={onPath ? "var(--cw-contrast)" : "var(--muted-foreground)"} stroke="var(--cw-stage-bg)" strokeWidth={4} paintOrder="stroke">
                      {n.bit}
                    </text>
                  )}
                </g>
              );
            })}

            {nodes.map((n) => {
              const isSelected = n.sym !== null && n.sym === selectedSym;
              const onPath = activeCode !== null && (n.code === "" || activeCode.startsWith(n.code));
              if (n.sym !== null) {
                return (
                  <g
                    key={`n-${n.id}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Symbol ${fmtSym(n.sym)}, frequency ${n.freq}, code ${n.code}`}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSelectedSym((prev) => (prev === n.sym ? null : n.sym))}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedSym((prev) => (prev === n.sym ? null : n.sym)); } }}
                  >
                    <rect
                      x={n.x - leafW / 2}
                      y={n.y - 12}
                      width={leafW}
                      height={25}
                      rx={0}
                      ry={0}
                      fill={isSelected ? "var(--cw-contrast-soft)" : "var(--cw-accent-soft)"}
                      stroke={isSelected ? "var(--cw-contrast)" : "var(--cw-accent)"}
                      strokeWidth={isSelected ? 2 : 1.3}
                    />
                    <text x={n.x} y={n.y + 4} textAnchor="middle" className="cw-svg-label" style={{ fontSize: compact ? 10 : 12 }} fontWeight={600}>
                      {fmtSym(n.sym)}
                    </text>
                    <text x={n.x} y={n.y + 24} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: compact ? 9 : 11 }}>
                      {n.freq}
                    </text>
                  </g>
                );
              }
              return (
                <g key={`n-${n.id}`}>
                  <circle cx={n.x} cy={n.y} r={nodeR} fill="var(--card)" stroke={onPath ? "var(--cw-contrast)" : "var(--cw-axis)"} strokeWidth={onPath ? 2 : 1.2} />
                  <text x={n.x} y={n.y + 3.5} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: compact ? 9 : 11 }}>
                    {n.freq}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Aligned 1D bit-budget comparison (strictly square 0px bars on shared scale) */}
      {model.fixedBits > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {[
            { label: "Fixed 8-bit ASCII", bits: model.fixedBits, fill: "color-mix(in oklab, var(--foreground) 22%, transparent)" },
            { label: `Huffman (${savedPct.toFixed(0)}% smaller)`, bits: model.totalBits, fill: "var(--cw-accent)" },
            { label: "Shannon lower bound (n·H)", bits: shannonFloor, fill: "var(--cw-contrast)" },
          ].map((row) => (
            <div key={row.label} style={{ display: "grid", gridTemplateColumns: "minmax(120px, 175px) minmax(0, 1fr) 64px", alignItems: "center", gap: 10, fontSize: 12 }}>
              <span style={{ color: "var(--muted-foreground)" }}>{row.label}</span>
              <div className="cw-bar-track" style={{ height: 8, marginTop: 0 }}>
                <div className="cw-bar-fill" style={{ width: `${clamp((row.bits / model.fixedBits) * 100, 1, 100)}%`, background: row.fill, borderRadius: 0 }} />
              </div>
              <span style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                {row.bits.toFixed(row.bits % 1 === 0 ? 0 : 1)} b
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Booktabs prefix-free code table */}
      {model.rows.length > 0 && (
        <div className="cw-ptable-scroll">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
            <thead>
              <tr style={{ borderTop: "1px solid var(--cw-axis)", borderBottom: "1px solid var(--cw-hairline)", color: "var(--muted-foreground)" }}>
                <th style={{ textAlign: "left", padding: "6px 8px", fontWeight: 500 }}>Symbol</th>
                <th style={{ textAlign: "right", padding: "6px 8px", fontWeight: 500 }}>Freq</th>
                <th style={{ textAlign: "right", padding: "6px 8px", fontWeight: 500 }}><CourseMath tex="p_i" /></th>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 500 }}>Prefix-free code</th>
                <th style={{ textAlign: "right", padding: "6px 8px", fontWeight: 500 }}>Bits</th>
              </tr>
            </thead>
            <tbody>
              {model.rows.map((r) => {
                const active = r.sym === selectedSym;
                return (
                  <tr
                    key={r.sym}
                    onClick={() => setSelectedSym((prev) => (prev === r.sym ? null : r.sym))}
                    style={{ borderBottom: "1px solid var(--cw-hairline)", cursor: "pointer", background: active ? "var(--cw-contrast-soft)" : "transparent" }}
                  >
                    <td style={{ padding: "5px 8px", fontWeight: 600 }}>{fmtSym(r.sym)}</td>
                    <td style={{ textAlign: "right", padding: "5px 8px" }}>{r.freq}</td>
                    <td style={{ textAlign: "right", padding: "5px 8px", color: "var(--muted-foreground)" }}>{r.prob.toFixed(3)}</td>
                    <td style={{ padding: "5px 10px", fontFamily: "var(--font-mono, ui-monospace, monospace)", color: active ? "var(--cw-contrast)" : "var(--cw-accent)", fontWeight: 600 }}>
                      {r.code}
                    </td>
                    <td style={{ textAlign: "right", padding: "5px 8px" }}>{r.bits}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Huffman encoded</span>
          <span className="cw-metric-v cw-accent">{model.totalBits} bits ({avgBits.toFixed(2)} b/sym)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Fixed 8-bit ASCII</span>
          <span className="cw-metric-v">{model.fixedBits} bits ({savedPct.toFixed(1)}% saved)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Shannon entropy <CourseMath tex="H = -\sum p_i\log_2 p_i" /></span>
          <span className="cw-metric-v cw-contrast">{model.entropy.toFixed(3)} b/sym ({shannonFloor.toFixed(1)} b floor)</span>
        </div>
      </div>
    </div>
  );
}
