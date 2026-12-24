import type { ReactNode } from "react";
import { computeScale } from "./geometry";
import type { ChartModel } from "./use-chart-model";

/** The Y scale and X bands the line and column charts share. */
export function axisLayout(m: ChartModel, svgW: number) {
  const {
    config, data, percentMode, baseHeight, domainMin, domainMax, integerAxis, showXAxisTitle, showYAxisTitle,
  } = m;
  const svgH = baseHeight;
  const padTop = config.showDataLabels ? 26 : 18;
  const padRight = 18;
  const padBottom = showXAxisTitle ? 54 : 36;
  const padLeft = showYAxisTitle ? 62 : 48;
  const plotW = Math.max(80, svgW - padLeft - padRight);
  const plotH = Math.max(80, svgH - padTop - padBottom);

  const scale = computeScale(domainMin, domainMax, {
    percent: percentMode,
    integerOnly: integerAxis,
    fixedMin: config.yMin,
    fixedMax: config.yMax,
    ticks: Math.max(3, Math.min(6, Math.floor(plotH / 54))),
  });
  const yPos = (v: number) => padTop + plotH - ((v - scale.min) / (scale.max - scale.min)) * plotH;
  const zeroY = yPos(Math.max(scale.min, Math.min(scale.max, 0)));
  const bandW = plotW / data.buckets.length;
  const labelStride = Math.max(1, Math.ceil((data.buckets.length * 64) / plotW));
  const maxLabelChars = Math.max(5, Math.floor((bandW * labelStride) / 7));
  return { svgH, padTop, padLeft, plotW, plotH, scale, yPos, zeroY, bandW, labelStride, maxLabelChars };
}

type AxisLayout = ReturnType<typeof axisLayout>;

export function xAxisTitle(m: ChartModel, axes: AxisLayout): ReactNode {
  const { xProp, showXAxisTitle } = m;
  const { svgH, padLeft, plotW } = axes;
  return showXAxisTitle && xProp && (
    <text x={padLeft + plotW / 2} y={svgH - 8} textAnchor="middle" fill="var(--quiet)" fontSize={11.5} fontWeight={500}>
      {xProp.name}
    </text>
  );
}

export function yAxisTitle(m: ChartModel, axes: AxisLayout): ReactNode {
  const { ySubtitle, showYAxisTitle } = m;
  const { padTop, plotH } = axes;
  return showYAxisTitle && (
    <text
      x={14}
      y={padTop + plotH / 2}
      textAnchor="middle"
      fill="var(--quiet)"
      fontSize={11.5}
      fontWeight={500}
      transform={`rotate(-90 14 ${padTop + plotH / 2})`}
    >
      {ySubtitle}
    </text>
  );
}
