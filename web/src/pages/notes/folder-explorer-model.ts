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
) {
  const query = filter.trim().normalize().toLocaleLowerCase(locale);
  const rows = query ? items.filter(n => title(n).normalize().toLocaleLowerCase(locale).includes(query)) : items;
  if (sort === "notebook") return rows;
  const { compare } = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return rows.toSorted((a, b) => {
    const order = sort === "kind" ? compare(kind(a), kind(b))
      : sort === "modified" ? Date.parse(b.updated) - Date.parse(a.updated) : 0;
    return order || compare(title(a), title(b));
  });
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
export function folderPreferences(storage: Pick<Storage, "getItem"> | null, width: number) {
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
    peek: peek === "true" || peek === "false" ? peek === "true" : width >= 980,
  } as const;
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
