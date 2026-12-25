import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, cleanZero, fmtNum, type WidgetProps } from "./calc-plot";

interface EigenLine {
  angleDeg: number;
  lambda: number;
  label: string;
}

interface EigenPreset {
  id: "symmetric" | "shear" | "rotation" | "asymmetric";
  label: string;
  m: [number, number, number, number];
  matrixTex: string;
  eigenTex: string;
  eigenlines: EigenLine[];
  note: string;
}

const S2 = Math.SQRT1_2;

const PRESETS: EigenPreset[] = [
  {
    id: "symmetric",
    label: "Symmetric Stretch",
    m: [1.5, 0.5, 0.5, 1.5],
    matrixTex: "\\begin{pmatrix} 1.5 & 0.5 \\\\ 0.5 & 1.5 \\end{pmatrix}",
    eigenTex: "\\lambda_1 = 2,\\; \\lambda_2 = 1",
    eigenlines: [
      { angleDeg: 45, lambda: 2, label: "λ₁ = 2 (45°)" },
      { angleDeg: 135, lambda: 1, label: "λ₂ = 1 (135°)" },
    ],
    note: "Symmetric matrices always have real eigenvalues and perpendicular eigenlines.",
  },
  {
    id: "shear",
    label: "Shear",
    m: [1, 1, 0, 1],
    matrixTex: "\\begin{pmatrix} 1 & 1 \\\\ 0 & 1 \\end{pmatrix}",
    eigenTex: "\\lambda = 1\\;(\\text{repeated, 1D eigenspace})",
    eigenlines: [{ angleDeg: 0, lambda: 1, label: "λ = 1 (0°)" }],
    note: "A shear has algebraic multiplicity 2 at λ = 1, but only a single invariant horizontal eigenline.",
  },
  {
    id: "rotation",
    label: "45° Rotation",
    m: [S2, -S2, S2, S2],
    matrixTex: "\\frac{\\sqrt{2}}{2}\\begin{pmatrix} 1 & -1 \\\\ 1 & 1 \\end{pmatrix}",
    eigenTex: "\\lambda = \\tfrac{\\sqrt{2}}{2} \\pm \\tfrac{\\sqrt{2}}{2}i\\;(\\text{no real})",
    eigenlines: [],
    note: "Every vector turns by 45° — Av never lands on the line of v in ℝ².",
  },
  {
    id: "asymmetric",
    label: "Asymmetric Distinct",
    m: [1.5, 2, 0, -0.5],
    matrixTex: "\\begin{pmatrix} 1.5 & 2 \\\\ 0 & -0.5 \\end{pmatrix}",
    eigenTex: "\\lambda_1 = 1.5,\\; \\lambda_2 = -0.5",
    eigenlines: [
      { angleDeg: 0, lambda: 1.5, label: "λ₁ = 1.5 (0°)" },
      { angleDeg: 135, lambda: -0.5, label: "λ₂ = −0.5 (135°)" },
    ],
    note: "Distinct real eigenvalues give two non-orthogonal eigenlines; λ₂ = −0.5 reverses direction.",
  },
];

const W = 560;
const H = 316;
const CX = W / 2;
const CY = H / 2;
const SCALE = 54;

const toPx = (x: number, y: number): [number, number] => [CX + x * SCALE, CY - y * SCALE];
const angleDist180 = (a: number, b: number): number => {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
};

function VecArrow({ x, y, color, width, label, offsetPx = 15 }: { x: number; y: number; color: string; width: number; label: string; offsetPx?: number }) {
  const [tx, ty] = toPx(x, y);
  const dx = tx - CX;
  const dy = ty - CY;
  const len = Math.hypot(dx, dy);
  if (len < 3) return <circle cx={CX} cy={CY} r={4} fill={color} />;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(10, len * 0.45);
  const hw = head * 0.44;
  const bx = tx - ux * head;
  const by = ty - uy * head;
  const pts = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
  return (
    <g>
      <line x1={CX} y1={CY} x2={bx} y2={by} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <polygon points={pts} fill={color} />
      <text
        x={clamp(tx + ux * offsetPx, 24, W - 24)}
        y={clamp(ty + uy * offsetPx + 4, 18, H - 10)}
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
    </g>
  );
}

export function LaEigenspaceExplorerWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initialId = PRESETS.find((p) => p.id === config?.defaultPreset)?.id ?? "symmetric";
  const [presetId, setPresetId] = useState<EigenPreset["id"]>(initialId);
  const [thetaDeg, setThetaDeg] = useState<number>(25);
  const [dragging, setDragging] = useState(false);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const [a, b, c, d] = preset.m;

  const rad = (thetaDeg * Math.PI) / 180;
  const vx = Math.cos(rad);
  const vy = Math.sin(rad);
  const avx = a * vx + b * vy;
  const avy = c * vx + d * vy;
  const avNorm = Math.hypot(avx, avy);
  const rayleigh = cleanZero(vx * avx + vy * avy);
  const sinGap = avNorm > 1e-6 ? clamp(Math.abs(vx * avy - vy * avx) / avNorm, 0, 1) : 0;
  const angleGapDeg = (Math.asin(sinGap) * 180) / Math.PI;

  const lockedLine = preset.eigenlines.find((line) => angleDist180(thetaDeg, line.angleDeg) <= 2.5);
  const isAligned = Boolean(lockedLine) || (preset.eigenlines.length > 0 && angleGapDeg <= 2.2);

  const ellipsePath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 96; i++) {
      const t = (i / 96) * Math.PI * 2;
      const [px, py] = toPx(a * Math.cos(t) + b * Math.sin(t), c * Math.cos(t) + d * Math.sin(t));
      pts.push(`${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return `${pts.join(" ")} Z`;
  }, [a, b, c, d]);

  const updateAngleFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    let deg = (Math.atan2(CY - sy, sx - CX) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    for (const line of preset.eigenlines) {
      for (const cand of [line.angleDeg, (line.angleDeg + 180) % 360]) {
        if (Math.abs(((deg - cand + 540) % 360) - 180) <= 3.5) {
          deg = cand;
          break;
        }
      }
    }
    setThetaDeg(((Math.round(deg) % 360) + 360) % 360);
  };

  const [vPx, vPy] = toPx(vx, vy);
  const [avPx, avPy] = toPx(avx, avy);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Matrix presets for eigenspace explorer">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={p.id === preset.id}
            onClick={() => setPresetId(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Probe angle <CourseMath tex="\theta" /> (drag circle or slide)
            </span>
            <span className="cw-control-val"><CourseMath tex={`${thetaDeg}^\\circ`} /></span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0}
            max={360}
            step={1}
            value={thetaDeg}
            aria-label="Probe vector angle theta in degrees"
            onChange={(e) => setThetaDeg(Number(e.target.value) % 360)}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head"><span className="cw-control-label">Jump to real eigenline</span></div>
          <div className="cw-row">
            {preset.eigenlines.length > 0 ? (
              preset.eigenlines.map((line) => (
                <button
                  key={line.angleDeg}
                  type="button"
                  className="cw-btn"
                  style={{ minHeight: 44 }}
                  aria-pressed={lockedLine?.angleDeg === line.angleDeg}
                  onClick={() => setThetaDeg(line.angleDeg)}
                >
                  {line.label}
                </button>
              ))
            ) : (
              <span className="cw-metric-k">No real eigenlines in ℝ²</span>
            )}
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="cw-svg"
          style={{ touchAction: "none", cursor: dragging ? "grabbing" : "grab" }}
          role="img"
          aria-label="Unit circle and image ellipse showing v and Av"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); updateAngleFromPointer(e); }}
          onPointerMove={(e) => { if (dragging) updateAngleFromPointer(e); }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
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

            {preset.eigenlines.map((line) => {
              const lr = (line.angleDeg * Math.PI) / 180;
              const ex = Math.cos(lr) * 340;
              const ey = Math.sin(lr) * 340;
              const active = lockedLine?.angleDeg === line.angleDeg;
              return (
                <line
                  key={line.angleDeg}
                  x1={CX - ex}
                  y1={CY + ey}
                  x2={CX + ex}
                  y2={CY - ey}
                  stroke={active ? "var(--cw-positive)" : "var(--cw-accent-blue)"}
                  strokeWidth={active ? 2.1 : 1.2}
                  strokeDasharray={active ? undefined : "6 5"}
                  opacity={active ? 0.85 : 0.45}
                />
              );
            })}

            <circle cx={CX} cy={CY} r={SCALE} fill="none" stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 3" />
            <path d={ellipsePath} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.2} opacity={0.35} />
            <line x1={CX - vx * 340} y1={CY + vy * 340} x2={CX + vx * 340} y2={CY - vy * 340} stroke="var(--cw-accent)" strokeWidth={1} strokeDasharray="2 4" opacity={0.45} />

            {isAligned && (
              <circle cx={avPx} cy={avPy} r={12} fill="color-mix(in oklab, var(--cw-positive) 22%, transparent)" stroke="var(--cw-positive)" strokeWidth={1.5} />
            )}
            <VecArrow x={avx} y={avy} color={isAligned ? "var(--cw-positive)" : "var(--cw-contrast)"} width={2.6} label="Av" offsetPx={17} />
            <VecArrow x={vx} y={vy} color="var(--cw-accent)" width={2.2} label="v" offsetPx={14} />
            <circle cx={vPx} cy={vPy} r={5} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={2} />
          </g>

          <text x={W - 12} y={18} textAnchor="end" className="cw-svg-tag" fill={isAligned ? "var(--cw-positive)" : "var(--muted-foreground)"}>
            {isAligned && lockedLine ? `Eigenline locked · Av = ${lockedLine.lambda}v` : `Collinearity gap ${angleGapDeg.toFixed(1)}°`}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Matrix</span>
          <span className="cw-metric-v"><CourseMath tex={`A = ${preset.matrixTex}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Rayleigh quotient</span>
          <span className={`cw-metric-v ${isAligned ? "cw-positive" : "cw-accent"}`}>
            <CourseMath tex={`\\frac{\\mathbf{v}^T A \\mathbf{v}}{\\mathbf{v}^T \\mathbf{v}} = ${fmtNum(rayleigh, 3)}`} />
          </span>
          <span className="cw-metric-k">{isAligned ? "Exact eigenvalue λ on this eigenline" : "Equals λ whenever Av ∥ v"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Spectrum of A</span>
          <span className="cw-metric-v"><CourseMath tex={preset.eigenTex} /></span>
        </div>
      </div>

      <p className="cw-note">{preset.note}</p>
    </div>
  );
}
