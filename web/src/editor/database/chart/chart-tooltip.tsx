import { useEffect, useState, type RefObject } from "react";
import { dt } from "../shared";

export interface TooltipInfo {
  x: number;
  y: number;
  title: string;
  items: { color: string; label?: string; value: string; share?: string }[];
  rowCount: number;
}

export type ShowTooltip = (tip: TooltipInfo | null) => void;

/** Follows the pointer on its own, so moving over the chart does not redraw it. */
export function ChartTooltip({ show, stageWidth }: { show: RefObject<ShowTooltip>; stageWidth: number }) {
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);
  useEffect(() => {
    show.current = setTooltip;
    return () => {
      show.current = () => {};
    };
  }, [show]);
  if (!tooltip) return null;
  return (
    <div
      className="db-chart-tip"
      role="tooltip"
      style={{
        left: Math.max(8, Math.min(stageWidth - 210, tooltip.x + 14)),
        top: Math.max(8, tooltip.y - 14),
        minWidth: 160,
        maxWidth: 240,
        whiteSpace: "normal",
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {tooltip.title}
      </div>
      {tooltip.items.map((item, i) => (
        <div key={i} className="db-line" style={{ gap: 6, fontSize: 12 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2.5, background: item.color, flexShrink: 0 }} />
          {item.label && (
            <span style={{ color: "var(--quiet)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {item.label}
            </span>
          )}
          <span style={{ marginLeft: "auto", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "var(--foreground)" }}>
            {item.value}
          </span>
          {item.share && (
            <span style={{ color: "var(--quiet)", fontVariantNumeric: "tabular-nums" }}>{item.share}</span>
          )}
        </div>
      ))}
      <div style={{ fontSize: 11, color: "var(--quiet)", paddingTop: 2, borderTop: "1px solid var(--et-hairline)" }}>
        {tooltip.rowCount} {dt("pages")}
      </div>
    </div>
  );
}
