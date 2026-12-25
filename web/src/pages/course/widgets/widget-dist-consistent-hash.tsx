import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

interface RingKey {
  h: number;
  deg: number;
}

interface VNode {
  server: number;
  vIdx: number;
  deg: number;
}

const TOTAL_KEYS = 360;
const RING_CX = 156;
const RING_CY = 148;
const RING_R = 98;
const KEY_R = 80;
const TAP = { minHeight: 44 };

function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

const KEYS: RingKey[] = Array.from({ length: TOTAL_KEYS }, (_, i) => {
  const h = hash32(`cache-key:${i}:shard`);
  return { h, deg: (h / 4294967296) * 360 };
});

function buildRing(n: number, vnodesPerSrv: number): VNode[] {
  const list: VNode[] = [];
  for (let s = 0; s < n; s++) {
    for (let v = 0; v < vnodesPerSrv; v++) {
      const h = hash32(`cache-srv-${s + 1}-v${v}`);
      list.push({ server: s, vIdx: v, deg: (h / 4294967296) * 360 });
    }
  }
  list.sort((a, b) => a.deg - b.deg || a.server - b.server);
  return list;
}

function ownerOnRing(deg: number, ring: VNode[]): number {
  let lo = 0;
  let hi = ring.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ring[mid].deg < deg) lo = mid + 1;
    else hi = mid;
  }
  return ring[lo < ring.length ? lo : 0].server;
}

function polar(deg: number, r: number): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: RING_CX + r * Math.cos(rad), y: RING_CY + r * Math.sin(rad) };
}

export function DistConsistentHashLabWidget({ config }: WidgetProps) {
  const initN = typeof config?.defaultServers === "number" ? clamp(Math.round(config.defaultServers), 3, 8) : 5;
  const initV = typeof config?.defaultVnodes === "number" ? clamp(Math.round(config.defaultVnodes), 1, 16) : 4;

  const [servers, setServers] = useState(initN);
  const [prevServers, setPrevServers] = useState(initN > 3 ? initN - 1 : initN + 1);
  const [vnodes, setVnodes] = useState(initV);
  const [focusSrv, setFocusSrv] = useState<number>(initN - 1);

  const changeServers = (nextRaw: number) => {
    const next = clamp(Math.round(nextRaw), 3, 8);
    if (next === servers) return;
    setPrevServers(servers);
    setServers(next);
    setFocusSrv(next - 1);
  };

  const sim = useMemo(() => {
    const curRing = buildRing(servers, vnodes);
    const oldRing = buildRing(prevServers, vnodes);
    const counts = new Array<number>(servers).fill(0);
    const movedMask: boolean[] = new Array<boolean>(TOTAL_KEYS).fill(false);
    let ringMoved = 0;
    let modMoved = 0;

    for (let i = 0; i < TOTAL_KEYS; i++) {
      const k = KEYS[i];
      const curOwner = ownerOnRing(k.deg, curRing);
      const oldOwner = ownerOnRing(k.deg, oldRing);
      counts[curOwner] += 1;
      if (curOwner !== oldOwner) {
        ringMoved += 1;
        movedMask[i] = true;
      }
      if (k.h % servers !== k.h % prevServers) {
        modMoved += 1;
      }
    }

    const mean = TOTAL_KEYS / servers;
    const variance = counts.reduce((acc, c) => acc + (c - mean) ** 2, 0) / servers;
    const stdDev = Math.sqrt(variance);
    const relStdPct = (stdDev / mean) * 100;
    const shares = counts.map((c) => (c / TOTAL_KEYS) * 100);
    return {
      curRing,
      counts,
      shares,
      movedMask,
      ringMovedPct: (ringMoved / TOTAL_KEYS) * 100,
      modMovedPct: (modMoved / TOTAL_KEYS) * 100,
      idealMovePct: 100 / Math.max(servers, prevServers),
      stdDev,
      relStdPct,
    };
  }, [servers, prevServers, vnodes]);

  const activeSrv = clamp(focusSrv, 0, servers - 1);
  const idealShare = 100 / servers;
  const maxBarShare = Math.max(40, ...sim.shares);
  const barX = 368;
  const barW = 204;
  const rowStep = Math.min(21, 146 / servers);
  const barH = Math.max(10, rowStep - 6);
  const idealX = barX + (idealShare / maxBarShare) * barW;
  const transitionTag = servers > prevServers ? `Add S${servers}` : `Drop S${prevServers}`;

  return (
    <div className="cw-body">
      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Physical servers <CourseMath tex="N" /></span>
            <span className="cw-control-val cw-accent">{servers} nodes ({prevServers} → {servers})</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={3} max={8} step={1} value={servers} aria-label="Number of physical servers N" onChange={(e) => changeServers(Number(e.target.value))} />
          <div className="cw-row">
            <button type="button" className="cw-btn" style={TAP} disabled={servers <= 3} onClick={() => changeServers(servers - 1)}>
              − Remove Server
            </button>
            <button type="button" className="cw-btn" style={TAP} disabled={servers >= 8} onClick={() => changeServers(servers + 1)}>
              + Add Server
            </button>
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Virtual nodes / server <CourseMath tex="V" /></span>
            <span className="cw-control-val">{vnodes} vnodes ({servers * vnodes} total)</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={1} max={16} step={1} value={vnodes} aria-label="Virtual nodes per server V" onChange={(e) => setVnodes(Number(e.target.value))} />
          <div className="cw-row">
            {[1, 4, 8, 16].map((presetV) => (
              <button key={presetV} type="button" className="cw-btn cw-btn-compact" style={TAP} aria-pressed={vnodes === presetV} onClick={() => setVnodes(presetV)}>
                V={presetV}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 296" className="cw-svg" role="img" aria-label={`Consistent hashing ring with ${servers} servers and ${vnodes} virtual nodes each`}>
          {/* Left: 0..360 degree Consistent Hash Ring */}
          <circle cx={RING_CX} cy={RING_CY} r={RING_R} fill="none" stroke="var(--cw-axis)" strokeWidth={1.5} />
          <circle cx={RING_CX} cy={RING_CY} r={KEY_R} fill="none" stroke="var(--cw-grid)" strokeWidth={1} strokeDasharray="2 3" />

          {[0, 90, 180, 270].map((deg) => {
            const inner = polar(deg, RING_R - 4);
            const outer = polar(deg, RING_R + 5);
            const lbl = polar(deg, RING_R + 18);
            return (
              <g key={`deg-${deg}`}>
                <line x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="var(--cw-axis)" strokeWidth={1.2} />
                <text x={lbl.x} y={lbl.y + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
                  {deg}°
                </text>
              </g>
            );
          })}

          {/* Sampled keys (120 of 360) showing exact remapped keys in contrast color */}
          {KEYS.map((k, idx) => {
            if (idx % 3 !== 0) return null;
            const pt = polar(k.deg, KEY_R);
            const moved = sim.movedMask[idx];
            return (
              <circle
                key={`k-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={moved ? 2.9 : 1.7}
                fill={moved ? "var(--cw-contrast)" : "var(--cw-axis)"}
                opacity={moved ? 1 : 0.42}
              />
            );
          })}

          {/* Virtual nodes painted opaque above the ring track */}
          {sim.curRing.map((vn) => {
            const pt = polar(vn.deg, RING_R);
            const isFocus = vn.server === activeSrv;
            const r = isFocus ? (vnodes > 8 ? 4.8 : 6.2) : vnodes > 8 ? 3.2 : 4.2;
            return (
              <circle
                key={`vn-${vn.server}-${vn.vIdx}`}
                cx={pt.x}
                cy={pt.y}
                r={r}
                fill={isFocus ? "var(--cw-accent)" : "var(--card)"}
                stroke={isFocus ? "var(--card)" : "var(--foreground)"}
                strokeWidth={isFocus ? 1.3 : 1.4}
              />
            );
          })}

          <text x={RING_CX} y={RING_CY - 12} textAnchor="middle" className="cw-svg-label" fontWeight={700} style={{ fill: "var(--foreground)", fontSize: 14 }}>
            N = {servers} · V = {vnodes}
          </text>
          <text x={RING_CX} y={RING_CY + 6} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)" }}>
            {servers * vnodes} ring points
          </text>
          <text x={RING_CX} y={RING_CY + 24} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 11 }}>
            {transitionTag}: {sim.ringMovedPct.toFixed(1)}% moved
          </text>

          <circle cx={42} cy={281} r={4.5} fill="var(--cw-accent)" />
          <text x={52} y={285} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
            S{activeSrv + 1} vnodes
          </text>
          <circle cx={148} cy={281} r={3.5} fill="var(--cw-contrast)" />
          <text x={158} y={285} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
            Remapped keys
          </text>

          {/* Right Panel: Remapping Comparison + Per-Server Load */}
          <line x1={314} y1={16} x2={314} y2={284} stroke="var(--cw-hairline)" strokeWidth={1} />

          <text x={332} y={24} className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--foreground)" }}>
            Keys Remapped ({prevServers} → {servers} servers)
          </text>

          <text x={332} y={46} className="cw-svg-tag" style={{ fill: "var(--cw-accent)" }}>Consistent Ring</text>
          <text x={622} y={46} textAnchor="end" className="cw-svg-tick" fontWeight={600} style={{ fill: "var(--cw-accent)" }}>
            {sim.ringMovedPct.toFixed(1)}%
          </text>
          <rect x={332} y={52} width={290} height={11} rx={0} fill="var(--cw-grid)" />
          <rect x={332} y={52} width={(sim.ringMovedPct / 100) * 290} height={11} rx={0} fill="var(--cw-accent)" />

          <text x={332} y={81} className="cw-svg-tag" style={{ fill: "var(--cw-negative)" }}>Naive hash(k) mod N</text>
          <text x={622} y={81} textAnchor="end" className="cw-svg-tick" fontWeight={600} style={{ fill: "var(--cw-negative)" }}>
            {sim.modMovedPct.toFixed(1)}%
          </text>
          <rect x={332} y={87} width={290} height={11} rx={0} fill="var(--cw-grid)" />
          <rect x={332} y={87} width={(sim.modMovedPct / 100) * 290} height={11} rx={0} fill="var(--cw-negative)" />

          <line x1={332} y1={110} x2={622} y2={110} stroke="var(--cw-hairline)" strokeWidth={1} />

          <text x={332} y={128} className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--foreground)" }}>
            Shard Load (click to highlight)
          </text>
          <text x={622} y={128} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 11 }}>
            Ideal: {idealShare.toFixed(1)}%
          </text>

          {sim.shares.map((share, s) => {
            const y = 138 + s * rowStep;
            const isFocus = s === activeSrv;
            const w = clamp((share / maxBarShare) * barW, 2, barW);
            return (
              <g
                key={`bar-${s}`}
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                aria-label={`Highlight server S${s + 1} with ${share.toFixed(1)} percent of keys`}
                onClick={() => setFocusSrv(s)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocusSrv(s); } }}
              >
                <rect x={330} y={y - 2} width={294} height={rowStep} fill="transparent" />
                <text x={332} y={y + barH - 1} className="cw-svg-tick" fontWeight={isFocus ? 700 : 400} style={{ fill: isFocus ? "var(--cw-accent)" : "var(--foreground)", fontSize: 11 }}>
                  S{s + 1}
                </text>
                <rect x={barX} y={y} width={barW} height={barH} rx={0} fill="var(--cw-grid)" />
                <rect x={barX} y={y} width={w} height={barH} rx={0} fill={isFocus ? "var(--cw-accent)" : "var(--cw-axis)"} opacity={isFocus ? 0.92 : 0.65} />
                <text x={622} y={y + barH - 1} textAnchor="end" className="cw-svg-tick" style={{ fill: isFocus ? "var(--cw-accent)" : "var(--muted-foreground)", fontSize: 11 }}>
                  {share.toFixed(1)}%
                </text>
              </g>
            );
          })}

          <line x1={idealX} y1={134} x2={idealX} y2={138 + servers * rowStep} stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="3 3" />
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Consistent ring moved</span>
          <span className="cw-metric-v cw-accent">{sim.ringMovedPct.toFixed(1)}% (ideal ≈ {sim.idealMovePct.toFixed(1)}%)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Naive <CourseMath tex="\text{hash} \bmod N" /> moved</span>
          <span className="cw-metric-v cw-negative">{sim.modMovedPct.toFixed(1)}%</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Load std. dev. (<CourseMath tex="\sigma/\mu" />)</span>
          <span className={`cw-metric-v ${sim.relStdPct < 20 ? "cw-positive" : sim.relStdPct < 38 ? "cw-contrast" : "cw-negative"}`}>
            ±{sim.relStdPct.toFixed(1)}% ({sim.stdDev.toFixed(1)} keys)
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Keys saved vs modulo</span>
          <span className="cw-metric-v cw-positive">{Math.max(0, sim.modMovedPct - sim.ringMovedPct).toFixed(1)}% avoided</span>
        </div>
      </div>

      <p className="cw-note">
        Scaling from {prevServers} to {servers} servers remaps only {sim.ringMovedPct.toFixed(1)}% of keys on the consistent ring versus {sim.modMovedPct.toFixed(1)}% under naive modulo hashing. Increasing virtual nodes <CourseMath tex="V" /> shrinks load imbalance roughly as <CourseMath tex="1/\sqrt{V}" />.
      </p>
    </div>
  );
}
