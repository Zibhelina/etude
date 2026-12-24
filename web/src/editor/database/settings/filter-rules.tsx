import { Plus, X } from "lucide-react";
import { RELATIVE_DATES, rowTitle, type DatabaseFilter } from "../../../../../src/core/database.ts";
import { Choice, dt, MenuSelect, personLabel, PropertyChoice, useDb } from "../shared";
import {
  type FilterGroup,
  type Leaf,
  RELATIVE_DIRECTIONS,
  RELATIVE_UNITS,
  STATUS_GROUPS,
  VERIFICATION_STATES,
  copy,
  dated,
  isPersonProp,
  noValueOps,
  operators,
  parseRelativeInput,
  ruleFor,
} from "./filter-model";

function RelativeTodayPicker({ value, change }: { value: string; change: (next: string) => void }) {
  const parsed = parseRelativeInput(value);
  const emit = (next: Partial<typeof parsed>) => {
    const merged = { ...parsed, ...next };
    const count = merged.direction === "this" ? 1 : Math.max(1, Math.min(999, merged.count));
    change(`${merged.direction}:${count}:${merged.unit}`);
  };
  return (
    <div className="db-line flex-wrap gap-1.5">
      <MenuSelect
        name={copy("direction", "Direction")}
        value={parsed.direction}
        options={RELATIVE_DIRECTIONS.map((d) => ({ value: d, label: copy("rel." + d, d[0].toUpperCase() + d.slice(1)) }))}
        change={(d) => emit({ direction: d as "past" | "this" | "next" })}
      />
      {parsed.direction !== "this" && (
        <input
          type="number"
          min={1}
          max={999}
          aria-label={dt("count")}
          style={{ width: 64 }}
          value={parsed.count}
          onChange={(e) => emit({ count: Math.max(1, Number(e.target.value) || 1) })}
        />
      )}
      <MenuSelect
        name={copy("unit", "Unit")}
        value={parsed.unit}
        options={RELATIVE_UNITS.map((u) => ({ value: u, label: dt(u) }))}
        change={(u) => emit({ unit: u as "day" | "week" | "month" | "year" })}
      />
    </div>
  );
}

export function Rule({ rule, change, quick = false }: { quick?: boolean; rule: Leaf; change: (f: DatabaseFilter) => void }) {
  const { db, target, actor } = useDb();
  const filterable = db.properties.filter((x) => x.type !== "button");
  const p = filterable.find((x) => x.id === rule.propertyId) ?? filterable[0];
  if (!p) return null;
  const op = rule.operator;
  const value = String(rule.value ?? "");
  const relation = p.type === "relation" ? target(p) : null;
  const options = relation
    ? relation.rows.filter((r) => !r.archived).map((r) => ({ id: r.id, name: rowTitle(relation, r) || dt("untitled") }))
    : p.options;

  return (
    <>
      {!quick && (
        <PropertyChoice
          name={dt("property")}
          options={filterable}
          value={p.id}
          change={(id) => {
            const nextProp = filterable.find((x) => x.id === id);
            if (nextProp) change(ruleFor(nextProp));
          }}
        />
      )}
      <Choice
        name={dt("condition")}
        value={op}
        options={operators(p)}
        change={(operator) => {
          const nextValue =
            operator === "is_within"
              ? "today"
              : operator === "is_relative_to_today"
                ? "this:1:week"
                : operator === "group_is" || operator === "group_is_not"
                  ? "todo"
                  : p.type === "verification" && !noValueOps.has(operator)
                    ? "verified"
                    : undefined;
          change({ ...rule, operator, value: nextValue });
        }}
      />
      {!noValueOps.has(op) &&
        (op === "is_within" ? (
          <Choice
            name={dt("date")}
            options={RELATIVE_DATES}
            value={value || "today"}
            change={(v) => change({ ...rule, value: v })}
          />
        ) : op === "is_relative_to_today" ? (
          <RelativeTodayPicker value={value || "this:1:week"} change={(v) => change({ ...rule, value: v })} />
        ) : op === "group_is" || op === "group_is_not" ? (
          <MenuSelect
            name={dt("group")}
            value={value || "todo"}
            options={STATUS_GROUPS.map((g) => ({ value: g, label: dt(g) }))}
            change={(v) => change({ ...rule, value: v })}
          />
        ) : p.type === "verification" ? (
          <MenuSelect
            name={dt("verification")}
            value={value || "verified"}
            options={VERIFICATION_STATES.map((s) => ({ value: s, label: dt(s) }))}
            change={(v) => change({ ...rule, value: v })}
          />
        ) : isPersonProp(p) ? (
          <MenuSelect
            name={dt("person")}
            value={value}
            placeholder={dt("choose")}
            options={[
              { value: "@me", label: `${copy("me", "Me")} (${personLabel(db, actor).name})` },
              ...(db.people ?? []).map((person) => ({ value: person.id, label: person.name })),
            ]}
            change={(v) => change({ ...rule, value: v })}
          />
        ) : options ? (
          <MenuSelect
            name={dt("value")}
            value={value}
            placeholder={dt("choose")}
            options={options.map((o) => ({ value: o.id, label: o.name }))}
            change={(v) => change({ ...rule, value: v })}
          />
        ) : (
          <input
            aria-label={dt("value")}
            type={dated(p) ? "date" : p.type === "number" ? "number" : "text"}
            value={value}
            onChange={(e) => change({ ...rule, value: e.target.value })}
          />
        ))}
    </>
  );
}

export function Rules({ group, change, depth = 0 }: { group: FilterGroup; change: (g: FilterGroup) => void; depth?: number }) {
  const { title } = useDb();
  const rules = group.rules;
  const set = (nextRules: DatabaseFilter[]) => change({ ...group, rules: nextRules });
  return (
    <div className="db-rules">
      <div className="db-line">
        <Choice name={dt("match")} options={["and", "or"] as const} value={group.op} change={(op) => change({ ...group, op })} />
        <button type="button" onClick={() => set([...rules, ruleFor(title)])}>
          <Plus size={14} />
          {dt("rule")}
        </button>
        {depth < 8 && (
          <button type="button" onClick={() => set([...rules, { op: "or", rules: [ruleFor(title)] }])}>
            <Plus size={14} />
            {dt("group")}
          </button>
        )}
      </div>
      {rules.map((r, i) => {
        const replace = (x: DatabaseFilter) => set(rules.map((y, j) => (i === j ? x : y)));
        return (
          <div key={i} className="db-rule">
            {"rules" in r ? <Rules depth={depth + 1} group={r} change={replace} /> : <Rule rule={r} change={replace} />}
            <button type="button" title={dt("remove")} onClick={() => set(rules.filter((_, j) => i !== j))}>
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
