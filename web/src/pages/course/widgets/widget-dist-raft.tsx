import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type Role = "leader" | "follower" | "candidate";
interface LogEntry { idx: number; term: number; cmd: string; committed: boolean; }
interface RaftNode { id: string; side: "A" | "B"; x: number; y: number; alive: boolean; role: Role; term: number; log: LogEntry[]; }
interface RpcFlash { from: string; targets: string[]; ok: boolean; }

const CMDS = ["x=1", "y=4", "z=9", "k=2", "m=7", "n=5", "p=8", "q=3"];
const NODE_R = 23;
const TAP = { minHeight: 44 };

function makeInitialNodes(): RaftNode[] {
  const seed: LogEntry = { idx: 1, term: 1, cmd: CMDS[0], committed: true };
  return [
    { id: "S1", side: "A", x: 132, y: 66, alive: true, role: "follower", term: 1, log: [{ ...seed }] },
    { id: "S2", side: "A", x: 60, y: 152, alive: true, role: "follower", term: 1, log: [{ ...seed }] },
    { id: "S3", side: "A", x: 132, y: 238, alive: true, role: "follower", term: 1, log: [{ ...seed }] },
    { id: "S4", side: "B", x: 274, y: 100, alive: true, role: "leader", term: 1, log: [{ ...seed }] },
    { id: "S5", side: "B", x: 274, y: 204, alive: true, role: "follower", term: 1, log: [{ ...seed }] },
  ];
}

const cloneLog = (log: LogEntry[]): LogEntry[] => log.map((e) => ({ ...e }));
const logScore = (n: RaftNode): number => (n.log.length > 0 ? n.log[n.log.length - 1].term : 0) * 1000 + n.log.length;
const canReach = (a: RaftNode, b: RaftNode, part: boolean): boolean => !part || a.side === b.side;

export function DistRaftLabWidget(_props: WidgetProps) {
  const [nodes, setNodes] = useState<RaftNode[]>(() => makeInitialNodes());
  const [partitioned, setPartitioned] = useState(false);
  const [cmdSeq, setCmdSeq] = useState(1);
  const [flash, setFlash] = useState<RpcFlash | null>(null);
  const [note, setNote] = useState(
    "S4 leads Term 1 across all 5 nodes. Isolate {S4, S5} with 3-vs-2 Partition, then Append Write or Trigger Election.",
  );

  const toggleNode = (id: string) => {
    setFlash(null);
    setNodes((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, alive: !n.alive, role: "follower" as Role } : n));
      const target = next.find((n) => n.id === id)!;
      setNote(
        target.alive
          ? `${id} revived as Follower (Term ${target.term}). Its log will catch up on the next AppendEntries.`
          : `${id} crashed. Click Trigger Election if no leader remains in a ≥ 3 majority.`,
      );
      return next;
    });
  };

  const healPartition = () => {
    setPartitioned(false);
    setNodes((prev) => {
      const alive = prev.filter((n) => n.alive);
      const winner = alive.filter((n) => n.role === "leader").sort((a, b) => b.term - a.term || logScore(b) - logScore(a))[0];
      if (!winner) {
        const maxT = alive.reduce((m, n) => Math.max(m, n.term), 1);
        setFlash(null);
        setNote("Partition healed — no active leader yet. Click Trigger Election to elect a majority leader.");
        return prev.map((n) => (n.alive ? { ...n, term: maxT, role: "follower" } : n));
      }
      const next = prev.map((n) =>
        !n.alive || n.id === winner.id ? n : { ...n, term: winner.term, role: "follower" as Role, log: cloneLog(winner.log) },
      );
      setFlash({ from: winner.id, targets: next.filter((n) => n.alive && n.id !== winner.id).map((n) => n.id), ok: true });
      setNote(
        `Partition healed: ${winner.id} (Term ${winner.term}) replicated its log to all ${alive.length} alive nodes; stale leaders stepped down and dropped uncommitted entries.`,
      );
      return next;
    });
  };

  const togglePartition = () => {
    if (partitioned) { healPartition(); return; }
    setPartitioned(true);
    setFlash(null);
    const aliveA = nodes.filter((n) => n.side === "A" && n.alive).length;
    const aliveB = nodes.filter((n) => n.side === "B" && n.alive).length;
    setNote(
      `3-vs-2 Partition active: {S1,S2,S3} has ${aliveA}/5 alive (quorum ${aliveA >= 3 ? "met" : "lost"}) while {S4,S5} has ${aliveB}/5 alive (minority — cannot commit).`,
    );
  };

  const triggerElection = () => {
    const groups = partitioned ? [nodes.filter((n) => n.side === "A"), nodes.filter((n) => n.side === "B")] : [nodes];
    const aliveGroups = groups.map((g) => g.filter((n) => n.alive)).filter((g) => g.length > 0);
    if (aliveGroups.length === 0) {
      setFlash(null);
      setNote("All 5 nodes are crashed. Click at least 3 nodes to revive a majority quorum.");
      return;
    }
    const noLeader = aliveGroups.filter((g) => !g.some((n) => n.role === "leader")).sort((a, b) => b.length - a.length);
    const chosen = noLeader[0] ?? aliveGroups.sort((a, b) => b.length - a.length)[0];
    const nonLeaders = chosen.filter((n) => n.role !== "leader");
    const cand = [...(nonLeaders.length > 0 ? nonLeaders : chosen)].sort((a, b) => logScore(b) - logScore(a) || a.id.localeCompare(b.id))[0];
    const newTerm = chosen.reduce((m, n) => Math.max(m, n.term), 0) + 1;
    const votes = chosen.length;
    const ids = new Set(chosen.map((n) => n.id));
    const won = votes >= 3;

    setNodes((prev) =>
      prev.map((n) => {
        if (!ids.has(n.id)) return n;
        if (n.id === cand.id) return { ...n, term: newTerm, role: won ? "leader" : "candidate" };
        return { ...n, term: newTerm, role: "follower", log: won ? cloneLog(cand.log) : n.log };
      }),
    );
    setFlash({ from: cand.id, targets: chosen.filter((n) => n.id !== cand.id).map((n) => n.id), ok: won });
    setNote(
      won
        ? `${cand.id} won Term ${newTerm} with ${votes}/5 votes (≥ quorum 3) and synced followers. Single safe leader established.`
        : `Election stalled: ${cand.id} received only ${votes}/5 votes in Term ${newTerm} (< quorum 3). Split-brain prevented!`,
    );
  };

  const appendWrite = () => {
    const aliveLeaders = nodes.filter((n) => n.alive && n.role === "leader");
    if (aliveLeaders.length === 0) {
      setFlash(null);
      setNote("Write rejected: no active leader. Click Trigger Election (needs ≥ 3 alive nodes).");
      return;
    }
    const leader = [...aliveLeaders].sort((a, b) => {
      const ra = nodes.filter((x) => x.alive && canReach(a, x, partitioned)).length;
      const rb = nodes.filter((x) => x.alive && canReach(b, x, partitioned)).length;
      return rb - ra || b.term - a.term;
    })[0];
    const peers = nodes.filter((n) => n.alive && canReach(leader, n, partitioned));
    const peerIds = new Set(peers.map((p) => p.id));
    const committed = peers.length >= 3;
    const cmd = CMDS[cmdSeq % CMDS.length];
    const baseLog = cloneLog(leader.log);
    baseLog.push({ idx: leader.log.length + 1, term: leader.term, cmd, committed });
    if (committed) for (const entry of baseLog) entry.committed = true;

    setCmdSeq((s) => s + 1);
    setNodes((prev) => prev.map((n) => (peerIds.has(n.id) ? { ...n, term: leader.term, log: cloneLog(baseLog) } : n)));
    setFlash({ from: leader.id, targets: peers.filter((p) => p.id !== leader.id).map((p) => p.id), ok: committed });
    setNote(
      committed
        ? `${leader.id} (Term ${leader.term}) replicated '${cmd}' to ${peers.length}/5 nodes (≥ quorum 3) — entry COMMITTED.`
        : `Minority stall on ${leader.id} (Term ${leader.term}): '${cmd}' reached only ${peers.length}/5 nodes (< quorum 3) — stays UNCOMMITTED!`,
    );
  };

  const resetCluster = () => {
    setNodes(makeInitialNodes());
    setPartitioned(false);
    setCmdSeq(1);
    setFlash(null);
    setNote("Cluster reset to Term 1 with S4 as Leader and 5/5 healthy nodes.");
  };

  const maxTerm = nodes.reduce((m, n) => Math.max(m, n.term), 1);
  const committedCount = nodes.reduce((m, n) => Math.max(m, n.log.filter((e) => e.committed).length), 0);
  const aliveCount = nodes.filter((n) => n.alive).length;
  const quorumLeader = nodes.find(
    (l) => l.alive && l.role === "leader" && nodes.filter((x) => x.alive && canReach(l, x, partitioned)).length >= 3,
  );
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  return (
    <div className="cw-body">
      <div className="cw-row" role="group" aria-label="Raft cluster actions">
        <button type="button" className="cw-btn" style={TAP} onClick={triggerElection}>Trigger Election</button>
        <button type="button" className="cw-btn" style={TAP} onClick={appendWrite}>Append Client Write</button>
        <button type="button" className="cw-btn" style={TAP} aria-pressed={partitioned} onClick={togglePartition}>
          {partitioned ? "Heal Partition" : "3-vs-2 Partition"}
        </button>
        <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset Raft cluster" onClick={resetCluster}>
          <RotateCcw size={14} aria-hidden />
        </button>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 294" className="cw-svg" role="img" aria-label="5-node Raft cluster topology and replicated logs">
          {nodes.map((a, i) =>
            nodes.slice(i + 1).map((b) => {
              if (!canReach(a, b, partitioned)) return null;
              const isFlash = flash !== null && ((flash.from === a.id && flash.targets.includes(b.id)) || (flash.from === b.id && flash.targets.includes(a.id)));
              const stroke = isFlash ? (flash.ok ? "var(--cw-accent)" : "var(--cw-contrast)") : "var(--cw-grid)";
              return (
                <line key={`${a.id}-${b.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={isFlash ? 2.4 : 1.2} strokeDasharray={!a.alive || !b.alive ? "3 4" : undefined} />
              );
            }),
          )}

          {partitioned ? (
            <g>
              <line x1={204} y1={24} x2={204} y2={266} stroke="var(--cw-negative)" strokeWidth={2} strokeDasharray="6 5" />
              <text x={204} y={16} textAnchor="middle" className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--cw-negative)" }}>PARTITION (3 vs 2)</text>
            </g>
          ) : (
            <text x={168} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)" }}>Click any node to kill or revive</text>
          )}

          {nodes.map((n) => {
            const isLeader = n.alive && n.role === "leader";
            const isCand = n.alive && n.role === "candidate";
            const fill = !n.alive ? "var(--cw-stage-bg)" : isLeader ? "var(--cw-accent)" : isCand ? "color-mix(in oklab, var(--cw-contrast) 22%, var(--card))" : "var(--card)";
            const stroke = !n.alive ? "var(--cw-negative)" : isLeader ? "var(--cw-accent)" : isCand ? "var(--cw-contrast)" : "var(--foreground)";
            const mainText = !n.alive ? "var(--cw-negative)" : isLeader ? "var(--card)" : "var(--foreground)";
            const subText = !n.alive ? "var(--cw-negative)" : isLeader ? "var(--card)" : isCand ? "var(--cw-contrast)" : "var(--muted-foreground)";
            const roleTag = !n.alive ? "DOWN" : n.role === "leader" ? "LDR" : n.role === "candidate" ? "CND" : "FLW";
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                aria-label={`Server ${n.id}, ${n.alive ? `${n.role}, Term ${n.term}` : "crashed"}. Click to toggle`}
                onClick={() => toggleNode(n.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleNode(n.id); } }}
              >
                <circle cx={n.x} cy={n.y} r={NODE_R + 4} fill="transparent" />
                {isLeader && <circle cx={n.x} cy={n.y} r={NODE_R + 4} fill="none" stroke="var(--cw-accent)" strokeWidth={1.3} strokeDasharray="3 3" />}
                <circle cx={n.x} cy={n.y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth={isLeader || isCand ? 2.2 : 1.5} strokeDasharray={!n.alive ? "4 3" : undefined} />
                <text x={n.x} y={n.y - 2} textAnchor="middle" className="cw-svg-label" fontWeight={700} style={{ fill: mainText }}>{n.id}</text>
                <text x={n.x} y={n.y + 12} textAnchor="middle" className="cw-svg-tag" style={{ fill: subText, fontSize: 10 }}>{n.alive ? `T${n.term}·${roleTag}` : roleTag}</text>
              </g>
            );
          })}

          {flash && nodeById.has(flash.from) && (
            <text x={168} y={282} textAnchor="middle" className="cw-svg-tag" style={{ fill: flash.ok ? "var(--cw-accent)" : "var(--cw-contrast)" }}>
              Last RPC: {flash.from} → {flash.targets.length > 0 ? flash.targets.join(", ") : "isolated"} ({flash.targets.length + 1}/5)
            </text>
          )}

          <line x1={336} y1={16} x2={336} y2={280} stroke="var(--cw-hairline)" strokeWidth={1} />
          <text x={352} y={20} className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--foreground)" }}>Replicated Logs</text>
          <text x={352} y={35} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Solid: Committed · Dashed: Uncommitted</text>

          {nodes.map((n, rowIdx) => {
            const y = 46 + rowIdx * 45;
            return (
              <g key={`log-${n.id}`}>
                <text x={352} y={y + 18} className="cw-svg-label" fontWeight={600} style={{ fill: n.alive ? "var(--foreground)" : "var(--cw-negative)" }}>{n.id}</text>
                {n.log.slice(-5).map((entry, slotIdx) => {
                  const bx = 382 + slotIdx * 49;
                  const fill = !n.alive ? "var(--cw-stage-bg)" : entry.committed ? "color-mix(in oklab, var(--cw-accent) 18%, var(--card))" : "color-mix(in oklab, var(--cw-contrast) 14%, var(--card))";
                  const stroke = !n.alive ? "var(--cw-axis)" : entry.committed ? "var(--cw-accent)" : "var(--cw-contrast)";
                  return (
                    <g key={`${n.id}-${entry.idx}`}>
                      <rect x={bx} y={y} width={44} height={29} rx={3} fill={fill} stroke={stroke} strokeWidth={1.3} strokeDasharray={entry.committed ? undefined : "3 2"} />
                      <text x={bx + 22} y={y + 12} textAnchor="middle" className="cw-svg-tick" style={{ fill: entry.committed ? "var(--cw-accent)" : "var(--cw-contrast)", fontSize: 10 }}>{entry.idx}:T{entry.term}</text>
                      <text x={bx + 22} y={y + 24} textAnchor="middle" className="cw-svg-tick" style={{ fill: n.alive ? "var(--foreground)" : "var(--muted-foreground)", fontSize: 11 }}>{entry.cmd}</text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          <text x={352} y={282} className="cw-svg-tag" style={{ fill: quorumLeader ? "var(--cw-positive)" : "var(--cw-contrast)" }}>
            {quorumLeader
              ? `Quorum Leader: ${quorumLeader.id} (Term ${quorumLeader.term}) · Split-brain safe`
              : "No majority leader — writes cannot commit until ≥ 3 nodes elect"}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric"><span className="cw-metric-k">Cluster term</span><span className="cw-metric-v cw-accent">Term {maxTerm}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Quorum invariant</span><span className="cw-metric-v"><CourseMath tex="\lfloor 5/2 \rfloor + 1 = 3" /> ({aliveCount}/5 up)</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Committed entries</span><span className="cw-metric-v cw-positive">{committedCount}</span></div>
        <div className="cw-metric"><span className="cw-metric-k">Split-brain commits</span><span className="cw-metric-v cw-positive">0 (Impossible)</span></div>
      </div>
      <p className="cw-note">{note}</p>
    </div>
  );
}
