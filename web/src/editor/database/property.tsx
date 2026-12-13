import { useRef, useState } from "react";
import { Plus, Search, Trash2, X, Type } from "lucide-react";
import { Dialog, DialogTitle, DialogContent } from "@/components/ui/dialog";
import {
  addProperty,
  editProperty,
  removeProperty,
  AGGREGATIONS,
  PROPERTY_TYPES,
  databaseId,
  emptyDatabase,
  type DatabaseOption,
} from "../../../../src/core/database.ts";
import { evaluateFormula, FORMULA_FUNCTIONS } from "../../../../src/core/database-formula.ts";
import { Choice, colors, dt, Glyph, moved, PropertyChoice, Reorder, tone, useDb, type DatabaseProperty, type PropertyType, glyphs, Pop } from "./shared";

const types: PropertyType[] = [
  "text", "number", "select", "multi_select", "status", "date", "files", "checkbox", "url",
  "email", "phone", "relation", "rollup", "formula", "created_time", "last_edited_time", "unique_id",
];
const typeLabel = (type: PropertyType) => dt(type === "files" ? "filesMedia" : type === "unique_id" ? "id" : type);

function TypePicker({ close }: { close: () => void }) {
  const { db, property, update } = useDb();
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const shown = types.filter((type) => (typeLabel(type) + " " + dt(type)).toLowerCase().includes(query.trim().toLowerCase()));
  function add(type: PropertyType) {
    const base = name.trim() || typeLabel(type);
    let value = base;
    for (let i = 2; db.properties.some(p => p.name.toLowerCase() === value.toLowerCase()); i++) value = base + " " + i;
    const item: DatabaseProperty = { id: databaseId(), name: value, type };
    if (type === "status") item.options = emptyDatabase().properties[1].options?.map(o => ({ ...o, name: dt(o.group!) }));
    if (type === "relation") item.databaseId = "self";
    if (type === "formula") item.formula = "0";
    if (!update((d) => addProperty(d, item))) return;
    close();
    if (["relation", "rollup", "formula"].includes(type)) property(item);
  }
  return (
    <div className="db-type-picker" onKeyDown={e => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing && shown.length) {
        e.preventDefault();
        add(shown[0]);
      }
    }}>
      <div className="db-line">
        <Type size={17} />
        <input autoFocus placeholder={dt("propertyName")} aria-label={dt("propertyName")} value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="db-line">
        <Search size={15} />
        <input placeholder={dt("selectType")} aria-label={dt("selectType")} value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <div className="db-types">
        {shown.map(type => {
          const Icon = glyphs[type];
          return <button className="db-action" key={type} onClick={() => add(type)}><Icon size={16} />{typeLabel(type)}</button>;
        })}
        {!shown.length && <span className="db-muted">{dt("noResults")}</span>}
      </div>
    </div>
  );
}

export function AddProperty({ compact = false }: { compact?: boolean }) {
  return (
    <Pop label={dt("addProperty")} classes={compact ? "db-plus" : "db-add"} contentClass="db-picker-pop"
      align={compact ? "end" : "start"} body={(close) => <TypePicker close={close} />}>
      <Plus size={16} />{!compact && dt("addProperty")}
    </Pop>
  );
}

type Props = { p: DatabaseProperty; patch: (data: Partial<DatabaseProperty>) => void };
function Options({ p, patch }: Props) {
  const list = p.options ?? [];
  function set(o: DatabaseOption, change: Partial<DatabaseOption>) {
    patch({ options: list.map((item) => (item === o ? { ...o, ...change } : item)) });
  }
  return (
    <>
      <div className="db-label">{dt("options")}</div>
      {list.map((o, i) => (
        <div className="db-line db-option" key={o.id}>
          <select
            aria-label={dt("color")}
            style={{ color: tone(o.color) }}
            value={o.color}
            onChange={(e) => set(o, { color: e.target.value })}
          >
            {colors.map((c) => (
              <option value={c} key={c} style={{ color: tone(c) }}>
                ● {dt(c)}
              </option>
            ))}
          </select>
          <input aria-label={dt("name")} className="db-grow" value={o.name} onChange={(e) => set(o, { name: e.target.value })} />
          {p.type === "status" && (
            <Choice
              name={dt("group")}
              options={["todo", "in_progress", "complete"] as const}
              value={o.group ?? "todo"}
              change={(group) => set(o, { group })}
            />
          )}
          <Reorder i={i} n={list.length} move={(to) => patch({ options: moved(list, i, to) })} />
          <button title={dt("remove")} onClick={() => patch({ options: list.filter((x) => x !== o) })}>
            <X size={15} />
          </button>
        </div>
      ))}
      <button
        className="db-action"
        onClick={() =>
          patch({
            options: [...list, { id: databaseId(), name: "", group: "todo", color: colors[(list.length + 1) % colors.length] }],
          })
        }
      >
        <Plus size={16} />
        {dt("addOption")}
      </button>
    </>
  );
}

function Formula({ p, patch }: Props) {
  const { db, result } = useDb();
  const input = useRef<HTMLTextAreaElement>(null);
  const formula = p.formula ?? "";
  const preview = evaluateFormula(formula, (name) => {
    const prop = db.properties.find((x) => x.id === name) ?? db.properties.find((x) => x.name === name);
    if (name === p.name || name === p.id) throw Error("#CYCLE!");
    if (!prop) throw Error(dt("unknownProperty") + " " + name);
    return result.values[result.rows[0]?.id]?.[prop.id] ?? null;
  });
  function insert(text: string) {
    const el = input.current!;
    const pos = el.selectionStart;
    patch({ formula: formula.slice(0, pos) + text + formula.slice(el.selectionEnd) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos + text.length, pos + text.length);
    });
  }
  return (
    <>
      <textarea
        className="db-code"
        ref={input}
        rows={4}
        aria-label={dt("formula")}
        value={formula}
        onChange={(e) => patch({ formula: e.target.value })}
      />
      <output className={preview.ok ? "db-muted" : "db-overdue"}>
        {preview.ok ? dt("preview") + "  " + JSON.stringify(preview.value) : preview.error + " · " + (preview.pos + 1)}
      </output>
      <div className="db-chips">
        {db.properties
          .filter((x) => x.id !== p.id)
          .map((x) => (
            <button
              key={x.id}
              onClick={() =>
                insert(
                  "prop(" +
                    JSON.stringify(db.properties.some((other) => other.id === x.name && other.id !== x.id) ? x.id : x.name) +
                    ")"
                )
              }
            >
              <Glyph p={x} />
              {x.name}
            </button>
          ))}
      </div>
      <details>
        <summary>{dt("functions")}</summary>
        <div className="db-chips db-code">
          {FORMULA_FUNCTIONS.map((f) => (
            <button key={f} onClick={() => insert(f.slice(0, f.indexOf("(") + 1))}>
              {f}
            </button>
          ))}
        </div>
      </details>
    </>
  );
}

function Controls({ p, patch }: Props) {
  const { choices, note, db, target } = useDb();
  const rel = db.properties.find((x) => x.id === p.relationId);
  switch (p.type) {
    case "status":
    case "select":
    case "multi_select":
      return <Options p={p} patch={patch} />;
    case "formula":
      return <Formula p={p} patch={patch} />;
    case "unique_id":
      return (
        <label>
          {dt("prefix")}
          <input value={p.prefix ?? ""} onChange={(e) => patch({ prefix: e.target.value })} />
        </label>
      );
    case "title":
    case "text":
      return (
        <label>
          <input type="checkbox" checked={!!p.wrap} onChange={(e) => patch({ wrap: e.target.checked })} />
          {dt("wrap")}
        </label>
      );
    case "relation":
      return (
        <>
          <label>
            {dt("database")}
            <select
              value={p.databaseId ?? "self"}
              onChange={(e) => patch({ databaseId: e.target.value, inverseId: undefined, inverseName: undefined })}
            >
              <option value="self">{dt("thisDatabase")}</option>
              {choices
                .filter((n) => n.id !== note.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title || dt("untitled")}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!p.inverseId}
              onChange={(e) =>
                patch(
                  e.target.checked
                    ? { inverseId: databaseId(), inverseName: note.title || dt("related") }
                    : { inverseId: undefined, inverseName: undefined }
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
        </>
      );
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
        </>
      );
    case "number":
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
            <Choice
              raw
              name={dt("currency")}
              options={["USD", "EUR", "BRL", "CAD", "GBP"] as const}
              value={p.currency ?? "USD"}
              change={(currency) => patch({ currency })}
            />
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
                {dt("target")}
                <input type="number" min={0.01} value={p.max ?? 100} onChange={(e) => patch({ max: e.target.valueAsNumber })} />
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
                <input type="checkbox" checked={p.showNumber !== false} onChange={(e) => patch({ showNumber: e.target.checked })} />
                {dt("showNumber")}
              </label>
            </>
          )}
        </>
      );
  }
}
export function PropertyDialog({ original, close }: { original?: DatabaseProperty; close: () => void }) {
  const { db, update } = useDb();
  const [p, set] = useState<DatabaseProperty>(() => original ?? { id: databaseId(), name: "", type: "text" });
  const patch = (data: Partial<DatabaseProperty>) => set((x) => ({ ...x, ...data }));
  const save = () => {
    if (original && original.type !== p.type && db.rows.length && !confirm(dt("typeWarning"))) return;
    if (update((d) => (original ? editProperty(d, p.id, p) : addProperty(d, p)))) close();
  };
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="db-dialog db-ui" aria-describedby={undefined}>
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
                set({ id: p.id, name: p.name, type, options, ...(type === "relation" ? { databaseId: "self" } : {}) });
              }}
            />
          </label>
        )}
        <Controls p={p} patch={patch} />
        <div className="db-line db-end">
          {original && original.type !== "title" && (
            <button
              className="db-danger mr-auto"
              onClick={() => {
                if (confirm(dt("deleteProperty")) && update((d) => removeProperty(d, p.id))) close();
              }}
            >
              <Trash2 size={16} />
              {dt("delete")}
            </button>
          )}
          <button onClick={close}>{dt("cancel")}</button>
          <button className="db-primary" disabled={!p.name.trim() || (p.type === "rollup" && !p.targetId)} onClick={save}>
            {dt("save")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
