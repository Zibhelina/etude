import { useId, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type WidgetProps } from "./calc-plot";

type SourceId = "die" | "exponential" | "bimodal" | "bernoulli";
type ScaleMode = "standardized" | "raw";

interface SourceSpec {
  id: SourceId;
  label: string;
  tex: string;
  mu: number;
  sigma: number;
  rawMin: number;
  rawMax: number;
  rawTicks: number[];
  sample: (rng: () => number) => number;
}

const SOURCES: SourceSpec[] = [
  {
    id: "die", label: "Fair Die", tex: "U\\{1..6\\}",
    mu: 3.5, sigma: Math.sqrt(35 / 12), rawMin: 0.5, rawMax: 6.5, rawTicks: [1, 2, 3, 4, 5, 6],
    sample: (rng) => 1 + Math.floor(rng() * 6),
  },
  {
    id: "exponential", label: "Skewed Exp", tex: "\\text{Exp}(1)",
    mu: 1, sigma: 1, rawMin: 0, rawMax: 4.5, rawTicks: [0, 1, 2, 3, 4],
    sample: (rng) => -Math.log(Math.max(1e-12, 1 - rng())),
  },
  {
    id: "bimodal", label: "Bimodal U", tex: "\\text{Beta}(\\tfrac{1}{2},\\tfrac{1}{2})",
    mu: 0.5, sigma: Math.sqrt(0.125), rawMin: 0, rawMax: 1, rawTicks: [0, 0.25, 0.5, 0.75, 1],
    sample: (rng) => Math.sin(0.5 * Math.PI * rng()) ** 2,
  },
  {
    id: "bernoulli", label: "Bernoulli", tex: "\\text{Bern}(0.2)",
    mu: 0.2, sigma: 0.4, rawMin: -0.1, rawMax: 1.1, rawTicks: [0, 0.2, 0.4, 0.6, 0.8, 1],
    sample: (rng) => (rng() < 0.2 ? 1 : 0),
  },
];

const NUM_TRIALS = 1500;
const BIN_COUNT = 28;
const TAP = { minHeight: 44 };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalPdf(x: number, mu: number, sd: number): number {
  const z = (x - mu) / sd;
  return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
}

function niceYTicks(yMax: number): number[] {
  const rawStep = yMax / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 1e-4))));
  const norm = rawStep / mag;
  const step = (norm <= 1.2 ? 1 : norm <= 2.5 ? 2 : norm <= 6 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + 1e-9; v += step) ticks.push(Number(v.toFixed(3)));
  return ticks;
}

export function ProbCltSimulatorWidget({ config }: WidgetProps) {
  const { fmtNumber } = useI18n();
  const clipId = useId();
  const initSrc: SourceId =
    config?.defaultSource === "die" ||
    config?.defaultSource === "bimodal" ||
    config?.defaultSource === "bernoulli"
      ? config.defaultSource
      : "exponential";
  const initN = typeof config?.defaultN === "number" ? clamp(Math.round(config.defaultN), 1, 40) : 8;

  const [sourceId, setSourceId] = useState<SourceId>(initSrc);
  const [n, setN] = useState(initN);
  const [seed, setSeed] = useState(1);
  const [scaleMode, setScaleMode] = useState<ScaleMode>("standardized");

  const source = SOURCES.find((s) => s.id === sourceId) ?? SOURCES[0];
  const exactSe = source.sigma / Math.sqrt(n);

  const sim = useMemo(() => {
    const srcHash = source.id.charCodeAt(0) * 131 + source.id.charCodeAt(1) * 17;
    const rng = mulberry32(seed * 7919 + n * 97 + srcHash);
    const means = new Float64Array(NUM_TRIALS);
    let sum = 0;
    for (let i = 0; i < NUM_TRIALS; i++) {
      let acc = 0;
      for (let j = 0; j < n; j++) acc += source.sample(rng);
      const m = acc / n;
      means[i] = m;
      sum += m;
    }
    const empMean = sum / NUM_TRIALS;
    let m2 = 0;
    let m3 = 0;
    for (let i = 0; i < NUM_TRIALS; i++) {
      const d = means[i] - empMean;
      m2 += d * d;
      m3 += d * d * d;
    }
    const empSe = Math.sqrt(m2 / (NUM_TRIALS - 1));
    const empSkew = empSe > 1e-9 ? m3 / NUM_TRIALS / (empSe * empSe * empSe) : 0;

    const xMin = scaleMode === "standardized" ? -3.8 : source.rawMin;
    const xMax = scaleMode === "standardized" ? 3.8 : source.rawMax;
    const bw = (xMax - xMin) / BIN_COUNT;
    const counts = new Int32Array(BIN_COUNT);
    for (let i = 0; i < NUM_TRIALS; i++) {
      const val = scaleMode === "standardized" ? (means[i] - source.mu) / exactSe : means[i];
      if (val < xMin || val >= xMax) continue;
      counts[Math.min(BIN_COUNT - 1, Math.floor((val - xMin) / bw))]++;
    }

    const bins = Array.from({ length: BIN_COUNT }, (_, idx) => ({
      x0: xMin + idx * bw,
      x1: xMin + (idx + 1) * bw,
      density: counts[idx] / (NUM_TRIALS * bw),
    }));

    const gaussMu = scaleMode === "standardized" ? 0 : source.mu;
    const gaussSd = scaleMode === "standardized" ? 1 : exactSe;
    const gaussPeak = normalPdf(gaussMu, gaussMu, gaussSd);
    const histPeak = bins.reduce((mx, b) => Math.max(mx, b.density), 0);
    const yMax = Math.max(gaussPeak * 1.24, Math.min(histPeak * 1.12, gaussPeak * 3.2));
    return { bins, empMean, empSe, empSkew, xMin, xMax, yMax, gaussMu, gaussSd };
  }, [source, n, seed, scaleMode, exactSe]);

  const plot = useMemo(
    () =>
      createPlot({
        width: 580, height: 278, padLeft: 50, padRight: 20, padTop: 28, padBottom: 42,
        xMin: sim.xMin, xMax: sim.xMax, yMin: 0, yMax: sim.yMax,
      }),
    [sim.xMin, sim.xMax, sim.yMax],
  );

  const gaussPath = useMemo(
    () => samplePath((x) => normalPdf(x, sim.gaussMu, sim.gaussSd), sim.xMin, sim.xMax, 200, plot),
    [sim.gaussMu, sim.gaussSd, sim.xMin, sim.xMax, plot],
  );

  const xTicks = scaleMode === "standardized" ? [-3, -2, -1, 0, 1, 2, 3] : source.rawTicks;
  const yTicks = useMemo(() => niceYTicks(sim.yMax), [sim.yMax]);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Source probability distributions">
        {SOURCES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={TAP}
            aria-selected={sourceId === s.id}
            onClick={() => setSourceId(s.id)}
          >
            <span>{s.label}</span>
            <CourseMath tex={s.tex} />
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Sample size <CourseMath tex="n" /></span>
            <span className="cw-control-val cw-accent">
              n = {n} (<CourseMath tex={`\\text{SE} = ${fmtNum(exactSe, 3)}`} />)
            </span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={TAP}
            min={1}
            max={40}
            step={1}
            value={n}
            aria-label="Sample size n"
            onChange={(e) => setN(Number(e.target.value))}
          />
          <div className="cw-row">
            {[1, 2, 5, 15, 40].map((presetN) => (
              <button
                key={presetN}
                type="button"
                className="cw-btn cw-btn-compact"
                style={TAP}
                aria-pressed={n === presetN}
                onClick={() => setN(presetN)}
              >
                n={presetN}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Axis &amp; simulation ({fmtNumber(NUM_TRIALS)} means)</span>
          </div>
          <div className="cw-row">
            <button type="button" className="cw-btn" style={TAP} aria-pressed={scaleMode === "standardized"} onClick={() => setScaleMode("standardized")}>
              Standardized Z
            </button>
            <button type="button" className="cw-btn" style={TAP} aria-pressed={scaleMode === "raw"} onClick={() => setScaleMode("raw")}>
              Raw Mean X̄
            </button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setSeed((s) => s + 1)}>
              Resample (seed #{seed})
            </button>
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label="Central limit theorem histogram with Gaussian overlay">
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes
            plot={plot}
            xTicks={xTicks}
            yTicks={yTicks}
            yAxisLabel="Density"
            xAxisLabel={scaleMode === "standardized" ? "Z = (X̄ − μ) / (σ/√n)" : "Sample mean X̄"}
            xAxisLabelAlign="center"
            tickFontSize={13}
            labelFontSize={13.5}
          />

          <g clipPath={`url(#${clipId})`}>
            {sim.bins.map((b, idx) => {
              const px0 = plot.sx(b.x0);
              const pyTop = plot.sy(b.density);
              const h = Math.max(0, plot.sy(0) - pyTop);
              if (h < 0.2) return null;
              return (
                <rect
                  key={idx}
                  x={px0}
                  y={pyTop}
                  width={Math.max(1, plot.sx(b.x1) - px0)}
                  height={h}
                  rx={0}
                  fill="var(--cw-accent-fill)"
                  stroke="var(--cw-accent)"
                  strokeWidth={0.9}
                />
              );
            })}
            <line x1={plot.sx(sim.gaussMu)} x2={plot.sx(sim.gaussMu)} y1={plot.padTop} y2={plot.sy(0)} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="3 3" />
            <path d={gaussPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.3} strokeLinecap="round" />
          </g>

          <text x={plot.padLeft + plot.plotW} y={plot.padTop - 8} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 13, fill: "var(--cw-contrast)" }}>
            — Exact {scaleMode === "standardized" ? "N(0, 1)" : `N(${fmtNum(source.mu, 2)}, ${fmtNum(exactSe * exactSe, 3)})`}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Empirical vs exact mean</span>
          <span className="cw-metric-v">
            <CourseMath tex={`${fmtNum(sim.empMean, 3)} \\;\\text{vs}\\; \\mu = ${fmtNum(source.mu, 2)}`} />
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Empirical vs exact SE</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`${fmtNum(sim.empSe, 3)} \\;\\text{vs}\\; \\tfrac{\\sigma}{\\sqrt{${n}}} = ${fmtNum(exactSe, 3)}`} />
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">CLT Gaussian limit</span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath
              tex={
                scaleMode === "standardized"
                  ? "\\mathcal{N}(0,\\, 1)"
                  : `\\mathcal{N}(${fmtNum(source.mu, 2)},\\, ${fmtNum(exactSe * exactSe, 3)})`
              }
            />
          </span>
          <span className="cw-metric-k">
            <CourseMath tex={scaleMode === "standardized" ? "Z \\to \\mathcal{N}(0, 1)" : "\\bar{X} \\approx \\mathcal{N}(\\mu,\\,\\sigma^2/n)"} />
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Sample skewness</span>
          <span className={`cw-metric-v ${Math.abs(sim.empSkew) < 0.25 ? "cw-positive" : ""}`}>
            <CourseMath tex={`\\hat{\\gamma}_1 = ${fmtNum(sim.empSkew, 2)}`} />
          </span>
          <span className="cw-metric-k">{Math.abs(sim.empSkew) < 0.25 ? "Nearly symmetric bell" : "Increase n to damp skew"}</span>
        </div>
      </div>
    </div>
  );
}
