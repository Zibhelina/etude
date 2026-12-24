import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Plus, Search, Trash2, Type, X, AlertCircle, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { currentLocale, intlLocale } from "@/lib/i18n";
import {
  addProperty,
  AGGREGATIONS,
  CURRENCIES,
  DATE_FORMATS,
  databaseId,
  editProperty,
  emptyDatabase,
  isComputed,
  isDatabaseDate,
  isSafeOpenTarget,
  PROPERTY_TYPES,
  removeProperty,
  rowTitle,
  TIME_FORMATS,
  uniquePropertyName,
  type ActionPropValue,
  type DatabaseActionStep,
  type DatabaseOption,
} from "../../../../src/core/database.ts";
import {
  evaluateFormula,
  FORMULA_CATALOG,
  isFormulaRichText,
  type FormulaCatalogCategory,
  type FormulaCatalogEntry,
  type FormulaRowRef,
} from "../../../../src/core/database-formula.ts";
import { formatDateValue, formatValue } from "../../../../src/core/database-query.ts";
import { verificationStatus } from "../../../../src/core/database-structure.ts";
import { dateValue, FormulaRichView } from "./cell";
import {
  Choice,
  colors,
  dayKey,
  defaultActionPropValue,
  dt,
  Glyph,
  glyphs,
  MenuSelect,
  moved,
  Pop,
  PropertyChoice,
  Reorder,
  tone,
  useDb,
  type DatabaseProperty,
  type DatabaseDoc,
  type DatabaseRow,
  type PropertyType,
} from "./shared";
import { mergeProperty } from "./merge.ts";

const ADDABLE_TYPES: readonly PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "date",
  "person",
  "files",
  "checkbox",
  "url",
  "email",
  "phone",
  "formula",
  "relation",
  "rollup",
  "button",
  "verification",
  "unique_id",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
];

const NEEDS_CONFIG_TYPES: ReadonlySet<PropertyType> = new Set(["relation", "rollup", "formula", "button"]);

const STATUS_GROUPS = ["todo", "in_progress", "complete"] as const;

const DATE_FORMAT_LABELS: Record<(typeof DATE_FORMATS)[number], string> = {
  full: "Full date (December 18, 2026)",
  short: "Short (Dec 18, 2026)",
  month_day_year: "MM/DD/YYYY",
  day_month_year: "DD/MM/YYYY",
  year_month_day: "YYYY-MM-DD",
  relative: "Relative (Today, Tomorrow)",
};

const TIME_FORMAT_LABELS: Record<(typeof TIME_FORMATS)[number], string> = {
  "12_hour": "12-hour",
  "24_hour": "24-hour",
  hidden: "Hidden",
};

const COMMON_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

const VERIFY_DEFAULT_OPTIONS = [
  { value: "", key: "indefinitely" },
  { value: "7", key: "days7" },
  { value: "30", key: "days30" },
  { value: "90", key: "days90" },
  { value: "180", key: "months6" },
  { value: "365", key: "year1" },
] as const;

const FORMULA_CATEGORIES: readonly { id: "all" | FormulaCatalogCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "property", label: "Properties" },
  { id: "logic", label: "Logic" },
  { id: "math", label: "Math" },
  { id: "text", label: "Text" },
  { id: "date", label: "Date" },
  { id: "list", label: "List" },
  { id: "style", label: "Style" },
  { id: "people", label: "People" },
];

const ZERO_ARG_FUNCTIONS = new Set(["now", "today", "pi", "e", "id"]);

const foldText = (s: string) => s.normalize("NFC").toLowerCase();

const typeLabel = (type: PropertyType) => dt(type === "files" ? "filesMedia" : type === "unique_id" ? "id" : type);

function TypePicker({ close, onAdded }: { close: () => void; onAdded?: (p: DatabaseProperty) => void }) {
  const { db, property, update } = useDb();
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const trimmedQuery = query.trim().toLowerCase();
  const shown = ADDABLE_TYPES.filter((type) =>
    (typeLabel(type) + " " + dt(type) + " " + type.replaceAll("_", " ")).toLowerCase().includes(trimmedQuery),
  );

  function add(type: PropertyType) {
    const value = uniquePropertyName(db, name.trim() || typeLabel(type));
    const item: DatabaseProperty = { id: databaseId(), name: value, type };
    if (type === "status") {
      item.options = emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group!) }));
    }
    if (type === "relation") item.databaseId = "self";
    if (type === "formula") item.formula = "0";
    if (type === "button") {
      item.buttonLabel = value;
      item.actions = [];
    }
    if (!update((d) => addProperty(d, item))) return;
    onAdded?.(item);
    close();
    if (NEEDS_CONFIG_TYPES.has(type)) property(item);
  }

  return (
    <div
      className="db-type-picker"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing && shown.length) {
          e.preventDefault();
          add(shown[0]);
        }
      }}
    >
      <div className="db-line">
        <Type size={16} />
        <input
          autoFocus
          placeholder={dt("propertyName")}
          aria-label={dt("propertyName")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="db-line">
        <Search size={15} />
        <input
          placeholder={dt("selectType")}
          aria-label={dt("selectType")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="db-types">
        {shown.map((type) => {
          const Icon = glyphs[type];
          return (
            <button type="button" className="db-action" key={type} onClick={() => add(type)}>
              <Icon size={15} aria-hidden />
              <span className="truncate">{typeLabel(type)}</span>
            </button>
          );
        })}
        {!shown.length && <span className="db-muted">{dt("noResults")}</span>}
      </div>
    </div>
  );
}

export function AddPropertyPopover({
  onAdded,
  trigger,
  align = "start",
  compact = false,
}: {
  onAdded?: (p: DatabaseProperty) => void;
  trigger?: ReactNode;
  align?: "start" | "end";
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (trigger) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <ToolPopover
          align={align}
          collisionPadding={10}
          sideOffset={7}
          className="db-ui db-pop db-picker-pop"
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <TypePicker close={() => setOpen(false)} onAdded={onAdded} />
        </ToolPopover>
      </Popover>
    );
  }
  return (
    <Pop
      label={dt("addProperty")}
      classes={compact ? "db-plus" : "db-add"}
      contentClass="db-picker-pop"
      align={compact ? "end" : align}
      body={(close) => <TypePicker close={close} onAdded={onAdded} />}
    >
      <Plus size={16} />
      {!compact && dt("addProperty")}
    </Pop>
  );
}

export function AddProperty({ compact = false, onAdded }: { compact?: boolean; onAdded?: (p: DatabaseProperty) => void }) {
  return <AddPropertyPopover compact={compact} align={compact ? "end" : "start"} onAdded={onAdded} />;
}

type Props = { p: DatabaseProperty; patch: (data: Partial<DatabaseProperty>) => void };

function OptionRow({
  o,
  index,
  total,
  isStatus,
  onChange,
  onMove,
  onRemove,
}: {
  o: DatabaseOption;
  index: number;
  total: number;
  isStatus: boolean;
  onChange: (change: Partial<DatabaseOption>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="db-line db-option">
      <MenuSelect
        name={dt("color")}
        style={{ color: tone(o.color) }}
        value={o.color}
        options={colors.map((c) => ({
          value: c,
          label: "● " + dt(c),
          style: { color: tone(c) },
        }))}
        change={(color) => onChange({ color })}
      />
      <input
        aria-label={dt("name")}
        className="db-grow"
        value={o.name}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      {isStatus && (
        <Choice
          name={dt("group")}
          options={STATUS_GROUPS}
          value={o.group ?? "todo"}
          change={(group) => onChange({ group })}
        />
      )}
      <Reorder i={index} n={total} move={onMove} />
      <button type="button" title={dt("remove")} onClick={onRemove}>
        <X size={15} />
      </button>
    </div>
  );
}

function Options({ p, patch }: Props) {
  const list = p.options ?? [];
  const isStatus = p.type === "status";

  function set(o: DatabaseOption, change: Partial<DatabaseOption>) {
    patch({ options: list.map((item) => (item === o ? { ...o, ...change } : item)) });
  }

  function addOpt(group?: "todo" | "in_progress" | "complete") {
    const baseName = group ? dt(group) : dt("option");
    let nextName = `${baseName} ${list.length + 1}`;
    const used = new Set(list.map((x) => x.name.toLowerCase()));
    for (let i = list.length + 1; used.has(nextName.toLowerCase()); i++) nextName = `${baseName} ${i}`;
    patch({
      options: [
        ...list,
        {
          id: databaseId(),
          name: nextName,
          color: colors[(list.length + 1) % colors.length],
          ...(isStatus ? { group: group ?? "todo" } : {}),
        },
      ],
    });
  }

  return (
    <>
      {isStatus && (
        <label>
          {dt("showAs")}
          <Choice
            name={dt("showAs")}
            options={["status", "checkbox"] as const}
            value={p.statusShowAs ?? "status"}
            change={(statusShowAs) => patch({ statusShowAs })}
          />
        </label>
      )}
      {(isStatus || p.type === "select") && list.length > 0 && (
        <label>
          {dt("defaultOption")}
          <MenuSelect
            name={dt("defaultOption")}
            value={p.defaultOptionId ?? ""}
            options={[
              { value: "", label: dt("none") },
              ...list.map((o) => ({ value: o.id, label: o.name || dt("untitled") })),
            ]}
            change={(v) => patch({ defaultOptionId: v || undefined })}
          />
        </label>
      )}
      <div className="db-label">{dt("options")}</div>
      {isStatus ? (
        <div className="db-status-groups">
          {STATUS_GROUPS.map((groupKey) => {
            const members = list.filter((o) => (o.group ?? "todo") === groupKey);
            return (
              <div key={groupKey} className="db-status-group">
                <div className="db-line db-status-group-head" data-group={groupKey}>
                  <span className="db-label db-grow">{dt(groupKey)}</span>
                  <button type="button" onClick={() => addOpt(groupKey)}>
                    <Plus size={14} />
                    {dt("addOption")}
                  </button>
                </div>
                {members.map((o) => {
                  const fullIdx = list.indexOf(o);
                  return (
                    <OptionRow
                      key={o.id}
                      o={o}
                      index={fullIdx}
                      total={list.length}
                      isStatus
                      onChange={(c) => set(o, c)}
                      onMove={(to) => patch({ options: moved(list, fullIdx, to) })}
                      onRemove={() => {
                        const next = list.filter((x) => x !== o);
                        patch({
                          options: next,
                          ...(p.defaultOptionId === o.id ? { defaultOptionId: undefined } : {}),
                        });
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {list.map((o, i) => (
            <OptionRow
              key={o.id}
              o={o}
              index={i}
              total={list.length}
              isStatus={false}
              onChange={(c) => set(o, c)}
              onMove={(to) => patch({ options: moved(list, i, to) })}
              onRemove={() => {
                const next = list.filter((x) => x !== o);
                patch({
                  options: next,
                  ...(p.defaultOptionId === o.id ? { defaultOptionId: undefined } : {}),
                });
              }}
            />
          ))}
          <button type="button" className="db-action" onClick={() => addOpt()}>
            <Plus size={16} />
            {dt("addOption")}
          </button>
        </>
      )}
    </>
  );
}

interface AutocompleteItem {
  id: string;
  kind: "property" | "function" | "method";
  label: string;
  detail: string;
  insertText: string;
  cursorOffset: number;
  replaceStart: number;
  replaceEnd: number;
  entry?: FormulaCatalogEntry;
  prop?: DatabaseProperty;
}

function propInsertString(dbProperties: readonly DatabaseProperty[], target: DatabaseProperty): string {
  const ambiguousId = dbProperties.some((other) => other.id === target.name && other.id !== target.id);
  return `prop(${JSON.stringify(ambiguousId ? target.id : target.name)})`;
}

function fnInsertSpec(name: string, isMethod = false): { text: string; offset: number } {
  if (name === "prop") {
    return isMethod ? { text: 'prop("")', offset: 6 } : { text: 'prop("")', offset: 6 };
  }
  if (ZERO_ARG_FUNCTIONS.has(name)) {
    return { text: `${name}()`, offset: name.length + 2 };
  }
  return { text: `${name}()`, offset: name.length + 1 };
}

function computeFormulaAutocomplete(
  formula: string,
  caret: number,
  properties: readonly DatabaseProperty[],
  selfId: string,
): AutocompleteItem[] {
  const before = formula.slice(0, caret);

  // 1. Inside prop("... or .prop("...
  const propQuoteMatch = /(?:^|[^\w$])prop\(\s*(["'])([^"']*)$/.exec(before);
  if (propQuoteMatch) {
    const quote = propQuoteMatch[1];
    const query = foldText(propQuoteMatch[2]);
    const replaceStart = caret - propQuoteMatch[2].length;
    const afterChar = formula[caret];
    const closeSuffix = afterChar === quote ? "" : `${quote})`;
    return properties
      .filter((x) => x.id !== selfId && (!query || foldText(x.name).includes(query)))
      .slice(0, 10)
      .map((x) => {
        const text = x.name + closeSuffix;
        return {
          id: `prop:${x.id}`,
          kind: "property",
          label: x.name,
          detail: typeLabel(x.type),
          insertText: text,
          cursorOffset: text.length,
          replaceStart,
          replaceEnd: caret,
          prop: x,
        };
      });
  }

  // 2. Dot-chained method after `.`
  const dotMatch = /\.([A-Za-z_0-9]*)$/.exec(before);
  if (dotMatch) {
    const query = dotMatch[1].toLowerCase();
    const replaceStart = caret - dotMatch[1].length;
    return FORMULA_CATALOG.filter((entry) => entry.method && (!query || entry.name.toLowerCase().includes(query)))
      .slice(0, 10)
      .map((entry) => {
        const spec = fnInsertSpec(entry.name, true);
        return {
          id: `method:${entry.name}`,
          kind: "method",
          label: `.${entry.name}()`,
          detail: entry.signature,
          insertText: spec.text,
          cursorOffset: spec.offset,
          replaceStart,
          replaceEnd: caret,
          entry,
        };
      });
  }

  // 3. Bare identifier word
  const wordMatch = /(?:^|[^.\w"'])([A-Za-z_][A-Za-z_0-9]*)$/.exec(before);
  if (wordMatch) {
    const token = wordMatch[1];
    const query = foldText(token);
    const replaceStart = caret - token.length;
    const matchedProps: AutocompleteItem[] = properties
      .filter((x) => x.id !== selfId && foldText(x.name).includes(query))
      .slice(0, 5)
      .map((x) => {
        const text = propInsertString(properties, x);
        return {
          id: `p:${x.id}`,
          kind: "property",
          label: x.name,
          detail: typeLabel(x.type),
          insertText: text,
          cursorOffset: text.length,
          replaceStart,
          replaceEnd: caret,
          prop: x,
        };
      });
    const matchedFns: AutocompleteItem[] = FORMULA_CATALOG.filter((entry) =>
      entry.name.toLowerCase().startsWith(query) || entry.name.toLowerCase().includes(query),
    )
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(query) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(query) ? 0 : 1;
        return aStarts - bStarts || a.name.localeCompare(b.name);
      })
      .slice(0, 8)
      .map((entry) => {
        const spec = fnInsertSpec(entry.name);
        return {
          id: `fn:${entry.name}`,
          kind: "function",
          label: entry.name,
          detail: entry.signature,
          insertText: spec.text,
          cursorOffset: spec.offset,
          replaceStart,
          replaceEnd: caret,
          entry,
        };
      });
    return [...matchedProps, ...matchedFns].slice(0, 10);
  }

  return [];
}

function Formula({ p, patch }: Props) {
  const { db, result, target } = useDb();
  const input = useRef<HTMLTextAreaElement>(null);
  const formula = p.formula ?? "";

  const samplePool = useMemo(
    () => (result.rows.length ? result.rows : db.rows).slice(0, 30),
    [result.rows, db.rows],
  );
  const [sampleId, setSampleId] = useState<string>(() => samplePool[0]?.id ?? "");
  const sampleRow: DatabaseRow | undefined =
    samplePool.find((r) => r.id === sampleId) ?? samplePool[0];

  const [caret, setCaret] = useState<number>(formula.length);
  const [acOpen, setAcOpen] = useState(false);
  const [acIndex, setAcIndex] = useState(0);
  const [category, setCategory] = useState<"all" | FormulaCatalogCategory>("all");
  const [focusedEntry, setFocusedEntry] = useState<FormulaCatalogEntry>(FORMULA_CATALOG[0]);

  const suggestions = useMemo(
    () => (acOpen ? computeFormulaAutocomplete(formula, caret, db.properties, p.id) : []),
    [acOpen, formula, caret, db.properties, p.id],
  );

  const preview = useMemo(() => {
    const peopleById = new Map((db.people ?? []).map((person) => [person.id, person]));
    const refTargets = new WeakMap<FormulaRowRef, { doc: typeof db; row: DatabaseRow }>();

    const personRef = (id: string): FormulaRowRef => {
      const person = peopleById.get(id);
      return {
        __rowRef: true,
        id,
        title: person?.name ?? id,
        ...(person?.email ? { email: person.email } : {}),
      };
    };

    const readCell = (doc: typeof db, row: DatabaseRow | undefined, prop: DatabaseProperty): unknown => {
      if (!row) return null;
      const raw = row.props[prop.id] ?? null;
      if (prop.type === "relation") {
        const other = doc === db ? target(prop) : undefined;
        const ids = Array.isArray(raw) ? raw : [];
        return ids.flatMap((id): FormulaRowRef[] => {
          if (!other) return [{ __rowRef: true, id, title: id }];
          const linked = other.rows.find((r) => r.id === id && !r.archived);
          if (!linked) return [];
          const ref: FormulaRowRef = { __rowRef: true, id: linked.id, title: rowTitle(other, linked) || dt("untitled") };
          refTargets.set(ref, { doc: other, row: linked });
          return [ref];
        });
      }
      if (prop.type === "person") {
        return (Array.isArray(raw) ? raw : []).map((id) => personRef(String(id)));
      }
      if (prop.type === "created_by") return row.createdBy ? personRef(row.createdBy) : null;
      if (prop.type === "last_edited_by") return row.updatedBy ? personRef(row.updatedBy) : null;
      if (prop.type === "verification") return verificationStatus(raw);
      if (doc === db && result.values[row.id] && Object.hasOwn(result.values[row.id], prop.id)) {
        return result.values[row.id][prop.id];
      }
      if (prop.type === "created_time") return row.created;
      if (prop.type === "last_edited_time") return row.updated;
      if (prop.options) {
        if (Array.isArray(raw)) return raw.map((id) => prop.options?.find((o) => o.id === id)?.name ?? id);
        return prop.options.find((o) => o.id === raw)?.name ?? raw;
      }
      return raw;
    };

    const findProp = (doc: typeof db, name: string) =>
      doc.properties.find((x) => x.id === name) ?? doc.properties.find((x) => foldText(x.name) === foldText(name));

    return evaluateFormula(
      formula,
      (name) => {
        if (name === p.id || foldText(name) === foldText(p.name)) throw Error("#CYCLE!");
        const prop = findProp(db, name);
        if (!prop) throw Error(dt("unknownProperty") + " " + name);
        return readCell(db, sampleRow, prop);
      },
      new Date(),
      dayKey(),
      {
        rowId: sampleRow?.id,
        resolveRelated: (ref, propName) => {
          const linked = refTargets.get(ref);
          if (!linked) throw Error("Related database unavailable");
          const dep = findProp(linked.doc, propName);
          if (!dep) return undefined;
          return readCell(linked.doc, linked.row, dep);
        },
      },
    );
  }, [db, formula, p.id, p.name, result.values, sampleRow, target]);

  function replaceRange(start: number, end: number, text: string, cursorOffset = text.length) {
    const next = formula.slice(0, start) + text + formula.slice(end);
    patch({ formula: next });
    const nextPos = start + cursorOffset;
    setCaret(nextPos);
    setAcOpen(false);
    setAcIndex(0);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  }

  function insertAtCaret(text: string, cursorOffset = text.length) {
    const el = input.current;
    const start = el ? el.selectionStart : formula.length;
    const end = el ? el.selectionEnd : formula.length;
    replaceRange(start, end, text, cursorOffset);
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!suggestions.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAcIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAcIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const item = suggestions[acIndex % suggestions.length];
      if (item) replaceRange(item.replaceStart, item.replaceEnd, item.insertText, item.cursorOffset);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setAcOpen(false);
    }
  };

  const refItems = useMemo(
    () => (category === "all" ? FORMULA_CATALOG : FORMULA_CATALOG.filter((entry) => entry.category === category)),
    [category],
  );
  const showPropsInRef = category === "all" || category === "property";
  const otherProps = useMemo(() => db.properties.filter((x) => x.id !== p.id), [db.properties, p.id]);

  const locale = intlLocale(currentLocale());

  const renderPreviewValue = (val: unknown) => {
    if (isFormulaRichText(val)) return <FormulaRichView value={val} />;
    if (val === null || val === undefined || val === "") return <span className="db-muted">{dt("empty")}</span>;
    if (typeof val === "string" && isDatabaseDate(val)) {
      return <span title={val}>{formatDateValue(val, { type: "date", dateFormat: "short" }, locale)}</span>;
    }
    const range = dateValue(val);
    if (range) {
      return (
        <span title={range.start + (range.end ? " → " + range.end : "")}>
          {formatDateValue(range, { type: "date", dateFormat: "short" }, locale)}
        </span>
      );
    }
    if (typeof val === "boolean") return <code>{String(val)}</code>;
    return <span>{formatValue(p, val, locale)}</span>;
  };

  const errorSnippet = !preview.ok && formula.length > 0
    ? (() => {
      const pos = Math.max(0, Math.min(formula.length, preview.pos));
      const from = Math.max(0, pos - 24);
      const to = Math.min(formula.length, pos + 24);
      return {
        before: formula.slice(from, pos),
        at: formula[pos] ?? " ",
        after: formula.slice(pos + 1, to),
      };
    })()
    : null;

  return (
    <div className="db-formula-wrap">
      {samplePool.length > 0 && (
        <div className="db-line db-formula-sample">
          <span className="db-label">{dt("sampleRow")}</span>
          <MenuSelect
            name={dt("sampleRow")}
            value={sampleRow?.id ?? ""}
            options={samplePool.map((r) => ({ value: r.id, label: rowTitle(db, r) || dt("untitled") }))}
            change={setSampleId}
          />
        </div>
      )}

      <div className="db-formula-editor">
        <textarea
          className="db-code"
          ref={input}
          rows={4}
          spellCheck={false}
          aria-label={dt("formula")}
          placeholder='e.g. if(prop("Done"), style("Complete", "b", "green"), "Open")'
          value={formula}
          onChange={(e) => {
            patch({ formula: e.target.value });
            setCaret(e.target.selectionStart);
            setAcOpen(true);
            setAcIndex(0);
          }}
          onClick={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyUp={(e) => {
            if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) {
              setCaret(e.currentTarget.selectionStart);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => setTimeout(() => setAcOpen(false), 120)}
        />
        {suggestions.length > 0 && (
          <div className="db-formula-ac" role="listbox" aria-label={dt("suggestions")}>
            {suggestions.map((item, idx) => (
              <button
                type="button"
                role="option"
                aria-selected={idx === acIndex % suggestions.length}
                data-active={idx === acIndex % suggestions.length || undefined}
                key={item.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  replaceRange(item.replaceStart, item.replaceEnd, item.insertText, item.cursorOffset);
                }}
                onMouseEnter={() => {
                  setAcIndex(idx);
                  if (item.entry) setFocusedEntry(item.entry);
                }}
              >
                {item.prop ? <Glyph p={item.prop} /> : <Sparkles size={13} aria-hidden />}
                <span className="db-formula-ac-name">{item.label}</span>
                <span className="db-formula-ac-detail truncate">{item.detail}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {preview.ok ? (
        <output className="db-formula-preview">
          <span className="db-label">{dt("preview")}</span>
          <span className="db-formula-preview-val">{renderPreviewValue(preview.value)}</span>
        </output>
      ) : (
        <div role="alert" className="db-formula-err">
          <div className="db-line">
            <AlertCircle size={14} aria-hidden />
            <span className="db-grow">{preview.error}</span>
            <span className="db-formula-err-pos">col {preview.pos + 1}</span>
          </div>
          {errorSnippet && (
            <code className="db-formula-err-code">
              {errorSnippet.before}
              <mark>{errorSnippet.at}</mark>
              {errorSnippet.after}
            </code>
          )}
        </div>
      )}

      <div className="db-formula-ref">
        <div className="db-formula-tabs" role="tablist" aria-label={dt("functions")}>
          {FORMULA_CATEGORIES.map((cat) => (
            <button
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              data-active={category === cat.id || undefined}
              className="db-formula-tab"
              key={cat.id}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>
        <div className="db-formula-panes">
          <div className="db-formula-list">
            {showPropsInRef &&
              otherProps.map((propItem) => (
                <button
                  type="button"
                  key={propItem.id}
                  className="db-formula-item"
                  onClick={() => insertAtCaret(propInsertString(db.properties, propItem))}
                  onMouseEnter={() => setFocusedEntry(FORMULA_CATALOG[0])}
                >
                  <Glyph p={propItem} />
                  <span className="truncate">{propItem.name}</span>
                  <span className="db-formula-kind">{typeLabel(propItem.type)}</span>
                </button>
              ))}
            {refItems.map((entry) => (
              <button
                type="button"
                key={entry.name}
                className="db-formula-item"
                data-active={focusedEntry.name === entry.name || undefined}
                onMouseEnter={() => setFocusedEntry(entry)}
                onFocus={() => setFocusedEntry(entry)}
                onClick={() => {
                  const spec = fnInsertSpec(entry.name);
                  insertAtCaret(spec.text, spec.offset);
                }}
              >
                <span className="db-code truncate">{entry.name}()</span>
                <span className="db-formula-kind">{entry.category}</span>
              </button>
            ))}
          </div>
          <div className="db-formula-doc">
            <code className="db-formula-sig">{focusedEntry.signature}</code>
            <p>{focusedEntry.description}</p>
            <div className="db-label">{dt("example")}</div>
            <code className="db-formula-ex">{focusedEntry.example}</code>
            <div className="db-line db-formula-doc-actions">
              <button
                type="button"
                onClick={() => {
                  const spec = fnInsertSpec(focusedEntry.name);
                  insertAtCaret(spec.text, spec.offset);
                }}
              >
                {dt("insert")}
              </button>
              <button type="button" onClick={() => insertAtCaret(focusedEntry.example)}>
                {dt("insertExample")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function NumberFormatControls({ p, patch, showBounds = false }: Props & { showBounds?: boolean }) {
  const invalidBounds =
    showBounds && p.numberMin !== undefined && p.numberMax !== undefined && p.numberMin > p.numberMax;
  return (
    <>
      <label>
        {dt("format")}
        <Choice
          name={dt("format")}
          options={["number", "integer", "percent", "currency"] as const}
          value={p.format ?? "number"}
          change={(format) => patch({ format })}
        />
      </label>
      {p.format === "currency" && (
        <label>
          {dt("currency")}
          <Choice
            raw
            name={dt("currency")}
            options={CURRENCIES}
            value={p.currency ?? "USD"}
            change={(currency) => patch({ currency })}
          />
        </label>
      )}
      <label>
        {dt("display")}
        <Choice
          name={dt("display")}
          options={["number", "bar", "ring"] as const}
          value={p.display ?? "number"}
          change={(display) => patch({ display })}
        />
      </label>
      {p.display && p.display !== "number" && (
        <>
          <label>
            {dt("divideBy")}
            <input
              type="number"
              min={0.01}
              step="any"
              value={p.max ?? 100}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                patch({ max: Number.isFinite(n) && n > 0 ? n : undefined });
              }}
            />
          </label>
          <label>
            {dt("color")}
            <Choice
              name={dt("color")}
              options={["primary", ...colors]}
              value={p.color ?? "primary"}
              change={(color) => patch({ color })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.showNumber !== false}
              onChange={(e) => patch({ showNumber: e.target.checked })}
            />
            {dt("showNumber")}
          </label>
        </>
      )}
      {showBounds && (
        <>
          <label>
            {dt("minValue")}
            <input
              type="number"
              step="any"
              placeholder={dt("none")}
              value={p.numberMin ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                patch({ numberMin: raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined });
              }}
            />
          </label>
          <label>
            {dt("maxValue")}
            <input
              type="number"
              step="any"
              placeholder={dt("none")}
              value={p.numberMax ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                patch({ numberMax: raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined });
              }}
            />
          </label>
          {invalidBounds && <small className="db-danger">{dt("minExceedsMax")}</small>}
        </>
      )}
    </>
  );
}

const ACTION_STEP_TYPES: readonly { type: DatabaseActionStep["type"]; key: string }[] = [
  { type: "edit_row", key: "actionEditProp" },
  { type: "add_row", key: "actionAddRow" },
  { type: "verify_row", key: "actionVerifyRow" },
  { type: "archive_row", key: "actionArchiveRow" },
  { type: "confirm", key: "actionConfirm" },
  { type: "open_page", key: "actionOpenPage" },
  { type: "notify", key: "actionNotify" },
];

function defaultStep(type: DatabaseActionStep["type"]): DatabaseActionStep {
  switch (type) {
    case "edit_row":
      return { type: "edit_row", mode: "set", props: {} };
    case "add_row":
      return { type: "add_row", databaseId: "self", props: {} };
    case "verify_row":
      return { type: "verify_row", state: "verified", days: 90 };
    case "archive_row":
      return { type: "archive_row" };
    case "confirm":
      return { type: "confirm", title: dt("confirmDefaultTitle") };
    case "open_page":
      return { type: "open_page", target: "this" };
    case "notify":
      return { type: "notify", message: dt("initial.done") };
  }
}

function ActionPropsEditor({
  propsMap,
  targetProperties,
  onChange,
}: {
  propsMap: Record<string, ActionPropValue>;
  targetProperties: DatabaseProperty[];
  onChange: (next: Record<string, ActionPropValue>) => void;
}) {
  const editable = targetProperties.filter((x) => !isComputed(x.type));
  const entries = Object.entries(propsMap);

  const setEntry = (oldKey: string, nextKey: string, nextVal: ActionPropValue) => {
    const copy: Record<string, ActionPropValue> = {};
    for (const [k, v] of Object.entries(propsMap)) {
      if (k === oldKey) copy[nextKey] = nextVal;
      else copy[k] = v;
    }
    onChange(copy);
  };

  const removeEntry = (key: string) => {
    const copy = { ...propsMap };
    delete copy[key];
    onChange(copy);
  };

  const addEntry = () => {
    const nextProp = editable.find((x) => !Object.hasOwn(propsMap, x.id)) ?? editable[0];
    if (!nextProp) return;
    onChange({ ...propsMap, [nextProp.id]: defaultActionPropValue(nextProp) });
  };

  return (
    <div className="db-action-props">
      {entries.map(([key, val]) => {
        const prop = editable.find((x) => x.id === key);
        const renderValueControl = () => {
          if (!prop) {
            return (
              <input
                className="db-grow"
                value={String(val ?? "")}
                onChange={(e) => setEntry(key, key, e.target.value)}
              />
            );
          }
          if (prop.type === "checkbox") {
            return (
              <Choice
                name={prop.name}
                options={["true", "false"] as const}
                value={val === true ? "true" : "false"}
                change={(v) => setEntry(key, key, v === "true")}
              />
            );
          }
          if (prop.options) {
            const cur = Array.isArray(val) ? String(val[0] ?? "") : String(val ?? "");
            return (
              <MenuSelect
                name={prop.name}
                value={cur}
                placeholder={dt("choose")}
                options={prop.options.map((o) => ({ value: o.id, label: o.name }))}
                change={(nextId) => setEntry(key, key, prop.type === "multi_select" ? (nextId ? [nextId] : []) : nextId)}
              />
            );
          }
          if (prop.type === "date") {
            const preset = val === "@today" || val === "@now" ? val : "custom";
            const dateStr =
              typeof val === "string" && val !== "@today" && val !== "@now"
                ? val
                : val && typeof val === "object" && "start" in val && typeof val.start === "string"
                  ? val.start
                  : "";
            return (
              <div className="db-line db-grow">
                <MenuSelect
                  name={prop.name}
                  value={preset}
                  options={[
                    { value: "@today", label: "@today" },
                    { value: "@now", label: "@now" },
                    { value: "custom", label: dt("customDate") },
                  ]}
                  change={(v) => setEntry(key, key, v === "custom" ? dayKey() : (v as "@today" | "@now"))}
                />
                {preset === "custom" && (
                  <input
                    type="date"
                    value={dateStr.slice(0, 10)}
                    onChange={(e) => setEntry(key, key, e.target.value ? { start: e.target.value } : null)}
                  />
                )}
              </div>
            );
          }
          if (prop.type === "person") {
            return (
              <MenuSelect
                name={prop.name}
                value={val === "@me" ? "@me" : ""}
                options={[
                  { value: "@me", label: "@me" },
                  { value: "", label: dt("clear") },
                ]}
                change={(v) => setEntry(key, key, v === "@me" ? "@me" : [])}
              />
            );
          }
          if (prop.type === "verification") {
            const state = typeof val === "object" && val !== null && "state" in val && val.state === "verified" ? "verified" : "unverified";
            return (
              <MenuSelect
                name={prop.name}
                value={state}
                options={[
                  { value: "verified", label: dt("verified") },
                  { value: "unverified", label: dt("unverified") },
                ]}
                change={(nextState) =>
                  setEntry(
                    key,
                    key,
                    nextState === "verified" ? { state: "verified", start: new Date().toISOString() } : { state: "unverified" },
                  )
                }
              />
            );
          }
          if (prop.type === "number") {
            return (
              <input
                type="number"
                step="any"
                className="db-grow"
                value={typeof val === "number" ? val : ""}
                onChange={(e) => setEntry(key, key, e.target.value.trim() ? Number(e.target.value) : null)}
              />
            );
          }
          return (
            <input
              className="db-grow"
              placeholder="@now, @today, @me…"
              value={String(val ?? "")}
              onChange={(e) => setEntry(key, key, e.target.value)}
            />
          );
        };

        return (
          <div className="db-line db-action-prop-row" key={key}>
            <PropertyChoice
              name={dt("property")}
              value={key}
              options={editable}
              change={(nextId) => {
                if (nextId === key || Object.hasOwn(propsMap, nextId)) return;
                const nextProp = editable.find((x) => x.id === nextId);
                setEntry(key, nextId, defaultActionPropValue(nextProp));
              }}
            />
            {renderValueControl()}
            <button type="button" title={dt("remove")} onClick={() => removeEntry(key)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
      {editable.length > 0 && (
        <button type="button" className="db-action" onClick={addEntry}>
          <Plus size={14} />
          {dt("setProperty")}
        </button>
      )}
    </div>
  );
}

function ButtonActionsBuilder({ p, patch }: Props) {
  const { db, choices, note, related } = useDb();
  const steps = p.actions ?? [];

  const updateStep = (index: number, next: DatabaseActionStep) => {
    patch({ actions: steps.map((s, i) => (i === index ? next : s)) });
  };
  const removeStep = (index: number) => {
    patch({ actions: steps.filter((_, i) => i !== index) });
  };
  const moveStep = (from: number, to: number) => {
    patch({ actions: moved(steps, from, to) });
  };

  return (
    <div className="db-action-builder">
      <label>
        {dt("buttonLabel")}
        <input
          placeholder={p.name || dt("button")}
          value={p.buttonLabel ?? ""}
          onChange={(e) => patch({ buttonLabel: e.target.value })}
        />
      </label>
      <label>
        {dt("color")}
        <Choice
          name={dt("color")}
          options={["primary", ...colors]}
          value={p.buttonColor ?? "primary"}
          change={(buttonColor) => patch({ buttonColor })}
        />
      </label>

      <div className="db-label">{dt("steps")}</div>
      {steps.map((step, i) => {
        const meta = ACTION_STEP_TYPES.find((x) => x.type === step.type);
        return (
          <div className="db-action-card" key={i}>
            <div className="db-line db-action-card-head">
              <span className="db-action-step-num">{i + 1}</span>
              <strong className="db-grow">{meta ? dt(meta.key) : step.type}</strong>
              <Reorder i={i} n={steps.length} move={(to) => moveStep(i, to)} />
              <button type="button" title={dt("remove")} onClick={() => removeStep(i)}>
                <X size={14} />
              </button>
            </div>

            {step.type === "edit_row" && (
              <>
                <label>
                  {dt("mode")}
                  <Choice
                    name={dt("mode")}
                    options={["set", "add", "remove"] as const}
                    value={step.mode ?? "set"}
                    change={(mode) => updateStep(i, { ...step, mode })}
                  />
                </label>
                <ActionPropsEditor
                  propsMap={step.props}
                  targetProperties={db.properties}
                  onChange={(nextProps) => updateStep(i, { ...step, props: nextProps })}
                />
              </>
            )}

            {step.type === "add_row" && (() => {
              const isSelf = !step.databaseId || step.databaseId === "self";
              const targetDb = isSelf ? db : related[step.databaseId!];
              return (
                <>
                  <label>
                    {dt("database")}
                    <MenuSelect
                      name={dt("database")}
                      value={step.databaseId ?? "self"}
                      options={[
                        { value: "self", label: dt("thisDatabase") },
                        ...choices
                          .filter((n) => n.id !== note.id)
                          .map((n) => ({ value: n.id, label: n.title || dt("untitled") })),
                      ]}
                      change={(databaseId) =>
                        updateStep(i, {
                          ...step,
                          databaseId,
                          templateId: undefined,
                          props: {},
                        })
                      }
                    />
                  </label>
                  {isSelf && db.templates.length > 0 && (
                    <label>
                      {dt("template")}
                      <MenuSelect
                        name={dt("template")}
                        value={step.templateId ?? ""}
                        options={[
                          { value: "", label: dt("default") },
                          ...db.templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
                        ]}
                        change={(v) => updateStep(i, { ...step, templateId: v || undefined })}
                      />
                    </label>
                  )}
                  {targetDb && (
                    <ActionPropsEditor
                      propsMap={step.props ?? {}}
                      targetProperties={targetDb.properties}
                      onChange={(nextProps) => updateStep(i, { ...step, props: nextProps })}
                    />
                  )}
                </>
              );
            })()}

            {step.type === "verify_row" && (
              <>
                <label>
                  {dt("state")}
                  <Choice
                    name={dt("state")}
                    options={["verified", "unverified"] as const}
                    value={step.state}
                    change={(state) => updateStep(i, { ...step, state })}
                  />
                </label>
                {step.state === "verified" && (
                  <label>
                    {dt("duration")}
                    <MenuSelect
                      name={dt("duration")}
                      value={step.days == null ? "" : String(step.days)}
                      options={VERIFY_DEFAULT_OPTIONS.map((o) => ({ value: o.value, label: dt(o.key) }))}
                      change={(v) => updateStep(i, { ...step, days: v ? Number(v) : null })}
                    />
                  </label>
                )}
              </>
            )}

            {step.type === "archive_row" && <small>{dt("archiveCurrentRow")}</small>}

            {step.type === "confirm" && (
              <>
                <label>
                  {dt("title")}
                  <input
                    value={step.title}
                    onChange={(e) => updateStep(i, { ...step, title: e.target.value })}
                  />
                </label>
                <label>
                  {dt("description")}
                  <input
                    value={step.body ?? ""}
                    onChange={(e) => updateStep(i, { ...step, body: e.target.value || undefined })}
                  />
                </label>
              </>
            )}

            {step.type === "open_page" && (() => {
              const mode = step.target === "this" || step.target === "created" ? step.target : "custom";
              const unsafe = !isSafeOpenTarget(step.target);
              return (
                <>
                  <label>
                    {dt("target")}
                    <MenuSelect
                      name={dt("target")}
                      value={mode}
                      options={[
                        { value: "this", label: dt("thisPage") },
                        { value: "created", label: dt("createdPage") },
                        { value: "custom", label: dt("customUrlOrPath") },
                      ]}
                      change={(v) =>
                        updateStep(i, { ...step, target: v === "custom" ? "https://" : v })
                      }
                    />
                  </label>
                  {mode === "custom" && (
                    <label>
                      {dt("url")}
                      <input
                        placeholder="https://example.org"
                        value={step.target}
                        onChange={(e) => updateStep(i, { ...step, target: e.target.value })}
                      />
                    </label>
                  )}
                  {unsafe && <small className="db-danger">{dt("unsafeTarget")}</small>}
                </>
              );
            })()}

            {step.type === "notify" && (
              <label>
                {dt("message")}
                <input
                  value={step.message}
                  onChange={(e) => updateStep(i, { ...step, message: e.target.value })}
                />
              </label>
            )}
          </div>
        );
      })}

      <Pop
        label={dt("addStep")}
        classes="db-action"
        body={(close) => (
          <>
            {ACTION_STEP_TYPES.map((item) => (
              <button
                type="button"
                className="db-action"
                key={item.type}
                onClick={() => {
                  patch({ actions: [...steps, defaultStep(item.type)] });
                  close();
                }}
              >
                <Plus size={14} />
                {dt(item.key)}
              </button>
            ))}
          </>
        )}
      >
        <Plus size={15} />
        {dt("addStep")}
      </Pop>
    </div>
  );
}

function Controls({ p, patch }: Props) {
  const { choices, note, db, target } = useDb();
  const rel = db.properties.find((x) => x.id === p.relationId);
  const relTarget = p.type === "relation" ? target(p) : undefined;

  switch (p.type) {
    case "status":
    case "select":
    case "multi_select":
      return <Options p={p} patch={patch} />;

    case "formula":
      return (
        <>
          <Formula p={p} patch={patch} />
          <details className="db-prop-more">
            <summary>{dt("numberFormat")}</summary>
            <NumberFormatControls p={p} patch={patch} />
          </details>
        </>
      );

    case "unique_id":
      return (
        <label>
          {dt("prefix")}
          <input value={p.prefix ?? ""} onChange={(e) => patch({ prefix: e.target.value })} />
        </label>
      );

    case "title":
    case "text":
    case "url":
    case "email":
    case "phone":
      return (
        <label>
          <input type="checkbox" checked={!!p.wrap} onChange={(e) => patch({ wrap: e.target.checked })} />
          {dt("wrap")}
        </label>
      );

    case "date":
    case "created_time":
    case "last_edited_time": {
      const tzOptions = [
        { value: "", label: dt("default") },
        ...[
          ...new Set([
            ...COMMON_TIMEZONES,
            ...(p.timeZone && !COMMON_TIMEZONES.includes(p.timeZone as (typeof COMMON_TIMEZONES)[number]) ? [p.timeZone] : []),
          ]),
        ].map((tz) => ({ value: tz, label: tz })),
      ];
      return (
        <>
          <label>
            {dt("dateFormat")}
            <MenuSelect
              name={dt("dateFormat")}
              value={p.dateFormat ?? (p.type === "date" ? "short" : "short")}
              options={DATE_FORMATS.map((f) => ({ value: f, label: DATE_FORMAT_LABELS[f] }))}
              change={(v) => patch({ dateFormat: v as DatabaseProperty["dateFormat"] })}
            />
          </label>
          <label>
            {dt("timeFormat")}
            <MenuSelect
              name={dt("timeFormat")}
              value={p.timeFormat ?? "12_hour"}
              options={TIME_FORMATS.map((f) => ({ value: f, label: TIME_FORMAT_LABELS[f] }))}
              change={(v) => patch({ timeFormat: v as DatabaseProperty["timeFormat"] })}
            />
          </label>
          <label>
            {dt("timeZone")}
            <MenuSelect
              name={dt("timeZone")}
              value={p.timeZone ?? ""}
              options={tzOptions}
              change={(v) => patch({ timeZone: v || undefined })}
            />
          </label>
          {p.type === "date" && (
            <label>
              <input
                type="checkbox"
                checked={p.showInAgenda !== false}
                onChange={(e) => patch({ showInAgenda: e.target.checked })}
              />
              {dt("showInAgenda")}
            </label>
          )}
        </>
      );
    }

    case "relation": {
      const targetShowable = (relTarget?.properties ?? []).filter((x) => x.type !== "title" && x.type !== "button");
      const shownSet = new Set(p.showProperties ?? []);
      return (
        <>
          <label>
            {dt("database")}
            <MenuSelect
              name={dt("database")}
              value={p.databaseId ?? "self"}
              options={[
                { value: "self", label: dt("thisDatabase") },
                ...choices
                  .filter((n) => n.id !== note.id)
                  .map((n) => ({ value: n.id, label: n.title || dt("untitled") })),
              ]}
              change={(databaseId) =>
                patch({ databaseId, inverseId: undefined, inverseName: undefined, showProperties: undefined })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!p.inverseId}
              onChange={(e) =>
                patch(
                  e.target.checked
                    ? { inverseId: databaseId(), inverseName: note.title || dt("related") }
                    : { inverseId: undefined, inverseName: undefined },
                )
              }
            />
            {dt("twoWay")}
          </label>
          {p.inverseId && (
            <label>
              {dt("inverse")}
              <input value={p.inverseName ?? ""} onChange={(e) => patch({ inverseName: e.target.value })} />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={p.limit === 1}
              onChange={(e) => patch({ limit: e.target.checked ? 1 : undefined })}
            />
            {dt("limitToOnePage")}
          </label>
          {targetShowable.length > 0 && (
            <details className="db-prop-more">
              <summary>{dt("showPropertiesOnLinks")}</summary>
              <div className="db-checklist">
                {targetShowable.map((tp) => (
                  <label key={tp.id}>
                    <input
                      type="checkbox"
                      checked={shownSet.has(tp.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...shownSet, tp.id]
                          : [...shownSet].filter((id) => id !== tp.id);
                        patch({ showProperties: next.length ? next : undefined });
                      }}
                    />
                    <Glyph p={tp} />
                    <span className="truncate">{tp.name}</span>
                  </label>
                ))}
              </div>
            </details>
          )}
        </>
      );
    }

    case "rollup":
      return (
        <>
          <label>
            {dt("relation")}
            <PropertyChoice
              name={dt("relation")}
              value={p.relationId}
              options={db.properties.filter((x) => x.type === "relation")}
              change={(relationId) => patch({ relationId, targetId: undefined })}
            />
          </label>
          <label>
            {dt("property")}
            <PropertyChoice
              name={dt("property")}
              value={p.targetId}
              options={rel ? target(rel)?.properties ?? [] : []}
              change={(targetId) => patch({ targetId })}
            />
          </label>
          <label>
            {dt("calculate")}
            <Choice
              name={dt("calculate")}
              value={p.aggregation ?? "show_original"}
              options={AGGREGATIONS.filter((x) => x !== "none")}
              change={(aggregation) => patch({ aggregation })}
            />
          </label>
          <details className="db-prop-more">
            <summary>{dt("numberFormat")}</summary>
            <NumberFormatControls p={p} patch={patch} />
          </details>
        </>
      );

    case "number":
      return <NumberFormatControls p={p} patch={patch} showBounds />;

    case "person":
      return (
        <>
          <label>
            <input
              type="checkbox"
              checked={p.limit === 1}
              onChange={(e) => patch({ limit: e.target.checked ? 1 : undefined })}
            />
            {dt("limitToOnePerson")}
          </label>
          <label>
            {dt("default")}
            <MenuSelect
              name={dt("default")}
              value={p.defaultPerson ?? ""}
              options={[
                { value: "", label: dt("none") },
                { value: "created_by", label: dt("created_by") },
                ...(db.people ?? []).map((person) => ({ value: person.id, label: person.name })),
              ]}
              change={(v) => patch({ defaultPerson: v || undefined })}
            />
          </label>
        </>
      );

    case "button":
      return <ButtonActionsBuilder p={p} patch={patch} />;

    case "verification":
      return (
        <>
          <label>
            {dt("defaultExpiry")}
            <MenuSelect
              name={dt("defaultExpiry")}
              value={p.verificationDefaultDays == null ? "" : String(p.verificationDefaultDays)}
              options={VERIFY_DEFAULT_OPTIONS.map((o) => ({ value: o.value, label: dt(o.key) }))}
              change={(v) => patch({ verificationDefaultDays: v ? Number(v) : null })}
            />
          </label>
          <label>
            {dt("ownerProperty")}
            <PropertyChoice
              nullable
              name={dt("ownerProperty")}
              value={p.ownerPropertyId}
              options={db.properties.filter((x) => ["person", "created_by", "last_edited_by"].includes(x.type))}
              change={(v) => patch({ ownerPropertyId: v || undefined })}
            />
          </label>
        </>
      );

    default:
      return null;
  }
}

export interface PropertyDialogProps {
  original?: DatabaseProperty;
  property?: DatabaseProperty | null;
  open?: boolean;
  close?: () => void;
  onClose?: () => void;
  initialType?: PropertyType;
  initialName?: string;
}

function PropertyDialogInner({
  original,
  onClose,
  initialType,
  initialName,
}: {
  original?: DatabaseProperty;
  onClose: () => void;
  initialType?: PropertyType;
  initialName?: string;
}) {
  const { db, update } = useDb();
  const [p, set] = useState<DatabaseProperty>(() => {
    if (original) return original;
    const type = initialType ?? "text";
    const init: DatabaseProperty = { id: databaseId(), name: initialName ?? "", type };
    if (type === "status") {
      init.options = emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group!) }));
    }
    if (type === "relation") init.databaseId = "self";
    if (type === "formula") init.formula = "0";
    if (type === "button") init.actions = [];
    return init;
  });

  const patch = (data: Partial<DatabaseProperty>) => set((x) => ({ ...x, ...data }));

  const invalidNumberBounds =
    p.type === "number" && p.numberMin !== undefined && p.numberMax !== undefined && p.numberMin > p.numberMax;
  const invalidOptions = Boolean(p.options && p.options.some((o) => !o.name.trim()));
  const invalidButtonSteps =
    p.type === "button"
    && (p.actions ?? []).some(
      (step) =>
        (step.type === "confirm" && !step.title.trim())
        || (step.type === "open_page" && !isSafeOpenTarget(step.target)),
    );

  /** What to write: only the fields changed here, unless the new type replaced them all. */
  const edited = (d: DatabaseDoc): Partial<DatabaseProperty> => {
    const now = d.properties.find((x) => x.id === p.id);
    if (!original || !now || original.type !== p.type) return p;
    const merged = mergeProperty(original, p, now);
    const cleared = Object.keys(now).filter((key) => !(key in merged)).map((key) => [key, undefined]);
    return { ...merged, ...Object.fromEntries(cleared) };
  };

  const save = () => {
    if (original && original.type !== p.type && db.rows.length && !confirm(dt("typeWarning"))) return;
    if (update((d) => (original ? editProperty(d, p.id, edited(d)) : addProperty(d, p)))) onClose();
  };

  const isWide = p.type === "formula" || p.type === "button";

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={"db-dialog db-ui" + (isWide ? " db-dialog-wide" : "")} aria-describedby={undefined}>
        <DialogTitle>{dt(original ? "editProperty" : "addProperty")}</DialogTitle>
        <div className="db-line">
          <Glyph p={p} />
          <input
            className="db-grow"
            aria-label={dt("name")}
            placeholder={dt("name")}
            value={p.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </div>
        {p.type !== "title" && (
          <label>
            {dt("type")}
            <Choice
              name={dt("type")}
              value={p.type}
              options={PROPERTY_TYPES.filter((x) => x !== "title")}
              change={(type) => {
                const options =
                  type === "status"
                    ? emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group!) }))
                    : ["select", "multi_select"].includes(type)
                      ? p.options ?? []
                      : undefined;
                set({
                  id: p.id,
                  name: p.name,
                  type,
                  options,
                  ...(type === "relation" ? { databaseId: "self" } : {}),
                  ...(type === "formula" ? { formula: "0" } : {}),
                  ...(type === "button" ? { buttonLabel: p.name || dt("button"), actions: [] } : {}),
                });
              }}
            />
          </label>
        )}
        <Controls p={p} patch={patch} />
        <div className="db-line db-end">
          {original && original.type !== "title" && (
            <button
              type="button"
              className="db-danger mr-auto"
              onClick={() => {
                if (confirm(dt("deleteProperty")) && update((d) => removeProperty(d, p.id))) onClose();
              }}
            >
              <Trash2 size={16} />
              {dt("delete")}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {dt("cancel")}
          </button>
          <button
            type="button"
            className="db-primary"
            disabled={
              !p.name.trim()
              || (p.type === "rollup" && !p.targetId)
              || invalidNumberBounds
              || invalidOptions
              || invalidButtonSteps
            }
            onClick={save}
          >
            {dt("save")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PropertyDialog({
  original,
  property,
  open,
  close,
  onClose,
  initialType,
  initialName,
}: PropertyDialogProps) {
  const isOpen = open ?? true;
  if (!isOpen) return null;
  const resolved = property ?? original ?? undefined;
  const handleClose = onClose ?? close ?? (() => {});
  return (
    <PropertyDialogInner
      key={resolved?.id ?? `new:${initialType ?? "text"}`}
      original={resolved}
      onClose={handleClose}
      initialType={initialType}
      initialName={initialName}
    />
  );
}
