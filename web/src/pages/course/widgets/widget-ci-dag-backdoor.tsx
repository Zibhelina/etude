import { useId, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, fmtNum, type WidgetProps } from "./calc-plot";

type DagKey = "confounder" | "collider" | "mediator" | "mbias";
type PathStatus = "causal-open" | "causal-blocked" | "bias-open" | "bias-blocked";

interface DagNode {
  id: string; label: string; sub: string; x: number; y: number;
  subPos: "top" | "bottom"; role: "treat" | "outcome" | "toggle"; unobserved?: boolean;
}
interface DagEdge { from: string; to: string; weight: number }
interface DagPath { nodes: string[]; label: string; isCausal: boolean }
interface DagSpec {
  id: DagKey; tab: string; nodes: DagNode[]; edges: DagEdge[];
  noiseVar: Record<string, number>; paths: DagPath[]; hint: string;
}

const TAP = { minHeight: 44 };
const TRUE_TAU = 2.0;
const NODE_R = 21;
const TAB_ORDER: DagKey[] = ["confounder", "collider", "mediator", "mbias"];

const DAGS: Record<DagKey, DagSpec> = {
  confounder: {
    id: "confounder", tab: "Confounder",
    nodes: [
      { id: "X", label: "X", sub: "Confounder", x: 310, y: 68, subPos: "top", role: "toggle" },
      { id: "D", label: "D", sub: "Treatment", x: 145, y: 164, subPos: "bottom", role: "treat" },
      { id: "Y", label: "Y", sub: "Outcome", x: 475, y: 164, subPos: "bottom", role: "outcome" },
    ],
    edges: [{ from: "X", to: "D", weight: 1.2 }, { from: "X", to: "Y", weight: 1.5 }, { from: "D", to: "Y", weight: 2.0 }],
    noiseVar: { X: 1, D: 1, Y: 1 },
    paths: [{ nodes: ["D", "Y"], label: "D → Y", isCausal: true }, { nodes: ["D", "X", "Y"], label: "D ← X → Y", isCausal: false }],
    hint: "X forks into both D and Y. Click X to condition [X] and close the open back-door path.",
  },
  collider: {
    id: "collider", tab: "Collider",
    nodes: [
      { id: "D", label: "D", sub: "Treatment", x: 145, y: 74, subPos: "top", role: "treat" },
      { id: "Y", label: "Y", sub: "Outcome", x: 475, y: 74, subPos: "top", role: "outcome" },
      { id: "C", label: "C", sub: "Collider", x: 310, y: 164, subPos: "bottom", role: "toggle" },
    ],
    edges: [{ from: "D", to: "Y", weight: 2.0 }, { from: "D", to: "C", weight: 1.0 }, { from: "Y", to: "C", weight: 1.0 }],
    noiseVar: { D: 1, Y: 1, C: 0.25 },
    paths: [{ nodes: ["D", "Y"], label: "D → Y", isCausal: true }, { nodes: ["D", "C", "Y"], label: "D → C ← Y", isCausal: false }],
    hint: "C is a Berkson collider naturally blocking D → C ← Y. Click C to open collider bias and reverse the OLS slope.",
  },
  mediator: {
    id: "mediator", tab: "Mediator",
    nodes: [
      { id: "D", label: "D", sub: "Treatment", x: 140, y: 164, subPos: "bottom", role: "treat" },
      { id: "M", label: "M", sub: "Mediator", x: 310, y: 68, subPos: "top", role: "toggle" },
      { id: "Y", label: "Y", sub: "Outcome", x: 480, y: 164, subPos: "bottom", role: "outcome" },
    ],
    edges: [{ from: "D", to: "M", weight: 1.2 }, { from: "M", to: "Y", weight: 1.0 }, { from: "D", to: "Y", weight: 0.8 }],
    noiseVar: { D: 1, M: 0.36, Y: 1 },
    paths: [
      { nodes: ["D", "Y"], label: "D → Y (direct)", isCausal: true },
      { nodes: ["D", "M", "Y"], label: "D → M → Y (indirect)", isCausal: true },
    ],
    hint: "Total effect τ = 0.8 + 1.2×1.0 = +2.00. Click M to see overcontrol bias block the indirect causal chain.",
  },
  mbias: {
    id: "mbias", tab: "M-Bias",
    nodes: [
      { id: "U1", label: "U₁", sub: "Latent cause", x: 145, y: 64, subPos: "top", role: "toggle", unobserved: true },
      { id: "U2", label: "U₂", sub: "Latent cause", x: 475, y: 64, subPos: "top", role: "toggle", unobserved: true },
      { id: "M", label: "M", sub: "Pre-tx collider", x: 310, y: 112, subPos: "bottom", role: "toggle" },
      { id: "D", label: "D", sub: "Treatment", x: 145, y: 174, subPos: "bottom", role: "treat" },
      { id: "Y", label: "Y", sub: "Outcome", x: 475, y: 174, subPos: "bottom", role: "outcome" },
    ],
    edges: [
      { from: "U1", to: "D", weight: 1.2 }, { from: "U1", to: "M", weight: 1.4 },
      { from: "U2", to: "M", weight: 1.4 }, { from: "U2", to: "Y", weight: 1.5 }, { from: "D", to: "Y", weight: 2.0 },
    ],
    noiseVar: { U1: 1, U2: 1, D: 0.25, M: 0.09, Y: 1 },
    paths: [
      { nodes: ["D", "Y"], label: "D → Y", isCausal: true },
      { nodes: ["D", "U1", "M", "U2", "Y"], label: "D ← U₁ → M ← U₂ → Y", isCausal: false },
    ],
    hint: "M is pre-treatment yet acts as a collider on the M-path. Click M to open bias; click U₁ or U₂ to re-block it.",
  },
};

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) return Array(n).fill(0);
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function computeExactOls(dag: DagSpec, condIds: string[]): number {
  const ids = dag.nodes.map((n) => n.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const IminusB = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (const e of dag.edges) {
    const r = idx.get(e.to), c = idx.get(e.from);
    if (r !== undefined && c !== undefined) IminusB[r][c] -= e.weight;
  }
  const Ainv: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let c = 0; c < n; c++) {
    const sol = solveLinear(IminusB, Array.from({ length: n }, (_, r) => (r === c ? 1 : 0)));
    for (let r = 0; r < n; r++) Ainv[r][c] = sol[r];
  }
  const sigma: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => ids.reduce((s, id, k) => s + Ainv[i][k] * (dag.noiseVar[id] ?? 1) * Ainv[j][k], 0)),
  );
  const iD = idx.get("D")!, iY = idx.get("Y")!;
  const sIdx = condIds.map((id) => idx.get(id)).filter((v): v is number => v !== undefined);
  if (sIdx.length === 0) return sigma[iD][iY] / sigma[iD][iD];

  const Sss = sIdx.map((r) => sIdx.map((c) => sigma[r][c]));
  const Ssd = sIdx.map((r) => sigma[r][iD]);
  const Ssy = sIdx.map((r) => sigma[r][iY]);
  const wD = solveLinear(Sss, Ssd);
  const wY = solveLinear(Sss, Ssy);
  let varD = sigma[iD][iD], covDY = sigma[iD][iY];
  for (let k = 0; k < sIdx.length; k++) {
    varD -= Ssd[k] * wD[k];
    covDY -= Ssd[k] * wY[k];
  }
  return varD > 1e-12 ? covDY / varD : 0;
}

function evalPathStatus(dag: DagSpec, path: DagPath, condSet: Set<string>): PathStatus {
  const hasDir = (a: string, b: string) => dag.edges.some((e) => e.from === a && e.to === b);
  const hasDescIn = (start: string): boolean => {
    const seen = new Set([start]);
    const q = [start];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (condSet.has(cur)) return true;
      for (const e of dag.edges) if (e.from === cur && !seen.has(e.to)) { seen.add(e.to); q.push(e.to); }
    }
    return false;
  };
  let blocked = false;
  for (let i = 1; i < path.nodes.length - 1; i++) {
    const prev = path.nodes[i - 1], mid = path.nodes[i], next = path.nodes[i + 1];
    const isCollider = hasDir(prev, mid) && hasDir(next, mid);
    if (isCollider ? !hasDescIn(mid) : condSet.has(mid)) blocked = true;
  }
  if (path.isCausal) return blocked ? "causal-blocked" : "causal-open";
  return blocked ? "bias-blocked" : "bias-open";
}

const edgePrio = (s: PathStatus) => (s === "bias-open" ? 4 : s === "causal-blocked" ? 3 : s === "causal-open" ? 2 : 1);

export function CiDagBackdoorLabWidget({ config }: WidgetProps) {
  const uid = useId();
  const initKey: DagKey = typeof config?.defaultGraph === "string" && config.defaultGraph in DAGS ? (config.defaultGraph as DagKey) : "confounder";
  const [graphKey, setGraphKey] = useState<DagKey>(initKey);
  const [condList, setCondList] = useState<string[]>([]);

  const dag = DAGS[graphKey];
  const condSet = useMemo(() => new Set(condList), [condList]);
  const switchGraph = (next: DagKey) => { setGraphKey(next); setCondList([]); };
  const toggleNode = (id: string) => setCondList((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const analysis = useMemo(() => {
    const pathStates = dag.paths.map((p) => ({ ...p, status: evalPathStatus(dag, p, condSet) }));
    const edgeStatus = new Map<string, PathStatus>();
    for (const p of pathStates) {
      for (let i = 0; i < p.nodes.length - 1; i++) {
        const a = p.nodes[i], b = p.nodes[i + 1];
        const edge = dag.edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
        if (!edge) continue;
        const k = `${edge.from}->${edge.to}`;
        const prev = edgeStatus.get(k);
        if (!prev || edgePrio(p.status) > edgePrio(prev)) edgeStatus.set(k, p.status);
      }
    }
    const ols = computeExactOls(dag, condList);
    const bias = ols - TRUE_TAU;
    return { pathStates, edgeStatus, ols, bias, unbiased: Math.abs(bias) < 0.01 };
  }, [dag, condList, condSet]);

  const toggleNodes = dag.nodes.filter((n) => n.role === "toggle");
  const nodeMap = new Map(dag.nodes.map((n) => [n.id, n]));
  const scaleX = (v: number) => 116 + ((clamp(v, -1.0, 3.5) + 1.0) / 4.5) * 448;
  const truePx = scaleX(TRUE_TAU), olsPx = scaleX(analysis.ols), zeroPx = scaleX(0);
  const strokeFor = (s: PathStatus) => (s === "bias-open" || s === "causal-blocked" ? "var(--cw-negative)" : s === "causal-open" ? "var(--cw-accent)" : "var(--cw-axis)");
  const markerFor = (s: PathStatus) => (s === "bias-open" || s === "causal-blocked" ? `url(#${uid}-neg)` : s === "causal-open" ? `url(#${uid}-acc)` : `url(#${uid}-blk)`);
  const condTex = condList.length === 0 ? "\\emptyset" : `\\{${condList.map((id) => id.replace("1", "_1").replace("2", "_2")).join(", ")}\\}`;
  const statusLabel = analysis.unbiased ? "Unbiased · Identifies τ" : analysis.pathStates.some((p) => p.status === "causal-blocked") ? "Overcontrol Bias" : "Open Biasing Path";

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Causal DAG structure">
        {TAB_ORDER.map((k) => (
          <button key={k} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={graphKey === k} onClick={() => switchGraph(k)}>
            {DAGS[k].tab}
          </button>
        ))}
      </div>

      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Condition on intermediate nodes">
          {toggleNodes.map((n) => {
            const active = condSet.has(n.id);
            return (
              <button key={n.id} type="button" className="cw-btn" style={TAP} aria-pressed={active} onClick={() => toggleNode(n.id)}>
                {active ? `[${n.label}] Conditioned` : `Condition on ${n.label}`}
              </button>
            );
          })}
          {condList.length > 0 && (
            <button type="button" className="cw-btn" style={TAP} onClick={() => setCondList([])}>
              <RotateCcw size={13} aria-hidden /> Clear
            </button>
          )}
        </div>
        <span className="cw-control-label">Control set <CourseMath tex={`S = ${condTex}`} /></span>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 620 282" className="cw-svg" role="img" aria-label={`${dag.tab} causal DAG with interactive node conditioning`}>
          <defs>
            {[{ id: `${uid}-acc`, fill: "var(--cw-accent)" }, { id: `${uid}-neg`, fill: "var(--cw-negative)" }, { id: `${uid}-blk`, fill: "var(--cw-axis)" }].map((m) => (
              <marker key={m.id} id={m.id} viewBox="0 0 10 10" refX={8.5} refY={5} markerWidth={6.5} markerHeight={6.5} orient="auto-start-reverse">
                <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill={m.fill} />
              </marker>
            ))}
          </defs>

          <text x={18} y={17} className="cw-svg-tag" style={{ fontSize: 11.5 }}>Click node to toggle [conditioning]</text>
          <text x={602} y={17} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>— Causal</tspan>
            <tspan style={{ fill: "var(--cw-negative)" }}>{"   — Open Bias"}</tspan>
            <tspan style={{ fill: "var(--cw-axis)" }}>{"   --- Blocked"}</tspan>
          </text>

          {dag.edges.map((e) => {
            const a = nodeMap.get(e.from)!, b = nodeMap.get(e.to)!;
            const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
            const ux = dx / len, uy = dy / len;
            const st = analysis.edgeStatus.get(`${e.from}->${e.to}`) ?? "bias-blocked";
            const dashed = st === "bias-blocked" || st === "causal-blocked";
            return (
              <line key={`${e.from}-${e.to}`} x1={a.x + ux * (NODE_R + 3)} y1={a.y + uy * (NODE_R + 3)} x2={b.x - ux * (NODE_R + 6)} y2={b.y - uy * (NODE_R + 6)} stroke={strokeFor(st)} strokeWidth={st === "bias-blocked" ? 1.8 : 2.5} strokeDasharray={dashed ? "6 4" : undefined} opacity={st === "bias-blocked" ? 0.65 : 1} markerEnd={markerFor(st)} />
            );
          })}

          {dag.nodes.map((n) => {
            const isCond = condSet.has(n.id), isToggle = n.role === "toggle";
            const stroke = n.role === "treat" ? "var(--cw-accent)" : n.role === "outcome" ? "var(--cw-contrast)" : isCond ? "var(--cw-accent-blue)" : "var(--foreground)";
            const fill = isCond
              ? "color-mix(in oklab, var(--cw-accent-blue) 16%, var(--card))"
              : n.role === "treat" ? "color-mix(in oklab, var(--cw-accent) 14%, var(--card))" : n.role === "outcome" ? "color-mix(in oklab, var(--cw-contrast) 14%, var(--card))" : "var(--card)";
            const subY = n.subPos === "top" ? n.y - 29 : n.y + 35;
            return (
              <g
                key={n.id}
                style={isToggle ? { cursor: "pointer" } : undefined}
                role={isToggle ? "button" : undefined}
                tabIndex={isToggle ? 0 : undefined}
                aria-pressed={isToggle ? isCond : undefined}
                aria-label={isToggle ? `Toggle conditioning on ${n.label} (${n.sub})` : undefined}
                onClick={isToggle ? () => toggleNode(n.id) : undefined}
                onKeyDown={isToggle ? (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleNode(n.id); } } : undefined}
              >
                {isToggle && <rect x={n.x - 28} y={n.y - 28} width={56} height={56} fill="transparent" />}
                {isCond && <rect x={n.x - 27} y={n.y - 27} width={54} height={54} rx={6} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={2} />}
                <circle cx={n.x} cy={n.y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth={isCond || !isToggle ? 2.2 : 1.7} strokeDasharray={n.unobserved && !isCond ? "4 3" : undefined} />
                <text x={n.x} y={n.y + 5} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fontSize: 14.5 }}>
                  {isCond ? `[${n.label}]` : n.label}
                </text>
                <text x={n.x} y={subY} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11 }}>{n.sub}</text>
              </g>
            );
          })}

          <line x1={18} x2={602} y1={218} y2={218} stroke="var(--cw-hairline)" />
          <text x={18} y={251} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>OLS Slope</text>
          <line x1={scaleX(-1)} x2={scaleX(3.5)} y1={247} y2={247} stroke="var(--cw-grid)" strokeWidth={6} strokeLinecap="round" />
          <line x1={zeroPx} x2={zeroPx} y1={236} y2={258} stroke="var(--cw-axis)" strokeWidth={1} />
          <line x1={truePx} x2={truePx} y1={235} y2={260} stroke="var(--cw-accent)" strokeWidth={2} strokeDasharray="4 3" />
          <line x1={zeroPx} x2={olsPx} y1={247} y2={247} stroke={analysis.unbiased ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={6} strokeLinecap="round" />
          <circle cx={olsPx} cy={247} r={5.5} fill={analysis.unbiased ? "var(--cw-positive)" : "var(--cw-negative)"} stroke="var(--card)" strokeWidth={1.8} />
          {[-1, 0, 1, 2, 3].map((v) => (
            <text key={v} x={scaleX(v)} y={274} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 11 }}>{v > 0 ? `+${v}` : String(v)}</text>
          ))}
          <text x={truePx} y={231} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 10.5, fontWeight: 600, fill: "var(--cw-accent)" }}>True τ = +2.0</text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">True Causal Effect</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex="\tau = +2.00" /></span>
          <span className="cw-metric-k">Structural total effect</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Exact OLS Estimate</span>
          <span className={`cw-metric-v ${analysis.unbiased ? "cw-positive" : "cw-negative"}`}>
            {analysis.ols >= 0 ? "+" : ""}{fmtNum(analysis.ols, 2)}
          </span>
          <span className="cw-metric-k">Bias: {analysis.bias >= 0 ? "+" : ""}{fmtNum(analysis.bias, 2)}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Identification Status</span>
          <span className={`cw-metric-v ${analysis.unbiased ? "cw-positive" : "cw-negative"}`}>{statusLabel}</span>
          <span className="cw-metric-k">
            {analysis.pathStates.map((p) => `${p.label}: ${p.status.endsWith("open") ? "Open" : "Blocked"}`).join(" · ")}
          </span>
        </div>
      </div>

      <p className="cw-note">{dag.hint}</p>
    </div>
  );
}
