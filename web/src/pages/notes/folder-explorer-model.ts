interface NodeRef { id: string; parentId: string | null; kind?: string }

/**
 * Walk ancestor breadcrumbs from `parentId` up to the root, returning root-first order.
 * Guards against corrupted parent cycles with a `visited` set.
 */
export function buildCrumbs<T extends NodeRef>(
  all: readonly T[] | ReadonlyMap<string, T>,
  parentId: string | null | undefined,
): T[] {
  if (!parentId) return [];
  const by: ReadonlyMap<string, T> = Array.isArray(all) ? new Map(all.map(n => [n.id, n])) : all as ReadonlyMap<string, T>;
  const out: T[] = [];
  const visited = new Set<string>();
  for (let p = by.get(parentId); p && !visited.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
    visited.add(p.id);
    out.unshift(p);
  }
  return out;
}

export type FolderMode = "cards" | "list" | "columns";
export type FolderSort = "notebook" | "name" | "modified" | "kind";

export function folderItems<T extends { updated: string }>(
  items: T[], sort: FolderSort, filter: string,
  title: (n: T) => string, kind: (n: T) => string, locale?: string,
  updatedOf: (n: T) => string = n => n.updated,
) {
  const query = filter.trim().normalize().toLocaleLowerCase(locale);
  const rows = query ? items.filter(n => title(n).normalize().toLocaleLowerCase(locale).includes(query)) : items;
  if (sort === "notebook") return rows;
  const { compare } = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return rows.toSorted((a, b) => {
    const order = sort === "kind" ? compare(kind(a), kind(b))
      : sort === "modified" ? (Date.parse(updatedOf(b)) || 0) - (Date.parse(updatedOf(a)) || 0) : 0;
    return order || compare(title(a), title(b));
  });
}

function newestStamp(a: string, b: string): string {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta)) return Number.isFinite(tb) ? b : a;
  if (!Number.isFinite(tb)) return a;
  return tb > ta ? b : a;
}

/**
 * Recursive latest `updated` timestamp for every item in `items` across itself and all descendants.
 * Guards against corrupted parent cycles.
 */
export function folderUpdatedMap<T extends NodeRef & { updated: string }>(items: readonly T[]): Map<string, string> {
  const byId = new Map<string, T>();
  const children = new Map<string, T[]>();
  for (const n of items) {
    byId.set(n.id, n);
    if (!n.parentId) continue;
    let list = children.get(n.parentId);
    if (!list) children.set(n.parentId, (list = []));
    list.push(n);
  }
  const memo = new Map<string, string>();
  const visiting = new Set<string>();
  const walk = (id: string): string => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const node = byId.get(id);
    if (!node) return "";
    if (visiting.has(id)) return node.updated;
    visiting.add(id);
    let latest = node.updated;
    for (const child of children.get(id) ?? []) {
      latest = newestStamp(latest, walk(child.id));
    }
    visiting.delete(id);
    memo.set(id, latest);
    return latest;
  };
  for (const n of items) walk(n.id);
  return memo;
}

/** Newest valid timestamp across an item, its recursive descendant map entry, and any loaded direct children. */
export function latestUpdated<T extends NodeRef & { updated: string }>(
  item: T | undefined,
  map: ReadonlyMap<string, string>,
  children?: readonly T[] | null,
): string {
  if (!item) return "";
  let latest = map.get(item.id) ?? item.updated;
  if (children) {
    for (const child of children) {
      latest = newestStamp(latest, map.get(child.id) ?? child.updated);
    }
  }
  return latest;
}

/** A chosen column stays valid only while it is a direct child of the preceding one. */
export function columnPath<T extends NodeRef>(rows: T[], branch: string[], children: (n: T) => T[]) {
  const path: T[] = [];
  for (const id of branch) {
    const next = rows.find(n => n.id === id && n.kind === "folder");
    if (!next) break;
    path.push(next);
    rows = children(next);
  }
  return path;
}

export interface FolderHistory { ids: string[]; index: number }

export function visitFolder(history: FolderHistory, id: string): FolderHistory {
  if (history.ids[history.index] === id) return history;
  const ids = [...history.ids.slice(0, history.index + 1), id].slice(-50);
  return { ids, index: ids.length - 1 };
}

const prefix = "etude.notes.folder.";
export function folderPreferences(storage: Pick<Storage, "getItem"> | null, _width: number) {
  function read(key: string) {
    try {
      return storage?.getItem(prefix + key);
    } catch {
      return null;
    }
  }
  const mode = read("view");
  const sort = read("sort");
  const peek = read("peek");
  return {
    view: mode === "list" || mode === "columns" ? mode : "cards",
    sort: sort === "kind" || sort === "name" || sort === "modified" ? sort : "notebook",
    peek: peek === "true",
  } as const;
}

export const PEEK_WIDTH_DEFAULT = 316;
export const PEEK_WIDTH_MIN = 240;
export const PEEK_WIDTH_MAX = 680;

export function clampPeekWidth(raw: number, containerWidth?: number): number {
  const cap = containerWidth && Number.isFinite(containerWidth)
    ? Math.max(PEEK_WIDTH_MIN, Math.min(PEEK_WIDTH_MAX, Math.floor(containerWidth * 0.62)))
    : PEEK_WIDTH_MAX;
  if (!Number.isFinite(raw)) return Math.min(PEEK_WIDTH_DEFAULT, cap);
  return Math.round(Math.max(PEEK_WIDTH_MIN, Math.min(cap, raw)));
}

export function readPeekWidth(storage: Pick<Storage, "getItem"> | null): number {
  try {
    const raw = storage?.getItem(prefix + "peekWidth");
    if (raw == null) return PEEK_WIDTH_DEFAULT;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? clampPeekWidth(n) : PEEK_WIDTH_DEFAULT;
  } catch {
    return PEEK_WIDTH_DEFAULT;
  }
}

export function savePeekWidth(storage: Pick<Storage, "setItem"> | null, width: number): boolean {
  try {
    storage?.setItem(prefix + "peekWidth", String(clampPeekWidth(width)));
  } catch {
    return false;
  }
  return !!storage;
}

export function saveFolderPreference<K extends "view" | "sort" | "peek">(
  storage: Pick<Storage, "setItem"> | null, key: K, value: ReturnType<typeof folderPreferences>[K],
) {
  try {
    storage?.setItem(prefix + key, String(value));
  } catch {
    // Restricted storage still permits in-pane changes.
    return false;
  }
  return !!storage;
}
