import { useState } from "react";
import { Search, Type } from "lucide-react";
import { addProperty, databaseId, emptyDatabase, uniquePropertyName } from "../../../../../src/core/database.ts";
import { dt, glyphs, useDb, type DatabaseProperty, type PropertyType } from "../shared";
import { ADDABLE_TYPES, NEEDS_CONFIG_TYPES, typeLabel } from "./constants";

export function TypePicker({ close, onAdded }: { close: () => void; onAdded?: (p: DatabaseProperty) => void }) {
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
