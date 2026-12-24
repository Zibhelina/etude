import { withBase } from "@/lib/router";
import { formatDateValue, formatValue } from "../../../../../src/core/database-query.ts";
import { findOption, personLabel, strings, type DatabaseDoc, type DatabaseRow } from "../shared";
import { dateValue } from "./date-value";

export function relationMeta(targetDb: DatabaseDoc, targetRow: DatabaseRow, propIds: readonly string[], locale: string): string {
  const parts: string[] = [];
  for (const propId of propIds) {
    const prop = targetDb.properties.find((x) => x.id === propId);
    if (!prop || prop.type === "title") continue;
    const raw = targetRow.props[prop.id];
    if (raw == null || raw === "" || (Array.isArray(raw) && !raw.length)) continue;
    if (prop.options) {
      const names = (Array.isArray(raw) ? raw : [raw])
        .map((id) => findOption(prop, id)?.name)
        .filter(Boolean);
      if (names.length) parts.push(names.join(", "));
    } else if (prop.type === "date") {
      const d = dateValue(raw);
      if (d) parts.push(formatDateValue(d, { ...prop, dateFormat: prop.dateFormat ?? "short" }, locale));
    } else if (prop.type === "person") {
      parts.push(strings(raw).map((id) => personLabel(targetDb, id).name).join(", "));
    } else {
      parts.push(formatValue(prop, raw, locale));
    }
  }
  return parts.filter(Boolean).join(" · ");
}

export function rowUrl(note: string, row: string) {
  return "/notes?id=" + encodeURIComponent(note) + "&row=" + encodeURIComponent(row);
}

export async function copyLink(id: string, row: string) {
  return navigator.clipboard.writeText(new URL(withBase(rowUrl(id, row)), location.href).href);
}

// Cells share an index only while their resolved, immutable target is the same document.
const relationIndexes = new WeakMap<DatabaseDoc, Map<string, DatabaseRow>>();

export function relationRow(db: DatabaseDoc, id: string) {
  let rows = relationIndexes.get(db);
  if (!rows) {
    rows = new Map();
    for (const row of db.rows) rows.set(row.id, row);
    relationIndexes.set(db, rows);
  }
  return rows.get(id);
}

/** Every row that already contains `rowId` as a sub-item, at any depth, plus the row itself. */
export function subitemAncestors(db: DatabaseDoc, rowId: string): Set<string> {
  const blocked = new Set([rowId]);
  const cfg = db.subitems;
  if (!cfg) return blocked;
  const byId = new Map<string, DatabaseRow>();
  const listedBy = new Map<string, string[]>();
  for (const row of db.rows) {
    byId.set(row.id, row);
    if (row.archived) continue;
    for (const child of strings(row.props[cfg.childPropertyId])) {
      const parents = listedBy.get(child);
      if (parents) parents.push(row.id);
      else listedBy.set(child, [row.id]);
    }
  }
  const above = (id: string) => strings(byId.get(id)?.props[cfg.parentPropertyId]);
  for (const id of blocked) for (const parent of above(id)) blocked.add(parent);
  for (const id of blocked) for (const parent of listedBy.get(id) ?? []) blocked.add(parent);
  return blocked;
}
