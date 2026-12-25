import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, fmtNum, type WidgetProps } from "./calc-plot";

type FieldPresetId = "dipole" | "like" | "quadrupole" | "plates";

interface PointCharge {
  x: number;
  y: number;
  q: number;
}

interface FieldPreset {
  id: FieldPresetId;
  label: string;
  tex: string;
  q1: number;
  q2: number;
  probe: [number, number];
  build: (q1: number, q2: number) => PointCharge[];
}

const KE = 8.98755; // k_e * 1e-6 C -> kN/C at 1 m, kV at 1 m
const X_MIN = -3.0;
const X_MAX = 3.0;
const Y_MIN = -1.8;
const Y_MAX = 1.8;
const SVG_W = 640;
const SVG_H = 384;

const sx = (x: number) => ((x - X_MIN) / (X_MAX - X_MIN)) * SVG_W;
const sy = (y: number) => ((Y_MAX - y) / (Y_MAX - Y_MIN)) * SVG_H;
const invX = (px: number) => X_MIN + (px / SVG_W) * (X_MAX - X_MIN);
const invY = (py: number) => Y_MAX - (py / SVG_H) * (Y_MAX - Y_MIN);

const PRESETS: FieldPreset[] = [
  {
    id: "dipole",
    label: "Dipole",
    tex: "+q / -q",
    q1: 2,
    q2: -2,
    probe: [0, 0.85],
    build: (q1, q2) => [{ x: -1.2, y: 0, q: q1 }, { x: 1.2, y: 0, q: q2 }],
  },
  {
    id: "like",
    label: "Like Pair",
    tex: "+q / +q",
    q1: 2,
    q2: 2,
    probe: [0.45, 0.7],
    build: (q1, q2) => [{ x: -1.2, y: 0, q: q1 }, { x: 1.2, y: 0, q: q2 }],
  },
  {
    id: "quadrupole",
    label: "Quadrupole",
    tex: "4\\text{-pole}",
    q1: 2,
    q2: -2,
    probe: [0.25, 0.2],
    build: (q1, q2) => [
      { x: -1.1, y: 0.85, q: q1 },
      { x: 1.1, y: -0.85, q: q1 },
      { x: 1.1, y: 0.85, q: q2 },
      { x: -1.1, y: -0.85, q: q2 },
    ],
  },
  {
    id: "plates",
    label: "Parallel Plates",
    tex: "\\parallel\\text{Plates}",
    q1: 2,
    q2: -2,
    probe: [0, 0.3],
    build: (q1, q2) => {
      const ys = [-1.0, -0.5, 0, 0.5, 1.0];
      return [...ys.map((y) => ({ x: -1.35, y, q: q1 * 0.4 })), ...ys.map((y) => ({ x: 1.35, y, q: q2 * 0.4 }))];
    },
  },
];

function evalField(charges: PointCharge[], x: number, y: number) {
  let ex = 0;
  let ey = 0;
  let v = 0;
  let minD = Infinity;
  for (const c of charges) {
    const dx = x - c.x;
    const dy = y - c.y;
    const d2 = dx * dx + dy * dy;
    const d = Math.sqrt(d2);
    if (d < minD) minD = d;
    const soft2 = d2 + 0.045;
    const soft = Math.sqrt(soft2);
    const factor = (KE * c.q) / (soft2 * soft);
    ex += factor * dx;
    ey += factor * dy;
    v += (KE * c.q) / soft;
  }
  return { ex, ey, v, minD };
}

function buildEquipotentials(charges: PointCharge[]) {
  const nx = 32;
  const ny = 20;
  const vals: number[][] = [];
  const near: boolean[][] = [];
  for (let j = 0; j <= ny; j++) {
    const y = Y_MIN + ((Y_MAX - Y_MIN) * j) / ny;
    const vRow: number[] = [];
    const nRow: boolean[] = [];
    for (let i = 0; i <= nx; i++) {
      const res = evalField(charges, X_MIN + ((X_MAX - X_MIN) * i) / nx, y);
      vRow.push(res.v);
      nRow.push(res.minD < 0.28);
    }
    vals.push(vRow);
    near.push(nRow);
  }
  const pos: string[] = [];
  const neg: string[] = [];
  const zero: string[] = [];
  for (const lv of [-24, -12, -5.5, -2, 0, 2, 5.5, 12, 24]) {
    const bucket = lv > 0 ? pos : lv < 0 ? neg : zero;
    for (let j = 0; j < ny; j++) {
      const y0 = Y_MIN + ((Y_MAX - Y_MIN) * j) / ny;
      const y1 = Y_MIN + ((Y_MAX - Y_MIN) * (j + 1)) / ny;
      for (let i = 0; i < nx; i++) {
        if (near[j][i] || near[j][i + 1] || near[j + 1][i] || near[j + 1][i + 1]) continue;
        const x0 = X_MIN + ((X_MAX - X_MIN) * i) / nx;
        const x1 = X_MIN + ((X_MAX - X_MIN) * (i + 1)) / nx;
        const v00 = vals[j][i] - lv;
        const v10 = vals[j][i + 1] - lv;
        const v11 = vals[j + 1][i + 1] - lv;
        const v01 = vals[j + 1][i] - lv;
        const pts: Array<[number, number]> = [];
        if (v00 * v10 < 0) pts.push([x0 + ((x1 - x0) * -v00) / (v10 - v00), y0]);
        if (v10 * v11 < 0) pts.push([x1, y0 + ((y1 - y0) * -v10) / (v11 - v10)]);
        if (v11 * v01 < 0) pts.push([x1 + ((x0 - x1) * -v11) / (v01 - v11), y1]);
        if (v01 * v00 < 0) pts.push([x0, y1 + ((y0 - y1) * -v01) / (v00 - v01)]);
        for (let k = 0; k + 1 < pts.length; k += 2) {
          bucket.push(`M${sx(pts[k][0]).toFixed(1)},${sy(pts[k][1]).toFixed(1)}L${sx(pts[k + 1][0]).toFixed(1)},${sy(pts[k + 1][1]).toFixed(1)}`);
        }
      }
    }
  }
  return { pos: pos.join(""), neg: neg.join(""), zero: zero.join("") };
}

function makeArrow(x1: number, y1: number, x2: number, y2: number, ux: number, uy: number, head: number) {
  const hx1 = x2 - ux * head - uy * (head * 0.55);
  const hy1 = y2 - uy * head + ux * (head * 0.55);
  const hx2 = x2 - ux * head + uy * (head * 0.55);
  const hy2 = y2 - uy * head - ux * (head * 0.55);
  return { x1, y1, x2, y2, headD: `M${hx1.toFixed(1)},${hy1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}L${hx2.toFixed(1)},${hy2.toFixed(1)}` };
}

export function EmFieldSandboxWidget({ config }: WidgetProps) {
  const initialId: FieldPresetId =
    typeof config?.defaultPreset === "string" && PRESETS.some((p) => p.id === config.defaultPreset)
      ? (config.defaultPreset as FieldPresetId)
      : "dipole";
  const initPreset = PRESETS.find((p) => p.id === initialId) ?? PRESETS[0];

  const [presetId, setPresetId] = useState<FieldPresetId>(initPreset.id);
  const [q1, setQ1] = useState(initPreset.q1);
  const [q2, setQ2] = useState(initPreset.q2);
  const [probeX, setProbeX] = useState(initPreset.probe[0]);
  const [probeY, setProbeY] = useState(initPreset.probe[1]);
  const [dragging, setDragging] = useState(false);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const charges = useMemo(() => preset.build(q1, q2), [preset, q1, q2]);
  const contours = useMemo(() => buildEquipotentials(charges), [charges]);

  const vectors = useMemo(() => {
    const items: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; headD: string; opacity: number }> = [];
    for (let gy = -1.44; gy <= 1.45; gy += 0.48) {
      for (let gx = -2.64; gx <= 2.65; gx += 0.44) {
        const res = evalField(charges, gx, gy);
        if (res.minD < 0.34) continue;
        const mag = Math.hypot(res.ex, res.ey);
        if (mag < 0.08) continue;
        const ux = res.ex / mag;
        const uy = -res.ey / mag;
        const len = clamp(Math.log10(1 + mag * 0.45) * 14.5, 6.5, 21);
        const cx = sx(gx);
        const cy = sy(gy);
        const opacity = clamp(0.28 + Math.log10(1 + mag * 0.35) * 0.46, 0.26, 0.88);
        items.push({ key: `${gx.toFixed(2)}_${gy.toFixed(2)}`, ...makeArrow(cx - ux * len * 0.45, cy - uy * len * 0.45, cx + ux * len * 0.55, cy + uy * len * 0.55, ux, uy, 4.4), opacity });
      }
    }
    return items;
  }, [charges]);

  const probe = useMemo(() => evalField(charges, probeX, probeY), [charges, probeX, probeY]);
  const eMag = Math.hypot(probe.ex, probe.ey);
  const eAngleDeg = eMag > 1e-4 ? (Math.atan2(probe.ey, probe.ex) * 180) / Math.PI : 0;
  const probeArrow = useMemo(() => {
    if (eMag < 0.05) return null;
    const ux = probe.ex / eMag;
    const uy = -probe.ey / eMag;
    const len = clamp(Math.log10(1 + eMag * 0.5) * 26, 14, 48);
    const x1 = sx(probeX);
    const y1 = sy(probeY);
    return makeArrow(x1, y1, x1 + ux * len, y1 + uy * len, ux, uy, 7);
  }, [probe, eMag, probeX, probeY]);

  const moveProbe = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * SVG_W;
    const py = ((e.clientY - rect.top) / rect.height) * SVG_H;
    setProbeX(Math.round(clamp(invX(px), -2.6, 2.6) * 20) / 20);
    setProbeY(Math.round(clamp(invY(py), -1.5, 1.5) * 20) / 20);
  };

  const selectPreset = (p: FieldPreset) => {
    setPresetId(p.id);
    setQ1(p.q1);
    setQ2(p.q2);
    setProbeX(p.probe[0]);
    setProbeY(p.probe[1]);
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Electrostatic charge configurations">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={p.id === preset.id} onClick={() => selectPreset(p)}>
            <span>{p.label}</span>
            <CourseMath tex={p.tex} />
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Charge <CourseMath tex="q_1" /></span>
            <span className="cw-control-val">{q1 >= 0 ? `+${q1.toFixed(1)}` : q1.toFixed(1)} μC</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={-3} max={3} step={0.5} value={q1} aria-label="Charge q1 in microcoulombs" onChange={(e) => setQ1(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Charge <CourseMath tex="q_2" /></span>
            <span className="cw-control-val">{q2 >= 0 ? `+${q2.toFixed(1)}` : q2.toFixed(1)} μC</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={-3} max={3} step={0.5} value={q2} aria-label="Charge q2 in microcoulombs" onChange={(e) => setQ2(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Probe <CourseMath tex="x_p" /> (or tap stage)</span>
            <span className="cw-control-val">{fmtNum(probeX, 2)} m</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={-2.6} max={2.6} step={0.05} value={probeX} aria-label="Test probe x coordinate" onChange={(e) => setProbeX(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Probe <CourseMath tex="y_p" /></span>
            <span className="cw-control-val">{fmtNum(probeY, 2)} m</span>
          </div>
          <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={-1.5} max={1.5} step={0.05} value={probeY} aria-label="Test probe y coordinate" onChange={(e) => setProbeY(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="cw-svg"
          style={{ cursor: "crosshair", touchAction: "none" }}
          role="img"
          aria-label="2D electric field vector map and equipotential contours"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            moveProbe(e);
          }}
          onPointerMove={(e) => {
            if (dragging) moveProbe(e);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <line x1={0} x2={SVG_W} y1={sy(0)} y2={sy(0)} stroke="var(--cw-grid)" strokeWidth={1} />
          <line x1={sx(0)} x2={sx(0)} y1={0} y2={SVG_H} stroke="var(--cw-grid)" strokeWidth={1} />

          {contours.pos && <path d={contours.pos} fill="none" stroke="var(--cw-contrast)" strokeWidth={1} opacity={0.34} />}
          {contours.neg && <path d={contours.neg} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={1} opacity={0.34} />}
          {contours.zero && <path d={contours.zero} fill="none" stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 4" opacity={0.7} />}

          {preset.id === "plates" && (
            <>
              <line x1={sx(-1.35)} x2={sx(-1.35)} y1={sy(1.18)} y2={sy(-1.18)} stroke="var(--cw-axis)" strokeWidth={4} strokeLinecap="round" opacity={0.45} />
              <line x1={sx(1.35)} x2={sx(1.35)} y1={sy(1.18)} y2={sy(-1.18)} stroke="var(--cw-axis)" strokeWidth={4} strokeLinecap="round" opacity={0.45} />
            </>
          )}

          {vectors.map((v) => (
            <g key={v.key} stroke="var(--foreground)" opacity={v.opacity} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round">
              <line x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2} />
              <path d={v.headD} fill="none" />
            </g>
          ))}

          {charges.map((c, idx) => {
            const fillVar = c.q > 0 ? "var(--cw-contrast)" : c.q < 0 ? "var(--cw-accent-blue)" : "var(--muted-foreground)";
            const radius = preset.id === "plates" ? 8.5 : 13;
            return (
              <g key={idx}>
                <circle cx={sx(c.x)} cy={sy(c.y)} r={radius} fill={fillVar} stroke="var(--card)" strokeWidth={2} />
                <text x={sx(c.x)} y={sy(c.y) + 4.5} textAnchor="middle" fill="var(--card)" fontSize={preset.id === "plates" ? 12 : 15} fontWeight={700}>
                  {c.q > 0 ? "+" : c.q < 0 ? "−" : "0"}
                </text>
              </g>
            );
          })}

          {probeArrow && (
            <g stroke="var(--cw-accent)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
              <line x1={probeArrow.x1} y1={probeArrow.y1} x2={probeArrow.x2} y2={probeArrow.y2} />
              <path d={probeArrow.headD} fill="none" />
            </g>
          )}
          <circle cx={sx(probeX)} cy={sy(probeY)} r={7} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={2.4} />
          <circle cx={sx(probeX)} cy={sy(probeY)} r={2.2} fill="var(--cw-accent)" />
          <text x={clamp(sx(probeX) + 12, 16, SVG_W - 76)} y={clamp(sy(probeY) - 10, 18, SVG_H - 10)} className="cw-svg-tag" fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={3.5} paintOrder="stroke">
            Probe P
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Field magnitude <CourseMath tex="|\mathbf{E}|" /></span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`${fmtNum(eMag, 2)}\\;\\text{kN/C}`} /></span>
          <span className="cw-metric-k">Direction <CourseMath tex={`\\theta = ${eAngleDeg.toFixed(0)}^\\circ`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Electric potential <CourseMath tex="V(P)" /></span>
          <span className={`cw-metric-v ${probe.v >= 0 ? "cw-contrast" : "cw-accent"}`}>
            <CourseMath tex={`${probe.v >= 0 ? "+" : ""}${fmtNum(probe.v, 2)}\\;\\text{kV}`} />
          </span>
          <span className="cw-metric-k">Contours: equipotential slices</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Probe coordinates</span>
          <span className="cw-metric-v"><CourseMath tex={`(${fmtNum(probeX, 2)},\\;${fmtNum(probeY, 2)})\\;\\text{m}`} /></span>
          <span className="cw-metric-k"><CourseMath tex="\mathbf{E} = -\nabla V" /> (always ⊥ contours)</span>
        </div>
      </div>
    </div>
  );
}
