import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

interface SvmPoint { id: number; x: number; y: number; cls: 1 | -1 }
interface SvmResult {
  w1: number; w2: number; b: number; wNorm: number;
  alphas: Map<number, number>; slacks: Map<number, number>;
  primalObj: number; dualObj: number;
}

const TAP = { minHeight: 44 };
const [X_MIN, X_MAX, Y_MIN, Y_MAX] = [-3.0, 3.0, -1.75, 1.75] as const;

const INITIAL_PTS: SvmPoint[] = [
  { id: 1, x: 0.58, y: 0.72, cls: 1 }, { id: 2, x: 1.08, y: -0.18, cls: 1 }, { id: 3, x: 0.15, y: 0.18, cls: 1 },
  { id: 4, x: 1.78, y: 1.05, cls: 1 }, { id: 5, x: 2.24, y: 0.25, cls: 1 }, { id: 6, x: 1.65, y: -0.82, cls: 1 },
  { id: 7, x: -0.62, y: -0.7, cls: -1 }, { id: 8, x: -1.04, y: 0.24, cls: -1 }, { id: 9, x: -0.18, y: -0.22, cls: -1 },
  { id: 10, x: -1.82, y: -1.02, cls: -1 }, { id: 11, x: -2.22, y: -0.18, cls: -1 }, { id: 12, x: -1.58, y: 0.92, cls: -1 },
];

function solveLinearSvm(pts: SvmPoint[], costC: number): SvmResult {
  const n = pts.length;
  const K = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => pts[i].x * pts[j].x + pts[i].y * pts[j].y));
  const alpha = new Float64Array(n);
  const f = new Float64Array(n);
  let b = 0;

  const stepPair = (i: number, j: number): boolean => {
    if (i === j) return false;
    const [yi, yj, ai, aj] = [pts[i].cls, pts[j].cls, alpha[i], alpha[j]];
    const [ei, ej] = [f[i] - yi, f[j] - yj];
    const lo = yi !== yj ? Math.max(0, aj - ai) : Math.max(0, ai + aj - costC);
    const hi = yi !== yj ? Math.min(costC, costC + aj - ai) : Math.min(costC, ai + aj);
    const eta = 2 * K[i][j] - K[i][i] - K[j][j];
    if (hi - lo < 1e-9 || eta >= -1e-10) return false;
    const ajNew = clamp(aj - (yj * (ei - ej)) / eta, lo, hi);
    const dAj = ajNew - aj;
    if (Math.abs(dAj) < 1e-7) return false;
    const dAi = -yi * yj * dAj;
    const aiNew = ai + dAi;
    const b1 = b - ei - yi * dAi * K[i][i] - yj * dAj * K[i][j];
    const b2 = b - ej - yi * dAi * K[i][j] - yj * dAj * K[j][j];
    const bNew = aiNew > 1e-7 && aiNew < costC - 1e-7 ? b1 : ajNew > 1e-7 && ajNew < costC - 1e-7 ? b2 : 0.5 * (b1 + b2);
    const dB = bNew - b;
    alpha[i] = aiNew; alpha[j] = ajNew; b = bNew;
    for (let k = 0; k < n; k++) f[k] += yi * dAi * K[i][k] + yj * dAj * K[j][k] + dB;
    return true;
  };

  for (let pass = 0; pass < 300; pass++) {
    let changed = 0;
    for (let i = 0; i < n; i++) {
      const r = pts[i].cls * (f[i] - pts[i].cls);
      if (!((r < -1e-4 && alpha[i] < costC - 1e-7) || (r > 1e-4 && alpha[i] > 1e-7))) continue;
      let [bestJ, maxDiff] = [-1, -1];
      const ei = f[i] - pts[i].cls;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const d = Math.abs(ei - (f[j] - pts[j].cls));
        if (d > maxDiff) { maxDiff = d; bestJ = j; }
      }
      if (bestJ >= 0 && stepPair(i, bestJ)) { changed++; continue; }
      for (let s = 1; s < n; s++) if (stepPair(i, (i + pass + s) % n)) { changed++; break; }
    }
    if (changed === 0) break;
  }

  let [w1, w2, sumA] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    w1 += alpha[i] * pts[i].cls * pts[i].x;
    w2 += alpha[i] * pts[i].cls * pts[i].y;
    sumA += alpha[i];
  }
  const eps = Math.max(1e-5, 1e-4 * costC);
  let [bLo, bHi] = [-Infinity, Infinity];
  for (let i = 0; i < n; i++) {
    const wx = w1 * pts[i].x + w2 * pts[i].y;
    if (pts[i].cls === 1) {
      if (alpha[i] < costC - eps) bLo = Math.max(bLo, 1 - wx);
      if (alpha[i] > eps) bHi = Math.min(bHi, 1 - wx);
    } else {
      if (alpha[i] > eps) bLo = Math.max(bLo, -1 - wx);
      if (alpha[i] < costC - eps) bHi = Math.min(bHi, -1 - wx);
    }
  }
  const bFinal = Number.isFinite(bLo) && Number.isFinite(bHi) ? 0.5 * (bLo + bHi) : b;

  const alphas = new Map<number, number>();
  const slacks = new Map<number, number>();
  let sumXi = 0;
  for (let i = 0; i < n; i++) {
    const xi = Math.max(0, 1 - pts[i].cls * (w1 * pts[i].x + w2 * pts[i].y + bFinal));
    alphas.set(pts[i].id, alpha[i]);
    slacks.set(pts[i].id, xi);
    sumXi += xi;
  }
  const wNorm = Math.hypot(w1, w2);
  return { w1, w2, b: bFinal, wNorm, alphas, slacks, primalObj: 0.5 * wNorm * wNorm + costC * sumXi, dualObj: sumA - 0.5 * wNorm * wNorm };
}

export function CvxSvmMarginLabWidget({ config }: WidgetProps) {
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingIdRef = useRef<number | null>(null);

  const [pts, setPts] = useState<SvmPoint[]>(() => INITIAL_PTS.map((p) => ({ ...p })));
  const [hiddenIds, setHiddenIds] = useState<number[]>([]);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [logC, setLogC] = useState<number>(typeof config?.defaultLogC === "number" ? clamp(config.defaultLogC, -1, 1.6) : 0.35);

  const costC = useMemo(() => Math.pow(10, logC), [logC]);
  const hiddenSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const activePts = useMemo(() => pts.filter((p) => !hiddenSet.has(p.id)), [pts, hiddenSet]);
  const plot = useMemo(
    () => createPlot({ width: 620, height: 296, padLeft: 44, padRight: 18, padTop: 28, padBottom: 36, xMin: X_MIN, xMax: X_MAX, yMin: Y_MIN, yMax: Y_MAX }),
    [],
  );

  const fullSvm = useMemo(() => solveLinearSvm(pts, costC), [pts, costC]);
  const svm = useMemo(() => (hiddenIds.length === 0 ? fullSvm : solveLinearSvm(activePts, costC)), [hiddenIds.length, fullSvm, activePts, costC]);

  const svThr = Math.max(1e-4, 1e-3 * Math.min(1, costC));
  const isSv = (id: number) => (svm.alphas.get(id) ?? 0) > svThr;
  const isBounded = (id: number) => (svm.alphas.get(id) ?? 0) >= costC * (1 - 1e-3);

  const geo = useMemo(() => {
    if (svm.wNorm < 1e-5) return null;
    const [ux, uy] = [svm.w1 / svm.wNorm, svm.w2 / svm.wNorm];
    const [tx, ty, halfW] = [-uy, ux, 1 / svm.wNorm];
    const [c0x, c0y] = [(-svm.b * ux) / svm.wNorm, (-svm.b * uy) / svm.wNorm];
    const seg = (off: number) => ({
      x1: plot.sx(c0x + off * ux - 8 * tx), y1: plot.sy(c0y + off * uy - 8 * ty),
      x2: plot.sx(c0x + off * ux + 8 * tx), y2: plot.sy(c0y + off * uy + 8 * ty),
    });
    const [lp, ln, c0, pFar, nFar] = [seg(halfW), seg(-halfW), seg(0), seg(8), seg(-8)];
    const [ax, ay] = [c0x + 1.1 * tx, c0y + 1.1 * ty];
    const poly = (a: ReturnType<typeof seg>, b: ReturnType<typeof seg>) =>
      `${a.x1.toFixed(1)},${a.y1.toFixed(1)} ${a.x2.toFixed(1)},${a.y2.toFixed(1)} ${b.x2.toFixed(1)},${b.y2.toFixed(1)} ${b.x1.toFixed(1)},${b.y1.toFixed(1)}`;
    return {
      center: c0, posRail: lp, negRail: ln, width: 2 / svm.wNorm,
      posHalf: poly(c0, pFar), negHalf: poly(c0, nFar), street: poly(lp, ln),
      bracket: { x1: plot.sx(ax - halfW * ux), y1: plot.sy(ay - halfW * uy), x2: plot.sx(ax + halfW * ux), y2: plot.sy(ay + halfW * uy) },
    };
  }, [svm, plot]);

  const toSvgCoords = (e: ReactPointerEvent<SVGSVGElement>): [number, number] | null => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return [((e.clientX - rect.left) / rect.width) * plot.width, ((e.clientY - rect.top) / rect.height) * plot.height];
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const coords = toSvgCoords(e);
    if (!coords) return;
    let [best, bestD]: [SvmPoint | null, number] = [null, 26];
    for (const p of activePts) {
      const d = Math.hypot(plot.sx(p.x) - coords[0], plot.sy(p.y) - coords[1]);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) return;
    draggingIdRef.current = best.id;
    setSelectedId(best.id);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const id = draggingIdRef.current;
    if (id === null) return;
    const coords = toSvgCoords(e);
    if (!coords) return;
    const nx = clamp(plot.invX(coords[0]), X_MIN + 0.14, X_MAX - 0.14);
    const ny = clamp(Y_MAX - ((coords[1] - plot.padTop) / plot.plotH) * (Y_MAX - Y_MIN), Y_MIN + 0.14, Y_MAX - 0.14);
    setPts((prev) => prev.map((p) => (p.id === id ? { ...p, x: nx, y: ny } : p)));
  };

  const togglePruneNonSv = () => {
    if (hiddenIds.length > 0) setHiddenIds([]);
    else setHiddenIds(pts.filter((p) => (fullSvm.alphas.get(p.id) ?? 0) <= svThr).map((p) => p.id));
  };

  const selectedPt = pts.find((p) => p.id === selectedId) ?? pts[0];
  const canDeleteSelected = !hiddenSet.has(selectedPt.id) && activePts.filter((p) => p.cls === selectedPt.cls).length > 1;
  const svCount = activePts.filter((p) => isSv(p.id)).length;
  const boundedCount = activePts.filter((p) => isSv(p.id) && isBounded(p.id)).length;
  const deltaW = Math.hypot(svm.w1 - fullSvm.w1, svm.w2 - fullSvm.w2);
  const selAlpha = svm.alphas.get(selectedPt.id) ?? 0;
  const selMargin = selectedPt.cls * (svm.w1 * selectedPt.x + svm.w2 * selectedPt.y + svm.b);
  const selSlack = svm.slacks.get(selectedPt.id) ?? 0;
  const selStatus = hiddenSet.has(selectedPt.id) ? "Deleted" : selAlpha <= svThr ? "Non-SV (α = 0)" : isBounded(selectedPt.id) ? "Bounded SV (α = C)" : "Free Margin SV";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={hiddenIds.length > 0} onClick={togglePruneNonSv}>
            {hiddenIds.length > 0 ? "Restore All Points" : "Prune Non-SVs (α = 0)"}
          </button>
          <button type="button" className="cw-btn" style={TAP} disabled={!canDeleteSelected} onClick={() => setHiddenIds((prev) => [...prev, selectedPt.id])}>
            Delete #{selectedPt.id}
          </button>
          <button type="button" className="cw-btn" style={TAP} onClick={() => { setPts(INITIAL_PTS.map((p) => ({ ...p }))); setHiddenIds([]); setLogC(0.35); }}>
            Reset
          </button>
        </div>
        <span className="cw-control-label">Drag any point · click bar or dot to inspect</span>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Soft-margin penalty <CourseMath tex="C" /></span>
            <span className="cw-control-val cw-accent">C = {costC < 1 ? fmtNum(costC, 2) : fmtNum(costC, 1)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-1.0} max={1.6} step={0.05} value={logC} aria-label="Soft-margin cost C (log scale)" onChange={(e) => setLogC(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${plot.width} ${plot.height}`}
          className="cw-svg cw-stage-interactive"
          style={{ touchAction: "none" }}
          role="img"
          aria-label="Interactive 2D soft-margin SVM canvas with draggable positive and negative data points"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => { draggingIdRef.current = null; }}
          onPointerCancel={() => { draggingIdRef.current = null; }}
        >
          <defs><clipPath id={clipId}><rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} /></clipPath></defs>
          <text x={plot.padLeft} y={17} className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>2D Primal Plane (drag points)</text>
          <text x={plot.padLeft + plot.plotW} y={17} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>● y=+1</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"  ■ y=−1"}</tspan>
            <tspan style={{ fill: "var(--foreground)" }}>{"  ◯ SV"}</tspan>
            <tspan style={{ fill: "var(--cw-negative)" }}>{"  --- ξᵢ"}</tspan>
          </text>
          <PlotGridAndAxes plot={plot} xTicks={[-3, -2, -1, 0, 1, 2, 3]} yTicks={[-1.5, -1, -0.5, 0, 0.5, 1, 1.5]} xAxisLabel="x₁" xAxisLabelAlign="center" tickFontSize={11} labelFontSize={12} />

          <g clipPath={`url(#${clipId})`}>
            {geo && (
              <>
                <polygon points={geo.posHalf} fill="var(--cw-accent-soft)" opacity={0.55} />
                <polygon points={geo.negHalf} fill="var(--cw-contrast-soft)" opacity={0.55} />
                <polygon points={geo.street} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
                <line {...geo.posRail} stroke="var(--cw-accent)" strokeWidth={1.6} strokeDasharray="5 4" />
                <line {...geo.negRail} stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="5 4" />
                <line {...geo.center} stroke="var(--foreground)" strokeWidth={2.4} />
                <line {...geo.bracket} stroke="var(--foreground)" strokeWidth={1.5} />
                <circle cx={geo.bracket.x1} cy={geo.bracket.y1} r={2.5} fill="var(--foreground)" />
                <circle cx={geo.bracket.x2} cy={geo.bracket.y2} r={2.5} fill="var(--foreground)" />
              </>
            )}
            {activePts.map((p) => {
              const xi = svm.slacks.get(p.id) ?? 0;
              if (xi <= 0.02 || svm.wNorm < 1e-5) return null;
              const s = (p.cls * xi) / (svm.wNorm * svm.wNorm);
              return <line key={`sl-${p.id}`} x1={plot.sx(p.x)} y1={plot.sy(p.y)} x2={plot.sx(p.x + s * svm.w1)} y2={plot.sy(p.y + s * svm.w2)} stroke="var(--cw-negative)" strokeWidth={1.6} strokeDasharray="3 2" />;
            })}
            {pts.map((p) => {
              const [cx, cy] = [plot.sx(p.x), plot.sy(p.y)];
              const hidden = hiddenSet.has(p.id);
              const sv = !hidden && isSv(p.id);
              return (
                <g key={p.id} opacity={hidden ? 0.3 : 1}>
                  {p.id === selectedId && <circle cx={cx} cy={cy} r={12.5} fill="none" stroke="var(--cw-accent-blue)" strokeWidth={1.8} strokeDasharray="3 2" />}
                  {sv && <circle cx={cx} cy={cy} r={9} fill="var(--card)" stroke={isBounded(p.id) ? "var(--cw-negative)" : "var(--foreground)"} strokeWidth={1.8} />}
                  {p.cls === 1
                    ? <circle cx={cx} cy={cy} r={5.4} fill={hidden ? "none" : "var(--cw-accent)"} stroke={hidden ? "var(--cw-accent)" : "var(--card)"} strokeWidth={1.5} strokeDasharray={hidden ? "2 2" : undefined} />
                    : <rect x={cx - 5} y={cy - 5} width={10} height={10} rx={1.6} fill={hidden ? "none" : "var(--cw-contrast)"} stroke={hidden ? "var(--cw-contrast)" : "var(--card)"} strokeWidth={1.5} strokeDasharray={hidden ? "2 2" : undefined} />}
                </g>
              );
            })}
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 96" className="cw-svg" role="img" aria-label="Dual multipliers alpha_i bar chart showing active support vectors">
          <text x={16} y={16} className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--foreground)" }}>Dual Weights αᵢ* ∈ [0, C]</text>
          <text x={604} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: "var(--muted-foreground)" }}>Box cap C = {costC < 1 ? fmtNum(costC, 2) : fmtNum(costC, 1)} · click bar to inspect</text>
          <line x1={38} x2={604} y1={26} y2={26} stroke="var(--cw-negative)" strokeWidth={1} strokeDasharray="4 3" opacity={0.7} />
          <line x1={38} x2={604} y1={74} y2={74} stroke="var(--cw-axis)" strokeWidth={1} />
          <text x={32} y={30} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 10 }}>C</text>
          <text x={32} y={77} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 10 }}>0</text>
          {pts.map((p, idx) => {
            const bx = 48 + idx * 46;
            const hidden = hiddenSet.has(p.id);
            const h = clamp(((hidden ? 0 : (svm.alphas.get(p.id) ?? 0)) / Math.max(costC, 1e-6)) * 48, 0, 48);
            const col = p.cls === 1 ? "var(--cw-accent)" : "var(--cw-contrast)";
            const sel = p.id === selectedId;
            return (
              <g key={p.id} style={{ cursor: "pointer" }} onClick={() => setSelectedId(p.id)}>
                <rect x={bx} y={26} width={34} height={48} fill={sel ? "color-mix(in oklab, var(--cw-accent-blue) 12%, transparent)" : "transparent"} rx={3} />
                {h > 0.5 && <rect x={bx + 5} y={74 - h} width={24} height={h} rx={2} fill={col} opacity={isBounded(p.id) ? 1 : 0.78} />}
                <text x={bx + 17} y={88} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 10.5, fontWeight: sel ? 700 : 500, fill: hidden ? "var(--muted-foreground)" : sel ? "var(--cw-accent-blue)" : "var(--foreground)" }}>#{p.id}</text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Margin width <CourseMath tex="2/\|w^*\|_2" /></span>
          <span className="cw-metric-v cw-accent">{geo ? fmtNum(geo.width, 2) : "—"}</span>
          <span className="cw-metric-k"><CourseMath tex={`\\|w^*\\|_2 = ${fmtNum(svm.wNorm, 2)},\\; b^* = ${fmtNum(svm.b, 2)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Support vectors (<CourseMath tex="\alpha_i^* > 0" />)</span>
          <span className="cw-metric-v">{svCount} / {activePts.length} active</span>
          <span className="cw-metric-k">{svCount - boundedCount} free margin · {boundedCount} bounded at C</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{hiddenIds.length > 0 ? "Deletion shift ‖Δw*‖" : "Strong duality (p* vs d*)"}</span>
          <span className={`cw-metric-v ${hiddenIds.length > 0 ? (deltaW < 1e-3 ? "cw-positive" : "cw-contrast") : "cw-positive"}`}>
            {hiddenIds.length > 0 ? fmtNum(deltaW, 4) : `${fmtNum(svm.primalObj, 2)} = ${fmtNum(svm.dualObj, 2)}`}
          </span>
          <span className="cw-metric-k">
            {hiddenIds.length > 0 ? (deltaW < 1e-3 ? "w* completely untouched!" : "Removing an SV moved w*!") : `Dual gap ${fmtNum(Math.abs(svm.primalObj - svm.dualObj), 4)}`}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Point #{selectedPt.id} ({selectedPt.cls === 1 ? "+1" : "−1"})</span>
          <span className="cw-metric-v">{selStatus}</span>
          <span className="cw-metric-k">α* = {fmtNum(selAlpha, 2)} · margin = {fmtNum(selMargin, 2)} · ξ = {fmtNum(selSlack, 2)}</span>
        </div>
      </div>

      <p className="cw-note">
        By KKT complementary slackness, points beyond the margin walls satisfy <CourseMath tex="\alpha_i^* = 0" /> and contribute zero weight to{" "}
        <CourseMath tex="w^* = \sum_i \alpha_i^* y_i x_i" />. Click <strong>Prune Non-SVs</strong> to verify <CourseMath tex="\|\Delta w^*\|_2 = 0" />, then delete an active SV to see <CourseMath tex="w^*" /> move.
      </p>
    </div>
  );
}
