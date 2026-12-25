import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, cleanZero, fmtNum, type WidgetProps } from "./calc-plot";

interface TransformPreset {
  id: "shear" | "rotation" | "projection" | "reflection" | "stretch";
  label: string;
  a: number;
  b: number;
  c: number;
  d: number;
}

const PRESETS: TransformPreset[] = [
  { id: "shear", label: "Shear", a: 1, b: 1, c: 0, d: 1 },
  { id: "rotation", label: "Rotation", a: 0.8, b: -0.6, c: 0.6, d: 0.8 },
  { id: "projection", label: "Projection", a: 0.8, b: 0.4, c: 0.4, d: 0.2 },
  { id: "reflection", label: "Reflection", a: 0.8, b: 0.6, c: 0.6, d: -0.8 },
  { id: "stretch", label: "Stretch", a: 1.8, b: 0, c: 0, d: 0.6 },
];

const W = 560;
const H = 316;
const CX = W / 2;
const CY = H / 2;
const SCALE = 46;
const GRID_RANGE = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
const WARP_RANGE = [-10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const toPx = (x: number, y: number): [number, number] => [CX + x * SCALE, CY - y * SCALE];
const snap05 = (v: number): number => Math.round(clamp(v, -2.5, 2.5) * 20) / 20;

function Arrow({ x, y, color, label }: { x: number; y: number; color: string; label: string }) {
  const [tx, ty] = toPx(x, y);
  const dx = tx - CX;
  const dy = ty - CY;
  const len = Math.hypot(dx, dy);
  if (len < 3) return <circle cx={CX} cy={CY} r={3.5} fill={color} />;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(10, len * 0.45);
  const hw = head * 0.44;
  const bx = tx - ux * head;
  const by = ty - uy * head;
  const pts = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
  return (
    <g>
      <line x1={CX} y1={CY} x2={bx} y2={by} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      <polygon points={pts} fill={color} />
      <text
        x={clamp(tx + ux * 15, 26, W - 26)}
        y={clamp(ty + uy * 15 + 4, 18, H - 10)}
        textAnchor="middle"
        className="cw-svg-label"
        style={{ fill: color, fontWeight: 600 }}
        stroke="var(--cw-stage-bg)"
        strokeWidth={3.5}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {label}
      </text>
    </g>
  );
}

export function LaTransformGridWidget({ config }: WidgetProps) {
  const initial = PRESETS.find((p) => p.id === config?.defaultPreset) ?? PRESETS[0];

  const [a, setA] = useState(initial.a);
  const [b, setB] = useState(initial.b);
  const [c, setC] = useState(initial.c);
  const [d, setD] = useState(initial.d);
  const [dragCol, setDragCol] = useState<null | 1 | 2>(null);

  const det = cleanZero(a * d - b * c);
  const trace = cleanZero(a + d);
  const maxEntry = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  const rank = maxEntry < 1e-3 ? 0 : Math.abs(det) < 1e-3 ? 1 : 2;
  const nullity = 2 - rank;

  const activePreset = PRESETS.find(
    (p) => Math.abs(p.a - a) < 1e-3 && Math.abs(p.b - b) < 1e-3 && Math.abs(p.c - c) < 1e-3 && Math.abs(p.d - d) < 1e-3,
  );

  // Batch warped grid lines into 2 paths using strokeOpacity (avoids Skia saveLayer tile seams from element opacity)
  const warpedPaths = useMemo(() => {
    const minor: string[] = [];
    const major: string[] = [];
    const ext = 14;
    for (const k of WARP_RANGE) {
      const target = k === 0 ? major : minor;
      const [vx1, vy1] = toPx(a * k - b * ext, c * k - d * ext);
      const [vx2, vy2] = toPx(a * k + b * ext, c * k + d * ext);
      target.push(`M${vx1.toFixed(1)},${vy1.toFixed(1)}L${vx2.toFixed(1)},${vy2.toFixed(1)}`);
      const [hx1, hy1] = toPx(-a * ext + b * k, -c * ext + d * k);
      const [hx2, hy2] = toPx(a * ext + b * k, c * ext + d * k);
      target.push(`M${hx1.toFixed(1)},${hy1.toFixed(1)}L${hx2.toFixed(1)},${hy2.toFixed(1)}`);
    }
    return { minor: minor.join(""), major: major.join("") };
  }, [a, b, c, d]);

  const paraPoints = useMemo(
    () => [toPx(0, 0), toPx(a, c), toPx(a + b, c + d), toPx(b, d)].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
    [a, b, c, d],
  );

  const flipped = det < -1e-3;
  const singular = Math.abs(det) <= 1e-3;
  const paraFill = flipped
    ? "color-mix(in oklab, var(--cw-negative) 24%, transparent)"
    : singular
      ? "color-mix(in oklab, var(--cw-contrast) 22%, transparent)"
      : "color-mix(in oklab, var(--cw-accent) 22%, transparent)";
  const paraStroke = flipped ? "var(--cw-negative)" : singular ? "var(--cw-contrast)" : "var(--cw-accent)";

  const svgPos = (e: ReactPointerEvent<SVGSVGElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * W, ((e.clientY - rect.top) / rect.height) * H];
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const [sx, sy] = svgPos(e);
    const [e1x, e1y] = toPx(a, c);
    const [e2x, e2y] = toPx(b, d);
    const d1 = Math.hypot(sx - e1x, sy - e1y);
    const d2 = Math.hypot(sx - e2x, sy - e2y);
    if (Math.min(d1, d2) > 30) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragCol(d1 <= d2 ? 1 : 2);
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragCol) return;
    const [sx, sy] = svgPos(e);
    const wx = snap05((sx - CX) / SCALE);
    const wy = snap05((CY - sy) / SCALE);
    if (dragCol === 1) {
      setA(wx);
      setC(wy);
    } else {
      setB(wx);
      setD(wy);
    }
  };

  const sliders = [
    { id: "a", tex: "a\\;(A\\mathbf{e}_1)_x", val: a, set: setA, tone: "var(--cw-accent)" },
    { id: "b", tex: "b\\;(A\\mathbf{e}_2)_x", val: b, set: setB, tone: "var(--cw-contrast)" },
    { id: "c", tex: "c\\;(A\\mathbf{e}_1)_y", val: c, set: setC, tone: "var(--cw-accent)" },
    { id: "d", tex: "d\\;(A\\mathbf{e}_2)_y", val: d, set: setD, tone: "var(--cw-contrast)" },
  ];

  const [e1Px, e1Py] = toPx(a, c);
  const [e2Px, e2Py] = toPx(b, d);
  const matrixTex = `A = \\begin{pmatrix} ${fmtNum(a, 2)} & ${fmtNum(b, 2)} \\\\ ${fmtNum(c, 2)} & ${fmtNum(d, 2)} \\end{pmatrix}`;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="2x2 matrix presets">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={activePreset?.id === p.id}
            onClick={() => { setA(p.a); setB(p.b); setC(p.c); setD(p.d); }}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-controls" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {sliders.map((s) => (
          <div key={s.id} className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label" style={{ color: s.tone }}>
                <CourseMath tex={s.tex} />
              </span>
              <span className="cw-control-val">{fmtNum(s.val, 2)}</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              min={-2.5}
              max={2.5}
              step={0.05}
              value={s.val}
              aria-label={`Matrix entry ${s.id}`}
              onChange={(e) => s.set(Number(e.target.value))}
            />
          </div>
        ))}
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="cw-svg"
          style={{ touchAction: "none", cursor: dragCol ? "grabbing" : "grab", overflow: "hidden" }}
          role="img"
          aria-label="2D linear transformation grid showing original and warped unit grid"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragCol(null)}
          onPointerCancel={() => setDragCol(null)}
        >
          <rect x={0} y={0} width={W} height={H} fill="var(--cw-stage-bg)" />
          {GRID_RANGE.map((k) => (
            <g key={`o-${k}`}>
              <line x1={CX + k * SCALE} y1={0} x2={CX + k * SCALE} y2={H} stroke="var(--cw-grid)" strokeWidth={1} />
              <line x1={0} y1={CY - k * SCALE} x2={W} y2={CY - k * SCALE} stroke="var(--cw-grid)" strokeWidth={1} />
            </g>
          ))}
          <line x1={0} y1={CY} x2={W} y2={CY} stroke="var(--cw-axis)" strokeWidth={1.1} />
          <line x1={CX} y1={0} x2={CX} y2={H} stroke="var(--cw-axis)" strokeWidth={1.1} />
          <path d={warpedPaths.minor} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={0.9} strokeOpacity={0.24} />
          <path d={warpedPaths.major} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={1.35} strokeOpacity={0.55} />
          <rect x={CX} y={CY - SCALE} width={SCALE} height={SCALE} fill="none" stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" strokeOpacity={0.55} />
          <polygon points={paraPoints} fill={paraFill} stroke={paraStroke} strokeWidth={1.4} />
          <Arrow x={a} y={c} color="var(--cw-accent)" label="Ae₁" />
          <Arrow x={b} y={d} color="var(--cw-contrast)" label="Ae₂" />
          <circle cx={e1Px} cy={e1Py} r={14} fill="transparent" />
          <circle cx={e2Px} cy={e2Py} r={14} fill="transparent" />
          <text x={12} y={18} className="cw-svg-tag">Drag Ae₁ / Ae₂ tips or use sliders</text>
          {flipped && <text x={W - 12} y={18} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-negative)" }}>Orientation flipped (det &lt; 0)</text>}
          {singular && <text x={W - 12} y={18} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)" }}>Collapsed space (det = 0)</text>}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Linear map</span>
          <span className="cw-metric-v"><CourseMath tex={matrixTex} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Determinant (signed area)</span>
          <span className={`cw-metric-v ${flipped ? "cw-negative" : singular ? "cw-contrast" : "cw-accent"}`}>
            <CourseMath tex={`\\det A = ${fmtNum(det, 2)}`} />
          </span>
          <span className="cw-metric-k">{flipped ? "Orientation reversed" : singular ? "Area collapsed to 0" : "Orientation preserved"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Trace</span>
          <span className="cw-metric-v"><CourseMath tex={`\\operatorname{tr}(A) = ${fmtNum(trace, 2)}`} /></span>
          <span className="cw-metric-k">Sum of diagonal entries</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Rank &amp; nullity</span>
          <span className="cw-metric-v"><CourseMath tex={`\\operatorname{rank} = ${rank},\\; \\nu = ${nullity}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={`\\operatorname{rank} + \\nu = ${rank + nullity}`} /></span>
        </div>
      </div>
    </div>
  );
}
