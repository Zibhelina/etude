import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  sampleAreaPath,
  samplePath,
  type WidgetProps,
} from "./calc-plot";

type DistId = "binomial" | "poisson" | "exponential" | "normal";

const DIST_TABS: Array<{ id: DistId; label: string; tex: string }> = [
  { id: "binomial", label: "Binomial", tex: "\\text{Bin}(n,p)" },
  { id: "poisson", label: "Poisson", tex: "\\text{Pois}(\\lambda)" },
  { id: "exponential", label: "Exponential", tex: "\\text{Exp}(\\lambda)" },
  { id: "normal", label: "Normal", tex: "\\mathcal{N}(\\mu,\\sigma^2)" },
];

function erf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const p = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return s * (1 - p * Math.exp(-a * a));
}

const normalPdf = (x: number, mu: number, sd: number) => {
  const z = (x - mu) / sd;
  return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
};

const normalCdf = (x: number, mu: number, sd: number) =>
  0.5 * (1 + erf((x - mu) / (sd * Math.SQRT2)));

function binomPmf(n: number, p: number): number[] {
  const lp = Math.log(p);
  const lq = Math.log(1 - p);
  const out: number[] = [];
  let logC = 0;
  for (let k = 0; k <= n; k++) {
    if (k > 0) logC += Math.log(n - k + 1) - Math.log(k);
    out.push(Math.exp(logC + k * lp + (n - k) * lq));
  }
  return out;
}

function poissonPmf(lambda: number, kMax: number): number[] {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k <= kMax; k++) out.push((out[k - 1] * lambda) / k);
  return out;
}

function integerTicks(maxK: number): number[] {
  const step = maxK <= 10 ? 1 : maxK <= 20 ? 2 : 5;
  const ticks: number[] = [];
  for (let k = 0; k <= maxK; k += step) ticks.push(k);
  if (ticks[ticks.length - 1] !== maxK && maxK - ticks[ticks.length - 1] >= step * 0.6) ticks.push(maxK);
  return ticks;
}

function linearTicks(min: number, max: number, step: number): number[] {
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(Number(v.toFixed(2)));
  return ticks;
}

interface SliderSpec {
  id: string;
  label: string;
  tex: string;
  valText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  accent?: boolean;
  onChange: (v: number) => void;
}

export function ProbDistributionStudioWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initDist: DistId =
    config?.defaultDist === "poisson" ||
    config?.defaultDist === "exponential" ||
    config?.defaultDist === "normal"
      ? config.defaultDist
      : "binomial";

  const [dist, setDist] = useState<DistId>(initDist);
  const [n, setN] = useState(14);
  const [p, setP] = useState(0.35);
  const [poisLambda, setPoisLambda] = useState(4.5);
  const [expLambda, setExpLambda] = useState(0.8);
  const [mu, setMu] = useState(0);
  const [sigma, setSigma] = useState(1.0);
  const [threshByDist, setThreshByDist] = useState<Record<DistId, number>>({
    binomial: 6,
    poisson: 5,
    exponential: 1.5,
    normal: 1.0,
  });

  const model = useMemo(() => {
    if (dist === "binomial") {
      const probs = binomPmf(n, p);
      const x = clamp(Math.round(threshByDist.binomial), 0, n);
      let cdf = 0;
      for (let k = 0; k <= x; k++) cdf += probs[k] ?? 0;
      const yMax = Math.ceil(Math.max(...probs, 0.12) * 11.5) / 10;
      return {
        discrete: true as const, probs, xMin: -0.7, xMax: n + 0.7, yMax,
        xSliderMin: 0, xSliderMax: n, xStep: 1, x,
        mean: n * p, variance: n * p * (1 - p), cdf: clamp(cdf, 0, 1),
        xTicks: integerTicks(n), yTicks: linearTicks(0, yMax, yMax <= 0.4 ? 0.1 : 0.2),
        yLabel: "P(X = k)", formulaTex: `\\text{Bin}(${n}, ${p.toFixed(2)})`,
      };
    }
    if (dist === "poisson") {
      const kMax = clamp(Math.ceil(poisLambda + 4 * Math.sqrt(poisLambda)), 10, 30);
      const probs = poissonPmf(poisLambda, kMax);
      const x = clamp(Math.round(threshByDist.poisson), 0, kMax);
      let cdf = 0;
      for (let k = 0; k <= x; k++) cdf += probs[k] ?? 0;
      const yMax = Math.ceil(Math.max(...probs, 0.12) * 11.5) / 10;
      return {
        discrete: true as const, probs, xMin: -0.7, xMax: kMax + 0.7, yMax,
        xSliderMin: 0, xSliderMax: kMax, xStep: 1, x,
        mean: poisLambda, variance: poisLambda, cdf: clamp(cdf, 0, 1),
        xTicks: integerTicks(kMax), yTicks: linearTicks(0, yMax, yMax <= 0.4 ? 0.1 : 0.2),
        yLabel: "P(X = k)", formulaTex: `\\text{Pois}(${poisLambda.toFixed(1)})`,
      };
    }
    if (dist === "exponential") {
      const domainMax = clamp(Math.ceil(5 / expLambda), 4, 18);
      const x = clamp(threshByDist.exponential, 0, domainMax);
      const yMax = Math.max(0.5, Number((expLambda * 1.18).toFixed(2)));
      const yStep = yMax <= 1 ? 0.2 : yMax <= 2 ? 0.5 : 1.0;
      const xTickStep = domainMax <= 6 ? 1 : domainMax <= 12 ? 2 : 3;
      return {
        discrete: false as const,
        fn: (t: number) => (t < 0 ? 0 : expLambda * Math.exp(-expLambda * t)),
        xMin: 0, xMax: domainMax, yMax, xSliderMin: 0, xSliderMax: domainMax, xStep: 0.1, x,
        mean: 1 / expLambda, variance: 1 / (expLambda * expLambda), cdf: 1 - Math.exp(-expLambda * x),
        xTicks: linearTicks(0, domainMax, xTickStep),
        yTicks: linearTicks(0, Math.floor(yMax / yStep) * yStep, yStep),
        yLabel: "f(t)", formulaTex: `\\text{Exp}(\\lambda = ${expLambda.toFixed(1)})`,
      };
    }
    const x = clamp(threshByDist.normal, -6, 6);
    const yMax = Math.max(0.5, Number((normalPdf(mu, mu, sigma) * 1.18).toFixed(2)));
    const yStep = yMax <= 0.6 ? 0.2 : 0.3;
    return {
      discrete: false as const,
      fn: (t: number) => normalPdf(t, mu, sigma),
      xMin: -7, xMax: 7, yMax, xSliderMin: -6, xSliderMax: 6, xStep: 0.1, x,
      mean: mu, variance: sigma * sigma, cdf: normalCdf(x, mu, sigma),
      xTicks: [-6, -4, -2, 0, 2, 4, 6],
      yTicks: linearTicks(0, Math.floor(yMax / yStep) * yStep, yStep),
      yLabel: "f(t)", formulaTex: `\\mathcal{N}(${mu.toFixed(1)},\\, ${sigma.toFixed(1)}^2)`,
    };
  }, [dist, n, p, poisLambda, expLambda, mu, sigma, threshByDist]);

  const plot = useMemo(
    () =>
      createPlot({
        width: 640, height: 274, padLeft: 48, padRight: 22, padTop: 26, padBottom: 34,
        xMin: model.xMin, xMax: model.xMax, yMin: 0, yMax: model.yMax,
      }),
    [model.xMin, model.xMax, model.yMax],
  );

  const sd = Math.sqrt(model.variance);
  const xFmt = model.discrete ? String(model.x) : model.x.toFixed(1);
  const setThreshold = (v: number) => setThreshByDist((prev) => ({ ...prev, [dist]: v }));

  const sliders: SliderSpec[] = [];
  if (dist === "binomial") {
    sliders.push(
      { id: "n", label: "Trials", tex: "n", valText: String(n), min: 2, max: 30, step: 1, value: n, onChange: setN },
      { id: "p", label: "Success prob", tex: "p", valText: p.toFixed(2), min: 0.05, max: 0.95, step: 0.05, value: p, onChange: setP },
    );
  } else if (dist === "poisson") {
    sliders.push({
      id: "pois-l", label: "Arrival rate", tex: "\\lambda", valText: poisLambda.toFixed(1),
      min: 0.5, max: 16, step: 0.5, value: poisLambda, onChange: setPoisLambda,
    });
  } else if (dist === "exponential") {
    sliders.push({
      id: "exp-l", label: "Decay rate", tex: "\\lambda", valText: expLambda.toFixed(1),
      min: 0.2, max: 3.0, step: 0.1, value: expLambda, onChange: setExpLambda,
    });
  } else {
    sliders.push(
      { id: "mu", label: "Mean", tex: "\\mu", valText: mu.toFixed(1), min: -3, max: 3, step: 0.2, value: mu, onChange: setMu },
      { id: "sd", label: "Std dev", tex: "\\sigma", valText: sigma.toFixed(1), min: 0.4, max: 2.5, step: 0.1, value: sigma, onChange: setSigma },
    );
  }
  sliders.push({
    id: "x", label: "Threshold", tex: "x", valText: xFmt, accent: true,
    min: model.xSliderMin, max: model.xSliderMax, step: model.xStep, value: model.x, onChange: setThreshold,
  });

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Probability distributions">
        {DIST_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={dist === t.id}
            onClick={() => setDist(t.id)}
          >
            <span>{t.label}</span>
            <CourseMath tex={t.tex} />
          </button>
        ))}
      </div>

      <div className="cw-controls">
        {sliders.map((s) => (
          <div key={s.id} className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                {s.label} <CourseMath tex={s.tex} />
              </span>
              <span className={s.accent ? "cw-control-val cw-accent" : "cw-control-val"}>{s.valText}</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              style={{ minHeight: 44 }}
              min={s.min}
              max={s.max}
              step={s.step}
              value={s.value}
              aria-label={`${s.label} ${s.id}`}
              onChange={(e) => s.onChange(Number(e.target.value))}
            />
          </div>
        ))}
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="cw-svg" role="img" aria-label={`${dist} distribution plot`}>
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={plot} xTicks={model.xTicks} yTicks={model.yTicks} yAxisLabel={model.yLabel} />

          <g clipPath={`url(#${clipId})`}>
            <line
              x1={plot.sx(model.mean)}
              x2={plot.sx(model.mean)}
              y1={plot.padTop}
              y2={plot.sy(0)}
              stroke="var(--cw-contrast)"
              strokeWidth={1.2}
              strokeDasharray="3 3"
              opacity={0.75}
            />

            {model.discrete ? (
              model.probs.map((prob, k) => {
                const halfW = Math.min(0.38, 12 / Math.max(model.probs.length, 6));
                const px0 = plot.sx(k - halfW);
                const px1 = plot.sx(k + halfW);
                const pyTop = plot.sy(prob);
                const shaded = k <= model.x;
                return (
                  <rect
                    key={k}
                    x={px0}
                    y={pyTop}
                    width={Math.max(2, px1 - px0)}
                    height={Math.max(0, plot.sy(0) - pyTop)}
                    rx={0}
                    fill={shaded ? "var(--cw-accent-fill)" : "var(--cw-grid)"}
                    stroke={shaded ? "var(--cw-accent)" : "var(--cw-axis)"}
                    strokeWidth={shaded ? 1.2 : 0.8}
                  />
                );
              })
            ) : (
              <>
                <path d={sampleAreaPath(model.fn, model.xMin, model.x, 120, plot)} fill="var(--cw-accent-fill)" />
                <path d={samplePath(model.fn, model.xMin, model.xMax, 200, plot)} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
                <line x1={plot.sx(model.x)} x2={plot.sx(model.x)} y1={plot.sy(model.fn(model.x))} y2={plot.sy(0)} stroke="var(--cw-accent)" strokeWidth={1.8} />
                <circle cx={plot.sx(model.x)} cy={plot.sy(model.fn(model.x))} r={4} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
              </>
            )}
          </g>

          <text x={plot.padLeft + plot.plotW} y={plot.padTop - 8} textAnchor="end" className="cw-svg-tag" fill="var(--cw-accent)">
            P(X ≤ {xFmt}) = {(model.cdf * 100).toFixed(1)}%
          </text>
          <text
            x={clamp(plot.sx(model.mean), plot.padLeft + 118, plot.padLeft + plot.plotW - 205)}
            y={plot.padTop - 8}
            textAnchor="middle"
            className="cw-svg-tag"
            fill="var(--cw-contrast)"
          >
            E[X] = {fmtNum(model.mean, 2)}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Distribution</span>
          <span className="cw-metric-v"><CourseMath tex={model.formulaTex} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Expected value</span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={`\\mathbb{E}[X] = ${fmtNum(model.mean, 3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Spread</span>
          <span className="cw-metric-v"><CourseMath tex={`\\text{Var}(X) = ${fmtNum(model.variance, 3)}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={`\\sigma = ${fmtNum(sd, 3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Shaded CDF</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`P(X \\le ${xFmt}) = ${(model.cdf * 100).toFixed(2)}\\%`} />
          </span>
          <span className="cw-metric-k">Upper tail: {((1 - model.cdf) * 100).toFixed(2)}%</span>
        </div>
      </div>
    </div>
  );
}
