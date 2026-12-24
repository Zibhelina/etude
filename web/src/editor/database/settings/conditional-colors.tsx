import { GripVertical, Plus, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { databaseId, type ConditionalColorRule } from "../../../../../src/core/database.ts";
import { colors, dt, MenuSelect, moved, PropertyChoice, Reorder, tone, useDb } from "../shared";
import { type Leaf, copy, ruleFor } from "./filter-model";
import { Rule } from "./filter-rules";

export function ConditionalColorsPanel() {
  const { db, view, setView, title } = useDb();
  const rules = view.conditionalColors ?? [];
  const optionProps = db.properties.filter((p) => (p.options?.length ?? 0) > 0);
  const filterableProps = db.properties.filter((p) => p.type !== "button");

  const save = (next: ConditionalColorRule[]) => setView({ conditionalColors: next.length ? next : undefined });
  const patch = (id: string, change: Partial<ConditionalColorRule>) =>
    save(rules.map((r) => (r.id === id ? { ...r, ...change } : r)));

  const addRule = () => {
    const baseProp = filterableProps[0] ?? title;
    save([
      ...rules,
      {
        id: databaseId(),
        enabled: true,
        color: colors[(rules.length + 1) % colors.length],
        scope: "row",
        filter: ruleFor(baseProp),
      },
    ]);
  };

  return (
    <div className="flex flex-col gap-2">
      {rules.map((rule, i) => {
        const leafFilter: Leaf =
          rule.filter && "propertyId" in rule.filter
            ? rule.filter
            : ruleFor(filterableProps[0] ?? title);
        return (
          <div
            key={rule.id}
            className="flex flex-col gap-2 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2.5"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-db-color-rule")) e.preventDefault();
            }}
            onDrop={(e) => {
              const fromId = e.dataTransfer.getData("application/x-db-color-rule");
              if (!fromId) return;
              e.preventDefault();
              const from = rules.findIndex((x) => x.id === fromId);
              if (from >= 0 && from !== i) save(moved(rules, from, i));
            }}
          >
            <div className="db-line">
              <span
                className="db-grip"
                draggable
                aria-label={dt("order")}
                onDragStart={(e) => e.dataTransfer.setData("application/x-db-color-rule", rule.id)}
              >
                <GripVertical size={14} />
              </span>
              {!rule.matchOptionColors && (
                <MenuSelect
                  name={dt("color")}
                  value={rule.color}
                  style={{ color: tone(rule.color) }}
                  options={colors.map((c) => ({ value: c, label: "● " + dt(c), style: { color: tone(c) } }))}
                  change={(color) => patch(rule.id, { color })}
                />
              )}
              <span className="db-grow" />
              <Reorder i={i} n={rules.length} move={(j) => save(moved(rules, i, j))} />
              <Switch size="sm" checked={rule.enabled} onCheckedChange={(enabled) => patch(rule.id, { enabled })} />
              <button type="button" title={dt("remove")} onClick={() => save(rules.filter((x) => x.id !== rule.id))}>
                <Trash2 size={14} />
              </button>
            </div>
            {optionProps.length > 0 && (
              <div className="db-line justify-between">
                <span className="db-muted text-[12.5px]">{copy("matchOptionColors", "Match option colors")}</span>
                <Switch
                  size="sm"
                  checked={!!rule.matchOptionColors}
                  onCheckedChange={(on) => {
                    if (on) {
                      patch(rule.id, {
                        matchOptionColors: true,
                        propertyId: rule.propertyId && optionProps.some((p) => p.id === rule.propertyId) ? rule.propertyId : optionProps[0].id,
                        filter: undefined,
                      });
                    } else {
                      patch(rule.id, {
                        matchOptionColors: false,
                        filter: rule.filter ?? ruleFor(filterableProps[0] ?? title),
                      });
                    }
                  }}
                />
              </div>
            )}
            {view.layout === "table" && (
              <label>
                {copy("applyTo", "Apply to")}
                <MenuSelect
                  name={copy("applyTo", "Apply to")}
                  value={rule.scope ?? "row"}
                  options={[
                    { value: "row", label: copy("entireRow", "Entire row") },
                    { value: "cell", label: copy("specificCell", "Specific cell") },
                  ]}
                  change={(scope) =>
                    patch(rule.id, {
                      scope: scope as "row" | "cell",
                      ...(scope === "cell" && !rule.propertyId ? { propertyId: filterableProps[0]?.id } : {}),
                    })
                  }
                />
              </label>
            )}
            {rule.matchOptionColors ? (
              <label>
                {dt("property")}
                <PropertyChoice
                  name={dt("property")}
                  options={optionProps}
                  value={rule.propertyId ?? optionProps[0]?.id}
                  change={(propertyId) => patch(rule.id, { propertyId })}
                />
              </label>
            ) : (
              <>
                {view.layout === "table" && rule.scope === "cell" && (
                  <label>
                    {copy("targetColumn", "Column")}
                    <PropertyChoice
                      name={copy("targetColumn", "Column")}
                      options={filterableProps}
                      value={rule.propertyId ?? filterableProps[0]?.id}
                      change={(propertyId) => patch(rule.id, { propertyId })}
                    />
                  </label>
                )}
                <div className="flex flex-col gap-1.5">
                  <Rule rule={leafFilter} change={(filter) => patch(rule.id, { filter })} />
                </div>
              </>
            )}
          </div>
        );
      })}
      {!rules.length && (
        <p className="db-muted px-1 py-1 text-[12.5px]">
          {copy("noColorRules", "Highlight rows or cells automatically based on property values.")}
        </p>
      )}
      <button type="button" className="db-action" onClick={addRule}>
        <Plus size={15} />
        {copy("newColorRule", "New color rule")}
      </button>
    </div>
  );
}
