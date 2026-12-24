import { useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Archive, Copy, Pencil, Trash2, X } from "lucide-react";
import { archiveRows, deleteRows, isComputed, updateRows } from "../../../../../src/core/database.ts";
import { deleteRowsWithSubitems, duplicateRowWithSubitems, subitemDescendants } from "../../../../../src/core/database-structure.ts";
import { dt, Glyph, Pop, useDb, type DatabaseProperty, type DatabaseRow, type CellValue } from "../shared";
import { Field } from "../cell";
import { BULK_DRAFT_TYPES } from "./cell-input";

function BulkField({
  properties,
  apply,
  close,
}: {
  properties: DatabaseProperty[];
  apply: (props: Record<string, CellValue>) => void;
  close: () => void;
}) {
  const [p, set] = useState<DatabaseProperty>();
  const [value, change] = useState<CellValue>(null);
  const [draft, setDraft] = useState("");

  if (!p) {
    return (
      <>
        {properties
          .filter((x) => !isComputed(x.type))
          .map((x) => (
            <button
              key={x.id}
              onClick={() => {
                set(x);
                setDraft("");
                change(null);
              }}
            >
              <Glyph p={x} />
              {x.name}
            </button>
          ))}
      </>
    );
  }

  // Never commit text/number/url/email/phone on blur — require explicit Apply or Enter.
  if (BULK_DRAFT_TYPES.has(p.type)) {
    const trimmed = draft.trim();
    const invalidNumber = p.type === "number" && trimmed !== "" && !Number.isFinite(Number(trimmed));
    const commit = () => {
      if (invalidNumber) return;
      const next: CellValue = p.type === "number" ? (trimmed ? Number(trimmed) : null) : draft;
      apply({ [p.id]: next });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Enter" && (!e.shiftKey || p.type !== "text")) {
        e.preventDefault();
        commit();
      }
    };
    return (
      <>
        <div className="db-label">{p.name}</div>
        {p.type === "text" ? (
          <textarea
            autoFocus
            rows={2}
            aria-label={p.name}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
        ) : (
          <input
            autoFocus
            type={p.type === "number" ? "number" : "text"}
            step={p.type === "number" ? "any" : undefined}
            aria-label={p.name}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
        )}
        <div className="db-line db-end">
          <button type="button" onClick={close}>
            {dt("cancel")}
          </button>
          <button type="button" className="db-primary" disabled={invalidNumber} onClick={commit}>
            {dt("apply")}
          </button>
        </div>
      </>
    );
  }

  const multiple =
    p.type === "multi_select" ||
    p.type === "files" ||
    ((p.type === "relation" || p.type === "person") && p.limit !== 1);
  return (
    <>
      <Field p={p} value={value} close={close} change={(v) => (multiple ? change(v) : apply({ [p.id]: v }))} />
      {multiple && (
        <button className="db-primary" onClick={() => apply({ [p.id]: value })}>
          {dt("apply")}
        </button>
      )}
    </>
  );
}

export function Bulk({ rows, clear }: { rows: DatabaseRow[]; clear: () => void }) {
  const { mutate, db, duplicate } = useDb();

  const operate = (action: "archive" | "delete" | DatabaseRow["props"]) => {
    const ids = new Set(rows.map((r) => r.id));
    if (action === "delete") {
      const hasSub = !!db.subitems?.enabled && subitemDescendants(db, ids).size > 0;
      if (!confirm(dt(hasSub ? "deleteRowsWithSubitems" : "deleteRows"))) return;
    }
    if (
      mutate((d, { actor }) => {
        if (action === "delete") return d.subitems?.enabled ? deleteRowsWithSubitems(d, ids) : deleteRows(d, ids);
        if (action === "archive") return archiveRows(d, ids, actor);
        const beforeById = new Map(d.rows.filter((r) => ids.has(r.id)).map((r) => [r.id, r]));
        const changedProps = Object.keys(action);
        const next = updateRows(d, ids, { props: action }, actor);
        return {
          doc: next,
          editedRows: [...beforeById.entries()].map(([rowId, beforeRow]) => ({ rowId, changedProps, beforeRow })),
        };
      })
    ) {
      clear();
    }
  };

  const duplicateSelected = () => {
    if (db.subitems?.enabled) {
      const ids = new Set(rows.map((r) => r.id));
      const descendants = subitemDescendants(db, ids);
      const topRows = rows.filter((r) => !descendants.has(r.id));
      if (
        mutate((d, { actor }) => {
          const beforeIds = new Set(d.rows.map((r) => r.id));
          let next = d;
          for (const r of topRows) next = duplicateRowWithSubitems(next, r.id, actor);
          const addedIds = next.rows.filter((r) => !beforeIds.has(r.id)).map((r) => r.id);
          return { doc: next, addedIds };
        })
      ) {
        clear();
      }
      return;
    }
    duplicate(rows);
    clear();
  };

  return createPortal(
    <div className="db-ui db-bulk">
      <button onClick={clear} title={dt("clear")}>
        <X size={15} />
        {rows.length}
      </button>
      <Pop
        label={dt("setProperty")}
        body={(close) => (
          <BulkField
            properties={db.properties}
            close={close}
            apply={(props) => {
              operate(props);
              close();
            }}
          />
        )}
      >
        <Pencil size={16} />
        {dt("edit")}
      </Pop>
      <button title={dt("duplicate")} onClick={duplicateSelected}>
        <Copy size={16} />
      </button>
      <button title={dt("archive")} onClick={() => operate("archive")}>
        <Archive size={16} />
      </button>
      <button title={dt("delete")} onClick={() => operate("delete")}>
        <Trash2 size={16} />
      </button>
    </div>,
    document.body
  );
}
