import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, cleanZero, fmtNum, type WidgetProps } from "./calc-plot";

type SvdTab = "geometry" | "lowrank";
type GeoStage = 0 | 1 | 2 | 3;
type Mat2 = [number, number, number, number];
type Vec2 = [number, number];

interface SvdPreset {
  id: "sheared" | "rotated" | "rank1" | "flipped";
  label: string;
  m: Mat2;
}

const GEO_PRESETS: SvdPreset[] = [
  { id: "sheared", label: "Sheared Stretch", m: [1.8, 0.8, 0.4, 1.1] },
  { id: "rotated", label: "Rotated Ellipse", m: [1.5, -1.0, 0.8, 1.3] },
  { id: "rank1", label: "Rank-1 Collapse", m: [1.6, 0.8, 0.8, 0.4] },
  { id: "flipped", label: "Reflection Stretch", m: [1.6, 0.6, 0.6, -1.1] },
];

const STAGES: Array<{ stage: GeoStage; label: string; tex: string }> = [
  { stage: 0, label: "Input", tex: "I" },
  { stage: 1, label: "Rotate Vᵀ", tex: "V^T" },
  { stage: 2, label: "Scale ΣVᵀ", tex: "\\Sigma V^T" },
  { stage: 3, label: "Rotate UΣVᵀ", tex: "A = U\\Sigma V^T" },
];

const PATTERN_6X6: number[][] = [
  [1.0, 0.85, 0.2, 0.15, 0.7, 0.9],
  [0.85, 0.95, 0.65, 0.2, 0.25, 0.7],
  [0.2, 0.65, 1.0, 0.75, 0.2, 0.15],
  [0.15, 0.2, 0.75, 1.0, 0.65, 0.2],
  [0.15, 0.25, 0.2, 0.65, 0.95, 0.85],
  [0.2, 0.15, 0.15, 0.2, 0.85, 1.0],
];

const mul2 = (m: Mat2, x: number, y: number): Vec2 => [m[0] * x + m[1] * y, m[2] * x + m[3] * y];

function svd2x2(m: Mat2): { s1: number; s2: number; v1: Vec2; v2: Vec2; u1: Vec2; u2: Vec2 } {
  const [a, b, c, d] = m;
  const p = a * a + c * c;
  const q = a * b + c * d;
  const r = b * b + d * d;
  const phi = 0.5 * Math.atan2(2 * q, p - r);
  const c0 = Math.cos(phi);
  const s0 = Math.sin(phi);
  const l0 = p * c0 * c0 + 2 * q * c0 * s0 + r * s0 * s0;
  const l1 = p * s0 * s0 - 2 * q * c0 * s0 + r * c0 * c0;
  const v1: Vec2 = l0 >= l1 ? [c0, s0] : [-s0, c0];
  const v2: Vec2 = l0 >= l1 ? [-s0, c0] : [c0, s0];
  const s1 = Math.sqrt(Math.max(0, Math.max(l0, l1)));
  const s2 = Math.sqrt(Math.max(0, Math.min(l0, l1)));
  const av1 = mul2(m, v1[0], v1[1]);
  const av2 = mul2(m, v2[0], v2[1]);
  const u1: Vec2 = s1 > 1e-6 ? [av1[0] / s1, av1[1] / s1] : [1, 0];
  const u2: Vec2 = s2 > 1e-6 ? [av2[0] / s2, av2[1] / s2] : [-u1[1], u1[0]];
  return { s1, s2, v1, v2, u1, u2 };
}

function computeSvd6x6(mat: number[][]): { sigmas: number[]; uCols: number[][]; vCols: number[][] } {
  const n = mat.length;
  const gram = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => mat.reduce((acc, row) => acc + row[i] * row[j], 0)),
  );
  const V: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 14; sweep++) {
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = gram[p][q];
        if (Math.abs(apq) < 1e-12) continue;
        const tau = (gram[q][q] - gram[p][p]) / (2 * apq);
        const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.hypot(1, tau));
        const cs = 1 / Math.hypot(1, t);
        const sn = t * cs;
        for (let i = 0; i < n; i++) {
          const gip = gram[i][p];
          const giq = gram[i][q];
          gram[i][p] = cs * gip - sn * giq;
          gram[i][q] = sn * gip + cs * giq;
          const vip = V[i][p];
          const viq = V[i][q];
          V[i][p] = cs * vip - sn * viq;
          V[i][q] = sn * vip + cs * viq;
        }
        for (let j = 0; j < n; j++) {
          const gpj = gram[p][j];
          const gqj = gram[q][j];
          gram[p][j] = cs * gpj - sn * gqj;
          gram[q][j] = sn * gpj + cs * gqj;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => gram[j][j] - gram[i][i]);
  const sigmas: number[] = [];
  const vCols: number[][] = [];
  const uCols: number[][] = [];
  for (const idx of order) {
    const s = Math.sqrt(Math.max(0, gram[idx][idx]));
    const v = Array.from({ length: n }, (_, r) => V[r][idx]);
    const u = mat.map((row) => (s > 1e-9 ? row.reduce((acc, val, c) => acc + val * v[c], 0) / s : 0));
    sigmas.push(s);
    vCols.push(v);
    uCols.push(u);
  }
  return { sigmas, uCols, vCols };
}

const PW = 264;
const PH = 232;
const PCX = PW / 2;
const PCY = PH / 2;
const PSCALE = 44;

function GeoPanel({ title, mat, v1, v2, l1, l2 }: { title: string; mat: Mat2; v1: Vec2; v2: Vec2; l1: string; l2: string }) {
  const px = (x: number, y: number): Vec2 => [PCX + x * PSCALE, PCY - y * PSCALE];
  const curve = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 84; i++) {
      const t = (i / 84) * Math.PI * 2;
      const [ox, oy] = mul2(mat, Math.cos(t), Math.sin(t));
      const [sx, sy] = px(ox, oy);
      pts.push(`${i === 0 ? "M" : "L"}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    return `${pts.join(" ")} Z`;
  }, [mat]);

  const drawVec = (v: Vec2, color: string, label: string) => {
    const [tx, ty] = px(v[0], v[1]);
    const dx = tx - PCX;
    const dy = ty - PCY;
    const len = Math.hypot(dx, dy);
    if (len < 2.5) return <circle cx={PCX} cy={PCY} r={3.5} fill={color} />;
    const ux = dx / len;
    const uy = dy / len;
    const h = Math.min(9, len * 0.44);
    const hw = h * 0.44;
    const bx = tx - ux * h;
    const by = ty - uy * h;
    const poly = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
    return (
      <g>
        <line x1={PCX} y1={PCY} x2={bx} y2={by} stroke={color} strokeWidth={2.4} strokeLinecap="round" />
        <polygon points={poly} fill={color} />
        <text x={clamp(tx + ux * 15, 22, PW - 22)} y={clamp(ty + uy * 15 + 4, 24, PH - 8)} textAnchor="middle" className="cw-svg-label" fill={color} stroke="var(--cw-stage-bg)" strokeWidth={3.5} strokeLinejoin="round" paintOrder="stroke" fontWeight={600}>
          {label}
        </text>
      </g>
    );
  };

  const n1 = Math.hypot(v1[0], v1[1]);
  const n2 = Math.hypot(v2[0], v2[1]);
  const showOrtho = n1 > 0.25 && n2 > 0.25;
  const sq = 0.22;
  const rPts = showOrtho
    ? [px((v1[0] / n1) * sq, (v1[1] / n1) * sq), px((v1[0] / n1 + v2[0] / n2) * sq, (v1[1] / n1 + v2[1] / n2) * sq), px((v2[0] / n2) * sq, (v2[1] / n2) * sq)]
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(" ")
    : "";

  return (
    <svg viewBox={`0 0 ${PW} ${PH}`} className="cw-svg" style={{ background: "var(--cw-stage-bg)" }} role="img" aria-label={title}>
      {[-2, -1, 1, 2].map((k) => (
        <g key={k}>
          <line x1={PCX + k * PSCALE} y1={0} x2={PCX + k * PSCALE} y2={PH} stroke="var(--cw-grid)" strokeWidth={1} />
          <line x1={0} y1={PCY - k * PSCALE} x2={PW} y2={PCY - k * PSCALE} stroke="var(--cw-grid)" strokeWidth={1} />
        </g>
      ))}
      <line x1={0} y1={PCY} x2={PW} y2={PCY} stroke="var(--cw-axis)" strokeWidth={1} />
      <line x1={PCX} y1={0} x2={PCX} y2={PH} stroke="var(--cw-axis)" strokeWidth={1} />
      <path d={curve} fill="var(--cw-accent-soft)" stroke="var(--foreground)" strokeWidth={1.6} />
      {showOrtho && <polyline points={rPts} fill="none" stroke="var(--cw-positive)" strokeWidth={1.4} />}
      {drawVec(v1, "var(--cw-accent)", l1)}
      {drawVec(v2, "var(--cw-contrast)", l2)}
      <text x={10} y={17} className="cw-svg-tag">{title}</text>
    </svg>
  );
}

function MatrixHeatmap({ matrix, title }: { matrix: number[][]; title: string }) {
  const n = matrix.length;
  const cell = 30;
  const padT = 22;
  const padX = 12;
  return (
    <svg viewBox={`0 0 ${n * cell + padX * 2} ${n * cell + padT + 10}`} className="cw-svg" style={{ background: "var(--cw-stage-bg)" }} role="img" aria-label={title}>
      <text x={padX} y={15} className="cw-svg-tag">{title}</text>
      {matrix.map((row, r) =>
        row.map((val, c) => (
          <rect
            key={`${r}-${c}`}
            x={padX + c * cell}
            y={padT + r * cell}
            width={cell - 1}
            height={cell - 1}
            rx={0}
            fill={`color-mix(in oklab, var(--cw-accent) ${Math.round(clamp(val, 0, 1) * 92)}%, var(--cw-stage-bg))`}
            stroke="var(--cw-hairline)"
            strokeWidth={0.7}
          />
        )),
      )}
    </svg>
  );
}

export function LaSvdCompressorWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<SvdTab>(config?.defaultTab === "lowrank" ? "lowrank" : "geometry");
  const [presetId, setPresetId] = useState<SvdPreset["id"]>("sheared");
  const [stage, setStage] = useState<GeoStage>(3);
  const [rankK, setRankK] = useState<number>(2);

  const preset = GEO_PRESETS.find((p) => p.id === presetId) ?? GEO_PRESETS[0];
  const geo = useMemo(() => svd2x2(preset.m), [preset]);
  const svd6 = useMemo(() => computeSvd6x6(PATTERN_6X6), []);

  const stageMat = useMemo<Mat2>(() => {
    const { v1, v2, s1, s2 } = geo;
    if (stage === 0) return [1, 0, 0, 1];
    if (stage === 1) return [v1[0], v1[1], v2[0], v2[1]];
    if (stage === 2) return [s1 * v1[0], s1 * v1[1], s2 * v2[0], s2 * v2[1]];
    return preset.m;
  }, [geo, stage, preset.m]);

  const outV1 = mul2(stageMat, geo.v1[0], geo.v1[1]);
  const outV2 = mul2(stageMat, geo.v2[0], geo.v2[1]);
  const outL1 = ["v₁", "e₁", "σ₁e₁", "σ₁u₁"][stage];
  const outL2 = ["v₂", "e₂", "σ₂e₂", "σ₂u₂"][stage];

  const { approx6, energyPct, frobErr } = useMemo(() => {
    const n = PATTERN_6X6.length;
    const rec = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let keptSq = 0;
    let totalSq = 0;
    for (let i = 0; i < n; i++) {
      const s2 = svd6.sigmas[i] * svd6.sigmas[i];
      totalSq += s2;
      if (i < rankK) {
        keptSq += s2;
        for (let r = 0; r < n; r++) {
          for (let c = 0; c < n; c++) rec[r][c] += svd6.sigmas[i] * svd6.uCols[i][r] * svd6.vCols[i][c];
        }
      }
    }
    let errSq = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) errSq += (PATTERN_6X6[r][c] - rec[r][c]) ** 2;
    return { approx6: rec, energyPct: totalSq > 0 ? (keptSq / totalSq) * 100 : 100, frobErr: Math.sqrt(errSq) };
  }, [svd6, rankK]);

  const maxSigma = Math.max(1e-6, svd6.sigmas[0] ?? 1);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="SVD lab mode">
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "geometry"} onClick={() => setTab("geometry")}>
          Geometry (<CourseMath tex="A = U\Sigma V^T" />)
        </button>
        <button type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={tab === "lowrank"} onClick={() => setTab("lowrank")}>
          Low-Rank Approximation (6×6)
        </button>
      </div>

      {tab === "geometry" ? (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Matrix preset">
              {GEO_PRESETS.map((p) => (
                <button key={p.id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={p.id === preset.id} onClick={() => setPresetId(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="cw-row" role="group" aria-label="SVD pipeline stage">
              {STAGES.map((s) => (
                <button key={s.stage} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={stage === s.stage} onClick={() => setStage(s.stage)}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-stage" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 1, background: "var(--cw-hairline)" }}>
            <GeoPanel title="Input circle · v₁, v₂" mat={[1, 0, 0, 1]} v1={geo.v1} v2={geo.v2} l1="v₁" l2="v₂" />
            <GeoPanel title={`Output · ${STAGES[stage].label}`} mat={stageMat} v1={outV1} v2={outV2} l1={outL1} l2={outL2} />
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Active stage</span>
              <span className="cw-metric-v cw-accent"><CourseMath tex={STAGES[stage].tex} /></span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Singular values</span>
              <span className="cw-metric-v"><CourseMath tex={`\\sigma_1 = ${fmtNum(geo.s1, 2)},\\; \\sigma_2 = ${fmtNum(cleanZero(geo.s2), 2)}`} /></span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Condition number</span>
              <span className="cw-metric-v">
                <CourseMath tex={geo.s2 > 1e-4 ? `\\kappa(A) = ${(geo.s1 / geo.s2).toFixed(2)}` : "\\kappa(A) = \\infty\\;(\\text{rank } 1)"} />
              </span>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Retained rank <CourseMath tex="k" /></span>
                <span className="cw-control-val"><CourseMath tex={`k = ${rankK} \\;/\\; 6`} /></span>
              </div>
              <input type="range" className="cw-slider" min={1} max={4} step={1} value={rankK} aria-label="Rank k approximation slider" onChange={(e) => setRankK(Number(e.target.value))} />
            </div>
            <div className="cw-row" role="group" aria-label="Quick rank buttons">
              {[1, 2, 3, 4].map((k) => (
                <button key={k} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={rankK === k} onClick={() => setRankK(k)}>
                  Rank {k}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-stage" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 1, background: "var(--cw-hairline)" }}>
            <MatrixHeatmap matrix={PATTERN_6X6} title="Original 6×6 matrix M" />
            <MatrixHeatmap matrix={approx6} title={`Rank-${rankK} approximation Mₖ`} />
          </div>

          <div className="cw-row" style={{ alignItems: "flex-end", gap: 8 }} aria-label="Singular value spectrum">
            {svd6.sigmas.map((s, i) => (
              <div key={i} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                <div style={{ height: 40, display: "flex", alignItems: "flex-end" }}>
                  <div style={{ width: "100%", height: `${Math.max(4, (s / maxSigma) * 100)}%`, background: i < rankK ? "var(--cw-accent)" : "var(--cw-grid)", borderRadius: 0 }} />
                </div>
                <span className="cw-metric-k" style={{ textAlign: "center" }}>
                  <CourseMath tex={`\\sigma_${i + 1}`} /> ({s.toFixed(2)})
                </span>
              </div>
            ))}
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Energy retained</span>
              <span className="cw-metric-v cw-positive">
                <CourseMath tex={`\\frac{\\sum_{i=1}^{${rankK}} \\sigma_i^2}{\\sum \\sigma_i^2} = ${energyPct.toFixed(1)}\\%`} />
              </span>
              <div className="cw-bar-track" aria-hidden="true">
                <div className="cw-bar-fill" style={{ width: `${clamp(energyPct, 0, 100)}%` }} />
              </div>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Frobenius error</span>
              <span className="cw-metric-v cw-contrast"><CourseMath tex={`\\|M - M_${rankK}\\|_F = ${frobErr.toFixed(3)}`} /></span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Terms summed</span>
              <span className="cw-metric-v"><CourseMath tex={`M_${rankK} = \\sum_{i=1}^{${rankK}} \\sigma_i \\mathbf{u}_i \\mathbf{v}_i^T`} /></span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
