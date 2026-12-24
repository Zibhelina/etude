import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { AGGREGATIONS } from "../../../../../src/core/database.ts";
import { dt, Pop, useDb } from "../shared";
import { calculation } from "../calculation";

export function Footer({
  values,
  count,
  frozenCount,
  stickyVars,
}: {
  values: Record<string, unknown>;
  count: number;
  frozenCount: number;
  stickyVars: string[];
}) {
  const { view, setView, props, readonly } = useDb();
  return (
    <div className="db-gridline db-foot">
      {props.map((p, colIndex) => {
        const op = view.calculations?.[p.id] ?? (p.type === "title" ? "count_all" : "none");
        const frozen = colIndex < frozenCount;
        const freezeEdge = frozen && colIndex === frozenCount - 1;
        return (
          <div
            key={p.id}
            className={frozen ? "db-sticky" : ""}
            data-freeze-edge={freezeEdge ? "true" : undefined}
            style={frozen ? ({ "--sticky-x": stickyVars[colIndex] } as CSSProperties) : undefined}
          >
            <Pop
              disabled={readonly}
              label={dt("calculate") + " " + p.name}
              contentClass="db-calc-pop"
              body={(close) => (
                <>
                  {AGGREGATIONS.filter((x) => x !== "show_original").map((item) => (
                    <button
                      key={item}
                      className="db-calc-item"
                      data-selected={item === op}
                      onClick={() => {
                        setView({ calculations: { ...view.calculations, [p.id]: item } });
                        close();
                      }}
                    >
                      <span className="db-grow">{dt(item)}</span>
                      {item === op && <Check size={14} />}
                    </button>
                  ))}
                </>
              )}
            >
              <span className={op === "none" ? "db-hover" : ""}>
                {dt(op === "none" ? "calculate" : op === "count_all" ? "count" : op)}
              </span>
              <b>{op === "count_all" ? count : calculation(p, values, op)}</b>
            </Pop>
          </div>
        );
      })}
    </div>
  );
}
