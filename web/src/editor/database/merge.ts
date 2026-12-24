// Three-way merging and structural sharing for database documents held by an open draft.
import { mergeDocs } from "../../../../src/core/doc-merge.ts";
import {
  checkDatabaseView,
  uniquePropertyName,
  type CellValue,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseRow,
} from "../../../../src/core/database.ts";

type Item = { id: string };
type Fields = Record<string, unknown>;
type Doc = Parameters<typeof mergeDocs>[0];

/** Deep equality for JSON values. A missing key and an undefined one are the same thing. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  const x = a as Fields;
  const y = b as Fields;
  for (const key in x) if (!sameValue(x[key], y[key])) return false;
  for (const key in y) if (y[key] !== undefined && x[key] === undefined) return false;
  return true;
}

function shareList<T extends Item>(previous: T[], next: T[]): T[] {
  const known = new Map(previous.map((item) => [item.id, item]));
  const items = next.map((item) => {
    const old = known.get(item.id);
    return old && sameValue(old, item) ? old : item;
  });
  return items.length === previous.length && items.every((item, i) => item === previous[i]) ? previous : items;
}

/** The next document, reusing every unchanged part of the previous one so views keyed on identity stay put. */
export function shareDatabase(previous: DatabaseDoc | undefined, next: DatabaseDoc): DatabaseDoc {
  if (!previous || previous === next) return next;
  const shared: DatabaseDoc = {
    ...next,
    properties: shareList(previous.properties, next.properties),
    rows: shareList(previous.rows, next.rows),
    views: shareList(previous.views, next.views),
    templates: shareList(previous.templates, next.templates),
    ...(next.people && previous.people && { people: shareList(previous.people, next.people) }),
  };
  return sameValue(previous, shared) ? previous : shared;
}

/** Fields only one side changed take that side. Fields both changed keep mine, unless `both` can combine them. */
function mergeFields<T extends object>(base: T, mine: T, theirs: T, both?: (key: string, b: unknown, m: unknown, t: unknown) => unknown): T {
  if (mine === base) return theirs;
  if (theirs === base) return mine;
  const b = base as Fields;
  const m = mine as Fields;
  const t = theirs as Fields;
  const out: Fields = {};
  for (const key of new Set([...Object.keys(t), ...Object.keys(m)])) {
    const value = sameValue(m[key], b[key]) ? t[key]
      : sameValue(t[key], b[key]) || sameValue(m[key], t[key]) ? m[key]
        : both ? both(key, b[key], m[key], t[key]) : m[key];
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

function mergeList<T extends Item>(base: T[], mine: T[], theirs: T[], merge: (b: T, m: T, t: T) => T): T[] {
  if (mine === base) return theirs;
  const before = new Map(base.map((item) => [item.id, item]));
  const local = new Map(mine.map((item) => [item.id, item]));
  const remote = new Map(theirs.map((item) => [item.id, item]));
  const resolve = (id: string): T | undefined => {
    const b = before.get(id);
    const m = local.get(id);
    const t = remote.get(id);
    if (m && t) return b ? merge(b, m, t) : m;
    if (m) return b && sameValue(b, m) ? undefined : m;
    return b ? undefined : t;
  };
  // A local reorder wins. Otherwise keep the server's order and place local additions after their neighbour.
  const kept = mine.filter((item) => before.has(item.id)).map((item) => item.id);
  const reordered = kept.join("\0") !== base.filter((item) => local.has(item.id)).map((item) => item.id).join("\0");
  const [lead, rest] = reordered ? [mine, theirs] : [theirs, mine];
  const ids = lead.map((item) => item.id);
  const placed = new Set(ids);
  const after = new Map<string | undefined, string[]>();
  let anchor: string | undefined;
  for (const { id } of rest) {
    if (placed.has(id)) anchor = id;
    else after.set(anchor, [...(after.get(anchor) ?? []), id]);
  }
  const order = [...(after.get(undefined) ?? []), ...ids.flatMap((id) => [id, ...(after.get(id) ?? [])])];
  // With no neighbour at all, additions follow what the other side already has.
  if (anchor === undefined) order.push(...order.splice(0, after.get(undefined)?.length ?? 0));
  return order.flatMap((id) => resolve(id) ?? []);
}

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((x) => typeof x === "string");

function mergeCell(p: DatabaseProperty | undefined, base: unknown, mine: unknown, theirs: unknown) {
  const many = p && (["multi_select", "files"].includes(p.type) || (["relation", "person"].includes(p.type) && p.limit !== 1));
  if (!many || !strings(mine) || !strings(theirs)) return mine;
  const before = strings(base) ? base : [];
  const removed = new Set(before.filter((id) => !mine.includes(id)));
  return [...new Set([...theirs.filter((id) => !removed.has(id)), ...mine.filter((id) => !before.includes(id))])];
}

const later = (a: unknown, b: unknown) => (String(a) > String(b) ? a : b);

const mergeOptions = (key: string, b: unknown, m: unknown, t: unknown) =>
  key === "options" && Array.isArray(b) && Array.isArray(m) && Array.isArray(t)
    ? mergeList(b as Item[], m as Item[], t as Item[], (x, y, z) => mergeFields(x, y, z))
    : m;

/** One property edited in a dialog, on top of whatever else changed on it meanwhile. */
export const mergeProperty = (base: DatabaseProperty, mine: DatabaseProperty, theirs: DatabaseProperty) =>
  mergeFields(base, mine, theirs, mergeOptions);

/** Applies what `mine` changed since `base` on top of `theirs`. */
export function mergeDatabase(base: DatabaseDoc, mine: DatabaseDoc, theirs: DatabaseDoc): DatabaseDoc {
  if (sameValue(base, mine)) return theirs;
  if (sameValue(base, theirs)) return mine;
  const properties = mergeList(base.properties, mine.properties, theirs.properties, (b, m, t) => mergeProperty(b, m, t));
  const original = new Set(base.properties.map((p) => p.id));
  const remote = new Set(theirs.properties.map((p) => p.id));
  const others = properties.filter((p) => original.has(p.id) || remote.has(p.id));
  const named = properties.map((p) => {
    if (original.has(p.id) || remote.has(p.id)) return p;
    const name = uniquePropertyName({ ...theirs, properties: others }, p.name);
    const next = name === p.name ? p : { ...p, name };
    others.push(next);
    return next;
  });
  const byId = new Map(named.map((p) => [p.id, p]));
  const page = <T extends { props: Record<string, CellValue> }>(row: T): T => {
    const entries = Object.entries(row.props);
    const live = entries.filter(([id]) => byId.has(id));
    return live.length === entries.length ? row : { ...row, props: Object.fromEntries(live) };
  };
  const mergePage = <T extends DatabaseRow | DatabaseDoc["templates"][number]>(b: T, m: T, t: T): T =>
    mergeFields(b, m, t, (key, x, y, z) => {
      if (key === "props") {
        return mergeFields(x as Fields, y as Fields, z as Fields, (id, p, q, r) => mergeCell(byId.get(id), p, q, r));
      }
      if (key === "doc") return mergeDocs(x as Doc, y as Doc, z as Doc).doc;
      return key === "updated" ? later(y, z) : y;
    });
  let rows = mergeList(base.rows, mine.rows, theirs.rows, mergePage).map(page);
  // Both sides number new rows from the same counter. Local ones give way, since the server's are already saved.
  let nextUniqueId = Math.max(mine.nextUniqueId, theirs.nextUniqueId);
  const saved = new Set([...base.rows, ...theirs.rows].map((row) => row.id));
  const numbers = new Set(rows.filter((row) => saved.has(row.id)).map((row) => row.uniqueId));
  rows = rows.map((row) => {
    if (saved.has(row.id)) return row;
    if (!numbers.has(row.uniqueId)) {
      numbers.add(row.uniqueId);
      return row;
    }
    const uniqueId = nextUniqueId++;
    numbers.add(uniqueId);
    return { ...row, uniqueId };
  });
  const nested = (key: string, b: unknown, m: unknown, t: unknown) =>
    ["widths", "calculations"].includes(key) && b && m && t ? mergeFields(b, m, t) : m;
  return {
    ...mergeFields(base, mine, theirs, (key, b, m, t) =>
      (key === "people" || key === "automations") && Array.isArray(b) && Array.isArray(m) && Array.isArray(t)
        ? mergeList(b as Item[], m as Item[], t as Item[], (x, y, z) => mergeFields(x, y, z))
        : m),
    properties: named,
    rows,
    views: mergeList(base.views, mine.views, theirs.views, (b, m, t) => mergeFields(b, m, t, nested)).flatMap((view) => {
      // A view edited here can still point at a property the other side removed.
      try {
        return [checkDatabaseView(view, named)];
      } catch {
        return theirs.views.filter((other) => other.id === view.id);
      }
    }),
    templates: mergeList(base.templates, mine.templates, theirs.templates, mergePage).map(page),
    nextUniqueId,
  };
}
