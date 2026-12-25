import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  formatSciTex,
  type PlotMapper,
  type WidgetProps,
} from "./calc-plot";

type TaylorPresetId = "sin" | "cos" | "exp" | "ln1p";
type SignedTerm = { sign: "+" | "-"; body: string };

interface TaylorPreset {
  id: TaylorPresetId;
  tex: string;
  centers: number[];
  xMin: number; xMax: number; yMin: number; yMax: number;
  xSliderMin: number; xSliderMax: number; defaultX0: number;
  xTicks: number[]; yTicks: number[];
  fn: (x: number) => number;
}

const PI_4 = Math.PI / 4;
const TRIG_TICKS = [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI];

const TAYLOR_PRESETS: TaylorPreset[] = [
  {
    id: "sin", tex: "\\sin x", centers: [0, PI_4, 1],
    xMin: -Math.PI * 1.5, xMax: Math.PI * 1.5, yMin: -2.4, yMax: 2.4,
    xSliderMin: -4.2, xSliderMax: 4.2, defaultX0: 2.3,
    xTicks: TRIG_TICKS, yTicks: [-2, -1, 0, 1, 2], fn: (x) => Math.sin(x),
  },
  {
    id: "cos", tex: "\\cos x", centers: [0, PI_4, 1],
    xMin: -Math.PI * 1.5, xMax: Math.PI * 1.5, yMin: -2.4, yMax: 2.4,
    xSliderMin: -4.2, xSliderMax: 4.2, defaultX0: 2.1,
    xTicks: TRIG_TICKS, yTicks: [-2, -1, 0, 1, 2], fn: (x) => Math.cos(x),
  },
  {
    id: "exp", tex: "e^x", centers: [0, 1],
    xMin: -2.6, xMax: 2.6, yMin: -0.6, yMax: 8.5,
    xSliderMin: -2.2, xSliderMax: 2.1, defaultX0: 1.6,
    xTicks: [-2, -1, 0, 1, 2], yTicks: [0, 2, 4, 6, 8], fn: (x) => Math.exp(x),
  },
  {
    id: "ln1p", tex: "\\ln(1+x)", centers: [0, 1],
    xMin: -1.0, xMax: 2.6, yMin: -2.4, yMax: 1.8,
    xSliderMin: -0.8, xSliderMax: 2.2, defaultX0: 0.85,
    xTicks: [-0.5, 0, 0.5, 1, 1.5, 2], yTicks: [-2, -1, 0, 1], fn: (x) => Math.log(1 + x),
  },
];

const FACT: number[] = [1];
for (let k = 1; k <= 13; k++) FACT.push(FACT[k - 1] * k);

function trigDeriv(id: "sin" | "cos", a: number, k: number): number {
  const s = Math.sin(a);
  const c = Math.cos(a);
  return (id === "sin" ? [s, c, -s, -c] : [c, -s, -c, s])[k % 4];
}

function taylorCoeffs(id: TaylorPresetId, a: number, n: number): number[] {
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    if (id === "sin" || id === "cos") out.push(trigDeriv(id, a, k) / FACT[k]);
    else if (id === "exp") out.push(Math.exp(a) / FACT[k]);
    else out.push(k === 0 ? Math.log(1 + a) : (k % 2 === 1 ? 1 : -1) / (k * Math.pow(1 + a, k)));
  }
  return out;
}

function evalPoly(coeffs: number[], a: number, x: number): number {
  const u = x - a;
  let acc = 0;
  for (let k = coeffs.length - 1; k >= 0; k--) acc = acc * u + coeffs[k];
  return acc;
}

function lagrangeBound(id: TaylorPresetId, a: number, n: number, x0: number): { bound: number; mLabel: string } {
  const dist = Math.abs(x0 - a);
  if (dist === 0) return { bound: 0, mLabel: "M = 0" };
  if (id === "sin" || id === "cos") return { bound: Math.pow(dist, n + 1) / FACT[n + 1], mLabel: "M = 1" };
  if (id === "exp") {
    const hi = Math.max(a, x0);
    return { bound: (Math.exp(hi) * Math.pow(dist, n + 1)) / FACT[n + 1], mLabel: `M = e^{${fmtNum(hi, 2)}}` };
  }
  const lo = Math.min(a, x0);
  return { bound: Math.pow(dist / Math.max(1e-6, 1 + lo), n + 1) / (n + 1), mLabel: `\\xi_{\\min} = ${fmtNum(lo, 2)}` };
}

function centerTex(a: number): string {
  if (Math.abs(a) < 1e-6) return "0";
  return Math.abs(a - PI_4) < 1e-6 ? "\\tfrac{\\pi}{4}" : String(a);
}

function formatErrTex(v: number): string {
  if (!Number.isFinite(v)) return "\\infty";
  if (v < 1e-12) return "0";
  return v < 0.001 || v >= 1000 ? formatSciTex(v) : v.toFixed(5);
}

function joinTerms(terms: SignedTerm[]): string {
  if (terms.length === 0) return "0";
  const rest = (list: SignedTerm[]) => list.map((t) => ` ${t.sign} ${t.body}`).join("");
  const head = terms[0].sign === "-" ? `-${terms[0].body}` : terms[0].body;
  if (terms.length <= 5) return head + rest(terms.slice(1));
  const last = terms[terms.length - 1];
  return `${head}${rest(terms.slice(1, 4))} + \\cdots ${last.sign} ${last.body}`;
}

function buildTaylorTex(id: TaylorPresetId, a: number, n: number): string {
  const terms: SignedTerm[] = [];
  const fracTerm = (u: string, k: number) => (k === 0 ? "1" : k === 1 ? u : `\\frac{${u}^{${k}}}{${k}!}`);

  if (Math.abs(a) < 1e-6) {
    for (let k = 0; k <= n; k++) {
      if (id === "sin" && k % 2 === 1) {
        terms.push({ sign: ((k - 1) / 2) % 2 === 0 ? "+" : "-", body: fracTerm("x", k) });
      } else if (id === "cos" && k % 2 === 0) {
        terms.push({ sign: (k / 2) % 2 === 0 ? "+" : "-", body: fracTerm("x", k) });
      } else if (id === "exp") {
        terms.push({ sign: "+", body: fracTerm("x", k) });
      } else if (id === "ln1p" && k >= 1) {
        terms.push({ sign: k % 2 === 1 ? "+" : "-", body: k === 1 ? "x" : `\\frac{x^{${k}}}{${k}}` });
      }
    }
    return `T_{${n}}(x) = ${joinTerms(terms)}`;
  }
  if (id === "exp") {
    for (let k = 0; k <= n; k++) terms.push({ sign: "+", body: fracTerm("(x-1)", k) });
    return n === 0 ? "T_{0}(x) = e" : `T_{${n}}(x) = e\\!\\left(${joinTerms(terms)}\\right)`;
  }
  if (id === "ln1p") {
    terms.push({ sign: "+", body: "\\ln 2" });
    for (let k = 1; k <= n; k++) {
      terms.push({ sign: k % 2 === 1 ? "+" : "-", body: k === 1 ? "\\frac{x-1}{2}" : `\\frac{(x-1)^{${k}}}{${k}\\cdot 2^{${k}}}` });
    }
    return `T_{${n}}(x) = ${joinTerms(terms)}`;
  }
  if (Math.abs(a - PI_4) < 1e-6) {
    const signs: Array<"+" | "-"> = id === "sin" ? ["+", "+", "-", "-"] : ["+", "-", "-", "+"];
    for (let k = 0; k <= n; k++) terms.push({ sign: signs[k % 4], body: fracTerm("(x - \\tfrac{\\pi}{4})", k) });
    return n === 0 ? "T_{0}(x) = \\tfrac{\\sqrt{2}}{2}" : `T_{${n}}(x) = \\tfrac{\\sqrt{2}}{2}\\!\\left(${joinTerms(terms)}\\right)`;
  }
  for (let k = 0; k <= n; k++) {
    const d = trigDeriv(id, a, k);
    const mag = Math.abs(d).toFixed(2);
    terms.push({ sign: d >= 0 ? "+" : "-", body: k === 0 ? mag : k === 1 ? `${mag}(x-1)` : `\\frac{${mag}}{${k}!}(x-1)^{${k}}` });
  }
  return `T_{${n}}(x) = ${joinTerms(terms)}`;
}

function sampleBoundedPath(fn: (x: number) => number, xStart: number, xEnd: number, steps: number, plot: PlotMapper): string {
  const span = plot.yMax - plot.yMin;
  const lo = plot.yMin - span * 2.5;
  const hi = plot.yMax + span * 2.5;
  const segs: string[] = [];
  let penDown = false;
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const y = fn(x);
    if (!Number.isFinite(y) || y < lo || y > hi) { penDown = false; continue; }
    segs.push(`${penDown ? "L" : "M"}${plot.sx(x).toFixed(2)},${plot.sy(y).toFixed(2)}`);
    penDown = true;
  }
  return segs.join(" ");
}

export function TaylorApproximatorWidget({ config }: WidgetProps) {
  const clipId = useId();
  const initPreset: TaylorPresetId =
    typeof config?.defaultPreset === "string" && TAYLOR_PRESETS.some((p) => p.id === config.defaultPreset)
      ? (config.defaultPreset as TaylorPresetId)
      : "sin";
  const startPreset = TAYLOR_PRESETS.find((p) => p.id === initPreset) ?? TAYLOR_PRESETS[0];
  const initDegree = typeof config?.defaultDegree === "number" ? clamp(Math.round(config.defaultDegree), 0, 11) : 3;
  const rawCenter = config?.defaultCenter;
  const initCenter =
    typeof rawCenter === "number" ? (startPreset.centers.find((c) => Math.abs(c - rawCenter) < 1e-4) ?? 0) : 0;
  const rawX = typeof config?.defaultX0 === "number" ? config.defaultX0 : typeof config?.defaultX === "number" ? config.defaultX : startPreset.defaultX0;

  const [presetId, setPresetId] = useState<TaylorPresetId>(initPreset);
  const [center, setCenter] = useState<number>(initCenter);
  const [degree, setDegree] = useState<number>(initDegree);
  const [x0, setX0] = useState<number>(clamp(rawX, startPreset.xSliderMin, startPreset.xSliderMax));
  const [dragging, setDragging] = useState(false);

  const preset = TAYLOR_PRESETS.find((p) => p.id === presetId) ?? TAYLOR_PRESETS[0];
  const safeCenter = preset.centers.some((c) => Math.abs(c - center) < 1e-5) ? center : preset.centers[0];
  const safeX0 = clamp(x0, preset.xSliderMin, preset.xSliderMax);

  const plot = useMemo(
    () => createPlot({
      width: 640, height: 292, padLeft: 48, padRight: 28, padTop: 28, padBottom: 34,
      xMin: preset.xMin, xMax: preset.xMax, yMin: preset.yMin, yMax: preset.yMax,
    }),
    [preset],
  );

  const coeffs = useMemo(() => taylorCoeffs(preset.id, safeCenter, degree), [preset.id, safeCenter, degree]);
  const fxPath = useMemo(
    () => sampleBoundedPath(preset.fn, preset.id === "ln1p" ? -0.96 : preset.xMin, preset.xMax, 220, plot),
    [preset, plot],
  );
  const tnPath = useMemo(
    () => sampleBoundedPath((x) => evalPoly(coeffs, safeCenter, x), preset.xMin, preset.xMax, 240, plot),
    [coeffs, safeCenter, preset, plot],
  );
  const formulaTex = useMemo(() => buildTaylorTex(preset.id, safeCenter, degree), [preset.id, safeCenter, degree]);

  const fx0 = preset.fn(safeX0);
  const tnx0 = evalPoly(coeffs, safeCenter, safeX0);
  const absErr = Math.abs(fx0 - tnx0);
  const lagrange = useMemo(() => lagrangeBound(preset.id, safeCenter, degree, safeX0), [preset.id, safeCenter, degree, safeX0]);

  const px0 = plot.sx(safeX0);
  const pyFx = plot.sy(fx0);
  const pyTn = plot.sy(clamp(tnx0, preset.yMin - 2, preset.yMax + 2));
  const tnInPlot = tnx0 >= preset.yMin && tnx0 <= preset.yMax;
  const errPx = Math.abs(pyFx - pyTn);
  const convRight = preset.id === "ln1p" ? safeCenter + (1 + safeCenter) : null;

  const updateXFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    setX0(Math.round(clamp(plot.invX(svgX), preset.xSliderMin, preset.xSliderMax) * 20) / 20);
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Taylor function presets">
          {TAYLOR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              className="cw-tab"
              aria-selected={p.id === preset.id}
              onClick={() => {
                setPresetId(p.id);
                setCenter((prev) => (p.centers.some((c) => Math.abs(c - prev) < 1e-5) ? prev : p.centers[0]));
                setX0(p.defaultX0);
              }}
            >
              <CourseMath tex={p.tex} />
            </button>
          ))}
        </div>

        <div className="cw-row" role="group" aria-label="Expansion center a">
          <span className="cw-control-label">Center <CourseMath tex="a" /></span>
          {preset.centers.map((c) => (
            <button key={c} type="button" className="cw-btn cw-btn-compact" aria-pressed={Math.abs(safeCenter - c) < 1e-5} onClick={() => setCenter(c)}>
              <CourseMath tex={centerTex(c)} />
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Polynomial degree <CourseMath tex="n" /></span>
            <span className="cw-control-val">{degree}</span>
          </div>
          <input type="range" className="cw-slider" min={0} max={11} step={1} value={degree} aria-label="Taylor polynomial degree n" onChange={(e) => setDegree(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Probe point <CourseMath tex="x_0" /> (or drag plot)</span>
            <span className="cw-control-val">{fmtNum(safeX0, 2)}</span>
          </div>
          <input type="range" className="cw-slider" min={preset.xSliderMin} max={preset.xSliderMax} step={0.05} value={safeX0} aria-label="Probe point x0" onChange={(e) => setX0(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${plot.width} ${plot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Taylor polynomial approximation plot"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); updateXFromPointer(e); }}
          onPointerMove={(e) => { if (dragging) updateXFromPointer(e); }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={clipId}><rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} /></clipPath>
          </defs>

          <PlotGridAndAxes plot={plot} xTicks={preset.xTicks} yTicks={preset.yTicks} xAxisLabel="x" yAxisLabel="y" />

          <g transform={`translate(${plot.padLeft + plot.plotW - 196}, ${plot.padTop - 11})`}>
            <line x1={0} y1={0} x2={16} y2={0} stroke="var(--foreground)" strokeWidth={2.2} />
            <text x={22} y={4} className="cw-svg-label">f(x)</text>
            <line x1={62} y1={0} x2={78} y2={0} stroke="var(--cw-accent)" strokeWidth={2.2} />
            <text x={84} y={4} className="cw-svg-label" style={{ fill: "var(--cw-accent)" }}>
              T<tspan dy={3} fontSize={9}>n</tspan><tspan dy={-3}>(x)</tspan>
            </text>
            <line x1={134} y1={0} x2={150} y2={0} stroke="var(--cw-contrast)" strokeWidth={2.4} />
            <text x={156} y={4} className="cw-svg-tag" style={{ fill: "var(--cw-contrast)" }}>Error</text>
          </g>

          {convRight !== null && convRight < preset.xMax && (
            <text x={plot.sx(convRight)} y={plot.padTop - 8} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-negative)" }}>
              R = {1 + safeCenter}
            </text>
          )}

          <g clipPath={`url(#${clipId})`}>
            {convRight !== null && convRight < preset.xMax && (
              <line x1={plot.sx(convRight)} x2={plot.sx(convRight)} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-negative)" strokeWidth={1} strokeDasharray="3 4" opacity={0.55} />
            )}
            <line x1={plot.sx(safeCenter)} x2={plot.sx(safeCenter)} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="2 3" />
            <path d={fxPath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />
            <path d={tnPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" />
            <line x1={px0} x2={px0} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-contrast)" strokeWidth={1} strokeDasharray="2 3" opacity={0.45} />
            <line x1={px0} x2={px0} y1={pyFx} y2={pyTn} stroke="var(--cw-contrast)" strokeWidth={2.6} strokeLinecap="round" />

            {errPx >= 24 && (
              <text
                x={px0 < plot.padLeft + plot.plotW - 56 ? px0 + 8 : px0 - 8}
                y={clamp((pyFx + pyTn) / 2 + 4, plot.padTop + 14, plot.padTop + plot.plotH - 8)}
                textAnchor={px0 < plot.padLeft + plot.plotW - 56 ? "start" : "end"}
                className="cw-svg-tick"
                style={{ fill: "var(--cw-contrast)" }}
              >
                |R<tspan dy={2.5} fontSize={9}>n</tspan><tspan dy={-2.5}>|</tspan>
              </text>
            )}

            <circle cx={plot.sx(safeCenter)} cy={plot.sy(preset.fn(safeCenter))} r={4.2} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
            <circle cx={px0} cy={pyFx} r={4.8} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.5} />
            {tnInPlot && <circle cx={px0} cy={pyTn} r={4.8} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />}
          </g>
        </svg>
      </div>

      <CourseMath display tex={formulaTex} />

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Exact value</span>
          <span className="cw-metric-v"><CourseMath tex={`f(${fmtNum(safeX0, 2)}) = ${fmtNum(fx0, 5)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Taylor polynomial</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`T_{${degree}}(${fmtNum(safeX0, 2)}) = ${fmtNum(tnx0, 5)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Absolute error</span>
          <span className={`cw-metric-v ${absErr < 1e-3 ? "cw-positive" : "cw-contrast"}`}>
            <CourseMath tex={`|R_{${degree}}| = ${formatErrTex(absErr)}`} />
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Lagrange bound</span>
          <span className="cw-metric-v"><CourseMath tex={`\\le ${formatErrTex(lagrange.bound)}`} /></span>
          <span className="cw-metric-k"><CourseMath tex={lagrange.mLabel} /></span>
        </div>
      </div>
    </div>
  );
}
