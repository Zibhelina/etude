import { isComputed } from "../../../../src/core/database.ts";
import { sameValue } from "./merge.ts";
import type { DatabaseDoc, DatabaseProperty, DatabaseRow, Result } from "./shared";

/** What a row shows besides its own properties: computed values, their errors, and rows of this database it links to. */
export type RowInputs = unknown[];

/** Undefined when no visible column depends on anything outside the row. */
export function rowInputs(db: DatabaseDoc, props: DatabaseProperty[], result: Result, noteId: string) {
  const computed = props.filter((p) => isComputed(p.type) || p.type === "verification");
  const links = props.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self" || p.databaseId === noteId));
  if (!computed.length && !links.length) return undefined;
  const byId = links.length ? new Map(db.rows.map((r) => [r.id, r])) : undefined;
  return (row: DatabaseRow): RowInputs => {
    const inputs: RowInputs = [];
    for (const p of computed) inputs.push(result.values[row.id]?.[p.id], result.errors?.[row.id]?.[p.id]?.error);
    for (const p of links) {
      const ids = row.props[p.id];
      if (Array.isArray(ids)) for (const id of ids) inputs.push(byId!.get(id));
    }
    return inputs;
  };
}

export function sameInputs(a: RowInputs | undefined, b: RowInputs | undefined) {
  if (a === b) return true;
  return !!a && !!b && a.length === b.length && a.every((value, i) => value === b[i] || sameValue(value, b[i]));
}
