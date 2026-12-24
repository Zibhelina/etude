import type { ReactNode } from "react";
import { dt } from "../shared";
import { formatMetric, kbColor, resolveChartColor } from "./format";
import { roundedVBarPath, truncateText } from "./geometry";
import type { ChartModel } from "./use-chart-model";
import { axisLayout, xAxisTitle, yAxisTitle } from "./axes";

export function columnChart(m: ChartModel, svgW: number): ReactNode {
  const {
    note, svgRef, hoveredKey, setHoveredKey, config, yProp, data, isStacked, percentMode, colorTheme,
    colorByValue, openDrilldown, showTip, showHGrid, showVGrid, setTooltip,
  } = m;
  const axes = axisLayout(m, svgW);
  const { svgH, padTop, padLeft, plotW, plotH, scale, yPos, zeroY, bandW, labelStride, maxLabelChars } = axes;
  const sideBySide = isStacked && config.groupStyle === "side_by_side";
  const seriesCount = isStacked ? data.seriesMeta.length : 1;
  const barW = Math.min(56, Math.max(6, bandW * 0.62));
  const maxBucketTotal = Math.max(...data.buckets.map((b) => Math.abs(b.total)), 1);

  return (
    <svg
      ref={svgRef}
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={`${note.title} ${dt("chartColumn")}`}
      style={{ display: "block", width: "100%", height: svgH }}
    >
      {/* Horizontal gridlines + Y ticks */}
      {scale.ticks.map((tick) => {
        const ty = yPos(tick);
        return (
          <g key={tick}>
            {showHGrid && <line x1={padLeft} y1={ty} x2={padLeft + plotW} y2={ty} stroke="var(--et-hairline)" strokeWidth={1} />}
            <text x={padLeft - 8} y={ty + 4} textAnchor="end" fill="var(--quiet)" fontSize={11} style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMetric(tick, yProp, config.yAggregation, percentMode, true)}
            </text>
          </g>
        );
      })}

      {/* Vertical gridlines */}
      {showVGrid &&
        data.buckets.map((b, bi) => {
          const cx = padLeft + (bi + 0.5) * bandW;
          return <line key={b.key} x1={cx} y1={padTop} x2={cx} y2={padTop + plotH} stroke="var(--et-hairline)" strokeWidth={1} />;
        })}

      {/* Baseline */}
      <line x1={padLeft} y1={zeroY} x2={padLeft + plotW} y2={zeroY} stroke="var(--et-tile-border)" strokeWidth={1} />

      {/* Bars */}
      {data.buckets.map((bucket, bi) => {
        const cx = padLeft + (bi + 0.5) * bandW;
        const xLabelEl =
          bi % labelStride === 0 ? (
            <text x={cx} y={padTop + plotH + 18} textAnchor="middle" fill="var(--quiet)" fontSize={11}>
              <title>{bucket.label}</title>
              {truncateText(bucket.label, maxLabelChars)}
            </text>
          ) : null;

        if (!isStacked) {
          const ratio = Math.abs(bucket.total) / maxBucketTotal;
          const color = resolveChartColor(colorTheme, bucket.color, bi, colorByValue, ratio);
          const vy = yPos(bucket.total);
          const ry = Math.min(zeroY, vy);
          const rh = Math.abs(vy - zeroY);
          const bx = cx - barW / 2;
          const valStr = formatMetric(bucket.total, yProp, config.yAggregation, false, false);
          const pctStr = data.grandTotal > 0 ? `${Math.round((bucket.total / data.grandTotal) * 1000) / 10}%` : "";
          const dimmed = hoveredKey !== null && hoveredKey !== bucket.key;
          return (
            <g key={bucket.key}>
              <path
                d={roundedVBarPath(bx, ry, barW, Math.max(rh, bucket.total !== 0 ? 2 : 0), 2.5, bucket.total >= 0, bucket.total < 0)}
                fill={color}
                opacity={dimmed ? 0.3 : 1}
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
              {config.showDataLabels && bandW >= 24 && (
                <text
                  x={cx}
                  y={bucket.total >= 0 ? ry - 6 : ry + rh + 13}
                  textAnchor="middle"
                  fill="var(--quiet)"
                  fontSize={11}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
                </text>
              )}
              {xLabelEl}
            </g>
          );
        }

        if (sideBySide) {
          const groupW = Math.min(bandW * 0.82, seriesCount * 42);
          const subW = Math.min(56, Math.max(4, (groupW - (seriesCount - 1) * 2) / seriesCount));
          const totalW = subW * seriesCount + (seriesCount - 1) * 2;
          const startX = cx - totalW / 2;
          return (
            <g key={bucket.key}>
              {bucket.series.map((seg, si) => {
                const color = resolveChartColor(colorTheme, seg.color, si, false);
                const vy = yPos(seg.value);
                const ry = Math.min(zeroY, vy);
                const rh = Math.abs(vy - zeroY);
                const sx = startX + si * (subW + 2);
                const valStr = formatMetric(seg.value, yProp, config.yAggregation, false, false);
                const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                return (
                  <g key={seg.key}>
                    <path
                      d={roundedVBarPath(sx, ry, subW, rh, 2.5, seg.value >= 0, seg.value < 0)}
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
                    {config.showDataLabels && seg.value !== 0 && subW >= 18 && (
                      <text
                        x={sx + subW / 2}
                        y={seg.value >= 0 ? ry - 5 : ry + rh + 12}
                        textAnchor="middle"
                        fill="var(--quiet)"
                        fontSize={10}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {formatMetric(seg.value, yProp, config.yAggregation, false, true)}
                      </text>
                    )}
                  </g>
                );
              })}
              {xLabelEl}
            </g>
          );
        }

        // Stacked or 100% column
        let posAcc = 0;
        let negAcc = 0;
        const bx = cx - barW / 2;
        const segEntries = bucket.series
          .map((seg, si) => ({ seg, si, v: percentMode ? seg.percent : seg.value }))
          .filter((e) => e.v !== 0);
        const lastPosIdx = segEntries.findLastIndex((e) => e.v > 0);
        const lastNegIdx = segEntries.findLastIndex((e) => e.v < 0);

        return (
          <g key={bucket.key}>
            {segEntries.map(({ seg, si, v }, ei) => {
              const startVal = v >= 0 ? posAcc : negAcc;
              const endVal = startVal + v;
              if (v >= 0) posAcc = endVal;
              else negAcc = endVal;
              const y1 = yPos(startVal);
              const y2 = yPos(endVal);
              const ry = Math.min(y1, y2);
              const rh = Math.abs(y2 - y1);
              const color = resolveChartColor(colorTheme, seg.color, si, false);
              const valStr = formatMetric(percentMode ? seg.percent : seg.value, yProp, config.yAggregation, percentMode, false);
              const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
              const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
              return (
                <path
                  key={seg.key}
                  d={roundedVBarPath(bx, ry, barW, rh, 2.5, ei === lastPosIdx, ei === lastNegIdx)}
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
            {config.showDataLabels && bandW >= 24 && (
              <text
                x={cx}
                y={yPos(percentMode ? (posAcc > 0 ? 100 : 0) : posAcc) - 6}
                textAnchor="middle"
                fill="var(--quiet)"
                fontSize={11}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {percentMode ? "100%" : formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
              </text>
            )}
            {xLabelEl}
          </g>
        );
      })}

      {/* Horizontal Reference Lines */}
      {(config.referenceLines ?? []).map((ref, idx) => {
        const ry = yPos(ref.value);
        const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
        return (
          <g key={idx} style={{ pointerEvents: "none" }}>
            <line
              x1={padLeft}
              y1={ry}
              x2={padLeft + plotW}
              y2={ry}
              stroke={rColor}
              strokeWidth={1.5}
              strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined}
            />
            {ref.label && (
              <text x={padLeft + plotW - 4} y={ry - 5} textAnchor="end" fill={rColor} fontSize={10.5} fontWeight={550}>
                {ref.label}
              </text>
            )}
          </g>
        );
      })}

      {xAxisTitle(m, axes)}
      {yAxisTitle(m, axes)}
    </svg>
  );
}
