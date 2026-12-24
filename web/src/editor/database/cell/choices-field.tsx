import { useMemo, useState } from "react";
import { ArrowUpRight, Check, Pencil, Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { DATABASE_CHANGED } from "../../database-events";
import { databaseId, editProperty, rowTitle, type DatabaseOption } from "../../../../../src/core/database.ts";
import { setRowParent, subitemDescendants, wouldCreateSubitemCycle } from "../../../../../src/core/database-structure.ts";
import { colors, dt, message, strings, useDb, type DatabaseDoc } from "../shared";
import { Pill } from "./rich-value";
import { subitemAncestors } from "./relation-index";
import { type FieldProps, useCurrentIds } from "./value";

export function Choices({ p, value, change, close, row, useVerifyAction }: FieldProps) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const { db, update, mutate, create, property, target, readonly, actor } = useDb();
  const isRelation = p.type === "relation";
  const singleRelation = isRelation && p.limit === 1;
  const multi = p.type === "multi_select" || isRelation;
  const selectedIds = multi ? strings(value) : value != null ? [String(value)] : [];
  const selectedSet = new Set(selectedIds);
  const currentIds = useCurrentIds({ p, row, useVerifyAction }, selectedIds);

  const subCfg =
    isRelation && db.subitems?.enabled && row && db.rows.some((r) => r.id === row.id) ? db.subitems : undefined;
  const isSubParentProp = !!subCfg && p.id === subCfg.parentPropertyId;
  const isSubChildProp = !!subCfg && p.id === subCfg.childPropertyId;

  const rowId = row?.id;
  const excludedSubIds = useMemo(() => {
    if (!rowId) return null;
    if (isSubParentProp) return new Set([rowId, ...subitemDescendants(db, [rowId])]);
    return isSubChildProp ? subitemAncestors(db, rowId) : null;
  }, [db, rowId, isSubParentProp, isSubChildProp]);

  const choose = (id: string) => {
    if (subCfg && row && isSubParentProp) {
      const nextParentId = selectedIds.includes(id) ? null : id;
      const ok = mutate((d) => {
        const beforeChild = d.rows.find((r) => r.id === row.id);
        const next = setRowParent(d, row.id, nextParentId);
        return {
          doc: next,
          editedRows: [{ rowId: row.id, changedProps: [subCfg.parentPropertyId], beforeRow: beforeChild }],
        };
      });
      if (ok) close();
      return;
    }
    if (subCfg && row && isSubChildProp) {
      const unlink = selectedIds.includes(id);
      if (!unlink && wouldCreateSubitemCycle(db, id, row.id)) {
        message(new Error("Cannot make an item a sub-item of itself or one of its descendants"));
        return;
      }
      mutate((d) => {
        const beforeChild = d.rows.find((r) => r.id === id);
        const beforeParent = d.rows.find((r) => r.id === row.id);
        const next = setRowParent(d, id, unlink ? null : row.id);
        return {
          doc: next,
          editedRows: [
            { rowId: id, changedProps: [subCfg.parentPropertyId], beforeRow: beforeChild },
            { rowId: row.id, changedProps: [subCfg.childPropertyId], beforeRow: beforeParent },
          ],
        };
      });
      return;
    }
    if (singleRelation) {
      change(selectedIds.includes(id) ? [] : [id]);
      close();
      return;
    }
    if (multi) {
      change(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
    } else {
      change(id === value ? null : id);
      close();
    }
  };

  const related = isRelation ? target(p) : undefined;
  const options: DatabaseOption[] = useMemo(() => related
    ? related.rows
        .filter((r) => !r.archived)
        .map((r) => ({ id: r.id, name: rowTitle(related, r) || dt("untitled"), color: "grey" }))
    : p.options ?? [], [related, p.options]);
  const trimmed = q.trim();
  const shown = options.filter((o) => o.name.toLowerCase().includes(trimmed.toLowerCase()));
  const selectedOptions = isRelation ? options.filter((o) => selectedSet.has(o.id)) : [];
  const availableOptions = isRelation
    ? shown.filter((o) => !selectedSet.has(o.id) && !excludedSubIds?.has(o.id))
    : shown;

  const createOption = () => {
    if (!trimmed || !p.options) return;
    const o = { id: databaseId(), name: trimmed, color: colors[(options.length + 1) % colors.length], group: "todo" as const };
    const add = (doc: DatabaseDoc) =>
      editProperty(doc, p.id, { options: [...(doc.properties.find((x) => x.id === p.id)?.options ?? []), o] });
    if (update(add)) {
      choose(o.id);
      setQ("");
    }
  };

  const canCreateTargetRow = isRelation && !readonly && related && !related.locked;
  const createRelatedPage = async () => {
    if (!canCreateTargetRow || !related || creating) return;
    const titleProp = related.properties.find((x) => x.type === "title");
    if (!titleProp) return;
    const pageTitle = trimmed || dt("untitled");
    const isSelf = !p.databaseId || p.databaseId === "self";
    setCreating(true);
    try {
      if (isSelf) {
        const createdId = create({ [titleProp.id]: pageTitle }, undefined, { open: false });
        if (createdId) {
          if (subCfg && row && isSubParentProp) {
            mutate((d) => setRowParent(d, row.id, createdId));
          } else if (subCfg && row && isSubChildProp) {
            mutate((d) => setRowParent(d, createdId, row.id));
          } else {
            change(singleRelation ? [createdId] : [...currentIds(), createdId]);
          }
          setQ("");
          if (singleRelation) close();
        }
      } else if (p.databaseId) {
        const newId = databaseId();
        const updatedNote = await api.databaseChange(p.databaseId, "rows", "POST", {
          id: newId,
          props: { [titleProp.id]: pageTitle },
          ...(actor ? { actor } : {}),
        });
        window.dispatchEvent(new CustomEvent(DATABASE_CHANGED, { detail: { note: updatedNote } }));
        change(singleRelation ? [newId] : [...currentIds(), newId]);
        setQ("");
        if (singleRelation) close();
      }
    } catch (err) {
      message(err);
    } finally {
      setCreating(false);
    }
  };

  const exactOptionMatch = Boolean(trimmed && shown.some((o) => o.name.toLowerCase() === trimmed.toLowerCase()));
  const showNewPageAction = canCreateTargetRow && (!db.locked) && (!exactOptionMatch || !trimmed);

  return (
    <>
      <input
        autoFocus
        placeholder={dt(p.options ? "findOrCreate" : "search")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (isRelation) {
              if (availableOptions.length) choose(availableOptions[0].id);
              else if (trimmed && canCreateTargetRow) void createRelatedPage();
            } else if (shown.length) {
              choose(shown[0].id);
            } else {
              createOption();
            }
          }
        }}
      />
      {isRelation && selectedOptions.length > 0 && (
        <div className="db-rel-section">
          <div className="db-label">{dt("selected")}</div>
          <div className="db-options">
            {selectedOptions.map((o) => (
              <div key={o.id} className="db-line db-rel-selected">
                <ArrowUpRight size={14} className="db-muted" />
                <span className="db-grow truncate">{o.name}</span>
                <button type="button" title={dt("remove")} onClick={() => choose(o.id)}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <hr className="db-sep" />
        </div>
      )}
      {isRelation && <div className="db-label">{dt("add")}</div>}
      <div className="db-options">
        {(isRelation ? availableOptions : shown).map((o) => (
          <button type="button" className="db-action" key={o.id} onClick={() => choose(o.id)}>
            {related ? (
              <>
                <ArrowUpRight size={14} />
                <span className="truncate">{o.name}</span>
              </>
            ) : (
              <Pill option={o} />
            )}
            {selectedSet.has(o.id) && <Check className="ml-auto" size={16} />}
          </button>
        ))}
      </div>
      {p.options && trimmed && !exactOptionMatch && (
        <button type="button" className="db-action" onClick={createOption}>
          <Plus size={16} />
          {trimmed}
        </button>
      )}
      {showNewPageAction && (
        <button type="button" className="db-action" disabled={creating} onClick={() => void createRelatedPage()}>
          <Plus size={15} />
          {trimmed ? `${dt("newPage")}: ${trimmed}` : dt("newPage")}
        </button>
      )}
      {!(isRelation ? availableOptions.length : shown.length) && !p.options && !showNewPageAction && (
        <small>{dt("noResults")}</small>
      )}
      <button
        type="button"
        className="db-action"
        onClick={() => {
          close();
          property(p);
        }}
      >
        <Pencil size={14} />
        {dt("editProperty")}
      </button>
    </>
  );
}
