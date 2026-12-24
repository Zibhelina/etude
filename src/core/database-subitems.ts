import type { DatabaseDoc, DatabaseRow } from "./database-types.ts";

export function subitemLinkIds(row: DatabaseRow, propId: string): string[] {
  const value = row.props[propId];
  return Array.isArray(value) ? value : [];
}

function subitemChildAdjacency(db: DatabaseDoc): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  if (!db.subitems) return adj;
  const { parentPropertyId, childPropertyId } = db.subitems;
  const addEdge = (parent: string, child: string) => {
    if (parent === child) return;
    let list = adj.get(parent);
    if (!list) adj.set(parent, list = new Set());
    list.add(child);
  };
  for (const row of db.rows) {
    for (const child of subitemLinkIds(row, childPropertyId)) addEdge(row.id, child);
    const parent = subitemLinkIds(row, parentPropertyId)[0];
    if (parent) addEdge(parent, row.id);
  }
  return adj;
}

export function subitemDescendants(db: DatabaseDoc, rootIds: Iterable<string>): Set<string> {
  const descendants = new Set<string>();
  if (!db.subitems) return descendants;
  const roots = new Set(rootIds);
  if (!roots.size) return descendants;
  const rowIds = new Set(db.rows.map((r) => r.id));
  const adj = subitemChildAdjacency(db);
  const queue = [...roots];
  const visited = new Set<string>(roots);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const children = adj.get(id);
    if (!children) continue;
    for (const childId of children) {
      if (!rowIds.has(childId) || visited.has(childId)) continue;
      visited.add(childId);
      descendants.add(childId);
      queue.push(childId);
    }
  }
  return descendants;
}
