import { useEffect, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type Vec3 = [number, number, number];
type Mat3 = [Vec3, Vec3, Vec3];
type PresetId = "ergodic" | "absorbing" | "periodic";

interface MarkovPreset {
  id: PresetId;
  label: string;
  states: [string, string, string];
  short: [string, string, string];
  matrix: Mat3;
}

const PRESETS: MarkovPreset[] = [
  {
    id: "ergodic", label: "Ergodic (Weather)", states: ["Sunny", "Cloudy", "Rainy"], short: ["S", "C", "R"],
    matrix: [[0.7, 0.2, 0.1], [0.3, 0.4, 0.3], [0.2, 0.3, 0.5]],
  },
  {
    id: "absorbing", label: "Absorbing (Funnel)", states: ["Browse", "Cart", "Closed"], short: ["B", "C", "X"],
    matrix: [[0.55, 0.35, 0.1], [0.15, 0.45, 0.4], [0, 0, 1]],
  },
  {
    id: "periodic", label: "Periodic (3-Cycle)", states: ["Page A", "Page B", "Page C"], short: ["A", "B", "C"],
    matrix: [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  },
];

const NODES = [{ x: 165, y: 82 }, { x: 76, y: 220 }, { x: 254, y: 220 }];
const CENTROID = { x: 165, y: 174 };
const NODE_R = 25;
const TAP = { minHeight: 44 };

function stepDist(v0: Vec3, P: Mat3, steps: number): Vec3 {
  let v: Vec3 = [v0[0], v0[1], v0[2]];
  for (let s = 0; s < steps; s++) {
    v = [
      v[0] * P[0][0] + v[1] * P[1][0] + v[2] * P[2][0],
      v[0] * P[0][1] + v[1] * P[1][1] + v[2] * P[2][1],
      v[0] * P[0][2] + v[1] * P[1][2] + v[2] * P[2][2],
    ];
  }
  return v;
}

function solveStationary(P: Mat3): Vec3 | null {
  const A = [
    [P[0][0] - 1, P[1][0], P[2][0], 0],
    [P[0][1], P[1][1] - 1, P[2][1], 0],
    [1, 1, 1, 1],
  ];
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-8) return null;
    [A[col], A[piv]] = [A[piv], A[col]];
    const div = A[col][col];
    for (let c = col; c < 4; c++) A[col][c] /= div;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = A[r][col];
      for (let c = col; c < 4; c++) A[r][c] -= f * A[col][c];
    }
  }
  const res: Vec3 = [clamp(A[0][3], 0, 1), clamp(A[1][3], 0, 1), clamp(A[2][3], 0, 1)];
  const sum = res[0] + res[1] + res[2];
  return sum > 0 ? [res[0] / sum, res[1] / sum, res[2] / sum] : null;
}

function arrowPts(ex: number, ey: number, ux: number, uy: number): string {
  const bx = ex - ux * 7.5;
  const by = ey - uy * 7.5;
  return `${ex.toFixed(1)},${ey.toFixed(1)} ${(bx - uy * 3.8).toFixed(1)},${(by + ux * 3.8).toFixed(1)} ${(bx + uy * 3.8).toFixed(1)},${(by - ux * 3.8).toFixed(1)}`;
}

function edgeGeom(i: number, j: number): { d: string; arrow: string; lx: number; ly: number } {
  const a = NODES[i];
  if (i === j) {
    const dx = a.x - CENTROID.x;
    const dy = a.y - CENTROID.y;
    const len = Math.hypot(dx, dy) || 1;
    const ox = dx / len;
    const oy = dy / len;
    const tx = -oy;
    const ty = ox;
    const sX = a.x + (ox * 0.88 - tx * 0.48) * NODE_R;
    const sY = a.y + (oy * 0.88 - ty * 0.48) * NODE_R;
    const eX = a.x + (ox * 0.88 + tx * 0.48) * (NODE_R + 3);
    const eY = a.y + (oy * 0.88 + ty * 0.48) * (NODE_R + 3);
    const c1X = a.x + ox * (NODE_R + 36) - tx * 24;
    const c1Y = a.y + oy * (NODE_R + 36) - ty * 24;
    const c2X = a.x + ox * (NODE_R + 36) + tx * 24;
    const c2Y = a.y + oy * (NODE_R + 36) + ty * 24;
    const inLen = Math.hypot(eX - c2X, eY - c2Y) || 1;
    return {
      d: `M${sX.toFixed(1)},${sY.toFixed(1)} C${c1X.toFixed(1)},${c1Y.toFixed(1)} ${c2X.toFixed(1)},${c2Y.toFixed(1)} ${eX.toFixed(1)},${eY.toFixed(1)}`,
      arrow: arrowPts(eX, eY, (eX - c2X) / inLen, (eY - c2Y) / inLen),
      lx: a.x + ox * (NODE_R + 38),
      ly: a.y + oy * (NODE_R + 38) + 4,
    };
  }
  const b = NODES[j];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const cx = (a.x + b.x) / 2 - (dy / dist) * 24;
  const cy = (a.y + b.y) / 2 + (dx / dist) * 24;
  const sd = Math.hypot(cx - a.x, cy - a.y) || 1;
  const sx = a.x + ((cx - a.x) / sd) * (NODE_R + 2);
  const sy = a.y + ((cy - a.y) / sd) * (NODE_R + 2);
  const ed = Math.hypot(b.x - cx, b.y - cy) || 1;
  const ex = b.x - ((b.x - cx) / ed) * (NODE_R + 4);
  const ey = b.y - ((b.y - cy) / ed) * (NODE_R + 4);
  return {
    d: `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`,
    arrow: arrowPts(ex, ey, (b.x - cx) / ed, (b.y - cy) / ed),
    lx: 0.25 * sx + 0.5 * cx + 0.25 * ex,
    ly: 0.25 * sy + 0.5 * cy + 0.25 * ey + 4,
  };
}

export function ProbMarkovChainWidget({ config }: WidgetProps) {
  const initPreset: PresetId =
    config?.defaultPreset === "absorbing" || config?.defaultPreset === "periodic" ? config.defaultPreset : "ergodic";
  const initialObj = PRESETS.find((p) => p.id === initPreset) ?? PRESETS[0];

  const [presetId, setPresetId] = useState<PresetId>(initialObj.id);
  const [matrix, setMatrix] = useState<Mat3>(() => initialObj.matrix.map((r) => [...r] as Vec3) as Mat3);
  const [initChoice, setInitChoice] = useState<0 | 1 | 2 | "uniform">(0);
  const [editRow, setEditRow] = useState<0 | 1 | 2>(0);
  const [stepN, setStepN] = useState(3);
  const [playing, setPlaying] = useState(false);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setStepN((prev) => {
        if (prev >= 30) {
          setPlaying(false);
          return 30;
        }
        return prev + 1;
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [playing]);

  const v0: Vec3 =
    initChoice === "uniform"
      ? [1 / 3, 1 / 3, 1 / 3]
      : [initChoice === 0 ? 1 : 0, initChoice === 1 ? 1 : 0, initChoice === 2 ? 1 : 0];

  const { vn, pi, tvDist, isPeriodic } = useMemo(() => {
    const cur = stepDist(v0, matrix, stepN);
    const stat = solveStationary(matrix);
    const far0 = stepDist(v0, matrix, 180);
    const far1 = stepDist(far0, matrix, 1);
    const osc = 0.5 * (Math.abs(far0[0] - far1[0]) + Math.abs(far0[1] - far1[1]) + Math.abs(far0[2] - far1[2])) > 1e-3;
    const tgt = stat ?? far0;
    const tv = 0.5 * (Math.abs(cur[0] - tgt[0]) + Math.abs(cur[1] - tgt[1]) + Math.abs(cur[2] - tgt[2]));
    return { vn: cur, pi: stat, tvDist: tv, isPeriodic: osc };
  }, [v0, matrix, stepN]);

  const selectPreset = (id: PresetId) => {
    const found = PRESETS.find((p) => p.id === id) ?? PRESETS[0];
    setPresetId(id);
    setMatrix(found.matrix.map((r) => [...r] as Vec3) as Mat3);
    setStepN(id === "periodic" ? 1 : 3);
    setPlaying(false);
  };

  const nextIdx = ((editRow + 1) % 3) as 0 | 1 | 2;
  const thirdIdx = ((editRow + 2) % 3) as 0 | 1 | 2;
  const rowVals = matrix[editRow];

  const updateRowProb = (slot: "stay" | "next", rawVal: number) => {
    const val = Math.round(clamp(rawVal, 0, 1) * 20) / 20;
    setMatrix((prev) => {
      const copy = prev.map((r) => [...r] as Vec3) as Mat3;
      const r = copy[editRow];
      let stay = r[editRow];
      let nxt = r[nextIdx];
      if (slot === "stay") {
        stay = val;
        if (stay + nxt > 1) nxt = Math.max(0, Math.round((1 - stay) * 20) / 20);
      } else {
        nxt = Math.min(val, Math.max(0, Math.round((1 - stay) * 20) / 20));
      }
      r[editRow] = stay;
      r[nextIdx] = nxt;
      r[thirdIdx] = Math.max(0, Math.round((1 - stay - nxt) * 100) / 100);
      return copy;
    });
  };

  const barX = 354;
  const barW = 260;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Markov chain presets">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={presetId === p.id} onClick={() => selectPreset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Step <CourseMath tex="n" /></span>
            <span className="cw-control-val cw-accent">n = {stepN}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={30} step={1} value={stepN} aria-label="Markov step counter n" onChange={(e) => { setPlaying(false); setStepN(Number(e.target.value)); }} />
          <div className="cw-row">
            <button type="button" className="cw-btn cw-btn-compact" style={TAP} disabled={stepN <= 0} onClick={() => { setPlaying(false); setStepN((s) => Math.max(0, s - 1)); }}>−1</button>
            <button type="button" className="cw-btn cw-btn-compact" style={TAP} disabled={stepN >= 30} onClick={() => { setPlaying(false); setStepN((s) => Math.min(30, s + 1)); }}>+1</button>
            <button type="button" className="cw-btn" style={TAP} aria-pressed={playing} onClick={() => { if (!playing && stepN >= 30) setStepN(0); setPlaying((p) => !p); }}>
              {playing ? "Pause" : "Step Play"}
            </button>
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head"><span className="cw-control-label">Initial state <CourseMath tex="v_0" /></span></div>
          <div className="cw-row" role="group" aria-label="Initial state distribution">
            {([0, 1, 2] as const).map((idx) => (
              <button key={idx} type="button" className="cw-btn" style={TAP} aria-pressed={initChoice === idx} onClick={() => setInitChoice(idx)}>
                {preset.states[idx]}
              </button>
            ))}
            <button type="button" className="cw-btn" style={TAP} aria-pressed={initChoice === "uniform"} onClick={() => setInitChoice("uniform")}>Uniform</button>
          </div>
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Edit outgoing row</span>
            <span className="cw-control-val">{preset.short[editRow]}→{preset.short[thirdIdx]} = {rowVals[thirdIdx].toFixed(2)}</span>
          </div>
          <div className="cw-row" role="group" aria-label="Select state row to edit">
            {([0, 1, 2] as const).map((idx) => (
              <button key={idx} type="button" className="cw-btn" style={TAP} aria-pressed={editRow === idx} onClick={() => setEditRow(idx)}>
                From {preset.short[idx]}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Stay <CourseMath tex={`P_{${preset.short[editRow]}${preset.short[editRow]}}`} /></span>
            <span className="cw-control-val">{rowVals[editRow].toFixed(2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={1} step={0.05} value={rowVals[editRow]} aria-label="Self-transition probability" onChange={(e) => updateRowProb("stay", Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Move <CourseMath tex={`P_{${preset.short[editRow]}${preset.short[nextIdx]}}`} /></span>
            <span className="cw-control-val">{rowVals[nextIdx].toFixed(2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={Math.max(0, Number((1 - rowVals[editRow]).toFixed(2)))} step={0.05} value={rowVals[nextIdx]} disabled={rowVals[editRow] >= 1} aria-label="Transition probability to next state" onChange={(e) => updateRowProb("next", Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 278" className="cw-svg" role="img" aria-label="3-state Markov chain diagram and state probability bars">
          {[0, 1, 2].map((i) =>
            [0, 1, 2].map((j) => {
              const prob = matrix[i][j];
              if (prob < 0.005) return null;
              const active = i === editRow;
              const stroke = active ? "var(--cw-accent)" : "var(--cw-axis)";
              const g = edgeGeom(i, j);
              return (
                <g key={`${i}-${j}`}>
                  <path d={g.d} fill="none" stroke={stroke} strokeWidth={1.1 + prob * 1.7} />
                  <polygon points={g.arrow} fill={stroke} />
                  <text x={g.lx} y={g.ly} textAnchor="middle" className="cw-svg-tick" fill={active ? "var(--cw-accent)" : "var(--muted-foreground)"} stroke="var(--cw-stage-bg)" strokeWidth={3.5} paintOrder="stroke">
                    {prob.toFixed(2)}
                  </text>
                </g>
              );
            }),
          )}

          {NODES.map((node, i) => (
            <g key={i}>
              <circle cx={node.x} cy={node.y} r={NODE_R} fill="var(--card)" stroke={i === editRow ? "var(--cw-accent)" : "var(--foreground)"} strokeWidth={i === editRow ? 2.2 : 1.5} />
              <text x={node.x} y={node.y - 3} textAnchor="middle" className="cw-svg-label" fontWeight={600}>{preset.short[i]}</text>
              <text x={node.x} y={node.y + 13} textAnchor="middle" className="cw-svg-tick" fill="var(--cw-accent)">{(vn[i] * 100).toFixed(0)}%</text>
            </g>
          ))}

          <line x1={336} x2={336} y1={20} y2={258} stroke="var(--cw-hairline)" strokeWidth={1} />
          <text x={barX} y={32} className="cw-svg-tag" fill="var(--foreground)">
            Distribution v<tspan baselineShift="sub" fontSize="9">0</tspan> P<tspan baselineShift="super" fontSize="9">{stepN}</tspan>
          </text>
          {pi && <text x={barX + barW} y={32} textAnchor="end" className="cw-svg-tag" fill="var(--cw-contrast)">│ Stationary π</text>}

          {[0, 1, 2].map((i) => {
            const y = 56 + i * 62;
            const piX = pi ? barX + pi[i] * barW : null;
            return (
              <g key={`bar-${i}`}>
                <text x={barX} y={y} className="cw-svg-tag" fill="var(--foreground)">{preset.states[i]} ({preset.short[i]})</text>
                <text x={barX + barW} y={y} textAnchor="end" className="cw-svg-tick" fill="var(--foreground)">
                  {(vn[i] * 100).toFixed(1)}%{pi ? ` · π ${(pi[i] * 100).toFixed(1)}%` : ""}
                </text>
                <rect x={barX} y={y + 8} width={barW} height={20} rx={0} fill="var(--cw-grid)" stroke="var(--cw-hairline)" strokeWidth={1} />
                <rect x={barX} y={y + 8} width={clamp(vn[i] * barW, 0, barW)} height={20} rx={0} fill="var(--cw-accent)" opacity={0.85} />
                {piX !== null && (
                  <>
                    <line x1={piX} x2={piX} y1={y + 4} y2={y + 32} stroke="var(--cw-contrast)" strokeWidth={2} />
                    <rect x={piX - 2.5} y={y + 3} width={5} height={5} rx={0} fill="var(--cw-contrast)" />
                  </>
                )}
              </g>
            );
          })}

          <text x={barX} y={252} className="cw-svg-tag">
            {isPeriodic
              ? "Periodic cycle — oscillates rather than converging"
              : pi
                ? <>Distance to π: d<tspan baselineShift="sub" fontSize="9">TV</tspan> = {(tvDist * 100).toFixed(2)}%</>
                : <>Multiple absorbing classes — limit depends on v<tspan baselineShift="sub" fontSize="9">0</tspan></>}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Current vector</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`v_{${stepN}} = (${vn[0].toFixed(2)},\\, ${vn[1].toFixed(2)},\\, ${vn[2].toFixed(2)})`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Stationary <CourseMath tex="\pi P = \pi" /></span>
          <span className="cw-metric-v cw-contrast">
            {pi ? <CourseMath tex={`\\pi = (${pi[0].toFixed(2)},\\, ${pi[1].toFixed(2)},\\, ${pi[2].toFixed(2)})`} /> : "Non-unique"}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Convergence</span>
          <span className={`cw-metric-v ${!isPeriodic && tvDist < 0.01 ? "cw-positive" : ""}`}>
            {isPeriodic ? "Periodic" : tvDist < 0.01 ? "Converged" : <CourseMath tex={`d_{\\mathrm{TV}} = ${tvDist.toFixed(3)}`} />}
          </span>
          <div className="cw-bar-track" aria-hidden="true">
            <div className="cw-bar-fill" style={{ width: `${clamp((1 - tvDist) * 100, 0, 100)}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
