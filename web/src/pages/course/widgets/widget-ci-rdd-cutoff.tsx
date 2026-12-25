import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

interface RawUnit { r0: number; u: number; eps: number; ut: number }

const TAP = { minHeight: 44 };
const TRUE_TAU = 2.0;
const NR = 260;
const BINS = 20;

function buildRawRdd(seed: number): RawUnit[] {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
  return Array.from({ length: NR }, (_, i) => ({
    r0: clamp(-2 + 4 * ((i + 0.5) / NR + (rng() - 0.5) * (0.7 / NR)), -1.98, 1.98),
    u: randn(),
    eps: randn(),
    ut: rng(),
  }));
}

const RAW_UNITS = buildRawRdd(274);

function mBase(r: number): number {
  const leftBump = 2.0 / (1 + Math.exp(7.0 * (r + 1.15)));
  const rightDip = -2.0 / (1 + Math.exp(-7.0 * (r - 1.15)));
  return 3.0 + 0.75 * r + leftBump + rightDip;
}

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) return Array(n).fill(0);
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function fitPoly(xs: number[], ys: number[], ws: number[], deg: number): number[] {
  const k = deg + 1;
  const A = Array.from({ length: k }, () => Array(k).fill(0));
  const b = Array(k).fill(0);
  for (let idx = 0; idx < xs.length; idx++) {
    const w = ws[idx];
    if (w <= 0) continue;
    const x = xs[idx], y = ys[idx];
    let xp = 1;
    const pows: number[] = [];
    for (let p = 0; p < k; p++) { pows.push(xp); xp *= x; }
    for (let i = 0; i < k; i++) {
      b[i] += w * pows[i] * y;
      for (let j = 0; j < k; j++) A[i][j] += w * pows[i] * pows[j];
    }
  }
  return solveLinear(A, b);
}

const evalPoly = (c: number[], x: number) => c.reduce((acc, coef, p) => acc + coef * x ** p, 0);

export function CiRddCutoffLabWidget({ config }: WidgetProps) {
  const uid = useId();
  const [fuzzy, setFuzzy] = useState(Boolean(config?.defaultFuzzy));
  const [h, setH] = useState(typeof config?.defaultBandwidth === "number" ? clamp(config.defaultBandwidth, 0.25, 1.5) : 0.65);
  const [globalCubic, setGlobalCubic] = useState(Boolean(config?.defaultGlobalCubic));
  const [sorting, setSorting] = useState(Boolean(config?.defaultSorting));

  const topPlot = useMemo(
    () => createPlot({ width: 620, height: 224, padLeft: 46, padRight: 18, padTop: 32, padBottom: 38, xMin: -2.05, xMax: 2.05, yMin: 0.5, yMax: 8.5 }),
    [],
  );
  const histPlot = useMemo(
    () => createPlot({ width: 620, height: 140, padLeft: 46, padRight: 18, padTop: 26, padBottom: 38, xMin: -2.05, xMax: 2.05, yMin: 0, yMax: 30 }),
    [],
  );

  const model = useMemo(() => {
    const pts = RAW_UNITS.map((raw) => {
      let r = raw.r0;
      if (sorting && raw.r0 >= -0.44 && raw.r0 < 0 && raw.u > -0.25) {
        r = 0.015 + 0.25 * Math.abs(Math.sin(raw.r0 * 19.1 + raw.u));
      }
      const d = !fuzzy ? (r >= 0 ? 1 : 0) : raw.ut < (r >= 0 ? 0.78 : 0.18) ? 1 : 0;
      const y = mBase(r) + TRUE_TAU * d + 0.65 * raw.u + 0.28 * raw.eps;
      return { r, d, y, inBand: Math.abs(r) <= h };
    });

    const left = pts.filter((p) => p.r < 0);
    const right = pts.filter((p) => p.r >= 0);
    const deg = globalCubic ? 3 : 1;
    const wL = globalCubic ? left.map(() => 1) : left.map((p) => Math.max(0, 1 - Math.abs(p.r) / h));
    const wR = globalCubic ? right.map(() => 1) : right.map((p) => Math.max(0, 1 - Math.abs(p.r) / h));

    const cL = fitPoly(left.map((p) => p.r), left.map((p) => p.y), wL, deg);
    const cR = fitPoly(right.map((p) => p.r), right.map((p) => p.y), wR, deg);
    const dL = fitPoly(left.map((p) => p.r), left.map((p) => p.d), wL, deg);
    const dR = fitPoly(right.map((p) => p.r), right.map((p) => p.d), wR, deg);

    const yLeft = cL[0], yRight = cR[0];
    const dy = yRight - yLeft;
    const dd = fuzzy ? clamp(dR[0] - dL[0], 0.08, 1) : 1;
    const est = fuzzy ? dy / dd : dy;
    const nEff = globalCubic ? NR : pts.filter((p) => p.inBand).length;

    const counts = Array(BINS).fill(0) as number[];
    for (const p of pts) {
      const idx = clamp(Math.floor(((p.r + 2) / 4) * BINS), 0, BINS - 1);
      counts[idx] += 1;
    }
    const binLeft = counts[BINS / 2 - 1];
    const binRight = counts[BINS / 2];
    const ratio = binRight / Math.max(binLeft, 1);
    const mcCraryFail = ratio > 1.65 || ratio < 0.6;
    return { pts, cL, cR, yLeft, yRight, dy, dd, est, nEff, counts, binLeft, binRight, mcCraryFail };
  }, [fuzzy, h, globalCubic, sorting]);

  const span = globalCubic ? 2.0 : h;
  const leftPath = useMemo(() => samplePath((x) => evalPoly(model.cL, x), -span, -0.002, 48, topPlot), [model.cL, span, topPlot]);
  const rightPath = useMemo(() => samplePath((x) => evalPoly(model.cR, x), 0.002, span, 48, topPlot), [model.cR, span, topPlot]);

  const bias = model.est - TRUE_TAU;
  const biased = Math.abs(bias) > 0.35 || model.mcCraryFail;
  const cutX = topPlot.sx(0);
  const binW = (histPlot.sx(2) - histPlot.sx(-2)) / BINS;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="RDD design mode" style={{ borderBottom: 0 }}>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={!fuzzy} onClick={() => setFuzzy(false)}>Sharp RDD</button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={fuzzy} onClick={() => setFuzzy(true)}>Fuzzy RDD</button>
        </div>
        <div className="cw-row" role="group" aria-label="Estimator and sorting toggles">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={!globalCubic} onClick={() => setGlobalCubic(false)}>Local Linear</button>
          <button type="button" className="cw-btn" style={TAP} aria-pressed={globalCubic} onClick={() => setGlobalCubic(true)}>Global Cubic</button>
          <button
            type="button"
            className="cw-btn"
            style={{ ...TAP, borderColor: sorting ? "var(--cw-negative)" : undefined, color: sorting ? "var(--cw-negative)" : undefined }}
            aria-pressed={sorting}
            onClick={() => setSorting((s) => !s)}
          >
            {sorting ? "Strategic Sorting: ON" : "Strategic Sorting: OFF"}
          </button>
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Bandwidth <CourseMath tex="h" /> {globalCubic ? "(unused in Global Cubic)" : "(triangular kernel)"}
            </span>
            <span className="cw-control-val cw-accent">±{fmtNum(h, 2)} · n = {model.nEff}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.25} max={1.5} step={0.05} value={h} aria-label="RDD bandwidth h" onChange={(e) => setH(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox="0 0 620 226" className="cw-svg" role="img" aria-label="Regression discontinuity scatter plot and fitted regression curves across cutoff c equals 0">
          <defs><clipPath id={`${uid}-top`}><rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={topPlot} xTicks={[-2, -1, 0, 1, 2]} yTicks={[2, 4, 6, 8]} xAxisLabel="Running variable R (cutoff c = 0)" xAxisLabelAlign="center" yAxisLabel="Outcome Y" tickFontSize={11} labelFontSize={11.5} />
          <g clipPath={`url(#${uid}-top)`}>
            {!globalCubic && (
              <rect x={topPlot.sx(-h)} y={topPlot.padTop} width={topPlot.sx(h) - topPlot.sx(-h)} height={topPlot.plotH} fill="color-mix(in oklab, var(--cw-accent) 9%, transparent)" />
            )}
            <line x1={cutX} x2={cutX} y1={topPlot.padTop} y2={topPlot.padTop + topPlot.plotH} stroke="var(--foreground)" strokeWidth={1.3} strokeDasharray="4 3" />
            {model.pts.map((p, i) => (
              <circle
                key={i}
                cx={topPlot.sx(p.r)}
                cy={topPlot.sy(p.y)}
                r={globalCubic || p.inBand ? 2.6 : 2.1}
                fill={p.d === 1 ? "var(--cw-accent)" : "var(--cw-contrast)"}
                opacity={globalCubic || p.inBand ? 0.72 : 0.2}
              />
            ))}
            <path d={leftPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.6} />
            <path d={rightPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.6} />
            <line x1={cutX} x2={cutX} y1={topPlot.sy(model.yLeft)} y2={topPlot.sy(model.yRight)} stroke={biased ? "var(--cw-negative)" : "var(--cw-positive)"} strokeWidth={3.6} />
            <circle cx={cutX} cy={topPlot.sy(model.yLeft)} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
            <circle cx={cutX} cy={topPlot.sy(model.yRight)} r={4.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
          </g>
          <text x={topPlot.padLeft + topPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11 }}>
            <tspan style={{ fill: "var(--cw-contrast)" }}>● D = 0</tspan>
            <tspan style={{ fill: "var(--cw-accent)" }}>{"   ● D = 1"}</tspan>
            <tspan style={{ fill: biased ? "var(--cw-negative)" : "var(--cw-positive)", fontWeight: 600 }}>
              {`   · ΔY = ${fmtNum(model.dy, 2)}${fuzzy ? ` / ΔD = ${fmtNum(model.dd, 2)}` : ""}`}
            </tspan>
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 140" className="cw-svg" role="img" aria-label="McCrary running variable density histogram around cutoff c equals 0">
          <PlotGridAndAxes plot={histPlot} xTicks={[-2, -1, 0, 1, 2]} yTicks={[0, 15, 30]} xAxisLabel="McCrary Density Check across R" xAxisLabelAlign="center" yAxisLabel="Count" tickFontSize={10.5} labelFontSize={11} />
          <line x1={histPlot.padLeft} x2={histPlot.padLeft + histPlot.plotW} y1={histPlot.sy(NR / BINS)} y2={histPlot.sy(NR / BINS)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 3" />
          {model.counts.map((cnt, i) => {
            const xLeft = histPlot.sx(-2 + (4 * i) / BINS);
            const nearCut = i === BINS / 2 - 1 || i === BINS / 2;
            const fill = nearCut && model.mcCraryFail
              ? "var(--cw-negative)"
              : nearCut
                ? "var(--cw-accent)"
                : "color-mix(in oklab, var(--cw-accent-blue) 40%, transparent)";
            const barH = histPlot.sy(0) - histPlot.sy(clamp(cnt, 0, 30));
            return <rect key={i} x={xLeft + 1} y={histPlot.sy(0) - barH} width={Math.max(2, binW - 2)} height={barH} fill={fill} stroke="var(--card)" strokeWidth={0.8} />;
          })}
          <line x1={histPlot.sx(0)} x2={histPlot.sx(0)} y1={histPlot.padTop} y2={histPlot.padTop + histPlot.plotH} stroke="var(--foreground)" strokeWidth={1.4} strokeDasharray="4 3" />
          <text x={histPlot.padLeft + histPlot.plotW} y={15} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: model.mcCraryFail ? "var(--cw-negative)" : "var(--cw-positive)" }}>
            {model.mcCraryFail
              ? `McCrary FAIL: Sorting spike (L = ${model.binLeft} → R = ${model.binRight})`
              : `McCrary PASS: Smooth density (L = ${model.binLeft}, R = ${model.binRight})`}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">True Local Effect at c = 0</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex="\tau = +2.00" /></span>
          <span className="cw-metric-k">{fuzzy ? "Complier LATE at cutoff" : "Sharp local ATE at cutoff"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{fuzzy ? "Fuzzy Local IV (ΔY / ΔD)" : "Sharp Cutoff Jump (ΔY)"}</span>
          <span className={`cw-metric-v ${biased ? "cw-negative" : "cw-positive"}`}>{fmtNum(model.est, 2)}</span>
          <span className="cw-metric-k">
            {fuzzy ? `ITT ΔY = ${fmtNum(model.dy, 2)} · ΔD = ${fmtNum(model.dd, 2)}` : `Bias vs τ: ${bias >= 0 ? "+" : ""}${fmtNum(bias, 2)}`}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Estimator Specification</span>
          <span className={`cw-metric-v ${globalCubic ? "cw-negative" : ""}`}>{globalCubic ? "Global Cubic (deg 3)" : `Local Linear (h = ${fmtNum(h, 2)})`}</span>
          <span className="cw-metric-k">{globalCubic ? "Distant tails distort c = 0!" : `${model.nEff} of ${NR} units in window`}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">McCrary Density Test</span>
          <span className={`cw-metric-v ${model.mcCraryFail ? "cw-negative" : "cw-positive"}`}>
            {model.mcCraryFail ? "FAIL (Manipulation)" : "PASS (Continuous)"}
          </span>
          <span className="cw-metric-k">L [−0.2, 0): {model.binLeft} · R [0, 0.2): {model.binRight}</span>
        </div>
      </div>

      <p className="cw-note">
        Compare <strong>Local Linear</strong> (<CourseMath tex="h \approx 0.65" />) against <strong>Global Cubic</strong>: distant tail curvature twists a global polynomial right at <CourseMath tex="c = 0" />, while turning on <strong>Strategic Sorting</strong> bunches high-ability units just above zero and breaks the McCrary continuity check.
      </p>
    </div>
  );
}
