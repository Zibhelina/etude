import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type LabTab = "quantifier" | "truth";
type Grid4 = boolean[][];

interface TruthPreset {
  id: string;
  label: string;
  nameA: string;
  nameB: string;
  texA: string;
  texB: string;
  evalA: (p: boolean, q: boolean) => boolean;
  evalB: (p: boolean, q: boolean) => boolean;
}

const TAP = { minHeight: 44 };
const DOMAIN = [1, 2, 3, 4] as const;
const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, var(--card))`;
const makeGrid = (fn: (x: number, y: number) => boolean): Grid4 =>
  DOMAIN.map((x) => DOMAIN.map((y) => fn(x, y)));

const GRID_PRESETS: ReadonlyArray<{ id: string; label: string; build: () => Grid4 }> = [
  { id: "diag", label: "Diagonal (y=x)", build: () => makeGrid((x, y) => x === y) },
  { id: "col3", label: "Universal y=3", build: () => makeGrid((x, y) => y === 3 || x === y) },
  { id: "strict", label: "Strict (x<y)", build: () => makeGrid((x, y) => x < y) },
  { id: "clear", label: "Clear", build: () => makeGrid(() => false) },
];

const TRUTH_PRESETS: readonly TruthPreset[] = [
  { id: "contra", label: "Contrapositive", nameA: "P → Q", nameB: "¬Q → ¬P", texA: "P \\to Q", texB: "\\neg Q \\to \\neg P", evalA: (p, q) => !p || q, evalB: (p, q) => q || !p },
  { id: "converse", label: "Converse", nameA: "P → Q", nameB: "Q → P", texA: "P \\to Q", texB: "Q \\to P", evalA: (p, q) => !p || q, evalB: (p, q) => !q || p },
  { id: "demorgan", label: "De Morgan", nameA: "¬(P ∧ Q)", nameB: "¬P ∨ ¬Q", texA: "\\neg(P \\land Q)", texB: "\\neg P \\lor \\neg Q", evalA: (p, q) => !(p && q), evalB: (p, q) => !p || !q },
  { id: "imp", label: "Implication", nameA: "P → Q", nameB: "¬P ∨ Q", texA: "P \\to Q", texB: "\\neg P \\lor Q", evalA: (p, q) => !p || q, evalB: (p, q) => !p || q },
];

const TRUTH_ROWS = [
  { p: true, q: true },
  { p: true, q: false },
  { p: false, q: true },
  { p: false, q: false },
] as const;

export function DmLogicQuantifierLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<LabTab>(config?.defaultTab === "truth" ? "truth" : "quantifier");
  const [grid, setGrid] = useState<Grid4>(() => makeGrid((x, y) => x === y));
  const [truthId, setTruthId] = useState<string>("converse");
  const [valP, setValP] = useState<boolean>(true);
  const [valQ, setValQ] = useState<boolean>(false);

  const toggleCell = (ri: number, ci: number) =>
    setGrid((prev) => prev.map((row, r) => (r === ri ? row.map((v, c) => (c === ci ? !v : v)) : row)));

  const qStats = useMemo(() => {
    const rowWitnesses = DOMAIN.map((_, ri) => {
      const ci = grid[ri].findIndex(Boolean);
      return ci >= 0 ? ci + 1 : null;
    });
    const counterRows = DOMAIN.filter((_, ri) => rowWitnesses[ri] === null);
    const colFailures = DOMAIN.map((_, ci) => {
      const ri = grid.findIndex((row) => !row[ci]);
      return ri >= 0 ? ri + 1 : null;
    });
    const universalCols = DOMAIN.filter((_, ci) => colFailures[ci] === null);
    const trueCount = grid.reduce((acc, row) => acc + row.filter(Boolean).length, 0);
    return {
      rowWitnesses,
      counterRows,
      forallExists: counterRows.length === 0,
      colFailures,
      universalCols,
      existsForall: universalCols.length > 0,
      trueCount,
    };
  }, [grid]);

  const truth = useMemo(() => {
    const preset = TRUTH_PRESETS.find((t) => t.id === truthId) ?? TRUTH_PRESETS[0];
    const rows = TRUTH_ROWS.map((r) => {
      const a = preset.evalA(r.p, r.q);
      const b = preset.evalB(r.p, r.q);
      return { ...r, a, b, match: a === b };
    });
    const equivalent = rows.every((r) => r.match);
    const active = rows.find((r) => r.p === valP && r.q === valQ) ?? rows[0];
    return { preset, rows, equivalent, active, mismatchCount: rows.filter((r) => !r.match).length };
  }, [truthId, valP, valQ]);

  const nodeY = (i: number) => 52 + i * 44;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Logic explorer mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "quantifier"} onClick={() => setTab("quantifier")}>
            Quantifier Grid
          </button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "truth"} onClick={() => setTab("truth")}>
            Truth Table
          </button>
        </div>

        <div className="cw-row">
          {tab === "quantifier"
            ? GRID_PRESETS.map((p) => (
                <button key={p.id} type="button" className="cw-btn" style={TAP} onClick={() => setGrid(p.build())}>{p.label}</button>
              ))
            : TRUTH_PRESETS.map((p) => (
                <button key={p.id} type="button" className="cw-btn" style={TAP} aria-pressed={truthId === p.id} onClick={() => setTruthId(p.id)}>{p.label}</button>
              ))}
        </div>
      </div>

      {tab === "quantifier" ? (
        <>
          <div role="group" aria-label="Predicate matrix R(x, y)" style={{ display: "grid", gridTemplateColumns: "52px repeat(4, minmax(44px, 1fr))", gap: 6, alignItems: "center" }}>
            <div style={{ fontSize: 12, color: "var(--muted-foreground)", textAlign: "center", fontWeight: 600 }}><CourseMath tex="R(x,y)" /></div>
            {DOMAIN.map((y) => {
              const isUniv = qStats.universalCols.includes(y);
              return (
                <div key={`ch-${y}`} style={{ fontSize: 12, textAlign: "center", fontWeight: isUniv ? 700 : 500, color: isUniv ? "var(--cw-positive)" : "var(--muted-foreground)" }}>
                  y = {y}{isUniv ? " ★" : ""}
                </div>
              );
            })}

            {DOMAIN.map((x, ri) => {
              const rowDead = qStats.rowWitnesses[ri] === null;
              return (
                <div key={`row-${x}`} style={{ display: "contents" }}>
                  <div style={{ fontSize: 12, textAlign: "center", fontWeight: rowDead ? 700 : 500, color: rowDead ? "var(--cw-negative)" : "var(--muted-foreground)" }}>
                    x = {x}{rowDead ? " ✕" : ""}
                  </div>
                  {DOMAIN.map((y, ci) => {
                    const active = grid[ri][ci];
                    const accent = qStats.universalCols.includes(y) ? "var(--cw-positive)" : qStats.rowWitnesses[ri] === y ? "var(--cw-accent)" : "var(--cw-accent-blue)";
                    return (
                      <button
                        key={`c-${x}-${y}`}
                        type="button"
                        aria-pressed={active}
                        aria-label={`R(${x}, ${y}) is ${active ? "true" : "false"}`}
                        onClick={() => toggleCell(ri, ci)}
                        style={{
                          ...TAP,
                          borderRadius: 8,
                          border: `1.5px solid ${active ? accent : rowDead ? "var(--cw-negative)" : "var(--border)"}`,
                          background: active ? mix(accent, 18) : rowDead ? mix("var(--cw-negative)", 8) : "var(--card)",
                          color: active ? accent : "var(--muted-foreground)",
                          fontWeight: active ? 700 : 500,
                          fontSize: 13.5,
                          cursor: "pointer",
                        }}
                      >
                        {active ? "T" : "F"}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 210" className="cw-svg" role="img" aria-label="Bipartite witness diagram comparing forall x exists y with exists y forall x">
              <text x={72} y={24} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>Rows x</text>
              <text x={218} y={24} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>Columns y</text>

              {DOMAIN.map((_, ri) =>
                DOMAIN.map((y, ci) => {
                  if (!grid[ri][ci]) return null;
                  const isUniv = qStats.universalCols.includes(y);
                  const isRowPick = qStats.rowWitnesses[ri] === y;
                  const stroke = isUniv ? "var(--cw-positive)" : isRowPick ? "var(--cw-accent)" : "var(--cw-axis)";
                  return <line key={`e-${ri}-${ci}`} x1={88} y1={nodeY(ri)} x2={202} y2={nodeY(ci)} stroke={stroke} strokeWidth={isUniv || isRowPick ? 2.1 : 1.1} strokeOpacity={isUniv || isRowPick ? 0.9 : 0.35} />;
                }),
              )}

              {DOMAIN.map((x, ri) => {
                const dead = qStats.rowWitnesses[ri] === null;
                return (
                  <g key={`nx-${x}`}>
                    <circle cx={72} cy={nodeY(ri)} r={15} fill={dead ? mix("var(--cw-negative)", 16) : "var(--card)"} stroke={dead ? "var(--cw-negative)" : "var(--cw-accent)"} strokeWidth={1.7} />
                    <text x={72} y={nodeY(ri) + 4.5} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: dead ? "var(--cw-negative)" : "var(--foreground)" }}>{x}</text>
                    <text x={36} y={nodeY(ri) + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: dead ? "var(--cw-negative)" : "var(--cw-positive)", fontWeight: 700 }}>{dead ? "✕" : "✓"}</text>
                  </g>
                );
              })}

              {DOMAIN.map((y, ci) => {
                const univ = qStats.universalCols.includes(y);
                return (
                  <g key={`ny-${y}`}>
                    <circle cx={218} cy={nodeY(ci)} r={15} fill={univ ? mix("var(--cw-positive)", 20) : "var(--card)"} stroke={univ ? "var(--cw-positive)" : "var(--border)"} strokeWidth={univ ? 2 : 1.3} />
                    <text x={218} y={nodeY(ci) + 4.5} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: univ ? "var(--cw-positive)" : "var(--foreground)" }}>{y}</text>
                    {univ && <text x={250} y={nodeY(ci) + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>★</text>}
                  </g>
                );
              })}

              <rect x={282} y={16} width={342} height={84} rx={8} fill="var(--card)" stroke={qStats.forallExists ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.4} />
              <text x={298} y={38} className="cw-svg-label" style={{ fontWeight: 700, fill: "var(--foreground)" }}>∀x ∃y R(x, y)</text>
              <text x={608} y={38} textAnchor="end" className="cw-svg-tag" style={{ fontWeight: 700, fill: qStats.forallExists ? "var(--cw-positive)" : "var(--cw-negative)" }}>{qStats.forallExists ? "TRUE" : "FALSE"}</text>
              <text x={298} y={59} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>{qStats.forallExists ? "Each row x can adapt and pick its own witness y:" : "Challenger wins by picking an empty row x:"}</text>
              <text x={298} y={81} className="cw-svg-tick" style={{ fontWeight: 600, fill: qStats.forallExists ? "var(--cw-accent)" : "var(--cw-negative)" }}>
                {qStats.forallExists ? `Witnesses: ${qStats.rowWitnesses.map((w, i) => `${i + 1}→${w}`).join("  ·  ")}` : `Counterexample row${qStats.counterRows.length > 1 ? "s" : ""}: x ∈ {${qStats.counterRows.join(", ")}}`}
              </text>

              <rect x={282} y={110} width={342} height={84} rx={8} fill="var(--card)" stroke={qStats.existsForall ? "var(--cw-positive)" : "var(--cw-contrast)"} strokeWidth={1.4} />
              <text x={298} y={132} className="cw-svg-label" style={{ fontWeight: 700, fill: "var(--foreground)" }}>∃y ∀x R(x, y)</text>
              <text x={608} y={132} textAnchor="end" className="cw-svg-tag" style={{ fontWeight: 700, fill: qStats.existsForall ? "var(--cw-positive)" : "var(--cw-negative)" }}>{qStats.existsForall ? "TRUE" : "FALSE"}</text>
              <text x={298} y={153} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>{qStats.existsForall ? "A single fixed column y satisfies every row x:" : "No single column is all-true (each y fails at some x):"}</text>
              <text x={298} y={175} className="cw-svg-tick" style={{ fontWeight: 600, fill: qStats.existsForall ? "var(--cw-positive)" : "var(--cw-contrast)" }}>
                {qStats.existsForall ? `Universal witness column: y ∈ {${qStats.universalCols.join(", ")}}` : `Fails at (x,y): ${qStats.colFailures.map((x, ci) => `(${x},${ci + 1})`).join(" · ")}`}
              </text>
            </svg>
          </div>
        </>
      ) : (
        <>
          <div className="cw-row">
            <button type="button" className="cw-btn" style={TAP} aria-pressed={valP} onClick={() => setValP((v) => !v)}><CourseMath tex={`P = \\mathrm{${valP ? "T" : "F"}}`} /></button>
            <button type="button" className="cw-btn" style={TAP} aria-pressed={valQ} onClick={() => setValQ((v) => !v)}><CourseMath tex={`Q = \\mathrm{${valQ ? "T" : "F"}}`} /></button>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 202" className="cw-svg" role="img" aria-label="Truth table comparing two propositional formulas row by row">
              <text x={72} y={28} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>P</text>
              <text x={152} y={28} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>Q</text>
              <text x={274} y={28} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>{truth.preset.nameA}</text>
              <text x={412} y={28} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>{truth.preset.nameB}</text>
              <text x={548} y={28} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontWeight: 700 }}>Row Verdict</text>
              <line x1={24} y1={38} x2={616} y2={38} stroke="var(--cw-hairline)" strokeWidth={1.2} />

              {truth.rows.map((r, i) => {
                const y = 50 + i * 36;
                const isActive = r.p === valP && r.q === valQ;
                const stroke = !r.match ? "var(--cw-negative)" : isActive ? "var(--cw-accent)" : "transparent";
                const fill = !r.match ? mix("var(--cw-negative)", 10) : isActive ? mix("var(--cw-accent)", 12) : "transparent";
                return (
                  <g key={i}>
                    <rect x={24} y={y} width={592} height={30} rx={6} fill={fill} stroke={stroke} strokeWidth={1.3} />
                    <text x={72} y={y + 20} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: isActive ? 700 : 500 }}>{r.p ? "T" : "F"}</text>
                    <text x={152} y={y + 20} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: isActive ? 700 : 500 }}>{r.q ? "T" : "F"}</text>
                    <text x={274} y={y + 20} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: r.a ? "var(--cw-positive)" : "var(--muted-foreground)" }}>{r.a ? "T" : "F"}</text>
                    <text x={412} y={y + 20} textAnchor="middle" className="cw-svg-label" style={{ fontWeight: 700, fill: r.b ? "var(--cw-positive)" : "var(--muted-foreground)" }}>{r.b ? "T" : "F"}</text>
                    <text x={548} y={y + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontWeight: 700, fill: r.match ? "var(--cw-positive)" : "var(--cw-negative)" }}>
                      {r.match ? "Match ✓" : "Counterexample ✕"}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </>
      )}

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "quantifier" ? "Order 1 (weaker)" : "Active Assignment"}</span>
          <span className={`cw-metric-v ${tab === "quantifier" ? (qStats.forallExists ? "cw-positive" : "cw-negative") : "cw-accent"}`}>
            {tab === "quantifier" ? (
              <CourseMath tex={`\\forall x\\,\\exists y\\,R(x,y) : \\mathrm{${qStats.forallExists ? "T" : "F"}}`} />
            ) : (
              <CourseMath tex={`(${valP ? "\\mathrm{T}" : "\\mathrm{F}"}, ${valQ ? "\\mathrm{T}" : "\\mathrm{F}"}) \\mapsto (${truth.active.a ? "\\mathrm{T}" : "\\mathrm{F}"}, ${truth.active.b ? "\\mathrm{T}" : "\\mathrm{F}"})`} />
            )}
          </span>
          <span className="cw-metric-k">{tab === "quantifier" ? `${qStats.trueCount} / 16 cells currently true` : truth.active.match ? "Formulas agree on this row" : "Disagreement refutes equivalence"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "quantifier" ? "Order 2 (stronger)" : "Equivalence Test"}</span>
          <span className={`cw-metric-v ${tab === "quantifier" ? (qStats.existsForall ? "cw-positive" : "cw-negative") : truth.equivalent ? "cw-positive" : "cw-negative"}`}>
            {tab === "quantifier" ? (
              <CourseMath tex={`\\exists y\\,\\forall x\\,R(x,y) : \\mathrm{${qStats.existsForall ? "T" : "F"}}`} />
            ) : (
              <CourseMath tex={`${truth.preset.texA} ${truth.equivalent ? "\\equiv" : "\\not\\equiv"} ${truth.preset.texB}`} />
            )}
          </span>
          <span className="cw-metric-k">
            {tab === "quantifier"
              ? qStats.existsForall ? "Always implies ∀x ∃y R(x,y)" : qStats.forallExists ? "Asymmetry gap: ∀∃ true, ∃∀ false" : "Both quantifier orders false"
              : truth.equivalent ? "Identical on all 4 assignments" : `${truth.mismatchCount} counterexample rows differ`}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Negation Duality</span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={tab === "quantifier" ? "\\neg(\\forall x\\,\\exists y\\,R) \\equiv \\exists x\\,\\forall y\\,\\neg R" : "\\neg(P \\to Q) \\equiv P \\land \\neg Q"} />
          </span>
          <span className="cw-metric-k">{tab === "quantifier" ? "One empty row x refutes ∀x ∃y" : "Only (T, F) breaks material implication"}</span>
        </div>
      </div>
    </div>
  );
}
