import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes, clamp, createPlot, fmtNum, sampleAreaPath, samplePath, type WidgetProps,
} from "./calc-plot";

const TAP = { minHeight: 44 };
const PREV_PRESETS = [
  { label: "1% Rare Fraud", value: 0.01 },
  { label: "10% Skewed", value: 0.1 },
  { label: "50% Balanced", value: 0.5 },
] as const;

function erfApprox(x: number): number {
  const s = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return s * (1 - poly * Math.exp(-ax * ax));
}

const normalCdf = (z: number) => 0.5 * (1 + erfApprox(z / Math.SQRT2));
const normalPdf = (x: number, mu: number) => Math.exp(-0.5 * (x - mu) ** 2) / Math.sqrt(2 * Math.PI);

function evalMetrics(tau: number, dPrime: number, prev: number) {
  const fpr = 1 - normalCdf(tau);
  const tpr = 1 - normalCdf(tau - dPrime);
  const tp = prev * tpr;
  const fn = prev * (1 - tpr);
  const fp = (1 - prev) * fpr;
  const tn = (1 - prev) * (1 - fpr);
  const predPos = tp + fp;
  const precision = predPos > 1e-12 ? tp / predPos : 1;
  const f1 = precision + tpr > 1e-12 ? (2 * precision * tpr) / (precision + tpr) : 0;
  return { fpr, tpr, tp, fn, fp, tn, precision, f1, accuracy: tp + tn };
}

export function SlRocThresholdLabWidget({ config }: WidgetProps) {
  const clipDist = useId();
  const clipRoc = useId();
  const clipPr = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const [tau, setTau] = useState(typeof config?.defaultTau === "number" ? clamp(config.defaultTau, -2, 4.8) : 1.1);
  const [dPrime, setDPrime] = useState(typeof config?.defaultDPrime === "number" ? clamp(config.defaultDPrime, 0.5, 3.5) : 1.8);
  const [prev, setPrev] = useState(typeof config?.defaultPrevalence === "number" ? clamp(config.defaultPrevalence, 0.01, 0.5) : 0.01);

  const distPlot = useMemo(
    () => createPlot({ width: 620, height: 196, padLeft: 46, padRight: 20, padTop: 28, padBottom: 38, xMin: -3.5, xMax: 6.5, yMin: 0, yMax: 0.46 }),
    [],
  );
  const subPlot = useMemo(
    () => createPlot({ width: 296, height: 224, padLeft: 48, padRight: 16, padTop: 28, padBottom: 42, xMin: 0, xMax: 1, yMin: 0, yMax: 1 }),
    [],
  );

  const cur = useMemo(() => evalMetrics(tau, dPrime, prev), [tau, dPrime, prev]);
  const rocAuc = useMemo(() => normalCdf(dPrime / Math.SQRT2), [dPrime]);

  const curves = useMemo(() => {
    const steps = 110;
    const tHi = dPrime + 4.8;
    const tLo = -4.8;
    const rocPts: Array<[number, number]> = [[0, 0]];
    const prPts: Array<[number, number]> = [[0, 1]];
    for (let i = 0; i <= steps; i++) {
      const m = evalMetrics(tHi + ((tLo - tHi) * i) / steps, dPrime, prev);
      rocPts.push([m.fpr, m.tpr]);
      prPts.push([m.tpr, m.precision]);
    }
    rocPts.push([1, 1]);
    prPts.push([1, prev]);

    let prAuc = 0;
    for (let i = 1; i < prPts.length; i++) {
      prAuc += 0.5 * (prPts[i][1] + prPts[i - 1][1]) * Math.max(0, prPts[i][0] - prPts[i - 1][0]);
    }
    const toLine = (pts: Array<[number, number]>) =>
      pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${subPlot.sx(x).toFixed(1)},${subPlot.sy(y).toFixed(1)}`).join(" ");
    const toArea = (pts: Array<[number, number]>) =>
      `${toLine(pts)} L${subPlot.sx(1).toFixed(1)},${subPlot.sy(0).toFixed(1)} L${subPlot.sx(0).toFixed(1)},${subPlot.sy(0).toFixed(1)} Z`;
    return { rocLine: toLine(rocPts), rocArea: toArea(rocPts), prLine: toLine(prPts), prArea: toArea(prPts), prAuc };
  }, [dPrime, prev, subPlot]);

  const negPath = useMemo(() => samplePath((x) => normalPdf(x, 0), -3.5, 6.5, 160, distPlot), [distPlot]);
  const posPath = useMemo(() => samplePath((x) => normalPdf(x, dPrime), -3.5, 6.5, 160, distPlot), [dPrime, distPlot]);
  const fpArea = useMemo(() => sampleAreaPath((x) => normalPdf(x, 0), tau, 6.5, 90, distPlot), [tau, distPlot]);
  const tpArea = useMemo(() => sampleAreaPath((x) => normalPdf(x, dPrime), tau, 6.5, 90, distPlot), [tau, dPrime, distPlot]);

  const updateTau = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * distPlot.width;
    setTau(clamp(Math.round(distPlot.invX(px) * 20) / 20, -2.0, 4.8));
  };

  const tauPx = distPlot.sx(tau);
  const pillX = clamp(tauPx, distPlot.padLeft + 38, distPlot.padLeft + distPlot.plotW - 38);
  const nullAcc = 1 - prev;
  const tpC = Math.round(cur.tp * 10000);
  const fpC = Math.round(cur.fp * 10000);
  const fnC = Math.round(cur.fn * 10000);
  const tnC = Math.max(0, 10000 - tpC - fpC - fnC);
  const rareTrap = prev <= 0.05 && cur.precision < 0.35;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Class prevalence presets">
          {PREV_PRESETS.map((p) => (
            <button key={p.label} type="button" className="cw-btn" style={TAP} aria-pressed={Math.abs(prev - p.value) < 0.005} onClick={() => setPrev(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
        <span className="cw-control-label">
          Prevalence <CourseMath tex={`\\pi = ${(prev * 100).toFixed(0)}\\%`} /> · Null acc <CourseMath tex={`${(nullAcc * 100).toFixed(1)}\\%`} />
        </span>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Decision threshold <CourseMath tex="\tau" /></span>
            <span className="cw-control-val cw-accent">{fmtNum(tau, 2)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={-2.0} max={4.8} step={0.05} value={tau} aria-label="Decision threshold tau" onChange={(e) => setTau(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Class separation <CourseMath tex="d'" /></span>
            <span className="cw-control-val">{fmtNum(dPrime, 1)}</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.5} max={3.5} step={0.1} value={dPrime} aria-label="Score separation d prime" onChange={(e) => setDPrime(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Prevalence <CourseMath tex="\pi = P(Y=1)" /></span>
            <span className="cw-control-val cw-contrast">{(prev * 100).toFixed(0)}%</span>
          </div>
          <input type="range" className="cw-slider" style={TAP} min={0.01} max={0.5} step={0.01} value={prev} aria-label="Class prevalence pi" onChange={(e) => setPrev(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${distPlot.width} ${distPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Overlapping score distributions with draggable decision threshold"
          onPointerDown={(e) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateTau(e); }}
          onPointerMove={(e) => { if (draggingRef.current) updateTau(e); }}
          onPointerUp={() => { draggingRef.current = false; }}
          onPointerCancel={() => { draggingRef.current = false; }}
        >
          <defs><clipPath id={clipDist}><rect x={distPlot.padLeft} y={distPlot.padTop} width={distPlot.plotW} height={distPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={distPlot} xTicks={[-3, -2, -1, 0, 1, 2, 3, 4, 5, 6]} yTicks={[0, 0.2, 0.4]} xAxisLabel="Classifier score s (drag line to move τ)" xAxisLabelAlign="center" yAxisLabel="p(s | Y)" tickFontSize={12} labelFontSize={12.5} />
          <g clipPath={`url(#${clipDist})`}>
            <path d={tpArea} fill="var(--cw-accent-fill)" />
            <path d={fpArea} fill="var(--cw-contrast-soft)" />
            <path d={negPath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.1} strokeDasharray="5 3" />
            <path d={posPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
            <line x1={tauPx} x2={tauPx} y1={distPlot.padTop} y2={distPlot.sy(0)} stroke="var(--foreground)" strokeWidth={2} />
            <circle cx={tauPx} cy={distPlot.sy(normalPdf(tau, dPrime))} r={4.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.6} />
            <circle cx={tauPx} cy={distPlot.sy(normalPdf(tau, 0))} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.6} />
          </g>
          <rect x={pillX - 34} y={distPlot.padTop + 4} width={68} height={20} rx={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1} />
          <text x={pillX} y={distPlot.padTop + 18} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--foreground)" }}>τ = {fmtNum(tau, 2)}</text>
          <text x={distPlot.padLeft + distPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 12 }}>
            <tspan style={{ fill: "var(--cw-contrast)" }}>--- Neg N(0, 1)</tspan>
            <tspan style={{ fill: "var(--cw-accent)" }}>{`   — Pos N(${fmtNum(dPrime, 1)}, 1)`}</tspan>
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 620 224" className="cw-svg" role="img" aria-label="ROC curve and Precision-Recall curve side by side">
          <defs>
            <clipPath id={clipRoc}><rect x={subPlot.padLeft} y={subPlot.padTop} width={subPlot.plotW} height={subPlot.plotH} /></clipPath>
            <clipPath id={clipPr}><rect x={subPlot.padLeft} y={subPlot.padTop} width={subPlot.plotW} height={subPlot.plotH} /></clipPath>
          </defs>

          <g>
            <PlotGridAndAxes plot={subPlot} xTicks={[0, 0.25, 0.5, 0.75, 1]} yTicks={[0, 0.25, 0.5, 0.75, 1]} xAxisLabel="FPR (1 − Specificity)" xAxisLabelAlign="center" yAxisLabel="TPR (Recall)" tickFontSize={11.5} labelFontSize={12} />
            <g clipPath={`url(#${clipRoc})`}>
              <line x1={subPlot.sx(0)} y1={subPlot.sy(0)} x2={subPlot.sx(1)} y2={subPlot.sy(1)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="4 4" />
              <path d={curves.rocArea} fill="var(--cw-accent-soft)" />
              <path d={curves.rocLine} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} />
              <line x1={subPlot.sx(cur.fpr)} x2={subPlot.sx(cur.fpr)} y1={subPlot.sy(0)} y2={subPlot.sy(cur.tpr)} stroke="var(--cw-accent)" strokeWidth={1} strokeDasharray="3 3" />
              <line x1={subPlot.sx(0)} x2={subPlot.sx(cur.fpr)} y1={subPlot.sy(cur.tpr)} y2={subPlot.sy(cur.tpr)} stroke="var(--cw-accent)" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={subPlot.sx(cur.fpr)} cy={subPlot.sy(cur.tpr)} r={5.5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={2} />
            </g>
            <rect x={subPlot.padLeft + subPlot.plotW - 96} y={subPlot.padTop + subPlot.plotH - 26} width={90} height={20} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
            <text x={subPlot.padLeft + subPlot.plotW - 51} y={subPlot.padTop + subPlot.plotH - 12} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--cw-accent)" }}>AUC = {fmtNum(rocAuc, 3)}</text>
            <text x={subPlot.padLeft + subPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fill: "var(--muted-foreground)" }}>ROC (invariant to π)</text>
          </g>

          <g transform="translate(318, 0)">
            <PlotGridAndAxes plot={subPlot} xTicks={[0, 0.25, 0.5, 0.75, 1]} yTicks={[0, 0.25, 0.5, 0.75, 1]} xAxisLabel="Recall (TPR)" xAxisLabelAlign="center" yAxisLabel="Precision (PPV)" tickFontSize={11.5} labelFontSize={12} />
            <g clipPath={`url(#${clipPr})`}>
              <line x1={subPlot.sx(0)} y1={subPlot.sy(prev)} x2={subPlot.sx(1)} y2={subPlot.sy(prev)} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="4 4" />
              <path d={curves.prArea} fill="var(--cw-contrast-soft)" />
              <path d={curves.prLine} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.4} />
              <line x1={subPlot.sx(cur.tpr)} x2={subPlot.sx(cur.tpr)} y1={subPlot.sy(0)} y2={subPlot.sy(cur.precision)} stroke="var(--cw-contrast)" strokeWidth={1} strokeDasharray="3 3" />
              <line x1={subPlot.sx(0)} x2={subPlot.sx(cur.tpr)} y1={subPlot.sy(cur.precision)} y2={subPlot.sy(cur.precision)} stroke="var(--cw-contrast)" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={subPlot.sx(cur.tpr)} cy={subPlot.sy(cur.precision)} r={5.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={2} />
            </g>
            <rect x={subPlot.padLeft + subPlot.plotW - 108} y={subPlot.padTop + 6} width={102} height={20} rx={4} fill="var(--card)" stroke="var(--cw-hairline)" />
            <text x={subPlot.padLeft + subPlot.plotW - 57} y={subPlot.padTop + 20} textAnchor="middle" className="cw-svg-tag" style={{ fontSize: 11.5, fontWeight: 600, fill: "var(--cw-contrast)" }}>PR-AUC = {fmtNum(curves.prAuc, 3)}</text>
            <text x={subPlot.padLeft + subPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5, fill: "var(--muted-foreground)" }}>PR (baseline = {(prev * 100).toFixed(0)}%)</text>
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">TPR (Recall) · FPR</span>
          <span className="cw-metric-v cw-accent">{(cur.tpr * 100).toFixed(1)}% · {(cur.fpr * 100).toFixed(1)}%</span>
          <span className="cw-metric-k">Exact ROC AUC = {fmtNum(rocAuc, 3)}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Precision (PPV) · F₁</span>
          <span className={`cw-metric-v ${rareTrap ? "cw-negative" : "cw-contrast"}`}>{(cur.precision * 100).toFixed(1)}% · {fmtNum(cur.f1, 3)}</span>
          <span className="cw-metric-k">{rareTrap ? "False alarms flood alerts!" : `PR-AUC = ${fmtNum(curves.prAuc, 3)}`}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Accuracy vs Null (all-neg)</span>
          <span className="cw-metric-v">{(cur.accuracy * 100).toFixed(1)}% vs {(nullAcc * 100).toFixed(1)}%</span>
          <span className="cw-metric-k">{prev <= 0.05 ? "High accuracy hides weak precision" : "Balanced base rate"}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Confusion (per 10,000)</span>
          <span className="cw-metric-v">TP {tpC} · FP {fpC}</span>
          <span className="cw-metric-k">FN {fnC} · TN {tnC}</span>
        </div>
      </div>

      <p className="cw-note">
        Toggle <strong>1% Rare Fraud</strong> vs <strong>50% Balanced</strong>: ROC never moves (
        <CourseMath tex={`\\text{AUC} = \\Phi(d'/\\sqrt{2}) = ${fmtNum(rocAuc, 3)}`} />), while Precision plunges under rare prevalence because small FPR still generates hundreds of false alerts against only {Math.round(prev * 10000)} real cases per 10,000.
      </p>
    </div>
  );
}
