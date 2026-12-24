import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { DatabaseRow } from "../../../../../src/core/database.ts";
import { Pill } from "../cell";
import { dt, label, RowIcon } from "../shared";
import type { ChartModel, DrilldownState } from "./use-chart-model";

export function chartDrilldown(m: ChartModel, drilldown: DrilldownState, drillRows: DatabaseRow[]): ReactNode {
  const { open, title, setDrilldown, statusProp } = m;
  return (
    <div
      role="region"
      aria-label={drilldown.title}
      style={{
        marginTop: 10,
        padding: 12,
        borderRadius: 12,
        background: "var(--card)",
        backdropFilter: "none",
        WebkitBackdropFilter: "none",
        border: "1px solid var(--et-tile-border)",
        boxShadow: "var(--et-glass-shadow)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div className="db-line" style={{ gap: 8 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: drilldown.color, flexShrink: 0 }} />
        <strong style={{ fontSize: 13.5, fontWeight: 600 }}>{drilldown.title}</strong>
        {drilldown.subtitle && <span className="db-muted" style={{ fontSize: 12.5 }}>{drilldown.subtitle}</span>}
        <span className="db-muted" style={{ fontSize: 12, marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>
          {drillRows.length} {dt("pages")}
        </span>
        <button type="button" title={dt("close")} aria-label={dt("close")} onClick={() => setDrilldown(null)}>
          <X size={15} />
        </button>
      </div>
      <hr className="db-sep" />
      {drillRows.length === 0 ? (
        <div className="db-muted" style={{ fontSize: 12.5, padding: "6px 4px" }}>
          {dt("noResults")}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 240, overflowY: "auto" }}>
          {drillRows.map((row) => {
            const statusVal = statusProp ? row.props[statusProp.id] : undefined;
            const statusOpt = statusProp?.options?.find((o) => o.id === statusVal);
            return (
              <button
                key={row.id}
                type="button"
                className="db-action"
                style={{ padding: "5px 8px", borderRadius: 8, alignItems: "center" }}
                onClick={() => open(row.id, true)}
              >
                <RowIcon row={row} />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {label(row, title)}
                </span>
                {statusOpt && <Pill option={statusOpt} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
