import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AlertCircle, Sparkles } from "lucide-react";
import { currentLocale, intlLocale } from "@/lib/i18n";
import { isDatabaseDate, rowTitle } from "../../../../../src/core/database.ts";
import {
  evaluateFormula,
  FORMULA_CATALOG,
  isFormulaRichText,
  type FormulaCatalogCategory,
  type FormulaCatalogEntry,
  type FormulaRowRef,
} from "../../../../../src/core/database-formula.ts";
import { formatDateValue, formatValue } from "../../../../../src/core/database-query.ts";
import { verificationStatus } from "../../../../../src/core/database-structure.ts";
import { dateValue, FormulaRichView } from "../cell";
import { dayKey, dt, Glyph, MenuSelect, useDb, type DatabaseProperty, type DatabaseRow } from "../shared";
import { FORMULA_CATEGORIES, type Props, foldText, typeLabel } from "./constants";
import { computeFormulaAutocomplete, fnInsertSpec, propInsertString } from "./formula-autocomplete";

export function Formula({ p, patch }: Props) {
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
