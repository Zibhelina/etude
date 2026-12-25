import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

interface LatentUnit {
  z: 0 | 1;
  u: number;
  v: number;
  e: number;
  jx: number;
}

const TAP = { minHeight: 44 };
const TRUE_TAU = 2.0;
const N = 240;

const PRESETS = [
  { label: "Strong Valid IV", gamma: 1.2, pi: 0.95, delta: 0.0 },
  { label: "Weak IV (F < 10)", gamma: 1.2, pi: 0.35, delta: 0.0 },
  { label: "Exclusion Leak", gamma: 1.2, pi: 0.8, delta: 0.45 },
  { label: "No Confounder", gamma: 0.0, pi: 0.95, delta: 0.0 },
] as const;

function buildSample(seed: number): LatentUnit[] {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
  return Array.from({ length: N }, (_, i) => ({
    z: i < N / 2 ? 0 : 1,
    u: randn(),
    v: randn(),
    e: randn(),
    jx: (rng() - 0.5) * 0.28,
  }));
}

const SAMPLE = buildSample(1914);

export function CiIv2slsLabWidget({ config }: WidgetProps) {
  const uid = useId();
  const [gamma, setGamma] = useState(typeof config?.defaultGamma === "number" ? clamp(config.defaultGamma, 0, 2) : 1.2);
  const [pi, setPi] = useState(typeof config?.defaultPi === "number" ? clamp(config.defaultPi, 0.15, 1.4) : 0.95);
  const [delta, setDelta] = useState(typeof config?.defaultDelta === "number" ? clamp(config.defaultDelta, -0.8, 0.8) : 0.0);

  const fsPlot = useMemo(
    () => createPlot({ width: 298, height: 204, padLeft: 42, padRight: 14, padTop: 32, padBottom: 38, xMin: -0.45, xMax: 1.45, yMin: -3.5, yMax: 4.5 }),
    [],
  );
  const rfPlot = useMemo(
    () => createPlot({ width: 298, height: 204, padLeft: 44, padRight: 14, padTop: 32, padBottom: 38, xMin: -0.45, xMax: 1.45, yMin: -9, yMax: 12 }),
    [],
  );
  const cmpPlot = useMemo(
    () => createPlot({ width: 620, height: 158, padLeft: 92, padRight: 26, padTop: 28, padBottom: 34, xMin: -1.5, xMax: 5.5, yMin: 0, yMax: 2 }),
    [],
  );

  const stats = useMemo(() => {
    const pts = SAMPLE.map((s) => {
      const d = pi * s.z + 0.75 * gamma * s.u + 0.8 * s.v;
      const y = TRUE_TAU * d + delta * s.z + 1.0 * gamma * s.u + 0.8 * s.e;
      return { z: s.z, jx: s.jx, d, y };
    });
    const mz = 0.5;
    let sumD = 0, sumY = 0, sumD0 = 0, sumD1 = 0, sumY0 = 0, sumY1 = 0;
    for (const p of pts) {
      sumD += p.d;
      sumY += p.y;
      if (p.z === 0) { sumD0 += p.d; sumY0 += p.y; } else { sumD1 += p.d; sumY1 += p.y; }
    }
    const md = sumD / N, my = sumY / N;
    const d0 = sumD0 / (N / 2), d1 = sumD1 / (N / 2);
    const y0 = sumY0 / (N / 2), y1 = sumY1 / (N / 2);

    let szz = 0, szd = 0, szy = 0, sdd = 0, sdy = 0;
    for (const p of pts) {
      const dz = p.z - mz, dd = p.d - md, dy = p.y - my;
      szz += dz * dz; szd += dz * dd; szy += dz * dy; sdd += dd * dd; sdy += dd * dy;
    }
    const piHat = szd / szz;
    const phiHat = szy / szz;
    const ols = sdy / sdd;
    const iv = Math.abs(piHat) > 1e-4 ? phiHat / piHat : NaN;

    let rssFs = 0, rssOls = 0, sumZ2R2 = 0;
    for (const p of pts) {
      const dz = p.z - mz;
      const rFs = p.d - (md + piHat * dz);
      const rOls = p.y - (my + ols * (p.d - md));
      rssFs += rFs * rFs;
      rssOls += rOls * rOls;
      if (Number.isFinite(iv)) {
        const rIv = p.y - (my + iv * (p.d - md));
        sumZ2R2 += dz * dz * rIv * rIv;
      }
    }
    const sePi = Math.sqrt((rssFs / (N - 2)) / szz);
    const fStat = (piHat / Math.max(sePi, 1e-9)) ** 2;
    const seOls = Math.sqrt((rssOls / (N - 2)) / sdd);
    const seIv = Number.isFinite(iv) ? Math.sqrt(sumZ2R2) / Math.max(Math.abs(szd), 1e-6) : 99;
    return { pts, d0, d1, y0, y1, piHat, phiHat, fStat, ols, seOls, iv, seIv };
  }, [gamma, pi, delta]);

  const weakIv = stats.fStat < 10;
  const exclBias = delta / Math.max(pi, 0.05);
  const ivOk = !weakIv && Math.abs(delta) < 0.03;

  const bellPath = (mean: number, se: number, yBase: number, maxH: number) => {
    const safeSe = clamp(se, 0.06, 2.8);
    const steps = 64;
    const peak = 1 / (safeSe * Math.sqrt(2 * Math.PI));
    const scale = Math.min(maxH / peak, maxH * 2.2);
    const coords: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const x = cmpPlot.xMin + ((cmpPlot.xMax - cmpPlot.xMin) * i) / steps;
      const z = (x - mean) / safeSe;
      const h = Math.exp(-0.5 * z * z) * peak * scale;
      coords.push(`${i === 0 ? "M" : "L"}${cmpPlot.sx(x).toFixed(1)},${(yBase - h).toFixed(1)}`);
    }
    return `${coords.join(" ")} L${cmpPlot.sx(cmpPlot.xMax).toFixed(1)},${yBase.toFixed(1)} L${cmpPlot.sx(cmpPlot.xMin).toFixed(1)},${yBase.toFixed(1)} Z`;
  };

  const olsY = 66;
  const ivY = 114;
  const trueX = cmpPlot.sx(TRUE_TAU);
  const clampPx = (v: number) => cmpPlot.sx(clamp(v, cmpPlot.xMin, cmpPlot.xMax));
  const ivLo = stats.iv - 1.96 * stats.seIv;
  const ivHi = stats.iv + 1.96 * stats.seIv;
  const ivClipped = ivLo < cmpPlot.xMin || ivHi > cmpPlot.xMax;

  return (
    <div className="cw-body">
      <div className="cw-row" role="group" aria-label="Instrumental variables presets">
        {PRESETS.map((p) => {
          const active = Math.abs(gamma - p.gamma) < 0.05 && Math.abs(pi - p.pi) < 0.03 && Math.abs(delta - p.delta) < 0.03;
          return (
            <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={active} onClick={() => { setGamma(p.gamma); setPi(p.pi); setDelta(p.delta); }}>
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Confounder <CourseMath tex="\gamma" /> (U → D, Y)</span>
            <span className="cw-control-val">{fmtNum(gamma, 1)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0} max={2.0} step={0.1} value={gamma} aria-label="Unobserved confounder strength gamma" onChange={(e) => setGamma(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">First-Stage <CourseMath tex="\pi" /> (Z → D)</span>
            <span className={`cw-control-val ${weakIv ? "cw-negative" : "cw-accent"}`}>{fmtNum(pi, 2)} (F={fmtNum(stats.fStat, 1)})</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.15} max={1.4} step={0.05} value={pi} aria-label="Instrument relevance pi" onChange={(e) => setPi(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Exclusion Leak <CourseMath tex="\delta" /> (Z → Y)</span>
            <span className={`cw-control-val ${Math.abs(delta) > 0.02 ? "cw-negative" : ""}`}>{delta >= 0 ? "+" : ""}{fmtNum(delta, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-0.8} max={0.8} step={0.05} value={delta} aria-label="Exclusion violation delta" onChange={(e) => setDelta(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox="0 0 620 206" className="cw-svg" role="img" aria-label="First-stage treatment jump and reduced-form outcome jump across instrument Z">
          <defs>
            <clipPath id={`${uid}-fs`}><rect x={fsPlot.padLeft} y={fsPlot.padTop} width={fsPlot.plotW} height={fsPlot.plotH} /></clipPath>
            <clipPath id={`${uid}-rf`}><rect x={rfPlot.padLeft} y={rfPlot.padTop} width={rfPlot.plotW} height={rfPlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={fsPlot} xTicks={[0, 1]} yTicks={[-2, 0, 2, 4]} xAxisLabel="Instrument Z (0 vs 1)" xAxisLabelAlign="center" yAxisLabel="First Stage D" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${uid}-fs)`}>
              {stats.pts.map((p, i) => (
                <circle key={i} cx={fsPlot.sx(p.z + p.jx)} cy={fsPlot.sy(p.d)} r={2.2} fill="var(--cw-accent)" opacity={0.3} />
              ))}
              <line x1={fsPlot.sx(0)} y1={fsPlot.sy(stats.d0)} x2={fsPlot.sx(1)} y2={fsPlot.sy(stats.d1)} stroke={weakIv ? "var(--cw-negative)" : "var(--cw-accent)"} strokeWidth={2.6} />
              <circle cx={fsPlot.sx(0)} cy={fsPlot.sy(stats.d0)} r={5.2} fill={weakIv ? "var(--cw-negative)" : "var(--cw-accent)"} stroke="var(--card)" strokeWidth={1.8} />
              <circle cx={fsPlot.sx(1)} cy={fsPlot.sy(stats.d1)} r={5.2} fill={weakIv ? "var(--cw-negative)" : "var(--cw-accent)"} stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <text x={fsPlot.padLeft + fsPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: weakIv ? "var(--cw-negative)" : "var(--cw-positive)" }}>
              ΔD = {fmtNum(stats.piHat, 2)} · F = {fmtNum(stats.fStat, 1)}
            </text>
          </g>

          <g transform="translate(318, 0)">
            <PlotGridAndAxes plot={rfPlot} xTicks={[0, 1]} yTicks={[-6, 0, 6, 12]} xAxisLabel="Instrument Z (0 vs 1)" xAxisLabelAlign="center" yAxisLabel="Reduced Form Y" tickFontSize={11} labelFontSize={11.5} />
            <g clipPath={`url(#${uid}-rf)`}>
              {stats.pts.map((p, i) => (
                <circle key={i} cx={rfPlot.sx(p.z + p.jx)} cy={rfPlot.sy(p.y)} r={2.2} fill="var(--cw-contrast)" opacity={0.3} />
              ))}
              <line x1={rfPlot.sx(0)} y1={rfPlot.sy(stats.y0)} x2={rfPlot.sx(1)} y2={rfPlot.sy(stats.y1)} stroke="var(--cw-contrast)" strokeWidth={2.6} />
              <circle cx={rfPlot.sx(0)} cy={rfPlot.sy(stats.y0)} r={5.2} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
              <circle cx={rfPlot.sx(1)} cy={rfPlot.sy(stats.y1)} r={5.2} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.8} />
            </g>
            <text x={rfPlot.padLeft + rfPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--cw-contrast)" }}>
              ΔY = {fmtNum(stats.phiHat, 2)} (n = {N})
            </text>
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 158" className="cw-svg" role="img" aria-label="Comparison of True tau, Naive OLS, and 2SLS Wald estimates with 95 percent confidence intervals">
          <defs><clipPath id={`${uid}-c`}><rect x={cmpPlot.padLeft} y={cmpPlot.padTop} width={cmpPlot.plotW} height={cmpPlot.plotH} /></clipPath></defs>
          {[-1, 0, 1, 2, 3, 4, 5].map((v) => (
            <g key={v}>
              <line x1={cmpPlot.sx(v)} x2={cmpPlot.sx(v)} y1={cmpPlot.padTop} y2={cmpPlot.padTop + cmpPlot.plotH} stroke="var(--cw-grid)" />
              <text x={cmpPlot.sx(v)} y={146} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 11 }}>{v > 0 ? `+${v}` : String(v)}</text>
            </g>
          ))}
          <rect x={cmpPlot.padLeft} y={cmpPlot.padTop} width={cmpPlot.plotW} height={cmpPlot.plotH} fill="none" stroke="var(--cw-hairline)" />
          <line x1={trueX} x2={trueX} y1={cmpPlot.padTop} y2={cmpPlot.padTop + cmpPlot.plotH} stroke="var(--cw-accent)" strokeWidth={1.8} strokeDasharray="4 3" />
          <text x={trueX} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11, fontWeight: 600, fill: "var(--cw-accent)" }}>True τ = +2.00</text>
          <text x={cmpPlot.padLeft + cmpPlot.plotW} y={18} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 10.5, fill: weakIv ? "var(--cw-negative)" : "var(--muted-foreground)" }}>
            {weakIv ? "Weak IV: 95% CI explodes!" : "Point est. + 95% CI & density"}
          </text>

          <g clipPath={`url(#${uid}-c)`}>
            <path d={bellPath(stats.ols, stats.seOls, olsY, 26)} fill="color-mix(in oklab, var(--cw-contrast) 18%, transparent)" stroke="var(--cw-contrast)" strokeWidth={1.2} />
            <line x1={clampPx(stats.ols - 1.96 * stats.seOls)} x2={clampPx(stats.ols + 1.96 * stats.seOls)} y1={olsY} y2={olsY} stroke="var(--cw-contrast)" strokeWidth={2.6} />
            <circle cx={clampPx(stats.ols)} cy={olsY} r={5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />

            {Number.isFinite(stats.iv) && (
              <>
                <path d={bellPath(stats.iv, stats.seIv, ivY, 26)} fill={ivOk ? "color-mix(in oklab, var(--cw-positive) 18%, transparent)" : "color-mix(in oklab, var(--cw-negative) 18%, transparent)"} stroke={ivOk ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.2} />
                <line x1={clampPx(ivLo)} x2={clampPx(ivHi)} y1={ivY} y2={ivY} stroke={ivOk ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={2.6} strokeDasharray={ivClipped ? "5 3" : undefined} />
                <circle cx={clampPx(stats.iv)} cy={ivY} r={5} fill={ivOk ? "var(--cw-positive)" : "var(--cw-negative)"} stroke="var(--card)" strokeWidth={1.6} />
              </>
            )}
          </g>

          <text x={82} y={olsY + 4} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--cw-contrast)" }}>Naive OLS</text>
          <text x={82} y={ivY + 4} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: ivOk ? "var(--cw-positive)" : "var(--cw-negative)" }}>2SLS Wald</text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">First-Stage F-Stat</span>
          <span className={`cw-metric-v ${weakIv ? "cw-negative" : "cw-positive"}`}>{fmtNum(stats.fStat, 1)}</span>
          <span className="cw-metric-k">{weakIv ? "Weak IV alert (F < 10)" : "Passes F ≥ 10 rule"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Naive OLS (SE)</span>
          <span className="cw-metric-v cw-contrast">{fmtNum(stats.ols, 2)} (±{fmtNum(stats.seOls, 2)})</span>
          <span className="cw-metric-k">Bias vs τ: {stats.ols - TRUE_TAU >= 0 ? "+" : ""}{fmtNum(stats.ols - TRUE_TAU, 2)}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">2SLS Wald (Robust SE)</span>
          <span className={`cw-metric-v ${ivOk ? "cw-positive" : "cw-negative"}`}>
            {Number.isFinite(stats.iv) ? `${fmtNum(stats.iv, 2)} (±${fmtNum(stats.seIv, 2)})` : "Undefined"}
          </span>
          <span className="cw-metric-k">{weakIv ? "Variance blows up as π → 0" : "True structural residual SE"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Exclusion Amplification</span>
          <span className={`cw-metric-v ${Math.abs(delta) > 0.02 ? "cw-negative" : ""}`}>
            <CourseMath tex={`\\delta/\\pi = ${exclBias >= 0 ? "+" : ""}${fmtNum(exclBias, 2)}`} />
          </span>
          <span className="cw-metric-k">Weak π magnifies tiny δ leaks</span>
        </div>
      </div>

      <p className="cw-note">
        Drag <CourseMath tex="\pi" /> below <CourseMath tex="0.45" /> to push <CourseMath tex="F < 10" />: 2SLS precision collapses and finite-sample estimates drift back toward biased OLS, while any exclusion leak <CourseMath tex="\delta \neq 0" /> explodes by <CourseMath tex="\delta/\pi" />.
      </p>
    </div>
  );
}
