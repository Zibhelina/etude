import { useState } from "react";
import { Eye, EyeOff, GripVertical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { purgeDeletedProperty, restoreProperty } from "../../../../../src/core/database.ts";
import { dt, fieldOrder, Glyph, moved, Reorder, useDb } from "../shared";
import { copy } from "./filter-model";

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
