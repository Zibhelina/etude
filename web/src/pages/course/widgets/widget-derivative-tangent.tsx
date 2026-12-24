import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  samplePath,
  type WidgetProps,
} from "./calc-plot";

interface DerivPreset {
  id: "parabola" | "cubic" | "sine";
  tex: string;
  derivTex: string;
  fn: (x: number) => number;
  df: (x: number) => number;
  xMin: number;
  xMax: number;
  xSliderMin: number;
  xSliderMax: number;
  yMin: number;
  yMax: number;
  dMin: number;
  dMax: number;
  xTicks: number[];
  yTicks: number[];
  dTicks: number[];
}

const DERIV_PRESETS: DerivPreset[] = [
  {
    id: "parabola",
    tex: "f(x) = \\tfrac{1}{2}x^2",
    derivTex: "f'(x) = x",
    fn: (x) => 0.5 * x * x,
    df: (x) => x,
    xMin: -3,
    xMax: 3,
    xSliderMin: -2.2,
    xSliderMax: 2.2,
    yMin: -0.5,
    yMax: 4.8,
    dMin: -3.2,
    dMax: 3.2,
    xTicks: [-2, -1, 0, 1, 2],
    yTicks: [0, 2, 4],
    dTicks: [-2, 0, 2],
  },
  {
    id: "cubic",
    tex: "f(x) = \\tfrac{1}{3}x^3 - x",
    derivTex: "f'(x) = x^2 - 1",
    fn: (x) => (x * x * x) / 3 - x,
    df: (x) => x * x - 1,
    xMin: -2.5,
    xMax: 2.5,
    xSliderMin: -1.8,
    xSliderMax: 1.8,
    yMin: -2.4,
    yMax: 2.4,
    dMin: -1.6,
    dMax: 5.4,
    xTicks: [-2, -1, 0, 1, 2],
    yTicks: [-2, 0, 2],
    dTicks: [-1, 0, 2, 4],
  },
  {
    id: "sine",
    tex: "f(x) = \\sin(x)",
    derivTex: "f'(x) = \\cos(x)",
    fn: (x) => Math.sin(x),
    df: (x) => Math.cos(x),
    xMin: -Math.PI,
    xMax: Math.PI,
    xSliderMin: -2.4,
    xSliderMax: 2.4,
    yMin: -1.45,
    yMax: 1.45,
    dMin: -1.45,
    dMax: 1.45,
    xTicks: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI],
    yTicks: [-1, 0, 1],
    dTicks: [-1, 0, 1],
  },
];

export function DerivativeTangentWidget({ config }: WidgetProps) {
  const topClipId = useId();
  const botClipId = useId();

  const initPreset: DerivPreset["id"] =
    config?.defaultFunction === "(1/3)*x^3 - x"
      ? "cubic"
      : config?.defaultFunction === "sin(x)"
        ? "sine"
        : "parabola";

  const [presetId, setPresetId] = useState<DerivPreset["id"]>(initPreset);
  const [x0, setX0] = useState<number>(typeof config?.defaultA === "number" ? config.defaultA : 1.0);
  const [h, setH] = useState<number>(typeof config?.defaultH === "number" ? clamp(config.defaultH, 0.01, 2) : 1.2);
  const [dragging, setDragging] = useState(false);

  const preset = DERIV_PRESETS.find((p) => p.id === presetId) ?? DERIV_PRESETS[0];
  const safeX0 = clamp(x0, preset.xSliderMin, preset.xSliderMax);
  const x1 = safeX0 + h;
  const y0 = preset.fn(safeX0);
  const y1 = preset.fn(x1);
  const dy = y1 - y0;
  const secantSlope = dy / h;
  const exactSlope = preset.df(safeX0);
  const slopeErr = Math.abs(secantSlope - exactSlope);
  const isSnapped = h <= 0.02;

  const topPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 230,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 28,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.yMin,
        yMax: preset.yMax,
      }),
    [preset],
  );

  const botPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 152,
        padLeft: 50,
        padRight: 24,
        padTop: 20,
        padBottom: 30,
        xMin: preset.xMin,
        xMax: preset.xMax,
        yMin: preset.dMin,
        yMax: preset.dMax,
      }),
    [preset],
  );

  const curvePath = useMemo(
    () => samplePath(preset.fn, preset.xMin, preset.xMax, 180, topPlot),
    [preset, topPlot],
  );
  const derivPath = useMemo(
    () => samplePath(preset.df, preset.xMin, preset.xMax, 180, botPlot),
    [preset, botPlot],
  );

  // Secant and tangent extended lines across plot domain
  const secXStart = preset.xMin;
  const secXEnd = preset.xMax;
  const secYStart = y0 + secantSlope * (secXStart - safeX0);
  const secYEnd = y0 + secantSlope * (secXEnd - safeX0);
  const tanYStart = y0 + exactSlope * (secXStart - safeX0);
  const tanYEnd = y0 + exactSlope * (secXEnd - safeX0);

  const pPx = topPlot.sx(safeX0);
  const pPy = topPlot.sy(y0);
  const qPx = topPlot.sx(x1);
  const qPy = topPlot.sy(y1);
  const runPx = Math.abs(qPx - pPx);
  const risePx = Math.abs(qPy - pPy);

  const updateXFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * topPlot.width;
    const next = clamp(topPlot.invX(svgX), preset.xSliderMin, preset.xSliderMax);
    setX0(Math.round(next * 20) / 20);
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Derivative function presets">
          {DERIV_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              className="cw-tab"
              aria-selected={p.id === preset.id}
              onClick={() => {
                setPresetId(p.id);
                setX0((prev) => clamp(prev, p.xSliderMin, p.xSliderMax));
              }}
            >
              <CourseMath tex={p.tex} />
            </button>
          ))}
        </div>

        <button
          type="button"
          className="cw-btn"
          aria-pressed={isSnapped}
          onClick={() => setH(isSnapped ? 1.2 : 0.01)}
        >
          {isSnapped ? (
            <>Reset <CourseMath tex="h = 1.2" /></>
          ) : (
            <>Snap <CourseMath tex="h \to 0" /></>
          )}
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Base point <CourseMath tex="x_0" /> (or drag plot)
            </span>
            <span className="cw-control-val">{fmtNum(safeX0, 2)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={preset.xSliderMin}
            max={preset.xSliderMax}
            step={0.05}
            value={safeX0}
            aria-label="Base point x0"
            onChange={(e) => setX0(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Step size <CourseMath tex="h" />
            </span>
            <span className="cw-control-val">{fmtNum(h, 2)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0.01}
            max={2.0}
            step={0.01}
            value={h}
            aria-label="Step size h"
            onChange={(e) => setH(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          viewBox={`0 0 ${topPlot.width} ${topPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Function curve with secant and tangent lines"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            updateXFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (dragging) updateXFromPointer(e);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={topClipId}>
              <rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={topPlot} xTicks={preset.xTicks} yTicks={preset.yTicks} yAxisLabel="f(x)" />

          <g clipPath={`url(#${topClipId})`}>
            {/* Sync hairline down to derivative plot */}
            <line
              x1={pPx}
              x2={pPx}
              y1={pPy}
              y2={topPlot.padTop + topPlot.plotH}
              stroke="var(--cw-accent)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.55}
            />

            {/* Exact tangent line */}
            <line
              x1={topPlot.sx(secXStart)}
              y1={topPlot.sy(tanYStart)}
              x2={topPlot.sx(secXEnd)}
              y2={topPlot.sy(tanYEnd)}
              stroke="var(--cw-accent)"
              strokeWidth={isSnapped ? 2.2 : 1.4}
              strokeDasharray={isSnapped ? undefined : "5 4"}
              opacity={isSnapped ? 0.95 : 0.72}
            />

            {/* Secant line */}
            {!isSnapped && (
              <line
                x1={topPlot.sx(secXStart)}
                y1={topPlot.sy(secYStart)}
                x2={topPlot.sx(secXEnd)}
                y2={topPlot.sy(secYEnd)}
                stroke="var(--cw-contrast)"
                strokeWidth={1.9}
              />
            )}

            {/* Rise / Run right triangle */}
            {runPx > 6 && (
              <>
                <line
                  x1={pPx}
                  y1={pPy}
                  x2={qPx}
                  y2={pPy}
                  stroke="var(--cw-contrast)"
                  strokeWidth={1.3}
                  strokeDasharray="3 3"
                />
                <line
                  x1={qPx}
                  y1={pPy}
                  x2={qPx}
                  y2={qPy}
                  stroke="var(--cw-contrast)"
                  strokeWidth={1.3}
                  strokeDasharray="3 3"
                />
              </>
            )}

            {/* Function curve */}
            <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            {/* Labels only when geometry gives safe clearance */}
            {runPx > 34 && (
              <text
                x={(pPx + qPx) / 2}
                y={dy >= 0 ? Math.min(topPlot.padTop + topPlot.plotH - 6, pPy + 15) : Math.max(topPlot.padTop + 14, pPy - 7)}
                textAnchor="middle"
                className="cw-svg-tick"
                fill="var(--cw-contrast)"
              >
                Δx = {h.toFixed(2)}
              </text>
            )}
            {risePx > 28 && qPx < topPlot.padLeft + topPlot.plotW - 44 && (
              <text
                x={qPx + 6}
                y={(pPy + qPy) / 2 + 4}
                textAnchor="start"
                className="cw-svg-tick"
                fill="var(--cw-contrast)"
              >
                Δy
              </text>
            )}

            {/* Points P and Q */}
            {!isSnapped && (
              <circle cx={qPx} cy={qPy} r={4.8} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
            )}
            <circle cx={pPx} cy={pPy} r={5.4} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.6} />
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg
          viewBox={`0 0 ${botPlot.width} ${botPlot.height}`}
          className="cw-svg"
          role="img"
          aria-label="Synchronized derivative curve f prime of x"
        >
          <defs>
            <clipPath id={botClipId}>
              <rect x={botPlot.padLeft} y={botPlot.padTop} width={botPlot.plotW} height={botPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={botPlot} xTicks={preset.xTicks} yTicks={preset.dTicks} yAxisLabel="f'(x)" />

          <g clipPath={`url(#${botClipId})`}>
            {/* Vertical sync line from top edge to derivative point */}
            <line
              x1={botPlot.sx(safeX0)}
              x2={botPlot.sx(safeX0)}
              y1={botPlot.padTop}
              y2={botPlot.sy(exactSlope)}
              stroke="var(--cw-accent)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.55}
            />

            <path d={derivPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" />

            {/* Live secant slope marker converging onto f'(x0) */}
            {!isSnapped && (
              <circle
                cx={botPlot.sx(safeX0)}
                cy={botPlot.sy(secantSlope)}
                r={4.5}
                fill="var(--card)"
                stroke="var(--cw-contrast)"
                strokeWidth={2}
              />
            )}

            <circle
              cx={botPlot.sx(safeX0)}
              cy={botPlot.sy(exactSlope)}
              r={5}
              fill="var(--cw-accent)"
              stroke="var(--card)"
              strokeWidth={1.5}
            />
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Secant slope</span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={`\\frac{f(x_0+h)-f(x_0)}{h} = ${fmtNum(secantSlope, 4)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Exact derivative</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`f'(${fmtNum(safeX0, 2)}) = ${fmtNum(exactSlope, 4)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Slope gap</span>
          <span className={`cw-metric-v ${slopeErr < 0.02 ? "cw-positive" : ""}`}>
            <CourseMath tex={`|m_{\\text{sec}} - f'(x_0)| = ${fmtNum(slopeErr, 4)}`} />
          </span>
        </div>
      </div>
    </div>
  );
}
