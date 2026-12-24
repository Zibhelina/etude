import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import {
  PlotGridAndAxes,
  clamp,
  createPlot,
  fmtNum,
  sampleAreaPath,
  samplePath,
  type PlotMapper,
  type WidgetProps,
} from "./calc-plot";

interface FtcPreset {
  id: "quad" | "cos" | "lin";
  tex: string;
  areaTex: string;
  fn: (t: number) => number;
  area: (x: number) => number;
  xMax: number;
  fMax: number;
  aMax: number;
  xTicks: number[];
  fTicks: number[];
  aTicks: number[];
}

const FTC_PRESETS: FtcPreset[] = [
  {
    id: "quad",
    tex: "f(t) = 0.35t^2 + 0.5",
    areaTex: "A(x) = \\tfrac{0.35}{3}x^3 + 0.5x",
    fn: (t) => 0.35 * t * t + 0.5,
    area: (x) => (0.35 / 3) * x * x * x + 0.5 * x,
    xMax: 3.2,
    fMax: 4.4,
    aMax: 5.8,
    xTicks: [0, 1, 2, 3],
    fTicks: [0, 1, 2, 3, 4],
    aTicks: [0, 2, 4],
  },
  {
    id: "cos",
    tex: "f(t) = \\cos(t) + 1.2",
    areaTex: "A(x) = \\sin(x) + 1.2x",
    fn: (t) => Math.cos(t) + 1.2,
    area: (x) => Math.sin(x) + 1.2 * x,
    xMax: 2 * Math.PI,
    fMax: 2.5,
    aMax: 8.2,
    xTicks: [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, 2 * Math.PI],
    fTicks: [0, 1, 2],
    aTicks: [0, 2, 4, 6, 8],
  },
  {
    id: "lin",
    tex: "f(t) = 2 - 0.4t",
    areaTex: "A(x) = 2x - 0.2x^2",
    fn: (t) => 2 - 0.4 * t,
    area: (x) => 2 * x - 0.2 * x * x,
    xMax: 5.0,
    fMax: 2.4,
    aMax: 5.6,
    xTicks: [0, 1, 2, 3, 4, 5],
    fTicks: [0, 1, 2],
    aTicks: [0, 2, 4],
  },
];

export function FtcAccumulatorWidget({ config }: WidgetProps) {
  const topClipId = useId();
  const botClipId = useId();

  const [presetId, setPresetId] = useState<FtcPreset["id"]>("quad");
  const [xVal, setXVal] = useState<number>(typeof config?.defaultX === "number" ? config.defaultX : 1.8);
  const [dxVal, setDxVal] = useState<number>(0.25);
  const [dragging, setDragging] = useState(false);

  const preset = FTC_PRESETS.find((p) => p.id === presetId) ?? FTC_PRESETS[0];
  const safeX = clamp(xVal, 0.1, preset.xMax - dxVal);
  const fx = preset.fn(safeX);
  const ax = preset.area(safeX);
  const exactDeltaA = preset.area(safeX + dxVal) - ax;
  const approxDeltaA = fx * dxVal;

  const topPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 196,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 26,
        xMin: 0,
        xMax: preset.xMax,
        yMin: -0.05,
        yMax: preset.fMax,
      }),
    [preset],
  );

  const botPlot = useMemo(
    () =>
      createPlot({
        width: 640,
        height: 196,
        padLeft: 50,
        padRight: 24,
        padTop: 22,
        padBottom: 30,
        xMin: 0,
        xMax: preset.xMax,
        yMin: -0.1,
        yMax: preset.aMax,
      }),
    [preset],
  );

  const fPath = useMemo(() => samplePath(preset.fn, 0, preset.xMax, 180, topPlot), [preset, topPlot]);
  const aFullPath = useMemo(() => samplePath(preset.area, 0, preset.xMax, 180, botPlot), [preset, botPlot]);
  const aDonePath = useMemo(() => samplePath(preset.area, 0, safeX, 120, botPlot), [preset, safeX, botPlot]);
  const shadedArea = useMemo(() => sampleAreaPath(preset.fn, 0, safeX, 120, topPlot), [preset, safeX, topPlot]);
  const sliceArea = useMemo(
    () => sampleAreaPath(preset.fn, safeX, safeX + dxVal, 24, topPlot),
    [preset, safeX, dxVal, topPlot],
  );

  // Tangent segment on A(x) at x with exact slope A'(x) = f(x)
  const tanHalf = preset.xMax * 0.14;
  const tX1 = Math.max(0, safeX - tanHalf);
  const tX2 = Math.min(preset.xMax, safeX + tanHalf);
  const tY1 = ax + fx * (tX1 - safeX);
  const tY2 = ax + fx * (tX2 - safeX);

  const updateXFromPointer = (e: ReactPointerEvent<SVGSVGElement>, plot: PlotMapper) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * plot.width;
    const next = clamp(plot.invX(svgX), 0.1, preset.xMax - dxVal);
    setXVal(Math.round(next * 20) / 20);
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="FTC function presets">
        {FTC_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            className="cw-tab"
            aria-selected={p.id === preset.id}
            onClick={() => {
              setPresetId(p.id);
              setXVal((prev) => clamp(prev, 0.2, p.xMax - dxVal));
            }}
          >
            <CourseMath tex={p.tex} />
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Upper bound <CourseMath tex="x" /> (or drag plot)
            </span>
            <span className="cw-control-val">{fmtNum(safeX, 2)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0.1}
            max={Math.max(0.2, Number((preset.xMax - dxVal).toFixed(2)))}
            step={0.05}
            value={safeX}
            aria-label="Upper bound x"
            onChange={(e) => setXVal(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Thin slice width <CourseMath tex="dx" />
            </span>
            <span className="cw-control-val">{fmtNum(dxVal, 2)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            min={0.05}
            max={0.6}
            step={0.01}
            value={dxVal}
            aria-label="Slice thickness dx"
            onChange={(e) => setDxVal(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg
          viewBox={`0 0 ${topPlot.width} ${topPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Rate curve f of t with accumulated area and thin slice dA"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            updateXFromPointer(e, topPlot);
          }}
          onPointerMove={(e) => {
            if (dragging) updateXFromPointer(e, topPlot);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={topClipId}>
              <rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes plot={topPlot} xTicks={preset.xTicks} yTicks={preset.fTicks} yAxisLabel="f(t) — height = rate" />

          <g clipPath={`url(#${topClipId})`}>
            <path d={shadedArea} fill="var(--cw-accent-fill)" />
            <path d={sliceArea} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.3} />

            {/* Horizontal height guide */}
            <line
              x1={topPlot.padLeft}
              x2={topPlot.sx(safeX)}
              y1={topPlot.sy(fx)}
              y2={topPlot.sy(fx)}
              stroke="var(--cw-contrast)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.75}
            />

            {/* Vertical boundary down to bottom plot */}
            <line
              x1={topPlot.sx(safeX)}
              x2={topPlot.sx(safeX)}
              y1={topPlot.sy(fx)}
              y2={topPlot.padTop + topPlot.plotH}
              stroke="var(--cw-accent)"
              strokeWidth={1.5}
            />

            <path d={fPath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

            <circle cx={topPlot.sx(safeX)} cy={topPlot.sy(fx)} r={4.8} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
          </g>
        </svg>

        <div className="cw-stage-divider" />

        <svg
          viewBox={`0 0 ${botPlot.width} ${botPlot.height}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="Accumulated area curve A of x with live tangent slope"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            updateXFromPointer(e, botPlot);
          }}
          onPointerMove={(e) => {
            if (dragging) updateXFromPointer(e, botPlot);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <clipPath id={botClipId}>
              <rect x={botPlot.padLeft} y={botPlot.padTop} width={botPlot.plotW} height={botPlot.plotH} />
            </clipPath>
          </defs>

          <PlotGridAndAxes
            plot={botPlot}
            xTicks={preset.xTicks}
            yTicks={preset.aTicks}
            xAxisLabel="x"
            yAxisLabel="A(x) — tangent slope = f(x)"
          />

          <g clipPath={`url(#${botClipId})`}>
            {/* Vertical sync line */}
            <line
              x1={botPlot.sx(safeX)}
              x2={botPlot.sx(safeX)}
              y1={botPlot.padTop}
              y2={botPlot.sy(ax)}
              stroke="var(--cw-accent)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.65}
            />

            {/* Full A(x) softly + accumulated segment crisp */}
            <path d={aFullPath} fill="none" stroke="var(--foreground)" strokeWidth={1.6} opacity={0.28} />
            <path d={aDonePath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} strokeLinecap="round" />

            {/* Live tangent line with slope A'(x) = f(x) */}
            <line
              x1={botPlot.sx(tX1)}
              y1={botPlot.sy(tY1)}
              x2={botPlot.sx(tX2)}
              y2={botPlot.sy(tY2)}
              stroke="var(--cw-contrast)"
              strokeWidth={2}
              strokeLinecap="round"
            />

            <circle cx={botPlot.sx(safeX)} cy={botPlot.sy(ax)} r={5} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
          </g>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Accumulated area</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`A(${fmtNum(safeX, 2)}) = ${fmtNum(ax, 3)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Height = tangent slope</span>
          <span className="cw-metric-v cw-contrast">
            <CourseMath tex={`A'(x) = f(x) = ${fmtNum(fx, 3)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Thin slice estimate</span>
          <span className="cw-metric-v">
            <CourseMath tex={`f(x)\\,dx = ${fmtNum(approxDeltaA, 3)}`} />
          </span>
          <span className="cw-metric-k">
            Exact <CourseMath tex={`\\Delta A = ${fmtNum(exactDeltaA, 3)}`} />
          </span>
        </div>
      </div>
    </div>
  );
}
