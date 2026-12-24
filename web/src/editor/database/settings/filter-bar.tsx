import { useEffect, useState, type CSSProperties } from "react";
import { Pill } from "../cell";
import { ArrowUpDown, ChevronDown, Palette, Plus, X } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { t } from "@/lib/i18n";
import { rowTitle, type DatabaseFilter } from "../../../../../src/core/database.ts";
import { dt, Glyph, personLabel, Pop, tone, useDb, type DatabaseProperty } from "../shared";
import {
  type FilterGroup,
  type Leaf,
  STATUS_GROUPS,
  VERIFICATION_STATES,
  checklistRule,
  copy,
  countRules,
  formatRelativeLabel,
  groupFilter,
  isPersonProp,
  noValueOps,
  ruleFor,
} from "./filter-model";
import { Rule, Rules } from "./filter-rules";
import { Sorts } from "./sorts";
import { ConditionalColorsPanel } from "./conditional-colors";

function Checklist({ p, rules, change }: { p: DatabaseProperty; rules: Leaf[]; change: (rule?: DatabaseFilter) => void }) {
  const { db, target, actor } = useDb();
  const [query, search] = useState("");
  const selected = new Set(rules.map((r) => r.value));
  selected.delete(undefined);

  function toggle(ids: string[], checked: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    const choices = [...next].map((value) => ({ ...ruleFor(p), value }));
    change(choices.length > 1 ? { op: "or", rules: choices } : choices[0]);
  }

  const relation = p.type === "relation" ? target(p) : null;
  const options: { id: string; name: string; group?: "todo" | "in_progress" | "complete"; color: string; isPerson?: boolean }[] =
    p.options
      ? p.options
      : relation
        ? relation.rows
            .filter((r) => !r.archived)
            .map((r) => ({ id: r.id, name: rowTitle(relation, r) || dt("untitled"), color: "grey" }))
        : isPersonProp(p)
          ? [
              { id: "@me", name: `${copy("me", "Me")} (${personLabel(db, actor).name})`, color: "blue", isPerson: true },
              ...(db.people ?? []).map((person) => ({
                id: person.id,
                name: person.name,
                color: person.color ?? "grey",
                isPerson: true,
              })),
            ]
          : p.type === "verification"
            ? VERIFICATION_STATES.map((s) => ({
                id: s,
                name: dt(s),
                color: s === "verified" ? "blue" : s === "expired" ? "orange" : "grey",
              }))
            : [];

  const shown = options.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = p.type === "status" ? STATUS_GROUPS : [null];

  return (
    <div className="db-checklist">
      {options.length > 8 && <input placeholder={dt("search")} value={query} onChange={(e) => search(e.target.value)} />}
      {groups.map((group) => {
        const list = group ? shown.filter((o) => (o.group ?? "todo") === group) : shown;
        if (!list.length) return null;
        const n = list.filter((o) => selected.has(o.id)).length;
        return (
          <div key={group ?? p.id}>
            {group && (
              <label className="db-check-group" data-group={group}>
                <input
                  type="checkbox"
                  checked={n === list.length}
                  ref={(el) => {
                    if (el) el.indeterminate = n > 0 && n < list.length;
                  }}
                  onChange={(e) => toggle(list.map((o) => o.id), e.target.checked)}
                />
                {dt(group)}
              </label>
            )}
            {list.map((o) => {
              const personInfo = o.isPerson && o.id !== "@me" ? personLabel(db, o.id) : null;
              return (
                <label key={o.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(o.id)}
                    onChange={(e) => toggle([o.id], e.target.checked)}
                  />
                  {p.options ? (
                    <Pill option={o} />
                  ) : personInfo ? (
                    <span className="db-person truncate">
                      <span className="db-person-avatar" style={{ "--tone": tone(personInfo.color) } as CSSProperties}>
                        {personInfo.initials}
                      </span>
                      <span className="db-person-name">{personInfo.name}</span>
                    </span>
                  ) : (
                    <span className="truncate">{o.name}</span>
                  )}
                </label>
              );
            })}
          </div>
        );
      })}
      {!shown.length && <span className="db-muted">{dt("noResults")}</span>}
      <hr className="db-sep" />
      <button type="button" className="db-action" onClick={() => change()}>
        {dt("clearSelection")}
      </button>
    </div>
  );
}

function FilterPill({
  rule,
  open,
  toggle,
  change,
  pending,
}: {
  pending: boolean;
  rule: DatabaseFilter;
  open: boolean;
  toggle: (on: boolean) => void;
  change: (r?: DatabaseFilter) => void;
}) {
  const { db, target, actor } = useDb();
  const first = "rules" in rule ? rule.rules[0] : rule;
  const p = first && "propertyId" in first && db.properties.find((x) => x.id === first.propertyId);
  const list = p && checklistRule(p, rule);
  if (!p || !first || "rules" in first || ("rules" in rule && !list)) {
    return (
      <Pop
        label={dt("group")}
        classes="db-filter-pill"
        wide
        body={<Rules group={groupFilter(rule)} change={change} />}
      >
        {dt("group")} · {countRules(rule)}
        <ChevronDown size={13} />
      </Pop>
    );
  }
  const relation = p.type === "relation" ? target(p) : null;
  const describe = (value: Leaf["value"]) => {
    if (isPersonProp(p)) {
      if (value === "@me" || value === "me") return `${copy("me", "Me")} (${personLabel(db, actor).name})`;
      if (typeof value === "string" && value) return personLabel(db, value).name;
      return "";
    }
    if (p.type === "verification" && typeof value === "string") return dt(value);
    const row = relation && relation.rows.find((r) => r.id === value);
    if (row && relation) return rowTitle(relation, row) || dt("untitled");
    return p.options?.find((o) => o.id === value)?.name ?? String(value ?? "");
  };
  const op = first.operator;
  const value =
    op === "is_within"
      ? dt(String(first.value ?? "today"))
      : op === "is_relative_to_today"
        ? formatRelativeLabel(String(first.value ?? "this:1:week"))
        : op === "group_is" || op === "group_is_not"
          ? dt(String(first.value ?? "todo"))
          : Array.isArray(first.value)
            ? first.value.map(describe).join(", ")
            : describe(first.value);
  const summary = pending
    ? ""
    : list
      ? list.map((r) => describe(r.value)).join(", ")
      : noValueOps.has(op)
        ? dt(op)
        : op === "is" || op === "="
          ? value
          : [dt(op), value].filter(Boolean).join(" ");
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <button type="button" className="db-filter-pill" data-on={!!summary}>
          <Glyph p={p} />
          <span className="truncate">
            {p.name}
            {summary && ": " + summary}
          </span>
          <ChevronDown size={13} />
        </button>
      </PopoverTrigger>
      <ToolPopover align="start" className="db-ui db-pop db-quick" collisionPadding={10} onKeyDown={(e) => e.stopPropagation()}>
        <div className="db-line">
          <span className="db-grow truncate">{p.name}</span>
          <button type="button" title={dt("remove")} onClick={() => change()}>
            <X size={15} />
          </button>
        </div>
        {list ? (
          <Checklist p={p} rules={list} change={change} />
        ) : p.type === "checkbox" ? (
          (["is_checked", "is_unchecked"] as const).map((operator) => (
            <button
              type="button"
              key={operator}
              aria-pressed={!pending && first.operator === operator}
              onClick={() => change({ ...first, operator, value: operator === "is_checked" })}
            >
              {dt(operator)}
            </button>
          ))
        ) : (
          <Rule quick rule={first} change={change} />
        )}
      </ToolPopover>
    </Popover>
  );
}

export function FilterBar({ requested, handled }: { requested?: string; handled: () => void }) {
  const { db, view, setView } = useDb();
  const group = groupFilter(view.filter);
  const rules = group.rules;
  const filterable = db.properties.filter((p) => p.type !== "button");
  const [pending, setPending] = useState<Leaf>();
  const [at, select] = useState(-1);

  const choose = (p: DatabaseProperty) => {
    const index = rules.findIndex((r) => ("propertyId" in r && r.propertyId === p.id) || !!checklistRule(p, r));
    setPending(index < 0 ? ruleFor(p) : undefined);
    select(index < 0 ? rules.length : index);
  };

  useEffect(() => {
    if (!requested) return;
    const p = filterable.find((x) => x.id === requested);
    if (p) choose(p);
    handled();
  }, [requested]);

  const clear = () => {
    setPending(undefined);
    select(-1);
  };
  const save = (filter: FilterGroup) => setView({ filter: filter.rules.length ? filter : undefined });
  const entries = pending && filterable.some((p) => p.id === pending.propertyId) ? [...rules, pending] : rules;
  const sortCount = view.sorts?.length ?? 0;
  const colorCount = (view.conditionalColors ?? []).filter((r) => r.enabled).length;

  return (
    <div className="db-filters">
      {sortCount > 0 && (
        <Pop label={dt("sort")} classes="db-filter-pill" wide body={<Sorts />}>
          <ArrowUpDown size={13} />
          <span>{t("notes.database.sortCount", { count: sortCount })}</span>
          <ChevronDown size={13} />
        </Pop>
      )}
      {colorCount > 0 && (
        <Pop label={copy("conditionalColor", "Conditional color")} classes="db-filter-pill" wide body={<ConditionalColorsPanel />}>
          <Palette size={13} />
          <span>{t("notes.database.ruleCount", { count: colorCount })}</span>
          <ChevronDown size={13} />
        </Pop>
      )}
      {entries.map((rule, index) => (
        <FilterPill
          key={index}
          rule={rule}
          pending={rule === pending}
          open={at === index}
          toggle={(on) => {
            if (on) select(index);
            else if (at === index) clear();
          }}
          change={(next) => {
            const updated = rules.slice();
            if (next) updated[index] = next;
            else {
              updated.splice(index, 1);
              select(-1);
            }
            setPending(undefined);
            if (next || rule !== pending) save({ ...group, rules: updated });
          }}
        />
      ))}
      <Pop
        label={dt("filter")}
        body={(close) =>
          filterable.map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() => {
                close();
                choose(p);
              }}
            >
              <Glyph p={p} />
              {p.name}
            </button>
          ))
        }
      >
        <Plus size={14} />
        {dt("filter")}
      </Pop>
      <Pop label={dt("advancedFilter")} wide body={<Rules group={group} change={save} />}>
        {dt("advancedFilter")}
        {countRules(group) > 0 && " · " + dt(group.op)}
      </Pop>
      <button
        type="button"
        className="db-reset"
        onClick={() => {
          clear();
          setView({ filter: undefined });
        }}
      >
        {dt("reset")}
      </button>
    </div>
  );
}
