import type { MouseEvent, ReactNode } from "react";
import { dt } from "../shared";
import { formatMetric, kbColor, resolveChartColor } from "./format";
import { linePath, truncateText } from "./geometry";
import type { ChartModel } from "./use-chart-model";
import { axisLayout, xAxisTitle, yAxisTitle } from "./axes";

export function lineChart(m: ChartModel, svgW: number): ReactNode {
  const {
    note, gradPrefix, svgRef, hoveredKey, crosshairIdx, setCrosshairIdx, config, yProp, data, isStacked,
    colorTheme, ySubtitle, openDrilldown, showTip, showHGrid, showVGrid, setTooltip,
  } = m;
  const axes = axisLayout(m, svgW);
  const { svgH, padTop, padLeft, plotW, plotH, scale, yPos, zeroY, bandW, labelStride, maxLabelChars } = axes;
  const seriesList = isStacked
    ? data.seriesMeta.map((meta, si) => ({
        key: meta.key,
        label: meta.label,
        color: resolveChartColor(colorTheme, meta.color, si, false),
        points: data.buckets.map((b, bi) => {
          const seg = b.series[si];
          const val = seg?.value ?? 0;
          return {
            x: padLeft + (bi + 0.5) * bandW,
            y: yPos(val),
            val,
            bucket: b,
            rowIds: seg?.rowIds ?? [],
            percent: seg?.percent ?? 0,
          };
        }),
      }))
    : [
        {
          key: "__main__",
          label: ySubtitle,
          color: resolveChartColor(colorTheme, undefined, 0, false),
          points: data.buckets.map((b, bi) => ({
            x: padLeft + (bi + 0.5) * bandW,
            y: yPos(b.total),
            val: b.total,
            bucket: b,
            rowIds: b.rowIds,
            percent: data.grandTotal > 0 ? (b.total / data.grandTotal) * 100 : 0,
          })),
        },
      ];

  const handleLinePointer = (e: MouseEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const idx = Math.max(0, Math.min(data.buckets.length - 1, Math.floor((relX / Math.max(1, rect.width)) * data.buckets.length)));
    setCrosshairIdx(idx);
    const bucket = data.buckets[idx];
    if (!bucket) return;
    const items = seriesList.map((s) => {
      const pt = s.points[idx];
      const valStr = formatMetric(pt.val, yProp, config.yAggregation, false, false);
      return {
        color: s.color,
        label: isStacked ? s.label : undefined,
        value: valStr,
        share: !isStacked && data.grandTotal > 0 ? `${Math.round(pt.percent * 10) / 10}%` : undefined,
      };
    });
    showTip(e, { title: bucket.label, items, rowCount: bucket.rowIds.length });
  };

  const activeBucket = crosshairIdx !== null ? data.buckets[crosshairIdx] : undefined;
  const activeX = crosshairIdx !== null ? padLeft + (crosshairIdx + 0.5) * bandW : null;

  return (
    <svg
      ref={svgRef}
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={`${note.title} ${dt("chartLine")}`}
      style={{ display: "block", width: "100%", height: svgH }}
    >
      <defs>
        {config.fillArea &&
          seriesList.map((s, si) => (
            <linearGradient key={s.key} id={`${gradPrefix}area${si}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.24} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
            </linearGradient>
          ))}
      </defs>

      {/* Horizontal gridlines + Y ticks */}
      {scale.ticks.map((tick) => {
        const ty = yPos(tick);
        return (
          <g key={tick}>
            {showHGrid && <line x1={padLeft} y1={ty} x2={padLeft + plotW} y2={ty} stroke="var(--et-hairline)" strokeWidth={1} />}
            <text x={padLeft - 8} y={ty + 4} textAnchor="end" fill="var(--quiet)" fontSize={11} style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMetric(tick, yProp, config.yAggregation, false, true)}
            </text>
          </g>
        );
      })}

      {/* Vertical gridlines + X ticks */}
      {data.buckets.map((b, bi) => {
        const cx = padLeft + (bi + 0.5) * bandW;
        return (
          <g key={b.key}>
            {showVGrid && <line x1={cx} y1={padTop} x2={cx} y2={padTop + plotH} stroke="var(--et-hairline)" strokeWidth={1} />}
            {bi % labelStride === 0 && (
              <text x={cx} y={padTop + plotH + 18} textAnchor="middle" fill="var(--quiet)" fontSize={11}>
                <title>{b.label}</title>
                {truncateText(b.label, maxLabelChars)}
              </text>
            )}
          </g>
        );
      })}

      <line x1={padLeft} y1={zeroY} x2={padLeft + plotW} y2={zeroY} stroke="var(--et-tile-border)" strokeWidth={1} />

      {/* Reference Lines */}
      {(config.referenceLines ?? []).map((ref, idx) => {
        const ry = yPos(ref.value);
        const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
        return (
          <g key={idx} style={{ pointerEvents: "none" }}>
            <line x1={padLeft} y1={ry} x2={padLeft + plotW} y2={ry} stroke={rColor} strokeWidth={1.5} strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined} />
            {ref.label && (
              <text x={padLeft + plotW - 4} y={ry - 5} textAnchor="end" fill={rColor} fontSize={10.5} fontWeight={550}>
                {ref.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Area fills + Strokes */}
      {seriesList.map((s, si) => {
        const pathD = linePath(s.points, !!config.smoothLine);
        // A plain line has one series, while its legend lists buckets.
        const dimmed = isStacked && hoveredKey !== null && hoveredKey !== s.key;
        const areaD =
          config.fillArea && s.points.length >= 2
            ? `${pathD} L ${s.points[s.points.length - 1].x.toFixed(2)} ${zeroY.toFixed(2)} L ${s.points[0].x.toFixed(2)} ${zeroY.toFixed(2)} Z`
            : "";
        return (
          <g key={s.key} opacity={dimmed ? 0.25 : 1} style={{ transition: "opacity 140ms ease" }}>
            {areaD && <path d={areaD} fill={`url(#${gradPrefix}area${si})`} style={{ pointerEvents: "none" }} />}
            <path
              d={pathD}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ pointerEvents: "none" }}
            />
          </g>
        );
      })}

      {/* Crosshair */}
      {activeX !== null && (
        <line
          x1={activeX}
          y1={padTop}
          x2={activeX}
          y2={padTop + plotH}
          stroke="var(--quiet)"
          strokeWidth={1}
          strokeDasharray="3 3"
          opacity={0.7}
          style={{ pointerEvents: "none" }}
        />
      )}

      {/* Pointer tracking overlay for crosshair + click */}
      <rect
        x={padLeft}
        y={padTop}
        width={plotW}
        height={plotH}
        fill="transparent"
        style={{ cursor: "pointer" }}
        onMouseMove={handleLinePointer}
        onMouseLeave={() => {
          setCrosshairIdx(null);
          setTooltip(null);
        }}
        onClick={() => {
          if (!activeBucket) return;
          openDrilldown(
            activeBucket.label,
            activeBucket.rowIds,
            seriesList[0]?.color ?? "var(--primary)",
            formatMetric(activeBucket.total, yProp, config.yAggregation, false, false),
          );
        }}
      />

      {/* Interactive / Hover Dots + Optional Data Labels */}
      {seriesList.map((s) =>
        s.points.map((pt, bi) => {
          const isHover = crosshairIdx === bi;
          const alwaysDot = s.points.length <= 24;
          if (!isHover && !alwaysDot && !config.showDataLabels) return null;
          const valStr = formatMetric(pt.val, yProp, config.yAggregation, false, true);
          return (
            <g key={`${s.key}-${bi}`}>
              {(isHover || alwaysDot) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHover ? 4.5 : 3.5}
                  fill={s.color}
                  stroke="var(--background)"
                  strokeWidth={2}
                  tabIndex={0}
                  role="button"
                  aria-label={`${pt.bucket.label}${isStacked ? " · " + s.label : ""}: ${valStr}`}
                  style={{ cursor: "pointer" }}
                  onFocus={() => setCrosshairIdx(bi)}
                  onBlur={() => setCrosshairIdx(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    openDrilldown(
                      isStacked ? `${pt.bucket.label} · ${s.label}` : pt.bucket.label,
                      pt.rowIds,
                      s.color,
                      valStr,
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDrilldown(
                        isStacked ? `${pt.bucket.label} · ${s.label}` : pt.bucket.label,
                        pt.rowIds,
                        s.color,
                        valStr,
                      );
                    }
                  }}
                />
              )}
              {config.showDataLabels && bi % labelStride === 0 && (
                <text
                  x={pt.x}
                  y={pt.y - 9}
                  textAnchor="middle"
                  fill="var(--quiet)"
                  fontSize={10.5}
                  style={{ pointerEvents: "none", fontVariantNumeric: "tabular-nums" }}
                >
                  {valStr}
                </text>
              )}
            </g>
          );
        }),
      )}

      {xAxisTitle(m, axes)}
      {yAxisTitle(m, axes)}
    </svg>
  );
}
