import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type GraphAlgo = "bfs" | "dijkstra" | "prim";

interface GNode {
  id: string;
  x: number;
  y: number;
  lx: number;
  ly: number;
}

interface GEdge {
  id: string;
  u: string;
  v: string;
  w: number;
}

interface GraphStep {
  settled: string[];
  frontier: Array<{ id: string; key: number }>;
  activeNode: string | null;
  activeEdge: string | null;
  relaxed: boolean;
  dist: Record<string, number>;
  parentEdge: Record<string, string>;
  note: string;
}

const NODE_R = 19;
const EDGE_TRIM = NODE_R + 3;

const NODES: GNode[] = [
  { id: "S", x: 78, y: 140, lx: 36, ly: 144 },
  { id: "A", x: 196, y: 56, lx: 196, ly: 24 },
  { id: "B", x: 196, y: 224, lx: 196, ly: 260 },
  { id: "C", x: 320, y: 140, lx: 320, ly: 176 },
  { id: "D", x: 444, y: 56, lx: 444, ly: 24 },
  { id: "E", x: 444, y: 224, lx: 444, ly: 260 },
  { id: "T", x: 562, y: 140, lx: 604, ly: 144 },
];

const EDGES: GEdge[] = [
  { id: "S-A", u: "S", v: "A", w: 4 },
  { id: "S-B", u: "S", v: "B", w: 2 },
  { id: "S-C", u: "S", v: "C", w: 8 },
  { id: "A-C", u: "A", v: "C", w: 2 },
  { id: "B-C", u: "B", v: "C", w: 5 },
  { id: "A-D", u: "A", v: "D", w: 6 },
  { id: "B-E", u: "B", v: "E", w: 3 },
  { id: "C-D", u: "C", v: "D", w: 1 },
  { id: "C-E", u: "C", v: "E", w: 4 },
  { id: "D-T", u: "D", v: "T", w: 5 },
  { id: "E-T", u: "E", v: "T", w: 2 },
];

const NODE_MAP = new Map(NODES.map((n) => [n.id, n]));
const ADJ = new Map<string, Array<{ to: string; w: number; edgeId: string }>>();
for (const n of NODES) ADJ.set(n.id, []);
for (const e of EDGES) {
  ADJ.get(e.u)!.push({ to: e.v, w: e.w, edgeId: e.id });
  ADJ.get(e.v)!.push({ to: e.u, w: e.w, edgeId: e.id });
}

const ALGO_META: Array<{ id: GraphAlgo; label: string; struct: string; metricTex: string; prefix: string }> = [
  { id: "bfs", label: "BFS", struct: "FIFO Queue", metricTex: "\\text{hop}[T]", prefix: "h" },
  { id: "dijkstra", label: "Dijkstra Shortest Path", struct: "Min-PQ by d[v]", metricTex: "d[T]", prefix: "d" },
  { id: "prim", label: "Prim MST", struct: "Min-PQ by cut edge", metricTex: "\\text{MST}", prefix: "k" },
];

function buildGraphTrace(algo: GraphAlgo): GraphStep[] {
  const steps: GraphStep[] = [];
  const dist: Record<string, number> = {};
  for (const n of NODES) dist[n.id] = Number.POSITIVE_INFINITY;
  dist.S = 0;
  const settled: string[] = [];
  const settledSet = new Set<string>();
  const parentEdge: Record<string, string> = {};

  const snapshot = (
    frontier: Array<{ id: string; key: number }>,
    activeNode: string | null,
    activeEdge: string | null,
    relaxed: boolean,
    note: string,
  ) => {
    steps.push({
      settled: [...settled],
      frontier: frontier.map((f) => ({ ...f })),
      activeNode,
      activeEdge,
      relaxed,
      dist: { ...dist },
      parentEdge: { ...parentEdge },
      note,
    });
  };

  if (algo === "bfs") {
    const queue: string[] = ["S"];
    const seen = new Set<string>(["S"]);
    const pqView = () => queue.map((id) => ({ id, key: dist[id] }));
    snapshot(pqView(), null, null, false, "Initialize BFS with source S at hop distance 0.");

    while (queue.length > 0) {
      const u = queue.shift()!;
      settled.push(u);
      settledSet.add(u);
      snapshot(pqView(), u, null, false, `Dequeue ${u} (hop ${dist[u]}) from FIFO frontier.`);
      for (const nb of ADJ.get(u) ?? []) {
        if (!seen.has(nb.to)) {
          seen.add(nb.to);
          dist[nb.to] = dist[u] + 1;
          parentEdge[nb.to] = nb.edgeId;
          queue.push(nb.to);
          snapshot(pqView(), u, nb.edgeId, true, `Discover ${nb.to} via (${u},${nb.to}): hop[${nb.to}] = ${dist[nb.to]}.`);
        }
      }
    }
    snapshot([], null, null, false, `BFS complete: S → T takes ${dist.T} unweighted hops (ignores edge weights).`);
    return steps;
  }

  const getPq = () =>
    NODES.filter((n) => !settledSet.has(n.id) && Number.isFinite(dist[n.id]))
      .map((n) => ({ id: n.id, key: dist[n.id] }))
      .sort((a, b) => a.key - b.key || a.id.localeCompare(b.id));

  snapshot(
    getPq(),
    null,
    null,
    false,
    algo === "dijkstra"
      ? "Initialize Dijkstra: d[S] = 0, all other distances ∞."
      : "Initialize Prim MST: key[S] = 0, grow cut from S.",
  );

  while (settled.length < NODES.length) {
    const pq = getPq();
    if (pq.length === 0) break;
    const u = pq[0].id;
    settled.push(u);
    settledSet.add(u);
    snapshot(
      getPq(),
      u,
      parentEdge[u] ?? null,
      true,
      algo === "dijkstra"
        ? `Extract min ${u} from PQ — shortest path d[${u}] = ${dist[u]} is now final.`
        : parentEdge[u]
          ? `Add lightest cut edge ${parentEdge[u]} (w=${dist[u]}) and vertex ${u} to MST.`
          : `Seed MST with starting vertex S.`,
    );

    for (const nb of ADJ.get(u) ?? []) {
      if (settledSet.has(nb.to)) continue;
      const cand = algo === "dijkstra" ? dist[u] + nb.w : nb.w;
      const old = dist[nb.to];
      if (cand < old) {
        dist[nb.to] = cand;
        parentEdge[nb.to] = nb.edgeId;
        const oldStr = Number.isFinite(old) ? String(old) : "∞";
        snapshot(
          getPq(),
          u,
          nb.edgeId,
          true,
          algo === "dijkstra"
            ? `Relax (${u},${nb.to}, w=${nb.w}): d[${nb.to}] improves ${oldStr} → ${cand}.`
            : `Update cut key for ${nb.to} via (${u},${nb.to}): ${oldStr} → ${cand}.`,
        );
      } else {
        snapshot(
          getPq(),
          u,
          nb.edgeId,
          false,
          `Check (${u},${nb.to}, w=${nb.w}): candidate ${cand} ≥ current ${old} (no change).`,
        );
      }
    }
  }

  const totalTreeW = Object.values(parentEdge).reduce(
    (sum, eid) => sum + (EDGES.find((e) => e.id === eid)?.w ?? 0),
    0,
  );
  snapshot(
    [],
    null,
    null,
    false,
    algo === "dijkstra"
      ? `Dijkstra complete: shortest path S → T has exact weight d[T] = ${dist.T}.`
      : `Prim complete: minimum spanning tree spans all 7 vertices with total weight ${totalTreeW}.`,
  );
  return steps;
}

export function AlgoGraphPathfinderWidget({ config }: WidgetProps) {
  const initAlgo: GraphAlgo =
    config?.defaultAlgo === "bfs" || config?.defaultAlgo === "dijkstra" || config?.defaultAlgo === "prim"
      ? config.defaultAlgo
      : "dijkstra";

  const [algo, setAlgo] = useState<GraphAlgo>(initAlgo);
  const [step, setStep] = useState(4);
  const [playing, setPlaying] = useState(false);

  const steps = useMemo(() => buildGraphTrace(algo), [algo]);
  const maxStep = steps.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const cur = steps[safeStep];
  const meta = ALGO_META.find((m) => m.id === algo) ?? ALGO_META[1];

  useEffect(() => {
    if (!playing) return;
    if (safeStep >= maxStep) { setPlaying(false); return; }
    const timer = window.setInterval(() => {
      setStep((prev) => {
        if (prev + 1 >= maxStep) { setPlaying(false); return maxStep; }
        return prev + 1;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [playing, safeStep, maxStep]);

  const settledSet = useMemo(() => new Set(cur.settled), [cur.settled]);
  const frontierSet = useMemo(() => new Set(cur.frontier.map((f) => f.id)), [cur.frontier]);
  const treeEdges = useMemo(() => {
    const set = new Set<string>();
    for (const id of cur.settled) {
      if (cur.parentEdge[id]) set.add(cur.parentEdge[id]);
    }
    return set;
  }, [cur.settled, cur.parentEdge]);

  const mstWeight = [...treeEdges].reduce((sum, eid) => sum + (EDGES.find((e) => e.id === eid)?.w ?? 0), 0);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Graph traversal algorithm">
        {ALGO_META.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={item.id === algo}
            onClick={() => { setPlaying(false); setAlgo(item.id); setStep(4); }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Algorithm step</span>
            <span className="cw-control-val">{safeStep} / {maxStep}</span>
          </div>
          <input type="range" className="cw-slider" min={0} max={maxStep} step={1} value={safeStep} aria-label="Graph execution step" onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} />
        </div>

        <div className="cw-row" style={{ justifyContent: "flex-end" }} role="group" aria-label="Playback controls">
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous step" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}>
            <SkipBack size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= maxStep) setStep(0); setPlaying((p) => !p); }}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : safeStep >= maxStep ? "Replay" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next step" disabled={safeStep >= maxStep} onClick={() => { setPlaying(false); setStep((s) => Math.min(maxStep, s + 1)); }}>
            <SkipForward size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset trace" onClick={() => { setPlaying(false); setStep(0); }}>
            <RotateCcw size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 282" className="cw-svg" role="img" aria-label={`${meta.label} graph state at step ${safeStep}`}>
          {/* Layer 1: All edges, directional relaxation arrowhead, and weights painted BEFORE node circles */}
          <g>
            {EDGES.map((e) => {
              const rawU = NODE_MAP.get(e.u)!;
              const rawV = NODE_MAP.get(e.v)!;
              const isActive = cur.activeEdge === e.id;
              const isTree = treeEdges.has(e.id);
              const flip = isActive && cur.activeNode === e.v;
              const from = flip ? rawV : rawU;
              const to = flip ? rawU : rawV;
              const dx = to.x - from.x;
              const dy = to.y - from.y;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const x1 = from.x + ux * EDGE_TRIM;
              const y1 = from.y + uy * EDGE_TRIM;
              const x2 = to.x - ux * EDGE_TRIM;
              const y2 = to.y - uy * EDGE_TRIM;
              const showArrow = isActive && cur.activeNode !== null;
              const headL = 9;
              const headW = 4.6;
              const bx = x2 - ux * headL;
              const by = y2 - uy * headL;
              const arrowPts = `${x2.toFixed(1)},${y2.toFixed(1)} ${(bx - uy * headW).toFixed(1)},${(by + ux * headW).toFixed(1)} ${(bx + uy * headW).toFixed(1)},${(by - ux * headW).toFixed(1)}`;
              const mx = (from.x + to.x) / 2;
              const my = (from.y + to.y) / 2;
              const stroke = isActive ? "var(--cw-contrast)" : isTree ? "var(--cw-accent)" : "var(--cw-axis)";
              return (
                <g key={e.id}>
                  <line x1={x1} y1={y1} x2={showArrow ? bx : x2} y2={showArrow ? by : y2} stroke={stroke} strokeWidth={isActive ? 3 : isTree ? 2.5 : 1.3} strokeDasharray={isActive && !cur.relaxed ? "5 4" : undefined} strokeOpacity={isActive || isTree ? 1 : 0.65} />
                  {showArrow && <polygon points={arrowPts} fill={stroke} />}
                  <text x={mx} y={my + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: isActive ? "var(--cw-contrast)" : isTree ? "var(--cw-accent)" : "var(--muted-foreground)" }} stroke="var(--cw-stage-bg)" strokeWidth={5} paintOrder="stroke" fontWeight={isActive || isTree ? 600 : 400}>
                    {e.w}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Layer 2: Opaque node circles and crisp node letters painted ABOVE all edges */}
          <g>
            {NODES.map((n) => {
              const isSettled = settledSet.has(n.id);
              const isFrontier = frontierSet.has(n.id);
              const isActive = cur.activeNode === n.id;
              const dVal = cur.dist[n.id];
              const dStr = Number.isFinite(dVal) ? String(dVal) : "∞";
              const fill = isSettled ? "var(--cw-accent)" : isFrontier ? "color-mix(in oklab, var(--cw-contrast) 16%, var(--card))" : "var(--card)";
              const stroke = isActive || isFrontier ? "var(--cw-contrast)" : isSettled ? "var(--cw-accent)" : "var(--cw-axis)";
              return (
                <g key={n.id}>
                  {isActive && <circle cx={n.x} cy={n.y} r={25} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.5} strokeDasharray="3 3" />}
                  <circle cx={n.x} cy={n.y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth={isActive || isFrontier ? 2.2 : 1.5} />
                  <text x={n.x} y={n.y + 4.5} textAnchor="middle" className="cw-svg-label" fontWeight={700} style={{ fill: isSettled ? "var(--card)" : "var(--foreground)" }}>{n.id}</text>
                  <text x={n.lx} y={n.ly} textAnchor="middle" className="cw-svg-tick" style={{ fill: isSettled ? "var(--cw-accent)" : isFrontier ? "var(--cw-contrast)" : "var(--muted-foreground)" }}>{meta.prefix}={dStr}</text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Settled set ({cur.settled.length}/7)</span>
          <span className="cw-metric-v cw-accent">{cur.settled.length > 0 ? `{${cur.settled.join(", ")}}` : "∅"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{meta.struct}</span>
          <span className="cw-metric-v cw-contrast">
            {cur.frontier.length > 0 ? cur.frontier.map((f) => `${f.id}(${f.key})`).join(" · ") : "empty"}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{algo === "prim" ? "MST weight" : <>Target <CourseMath tex={meta.metricTex} /></>}</span>
          <span className="cw-metric-v">
            {algo === "prim" ? mstWeight : Number.isFinite(cur.dist.T) ? cur.dist.T : "∞"}
          </span>
        </div>
      </div>
      <p className="cw-note">{cur.note}</p>
    </div>
  );
}
