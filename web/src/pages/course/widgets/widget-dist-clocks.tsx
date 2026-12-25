import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type TopoId = "chain" | "conflict" | "diamond";
type Vec3 = [number, number, number];
type RelKind = "same" | "e1->e2" | "e2->e1" | "concurrent";

interface EventDef { id: string; proc: 0 | 1 | 2; x: number; recvMsg?: string; }
interface MsgDef { id: string; from: string; to: string; }
interface ClockVal { l: number; v: Vec3; }
interface TopoSpec {
  id: TopoId;
  label: string;
  defaultPair: [string, string];
  reorderLabel: string;
  normal: { events: EventDef[]; msgs: MsgDef[] };
  delayed: { events: EventDef[]; msgs: MsgDef[] };
}

const PROC_NAMES: [string, string, string] = ["A", "B", "C"];
const PROC_Y: [number, number, number] = [68, 158, 248];
const NODE_R = 15;
const TAP = { minHeight: 44 };

const ev = (id: string, proc: 0 | 1 | 2, x: number, recvMsg?: string): EventDef => ({ id, proc, x, recvMsg });
const msg = (id: string, from: string, to: string): MsgDef => ({ id, from, to });

const TOPOLOGIES: TopoSpec[] = [
  {
    id: "chain", label: "Causal Chain", defaultPair: ["a1", "c1"], reorderLabel: "Delay m1 past b0",
    normal: {
      events: [ev("a1", 0, 118), ev("a2", 0, 560, "m3"), ev("b1", 1, 214, "m1"), ev("b2", 1, 312), ev("c0", 2, 152), ev("c1", 2, 398, "m2"), ev("c2", 2, 484)],
      msgs: [msg("m1", "a1", "b1"), msg("m2", "b2", "c1"), msg("m3", "c2", "a2")],
    },
    delayed: {
      events: [ev("a1", 0, 118), ev("a2", 0, 564, "m3"), ev("b0", 1, 196), ev("b1", 1, 294, "m1"), ev("b2", 1, 378), ev("c1", 2, 452, "m2"), ev("c2", 2, 522)],
      msgs: [msg("m1", "a1", "b1"), msg("m2", "b2", "c1"), msg("m3", "c2", "a2")],
    },
  },
  {
    id: "conflict", label: "Concurrent Conflict", defaultPair: ["a2", "c3"], reorderLabel: "Delay m1 past m2",
    normal: {
      events: [ev("a1", 0, 116), ev("a2", 0, 224), ev("b1", 1, 326, "m1"), ev("b2", 1, 492, "m2"), ev("c1", 2, 146), ev("c2", 2, 254), ev("c3", 2, 372)],
      msgs: [msg("m1", "a2", "b1"), msg("m2", "c3", "b2")],
    },
    delayed: {
      events: [ev("a1", 0, 116), ev("a2", 0, 224), ev("b1", 1, 444, "m2"), ev("b2", 1, 552, "m1"), ev("c1", 2, 146), ev("c2", 2, 254), ev("c3", 2, 356)],
      msgs: [msg("m1", "a2", "b2"), msg("m2", "c3", "b1")],
    },
  },
  {
    id: "diamond", label: "Diamond Broadcast", defaultPair: ["b1", "c1"], reorderLabel: "Delay m1 behind m3",
    normal: {
      events: [ev("a1", 0, 116), ev("a2", 0, 204), ev("b1", 1, 266, "m1"), ev("b2", 1, 468, "m3"), ev("b3", 1, 560), ev("c1", 2, 294, "m2"), ev("c2", 2, 382)],
      msgs: [msg("m1", "a1", "b1"), msg("m2", "a2", "c1"), msg("m3", "c2", "b2")],
    },
    delayed: {
      events: [ev("a1", 0, 112), ev("a2", 0, 196), ev("b1", 1, 422, "m3"), ev("b2", 1, 500, "m1"), ev("b3", 1, 574), ev("c1", 2, 278, "m2"), ev("c2", 2, 354)],
      msgs: [msg("m1", "a1", "b2"), msg("m2", "a2", "c1"), msg("m3", "c2", "b1")],
    },
  },
];

function computeClocks(events: EventDef[], msgs: MsgDef[]): Map<string, ClockVal> {
  const byProc: EventDef[][] = [[], [], []];
  for (const e of events) byProc[e.proc].push(e);
  for (const list of byProc) list.sort((a, b) => a.x - b.x);
  const prevInProc = new Map<string, string>();
  for (const list of byProc) {
    for (let i = 1; i < list.length; i++) prevInProc.set(list[i].id, list[i - 1].id);
  }
  const msgById = new Map(msgs.map((m) => [m.id, m]));
  const evMap = new Map(events.map((e) => [e.id, e]));
  const result = new Map<string, ClockVal>();

  const resolve = (id: string): ClockVal => {
    const hit = result.get(id);
    if (hit) return hit;
    const item = evMap.get(id)!;
    const prevId = prevInProc.get(id);
    const prev = prevId ? resolve(prevId) : { l: 0, v: [0, 0, 0] as Vec3 };
    let l = prev.l;
    const v: Vec3 = [prev.v[0], prev.v[1], prev.v[2]];
    if (item.recvMsg) {
      const m = msgById.get(item.recvMsg);
      if (m) {
        const src = resolve(m.from);
        l = Math.max(l, src.l);
        v[0] = Math.max(v[0], src.v[0]);
        v[1] = Math.max(v[1], src.v[1]);
        v[2] = Math.max(v[2], src.v[2]);
      }
    }
    const val: ClockVal = { l: l + 1, v: [v[0] + (item.proc === 0 ? 1 : 0), v[1] + (item.proc === 1 ? 1 : 0), v[2] + (item.proc === 2 ? 1 : 0)] };
    result.set(id, val);
    return val;
  };
  for (const e of events) resolve(e.id);
  return result;
}

function compareVec(a: Vec3, b: Vec3): RelKind {
  let le = true;
  let ge = true;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) le = false;
    if (a[i] < b[i]) ge = false;
  }
  return le && ge ? "same" : le ? "e1->e2" : ge ? "e2->e1" : "concurrent";
}

function causalMsgSet(srcId: string, dstId: string, events: EventDef[], msgs: MsgDef[]): Set<string> {
  const byProc: EventDef[][] = [[], [], []];
  for (const e of events) byProc[e.proc].push(e);
  for (const list of byProc) list.sort((a, b) => a.x - b.x);
  const fwd = new Map<string, string[]>();
  const rev = new Map<string, string[]>();
  const add = (u: string, v: string) => {
    (fwd.get(u) ?? fwd.set(u, []).get(u)!).push(v);
    (rev.get(v) ?? rev.set(v, []).get(v)!).push(u);
  };
  for (const list of byProc) for (let i = 1; i < list.length; i++) add(list[i - 1].id, list[i].id);
  for (const m of msgs) add(m.from, m.to);
  const bfs = (start: string, adj: Map<string, string[]>) => {
    const seen = new Set<string>([start]);
    const q = [start];
    while (q.length > 0) {
      for (const nxt of adj.get(q.shift()!) ?? []) if (!seen.has(nxt)) { seen.add(nxt); q.push(nxt); }
    }
    return seen;
  };
  const reachFwd = bfs(srcId, fwd);
  const reachRev = bfs(dstId, rev);
  return new Set(msgs.filter((m) => reachFwd.has(m.from) && reachRev.has(m.to)).map((m) => m.id));
}

export function DistClocksLabWidget({ config }: WidgetProps) {
  const initTopo: TopoId = config?.defaultTopology === "chain" || config?.defaultTopology === "diamond" ? config.defaultTopology : "conflict";
  const initialSpec = TOPOLOGIES.find((t) => t.id === initTopo) ?? TOPOLOGIES[1];
  const [topoId, setTopoId] = useState<TopoId>(initialSpec.id);
  const [delayed, setDelayed] = useState(false);
  const [pair, setPair] = useState<[string, string]>(initialSpec.defaultPair);

  const spec = TOPOLOGIES.find((t) => t.id === topoId) ?? TOPOLOGIES[1];
  const graph = delayed ? spec.delayed : spec.normal;
  const evMap = useMemo(() => new Map(graph.events.map((e) => [e.id, e])), [graph.events]);
  const clocks = useMemo(() => computeClocks(graph.events, graph.msgs), [graph.events, graph.msgs]);

  const id1 = evMap.has(pair[0]) ? pair[0] : graph.events[0].id;
  const id2 = evMap.has(pair[1]) ? pair[1] : graph.events[graph.events.length - 1].id;
  const c1 = clocks.get(id1)!;
  const c2 = clocks.get(id2)!;
  const rel = compareVec(c1.v, c2.v);

  const highlightMsgs = useMemo(() => {
    if (rel === "e1->e2") return causalMsgSet(id1, id2, graph.events, graph.msgs);
    if (rel === "e2->e1") return causalMsgSet(id2, id1, graph.events, graph.msgs);
    return new Set<string>();
  }, [rel, id1, id2, graph.events, graph.msgs]);

  const selectTopology = (id: TopoId) => {
    const next = TOPOLOGIES.find((t) => t.id === id) ?? TOPOLOGIES[0];
    setTopoId(id);
    setDelayed(false);
    setPair(next.defaultPair);
  };

  const pickEvent = (clicked: string) => {
    if (clicked !== id1 && clicked !== id2) setPair([id2, clicked]);
  };

  const lamportTrap = rel === "concurrent" && c1.l !== c2.l;
  const relTex = rel === "e1->e2" ? `${id1} \\to ${id2}` : rel === "e2->e1" ? `${id2} \\to ${id1}` : rel === "concurrent" ? `${id1} \\parallel ${id2}` : `${id1} = ${id2}`;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Message delivery topology">
        {TOPOLOGIES.map((t) => (
          <button key={t.id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={topoId === t.id} onClick={() => selectTopology(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="cw-row-between">
        <span className="cw-control-label">Click any two events to compare Lamport vs Vector causality</span>
        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={delayed} onClick={() => setDelayed((d) => !d)}>
            {spec.reorderLabel}
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => setPair(spec.defaultPair)}>
            Reset Pair
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 306" className="cw-svg" role="img" aria-label={`Space-time diagram for ${spec.label}`}>
          <text x={78} y={20} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)" }}>Lamport L(e) above · Vector [A,B,C] below</text>
          <text x={614} y={20} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)" }}>time →</text>

          {PROC_Y.map((y, idx) => (
            <g key={`proc-${idx}`}>
              <line x1={68} y1={y} x2={608} y2={y} stroke="var(--cw-axis)" strokeWidth={1.3} />
              <polygon points={`615,${y} 606,${y - 4} 606,${y + 4}`} fill="var(--cw-axis)" />
              <rect x={22} y={y - 14} width={34} height={28} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.2} />
              <text x={39} y={y + 4.5} textAnchor="middle" className="cw-svg-label" fontWeight={700} style={{ fill: "var(--foreground)" }}>{PROC_NAMES[idx]}</text>
            </g>
          ))}

          {graph.msgs.map((m) => {
            const u = evMap.get(m.from);
            const v = evMap.get(m.to);
            if (!u || !v) return null;
            const dx = v.x - u.x;
            const dy = PROC_Y[v.proc] - PROC_Y[u.proc];
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const sx = u.x + ux * (NODE_R + 3);
            const sy = PROC_Y[u.proc] + uy * (NODE_R + 3);
            const ex = v.x - ux * (NODE_R + 4);
            const ey = PROC_Y[v.proc] - uy * (NODE_R + 4);
            const bx = ex - ux * 8.5;
            const by = ey - uy * 8.5;
            const pts = `${ex.toFixed(1)},${ey.toFixed(1)} ${(bx - uy * 4.2).toFixed(1)},${(by + ux * 4.2).toFixed(1)} ${(bx + uy * 4.2).toFixed(1)},${(by - ux * 4.2).toFixed(1)}`;
            const onPath = highlightMsgs.has(m.id);
            const stroke = onPath ? "var(--cw-accent)" : "var(--cw-axis)";
            return (
              <g key={m.id}>
                <line x1={sx} y1={sy} x2={bx} y2={by} stroke={stroke} strokeWidth={onPath ? 2.6 : 1.5} strokeDasharray={m.id === "m1" && delayed ? "5 4" : undefined} />
                <polygon points={pts} fill={stroke} />
                <text x={(sx + ex) / 2} y={(sy + ey) / 2 - 4} textAnchor="middle" className="cw-svg-tick" stroke="var(--cw-stage-bg)" strokeWidth={4} paintOrder="stroke" style={{ fill: onPath ? "var(--cw-accent)" : "var(--muted-foreground)" }}>{m.id}</text>
              </g>
            );
          })}

          {graph.events.map((item) => {
            const y = PROC_Y[item.proc];
            const ck = clocks.get(item.id)!;
            const isFirst = item.id === id1;
            const isSecond = item.id === id2;
            const fill = isFirst ? "var(--cw-accent)" : isSecond ? "var(--cw-contrast)" : "var(--card)";
            const stroke = isFirst ? "var(--cw-accent)" : isSecond ? "var(--cw-contrast)" : "var(--foreground)";
            const textFill = isFirst || isSecond ? "var(--card)" : "var(--foreground)";
            return (
              <g
                key={item.id}
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                aria-label={`Event ${item.id}, Lamport ${ck.l}, Vector ${ck.v.join(",")}`}
                onClick={() => pickEvent(item.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickEvent(item.id); } }}
              >
                <circle cx={item.x} cy={y} r={22} fill="transparent" />
                {(isFirst || isSecond) && <circle cx={item.x} cy={y} r={NODE_R + 5} fill="none" stroke={stroke} strokeWidth={1.4} strokeDasharray="3 3" />}
                <circle cx={item.x} cy={y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth={isFirst || isSecond ? 2 : 1.4} />
                <text x={item.x} y={y + 4} textAnchor="middle" className="cw-svg-label" fontWeight={700} style={{ fill: textFill }}>{item.id}</text>
                <text x={item.x} y={y - 23} textAnchor="middle" className="cw-svg-tick" stroke="var(--cw-stage-bg)" strokeWidth={3.5} paintOrder="stroke" style={{ fill: isFirst ? "var(--cw-accent)" : isSecond ? "var(--cw-contrast)" : "var(--muted-foreground)" }}>L={ck.l}</text>
                <text x={item.x} y={y + 31} textAnchor="middle" className="cw-svg-tick" stroke="var(--cw-stage-bg)" strokeWidth={3.5} paintOrder="stroke" style={{ fill: isFirst ? "var(--cw-accent)" : isSecond ? "var(--cw-contrast)" : "var(--foreground)" }}>[{ck.v.join(",")}]</text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Selected pair</span>
          <span className="cw-metric-v"><span className="cw-accent">{id1}</span> vs <span className="cw-contrast">{id2}</span></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Vector clocks</span>
          <span className="cw-metric-v"><CourseMath tex={`[${c1.v.join(",")}]\\;\\text{vs}\\;[${c2.v.join(",")}]`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Exact causality</span>
          <span className={`cw-metric-v ${rel === "concurrent" ? "cw-contrast" : "cw-accent"}`}>
            <CourseMath tex={relTex} /> {rel === "concurrent" ? "(Concurrent)" : "(Causal)"}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Lamport scalar check</span>
          <span className={`cw-metric-v ${lamportTrap ? "cw-negative" : "cw-positive"}`}>
            {lamportTrap ? `Trap: L(${id1})=${c1.l} ${c1.l < c2.l ? "<" : ">"} L(${id2})=${c2.l}` : `L(${id1})=${c1.l}, L(${id2})=${c2.l}`}
          </span>
        </div>
      </div>

      <p className="cw-note">
        {rel === "concurrent"
          ? lamportTrap
            ? `Vector clocks expose ${id1} ∥ ${id2}: neither vector dominates component-wise, proving concurrency even though Lamport scalars falsely suggest ordering (${c1.l} vs ${c2.l}).`
            : `Both Lamport (${c1.l} = ${c2.l}) and Vector clocks agree ${id1} and ${id2} are concurrent with no causal chain between them.`
          : `Component-wise dominance holds across every process coordinate, confirming a real causal chain (${rel === "e1->e2" ? `${id1} → ${id2}` : `${id2} → ${id1}`}) highlighted on the diagram.`}
      </p>
    </div>
  );
}
