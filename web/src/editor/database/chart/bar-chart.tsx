import type { ReactNode } from "react";
import { dt } from "../shared";
import { formatMetric, kbColor, resolveChartColor } from "./format";
import { computeScale, roundedHBarPath, truncateText } from "./geometry";
import type { ChartModel } from "./use-chart-model";

export function barChart(m: ChartModel, svgW: number): ReactNode {
  const {
    note, svgRef, hoveredKey, setHoveredKey, config, yProp, data, isStacked, percentMode, colorTheme,
    colorByValue, ySubtitle, openDrilldown, showTip, baseHeight, domainMin, domainMax, integerAxis, showHGrid,
    showVGrid, showXAxisTitle, setTooltip,
  } = m;
  const seriesCount = isStacked ? data.seriesMeta.length : 1;
  const sideBySide = isStacked && config.groupStyle === "side_by_side";
  const rowStep = sideBySide ? Math.max(38, seriesCount * 18 + 14) : 40;
  const padTop = 18;
  const padRight = config.showDataLabels || !isStacked ? 54 : 20;
  const padBottom = showXAxisTitle ? 50 : 32;
  const padLeft = Math.round(Math.min(136, Math.max(78, svgW * 0.25)));
  const svgH = Math.max(baseHeight, data.buckets.length * rowStep + padTop + padBottom);
  const plotW = Math.max(80, svgW - padLeft - padRight);
  const plotH = svgH - padTop - padBottom;

  const scale = computeScale(domainMin, domainMax, {
    percent: percentMode,
    integerOnly: integerAxis,
    fixedMin: config.yMin,
    fixedMax: config.yMax,
    ticks: Math.max(3, Math.min(6, Math.floor(plotW / 80))),
  });
  const xPos = (v: number) => padLeft + ((v - scale.min) / (scale.max - scale.min)) * plotW;
  const zeroX = xPos(Math.max(scale.min, Math.min(scale.max, 0)));
  const maxChars = Math.max(8, Math.floor((padLeft - 14) / 7));
  const maxBucketTotal = Math.max(...data.buckets.map((b) => Math.abs(b.total)), 1);

  return (
    <svg
      ref={svgRef}
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={`${note.title} ${dt("chartBar")}`}
      style={{ display: "block", width: "100%", height: svgH }}
    >
      {/* Vertical gridlines */}
      {scale.ticks.map((tick) => {
        const tx = xPos(tick);
        return (
          <g key={tick}>
            {(showVGrid || showHGrid) && (
              <line
                x1={tx}
                y1={padTop}
                x2={tx}
                y2={padTop + plotH}
                stroke="var(--et-hairline)"
                strokeWidth={1}
              />
            )}
            <text
              x={tx}
              y={padTop + plotH + 18}
              textAnchor="middle"
              fill="var(--quiet)"
              fontSize={11}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatMetric(tick, yProp, config.yAggregation, percentMode, true)}
            </text>
          </g>
        );
      })}

      {/* Baseline */}
      <line x1={zeroX} y1={padTop} x2={zeroX} y2={padTop + plotH} stroke="var(--et-tile-border)" strokeWidth={1} />

      {/* Bars */}
      {data.buckets.map((bucket, bi) => {
        const bandY = padTop + (bi * plotH) / data.buckets.length;
        const bandH = plotH / data.buckets.length;
        const barH = Math.min(32, Math.max(18, bandH * 0.64));
        const barY = bandY + (bandH - barH) / 2;
        const ratio = Math.abs(bucket.total) / maxBucketTotal;

        if (!isStacked) {
          const color = resolveChartColor(colorTheme, bucket.color, bi, colorByValue, ratio);
          const vx = xPos(bucket.total);
          const rx = Math.min(zeroX, vx);
          const rw = Math.max(0, Math.abs(vx - zeroX));
          const valStr = formatMetric(bucket.total, yProp, config.yAggregation, false, false);
          const pctStr = data.grandTotal > 0 ? `${Math.round((bucket.total / data.grandTotal) * 1000) / 10}%` : "";
          const dimmed = hoveredKey !== null && hoveredKey !== bucket.key;
          return (
            <g key={bucket.key}>
              <text
                x={padLeft - 10}
                y={bandY + bandH / 2 + 4}
                textAnchor="end"
                fill="var(--foreground)"
                fontSize={12}
              >
                <title>{bucket.label}</title>
                {truncateText(bucket.label, maxChars)}
              </text>
              <path
                d={roundedHBarPath(rx, barY, Math.max(rw, bucket.total !== 0 ? 2 : 0), barH, 2.5, bucket.total >= 0, bucket.total < 0)}
                fill={color}
                opacity={dimmed ? 0.32 : 1}
                tabIndex={0}
                role="button"
                aria-label={`${bucket.label}: ${valStr}`}
                style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                onMouseEnter={(e) => {
                  setHoveredKey(bucket.key);
                  showTip(e, {
                    title: bucket.label,
                    items: [{ color, value: valStr, share: pctStr }],
                    rowCount: bucket.rowIds.length,
                  });
                }}
                onMouseMove={(e) =>
                  showTip(e, {
                    title: bucket.label,
                    items: [{ color, value: valStr, share: pctStr }],
                    rowCount: bucket.rowIds.length,
                  })
                }
                onMouseLeave={() => {
                  setHoveredKey(null);
                  setTooltip(null);
                }}
                onClick={() => openDrilldown(bucket.label, bucket.rowIds, color, valStr)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openDrilldown(bucket.label, bucket.rowIds, color, valStr);
                  }
                }}
              />
              <text
                x={Math.max(zeroX, vx) + 8}
                y={bandY + bandH / 2 + 4}
                textAnchor="start"
                fill="var(--quiet)"
                fontSize={11.5}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
              </text>
            </g>
          );
        }

        if (sideBySide) {
          const subH = Math.min(24, Math.max(6, (bandH * 0.78 - (seriesCount - 1) * 2) / seriesCount));
          const totalSubH = subH * seriesCount + (seriesCount - 1) * 2;
          const startY = bandY + (bandH - totalSubH) / 2;
          return (
            <g key={bucket.key}>
              <text x={padLeft - 10} y={bandY + bandH / 2 + 4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
                <title>{bucket.label}</title>
                {truncateText(bucket.label, maxChars)}
              </text>
              {bucket.series.map((seg, si) => {
                const color = resolveChartColor(colorTheme, seg.color, si, false);
                const vx = xPos(seg.value);
                const rx = Math.min(zeroX, vx);
                const rw = Math.abs(vx - zeroX);
                const sy = startY + si * (subH + 2);
                const valStr = formatMetric(seg.value, yProp, config.yAggregation, false, false);
                const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                return (
                  <g key={seg.key}>
                    <path
                      d={roundedHBarPath(rx, sy, rw, subH, 2.5, seg.value >= 0, seg.value < 0)}
                      fill={color}
                      opacity={dimmed ? 0.28 : 1}
                      tabIndex={0}
                      role="button"
                      aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                      style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                      onMouseEnter={(e) => {
                        setHoveredKey(seg.key);
                        showTip(e, {
                          title: bucket.label,
                          items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                          rowCount: seg.rowIds.length,
                        });
                      }}
                      onMouseMove={(e) =>
                        showTip(e, {
                          title: bucket.label,
                          items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                          rowCount: seg.rowIds.length,
                        })
                      }
                      onMouseLeave={() => {
                        setHoveredKey(null);
                        setTooltip(null);
                      }}
                      onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                        }
                      }}
                    />
                    {config.showDataLabels && seg.value !== 0 && (
                      <text x={Math.max(zeroX, vx) + 6} y={sy + subH / 2 + 4} fill="var(--quiet)" fontSize={10.5} style={{ fontVariantNumeric: "tabular-nums" }}>
                        {formatMetric(seg.value, yProp, config.yAggregation, false, true)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        }

        // Stacked or 100% horizontal
        let posAcc = 0;
        let negAcc = 0;
        const segEntries = bucket.series
          .map((seg, si) => ({ seg, si, v: percentMode ? seg.percent : seg.value }))
          .filter((e) => e.v !== 0);
        const lastPosIdx = segEntries.findLastIndex((e) => e.v > 0);
        const lastNegIdx = segEntries.findLastIndex((e) => e.v < 0);

        return (
          <g key={bucket.key}>
            <text x={padLeft - 10} y={bandY + bandH / 2 + 4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
              <title>{bucket.label}</title>
              {truncateText(bucket.label, maxChars)}
            </text>
            {segEntries.map(({ seg, si, v }, ei) => {
              const startVal = v >= 0 ? posAcc : negAcc;
              const endVal = startVal + v;
              if (v >= 0) posAcc = endVal;
              else negAcc = endVal;
              const x1 = xPos(startVal);
              const x2 = xPos(endVal);
              const rx = Math.min(x1, x2);
              const rw = Math.abs(x2 - x1);
              const color = resolveChartColor(colorTheme, seg.color, si, false);
              const valStr = formatMetric(percentMode ? seg.percent : seg.value, yProp, config.yAggregation, percentMode, false);
              const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
              const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
              return (
                <path
                  key={seg.key}
                  d={roundedHBarPath(rx, barY, rw, barH, 2.5, ei === lastPosIdx, ei === lastNegIdx)}
                  fill={color}
                  opacity={dimmed ? 0.28 : 1}
                  tabIndex={0}
                  role="button"
                  aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                  style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                  onMouseEnter={(e) => {
                    setHoveredKey(seg.key);
                    showTip(e, {
                      title: bucket.label,
                      items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                      rowCount: seg.rowIds.length,
                    });
                  }}
                  onMouseMove={(e) =>
                    showTip(e, {
                      title: bucket.label,
                      items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                      rowCount: seg.rowIds.length,
                    })
                  }
                  onMouseLeave={() => {
                    setHoveredKey(null);
                    setTooltip(null);
                  }}
                  onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                    }
                  }}
                />
              );
            })}
            {config.showDataLabels && (
              <text
                x={xPos(percentMode ? (posAcc > 0 ? 100 : 0) : posAcc) + 8}
                y={bandY + bandH / 2 + 4}
                fill="var(--quiet)"
                fontSize={11}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {percentMode ? "100%" : formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
              </text>
            )}
          </g>
        );
      })}

      {/* Vertical Reference Lines */}
      {(config.referenceLines ?? []).map((ref, idx) => {
        const rx = xPos(ref.value);
        const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
        return (
          <g key={idx} style={{ pointerEvents: "none" }}>
            <line
              x1={rx}
              y1={padTop}
              x2={rx}
              y2={padTop + plotH}
              stroke={rColor}
              strokeWidth={1.5}
              strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined}
            />
            {ref.label && (
              <text x={rx + 4} y={padTop + 12} fill={rColor} fontSize={10.5} fontWeight={550}>
                {ref.label}
              </text>
            )}
          </g>
        );
      })}

      {showXAxisTitle && (
        <text x={padLeft + plotW / 2} y={svgH - 8} textAnchor="middle" fill="var(--quiet)" fontSize={11.5} fontWeight={500}>
          {ySubtitle}
        </text>
      )}
    </svg>
  );
}
