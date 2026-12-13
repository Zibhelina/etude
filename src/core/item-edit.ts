import type { Item } from "./model.ts";
import { canonicalJson } from "./util.ts";

export type ItemEdit = Pick<Item, "deck" | "fields" | "tags" | "source" | "notes">;
export type ItemEditBase = ItemEdit & Pick<Item, "type" | "created">;

export function editable({ deck, fields, tags, source, notes }: ItemEdit): ItemEdit {
  return { deck, fields, tags, source, notes };
}

export function itemEditBase(item: ItemEditBase): ItemEditBase {
  return { ...editable(item), type: item.type, created: item.created };
}

// A form writes a whole item, but the user edited only some of it. Merge independent
// changes and refuse to choose between two different edits of the same field.
export function mergeItemEdit(base: ItemEdit, edit: ItemEdit, latest: ItemEdit): ItemEdit | null {
  const merged = editable(latest);
  for (const key of ["deck", "source", "notes"] as const) {
    if (edit[key] === base[key]) continue;
    if (latest[key] !== base[key] && latest[key] !== edit[key]) return null;
    merged[key] = edit[key];
  }

  const fields = new Map(Object.entries(latest.fields));
  for (const key of new Set([...Object.keys(base.fields), ...Object.keys(edit.fields)])) {
    const before = canonicalJson(Object.hasOwn(base.fields, key) ? base.fields[key] : undefined);
    const after = Object.hasOwn(edit.fields, key) ? edit.fields[key] : undefined;
    const proposed = canonicalJson(after);
    if (before === proposed) continue;
    const current = canonicalJson(fields.get(key));
    if (current !== before && current !== proposed) return null;
    if (after === undefined) fields.delete(key);
    else fields.set(key, after);
  }
  merged.fields = Object.fromEntries(fields);

  if (canonicalJson(base.tags) === canonicalJson(latest.tags)) {
    merged.tags = edit.tags;
  } else {
    const original = new Set(base.tags);
    const desired = new Set(edit.tags);
    const tags = new Set(latest.tags);
    for (const tag of original) if (!desired.has(tag)) tags.delete(tag);
    for (const tag of desired) if (!original.has(tag)) tags.add(tag);
    merged.tags = [...tags];
  }
  return merged;
}
