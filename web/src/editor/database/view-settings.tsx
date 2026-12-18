import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Pill } from "./cell";
import { CustomizeLayoutPanel } from "./row-peek";
import {
  AlertCircle,
  Archive,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FileText,
  GitBranch,
  GripVertical,
  LayoutGrid,
  Layers,
  ListFilter,
  ListTree,
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  PanelRight,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { ToolPopover } from "@/components/ui/workspace";
import { t } from "@/lib/i18n";
import {
  AGGREGATIONS,
  LAYOUTS,
  RELATIVE_DATES,
  TIMELINE_ZOOMS,
  databaseId,
  isComputed,
  purgeDeletedProperty,
  restoreProperty,
  rowTitle,
  type ActionPropValue,
  type AutomationTrigger,
  type ConditionalColorRule,
  type DatabaseActionStep,
  type DatabaseAutomation,
  type DatabaseFilter,
  type DatabaseLayout,
  type DependenciesConfig,
  type PropertyType,
} from "../../../../src/core/database.ts";
import {
  disableDependencies,
  disableSubitems,
  enableDependencies,
  enableSubitems,
} from "../../../../src/core/database-structure.ts";
import {
  Choice,
  colors,
  defaultActionPropValue,
  dt,
  fieldOrder,
  Glyph,
  groupName,
  label,
  layouts,
  MenuSelect,
  moved,
  personLabel,
  Pop,
  PropertyChoice,
  Reorder,
  tone,
  useDb,
  type DatabaseGrouping,
  type DatabaseProperty,
  type DatabaseView,
} from "./shared";

function copy(key: string, fallback: string, params?: Record<string, string | number>): string {
  const full = "notes.database." + key;
  const out = t(full, params);
  return out === full ? fallback : out;
}

const numericOps = ["=", "!=", ">", ">=", "<", "<="] as const;
const dateOps = ["is", "is_not", "before", "after", "on_or_before", "on_or_after", "is_within", "is_relative_to_today"] as const;
const textOps = ["contains", "does_not_contain", "is", "is_not", "starts_with", "ends_with"] as const;
const noValueOps = new Set(["is_empty", "is_not_empty", "is_checked", "is_unchecked"]);
const dated = (p: DatabaseProperty) => p.type === "date" || p.type === "created_time" || p.type === "last_edited_time";
const isPersonProp = (p: DatabaseProperty) => p.type === "person" || p.type === "created_by" || p.type === "last_edited_by";

function operators(p: DatabaseProperty): string[] {
  const preferred: readonly string[] =
    p.type === "number"
      ? numericOps
      : p.type === "checkbox"
        ? ["is_checked", "is_unchecked"]
        : dated(p)
          ? dateOps
          : p.type === "status"
            ? ["is", "is_not", "group_is", "group_is_not"]
            : p.type === "verification"
              ? ["is", "is_not"]
              : isPersonProp(p)
                ? ["contains", "does_not_contain", "is", "is_not"]
                : p.options || p.type === "relation"
                  ? ["is", "is_not", "contains", "does_not_contain"]
                  : p.type === "formula" || p.type === "rollup"
                    ? [...textOps, ...numericOps, ...dateOps.slice(2), "is_checked", "is_unchecked"]
                    : textOps;
  return [...preferred, "is_empty", "is_not_empty"];
}

type FilterGroup = Extract<DatabaseFilter, { rules: unknown }>;
type Leaf = Exclude<DatabaseFilter, FilterGroup>;

export const groupFilter = (filter?: DatabaseFilter): FilterGroup =>
  filter && "rules" in filter ? filter : { op: "and", rules: filter ? [filter] : [] };

export const ruleFor = (p: DatabaseProperty): Leaf => ({ propertyId: p.id, operator: operators(p)[0] });

export const countRules = (f: DatabaseFilter): number =>
  "rules" in f ? f.rules.reduce((n, x) => n + countRules(x), 0) : 1;

export const boardTypes: PropertyType[] = [
  "select",
  "status",
  "multi_select",
  "checkbox",
  "relation",
  "person",
  "verification",
  "created_by",
  "last_edited_by",
];

const STATUS_GROUPS = ["todo", "in_progress", "complete"] as const;
const VERIFICATION_STATES = ["verified", "expired", "unverified"] as const;
const RELATIVE_DIRECTIONS = ["past", "this", "next"] as const;
const RELATIVE_UNITS = ["day", "week", "month", "year"] as const;

function parseRelativeInput(raw: string): { direction: "past" | "this" | "next"; count: number; unit: "day" | "week" | "month" | "year" } {
  const m = /^(past|this|next):(\d+):(day|week|month|year)$/i.exec(raw.trim());
  if (m) {
    return {
      direction: m[1].toLowerCase() as "past" | "this" | "next",
      count: Math.max(1, Number(m[2]) || 1),
      unit: m[3].toLowerCase() as "day" | "week" | "month" | "year",
    };
  }
  return { direction: "this", count: 1, unit: "week" };
}

function formatRelativeLabel(raw: string): string {
  const p = parseRelativeInput(raw);
  const dirLabel = copy("rel." + p.direction, p.direction === "this" ? "This" : p.direction === "past" ? "Past" : "Next");
  if (p.direction === "this") return `${dirLabel} ${dt(p.unit)}`;
  return `${dirLabel} ${p.count} ${dt(p.unit)}`;
}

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

function Rule({ rule, change, quick = false }: { quick?: boolean; rule: Leaf; change: (f: DatabaseFilter) => void }) {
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

function Rules({ group, change, depth = 0 }: { group: FilterGroup; change: (g: FilterGroup) => void; depth?: number }) {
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

export function Sorts() {
  const { db, title, view, setView } = useDb();
  const sortable = db.properties.filter((p) => p.type !== "button");
  const list = view.sorts ?? [];
  const set = (sorts: DatabaseView["sorts"]) => setView({ sorts });
  return (
    <>
      {list.map((s, i) => (
        <div key={`${s.propertyId}-${i}`} className="db-line db-sort">
          <PropertyChoice
            name={dt("property")}
            options={sortable}
            value={s.propertyId}
            change={(propertyId) => set(list.map((x, idx) => (idx === i ? { ...s, propertyId } : x)))}
          />
          <Choice
            name={dt("direction")}
            options={["asc", "desc"] as const}
            value={s.direction}
            change={(direction) => set(list.map((x, idx) => (idx === i ? { ...s, direction } : x)))}
          />
          <Reorder i={i} n={list.length} move={(j) => set(moved(list, i, j))} />
          <button type="button" title={dt("remove")} onClick={() => set(list.filter((_, idx) => idx !== i))}>
            <X size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="db-action"
        onClick={() =>
          set([
            ...list,
            {
              propertyId: sortable.find((p) => !list.some((x) => x.propertyId === p.id))?.id ?? title.id,
              direction: "asc",
            },
          ])
        }
      >
        <Plus size={15} />
        {dt("addSort")}
      </button>
    </>
  );
}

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
          options={db.properties.filter((p) => p.type !== "button")}
          change={(key) => setView({ calculations: key ? { [key]: "count_values" } : undefined })}
        />
      </label>
      {id && (
        <Choice
          name={dt("calculate")}
          options={AGGREGATIONS.filter((x) => x !== "show_original" && x !== "show_unique")}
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
      p.type !== "button" &&
      (boardTypes.includes(p.type) ||
        (!board && ["date", "created_time", "last_edited_time", "text", "number", "title", "formula", "rollup"].includes(p.type))) &&
      (!sub || p.id !== view.group?.propertyId),
  );
  const set = (patch?: Partial<DatabaseGrouping>) => {
    if (!patch) {
      setView({ [field]: undefined });
      return;
    }
    if (!group) return;
    const next: DatabaseGrouping = { ...group, ...patch };
    if (next.rangeStart !== undefined && next.rangeEnd !== undefined && next.rangeStart > next.rangeEnd) {
      next.rangeEnd = next.rangeStart;
    }
    setView({ [field]: next });
  };
  const prop = options.find((p) => p.id === group?.propertyId);
  const groups = sub ? result.groups.flatMap((g) => g.groups) : result.groups;
  const keys = [...new Map(groups.map((g) => [g.key, { name: groupName(prop, g, group?.interval), collapsed: g.collapsed, hidden: g.hidden }]))];
  const hiddenIds = group?.hidden ?? [];
  const collapsedIds = group?.collapsed ?? [];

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
      {sub && !view.group && (
        <p className="db-muted text-[12px]">{copy("chooseGroupFirst", "Select a primary group before adding a sub-group.")}</p>
      )}
      {group && (
        <>
          {prop?.type === "status" && (
            <label>
              {copy("groupBy", "Group by")}
              <MenuSelect
                name={copy("groupBy", "Group by")}
                value={group.statusBy ?? "option"}
                options={[
                  { value: "option", label: copy("option", "Option") },
                  { value: "group", label: dt("group") },
                ]}
                change={(statusBy) => set({ statusBy: statusBy as "option" | "group", manual: undefined })}
              />
            </label>
          )}
          {prop && dated(prop) && (
            <label>
              {dt("interval")}
              <Choice
                name={dt("interval")}
                value={group.interval ?? "day"}
                options={["day", "week", "month", "year", "relative"] as const}
                change={(interval) => set({ interval })}
              />
            </label>
          )}
          {prop?.type === "number" && (
            <>
              <label>
                {copy("rangeStart", "Range start")}
                <input
                  type="number"
                  placeholder={copy("auto", "Auto")}
                  value={group.rangeStart ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === "" ? undefined : Number(raw);
                    set({ rangeStart: num !== undefined && Number.isFinite(num) ? num : undefined });
                  }}
                />
              </label>
              <label>
                {copy("rangeEnd", "Range end")}
                <input
                  type="number"
                  placeholder={copy("auto", "Auto")}
                  value={group.rangeEnd ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === "" ? undefined : Number(raw);
                    set({ rangeEnd: num !== undefined && Number.isFinite(num) ? num : undefined });
                  }}
                />
              </label>
              <label>
                {dt("bucket")}
                <input
                  type="number"
                  min={1}
                  value={group.bucket ?? 10}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n > 0) set({ bucket: n });
                  }}
                />
              </label>
            </>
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
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{dt("hideEmpty")}</span>
            <Switch size="sm" checked={!!group.hideEmpty} onCheckedChange={(hideEmpty) => set({ hideEmpty })} />
          </div>
          {keys.length > 0 && (
            <>
              <div className="db-label">{copy("groups", "Groups")}</div>
              <div className="db-options">
                {keys.map(([key, info], i) => {
                  const isHidden = hiddenIds.includes(key);
                  const isCollapsed = collapsedIds.includes(key);
                  return (
                    <div className="db-line" key={key || "__empty__"}>
                      <span className="db-grow truncate text-[13px]">{info.name}</span>
                      {(!group.order || group.order === "manual") && (
                        <Reorder
                          i={i}
                          n={keys.length}
                          move={(j) =>
                            set({
                              manual: moved(
                                keys.map((x) => x[0]),
                                i,
                                j,
                              ),
                            })
                          }
                        />
                      )}
                      <button
                        type="button"
                        title={isCollapsed ? copy("expandGroup", "Expand group") : copy("collapseGroup", "Collapse group")}
                        onClick={() =>
                          set({
                            collapsed: isCollapsed ? collapsedIds.filter((x) => x !== key) : [...collapsedIds, key],
                          })
                        }
                      >
                        <ChevronDown size={14} className={isCollapsed ? "-rotate-90" : ""} />
                      </button>
                      <button
                        type="button"
                        title={dt(isHidden ? "show" : "hide")}
                        onClick={() =>
                          set({
                            hidden: isHidden ? hiddenIds.filter((x) => x !== key) : [...hiddenIds, key],
                          })
                        }
                      >
                        {isHidden ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      {board && !sub && (
        <>
          <hr className="db-sep" />
          <ColumnCalculation />
        </>
      )}
    </>
  );
}

export function Properties({ onPick }: { onPick?: () => void } = {}) {
  const { view, db, setView, property, update } = useDb();
  const [query, setQuery] = useState("");
  const list = fieldOrder(db, view);
  const hidden = view.hidden ?? [];
  const allowHideTitle = view.layout === "gallery";
  const q = query.trim().toLowerCase();
  const filtered = q ? list.filter((p) => p.name.toLowerCase().includes(q) || dt(p.type).toLowerCase().includes(q)) : list;
  const deleted = db.deletedProperties ?? [];

  const moveProp = (fromId: string, toId: string) => {
    const ids = list.map((x) => x.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 1 || to < 1 || from === to) return;
    setView({ propertyOrder: moved(ids, from, to) });
  };

  return (
    <>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={dt("search")}
        aria-label={dt("search")}
      />
      <div className="db-options">
        {filtered.map((p) => {
          const idx = list.indexOf(p);
          const off = hidden.includes(p.id);
          const canHide = p.type !== "title" || allowHideTitle;
          const canMove = idx > 0 && !q;
          return (
            <div
              key={p.id}
              className="db-line"
              onDragOver={(e) => {
                if (canMove && e.dataTransfer.types.includes("application/x-db-prop")) e.preventDefault();
              }}
              onDrop={(e) => {
                if (!canMove) return;
                const fromId = e.dataTransfer.getData("application/x-db-prop");
                if (fromId) {
                  e.preventDefault();
                  moveProp(fromId, p.id);
                }
              }}
            >
              {canMove ? (
                <span
                  className="db-grip"
                  draggable
                  aria-label={dt("order")}
                  onDragStart={(e) => e.dataTransfer.setData("application/x-db-prop", p.id)}
                >
                  <GripVertical size={14} />
                </span>
              ) : (
                <span className="db-grip" />
              )}
              <button
                type="button"
                className="db-grow"
                onClick={() => {
                  property(p);
                  onPick?.();
                }}
              >
                <Glyph p={p} />
                <span className="truncate">{p.name}</span>
              </button>
              {canMove && (
                <Reorder
                  i={idx - 1}
                  n={list.length - 1}
                  move={(j) =>
                    setView({
                      propertyOrder: moved(
                        list.map((x) => x.id),
                        idx,
                        j + 1,
                      ),
                    })
                  }
                />
              )}
              {canHide && (
                <button
                  type="button"
                  title={dt(off ? "show" : "hide")}
                  onClick={() => setView({ hidden: off ? hidden.filter((x) => x !== p.id) : [...hidden, p.id] })}
                >
                  {off ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              )}
            </div>
          );
        })}
        {!filtered.length && <span className="db-muted px-2 py-1 text-[12.5px]">{dt("noResults")}</span>}
      </div>
      <button
        type="button"
        className="db-action"
        onClick={() => {
          property();
          onPick?.();
        }}
      >
        <Plus size={16} />
        {dt("addProperty")}
      </button>
      {deleted.length > 0 && (
        <>
          <hr className="db-sep" />
          <details>
            <summary className="text-[13px]">
              <Trash2 size={14} />
              <span>
                {copy("deletedProperties", "Deleted properties")} ({deleted.length})
              </span>
            </summary>
            <div className="db-options mt-1">
              {deleted.map((entry) => (
                <div key={entry.property.id} className="db-line px-1">
                  <Glyph p={entry.property} />
                  <span className="db-grow truncate text-[13px]">{entry.property.name}</span>
                  <button
                    type="button"
                    title={dt("restore")}
                    onClick={() => update((d) => restoreProperty(d, entry.property.id))}
                  >
                    <RotateCcw size={14} />
                  </button>
                  <button
                    type="button"
                    className="db-danger"
                    title={copy("permanentlyDelete", "Permanently delete")}
                    onClick={() => {
                      if (window.confirm(copy("purgePropertyConfirm", "Permanently delete this property? This cannot be undone."))) {
                        update((d) => purgeDeletedProperty(d, entry.property.id));
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </>
  );
}

export function LayoutPickerGrid({
  active,
  embedded = false,
  onPick,
}: {
  active?: DatabaseLayout;
  embedded?: boolean;
  onPick: (layout: DatabaseLayout) => void;
}) {
  return (
    <div className="db-layout-grid">
      {LAYOUTS.map((layout) => {
        const Icon = layouts[layout];
        const disabled = embedded && layout === "form";
        const tip = disabled
          ? copy("formUnavailableLinked", "Form views are only available on the source database")
          : dt(layout);
        return (
          <button
            key={layout}
            type="button"
            disabled={disabled}
            title={tip}
            aria-pressed={active === layout}
            data-active={active === layout || undefined}
            className="db-layout-tile"
            onClick={() => onPick(layout)}
          >
            <Icon size={17} />
            <span className="truncate max-w-full">{dt(layout)}</span>
          </button>
        );
      })}
    </div>
  );
}

function OpenPagesInControl() {
  const { view, peekMode, setPeekMode } = useDb();
  return (
    <label>
      {copy("openPagesIn", "Open pages in")}
      <MenuSelect
        name={copy("openPagesIn", "Open pages in")}
        value={view.openPagesIn ?? peekMode}
        options={[
          { value: "side", label: dt("side") },
          { value: "center", label: dt("center") },
          { value: "full", label: dt("full") },
        ]}
        change={(m) => setPeekMode(m as "side" | "center" | "full")}
      />
    </label>
  );
}

export function LayoutOptions({ onOpenRoute }: { onOpenRoute?: (r: SettingsRoute) => void } = {}) {
  const { view, setView, db } = useDb();
  const dateProps = db.properties.filter(dated);
  const start = view.dateId ?? dateProps[0]?.id;

  if (view.layout === "table") {
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showVerticalLines", "Show vertical lines")}</span>
          <Switch
            size="sm"
            checked={view.showVerticalLines !== false}
            onCheckedChange={(showVerticalLines) => setView({ showVerticalLines })}
          />
        </div>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("wrapAllColumns", "Wrap all columns")}</span>
          <Switch size="sm" checked={!!view.wrap} onCheckedChange={(wrap) => setView({ wrap })} />
        </div>
        <label>
          {copy("freezeUpToColumn", "Freeze up to column")}
          <MenuSelect
            name={copy("freezeUpToColumn", "Freeze up to column")}
            value={String(view.frozenColumns ?? 1)}
            options={[
              { value: "0", label: dt("none") },
              { value: "1", label: "1" },
              { value: "2", label: "2" },
              { value: "3", label: "3" },
            ]}
            change={(v) => setView({ frozenColumns: Number(v) })}
          />
        </label>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "board" || view.layout === "gallery") {
    const groupProp = db.properties.find((p) => p.id === view.group?.propertyId);
    const subProp = db.properties.find((p) => p.id === view.subgroup?.propertyId);
    return (
      <>
        {view.layout === "board" && onOpenRoute && (
          <>
            <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("group")}>
              <span>{copy("groupBy", "Group by")}</span>
              <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
                {groupProp?.name ?? dt("none")}
                <ChevronRight size={14} />
              </span>
            </button>
            <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("subgroup")}>
              <span>{copy("subgroup", "Sub-group")}</span>
              <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
                {subProp?.name ?? dt("none")}
                <ChevronRight size={14} />
              </span>
            </button>
          </>
        )}
        {view.layout === "board" && (
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{copy("colorColumns", "Color columns")}</span>
            <Switch size="sm" checked={!!view.colorColumns} onCheckedChange={(colorColumns) => setView({ colorColumns })} />
          </div>
        )}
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
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("fitImage", "Fit image")}</span>
          <Switch
            size="sm"
            checked={view.fit === "contain"}
            onCheckedChange={(fit) => setView({ fit: fit ? "contain" : "cover" })}
          />
        </div>
        <label>
          {copy("cardLayout", "Card layout")}
          <MenuSelect
            name={copy("cardLayout", "Card layout")}
            value={view.cardLayout ?? "list"}
            options={[
              { value: "list", label: dt("list") },
              { value: "compact", label: copy("compact", "Compact") },
            ]}
            change={(cardLayout) => setView({ cardLayout: cardLayout as "list" | "compact" })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showPropertyNames", "Show property names")}</span>
          <Switch
            size="sm"
            checked={!!view.showPropertyNames}
            onCheckedChange={(showPropertyNames) => setView({ showPropertyNames })}
          />
        </div>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "list") {
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showPropertyNames", "Show property names")}</span>
          <Switch
            size="sm"
            checked={view.showPropertyNames !== false}
            onCheckedChange={(showPropertyNames) => setView({ showPropertyNames })}
          />
        </div>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "calendar") {
    return (
      <>
        <label>
          {copy("showCalendarBy", "Show calendar by")}
          <PropertyChoice
            name={copy("showCalendarBy", "Show calendar by")}
            value={start}
            options={dateProps}
            change={(dateId) => setView({ dateId })}
          />
        </label>
        <label>
          {copy("showAs", "Show as")}
          <MenuSelect
            name={copy("showAs", "Show as")}
            value={view.calendar ?? "month"}
            options={[
              { value: "month", label: dt("month") },
              { value: "week", label: dt("week") },
            ]}
            change={(calendar) => setView({ calendar: calendar as "month" | "week" })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showWeekends", "Show weekends")}</span>
          <Switch
            size="sm"
            checked={view.showWeekends !== false}
            onCheckedChange={(showWeekends) => setView({ showWeekends })}
          />
        </div>
        <label>
          {copy("startWeekOn", "Start week on")}
          <MenuSelect
            name={copy("startWeekOn", "Start week on")}
            value={String(view.startDayOfWeek ?? 1)}
            options={[
              { value: "0", label: copy("sunday", "Sunday") },
              { value: "1", label: copy("monday", "Monday") },
            ]}
            change={(v) => setView({ startDayOfWeek: Number(v) === 0 ? 0 : 1 })}
          />
        </label>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "timeline") {
    return (
      <>
        <label>
          {copy("timelineBy", "Timeline by")}
          <PropertyChoice
            name={copy("timelineBy", "Timeline by")}
            value={start}
            options={dateProps}
            change={(dateId) => setView({ dateId, endDateId: dateId === view.endDateId ? undefined : view.endDateId })}
          />
        </label>
        <label>
          {dt("end")}
          <PropertyChoice
            nullable
            name={dt("end")}
            value={view.endDateId}
            options={dateProps.filter((x) => x.id !== start)}
            change={(endDateId) => setView({ endDateId: endDateId || undefined })}
          />
        </label>
        <label>
          {copy("zoom", "Zoom")}
          <MenuSelect
            name={copy("zoom", "Zoom")}
            value={view.zoom ?? "week"}
            options={TIMELINE_ZOOMS.map((z) => ({
              value: z,
              label: z === "bi_week" ? copy("biWeek", "Bi-week") : z === "5_years" ? copy("fiveYears", "5 years") : dt(z),
            }))}
            change={(zoom) => setView({ zoom: zoom as DatabaseView["zoom"] })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{dt("rail")}</span>
          <Switch size="sm" checked={view.rail !== false} onCheckedChange={(rail) => setView({ rail })} />
        </div>
        {onOpenRoute && (
          <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("dependencies")}>
            <span>{copy("dependencies", "Dependencies")}</span>
            <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
              {db.dependencies?.enabled ? copy("on", "On") : copy("off", "Off")}
              <ChevronRight size={14} />
            </span>
          </button>
        )}
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "chart") {
    const chart = view.chart ?? { type: "column" as const, yAggregation: "count_all" as const };
    const patchChart = (patch: Partial<NonNullable<DatabaseView["chart"]>>) => setView({ chart: { ...chart, ...patch } });
    return (
      <>
        <label>
          {copy("chartType", "Chart type")}
          <MenuSelect
            name={copy("chartType", "Chart type")}
            value={chart.type}
            options={[
              { value: "column", label: copy("column", "Column") },
              { value: "bar", label: dt("bar") },
              { value: "line", label: copy("line", "Line") },
              { value: "donut", label: copy("donut", "Donut") },
              { value: "number", label: dt("number") },
            ]}
            change={(type) => patchChart({ type: type as NonNullable<DatabaseView["chart"]>["type"] })}
          />
        </label>
        <label>
          {copy("height", "Height")}
          <MenuSelect
            name={copy("height", "Height")}
            value={chart.height ?? "medium"}
            options={[
              { value: "small", label: dt("small") },
              { value: "medium", label: dt("medium") },
              { value: "large", label: dt("large") },
              { value: "extra_large", label: copy("extraLarge", "Extra large") },
            ]}
            change={(height) => patchChart({ height: height as NonNullable<DatabaseView["chart"]>["height"] })}
          />
        </label>
        <label>
          {copy("legend", "Legend")}
          <MenuSelect
            name={copy("legend", "Legend")}
            value={chart.legendPosition ?? "bottom"}
            options={[
              { value: "off", label: copy("off", "Off") },
              { value: "bottom", label: copy("bottom", "Bottom") },
              { value: "side", label: copy("sideLabel", "Side") },
            ]}
            change={(legendPosition) => patchChart({ legendPosition: legendPosition as NonNullable<DatabaseView["chart"]>["legendPosition"] })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showDataLabels", "Show data labels")}</span>
          <Switch size="sm" checked={!!chart.showDataLabels} onCheckedChange={(showDataLabels) => patchChart({ showDataLabels })} />
        </div>
      </>
    );
  }

  if (view.layout === "form") {
    const form = view.form ?? { questions: [] };
    const patchForm = (patch: Partial<NonNullable<DatabaseView["form"]>>) => setView({ form: { ...form, ...patch } });
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("acceptResponses", "Accept responses")}</span>
          <Switch size="sm" checked={!form.closed} onCheckedChange={(open) => patchForm({ closed: !open })} />
        </div>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("anonymousResponses", "Anonymous responses")}</span>
          <Switch size="sm" checked={!!form.anonymous} onCheckedChange={(anonymous) => patchForm({ anonymous })} />
        </div>
      </>
    );
  }

  // Feed
  const feed = view.feed ?? {};
  const patchFeed = (patch: Partial<NonNullable<DatabaseView["feed"]>>) => setView({ feed: { ...feed, ...patch } });
  return (
    <>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showCover", "Show cover")}</span>
        <Switch size="sm" checked={feed.showCover !== false} onCheckedChange={(showCover) => patchFeed({ showCover })} />
      </div>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showComposer", "Show composer")}</span>
        <Switch size="sm" checked={feed.showComposer !== false} onCheckedChange={(showComposer) => patchFeed({ showComposer })} />
      </div>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showAuthor", "Show author")}</span>
        <Switch size="sm" checked={feed.showAuthor !== false} onCheckedChange={(showAuthor) => patchFeed({ showAuthor })} />
      </div>
      <label>
        {copy("excerptLines", "Excerpt lines")}
        <MenuSelect
          name={copy("excerptLines", "Excerpt lines")}
          value={String(feed.excerptLines ?? 3)}
          options={[
            { value: "0", label: copy("hidden", "Hidden") },
            { value: "2", label: "2" },
            { value: "3", label: "3" },
            { value: "5", label: "5" },
            { value: "8", label: "8" },
          ]}
          change={(v) => patchFeed({ excerptLines: Number(v) })}
        />
      </label>
      <OpenPagesInControl />
    </>
  );
}

// ---------------------------------------------------------------- Conditional Color Subview

function ConditionalColorsPanel() {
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

// ---------------------------------------------------------------- Sub-items & Dependencies Subviews

function SubitemsPanel() {
  const { db, view, setView, update } = useDb();
  const enabled = !!db.subitems?.enabled;
  const subtasks = view.subtasks ?? { mode: "nested" as const, filterScope: "parents_and_subitems" as const };
  return (
    <div className="flex flex-col gap-2">
      <div className="db-line justify-between py-1">
        <span className="font-medium text-[13.5px]">{copy("enableSubitems", "Enable sub-items")}</span>
        <Switch
          size="sm"
          checked={enabled}
          onCheckedChange={(on) => update((d) => (on ? enableSubitems(d) : disableSubitems(d)))}
        />
      </div>
      <p className="db-muted text-[12px]">
        {copy("subitemsHint", "Organize rows into nested parent and child hierarchies.")}
      </p>
      {enabled && (
        <>
          <label>
            {dt("display")}
            <MenuSelect
              name={dt("display")}
              value={subtasks.mode}
              options={[
                { value: "nested", label: copy("nested", "Nested") },
                { value: "flattened", label: copy("flattened", "Flattened") },
                { value: "hidden", label: copy("hidden", "Hidden") },
                { value: "disabled", label: copy("disabled", "Disabled") },
              ]}
              change={(mode) =>
                setView({
                  subtasks: {
                    ...subtasks,
                    mode: mode as NonNullable<DatabaseView["subtasks"]>["mode"],
                  },
                })
              }
            />
          </label>
          <label>
            {copy("filterScope", "Filter scope")}
            <MenuSelect
              name={copy("filterScope", "Filter scope")}
              value={subtasks.filterScope ?? "parents_and_subitems"}
              options={[
                { value: "parents_only", label: copy("parentsOnly", "Parents only") },
                { value: "parents_and_subitems", label: copy("parentsAndSubitems", "Parents & sub-items") },
                { value: "subitems_only", label: copy("subitemsOnly", "Sub-items only") },
              ]}
              change={(filterScope) =>
                setView({
                  subtasks: {
                    ...subtasks,
                    filterScope: filterScope as NonNullable<DatabaseView["subtasks"]>["filterScope"],
                  },
                })
              }
            />
          </label>
        </>
      )}
    </div>
  );
}

function DependenciesPanel() {
  const { db, update } = useDb();
  const enabled = !!db.dependencies?.enabled;
  const shiftMode: DependenciesConfig["shiftMode"] = db.dependencies?.shiftMode ?? "shift_overlapping";
  const avoidWeekends = !!db.dependencies?.avoidWeekends;

  return (
    <div className="flex flex-col gap-2">
      <div className="db-line justify-between py-1">
        <span className="font-medium text-[13.5px]">{copy("enableDependencies", "Enable dependencies")}</span>
        <Switch
          size="sm"
          checked={enabled}
          onCheckedChange={(on) => update((d) => (on ? enableDependencies(d) : disableDependencies(d)))}
        />
      </div>
      <p className="db-muted text-[12px]">
        {copy("dependenciesHint", "Link blocking and blocked-by tasks and auto-shift dates on Timeline.")}
      </p>
      {enabled && db.dependencies && (
        <>
          <label>
            {copy("autoShift", "Auto-shift")}
            <MenuSelect
              name={copy("autoShift", "Auto-shift")}
              value={shiftMode}
              options={[
                { value: "shift_overlapping", label: copy("shiftOverlapping", "Shift only when overlapping") },
                { value: "shift_maintain_gap", label: copy("shiftMaintainGap", "Shift & maintain gap") },
                { value: "no_shift", label: copy("noShift", "Do not automatically shift") },
              ]}
              change={(next) =>
                update((d) =>
                  d.dependencies
                    ? { ...d, dependencies: { ...d.dependencies, shiftMode: next as DependenciesConfig["shiftMode"] } }
                    : d,
                )
              }
            />
          </label>
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{copy("avoidWeekends", "Avoid weekends")}</span>
            <Switch
              size="sm"
              checked={avoidWeekends}
              onCheckedChange={(next) =>
                update((d) => (d.dependencies ? { ...d, dependencies: { ...d.dependencies, avoidWeekends: next } } : d))
              }
            />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Automations Panel (shared with Toolbar Zap)

function defaultActionStep(editableProps: DatabaseProperty[]): DatabaseActionStep {
  const first = editableProps[0];
  if (first) {
    return { type: "edit_row", props: { [first.id]: defaultActionPropValue(first) }, mode: "set" };
  }
  return { type: "notify", message: dt("initial.done") };
}

function ActionValueInput({
  prop,
  value,
  onChange,
}: {
  prop: DatabaseProperty;
  value: ActionPropValue;
  onChange: (v: ActionPropValue) => void;
}) {
  const { db, actor } = useDb();
  if (prop.type === "checkbox") {
    return (
      <MenuSelect
        name={dt("value")}
        value={value === true ? "true" : "false"}
        options={[
          { value: "true", label: dt("checked") },
          { value: "false", label: dt("unchecked") },
        ]}
        change={(v) => onChange(v === "true")}
      />
    );
  }
  if (prop.options) {
    return (
      <MenuSelect
        name={dt("value")}
        value={Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "")}
        placeholder={dt("choose")}
        options={prop.options.map((o) => ({ value: o.id, label: o.name }))}
        change={(v) => onChange(prop.type === "multi_select" ? (v ? [v] : []) : v || null)}
      />
    );
  }
  if (prop.type === "date") {
    const str =
      typeof value === "string"
        ? value
        : value && typeof value === "object" && "start" in value && typeof value.start === "string"
          ? value.start
          : "";
    return (
      <div className="db-line flex-wrap gap-1">
        <MenuSelect
          name={dt("date")}
          value={str === "@now" || str === "@today" ? str : "__custom__"}
          options={[
            { value: "@today", label: "@today" },
            { value: "@now", label: "@now" },
            { value: "__custom__", label: copy("specificDate", "Specific date") },
          ]}
          change={(v) => onChange(v === "__custom__" ? { start: new Date().toISOString().slice(0, 10) } : (v as "@now" | "@today"))}
        />
        {str !== "@now" && str !== "@today" && (
          <input
            name={`db_auto_date_${prop.id}`}
            type="date"
            aria-label={dt("date")}
            value={str.slice(0, 10)}
            onChange={(e) => onChange(e.target.value ? { start: e.target.value } : null)}
          />
        )}
      </div>
    );
  }
  if (prop.type === "person") {
    const cur = value === "@me" ? "@me" : Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
    return (
      <MenuSelect
        name={dt("person")}
        value={cur}
        placeholder={dt("choose")}
        options={[
          { value: "@me", label: `@me (${personLabel(db, actor).name})` },
          ...(db.people ?? []).map((p) => ({ value: p.id, label: p.name })),
        ]}
        change={(v) => onChange(v === "@me" ? "@me" : v ? [v] : [])}
      />
    );
  }
  if (prop.type === "verification") {
    const state = typeof value === "object" && value !== null && "state" in value && value.state === "verified" ? "verified" : "unverified";
    return (
      <MenuSelect
        name={dt("verification")}
        value={state}
        options={[
          { value: "verified", label: dt("verified") },
          { value: "unverified", label: dt("unverified") },
        ]}
        change={(nextState) =>
          onChange(nextState === "verified" ? { state: "verified", start: new Date().toISOString() } : { state: "unverified" })
        }
      />
    );
  }
  if (prop.type === "number") {
    return (
      <input
        name={`db_auto_number_${prop.id}`}
        type="number"
        aria-label={dt("value")}
        value={typeof value === "number" ? value : ""}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(e.target.value === "" || !Number.isFinite(n) ? null : n);
        }}
      />
    );
  }
  return (
    <input
      name={`db_auto_value_${prop.id}`}
      aria-label={dt("value")}
      value={typeof value === "string" ? value : ""}
      placeholder={copy("valueOrToken", "Value, @today, @now, @me")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function AutomationsPanel() {
  const { db, update, readonly, title } = useDb();
  const list = db.automations ?? [];
  const editableProps = useMemo(() => db.properties.filter((p) => !isComputed(p.type)), [db.properties]);
  const filterableProps = useMemo(() => db.properties.filter((p) => p.type !== "button"), [db.properties]);
  const [editing, setEditing] = useState<DatabaseAutomation | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const commitList = (next: DatabaseAutomation[]) =>
    update((d) => {
      const copyDoc = { ...d };
      if (next.length) copyDoc.automations = next;
      else delete copyDoc.automations;
      return copyDoc;
    });

  const openNew = () => {
    setConfirmDeleteId(null);
    setEditing({
      id: databaseId(),
      name: copy("newAutomationName", "New automation"),
      enabled: true,
      triggerMatch: "any",
      triggers: [{ type: "page_added" }],
      actions: [defaultActionStep(editableProps)],
    });
  };

  if (editing) {
    const isExisting = list.some((a) => a.id === editing.id);
    const saveDraft = () => {
      if (!editing.name.trim() || !editing.triggers.length || !editing.actions.length) return;
      const cleaned: DatabaseAutomation = { ...editing, name: editing.name.trim() };
      delete cleaned.lastError;
      const next = isExisting ? list.map((a) => (a.id === cleaned.id ? cleaned : a)) : [...list, cleaned];
      if (commitList(next)) setEditing(null);
    };

    return (
      <div className="flex flex-col gap-2.5">
        <div className="db-line">
          <button type="button" onClick={() => setEditing(null)} title={copy("back", "Back")}>
            <ChevronLeft size={15} />
          </button>
          <span className="db-grow font-medium text-[13.5px]">
            {isExisting ? copy("editAutomation", "Edit automation") : copy("newAutomation", "New automation")}
          </span>
        </div>
        <input
          name="db_automation_name"
          aria-label={dt("name")}
          placeholder={copy("automationName", "Automation name")}
          value={editing.name}
          onChange={(e) => setEditing({ ...editing, name: e.target.value })}
        />
        <label>
          {copy("scopeView", "View")}
          <MenuSelect
            name={copy("scopeView", "View")}
            value={editing.viewId ?? ""}
            options={[
              { value: "", label: copy("allViews", "All views") },
              ...db.views.map((v) => ({ value: v.id, label: v.name || dt(v.layout) })),
            ]}
            change={(viewId) => setEditing({ ...editing, viewId: viewId || undefined })}
          />
        </label>
        <div className="db-label">{copy("whenTrigger", "When")}</div>
        {editing.triggers.map((trig, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2">
            <div className="db-line">
              <MenuSelect
                name={copy("trigger", "Trigger")}
                value={trig.type}
                options={[
                  { value: "page_added", label: copy("pageAdded", "Page added") },
                  { value: "property_edited", label: copy("propertyEdited", "Property edited") },
                ]}
                change={(type) => {
                  const nextTrig: AutomationTrigger =
                    type === "page_added" ? { type: "page_added" } : { type: "property_edited", propertyId: filterableProps[0]?.id };
                  setEditing({
                    ...editing,
                    triggers: editing.triggers.map((x, idx) => (idx === i ? nextTrig : x)),
                  });
                }}
              />
              {editing.triggers.length > 1 && (
                <button
                  type="button"
                  title={dt("remove")}
                  onClick={() => setEditing({ ...editing, triggers: editing.triggers.filter((_, idx) => idx !== i) })}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {trig.type === "property_edited" && (
              <>
                <PropertyChoice
                  nullable
                  name={dt("property")}
                  value={trig.propertyId}
                  options={filterableProps}
                  change={(propertyId) =>
                    setEditing({
                      ...editing,
                      triggers: editing.triggers.map((x, idx) =>
                        idx === i ? { type: "property_edited", propertyId: propertyId || undefined } : x,
                      ),
                    })
                  }
                />
                {trig.propertyId && (
                  <div className="flex flex-col gap-1">
                    <Rule
                      quick
                      rule={{
                        propertyId: trig.propertyId,
                        operator: trig.operator ?? "is",
                        value: trig.value,
                      }}
                      change={(nextRule) => {
                        if ("rules" in nextRule) return;
                        setEditing({
                          ...editing,
                          triggers: editing.triggers.map((x, idx) =>
                            idx === i
                              ? {
                                  type: "property_edited",
                                  propertyId: nextRule.propertyId,
                                  operator: nextRule.operator,
                                  ...(nextRule.value !== undefined ? { value: nextRule.value } : {}),
                                }
                              : x,
                          ),
                        });
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        <button
          type="button"
          className="db-action"
          onClick={() => setEditing({ ...editing, triggers: [...editing.triggers, { type: "property_edited" }] })}
        >
          <Plus size={14} />
          {copy("addTrigger", "Add trigger")}
        </button>

        <div className="db-label">{copy("thenDo", "Do")}</div>
        {editing.actions.map((step, i) => {
          const replaceStep = (next: DatabaseActionStep) =>
            setEditing({ ...editing, actions: editing.actions.map((x, idx) => (idx === i ? next : x)) });
          const editPropId = step.type === "edit_row" ? Object.keys(step.props)[0] ?? editableProps[0]?.id : undefined;
          const editProp = editPropId ? editableProps.find((p) => p.id === editPropId) ?? editableProps[0] : undefined;

          return (
            <div key={i} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2">
              <div className="db-line">
                <MenuSelect
                  name={copy("action", "Action")}
                  value={step.type}
                  options={[
                    { value: "edit_row", label: copy("actionEditProp", "Edit property") },
                    { value: "add_row", label: copy("actionAddRow", "Add row") },
                    { value: "verify_row", label: copy("actionVerifyRow", "Verify / Unverify") },
                    { value: "archive_row", label: copy("actionArchiveRow", "Archive row") },
                    { value: "notify", label: copy("actionNotify", "Notify") },
                  ]}
                  change={(nextType) => {
                    if (nextType === "edit_row") replaceStep(defaultActionStep(editableProps));
                    else if (nextType === "add_row") replaceStep({ type: "add_row", props: { [title.id]: "" } });
                    else if (nextType === "verify_row") replaceStep({ type: "verify_row", state: "verified", days: 90 });
                    else if (nextType === "archive_row") replaceStep({ type: "archive_row" });
                    else replaceStep({ type: "notify", message: "" });
                  }}
                />
                {editing.actions.length > 1 && (
                  <button
                    type="button"
                    title={dt("remove")}
                    onClick={() => setEditing({ ...editing, actions: editing.actions.filter((_, idx) => idx !== i) })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {step.type === "edit_row" && editProp && (
                <>
                  <PropertyChoice
                    name={dt("property")}
                    options={editableProps}
                    value={editProp.id}
                    change={(pid) => {
                      const nextProp = editableProps.find((p) => p.id === pid);
                      if (!nextProp) return;
                      replaceStep({ type: "edit_row", mode: step.mode ?? "set", props: { [pid]: defaultActionPropValue(nextProp) } });
                    }}
                  />
                  <ActionValueInput
                    prop={editProp}
                    value={step.props[editProp.id] ?? null}
                    onChange={(v) => replaceStep({ ...step, props: { [editProp.id]: v } })}
                  />
                </>
              )}

              {step.type === "add_row" && (
                <input
                  name={`db_auto_row_title_${i}`}
                  aria-label={dt("title")}
                  placeholder={copy("newRowTitle", "New row title")}
                  value={String(step.props?.[title.id] ?? "")}
                  onChange={(e) => replaceStep({ ...step, props: { ...(step.props ?? {}), [title.id]: e.target.value } })}
                />
              )}

              {step.type === "verify_row" && (
                <div className="db-line gap-1.5">
                  <MenuSelect
                    name={dt("verification")}
                    value={step.state}
                    options={[
                      { value: "verified", label: dt("verified") },
                      { value: "unverified", label: dt("unverified") },
                    ]}
                    change={(state) => replaceStep({ ...step, state: state as "verified" | "unverified" })}
                  />
                  {step.state === "verified" && (
                    <MenuSelect
                      name={copy("expiresIn", "Expires in")}
                      value={step.days == null ? "" : String(step.days)}
                      options={[
                        { value: "7", label: copy("days7", "7 days") },
                        { value: "30", label: copy("days30", "30 days") },
                        { value: "90", label: copy("days90", "90 days") },
                        { value: "365", label: copy("year1", "1 year") },
                        { value: "", label: copy("indefinitely", "Indefinitely") },
                      ]}
                      change={(v) => replaceStep({ ...step, days: v ? Number(v) : null })}
                    />
                  )}
                </div>
              )}

              {step.type === "notify" && (
                <input
                  name={`db_auto_notify_${i}`}
                  aria-label={copy("message", "Message")}
                  placeholder={copy("notificationMessage", "Notification message")}
                  value={step.message}
                  onChange={(e) => replaceStep({ type: "notify", message: e.target.value })}
                />
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="db-action"
          onClick={() => setEditing({ ...editing, actions: [...editing.actions, defaultActionStep(editableProps)] })}
        >
          <Plus size={14} />
          {copy("addAction", "Add action")}
        </button>

        <div className="db-line db-end pt-1">
          <button type="button" onClick={() => setEditing(null)}>
            {dt("cancel")}
          </button>
          <button
            type="button"
            className="db-primary"
            disabled={!editing.name.trim() || !editing.triggers.length || !editing.actions.length}
            onClick={saveDraft}
          >
            {dt("save")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {list.map((auto) => (
        <div key={auto.id} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2.5">
          <div className="db-line">
            <Zap size={14} className={auto.lastError ? "db-danger" : auto.enabled ? "text-primary" : "text-muted-foreground"} />
            <span className="db-grow truncate font-medium text-[13px]">{auto.name}</span>
            {!readonly && (
              <>
                {confirmDeleteId !== auto.id && (
                  <button
                    type="button"
                    title={dt("edit")}
                    aria-label={dt("edit")}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setEditing(structuredClone(auto));
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                )}
                {confirmDeleteId === auto.id ? (
                  <>
                    <button
                      type="button"
                      className="db-danger text-[12px]"
                      onClick={() => {
                        const deletedAuto = structuredClone(auto);
                        const deletedIdx = list.findIndex((x) => x.id === auto.id);
                        setConfirmDeleteId(null);
                        if (commitList(list.filter((x) => x.id !== auto.id))) {
                          toast(`${dt("delete")}: ${auto.name}`, {
                            action: {
                              label: dt("undo"),
                              onClick: () => {
                                update((d) => {
                                  if (d.locked) return d;
                                  const cur = d.automations ?? [];
                                  if (cur.some((x) => x.id === deletedAuto.id)) return d;
                                  const next = cur.slice();
                                  next.splice(Math.min(Math.max(0, deletedIdx), next.length), 0, deletedAuto);
                                  return { ...d, automations: next };
                                });
                              },
                            },
                          });
                        }
                      }}
                    >
                      {dt("delete")}
                    </button>
                    <button
                      type="button"
                      autoFocus
                      title={dt("cancel")}
                      aria-label={dt("cancel")}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    title={dt("delete")}
                    aria-label={dt("delete")}
                    onClick={() => setConfirmDeleteId(auto.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
                <Switch
                  size="sm"
                  checked={auto.enabled}
                  onCheckedChange={(enabled) =>
                    commitList(
                      list.map((x) => {
                        if (x.id !== auto.id) return x;
                        const next = { ...x, enabled };
                        if (enabled) delete next.lastError;
                        return next;
                      }),
                    )
                  }
                />
              </>
            )}
          </div>
          <div className="db-muted text-[11.5px]">
            {dt("triggersCount", { count: auto.triggers.length })} · {dt("actionsCount", { count: auto.actions.length })}
          </div>
          {auto.lastError && (
            <div className="db-line db-danger text-[11.5px] leading-snug">
              <AlertCircle size={13} />
              <span className="break-words">{auto.lastError}</span>
            </div>
          )}
        </div>
      ))}
      {!list.length && (
        <p className="db-muted px-1 py-1 text-[12.5px]">
          {copy("noAutomations", "Run automatic actions when pages are added or properties change.")}
        </p>
      )}
      {!readonly && (
        <button type="button" className="db-action" onClick={openNew}>
          <Plus size={15} />
          {copy("newAutomation", "New automation")}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Quick Filter Strip

function checklistRule(p: DatabaseProperty, rule: DatabaseFilter): Leaf[] | null {
  const supports = !!p.options || p.type === "relation" || isPersonProp(p) || p.type === "verification";
  if (!supports) return null;
  const rules = "rules" in rule ? rule.rules : [rule];
  if (!rules.length || ("rules" in rule && rule.op !== "or")) return null;
  return rules.every(
    (r): r is Leaf =>
      "propertyId" in r &&
      r.propertyId === p.id &&
      (r.operator === "is" || r.operator === "contains") &&
      !Array.isArray(r.value),
  )
    ? rules
    : null;
}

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

// ---------------------------------------------------------------- Streamlined Toolbar Tools

export function Tools({
  filterOpen,
  setFilterOpen,
}: {
  filterOpen: boolean;
  setFilterOpen: (v: boolean) => void;
}) {
  const { db, view, readonly } = useDb();
  if (readonly) return null;
  const activeAutos = (db.automations ?? []).filter((a) => a.enabled).length;
  const hasAutoError = (db.automations ?? []).some((a) => !!a.lastError);
  return (
    <>
      <button
        type="button"
        title={dt("filter")}
        aria-label={dt("filter")}
        aria-expanded={filterOpen}
        data-active={!!countRules(groupFilter(view.filter))}
        onClick={() => setFilterOpen(!filterOpen)}
      >
        <ListFilter size={17} />
      </button>
      <Pop
        label={dt("sort")}
        classes={view.sorts?.length ? "is-sorted" : ""}
        wide
        align="end"
        body={<Sorts />}
      >
        <ArrowUpDown size={16} />
      </Pop>
      <Pop
        label={copy("automations", "Automations")}
        classes={hasAutoError ? "db-danger is-sorted" : activeAutos > 0 ? "is-sorted" : ""}
        wide
        align="end"
        body={<AutomationsPanel />}
      >
        <Zap size={16} />
      </Pop>
    </>
  );
}

// ---------------------------------------------------------------- Unified Drill-Down View Settings Popover

export type SettingsRoute =
  | "root"
  | "layout"
  | "properties"
  | "filter"
  | "sort"
  | "group"
  | "subgroup"
  | "colors"
  | "subitems"
  | "dependencies"
  | "automations"
  | "customize"
  | "export"
  | "archived";

export interface SettingsProps {
  embedded?: boolean;
  canWrite?: boolean;
  onLock?: () => void;
  onDuplicateView?: () => void;
  onDeleteView?: () => void;
  onChooseLayout?: (layout: DatabaseLayout) => void;
  onImportCsv?: () => void;
  onImportJson?: () => void;
  onImportNotion?: () => void;
  onExportCsvView?: () => void;
  onExportCsvAll?: () => void;
  onExportJson?: () => void;
  onExportMarkdown?: () => void;
}

export function Settings({
  embedded = false,
  canWrite = true,
  onLock,
  onDuplicateView,
  onDeleteView,
  onChooseLayout,
  onImportCsv,
  onImportJson,
  onImportNotion,
  onExportCsvView,
  onExportCsvAll,
  onExportJson,
  onExportMarkdown,
}: SettingsProps) {
  const {
    db,
    view,
    setView,
    readonly,
    open: openRow,
    title,
    turnIntoPage,
    turnIntoInline,
    customizeLayoutOpen,
    setCustomizeLayoutOpen,
  } = useDb();
  const [open, setOpen] = useState(false);
  const [stack, setStack] = useState<SettingsRoute[]>(["root"]);

  useEffect(() => {
    if (customizeLayoutOpen) {
      setOpen(true);
      setStack(["root", "customize"]);
    }
  }, [customizeLayoutOpen]);

  if (readonly && !canWrite) return null;

  const route = stack[stack.length - 1];
  const push = (r: SettingsRoute) => setStack((s) => [...s, r]);
  const pop = () =>
    setStack((s) => {
      const next = s.length > 1 ? s.slice(0, -1) : s;
      if (next[next.length - 1] !== "customize" && customizeLayoutOpen) setCustomizeLayoutOpen(false);
      return next;
    });
  const close = () => {
    setOpen(false);
    setStack(["root"]);
    if (customizeLayoutOpen) setCustomizeLayoutOpen(false);
  };

  const LayoutIcon = layouts[view.layout];
  const shownProps = db.properties.length - (view.hidden?.length ?? 0);
  const filterCount = countRules(groupFilter(view.filter));
  const sortCount = view.sorts?.length ?? 0;
  const colorCount = (view.conditionalColors ?? []).filter((r) => r.enabled).length;
  const activeAutos = (db.automations ?? []).filter((a) => a.enabled).length;
  const hasAutoError = (db.automations ?? []).some((a) => !!a.lastError);
  const groupProp = db.properties.find((p) => p.id === view.group?.propertyId);
  const subProp = db.properties.find((p) => p.id === view.subgroup?.propertyId);
  const archivedRows = db.rows.filter((r) => r.archived);
  const supportsGroup = view.layout === "table" || view.layout === "board" || view.layout === "list" || view.layout === "gallery";
  const supportsSubgroup = view.layout === "board" || view.layout === "table" || view.layout === "list";

  const routeTitle: Record<SettingsRoute, string> = {
    root: dt("viewSettings"),
    layout: dt("layout"),
    properties: dt("properties"),
    filter: dt("filter"),
    sort: dt("sort"),
    group: dt("group"),
    subgroup: copy("subgroup", "Sub-group"),
    colors: copy("conditionalColor", "Conditional color"),
    subitems: copy("subitems", "Sub-items"),
    dependencies: copy("dependencies", "Dependencies"),
    automations: copy("automations", "Automations"),
    customize: copy("customizePage", "Customize page"),
    export: copy("exportMenu", "Export"),
    archived: dt("archived"),
  };

  const handleLayoutPick = (layout: DatabaseLayout) => {
    if (onChooseLayout) {
      onChooseLayout(layout);
    } else {
      setView({ layout, ...(layout === "board" ? {} : { group: view.group, subgroup: view.subgroup }) });
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setOpen(true);
          setStack(["root"]);
        } else {
          close();
        }
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" title={dt("viewSettings")} aria-label={dt("viewSettings")}>
          <SlidersHorizontal size={16} />
        </button>
      </PopoverTrigger>
      <ToolPopover
        align="end"
        sideOffset={7}
        collisionPadding={10}
        className={
          "db-ui db-pop db-settings-pop !w-[min(320px,calc(100vw-20px))] " +
          (route === "filter" || route === "automations" || route === "colors" ? "!w-[min(380px,calc(100vw-20px))]" : "")
        }
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          if (stack.length > 1) {
            e.preventDefault();
            pop();
          }
        }}
      >
        {route !== "root" && (
          <div className="db-settings-nav sticky top-0 z-10 bg-[var(--card)]">
            <button type="button" title={copy("back", "Back")} onClick={pop}>
              <ChevronLeft size={16} />
            </button>
            <strong>{routeTitle[route]}</strong>
            <button type="button" title={dt("close")} onClick={close}>
              <X size={15} />
            </button>
          </div>
        )}

        {route === "root" && (
          <div className="db-settings-section">
            {!readonly && (
              <>
                <button type="button" className="db-settings-row" onClick={() => push("layout")}>
                  <LayoutIcon size={15} />
                  <span>{dt("layout")}</span>
                  <span className="db-settings-meta">{dt(view.layout)}</span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("properties")}>
                  <LayoutGrid size={15} />
                  <span>{dt("properties")}</span>
                  <span className="db-settings-meta">
                    {shownProps} {copy("shown", "shown")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("filter")}>
                  <ListFilter size={15} />
                  <span>{dt("filter")}</span>
                  {filterCount > 0 && <span className="db-settings-meta">{filterCount}</span>}
                  <ChevronRight size={14} className={filterCount > 0 ? undefined : "ml-auto"} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("sort")}>
                  <ArrowUpDown size={15} />
                  <span>{dt("sort")}</span>
                  {sortCount > 0 && <span className="db-settings-meta">{sortCount}</span>}
                  <ChevronRight size={14} className={sortCount > 0 ? undefined : "ml-auto"} />
                </button>
                {supportsGroup && (
                  <button type="button" className="db-settings-row" onClick={() => push("group")}>
                    <Layers size={15} />
                    <span>{dt("group")}</span>
                    <span className="db-settings-meta">{groupProp?.name ?? dt("none")}</span>
                    <ChevronRight size={14} />
                  </button>
                )}
                {supportsSubgroup && (
                  <button type="button" className="db-settings-row" onClick={() => push("subgroup")}>
                    <Layers size={15} />
                    <span>{copy("subgroup", "Sub-group")}</span>
                    <span className="db-settings-meta">{subProp?.name ?? dt("none")}</span>
                    <ChevronRight size={14} />
                  </button>
                )}
                <button type="button" className="db-settings-row" onClick={() => push("colors")}>
                  <Palette size={15} />
                  <span>{copy("conditionalColor", "Conditional color")}</span>
                  {colorCount > 0 && <span className="db-settings-meta">{colorCount}</span>}
                  <ChevronRight size={14} className={colorCount > 0 ? undefined : "ml-auto"} />
                </button>

                <hr className="db-sep" />

                <button type="button" className="db-settings-row" onClick={() => push("subitems")}>
                  <ListTree size={15} />
                  <span>{copy("subitems", "Sub-items")}</span>
                  <span className="db-settings-meta">{db.subitems?.enabled ? copy("on", "On") : copy("off", "Off")}</span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("dependencies")}>
                  <GitBranch size={15} />
                  <span>{copy("dependencies", "Dependencies")}</span>
                  <span className="db-settings-meta">
                    {db.dependencies?.enabled ? copy("on", "On") : copy("off", "Off")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("automations")}>
                  <Zap size={15} className={hasAutoError ? "db-danger" : undefined} />
                  <span>{copy("automations", "Automations")}</span>
                  <span className={"db-settings-meta " + (hasAutoError ? "db-danger" : "")}>
                    {hasAutoError ? copy("error", "Error") : activeAutos > 0 ? `${activeAutos} ${copy("active", "active")}` : copy("off", "Off")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("customize")}>
                  <PanelRight size={15} />
                  <span>{copy("customizePage", "Customize page")}</span>
                  <ChevronRight size={14} className="ml-auto" />
                </button>

                <hr className="db-sep" />

                <label className="px-2">
                  {copy("loadLimit", "Load limit")}
                  <MenuSelect
                    name={copy("loadLimit", "Load limit")}
                    value={view.loadLimit == null ? "" : String(view.loadLimit)}
                    options={[
                      { value: "10", label: "10" },
                      { value: "25", label: "25" },
                      { value: "50", label: "50" },
                      { value: "100", label: "100" },
                      { value: "", label: copy("all", "All") },
                    ]}
                    change={(v) => setView({ loadLimit: v ? (Number(v) as 10 | 25 | 50 | 100) : null })}
                  />
                </label>
                <div className="db-line justify-between px-2 py-1">
                  <span className="db-muted text-[13px]">{copy("wrapAllColumns", "Wrap all columns")}</span>
                  <Switch size="sm" checked={!!view.wrap} onCheckedChange={(wrap) => setView({ wrap })} />
                </div>
              </>
            )}

            {canWrite && onLock && (
              <div className="db-line justify-between px-2 py-1">
                <span className="db-line db-muted gap-2 text-[13px]">
                  {db.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  {dt("lock")}
                </span>
                <Switch size="sm" checked={!!db.locked} onCheckedChange={() => onLock()} />
              </div>
            )}

            <hr className="db-sep" />

            {embedded && turnIntoPage && !readonly && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  turnIntoPage();
                }}
              >
                <Maximize2 size={15} />
                {copy("turnIntoFullPage", "Turn into full page")}
              </button>
            )}
            {!embedded && turnIntoInline && !readonly && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  turnIntoInline();
                }}
              >
                <Minimize2 size={15} />
                {copy("turnIntoInline", "Turn into inline")}
              </button>
            )}
            {!readonly && onImportCsv && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportCsv();
                }}
              >
                <FileSpreadsheet size={15} />
                {dt("import")}
              </button>
            )}
            {!readonly && onImportJson && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportJson();
                }}
              >
                <FileJson size={15} />
                {copy("importJson", "Import JSON")}
              </button>
            )}
            {!embedded && onImportNotion && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportNotion();
                }}
              >
                <FileArchive size={15} />
                {t("notes.notion.import")}
              </button>
            )}
            {(onExportCsvView || onExportCsvAll || onExportJson || onExportMarkdown) && (
              <button type="button" className="db-action justify-between" onClick={() => push("export")}>
                <Download size={15} />
                <span className="db-grow truncate">{copy("exportMenu", "Export")}</span>
                <ChevronRight size={14} />
              </button>
            )}
            <button type="button" className="db-action justify-between" onClick={() => push("archived")}>
              <Archive size={15} />
              <span className="db-grow truncate">{dt("archived")}</span>
              <span className="db-muted text-[12px]">{archivedRows.length}</span>
              <ChevronRight size={14} />
            </button>
            {!readonly && onDuplicateView && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onDuplicateView();
                  close();
                }}
              >
                <Copy size={15} />
                {copy("duplicateView", "Duplicate view")}
              </button>
            )}
            {!readonly && onDeleteView && (
              <button
                type="button"
                className="db-action db-danger"
                disabled={db.views.length <= 1}
                onClick={() => {
                  onDeleteView();
                  close();
                }}
              >
                <Trash2 size={15} />
                {dt("deleteView")}
              </button>
            )}
          </div>
        )}

        {route === "layout" && (
          <div className="flex flex-col gap-2">
            <LayoutPickerGrid active={view.layout} embedded={embedded} onPick={handleLayoutPick} />
            <hr className="db-sep" />
            <LayoutOptions onOpenRoute={push} />
          </div>
        )}

        {route === "properties" && <Properties onPick={close} />}

        {route === "filter" && (
          <Rules group={groupFilter(view.filter)} change={(g) => setView({ filter: g.rules.length ? g : undefined })} />
        )}

        {route === "sort" && <Sorts />}

        {route === "group" && <Grouping />}

        {route === "subgroup" && <Grouping sub />}

        {route === "colors" && <ConditionalColorsPanel />}

        {route === "subitems" && <SubitemsPanel />}

        {route === "dependencies" && <DependenciesPanel />}

        {route === "automations" && <AutomationsPanel />}

        {route === "customize" && <CustomizeLayoutPanel embedded />}

        {route === "export" && (
          <div className="flex flex-col gap-1">
            {onExportCsvView && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportCsvView();
                  close();
                }}
              >
                <FileSpreadsheet size={15} />
                {copy("exportCsvView", "Export CSV (current view)")}
              </button>
            )}
            {onExportCsvAll && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportCsvAll();
                  close();
                }}
              >
                <FileSpreadsheet size={15} />
                {copy("exportCsvAll", "Export CSV (all rows)")}
              </button>
            )}
            {onExportJson && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportJson();
                  close();
                }}
              >
                <FileJson size={15} />
                {dt("exportJson")}
              </button>
            )}
            {onExportMarkdown && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportMarkdown();
                  close();
                }}
              >
                <FileText size={15} />
                {copy("exportMarkdown", "Export Markdown")}
              </button>
            )}
          </div>
        )}

        {route === "archived" && (
          <div className="flex flex-col gap-1">
            {archivedRows.length === 0 ? (
              <span className="db-muted px-2 py-2 text-[12.5px]">{copy("noArchivedRows", "No archived rows")}</span>
            ) : (
              archivedRows.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="db-action"
                  onClick={() => {
                    close();
                    openRow(r.id);
                  }}
                >
                  <RotateCcw size={14} />
                  <span className="truncate">{label(r, title)}</span>
                </button>
              ))
            )}
          </div>
        )}
      </ToolPopover>
    </Popover>
  );
}
