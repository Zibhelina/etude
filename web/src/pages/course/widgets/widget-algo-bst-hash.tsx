import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type LabTab = "tree" | "hash";

interface TreeNode {
  key: number;
  left: TreeNode | null;
  right: TreeNode | null;
  red: boolean;
}

interface PositionedNode {
  key: number;
  x: number;
  y: number;
  parentX: number | null;
  parentY: number | null;
  red: boolean;
}

const TREE_PRESETS: Array<{ id: string; label: string; keys: number[] }> = [
  { id: "sorted", label: "Sorted [10..60]", keys: [10, 20, 30, 40, 50, 60] },
  { id: "balanced", label: "Balanced [35,20,50..]", keys: [35, 20, 50, 10, 30, 40, 60] },
  { id: "zigzag", label: "Zig-Zag [10,60,20..]", keys: [10, 60, 20, 50, 30, 40] },
];

const HASH_M = 11;
const HASH_SEED_KEYS = [22, 33, 44, 15, 26, 4, 18, 29, 7, 51];
const NUM_INPUT_STYLE = {
  width: 68, minHeight: 44, padding: "0 10px", border: "1px solid var(--border)",
  borderRadius: "var(--cw-control-r)", background: "var(--background)", color: "var(--foreground)",
  fontSize: 14, fontVariantNumeric: "tabular-nums" as const,
};

function insertBst(node: TreeNode | null, key: number): TreeNode {
  if (!node) return { key, left: null, right: null, red: false };
  if (key < node.key) return { ...node, left: insertBst(node.left, key) };
  if (key > node.key) return { ...node, right: insertBst(node.right, key) };
  return node;
}

const isRed = (node: TreeNode | null): boolean => node !== null && node.red;
const rotateLeft = (h: TreeNode): TreeNode => ({ ...h.right!, red: h.red, left: { ...h, right: h.right!.left, red: true } });
const rotateRight = (h: TreeNode): TreeNode => ({ ...h.left!, red: h.red, right: { ...h, left: h.left!.right, red: true } });
const flipColors = (h: TreeNode): TreeNode => ({
  ...h,
  red: !h.red,
  left: h.left ? { ...h.left, red: !h.left.red } : null,
  right: h.right ? { ...h.right, red: !h.right.red } : null,
});

function insertLlrbNode(node: TreeNode | null, key: number): TreeNode {
  if (!node) return { key, left: null, right: null, red: true };
  let h = key < node.key
    ? { ...node, left: insertLlrbNode(node.left, key) }
    : key > node.key ? { ...node, right: insertLlrbNode(node.right, key) } : node;
  if (isRed(h.right) && !isRed(h.left)) h = rotateLeft(h);
  if (isRed(h.left) && isRed(h.left!.left)) h = rotateRight(h);
  if (isRed(h.left) && isRed(h.right)) h = flipColors(h);
  return h;
}

function buildTrees(keys: number[]) {
  let bst: TreeNode | null = null;
  let rb: TreeNode | null = null;
  for (const k of keys) { bst = insertBst(bst, k); rb = { ...insertLlrbNode(rb, k), red: false }; }
  return { bst, rb };
}

const treeHeight = (node: TreeNode | null): number =>
  node ? 1 + Math.max(treeHeight(node.left), treeHeight(node.right)) : 0;

function searchPath(node: TreeNode | null, target: number): number[] {
  const path: number[] = [];
  for (let cur = node; cur; cur = target < cur.key ? cur.left : cur.right) {
    path.push(cur.key);
    if (target === cur.key) break;
  }
  return path;
}

function layoutTree(root: TreeNode | null, x0: number, x1: number, topY: number, botY: number): PositionedNode[] {
  if (!root) return [];
  const order: number[] = [];
  const collect = (n: TreeNode | null) => { if (!n) return; collect(n.left); order.push(n.key); collect(n.right); };
  collect(root);
  const rank = new Map(order.map((k, i) => [k, i]));
  const stepY = Math.min(36, (botY - topY) / Math.max(1, treeHeight(root) - 1));
  const span = Math.max(1, x1 - x0 - 44);
  const nodes: PositionedNode[] = [];
  const place = (n: TreeNode | null, depth: number, px: number | null, py: number | null) => {
    if (!n) return;
    const x = order.length === 1 ? (x0 + x1) / 2 : x0 + 22 + ((rank.get(n.key) ?? 0) / (order.length - 1)) * span;
    const y = topY + depth * stepY;
    nodes.push({ key: n.key, x, y, parentX: px, parentY: py, red: n.red });
    place(n.left, depth + 1, x, y);
    place(n.right, depth + 1, x, y);
  };
  place(root, 0, null, null);
  return nodes;
}

interface HashSlot {
  key: number;
  home: number;
  probes: number[];
}

function buildLinearProbeTable(keys: number[]) {
  const slots: Array<HashSlot | null> = Array.from({ length: HASH_M }, () => null);
  for (const key of keys) {
    const home = ((key % HASH_M) + HASH_M) % HASH_M;
    const probes: number[] = [];
    for (let step = 0; step < HASH_M; step++) {
      const idx = (home + step) % HASH_M;
      probes.push(idx);
      if (slots[idx] === null) {
        slots[idx] = { key, home, probes };
        break;
      }
    }
  }
  let maxCluster = 0;
  for (let i = 0; i < HASH_M; i++) {
    if (!slots[i]) continue;
    let run = 0;
    while (run < HASH_M && slots[(i + run) % HASH_M]) run += 1;
    if (run > maxCluster) maxCluster = run;
  }
  return { slots, maxCluster };
}

export function AlgoBstHashLabWidget({ config }: WidgetProps) {
  const initTab: LabTab = config?.defaultTab === "hash" ? "hash" : "tree";
  const [tab, setTab] = useState<LabTab>(initTab);
  const [treeKeys, setTreeKeys] = useState<number[]>(TREE_PRESETS[0].keys);
  const [treeInput, setTreeInput] = useState("70");
  const [lookupKey, setLookupKey] = useState<number>(60);

  const [hashKeys, setHashKeys] = useState<number[]>(HASH_SEED_KEYS.slice(0, 7));
  const [hashInput, setHashInput] = useState("37");
  const [focusSlot, setFocusSlot] = useState<number | null>(null);

  const { bst, rb } = useMemo(() => buildTrees(treeKeys), [treeKeys]);
  const bstH = treeHeight(bst);
  const rbH = treeHeight(rb);
  const activeLookup = treeKeys.includes(lookupKey) ? lookupKey : (treeKeys[treeKeys.length - 1] ?? 10);
  const bstPath = useMemo(() => searchPath(bst, activeLookup), [bst, activeLookup]);
  const rbPath = useMemo(() => searchPath(rb, activeLookup), [rb, activeLookup]);
  const bstNodes = useMemo(() => layoutTree(bst, 8, 312, 46, 224), [bst]);
  const rbNodes = useMemo(() => layoutTree(rb, 328, 632, 46, 224), [rb]);

  const { slots, maxCluster } = useMemo(() => buildLinearProbeTable(hashKeys), [hashKeys]);
  const alpha = hashKeys.length / HASH_M;
  const knuthHit = 0.5 * (1 + 1 / Math.max(0.05, 1 - alpha));
  const knuthMiss = 0.5 * (1 + 1 / Math.pow(Math.max(0.05, 1 - alpha), 2));
  const lastInsertedKey = hashKeys[hashKeys.length - 1];
  const activeHashIdx =
    focusSlot !== null && slots[focusSlot]
      ? focusSlot
      : slots.findIndex((s) => s?.key === lastInsertedKey);
  const activeSlot = activeHashIdx >= 0 ? slots[activeHashIdx] : null;

  const addTreeKey = () => {
    const parsed = clamp(Math.round(Number(treeInput)), 1, 99);
    if (!Number.isFinite(parsed)) return;
    if (treeKeys.includes(parsed)) {
      setLookupKey(parsed);
      return;
    }
    if (treeKeys.length >= 11) return;
    setTreeKeys((prev) => [...prev, parsed]);
    setLookupKey(parsed);
    setTreeInput(String(clamp((parsed + 13) % 97 || 15, 1, 99)));
  };

  const addHashKey = () => {
    const parsed = clamp(Math.round(Number(hashInput)), 1, 99);
    if (!Number.isFinite(parsed) || hashKeys.length >= HASH_M - 1 || hashKeys.includes(parsed)) return;
    setHashKeys((prev) => [...prev, parsed]);
    setFocusSlot(null);
    setHashInput(String(clamp((parsed + 11) % 97 || 11, 1, 99)));
  };

  const renderTree = (nodes: PositionedNode[], path: number[], isRb: boolean) => {
    const pathSet = new Set(path);
    return (
      <g>
        {nodes.map((n) => {
          if (n.parentX === null || n.parentY === null) return null;
          const onPath = pathSet.has(n.key);
          const stroke = onPath ? "var(--cw-accent)" : isRb && n.red ? "var(--cw-contrast)" : "var(--cw-axis)";
          return <line key={`e-${n.key}`} x1={n.parentX} y1={n.parentY} x2={n.x} y2={n.y} stroke={stroke} strokeWidth={onPath ? 2.5 : isRb && n.red ? 2.1 : 1.3} strokeDasharray={!onPath && isRb && n.red ? "4 2" : undefined} />;
        })}
        {nodes.map((n) => {
          const isTarget = n.key === activeLookup;
          const onPath = pathSet.has(n.key);
          const fill = isTarget ? "var(--cw-accent)" : onPath ? "color-mix(in oklab, var(--cw-accent) 18%, var(--card))" : "var(--card)";
          const stroke = isTarget || onPath ? "var(--cw-accent)" : isRb && n.red ? "var(--cw-contrast)" : "var(--cw-axis)";
          return (
            <g key={`n-${n.key}`} role="button" tabIndex={0} aria-label={`Trace lookup for key ${n.key}`} style={{ cursor: "pointer" }} onClick={() => setLookupKey(n.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setLookupKey(n.key); } }}>
              <circle cx={n.x} cy={n.y} r={14} fill={fill} stroke={stroke} strokeWidth={onPath || isTarget ? 2 : 1.4} />
              <text x={n.x} y={n.y + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: isTarget ? "var(--card)" : "var(--foreground)", fontWeight: isTarget ? 700 : 500 }}>
                {n.key}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Search structure laboratory">
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "tree"} onClick={() => setTab("tree")}>
          BST vs Balanced 2-3 / RB
        </button>
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "hash"} onClick={() => setTab("hash")}>
          Hash Table Linear Probing
        </button>
      </div>

      {tab === "tree" ? (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Insertion order presets">
              {TREE_PRESETS.map((p) => (
                <button key={p.id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={treeKeys.join(",") === p.keys.join(",")} onClick={() => { setTreeKeys(p.keys); setLookupKey(p.keys[p.keys.length - 1]); }}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="cw-row">
              <input type="number" min={1} max={99} value={treeInput} aria-label="Key to insert (1 to 99)" onChange={(e) => setTreeInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTreeKey(); }} style={NUM_INPUT_STYLE} />
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} disabled={treeKeys.length >= 11} onClick={addTreeKey}>Insert Key</button>
              <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset keys" onClick={() => { setTreeKeys(TREE_PRESETS[0].keys); setLookupKey(60); }}>
                <RotateCcw size={14} aria-hidden />
              </button>
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 248" className="cw-svg" role="img" aria-label="Side-by-side unbalanced BST and balanced 2-3 Red-Black tree">
              <line x1={320} x2={320} y1={10} y2={238} stroke="var(--cw-hairline)" strokeWidth={1} />
              <text x={160} y={20} textAnchor="middle" className="cw-svg-tag">Unbalanced BST (h = {bstH})</text>
              <text x={480} y={20} textAnchor="middle" className="cw-svg-tag">Balanced 2-3 / LLRB (h = {rbH})</text>
              {renderTree(bstNodes, bstPath, false)}
              {renderTree(rbNodes, rbPath, true)}
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">BST height / hops to {activeLookup}</span>
              <span className={`cw-metric-v ${bstH > rbH + 1 ? "cw-negative" : ""}`}>{bstH} / {bstPath.length} hops</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">2-3 / RB height / hops</span>
              <span className="cw-metric-v cw-accent">{rbH} / {rbPath.length} hops</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Worst-case search</span>
              <span className="cw-metric-v"><CourseMath tex="O(n)\;\text{vs}\;O(\log n)" /></span>
            </div>
          </div>
          <p className="cw-note">
            Click any node to compare lookup hops ({treeKeys.length}/11 keys). Dashed contrast edges mark red 2-3 glue links keeping height logarithmic.
          </p>
        </>
      ) : (
        <>
          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Load factor <CourseMath tex="\alpha = N / 11" /></span>
                <span className="cw-control-val">{hashKeys.length} / {HASH_M} ({alpha.toFixed(2)})</span>
              </div>
              <input type="range" className="cw-slider" min={1} max={10} step={1} value={hashKeys.length} aria-label="Number of keys in hash table" onChange={(e) => { setHashKeys(HASH_SEED_KEYS.slice(0, Number(e.target.value))); setFocusSlot(null); }} />
            </div>

            <div className="cw-row" style={{ justifyContent: "flex-end" }}>
              <input type="number" min={1} max={99} value={hashInput} aria-label="Key to hash (1 to 99)" onChange={(e) => setHashInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addHashKey(); }} style={NUM_INPUT_STYLE} />
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} disabled={hashKeys.length >= HASH_M - 1} onClick={addHashKey}>Insert</button>
              <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset hash table" onClick={() => { setHashKeys(HASH_SEED_KEYS.slice(0, 7)); setFocusSlot(null); }}>
                <RotateCcw size={14} aria-hidden />
              </button>
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 198" className="cw-svg" role="img" aria-label="M=11 linear probing hash table bucket strip">
              {activeSlot && (
                <g>
                  <text x={320} y={24} textAnchor="middle" className="cw-svg-tag" fill="var(--cw-contrast)">
                    key {activeSlot.key}: h({activeSlot.key}) = {activeSlot.key} mod 11 = {activeSlot.home} → {activeSlot.probes.length} probe{activeSlot.probes.length === 1 ? "" : "s"} ({activeSlot.probes.join(" → ")})
                  </text>
                  {activeSlot.probes.map((idx, step) => {
                    const cx = 26 + idx * 54 + 24;
                    if (step === activeSlot.probes.length - 1) return <circle key={`p-${idx}`} cx={cx} cy={52} r={4} fill="var(--cw-accent)" />;
                    const nextIdx = activeSlot.probes[step + 1];
                    const nx = 26 + nextIdx * 54 + 24;
                    return nextIdx < idx
                      ? <path key={`p-${idx}`} d={`M${cx},52 C${cx},32 ${nx},32 ${nx},52`} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="3 2" />
                      : <line key={`p-${idx}`} x1={cx} y1={52} x2={nx} y2={52} stroke="var(--cw-contrast)" strokeWidth={1.8} />;
                  })}
                </g>
              )}

              {slots.map((slot, idx) => {
                const x = 26 + idx * 54, y = 66, w = 48, h = 76;
                const isSelected = idx === activeHashIdx;
                const inProbeChain = activeSlot?.probes.includes(idx) ?? false;
                const disp = slot ? (idx - slot.home + HASH_M) % HASH_M : 0;
                const fill = isSelected ? "var(--cw-accent-fill)" : inProbeChain ? "var(--cw-contrast-soft)" : slot ? "color-mix(in oklab, var(--foreground) 8%, transparent)" : "transparent";
                const stroke = isSelected ? "var(--cw-accent)" : inProbeChain ? "var(--cw-contrast)" : slot ? "var(--cw-axis)" : "var(--cw-hairline)";
                return (
                  <g key={idx} role={slot ? "button" : undefined} tabIndex={slot ? 0 : undefined} aria-label={slot ? `Bucket ${idx}, key ${slot.key}, home ${slot.home}` : `Empty bucket ${idx}`} style={{ cursor: slot ? "pointer" : "default" }} onClick={() => slot && setFocusSlot(idx)} onKeyDown={(e) => { if (slot && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setFocusSlot(idx); } }}>
                    <rect x={x} y={y} width={w} height={h} rx={0} ry={0} fill={fill} stroke={stroke} strokeWidth={isSelected || inProbeChain ? 1.8 : 1} />
                    <text x={x + w / 2} y={y + 28} textAnchor="middle" className="cw-svg-label" fontWeight={600}>
                      {slot ? slot.key : "·"}
                    </text>
                    {slot && (
                      <>
                        <text x={x + w / 2} y={y + 48} textAnchor="middle" className="cw-svg-tick">h={slot.home}</text>
                        <text x={x + w / 2} y={y + 64} textAnchor="middle" className="cw-svg-tick" fill={disp > 0 ? "var(--cw-contrast)" : "var(--cw-accent)"}>+{disp}</text>
                      </>
                    )}
                    <text x={x + w / 2} y={y + h + 18} textAnchor="middle" className="cw-svg-tick">[{idx}]</text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Longest primary cluster</span>
              <span className={`cw-metric-v ${maxCluster >= 5 ? "cw-negative" : "cw-contrast"}`}>{maxCluster} buckets</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Knuth hit probes</span>
              <span className="cw-metric-v cw-accent"><CourseMath tex={`\\tfrac{1}{2}\\!\\left(1+\\tfrac{1}{1-\\alpha}\\right) = ${knuthHit.toFixed(2)}`} /></span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Knuth miss / insert</span>
              <span className={`cw-metric-v ${knuthMiss >= 5 ? "cw-negative" : "cw-contrast"}`}><CourseMath tex={`\\tfrac{1}{2}\\!\\left(1+\\tfrac{1}{(1-\\alpha)^2}\\right) = ${knuthMiss.toFixed(2)}`} /></span>
            </div>
          </div>
          <p className="cw-note">
            Click any occupied bucket to inspect its home hash <CourseMath tex="k \bmod 11" /> and probe chain. As <CourseMath tex="\alpha \to 1" />, primary clusters merge and miss probes explode quadratically.
          </p>
        </>
      )}
    </div>
  );
}
