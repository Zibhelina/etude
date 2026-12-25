// Shared SVG plotting utilities and formatting helpers for interactive course widgets.

export interface WidgetProps {
  config?: Record<string, unknown>;
}

export interface PlotSpec {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface PlotMapper extends PlotSpec {
  plotW: number;
  plotH: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
  invX: (px: number) => number;
}

export function createPlot(spec: PlotSpec): PlotMapper {
  const plotW = spec.width - spec.padLeft - spec.padRight;
  const plotH = spec.height - spec.padTop - spec.padBottom;
  const xSpan = spec.xMax - spec.xMin || 1;
  const ySpan = spec.yMax - spec.yMin || 1;
  return {
    ...spec,
    plotW,
    plotH,
    sx: (x: number) => spec.padLeft + ((x - spec.xMin) / xSpan) * plotW,
    sy: (y: number) => spec.padTop + ((spec.yMax - y) / ySpan) * plotH,
    invX: (px: number) => spec.xMin + ((px - spec.padLeft) / plotW) * xSpan,
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function cleanZero(v: number): number {
  return Math.abs(v) < 1e-9 ? 0 : v;
}

export function fmtNum(v: number, digits = 3): string {
  const c = cleanZero(v);
  return c.toFixed(digits);
}

export function fmtTick(v: number): string {
  const c = cleanZero(v);
  if (Math.abs(c - Math.PI) < 0.02) return "π";
  if (Math.abs(c + Math.PI) < 0.02) return "−π";
  if (Math.abs(c - 2 * Math.PI) < 0.02) return "2π";
  if (Math.abs(c - Math.PI / 2) < 0.02) return "π/2";
  if (Math.abs(c + Math.PI / 2) < 0.02) return "−π/2";
  if (Math.abs(c - Math.round(c)) < 1e-6) return String(Math.round(c));
  if (Math.abs(c * 10 - Math.round(c * 10)) < 1e-5) return c.toFixed(1);
  return c.toFixed(2);
}

export function samplePath(
  fn: (x: number) => number,
  xStart: number,
  xEnd: number,
  steps: number,
  plot: PlotMapper,
): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const y = fn(x);
    if (!Number.isFinite(y)) continue;
    const px = plot.sx(x);
    const py = plot.sy(y);
    pts.push(`${pts.length === 0 ? "M" : "L"}${px.toFixed(2)},${py.toFixed(2)}`);
  }
  return pts.join(" ");
}

export function sampleAreaPath(
  fn: (x: number) => number,
  xStart: number,
  xEnd: number,
  steps: number,
  plot: PlotMapper,
): string {
  if (xEnd <= xStart) return "";
  const yBase = plot.sy(0);
  const pts: string[] = [`M${plot.sx(xStart).toFixed(2)},${yBase.toFixed(2)}`];
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const y = fn(x);
    pts.push(`L${plot.sx(x).toFixed(2)},${plot.sy(y).toFixed(2)}`);
  }
  pts.push(`L${plot.sx(xEnd).toFixed(2)},${yBase.toFixed(2)} Z`);
  return pts.join(" ");
}

export function PlotGridAndAxes({
  plot,
  xTicks,
  yTicks,
  xAxisLabel,
  yAxisLabel,
  xAxisLabelAlign = "end",
  tickFontSize,
  labelFontSize,
}: {
  plot: PlotMapper;
  xTicks: number[];
  yTicks: number[];
  xAxisLabel?: string;
  yAxisLabel?: string;
  xAxisLabelAlign?: "end" | "center";
  tickFontSize?: number;
  labelFontSize?: number;
}) {
  const yZeroIn = plot.yMin <= 0 && plot.yMax >= 0;
  const xZeroIn = plot.xMin <= 0 && plot.xMax >= 0;
  const yAxisPx = xZeroIn ? plot.sx(0) : plot.padLeft;
  const xAxisPx = yZeroIn ? plot.sy(0) : plot.padTop + plot.plotH;
  const tickStyle = tickFontSize ? { fontSize: tickFontSize } : undefined;
  const labelStyle = labelFontSize ? { fontSize: labelFontSize } : undefined;

  return (
    <g>
      {xTicks.map((t) => {
        const px = plot.sx(t);
        return (
          <g key={`xt-${t}`}>
            <line
              x1={px}
              x2={px}
              y1={plot.padTop}
              y2={plot.padTop + plot.plotH}
              stroke="var(--cw-grid)"
              strokeWidth={1}
            />
            <line
              x1={px}
              x2={px}
              y1={plot.padTop + plot.plotH}
              y2={plot.padTop + plot.plotH + 4}
              stroke="var(--cw-axis)"
              strokeWidth={1}
            />
            <text
              x={px}
              y={plot.padTop + plot.plotH + 17}
              textAnchor="middle"
              className="cw-svg-tick"
              style={tickStyle}
            >
              {fmtTick(t)}
            </text>
          </g>
        );
      })}

      {yTicks.map((t) => {
        const py = plot.sy(t);
        return (
          <g key={`yt-${t}`}>
            <line
              x1={plot.padLeft}
              x2={plot.padLeft + plot.plotW}
              y1={py}
              y2={py}
              stroke="var(--cw-grid)"
              strokeWidth={1}
            />
            <line
              x1={plot.padLeft - 4}
              x2={plot.padLeft}
              y1={py}
              y2={py}
              stroke="var(--cw-axis)"
              strokeWidth={1}
            />
            <text
              x={plot.padLeft - 8}
              y={py + 3.5}
              textAnchor="end"
              className="cw-svg-tick"
              style={tickStyle}
            >
              {fmtTick(t)}
            </text>
          </g>
        );
      })}

      <rect
        x={plot.padLeft}
        y={plot.padTop}
        width={plot.plotW}
        height={plot.plotH}
        fill="none"
        stroke="var(--cw-hairline)"
        strokeWidth={1}
      />

      {yZeroIn && (
        <line
          x1={plot.padLeft}
          x2={plot.padLeft + plot.plotW}
          y1={xAxisPx}
          y2={xAxisPx}
          stroke="var(--cw-axis)"
          strokeWidth={1.25}
        />
      )}

      {xZeroIn && (
        <line
          x1={yAxisPx}
          x2={yAxisPx}
          y1={plot.padTop}
          y2={plot.padTop + plot.plotH}
          stroke="var(--cw-axis)"
          strokeWidth={1.25}
        />
      )}

      {xAxisLabel && (
        <text
          x={xAxisLabelAlign === "center" ? plot.padLeft + plot.plotW / 2 : plot.padLeft + plot.plotW}
          y={plot.height - 6}
          textAnchor={xAxisLabelAlign === "center" ? "middle" : "end"}
          className="cw-svg-tag"
          style={labelStyle}
        >
          {xAxisLabel}
        </text>
      )}
      {yAxisLabel && (
        <text
          x={plot.padLeft + 6}
          y={plot.padTop - 6}
          textAnchor="start"
          className="cw-svg-tag"
          style={labelStyle}
        >
          {yAxisLabel}
        </text>
      )}
    </g>
  );
}


export function formatSciTex(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const exp = Math.floor(Math.log10(value));
  let mantissa = value / Math.pow(10, exp);
  let adjExp = exp;
  if (mantissa >= 9.995) {
    mantissa = 1.0;
    adjExp += 1;
  }
  return `${mantissa.toFixed(2)} \\times 10^{${adjExp}}`;
}
