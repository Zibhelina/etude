import { useEffect, useState } from "react";
import { Pill } from "./cell";
import { ArrowUpDown, ChevronDown, Eye, EyeOff, ListFilter, Plus, SlidersHorizontal, X } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { AGGREGATIONS, RELATIVE_DATES, rowTitle, type DatabaseFilter } from "../../../../src/core/database.ts";
import {
  Choice,
  dt,
  groupName,
  fieldOrder,
  Glyph,
  MenuSelect,
  moved,
  Pop,
  PropertyChoice,
  Reorder,
  useDb,
  type DatabaseGrouping,
  type DatabaseProperty,
  type DatabaseView,
} from "./shared";

const numeric = ["=", "!=", ">", ">=", "<", "<="];
const dates = ["is", "is_not", "before", "after", "on_or_before", "on_or_after", "is_within"];
const text = ["contains", "does_not_contain", "is", "is_not", "starts_with", "ends_with"];
const noValue = ["is_empty", "is_not_empty", "is_checked", "is_unchecked"];
const dated = (p: DatabaseProperty) => ["date", "created_time", "last_edited_time"].includes(p.type);
function operators(p: DatabaseProperty) {
  const preferred =
    p.type === "number"
      ? numeric
      : p.type === "checkbox"
      ? ["is_checked", "is_unchecked"]
      : dated(p)
      ? dates
      : p.options || p.type === "relation"
      ? ["is", "is_not", "contains", "does_not_contain"]
      : ["formula", "rollup"].includes(p.type)
      ? [...text, ...numeric, ...dates.slice(2), ...noValue.slice(2)]
      : text;
  return [...preferred, "is_empty", "is_not_empty"];
}
type FilterGroup = Extract<DatabaseFilter, { rules: unknown }>;
export const groupFilter = (filter?: DatabaseFilter): FilterGroup =>
  filter && "rules" in filter ? filter : { op: "and", rules: filter ? [filter] : [] };
export const ruleFor = (p: DatabaseProperty) => ({ propertyId: p.id, operator: operators(p)[0] });
const countRules = (f: DatabaseFilter): number => ("rules" in f ? f.rules.reduce((n, x) => n + countRules(x), 0) : 1);
function Rule({ rule, change, quick = false }: { quick?: boolean; rule: Exclude<DatabaseFilter, FilterGroup>; change: (f: DatabaseFilter) => void }) {
  const { db, target } = useDb();
  const p = db.properties.find((x) => x.id === rule.propertyId)!;
  const op = rule.operator;
  const value = String(rule.value ?? "");
  const relation = p.type === "relation" ? target(p) : null;
  const options = relation
    ? relation.rows.filter((r) => !r.archived).map((r) => ({ id: r.id, name: rowTitle(relation, r) }))
    : p.options;
  return (
    <>
      {!quick && <PropertyChoice
        name={dt("property")}
        options={db.properties}
        value={p.id}
        change={(id) => change(ruleFor(db.properties.find((x) => x.id === id)!))}
      />}
      <Choice
        name={dt("condition")}
        value={op}
        options={operators(p)}
        change={(operator) => change({ ...rule, operator, value: operator === "is_within" ? "today" : undefined })}
      />
      {!noValue.includes(op) &&
        (op === "is_within" ? (
          <Choice
            name={dt("date")}
            options={RELATIVE_DATES}
            value={value || "today"}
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
function Rules({ group, change, depth = 0 }: { group: FilterGroup; change: (g: FilterGroup) => void; depth?: number }) {
  const { title } = useDb();
  const rules = group.rules;
  const set = (rules: DatabaseFilter[]) => change({ ...group, rules });
  return (
    <div className="db-rules">
      <div className="db-line">
        <Choice name={dt("match")} options={["and", "or"] as const} value={group.op} change={(op) => change({ ...group, op })} />
        <button onClick={() => set([...rules, ruleFor(title)])}>
          <Plus size={14} />
          {dt("rule")}
        </button>
        {depth < 8 && (
          <button onClick={() => set([...rules, { op: "or", rules: [ruleFor(title)] }])}>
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
            <button title={dt("remove")} onClick={() => set(rules.filter((_, j) => i !== j))}>
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
function Sorts() {
  const { db, title, view, setView } = useDb();
  const list = view.sorts ?? [];
  const set = (sorts: DatabaseView["sorts"]) => setView({ sorts });
  return (
    <>
      {list.map((s, i) => (
        <div key={i} className="db-line db-sort">
          <PropertyChoice
            name={dt("property")}
            options={db.properties}
            value={s.propertyId}
            change={(propertyId) => set(list.map((x) => (x === s ? { ...s, propertyId } : x)))}
          />
          <Choice
            name={dt("direction")}
            options={["asc", "desc"] as const}
            value={s.direction}
            change={(direction) => set(list.map((x) => (x === s ? { ...s, direction } : x)))}
          />
          <Reorder i={i} n={list.length} move={(j) => set(moved(list, i, j))} />
          <button title={dt("remove")} onClick={() => set(list.filter((x) => x !== s))}>
            <X size={15} />
          </button>
        </div>
      ))}
      <button
        className="db-action"
        onClick={() =>
          set([
            ...list,
            { propertyId: db.properties.find((p) => !list.some((x) => x.propertyId === p.id))?.id ?? title.id, direction: "asc" },
          ])
        }
      >
        <Plus size={15} />
        {dt("addSort")}
      </button>
    </>
  );
}
export const boardTypes = ["select", "status", "multi_select", "checkbox", "relation"];
function ColumnCalculation() {
  const { db, view, setView } = useDb();
  const id = Object.keys(view.calculations ?? {})[0];
  return (
    <>
      <label>
        {dt("calculate")}
        <PropertyChoice
          name={dt("calculate")}
          nullable
          value={id}
          options={db.properties}
          change={(key) => setView({ calculations: key ? { [key]: "count_values" } : undefined })}
        />
      </label>
      {id && (
        <Choice
          name={dt("calculate")}
          options={AGGREGATIONS.filter((x) => x !== "show_original")}
          value={view.calculations?.[id]}
          change={(op) => setView({ calculations: op === "none" ? undefined : { [id]: op } })}
        />
      )}
    </>
  );
}
function Grouping({ sub = false }: { sub?: boolean }) {
  const { db, view, setView, result } = useDb();
  const field = sub ? "subgroup" : "group";
  const group = view[field];
  const board = view.layout === "board";
  const options = db.properties.filter(
    (p) =>
      (boardTypes.includes(p.type) || (!board && ["date", "text", "number", "title"].includes(p.type))) &&
      (!sub || p.id !== view.group?.propertyId)
  );
  const set = (patch?: Partial<DatabaseGrouping>) => setView({ [field]: patch ? { ...group, ...patch } : undefined });
  const prop = options.find((p) => p.id === group?.propertyId);
  const groups = sub ? result.groups.flatMap((g) => g.groups) : result.groups;
  const keys = [...new Map(groups.map((g) => [g.key, groupName(prop, g, group?.interval)]))];
  return (
    <>
      <label>
        {dt(field)}
        <PropertyChoice
          nullable={!board || sub}
          name={dt(field)}
          options={options}
          value={group?.propertyId}
          change={(id) =>
            setView({
              [field]: id ? { propertyId: id } : undefined,
              ...(!sub && view.subgroup?.propertyId === id ? { subgroup: undefined } : {}),
            })
          }
        />
      </label>
      {group && (
        <>
          {prop?.type === "date" && (
            <Choice
              name={dt("interval")}
              value={group.interval ?? "day"}
              options={["day", "week", "month", "year", "relative"] as const}
              change={(interval) => set({ interval })}
            />
          )}
          {prop?.type === "number" && (
            <label>
              {dt("bucket")}
              <input
                type="number"
                min={1}
                value={group.bucket ?? 1}
                onChange={(e) => set({ bucket: Math.max(1, Number(e.target.value)) })}
              />
            </label>
          )}
          <label>
            {dt("order")}
            <Choice
              name={dt("order")}
              value={group.order ?? "manual"}
              options={["manual", "asc", "desc"] as const}
              change={(order) => set({ order })}
            />
          </label>
          <label>
            <input type="checkbox" checked={!!group.hideEmpty} onChange={(e) => set({ hideEmpty: e.target.checked })} />
            {dt("hideEmpty")}
          </label>
          {(!group.order || group.order === "manual") && (
            <div className="db-options">
              {keys.map(([key, name], i) => (
                <div className="db-line" key={key}>
                  <span className="db-grow truncate">{name}</span>
                  <Reorder
                    i={i}
                    n={keys.length}
                    move={(j) =>
                      set({
                        manual: moved(
                          keys.map((x) => x[0]),
                          i,
                          j
                        ),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
export function Properties() {
  const { view, db, setView, property } = useDb();
  const list = fieldOrder(db, view);
  const hidden = view.hidden ?? [];
  return (
    <>
      <div className="db-options">
        {list.map((p, i) => {
          const off = hidden.includes(p.id);
          return (
            <div key={p.id} className="db-line">
              <button className="db-grow" onClick={() => property(p)}>
                <Glyph p={p} />
                <span className="truncate">{p.name}</span>
              </button>
              {!!i && (
                <>
                  <Reorder
                    i={i - 1}
                    n={list.length - 1}
                    move={(j) =>
                      setView({
                        propertyOrder: moved(
                          list.map((x) => x.id),
                          i,
                          j + 1
                        ),
                      })
                    }
                  />
                  <button
                    title={dt(off ? "show" : "hide")}
                    onClick={() => setView({ hidden: off ? hidden.filter((x) => x !== p.id) : [...hidden, p.id] })}
                  >
                    {off ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <button className="db-action" onClick={() => property()}>
        <Plus size={16} />
        {dt("addProperty")}
      </button>
    </>
  );
}
export function LayoutOptions() {
  const { view, setView, db } = useDb();
  const dateProps = db.properties.filter((x) => x.type === "date");
  const start = view.dateId ?? dateProps[0]?.id;
  if (view.layout === "calendar" || view.layout === "timeline")
    return (
      <>
        <label>
          {dt("date")}
          <PropertyChoice
            name={dt("date")}
            value={start}
            options={dateProps}
            change={(dateId) => setView({ dateId, endDateId: dateId === view.endDateId ? undefined : view.endDateId })}
          />
        </label>
        {view.layout === "timeline" && (
          <>
            <label>
              {dt("end")}
              <PropertyChoice
                nullable
                name={dt("end")}
                value={view.endDateId}
                options={dateProps.filter((x) => x.id !== start)}
                change={(endDateId) => setView({ endDateId })}
              />
            </label>
            <label>
              <input type="checkbox" checked={view.rail !== false} onChange={(e) => setView({ rail: e.target.checked })} />
              {dt("rail")}
            </label>
          </>
        )}
      </>
    );
  if (view.layout === "board" || view.layout === "gallery")
    return (
      <>
        <label>
          {dt("preview")}
          <Choice
            name={dt("preview")}
            value={view.preview ?? "none"}
            options={["none", "cover", "content", "files"] as const}
            change={(preview) => setView({ preview })}
          />
        </label>
        <label>
          {dt("size")}
          <Choice
            name={dt("size")}
            value={view.size ?? "medium"}
            options={["small", "medium", "large"] as const}
            change={(size) => setView({ size })}
          />
        </label>
        <label>
          {dt("fit")}
          <Choice
            name={dt("fit")}
            value={view.fit ?? "cover"}
            options={["cover", "contain"] as const}
            change={(fit) => setView({ fit })}
          />
        </label>
      </>
    );
  return (
    <label>
      <input type="checkbox" checked={!!view.wrap} onChange={(e) => setView({ wrap: e.target.checked })} />
      {dt("wrap")}
    </label>
  );
}

type Leaf = Exclude<DatabaseFilter, FilterGroup>;

function checklistRule(p: DatabaseProperty, rule: DatabaseFilter): Leaf[] | null {
  if (!p.options && p.type !== "relation") return null;
  const rules = "rules" in rule ? rule.rules : [rule];
  if (!rules.length || ("rules" in rule && rule.op !== "or")) return null;
  return rules.every((r): r is Leaf =>
    "propertyId" in r && r.propertyId === p.id && (r.operator === "is" || r.operator === "contains") && !Array.isArray(r.value)
  ) ? rules : null;
}

function Checklist({ p, rules, change }: {
  p: DatabaseProperty; rules: Leaf[]; change: (rule?: DatabaseFilter) => void;
}) {
  const { target } = useDb();
  const [query, search] = useState("");
  const selected = new Set(rules.map(r => r.value));
  selected.delete(undefined);
  function toggle(ids: string[], checked: boolean) {
    const next = new Set(selected);
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    const choices = [...next].map(value => ({ ...ruleFor(p), value }));
    change(choices.length > 1 ? { op: "or", rules: choices } : choices[0]);
  }
  const relation = p.type === "relation" && target(p);
  const options = p.options ?? (relation ? relation.rows.filter(r => !r.archived).map(r =>
    ({ id: r.id, name: rowTitle(relation, r) || dt("untitled"), group: undefined, color: "grey" })
  ) : []);
  const shown = options.filter(o => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = p.type === "status" ? ["todo", "in_progress", "complete"] : [null];
  return (
    <div className="db-checklist">
      {options.length > 10 && <input placeholder={dt("search")} value={query} onChange={e => search(e.target.value)} />}
      {groups.map(group => {
        const list = group ? shown.filter(o => (o.group ?? "todo") === group) : shown;
        if (!list.length) return null;
        const n = list.filter(o => selected.has(o.id)).length;
        return (
          <div key={group ?? p.id}>
            {group && <label className="db-check-group" data-group={group}>
              <input type="checkbox" checked={n === list.length} ref={el => { if (el) el.indeterminate = n > 0 && n < list.length; }}
                onChange={e => toggle(list.map(o => o.id), e.target.checked)} />
              {dt(group)}
            </label>}
            {list.map(o => (
              <label key={o.id}>
                <input type="checkbox" checked={selected.has(o.id)} onChange={e => toggle([o.id], e.target.checked)} />
                {p.options ? <Pill option={o} /> : <span className="truncate">{o.name}</span>}
              </label>
            ))}
          </div>
        );
      })}
      {!shown.length && <span className="db-muted">{dt("noResults")}</span>}
      <hr className="db-sep" />
      <button className="db-action" onClick={() => change()}>{dt("clearSelection")}</button>
    </div>
  );
}

function FilterPill({ rule, open, toggle, change, pending }: {
  pending: boolean;
  rule: DatabaseFilter; open: boolean; toggle: (on: boolean) => void; change: (r?: DatabaseFilter) => void;
}) {
  const { db, target } = useDb();
  const first = "rules" in rule ? rule.rules[0] : rule;
  const p = first && "propertyId" in first && db.properties.find(x => x.id === first.propertyId);
  const list = p && checklistRule(p, rule);
  if (!p || !first || "rules" in first || ("rules" in rule && !list)) {
    return <Pop label={dt("group")} classes="db-filter-pill" wide
      body={<Rules group={groupFilter(rule)} change={change} />}>{dt("group")} · {countRules(rule)}<ChevronDown size={13} /></Pop>;
  }
  const relation = p.type === "relation" && target(p);
  const describe = (value: Leaf["value"]) => {
    const row = relation && relation.rows.find(r => r.id === value);
    if (row && relation) return rowTitle(relation, row) || dt("untitled");
    return p.options?.find(o => o.id === value)?.name ?? String(value ?? "");
  };
  const op = first.operator;
  const value = op === "is_within" ? dt(String(first.value ?? "today")) :
    Array.isArray(first.value) ? first.value.map(describe).join(", ") : describe(first.value);
  const summary = pending ? "" : list ? list.map(r => describe(r.value)).join(", ") :
    noValue.includes(op) ? dt(op) : op === "is" || op === "=" ? value : [dt(op), value].filter(Boolean).join(" ");
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <button className="db-filter-pill" data-on={!!summary}>
          <Glyph p={p} />
          <span className="truncate">{p.name}{summary && ": " + summary}</span>
          <ChevronDown size={13} />
        </button>
      </PopoverTrigger>
      <ToolPopover align="start" className="db-ui db-pop db-quick" collisionPadding={10} onKeyDown={e => e.stopPropagation()}>
        <div className="db-line">
          <span className="db-grow truncate">{p.name}</span>
          <button title={dt("remove")} onClick={() => change()}><X size={15} /></button>
        </div>
        {list ? <Checklist p={p} rules={list} change={change} /> :
          p.type === "checkbox" ? (["is_checked", "is_unchecked"].map(operator =>
            <button key={operator} aria-pressed={!pending && first.operator === operator}
              onClick={() => change({ ...first, operator, value: operator === "is_checked" })}>{dt(operator)}</button>
          )) : <Rule quick rule={first} change={change} />}
      </ToolPopover>
    </Popover>
  );
}

export function FilterBar({ requested, handled }: { requested?: string; handled: () => void }) {
  const { db, view, setView } = useDb();
  const group = groupFilter(view.filter);
  const rules = group.rules;
  const [pending, setPending] = useState<Leaf>();
  const [at, select] = useState(-1);
  const choose = (p: DatabaseProperty) => {
    const index = rules.findIndex(r => ("propertyId" in r && r.propertyId === p.id) || !!checklistRule(p, r));
    setPending(index < 0 ? ruleFor(p) : undefined);
    select(index < 0 ? rules.length : index);
  };
  useEffect(() => {
    if (!requested) return;
    const p = db.properties.find(x => x.id === requested);
    if (p) choose(p);
    handled();
  }, [requested]);
  const clear = () => { setPending(undefined); select(-1); };
  const save = (filter: FilterGroup) => setView({ filter: filter.rules.length ? filter : undefined });
  const entries = pending && db.properties.some(p => p.id === pending.propertyId) ? [...rules, pending] : rules;
  return (
    <div className="db-filters">
      {entries.map((rule, index) => (
        <FilterPill key={index} rule={rule} pending={rule === pending} open={at === index}
          toggle={on => { if (on) select(index); else if (at === index) clear(); }}
          change={next => {
            const updated = rules.slice();
            if (next) updated[index] = next;
            else { updated.splice(index, 1); select(-1); }
            setPending(undefined);
            if (next || rule !== pending) save({ ...group, rules: updated });
          }} />
      ))}
      <Pop label={dt("filter")} body={close => db.properties.map(p =>
        <button key={p.id} onClick={() => { close(); choose(p); }}><Glyph p={p} />{p.name}</button>
      )}><Plus size={14} />{dt("filter")}</Pop>
      <Pop label={dt("advancedFilter")} wide body={<Rules group={group} change={save} />}>
        {dt("advancedFilter")}{countRules(group) > 0 && " · " + dt(group.op)}
      </Pop>
      <button className="db-reset" onClick={() => { clear(); setView({ filter: undefined }); }}>{dt("reset")}</button>
    </div>
  );
}

export function Tools({ filterOpen, setFilterOpen }: { filterOpen: boolean; setFilterOpen: (v: boolean) => void }) {
  const { view, readonly } = useDb();
  if (readonly) return null;
  return (
    <>
      <button title={dt("filter")} aria-label={dt("filter")} aria-expanded={filterOpen}
        data-active={!!countRules(groupFilter(view.filter))} onClick={() => setFilterOpen(!filterOpen)}>
        <ListFilter size={17} />
      </button>
      <Pop label={dt("sort")} classes={view.sorts?.length ? "is-sorted" : ""} wide align="end" body={<Sorts />}>
        <ArrowUpDown size={16} />
      </Pop>
    </>
  );
}

export function Settings() {
  const { view, readonly } = useDb();
  if (readonly) return null;
  return (
    <Pop label={dt("viewSettings")} align="end" body={<>
      <LayoutOptions />
      {["table", "list", "board"].includes(view.layout) && <Grouping />}
      {view.layout === "board" && <><Grouping sub /><ColumnCalculation /></>}
      <div className="db-label">{dt("properties")}</div>
      <Properties />
    </>}>
      <SlidersHorizontal size={16} />
    </Pop>
  );
}
