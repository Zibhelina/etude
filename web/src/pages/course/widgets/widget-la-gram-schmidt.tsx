import { useId, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, cleanZero, fmtNum, type WidgetProps } from "./calc-plot";

type GsStep = 1 | 2 | 3 | 4;

const STEPS: Array<{ step: GsStep; label: string }> = [
  { step: 1, label: "Step 1: Normalize e₁" },
  { step: 2, label: "Step 2: Project v₂ onto e₁" },
  { step: 3, label: "Step 3: Subtract projection (u₂)" },
  { step: 4, label: "Step 4: Orthonormal Q & R" },
];

const W = 560;
const H = 316;
const CX = W / 2;
const CY = H / 2;
const SCALE = 52;
const toPx = (x: number, y: number): [number, number] => [CX + x * SCALE, CY - y * SCALE];

function Vec({
  x2,
  y2,
  color,
  width = 2.2,
  dashed = false,
  opacity = 1,
  label,
}: {
  x2: number;
  y2: number;
  color: string;
  width?: number;
  dashed?: boolean;
  opacity?: number;
  label?: string;
}) {
  const [tx, ty] = toPx(x2, y2);
  const dx = tx - CX;
  const dy = ty - CY;
  const len = Math.hypot(dx, dy);
  if (len < 3) return null;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(9.5, len * 0.42);
  const hw = head * 0.44;
  const bx = tx - ux * head;
  const by = ty - uy * head;
  const pts = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
  return (
    <g opacity={opacity}>
      <line x1={CX} y1={CY} x2={bx} y2={by} stroke={color} strokeWidth={width} strokeDasharray={dashed ? "4 3" : undefined} strokeLinecap="round" />
      <polygon points={pts} fill={color} />
      {label && (
        <text
          x={clamp(tx + ux * 15, 22, W - 22)}
          y={clamp(ty + uy * 15 + 4, 16, H - 10)}
          textAnchor="middle"
          className="cw-svg-label"
          fill={color}
          stroke="var(--cw-stage-bg)"
          strokeWidth={3.5}
          strokeLinejoin="round"
          paintOrder="stroke"
          fontWeight={600}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function RightAngleMark({ ox, oy, ax, ay, bx, by }: { ox: number; oy: number; ax: number; ay: number; bx: number; by: number }) {
  const s = 0.24;
  const pts = [toPx(ox + s * ax, oy + s * ay), toPx(ox + s * (ax + bx), oy + s * (ay + by)), toPx(ox + s * bx, oy + s * by)]
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  return <polyline points={pts} fill="none" stroke="var(--cw-positive)" strokeWidth={1.6} />;
}

export function LaGramSchmidtLabWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initStep: GsStep =
    config?.defaultStep === 1 || config?.defaultStep === 2 || config?.defaultStep === 3 || config?.defaultStep === 4
      ? config.defaultStep
      : 4;

  const [step, setStep] = useState<GsStep>(initStep);
  const [len1, setLen1] = useState(2.2);
  const [deg1, setDeg1] = useState(18);
  const [len2, setLen2] = useState(2.1);
  const [deg2, setDeg2] = useState(72);
  const [dragVec, setDragVec] = useState<null | 1 | 2>(null);

  const r1 = (deg1 * Math.PI) / 180;
  const r2 = (deg2 * Math.PI) / 180;
  const v1x = len1 * Math.cos(r1);
  const v1y = len1 * Math.sin(r1);
  const v2x = len2 * Math.cos(r2);
  const v2y = len2 * Math.sin(r2);

  const r11 = Math.hypot(v1x, v1y);
  const e1x = v1x / r11;
  const e1y = v1y / r11;
  const r12 = cleanZero(e1x * v2x + e1y * v2y);
  const projX = r12 * e1x;
  const projY = r12 * e1y;
  const u2x = v2x - projX;
  const u2y = v2y - projY;
  const r22 = Math.hypot(u2x, u2y);
  const collinear = r22 < 0.05;
  const e2x = collinear ? -e1y : u2x / r22;
  const e2y = collinear ? e1x : u2y / r22;
  const dotCheck = cleanZero(e1x * e2x + e1y * e2y);

  const [v1Px, v1Py] = toPx(v1x, v1y);
  const [v2Px, v2Py] = toPx(v2x, v2y);
  const [projPx, projPy] = toPx(projX, projY);

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    const d1 = Math.hypot(sx - v1Px, sy - v1Py);
    const d2 = Math.hypot(sx - v2Px, sy - v2Py);
    if (Math.min(d1, d2) > 32) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragVec(d1 <= d2 ? 1 : 2);
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragVec) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const wx = (((e.clientX - rect.left) / rect.width) * W - CX) / SCALE;
    const wy = (CY - ((e.clientY - rect.top) / rect.height) * H) / SCALE;
    const norm = Math.round(clamp(Math.hypot(wx, wy), 0.8, 2.8) * 10) / 10;
    const deg = (((Math.round((Math.atan2(wy, wx) * 180) / Math.PI) % 360) + 360) % 360);
    if (dragVec === 1) {
      setLen1(norm);
      setDeg1(deg);
    } else {
      setLen2(norm);
      setDeg2(deg);
    }
  };

  const stepFormulaTex =
    step === 1
      ? `\\mathbf{e}_1 = \\frac{\\mathbf{v}_1}{\\|\\mathbf{v}_1\\|} = \\begin{pmatrix} ${fmtNum(e1x, 2)} \\\\ ${fmtNum(e1y, 2)} \\end{pmatrix}`
      : step === 2
        ? `\\operatorname{proj}_{\\mathbf{e}_1}(\\mathbf{v}_2) = (\\mathbf{e}_1 \\cdot \\mathbf{v}_2)\\mathbf{e}_1 = ${fmtNum(r12, 2)}\\,\\mathbf{e}_1`
        : step === 3
          ? `\\mathbf{u}_2 = \\mathbf{v}_2 - r_{12}\\mathbf{e}_1 = \\begin{pmatrix} ${fmtNum(u2x, 2)} \\\\ ${fmtNum(u2y, 2)} \\end{pmatrix}`
          : `\\mathbf{e}_2 = \\frac{\\mathbf{u}_2}{\\|\\mathbf{u}_2\\|},\\quad \\mathbf{e}_1 \\cdot \\mathbf{e}_2 = ${fmtNum(dotCheck, 3)}`;

  const qTex = collinear
    ? "Q\\;\\text{undefined (collinear)}"
    : `Q = \\begin{pmatrix} ${fmtNum(e1x, 2)} & ${fmtNum(e2x, 2)} \\\\ ${fmtNum(e1y, 2)} & ${fmtNum(e2y, 2)} \\end{pmatrix}`;
  const rTex = `R = \\begin{pmatrix} ${fmtNum(r11, 2)} & ${fmtNum(r12, 2)} \\\\ 0 & ${fmtNum(collinear ? 0 : r22, 2)} \\end{pmatrix}`;

  const controls = [
    { id: "l1", label: "Length", tex: "\\|\\mathbf{v}_1\\|", val: len1, disp: len1.toFixed(1), min: 0.8, max: 2.8, step: 0.1, set: setLen1 },
    { id: "d1", label: "Angle", tex: "\\theta_1", val: deg1, disp: `${deg1}°`, min: 0, max: 355, step: 1, set: setDeg1 },
    { id: "l2", label: "Length", tex: "\\|\\mathbf{v}_2\\|", val: len2, disp: len2.toFixed(1), min: 0.8, max: 2.8, step: 0.1, set: setLen2 },
    { id: "d2", label: "Angle", tex: "\\theta_2", val: deg2, disp: `${deg2}°`, min: 0, max: 355, step: 1, set: setDeg2 },
  ];

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Gram-Schmidt steps">
        {STEPS.map((s) => (
          <button
            key={s.step}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={s.step === step}
            onClick={() => setStep(s.step)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="cw-controls" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {controls.map((ctrl) => (
          <div key={ctrl.id} className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                {ctrl.label} <CourseMath tex={ctrl.tex} />
              </span>
              <span className="cw-control-val">{ctrl.disp}</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              min={ctrl.min}
              max={ctrl.max}
              step={ctrl.step}
              value={ctrl.val}
              aria-label={`${ctrl.label} ${ctrl.id}`}
              onChange={(e) => ctrl.set(Number(e.target.value))}
            />
          </div>
        ))}
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="cw-svg"
          style={{ touchAction: "none", cursor: dragVec ? "grabbing" : "grab" }}
          role="img"
          aria-label="Gram-Schmidt orthogonalization diagram in R2"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragVec(null)}
          onPointerCancel={() => setDragVec(null)}
        >
          <defs>
            <clipPath id={clipId}><rect x={0} y={0} width={W} height={H} /></clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            {[-4, -3, -2, -1, 1, 2, 3, 4].map((k) => (
              <g key={k}>
                <line x1={CX + k * SCALE} y1={0} x2={CX + k * SCALE} y2={H} stroke="var(--cw-grid)" strokeWidth={1} />
                <line x1={0} y1={CY - k * SCALE} x2={W} y2={CY - k * SCALE} stroke="var(--cw-grid)" strokeWidth={1} />
              </g>
            ))}
            <line x1={0} y1={CY} x2={W} y2={CY} stroke="var(--cw-axis)" strokeWidth={1.1} />
            <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--cw-axis)" strokeWidth={1.1} />
            <circle cx={CX} cy={CY} r={SCALE} fill="none" stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" opacity={0.7} />
            <line x1={CX - e1x * 340} y1={CY + e1y * 340} x2={CX + e1x * 340} y2={CY - e1y * 340} stroke="var(--cw-accent)" strokeWidth={1} strokeDasharray="4 4" opacity={0.35} />

            <Vec x2={v1x} y2={v1y} color="var(--muted-foreground)" width={1.8} opacity={0.72} label="v₁" />
            <Vec x2={v2x} y2={v2y} color="var(--muted-foreground)" width={1.8} opacity={0.72} label="v₂" />

            {step >= 2 && !collinear && (
              <>
                <Vec x2={projX} y2={projY} color="var(--cw-contrast)" width={2.3} label="proj" />
                <line x1={projPx} y1={projPy} x2={v2Px} y2={v2Py} stroke="var(--cw-positive)" strokeWidth={1.6} strokeDasharray="4 3" />
                {step === 2 && (
                  <RightAngleMark ox={projX} oy={projY} ax={r12 >= 0 ? -e1x : e1x} ay={r12 >= 0 ? -e1y : e1y} bx={e2x} by={e2y} />
                )}
              </>
            )}

            {step >= 3 && !collinear && (
              <>
                <RightAngleMark ox={0} oy={0} ax={e1x} ay={e1y} bx={e2x} by={e2y} />
                <Vec
                  x2={u2x}
                  y2={u2y}
                  color="var(--cw-positive)"
                  width={step === 3 ? 2.6 : 1.7}
                  dashed={step === 4}
                  opacity={step === 4 ? 0.55 : 1}
                  label={step === 3 ? "u₂" : undefined}
                />
              </>
            )}

            <Vec x2={e1x} y2={e1y} color="var(--cw-accent)" width={2.7} label="e₁" />
            {step === 4 && !collinear && <Vec x2={e2x} y2={e2y} color="var(--cw-positive)" width={2.7} label="e₂" />}

            <circle cx={v1Px} cy={v1Py} r={14} fill="transparent" />
            <circle cx={v2Px} cy={v2Py} r={14} fill="transparent" />
            <circle cx={v1Px} cy={v1Py} r={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.5} />
            <circle cx={v2Px} cy={v2Py} r={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.5} />
          </g>
          <text x={12} y={18} className="cw-svg-tag">Drag v₁ / v₂ tips or adjust sliders</text>
          {collinear && <text x={W - 12} y={18} textAnchor="end" className="cw-svg-tag" fill="var(--cw-negative)">Collinear — separate v₁ and v₂</text>}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Active step ({step}/4)</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={stepFormulaTex} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Orthonormal basis Q</span>
          <span className={`cw-metric-v ${collinear ? "cw-negative" : "cw-positive"}`}><CourseMath tex={qTex} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Upper-triangular R (A = QR)</span>
          <span className="cw-metric-v"><CourseMath tex={rTex} /></span>
        </div>
      </div>
    </div>
  );
}
