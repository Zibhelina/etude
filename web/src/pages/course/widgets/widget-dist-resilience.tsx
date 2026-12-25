import { useMemo, useState } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, createPlot, type WidgetProps } from "./calc-plot";

interface SimTick {
  t: number;
  offered: number;
  goodput: number;
  queue: number;
  latMs: number;
}

const TICKS = 25;
const SINGLE_P = 0.01;
const TAP = { minHeight: 44 };

function runStormSim(lambda: number, mu: number, retryMult: number, protectedMode: boolean): SimTick[] {
  const out: SimTick[] = [];
  let q = lambda < mu ? Math.min(20, lambda / Math.max(1, mu - lambda)) : 25;

  for (let t = 0; t < TICKS; t++) {
    const cap = t >= 6 && t <= 8 ? mu * 0.62 : mu;
    const latMs = ((q + 1) / Math.max(1, cap)) * 1000;
    const timeoutFrac = clamp((latMs - 95) / 135, 0, 1);

    let offered: number;
    let admitted: number;
    let goodput: number;

    if (protectedMode) {
      const retryEff = 1 + Math.min(0.1, (retryMult - 1) * 0.1) * timeoutFrac;
      offered = lambda * retryEff;
      admitted = Math.min(offered, cap * 0.85);
      const served = Math.min(cap, q + admitted);
      q = clamp(q + admitted - served, 0, 45);
      const postLat = ((q + 1) / Math.max(1, cap)) * 1000;
      const postFail = clamp((postLat - 120) / 150, 0, 0.35);
      goodput = served * (1 - postFail);
      out.push({ t, offered, goodput, queue: q, latMs: postLat });
    } else {
      offered = lambda * (1 + (retryMult - 1) * timeoutFrac);
      const served = Math.min(cap, q + offered);
      q = clamp(q + offered - served, 0, 380);
      const postLat = ((q + 1) / Math.max(1, cap)) * 1000;
      const postTimeout = clamp((postLat - 95) / 135, 0, 1);
      goodput = served * (1 - 0.84 * postTimeout);
      out.push({ t, offered, goodput, queue: q, latMs: postLat });
    }
  }
  return out;
}

export function DistResilienceLabWidget({ config }: WidgetProps) {
  const initLambda = typeof config?.defaultLambda === "number" ? clamp(config.defaultLambda, 20, 120) : 76;
  const initMu = typeof config?.defaultMu === "number" ? clamp(config.defaultMu, 60, 140) : 100;
  const initK = typeof config?.defaultFanout === "number" ? clamp(Math.round(config.defaultFanout), 1, 50) : 15;

  const [lambda, setLambda] = useState(initLambda);
  const [mu, setMu] = useState(initMu);
  const [fanout, setFanout] = useState(initK);
  const [retryMult, setRetryMult] = useState(2.5);
  const [cbEnabled, setCbEnabled] = useState(false);

  const sim = useMemo(() => {
    const series = runStormSim(lambda, mu, retryMult, cbEnabled);
    const end = series[series.length - 1];
    const collapsed = !cbEnabled && (end.queue > 60 || end.goodput < Math.min(lambda, mu) * 0.55);
    const tailHitProb = 1 - (1 - SINGLE_P) ** fanout;
    const effRate = cbEnabled ? Math.min(lambda, mu * 0.85) : end.offered;
    const baseMeanMs = collapsed
      ? end.latMs
      : 1000 / Math.max(4, mu - Math.min(effRate, mu * 0.96));
    const fanoutP99Ms = -baseMeanMs * Math.log(1 - 0.99 ** (1 / fanout));
    const littlesL = (end.goodput * baseMeanMs) / 1000 + (collapsed ? end.queue : 0);
    return { series, end, collapsed, tailHitProb, effRate, baseMeanMs, fanoutP99Ms, littlesL };
  }, [lambda, mu, fanout, retryMult, cbEnabled]);

  const yMaxLeft = Math.max(160, Math.ceil((Math.max(mu, ...sim.series.map((s) => s.offered)) * 1.1) / 40) * 40);
  const leftPlot = useMemo(
    () => createPlot({ width: 348, height: 276, padLeft: 44, padRight: 14, padTop: 34, padBottom: 38, xMin: 0, xMax: TICKS - 1, yMin: 0, yMax: yMaxLeft }),
    [yMaxLeft],
  );
  const rightPlot = useMemo(
    () => createPlot({ width: 632, height: 276, padLeft: 406, padRight: 16, padTop: 34, padBottom: 38, xMin: 1, xMax: 50, yMin: 0, yMax: 50 }),
    [],
  );

  const goodputPath = sim.series
    .map((pt, i) => `${i === 0 ? "M" : "L"}${leftPlot.sx(pt.t).toFixed(1)},${leftPlot.sy(pt.goodput).toFixed(1)}`)
    .join(" ");
  const offeredPath = sim.series
    .map((pt, i) => `${i === 0 ? "M" : "L"}${leftPlot.sx(pt.t).toFixed(1)},${leftPlot.sy(Math.min(yMaxLeft, pt.offered)).toFixed(1)}`)
    .join(" ");

  const tailCurvePts = Array.from({ length: 50 }, (_, idx) => {
    const k = idx + 1;
    const pct = (1 - (1 - SINGLE_P) ** k) * 100;
    return { k, pct };
  });
  const tailLine = tailCurvePts
    .map((p, i) => `${i === 0 ? "M" : "L"}${rightPlot.sx(p.k).toFixed(1)},${rightPlot.sy(p.pct).toFixed(1)}`)
    .join(" ");
  const tailArea = `${tailLine} L${rightPlot.sx(50).toFixed(1)},${rightPlot.sy(0).toFixed(1)} L${rightPlot.sx(1).toFixed(1)},${rightPlot.sy(0).toFixed(1)} Z`;

  const curTailPct = sim.tailHitProb * 100;
  const curTailX = rightPlot.sx(fanout);
  const curTailY = rightPlot.sy(curTailPct);
  const rho = lambda / mu;

  return (
    <div className="cw-body">
      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Arrival rate <CourseMath tex="\lambda" /></span>
            <span className="cw-control-val">{lambda} req/s</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={20} max={120} step={2} value={lambda} aria-label="Arrival rate lambda" onChange={(e) => setLambda(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Service capacity <CourseMath tex="\mu" /></span>
            <span className="cw-control-val">{mu} req/s</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={60} max={140} step={5} value={mu} aria-label="Service capacity mu" onChange={(e) => setMu(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Microservice fanout <CourseMath tex="k" /></span>
            <span className="cw-control-val cw-contrast">{fanout} leaf RPCs</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={1} max={50} step={1} value={fanout} aria-label="Microservice fanout k" onChange={(e) => setFanout(Number(e.target.value))} />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Retry multiplier <CourseMath tex="r" /></span>
            <span className="cw-control-val">{retryMult.toFixed(2)}×</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={1} max={4} step={0.25} value={retryMult} aria-label="Client retry multiplier" onChange={(e) => setRetryMult(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-row-between">
        <button
          type="button"
          className="cw-btn"
          style={TAP}
          aria-pressed={cbEnabled}
          onClick={() => setCbEnabled((v) => !v)}
        >
          {cbEnabled ? <ShieldCheck size={15} aria-hidden /> : <ShieldOff size={15} aria-hidden />}
          <span>Circuit Breaker + Load Shedding: {cbEnabled ? "ON" : "OFF"}</span>
        </button>
        <span className="cw-control-label">
          Offered <CourseMath tex="\rho = \lambda/\mu" /> = <strong className={rho >= 0.9 ? "cw-negative" : "cw-accent"}>{(rho * 100).toFixed(0)}%</strong>
        </span>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 276" className="cw-svg" role="img" aria-label="Retry storm goodput trajectory and fanout tail latency amplification curve">
          {/* Left Panel: Overload & Retry-Storm Timeline */}
          <text x={leftPlot.padLeft} y={20} className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--foreground)" }}>
            Goodput (req/s)
          </text>
          <text x={leftPlot.padLeft + leftPlot.plotW} y={20} textAnchor="end" className="cw-svg-tag" style={{ fill: sim.collapsed ? "var(--cw-negative)" : "var(--cw-accent)", fontSize: 10.5, fontWeight: 600 }}>
            {sim.collapsed ? "METASTABLE COLLAPSE" : cbEnabled ? "SHEDDING STABLE" : "HEALTHY"}
          </text>

          <rect
            x={leftPlot.sx(6)}
            y={leftPlot.padTop}
            width={leftPlot.sx(8) - leftPlot.sx(6)}
            height={leftPlot.plotH}
            fill="color-mix(in oklab, var(--cw-negative) 10%, transparent)"
          />
          <text x={leftPlot.sx(7)} y={leftPlot.padTop + 13} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontSize: 10 }}>
            3s dip
          </text>

          {[0, 0.5, 1].map((frac) => {
            const v = yMaxLeft * frac;
            const py = leftPlot.sy(v);
            return (
              <g key={`ly-${frac}`}>
                <line x1={leftPlot.padLeft} x2={leftPlot.padLeft + leftPlot.plotW} y1={py} y2={py} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={leftPlot.padLeft - 6} y={py + 4} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                  {Math.round(v)}
                </text>
              </g>
            );
          })}
          {[0, 6, 12, 18, 24].map((t) => (
            <text key={`lx-${t}`} x={leftPlot.sx(t)} y={leftPlot.padTop + leftPlot.plotH + 16} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
              {t}s
            </text>
          ))}

          <rect x={leftPlot.padLeft} y={leftPlot.padTop} width={leftPlot.plotW} height={leftPlot.plotH} fill="none" stroke="var(--cw-hairline)" strokeWidth={1} />
          <line x1={leftPlot.padLeft} x2={leftPlot.padLeft + leftPlot.plotW} y1={leftPlot.sy(mu)} y2={leftPlot.sy(mu)} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="3 3" />
          <text x={leftPlot.padLeft + 4} y={leftPlot.sy(mu) - 4} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>
            μ={mu}
          </text>

          <path d={offeredPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.8} strokeDasharray="5 3" strokeLinejoin="round" />
          <path d={goodputPath} fill="none" stroke={sim.collapsed ? "var(--cw-negative)" : "var(--cw-accent)"} strokeWidth={2.5} strokeLinejoin="round" />

          <text x={leftPlot.padLeft} y={268} className="cw-svg-tag" style={{ fill: sim.collapsed ? "var(--cw-negative)" : "var(--cw-accent)", fontSize: 11 }}>
            — Goodput
          </text>
          <text x={leftPlot.padLeft + 84} y={268} className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 11 }}>
            --- Offered load
          </text>

          {/* Divider */}
          <line x1={362} y1={16} x2={362} y2={266} stroke="var(--cw-hairline)" strokeWidth={1} />

          {/* Right Panel: Fanout Tail Amplification Curve */}
          <text x={rightPlot.padLeft} y={20} className="cw-svg-tag" fontWeight={600} style={{ fill: "var(--foreground)", fontSize: 11.5 }}>
            Tail Prob: 1 − (1−p)ᵏ
          </text>
          <text x={rightPlot.padLeft + rightPlot.plotW} y={20} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
            p = 1%
          </text>

          {[0, 25, 50].map((v) => {
            const py = rightPlot.sy(v);
            return (
              <g key={`ry-${v}`}>
                <line x1={rightPlot.padLeft} x2={rightPlot.padLeft + rightPlot.plotW} y1={py} y2={py} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={rightPlot.padLeft - 6} y={py + 4} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
                  {v}%
                </text>
              </g>
            );
          })}
          {[1, 15, 30, 50].map((k) => (
            <text key={`rx-${k}`} x={rightPlot.sx(k)} y={rightPlot.padTop + rightPlot.plotH + 16} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
              k={k}
            </text>
          ))}

          <rect x={rightPlot.padLeft} y={rightPlot.padTop} width={rightPlot.plotW} height={rightPlot.plotH} fill="none" stroke="var(--cw-hairline)" strokeWidth={1} />
          <path d={tailArea} fill="var(--cw-accent-soft)" />
          <path d={tailLine} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinejoin="round" />

          <line x1={curTailX} x2={curTailX} y1={rightPlot.sy(0)} y2={curTailY} stroke="var(--cw-contrast)" strokeWidth={1.3} strokeDasharray="3 3" />
          <circle cx={curTailX} cy={curTailY} r={5.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
          <text
            x={fanout > 30 ? curTailX - 9 : curTailX + 9}
            y={Math.max(rightPlot.padTop + 14, curTailY - 6)}
            textAnchor={fanout > 30 ? "end" : "start"}
            className="cw-svg-tick"
            fontWeight={600}
            stroke="var(--cw-stage-bg)"
            strokeWidth={4}
            paintOrder="stroke"
            style={{ fill: "var(--cw-contrast)" }}
          >
            {curTailPct.toFixed(1)}%
          </text>

          <text x={rightPlot.padLeft + rightPlot.plotW / 2} y={268} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
            Parallel downstream calls (k)
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Little&apos;s Law <CourseMath tex="L = \lambda W" /></span>
          <span className="cw-metric-v">{sim.littlesL.toFixed(1)} in-flight ({sim.baseMeanMs > 999 ? ">1s" : `${sim.baseMeanMs.toFixed(0)} ms`} avg)</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Fanout slow hit <CourseMath tex="1 - (1-p)^k" /></span>
          <span className="cw-metric-v cw-contrast">{curTailPct.toFixed(1)}% at k={fanout}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Fanned-out <CourseMath tex="p_{99}" /> latency</span>
          <span className={`cw-metric-v ${sim.collapsed ? "cw-negative" : "cw-accent"}`}>
            {sim.collapsed ? `>${Math.round(sim.fanoutP99Ms)} ms (Timeout)` : `${Math.round(sim.fanoutP99Ms)} ms`}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Sustained goodput</span>
          <span className={`cw-metric-v ${sim.collapsed ? "cw-negative" : "cw-positive"}`}>
            {sim.end.goodput.toFixed(0)} req/s
          </span>
        </div>
      </div>

      <p className="cw-note">
        {sim.collapsed
          ? `Metastable retry storm: even after the 3s dip ends, ${retryMult.toFixed(2)}× retries keep offered load (${sim.end.offered.toFixed(0)} req/s) above capacity μ=${mu}, pinning queues full. Toggle Circuit Breaker + Load Shedding ON to recover!`
          : cbEnabled
            ? `Load shedding caps admission at 85% of μ and limits retry budgets, absorbing the transient dip without queue explosion while holding ${sim.end.goodput.toFixed(0)} req/s goodput.`
            : `Service stays below the retry-storm threshold right now. Raise arrival rate λ or retry multiplier r to trigger metastable collapse during the 3s dip.`}
      </p>
    </div>
  );
}
