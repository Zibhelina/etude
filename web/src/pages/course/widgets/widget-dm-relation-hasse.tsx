import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type ViewTab = "diagram" | "matrix";
type Mat5 = boolean[][];

const TAP = { minHeight: 44 };
const N = 5;
const NODES = [0, 1, 2, 3, 4] as const;
const LABELS = ["1", "2", "3", "4", "5"] as const;
const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, var(--card))`;
const makeMat = (fn: (i: number, j: number) => boolean): Mat5 => NODES.map((i) => NODES.map((j) => fn(i, j)));

const PRESETS: ReadonlyArray<{ id: string; label: string; build: () => Mat5 }> = [
  { id: "div", label: "Divisibility", build: () => makeMat((i, j) => (j + 1) % (i + 1) === 0) },
  { id: "mod2", label: "Mod 2 Equiv", build: () => makeMat((i, j) => (i + 1) % 2 === (j + 1) % 2) },
  { id: "chain", label: "Chain (≤)", build: () => makeMat((i, j) => i <= j) },
  { id: "broken", label: "Broken Trans.", build: () => makeMat((i, j) => i === j || (i === 0 && j === 1) || (i === 1 && j === 2)) },
  { id: "clear", label: "Clear", build: () => makeMat(() => false) },
];

const PENTAGON = NODES.map((i) => {
  const ang = -Math.PI / 2 + (i * 2 * Math.PI) / N;
  return { x: 158 + Math.cos(ang) * 76, y: 148 + Math.sin(ang) * 76, lx: 158 + Math.cos(ang) * 96, ly: 148 + Math.sin(ang) * 96 };
});

function analyzeRelation(mat: Mat5) {
  let reflFail: string | null = null;
  let symFail: string | null = null;
  let antiFail: string | null = null;
  let transFail: string | null = null;
  let [edgeCount, loopCount, strictCount] = [0, 0, 0];

  for (let i = 0; i < N; i++) {
    if (!mat[i][i] && !reflFail) reflFail = `(${i + 1},${i + 1}) ∉ R`;
    for (let j = 0; j < N; j++) {
      if (mat[i][j]) {
        edgeCount++;
        if (i === j) loopCount++;
        else strictCount++;
        if (!mat[j][i] && !symFail) symFail = `(${i + 1},${j + 1}) ∈ R, (${j + 1},${i + 1}) ∉ R`;
        if (i < j && mat[j][i] && !antiFail) antiFail = `(${i + 1},${j + 1}) & (${j + 1},${i + 1}) both in R`;
        for (let k = 0; k < N && !transFail; k++) {
          if (mat[j][k] && !mat[i][k]) transFail = `(${i + 1},${j + 1}),(${j + 1},${k + 1}) ∈ R, (${i + 1},${k + 1}) ∉ R`;
        }
      }
    }
  }

  const [reflexive, symmetric, antisymmetric, transitive] = [!reflFail, !symFail, !antiFail, !transFail];
  const isPoset = reflexive && antisymmetric && transitive;
  const isEquiv = reflexive && symmetric && transitive;

  const coverEdges: Array<[number, number]> = [];
  const levels = [0, 0, 0, 0, 0];
  const minimals: number[] = [];
  const maximals: number[] = [];
  if (isPoset) {
    for (let pass = 0; pass < N; pass++) {
      for (let u = 0; u < N; u++) {
        for (let v = 0; v < N; v++) if (u !== v && mat[u][v]) levels[v] = Math.max(levels[v], levels[u] + 1);
      }
    }
    for (let u = 0; u < N; u++) {
      if (!NODES.some((w) => w !== u && mat[w][u])) minimals.push(u);
      if (!NODES.some((w) => w !== u && mat[u][w])) maximals.push(u);
      for (let v = 0; v < N; v++) {
        if (u !== v && mat[u][v] && !NODES.some((k) => k !== u && k !== v && mat[u][k] && mat[k][v])) coverEdges.push([u, v]);
      }
    }
  }

  const maxLevel = Math.max(...levels, 0);
  const hasseCoords = NODES.map(() => ({ x: 480, y: 148 }));
  if (isPoset) {
    for (let lv = 0; lv <= maxLevel; lv++) {
      const group = NODES.filter((i) => levels[i] === lv);
      const y = maxLevel === 0 ? 150 : 218 - (lv / maxLevel) * 144;
      group.forEach((nodeIdx, gi) => {
        hasseCoords[nodeIdx] = { x: group.length === 1 ? 480 : 374 + (gi / (group.length - 1)) * 212, y };
      });
    }
  }

  const classes: number[][] = [];
  if (isEquiv) {
    const seen = new Set<number>();
    for (let i = 0; i < N; i++) {
      if (seen.has(i)) continue;
      const cls = NODES.filter((j) => mat[i][j]);
      cls.forEach((j) => seen.add(j));
      classes.push(cls);
    }
  }

  return {
    reflexive, symmetric, antisymmetric, transitive, reflFail, symFail, antiFail, transFail,
    isPoset, isEquiv, edgeCount, loopCount, strippedTrans: isPoset ? strictCount - coverEdges.length : 0,
    coverEdges, hasseCoords, maxLevel, minimals, maximals, classes,
  };
}

export function DmRelationHasseLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<ViewTab>(config?.defaultTab === "matrix" ? "matrix" : "diagram");
  const [mat, setMat] = useState<Mat5>(() => makeMat((i, j) => (j + 1) % (i + 1) === 0));
  const [pickFrom, setPickFrom] = useState<number | null>(null);
  const [bothMode, setBothMode] = useState<"hasse" | "partition">("hasse");

  const toggleEdge = (u: number, v: number) =>
    setMat((prev) => prev.map((row, r) => (r === u ? row.map((val, c) => (c === v ? !val : val)) : row)));

  const handleNodeTap = (idx: number) => {
    if (pickFrom === null) setPickFrom(idx);
    else { toggleEdge(pickFrom, idx); setPickFrom(null); }
  };

  const applyReflexive = () => setMat((prev) => prev.map((row, r) => row.map((v, c) => (r === c ? true : v))));
  const applyTransitive = () => {
    setMat((prev) => {
      const next = prev.map((r) => [...r]);
      for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (next[i][k] && next[k][j]) next[i][j] = true;
      return next;
    });
  };

  const a = useMemo(() => analyzeRelation(mat), [mat]);
  const showRight = a.isPoset && a.isEquiv ? bothMode : a.isPoset ? "hasse" : a.isEquiv ? "partition" : "diag";
  const hasseR = a.maxLevel >= 4 ? 13 : 15;
  const propsList = [
    { name: "Reflexive", ok: a.reflexive, fail: a.reflFail },
    { name: "Symmetric", ok: a.symmetric, fail: a.symFail },
    { name: "Antisym.", ok: a.antisymmetric, fail: a.antiFail },
    { name: "Transitive", ok: a.transitive, fail: a.transFail },
  ];

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Relation editor mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "diagram"} onClick={() => setTab("diagram")}>Graph &amp; Hasse</button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "matrix"} onClick={() => setTab("matrix")}>5×5 Matrix</button>
        </div>
        <div className="cw-row">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className="cw-btn" style={TAP} onClick={() => { setMat(p.build()); setPickFrom(null); }}>{p.label}</button>
          ))}
        </div>
      </div>

      <div className="cw-row-between">
        <div className="cw-row">
          {propsList.map((pr) => {
            const col = pr.ok ? "var(--cw-positive)" : "var(--cw-negative)";
            return (
              <span key={pr.name} style={{ fontSize: 12, fontWeight: 600, padding: "4px 9px", borderRadius: 999, border: `1px solid ${col}`, color: col, background: mix(col, 10) }}>
                {pr.ok ? "✓" : "✕"} {pr.name}
              </span>
            );
          })}
        </div>
        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} disabled={a.reflexive} onClick={applyReflexive}>+Refl.</button>
          <button type="button" className="cw-btn" style={TAP} disabled={a.transitive} onClick={applyTransitive}>+Trans.</button>
          {a.isPoset && a.isEquiv && (
            <button type="button" className="cw-btn" style={TAP} onClick={() => setBothMode((m) => (m === "hasse" ? "partition" : "hasse"))}>
              View: {bothMode === "hasse" ? "Hasse" : "Partition"}
            </button>
          )}
        </div>
      </div>

      {tab === "matrix" && (
        <div role="group" aria-label="5 by 5 relation adjacency matrix" style={{ display: "grid", gridTemplateColumns: "40px repeat(5, minmax(44px, 1fr))", gap: 5, alignItems: "center" }}>
          <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", textAlign: "center", fontWeight: 600 }}>u→v</div>
          {LABELS.map((lb) => <div key={`mh-${lb}`} style={{ fontSize: 12, textAlign: "center", color: "var(--muted-foreground)", fontWeight: 600 }}>{lb}</div>)}
          {NODES.map((u) => (
            <div key={`mr-${u}`} style={{ display: "contents" }}>
              <div style={{ fontSize: 12, textAlign: "center", color: "var(--muted-foreground)", fontWeight: 600 }}>{LABELS[u]}</div>
              {NODES.map((v) => {
                const on = mat[u][v];
                const tone = u === v ? "var(--cw-contrast)" : "var(--cw-accent)";
                return (
                  <button
                    key={`mc-${u}-${v}`}
                    type="button"
                    aria-pressed={on}
                    aria-label={`Edge ${u + 1} to ${v + 1}: ${on ? "present" : "absent"}`}
                    onClick={() => toggleEdge(u, v)}
                    style={{ ...TAP, borderRadius: 7, border: `1.5px solid ${on ? tone : "var(--border)"}`, background: on ? mix(tone, 18) : "var(--card)", color: on ? tone : "var(--muted-foreground)", fontWeight: on ? 700 : 500, fontSize: 13, cursor: "pointer" }}
                  >
                    {on ? "1" : "·"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className="cw-stage">
        <svg viewBox="0 0 640 264" className="cw-svg" role="img" aria-label="5-node directed relation graph beside auto-computed Hasse diagram or equivalence partition">
          <defs>
            <marker id="dm-rel-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--cw-accent)" />
            </marker>
          </defs>

          <text x={158} y={22} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>Directed Graph on {"{1, 2, 3, 4, 5}"}</text>
          <text x={158} y={37} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
            {pickFrom === null ? "Tap node u, then node v to toggle edge u → v" : `Source ${pickFrom + 1} selected — tap target v (or ${pickFrom + 1} for loop)`}
          </text>

          {NODES.map((i) => mat[i][i] ? <circle key={`lp-${i}`} cx={PENTAGON[i].lx} cy={PENTAGON[i].ly} r={11} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.6} /> : null)}

          {NODES.map((u) =>
            NODES.map((v) => {
              if (u === v || !mat[u][v]) return null;
              const [p1, p2] = [PENTAGON[u], PENTAGON[v]];
              const [dx, dy] = [p2.x - p1.x, p2.y - p1.y];
              const dist = Math.hypot(dx, dy) || 1;
              const [ux, uy, bidir] = [dx / dist, dy / dist, mat[v][u]];
              const [sx, sy, ex, ey] = [p1.x + ux * 16, p1.y + uy * 16, p2.x - ux * 19, p2.y - uy * 19];
              const d = bidir
                ? `M${sx.toFixed(1)},${sy.toFixed(1)} Q${((sx + ex) / 2 - uy * 16).toFixed(1)},${((sy + ey) / 2 + ux * 16).toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`
                : `M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`;
              return <path key={`dg-${u}-${v}`} d={d} fill="none" stroke="var(--cw-accent)" strokeWidth={1.6} markerEnd="url(#dm-rel-arr)" />;
            }),
          )}

          {NODES.map((i) => {
            const pt = PENTAGON[i];
            const sel = pickFrom === i;
            return (
              <g key={`gn-${i}`} role="button" tabIndex={0} aria-label={`Select node ${i + 1}`} style={{ cursor: "pointer" }} onClick={() => handleNodeTap(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleNodeTap(i); } }}>
                <circle cx={pt.x} cy={pt.y} r={15} fill={sel ? mix("var(--cw-contrast)", 22) : "var(--card)"} stroke={sel ? "var(--cw-contrast)" : "var(--foreground)"} strokeWidth={sel ? 2.2 : 1.5} />
                <text x={pt.x} y={pt.y + 4.5} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: sel ? "var(--cw-contrast)" : "var(--foreground)" }}>{LABELS[i]}</text>
              </g>
            );
          })}

          <line x1={318} y1={14} x2={318} y2={250} stroke="var(--cw-hairline)" strokeWidth={1.2} />

          {showRight === "hasse" && (
            <g>
              <text x={480} y={22} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>Auto Hasse Diagram (Partial Order)</text>
              <text x={480} y={37} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                Stripped {a.loopCount} loops + {a.strippedTrans} transitive shortcut{a.strippedTrans === 1 ? "" : "s"}
              </text>
              {a.coverEdges.map(([u, v]) => {
                const [p1, p2] = [a.hasseCoords[u], a.hasseCoords[v]];
                const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
                const [ux, uy] = [(p2.x - p1.x) / dist, (p2.y - p1.y) / dist];
                return <line key={`hc-${u}-${v}`} x1={p1.x + ux * hasseR} y1={p1.y + uy * hasseR} x2={p2.x - ux * hasseR} y2={p2.y - uy * hasseR} stroke="var(--cw-positive)" strokeWidth={2} />;
              })}
              {NODES.map((i) => {
                const pt = a.hasseCoords[i];
                const stroke = a.minimals.includes(i) ? "var(--cw-accent)" : a.maximals.includes(i) ? "var(--cw-contrast)" : "var(--foreground)";
                return (
                  <g key={`hn-${i}`}>
                    <circle cx={pt.x} cy={pt.y} r={hasseR} fill="var(--card)" stroke={stroke} strokeWidth={stroke === "var(--foreground)" ? 1.4 : 2} />
                    <text x={pt.x} y={pt.y + 4.5} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: stroke }}>{LABELS[i]}</text>
                  </g>
                );
              })}
              <text x={480} y={252} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                Minimal: {"{" + a.minimals.map((i) => i + 1).join(",") + "}"} · Maximal: {"{" + a.maximals.map((i) => i + 1).join(",") + "}"}
              </text>
            </g>
          )}

          {showRight === "partition" && (
            <g>
              <text x={480} y={22} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent-blue)", fontWeight: 700 }}>Disjoint Quotient Partition A / ~</text>
              <text x={480} y={37} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                {a.classes.length} equivalence class{a.classes.length === 1 ? "" : "es"} partitioning all 5 elements
              </text>
              {a.classes.map((cls, ci) => {
                const rowH = Math.min(48, Math.floor(184 / a.classes.length) - 6);
                const topY = 56 + ci * (rowH + 6);
                const cy = topY + rowH / 2;
                return (
                  <g key={`cls-${ci}`}>
                    <rect x={340} y={topY} width={280} height={rowH} rx={10} fill={mix("var(--cw-accent-blue)", 10)} stroke="var(--cw-accent-blue)" strokeWidth={1.3} />
                    <text x={354} y={cy + 4} className="cw-svg-tick" style={{ fill: "var(--cw-accent-blue)", fontWeight: 700, fontSize: 11 }}>[{cls[0] + 1}]</text>
                    {cls.map((el, ei) => (
                      <g key={`ce-${el}`}>
                        <circle cx={402 + ei * 38} cy={cy} r={rowH < 34 ? 10 : 13} fill="var(--card)" stroke="var(--cw-accent-blue)" strokeWidth={1.5} />
                        <text x={402 + ei * 38} y={cy + 4} textAnchor="middle" className="cw-svg-tick" style={{ fontWeight: 700, fill: "var(--foreground)" }}>{el + 1}</text>
                      </g>
                    ))}
                  </g>
                );
              })}
            </g>
          )}

          {showRight === "diag" && (
            <g>
              <text x={480} y={22} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>Structure Diagnostics (Not Poset / Equiv.)</text>
              <text x={480} y={37} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Fix counterexamples or apply closures above</text>
              {propsList.map((pr, i) => {
                const y = 56 + i * 48;
                const col = pr.ok ? "var(--cw-positive)" : "var(--cw-negative)";
                return (
                  <g key={`dg-${pr.name}`}>
                    <rect x={338} y={y} width={284} height={40} rx={7} fill="var(--card)" stroke={col} strokeWidth={1.2} />
                    <text x={352} y={y + 17} className="cw-svg-tag" style={{ fill: col, fontWeight: 700, fontSize: 11.5 }}>{pr.ok ? "✓" : "✕"} {pr.name}</text>
                    <text x={352} y={y + 33} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>{pr.ok ? "Holds on all pairs in {1, 2, 3, 4, 5}" : pr.fail}</text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Classification</span>
          <span className={`cw-metric-v ${a.isPoset || a.isEquiv ? "cw-positive" : "cw-contrast"}`}>
            {a.isPoset && a.isEquiv ? "Poset & Equivalence" : a.isPoset ? "Partial Order (Poset)" : a.isEquiv ? "Equivalence Relation" : "General Relation"}
          </span>
          <span className="cw-metric-k"><CourseMath tex={`|R| = ${a.edgeCount}`} /> edges ({a.loopCount} loops)</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{a.isPoset ? "Hasse Covering Edges" : a.isEquiv ? "Quotient Partition" : "Missing for Poset"}</span>
          <span className="cw-metric-v cw-accent">
            {a.isPoset ? <CourseMath tex={`${a.coverEdges.length}\\text{ covering edges}`} /> : a.isEquiv ? <CourseMath tex={`|A/{\\sim}| = ${a.classes.length}`} /> : [!a.reflexive && "Refl.", !a.antisymmetric && "Antisym.", !a.transitive && "Trans."].filter(Boolean).join(", ")}
          </span>
          <span className="cw-metric-k">
            {a.isPoset ? `Smallest: ${a.minimals.length === 1 ? a.minimals[0] + 1 : "none"} · Largest: ${a.maximals.length === 1 ? a.maximals[0] + 1 : "none"}` : a.isEquiv ? a.classes.map((c) => `{${c.map((x) => x + 1).join(",")}}`).join(" ⊔ ") : "Needs Refl. + Antisym. + Trans."}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Key Structural Rule</span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={a.isPoset ? "R = \\text{Refl}(\\text{Trans}(H))" : "A = \\bigsqcup_{x} [x]"} /></span>
          <span className="cw-metric-k">{a.isPoset ? "Hasse diagram omits loops & shortcuts" : "Equivalence classes are pairwise disjoint"}</span>
        </div>
      </div>
    </div>
  );
}
