// Pure structural engines for sub-items, dependencies + auto-shift, verification,
// conditional row/cell coloring, button execution, and local automations.
import {
  addRow, databaseId, deleteRows, editRow, isComputed, isDatabaseDate, isSafeOpenTarget, MAX_VERIFICATION_DAYS, subitemDescendants, uniquePropertyName,
  type ActionPropValue, type CellValue, type DatabaseActionStep, type DatabaseDate, type DatabaseDoc,
  type DatabaseProperty, type DatabaseRow, type DatabaseVerification, type DependenciesConfig,
} from "./database.ts";
import { localDayKey } from "./calendar-time.ts";
import { createFilterMatcher } from "./database-query.ts";
import { EtudeError } from "./errors.ts";

export { subitemDescendants, verificationStatus, type VerificationStatus } from "./database.ts";
export { resolveConditionalColor, type FilterMatcher } from "./database-query.ts";

const DAY_MS = 86_400_000;
const MAX_ROWS = 50_000;
const MAX_SHIFT_STEPS = 5000;
const MAX_TREE_DEPTH = 64;

function assertWritable(db: DatabaseDoc) {
  if (db.locked) throw new EtudeError("unlock the database before editing it", 409);
}

function linkIds(row: DatabaseRow, propId: string): string[] {
  const value = row.props[propId];
  return Array.isArray(value) ? value : [];
}

function nextUpdated(prev: string): string {
  return new Date(Math.max(Date.now(), Date.parse(prev) + 1)).toISOString();
}

function isDateCell(value: unknown): value is DatabaseDate {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !("state" in value) && typeof (value as DatabaseDate).start === "string";
}

function parseIsoMs(iso: string): number {
  return Date.parse(iso.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso + "Z" : iso);
}

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(iso.slice(0, 10) + "T00:00:00Z") / DAY_MS);
}

function formatDay(dayNum: number): string {
  return new Date(dayNum * DAY_MS).toISOString().slice(0, 10);
}

function replaceDay(originalIso: string, newDayNum: number): string {
  return formatDay(newDayNum) + originalIso.slice(10);
}

function isWeekend(dayNum: number): boolean {
  const wd = new Date(dayNum * DAY_MS).getUTCDay();
  return wd === 0 || wd === 6;
}

function skipWeekendForward(dayNum: number): number {
  let d = dayNum;
  while (isWeekend(d)) d++;
  return d;
}

function signedWorkingSteps(fromDay: number, toDay: number): number {
  if (fromDay === toDay) return 0;
  const diff = toDay - fromDay;
  const sign = diff > 0 ? 1 : -1;
  const fullWeeks = Math.floor(Math.abs(diff) / 7);
  let count = fullWeeks * 5 * sign;
  let d = fromDay + fullWeeks * 7 * sign;
  while (d !== toDay) {
    d += sign;
    if (!isWeekend(d)) count += sign;
  }
  return count;
}

function addWorkingSteps(startDay: number, steps: number): number {
  if (steps === 0) return skipWeekendForward(startDay);
  const sign = steps > 0 ? 1 : -1;
  const absSteps = Math.abs(steps);
  const fullWeeks = Math.floor((absSteps - 1) / 5);
  let d = startDay + fullWeeks * 7 * sign;
  let rem = absSteps - fullWeeks * 5;
  while (rem > 0) {
    d += sign;
    if (!isWeekend(d)) rem--;
  }
  return d;
}

// ---------------------------------------------------------------- Sub-items

export interface SubitemTreeNode {
  row: DatabaseRow;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
  childCount: number;
  expanded: boolean;
}

export function enableSubitems(db: DatabaseDoc, names?: { parent?: string; child?: string }): DatabaseDoc {
  assertWritable(db);
  if (db.subitems) {
    const hasParent = db.properties.some((p) => p.id === db.subitems!.parentPropertyId && p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
    const hasChild = db.properties.some((p) => p.id === db.subitems!.childPropertyId && p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
    if (hasParent && hasChild) {
      return { ...db, subitems: { ...db.subitems, enabled: true } };
    }
  }
  const parentId = databaseId();
  const childId = databaseId();
  const parentName = uniquePropertyName(db, names?.parent ?? "Parent item");
  const childName = uniquePropertyName(
    { ...db, properties: [...db.properties, { id: parentId, name: parentName, type: "relation" }] },
    names?.child ?? "Sub-item",
  );
  const parentProp: DatabaseProperty = {
    id: parentId, name: parentName, type: "relation", databaseId: "self", inverseId: childId, inverseName: childName, limit: 1,
  };
  const childProp: DatabaseProperty = {
    id: childId, name: childName, type: "relation", databaseId: "self", inverseId: parentId, inverseName: parentName,
  };
  return {
    ...db,
    properties: [...db.properties, parentProp, childProp],
    subitems: { enabled: true, parentPropertyId: parentId, childPropertyId: childId },
  };
}

export function disableSubitems(db: DatabaseDoc): DatabaseDoc {
  assertWritable(db);
  if (!db.subitems) return db;
  return { ...db, subitems: { ...db.subitems, enabled: false } };
}

export function wouldCreateSubitemCycle(db: DatabaseDoc, rowId: string, newParentId: string): boolean {
  if (!db.subitems) return false;
  if (rowId === newParentId) return true;
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  const { parentPropertyId } = db.subitems;
  const seen = new Set<string>();
  let cur: string | undefined = newParentId;
  while (cur) {
    if (cur === rowId) return true;
    if (seen.has(cur)) break;
    seen.add(cur);
    const row = byId.get(cur);
    cur = row ? linkIds(row, parentPropertyId)[0] : undefined;
  }
  return subitemDescendants(db, [rowId]).has(newParentId);
}

export function setRowParent(db: DatabaseDoc, rowId: string, parentId: string | null): DatabaseDoc {
  assertWritable(db);
  if (!db.subitems) throw new EtudeError("sub-items are not configured on this database");
  const { parentPropertyId, childPropertyId } = db.subitems;
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  if (!byId.has(rowId)) throw new EtudeError(`no row with id "${rowId.slice(0, 120)}"`, 404);
  if (parentId !== null) {
    if (!byId.has(parentId)) throw new EtudeError(`no row with id "${parentId.slice(0, 120)}"`, 404);
    if (wouldCreateSubitemCycle(db, rowId, parentId)) {
      throw new EtudeError("cannot make an item a sub-item of itself or one of its descendants", 409);
    }
  }
  const rows = db.rows.map((row) => {
    if (row.id === rowId) {
      const nextParents = parentId ? [parentId] : [];
      const curParents = linkIds(row, parentPropertyId);
      if (curParents.length === nextParents.length && curParents.every((id, i) => id === nextParents[i])) return row;
      return { ...row, props: { ...row.props, [parentPropertyId]: nextParents }, updated: nextUpdated(row.updated) };
    }
    const curChildren = linkIds(row, childPropertyId);
    const hasChild = curChildren.includes(rowId);
    if (row.id === parentId) {
      if (hasChild) return row;
      return { ...row, props: { ...row.props, [childPropertyId]: [...curChildren, rowId] }, updated: nextUpdated(row.updated) };
    }
    if (hasChild) {
      return {
        ...row,
        props: { ...row.props, [childPropertyId]: curChildren.filter((id) => id !== rowId) },
        updated: nextUpdated(row.updated),
      };
    }
    return row;
  });
  return { ...db, rows };
}

export function duplicateRowWithSubitems(db: DatabaseDoc, rowId: string, actor?: string): DatabaseDoc {
  assertWritable(db);
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  const root = byId.get(rowId);
  if (!root) throw new EtudeError(`no row with id "${rowId.slice(0, 120)}"`, 404);
  const descendants = subitemDescendants(db, [rowId]);
  const subtreeSet = new Set<string>([rowId, ...descendants]);
  const subtree = db.rows.filter((r) => subtreeSet.has(r.id));
  if (db.rows.length + subtree.length > MAX_ROWS) throw new EtudeError(`at most ${MAX_ROWS} rows`, 413);

  const idMap = new Map<string, string>();
  for (const row of subtree) idMap.set(row.id, databaseId());

  const stamp = new Date().toISOString();
  let nextUniqueId = db.nextUniqueId;
  let order = db.rows.reduce((n, r) => Math.max(n, r.order + 1), 0);
  const sub = db.subitems;
  const rootOriginalParent = sub ? linkIds(root, sub.parentPropertyId)[0] : undefined;
  const newRootId = idMap.get(rowId)!;

  const existingRows = rootOriginalParent && sub
    ? db.rows.map((r) => {
      if (r.id !== rootOriginalParent) return r;
      const children = linkIds(r, sub.childPropertyId);
      return {
        ...r,
        props: { ...r.props, [sub.childPropertyId]: [...children, newRootId] },
        updated: nextUpdated(r.updated),
      };
    })
    : db.rows.slice();

  const clones: DatabaseRow[] = subtree.map((row) => {
    const props = structuredClone(row.props);
    if (sub) {
      if (row.id !== rowId) {
        const parents = linkIds(row, sub.parentPropertyId).flatMap((id) => {
          const mapped = idMap.get(id);
          return mapped ? [mapped] : [];
        });
        props[sub.parentPropertyId] = parents.slice(0, 1);
      }
      if (Array.isArray(props[sub.childPropertyId])) {
        props[sub.childPropertyId] = linkIds(row, sub.childPropertyId).flatMap((id) => {
          const mapped = idMap.get(id);
          return mapped ? [mapped] : [];
        });
      }
    }
    return {
      ...row,
      id: idMap.get(row.id)!,
      props,
      doc: structuredClone(row.doc),
      created: stamp,
      updated: stamp,
      ...(actor ? { createdBy: actor, updatedBy: actor } : {}),
      order: order++,
      uniqueId: nextUniqueId++,
    };
  });

  return { ...db, rows: [...existingRows, ...clones], nextUniqueId };
}

export function deleteRowsWithSubitems(db: DatabaseDoc, ids: Iterable<string>): DatabaseDoc {
  const all = new Set(ids);
  for (const desc of subitemDescendants(db, all)) all.add(desc);
  return deleteRows(db, all);
}

export function buildSubitemTree(
  db: DatabaseDoc,
  rows: readonly DatabaseRow[],
  mode: "nested" | "flattened" | "hidden" | "disabled",
  expandedIds?: ReadonlySet<string>,
): SubitemTreeNode[] {
  if (mode === "disabled" || !db.subitems?.enabled) {
    return rows.map((row) => ({ row, depth: 0, parentId: null, hasChildren: false, childCount: 0, expanded: false }));
  }
  const { parentPropertyId, childPropertyId } = db.subitems;
  const visibleIds = new Set(rows.map((r) => r.id));
  const allActiveIds = new Set(db.rows.filter((r) => !r.archived).map((r) => r.id));
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, DatabaseRow[]>();

  // Record explicit parent links first, then fall back to childPropertyId links.
  for (const row of rows) {
    const parent = linkIds(row, parentPropertyId)[0];
    if (parent && parent !== row.id && allActiveIds.has(parent)) parentOf.set(row.id, parent);
  }
  for (const row of rows) {
    for (const childId of linkIds(row, childPropertyId)) {
      if (childId !== row.id && !parentOf.has(childId) && visibleIds.has(childId)) parentOf.set(childId, row.id);
    }
  }
  // Break any parent cycles within visible rows in O(N) so cyclic rows are promoted as roots and never vanish.
  const visitState = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
  for (const row of rows) {
    if (visitState.has(row.id)) continue;
    const path: string[] = [];
    let cur: string | undefined = row.id;
    while (cur !== undefined && !visitState.has(cur)) {
      visitState.set(cur, 1);
      path.push(cur);
      const next = parentOf.get(cur);
      cur = next && visibleIds.has(next) ? next : undefined;
    }
    if (cur !== undefined && visitState.get(cur) === 1) {
      parentOf.delete(cur);
    }
    for (const id of path) visitState.set(id, 2);
  }
  for (const row of rows) {
    const parent = parentOf.get(row.id);
    if (parent && visibleIds.has(parent)) {
      let bucket = childrenOf.get(parent);
      if (!bucket) childrenOf.set(parent, bucket = []);
      bucket.push(row);
    }
  }

  if (mode === "flattened") {
    return rows.map((row) => {
      const kids = childrenOf.get(row.id) ?? [];
      return {
        row, depth: 0, parentId: parentOf.get(row.id) ?? null, hasChildren: kids.length > 0, childCount: kids.length, expanded: false,
      };
    });
  }

  if (mode === "hidden") {
    return rows
      .filter((row) => !parentOf.has(row.id))
      .map((row) => {
        const kids = childrenOf.get(row.id) ?? [];
        return { row, depth: 0, parentId: null, hasChildren: kids.length > 0, childCount: kids.length, expanded: false };
      });
  }

  // Nested mode: DFS from visible roots while keeping cyclic stragglers visible at depth 0.
  const out: SubitemTreeNode[] = [];
  const emitted = new Set<string>();
  const covered = new Set<string>();
  const markCovered = (id: string, depth: number) => {
    if (covered.has(id) || depth > MAX_TREE_DEPTH) return;
    covered.add(id);
    for (const child of childrenOf.get(id) ?? []) markCovered(child.id, depth + 1);
  };
  const emit = (row: DatabaseRow, depth: number, parentId: string | null) => {
    if (emitted.has(row.id) || depth > MAX_TREE_DEPTH) return;
    emitted.add(row.id);
    covered.add(row.id);
    const kids = (childrenOf.get(row.id) ?? []).filter((child) => !emitted.has(child.id));
    const expanded = kids.length > 0 && !!expandedIds?.has(row.id);
    out.push({ row, depth, parentId, hasChildren: kids.length > 0, childCount: kids.length, expanded });
    if (expanded) {
      for (const child of kids) emit(child, depth + 1, row.id);
    } else {
      for (const child of kids) markCovered(child.id, depth + 1);
    }
  };

  for (const row of rows) {
    const parent = parentOf.get(row.id);
    if (!parent || !visibleIds.has(parent)) emit(row, 0, null);
  }
  for (const row of rows) {
    if (!covered.has(row.id)) emit(row, 0, null);
  }
  return out;
}

// ---------------------------------------------------------------- Dependencies & Auto-Shift

export interface DependencyEdge {
  fromRowId: string;
  toRowId: string;
  conflict: boolean;
}

export function enableDependencies(
  db: DatabaseDoc,
  opts?: { blocking?: string; blockedBy?: string; shiftMode?: DependenciesConfig["shiftMode"]; avoidWeekends?: boolean },
): DatabaseDoc {
  assertWritable(db);
  const shiftMode = opts?.shiftMode ?? db.dependencies?.shiftMode ?? "shift_overlapping";
  const avoidWeekends = opts?.avoidWeekends ?? db.dependencies?.avoidWeekends;
  if (db.dependencies) {
    const hasBlocking = db.properties.some((p) => p.id === db.dependencies!.blockingPropertyId && p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
    const hasBlockedBy = db.properties.some((p) => p.id === db.dependencies!.blockedByPropertyId && p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
    if (hasBlocking && hasBlockedBy) {
      return {
        ...db,
        dependencies: {
          ...db.dependencies,
          enabled: true,
          shiftMode,
          ...(avoidWeekends !== undefined && { avoidWeekends }),
        },
      };
    }
  }
  const blockingId = databaseId();
  const blockedById = databaseId();
  const blockingName = uniquePropertyName(db, opts?.blocking ?? "Blocking");
  const blockedByName = uniquePropertyName(
    { ...db, properties: [...db.properties, { id: blockingId, name: blockingName, type: "relation" }] },
    opts?.blockedBy ?? "Blocked by",
  );
  const blockingProp: DatabaseProperty = {
    id: blockingId, name: blockingName, type: "relation", databaseId: "self", inverseId: blockedById, inverseName: blockedByName,
  };
  const blockedByProp: DatabaseProperty = {
    id: blockedById, name: blockedByName, type: "relation", databaseId: "self", inverseId: blockingId, inverseName: blockingName,
  };
  return {
    ...db,
    properties: [...db.properties, blockingProp, blockedByProp],
    dependencies: {
      enabled: true,
      blockingPropertyId: blockingId,
      blockedByPropertyId: blockedById,
      shiftMode,
      ...(avoidWeekends !== undefined && { avoidWeekends }),
    },
  };
}

export function disableDependencies(db: DatabaseDoc): DatabaseDoc {
  assertWritable(db);
  if (!db.dependencies) return db;
  return { ...db, dependencies: { ...db.dependencies, enabled: false } };
}

function blockingGraph(db: DatabaseDoc): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  if (!db.dependencies) return graph;
  const { blockingPropertyId, blockedByPropertyId } = db.dependencies;
  const addEdge = (from: string, to: string) => {
    let targets = graph.get(from);
    if (!targets) graph.set(from, targets = new Set());
    targets.add(to);
  };
  for (const row of db.rows) {
    for (const to of linkIds(row, blockingPropertyId)) addEdge(row.id, to);
    for (const from of linkIds(row, blockedByPropertyId)) addEdge(from, row.id);
  }
  return graph;
}

export function wouldCreateDependencyCycle(db: DatabaseDoc, blockingId: string, blockedById: string): boolean {
  if (!db.dependencies) return false;
  if (blockingId === blockedById) return true;
  const graph = blockingGraph(db);
  const visited = new Set<string>([blockedById]);
  const queue = [blockedById];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    const nexts = graph.get(cur);
    if (!nexts) continue;
    for (const target of nexts) {
      if (target === blockingId) return true;
      if (!visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
  }
  return false;
}

export function linkDependency(db: DatabaseDoc, blockingId: string, blockedById: string): DatabaseDoc {
  assertWritable(db);
  if (!db.dependencies) throw new EtudeError("dependencies are not configured on this database");
  const { blockingPropertyId, blockedByPropertyId } = db.dependencies;
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  if (!byId.has(blockingId)) throw new EtudeError(`no row with id "${blockingId.slice(0, 120)}"`, 404);
  if (!byId.has(blockedById)) throw new EtudeError(`no row with id "${blockedById.slice(0, 120)}"`, 404);
  if (wouldCreateDependencyCycle(db, blockingId, blockedById)) {
    throw new EtudeError("cannot create a circular dependency", 409);
  }
  const rows = db.rows.map((row) => {
    if (row.id === blockingId) {
      const links = linkIds(row, blockingPropertyId);
      if (links.includes(blockedById)) return row;
      return { ...row, props: { ...row.props, [blockingPropertyId]: [...links, blockedById] }, updated: nextUpdated(row.updated) };
    }
    if (row.id === blockedById) {
      const links = linkIds(row, blockedByPropertyId);
      if (links.includes(blockingId)) return row;
      return { ...row, props: { ...row.props, [blockedByPropertyId]: [...links, blockingId] }, updated: nextUpdated(row.updated) };
    }
    return row;
  });
  return { ...db, rows };
}

export function unlinkDependency(db: DatabaseDoc, blockingId: string, blockedById: string): DatabaseDoc {
  assertWritable(db);
  if (!db.dependencies) throw new EtudeError("dependencies are not configured on this database");
  const { blockingPropertyId, blockedByPropertyId } = db.dependencies;
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  if (!byId.has(blockingId)) throw new EtudeError(`no row with id "${blockingId.slice(0, 120)}"`, 404);
  if (!byId.has(blockedById)) throw new EtudeError(`no row with id "${blockedById.slice(0, 120)}"`, 404);
  const rows = db.rows.map((row) => {
    if (row.id === blockingId) {
      const links = linkIds(row, blockingPropertyId);
      if (!links.includes(blockedById)) return row;
      return {
        ...row,
        props: { ...row.props, [blockingPropertyId]: links.filter((id) => id !== blockedById) },
        updated: nextUpdated(row.updated),
      };
    }
    if (row.id === blockedById) {
      const links = linkIds(row, blockedByPropertyId);
      if (!links.includes(blockingId)) return row;
      return {
        ...row,
        props: { ...row.props, [blockedByPropertyId]: links.filter((id) => id !== blockingId) },
        updated: nextUpdated(row.updated),
      };
    }
    return row;
  });
  return { ...db, rows };
}

interface DaySpan {
  startDay: number;
  endDay: number;
  startCell: DatabaseDate;
  endCell?: DatabaseDate;
  hasEndOnStartCell: boolean;
}

function readRowSpan(row: DatabaseRow, datePropId: string, endDatePropId?: string): DaySpan | null {
  const rawStart = row.props[datePropId];
  if (!isDateCell(rawStart) || !isDatabaseDate(rawStart.start)) return null;
  const startDay = dayNumber(rawStart.start);
  if (endDatePropId) {
    const rawEnd = row.props[endDatePropId];
    const endCell = isDateCell(rawEnd) && isDatabaseDate(rawEnd.start) ? rawEnd : undefined;
    const endDay = endCell ? Math.max(startDay, dayNumber(endCell.start)) : startDay;
    return { startDay, endDay, startCell: rawStart, endCell, hasEndOnStartCell: !!rawStart.end };
  }
  const endDay = rawStart.end && isDatabaseDate(rawStart.end) ? Math.max(startDay, dayNumber(rawStart.end)) : startDay;
  return { startDay, endDay, startCell: rawStart, hasEndOnStartCell: !!rawStart.end };
}

export function shiftDependentDates(
  db: DatabaseDoc,
  changedRowId: string,
  oldRange: { start: string; end?: string } | null,
  newRange: { start: string; end?: string },
  datePropId: string,
  endDatePropId?: string,
): DatabaseDoc {
  if (!db.dependencies?.enabled || db.dependencies.shiftMode === "no_shift") return db;
  const startProp = db.properties.find((p) => p.id === datePropId);
  if (!startProp || startProp.type !== "date") return db;
  if (endDatePropId) {
    const endProp = db.properties.find((p) => p.id === endDatePropId);
    if (!endProp || endProp.type !== "date") return db;
  }
  if (!isDatabaseDate(newRange.start)) return db;
  const newStartDay = dayNumber(newRange.start);
  const newEndDay = newRange.end && isDatabaseDate(newRange.end) ? Math.max(newStartDay, dayNumber(newRange.end)) : newStartDay;
  const oldStartDay = oldRange && isDatabaseDate(oldRange.start) ? dayNumber(oldRange.start) : null;
  const oldEndDay = oldStartDay !== null
    ? (oldRange?.end && isDatabaseDate(oldRange.end) ? Math.max(oldStartDay, dayNumber(oldRange.end)) : oldStartDay)
    : null;

  const mode = db.dependencies.shiftMode;
  const avoidWeekends = !!db.dependencies.avoidWeekends;
  const byId = new Map(db.rows.map((r) => [r.id, r]));
  const graph = blockingGraph(db);

  // Discover reachable downstream subgraph and topological order (Kahn's algorithm) so diamonds shift once.
  const reachable = new Set<string>();
  const discover = [changedRowId];
  for (let i = 0; i < discover.length && reachable.size < MAX_SHIFT_STEPS; i++) {
    const cur = discover[i];
    for (const nextId of graph.get(cur) ?? []) {
      if (nextId === changedRowId || !byId.has(nextId) || reachable.has(nextId)) continue;
      reachable.add(nextId);
      discover.push(nextId);
    }
  }
  if (!reachable.size) return db;

  const inDegree = new Map<string, number>();
  const predecessors = new Map<string, string[]>();
  for (const id of reachable) {
    inDegree.set(id, 0);
    predecessors.set(id, []);
  }
  for (const src of [changedRowId, ...reachable]) {
    for (const dst of graph.get(src) ?? []) {
      if (!reachable.has(dst)) continue;
      predecessors.get(dst)!.push(src);
      if (src !== changedRowId) inDegree.set(dst, (inDegree.get(dst) ?? 0) + 1);
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree) if (deg === 0) ready.push(id);
  const order: string[] = [];
  for (let i = 0; i < ready.length && order.length < MAX_SHIFT_STEPS; i++) {
    const id = ready[i];
    order.push(id);
    for (const dst of graph.get(id) ?? []) {
      if (!reachable.has(dst)) continue;
      const deg = (inDegree.get(dst) ?? 1) - 1;
      inDegree.set(dst, deg);
      if (deg === 0) ready.push(dst);
    }
  }

  const shiftedEnd = new Map<string, { oldEnd: number | null; newEnd: number }>();
  shiftedEnd.set(changedRowId, { oldEnd: oldEndDay, newEnd: newEndDay });
  const updates = new Map<string, { startDay: number; endDay: number; span: DaySpan }>();

  for (const id of order) {
    const row = byId.get(id);
    if (!row || row.archived) continue;
    const span = readRowSpan(row, datePropId, endDatePropId);
    if (!span) continue;
    const activePreds = (predecessors.get(id) ?? []).filter((pid) => shiftedEnd.has(pid));
    if (!activePreds.length) continue;

    let targetStart: number | null = null;
    if (mode === "shift_overlapping") {
      for (const pid of activePreds) {
        const pred = shiftedEnd.get(pid)!;
        if (pred.newEnd >= span.startDay) {
          const candidate = avoidWeekends ? skipWeekendForward(pred.newEnd + 1) : pred.newEnd + 1;
          if (targetStart === null || candidate > targetStart) targetStart = candidate;
        }
      }
      if (targetStart === null || targetStart <= span.startDay) continue;
    } else {
      // shift_maintain_gap: maintain gap from shifted upstream blocker(s).
      for (const pid of activePreds) {
        const pred = shiftedEnd.get(pid)!;
        let candidate: number;
        if (pred.oldEnd !== null) {
          if (avoidWeekends) {
            const gap = signedWorkingSteps(pred.oldEnd, span.startDay);
            candidate = addWorkingSteps(pred.newEnd, gap);
          } else {
            candidate = span.startDay + (pred.newEnd - pred.oldEnd);
          }
        } else if (pred.newEnd >= span.startDay) {
          candidate = avoidWeekends ? skipWeekendForward(pred.newEnd + 1) : pred.newEnd + 1;
        } else {
          continue;
        }
        if (targetStart === null || candidate > targetStart) targetStart = candidate;
      }
      if (targetStart === null || targetStart === span.startDay) continue;
    }

    let targetEnd: number;
    if (avoidWeekends) {
      targetStart = skipWeekendForward(targetStart);
      const workDur = signedWorkingSteps(span.startDay, span.endDay);
      targetEnd = workDur > 0 ? addWorkingSteps(targetStart, workDur) : targetStart;
    } else {
      targetEnd = targetStart + (span.endDay - span.startDay);
    }

    if (targetStart === span.startDay && targetEnd === span.endDay) continue;
    updates.set(id, { startDay: targetStart, endDay: targetEnd, span });
    shiftedEnd.set(id, { oldEnd: span.endDay, newEnd: targetEnd });
  }

  if (!updates.size) return db;
  const rows = db.rows.map((row) => {
    const u = updates.get(row.id);
    if (!u) return row;
    const props = { ...row.props };
    const nextStartCell: DatabaseDate = {
      ...u.span.startCell,
      start: replaceDay(u.span.startCell.start, u.startDay),
    };
    if (endDatePropId) {
      if (u.span.startCell.end) nextStartCell.end = replaceDay(u.span.startCell.end, u.startDay + (dayNumber(u.span.startCell.end) - u.span.startDay));
      props[datePropId] = nextStartCell;
      if (u.span.endCell) {
        const nextEndCell: DatabaseDate = {
          ...u.span.endCell,
          start: replaceDay(u.span.endCell.start, u.endDay),
        };
        if (u.span.endCell.end) nextEndCell.end = replaceDay(u.span.endCell.end, u.endDay + (dayNumber(u.span.endCell.end) - u.span.endDay));
        props[endDatePropId] = nextEndCell;
      }
    } else {
      if (u.span.hasEndOnStartCell && u.span.startCell.end) {
        nextStartCell.end = replaceDay(u.span.startCell.end, u.endDay);
      } else if (u.endDay > u.startDay) {
        nextStartCell.end = formatDay(u.endDay);
      }
      props[datePropId] = nextStartCell;
    }
    return { ...row, props, updated: nextUpdated(row.updated) };
  });
  return { ...db, rows };
}

export function dependencyEdges(
  db: DatabaseDoc,
  rows: readonly DatabaseRow[],
  datePropId?: string,
  endDatePropId?: string,
): DependencyEdge[] {
  if (!db.dependencies?.enabled) return [];
  const { blockingPropertyId, blockedByPropertyId } = db.dependencies;
  const rowMap = new Map(rows.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const edges: DependencyEdge[] = [];

  const pushEdge = (fromRowId: string, toRowId: string) => {
    if (fromRowId === toRowId || !rowMap.has(fromRowId) || !rowMap.has(toRowId)) return;
    const key = fromRowId + "\0" + toRowId;
    if (seen.has(key)) return;
    seen.add(key);
    let conflict = false;
    if (datePropId) {
      const fromSpan = readRowSpan(rowMap.get(fromRowId)!, datePropId, endDatePropId);
      const toSpan = readRowSpan(rowMap.get(toRowId)!, datePropId, endDatePropId);
      if (fromSpan && toSpan && fromSpan.endDay >= toSpan.startDay) conflict = true;
    }
    edges.push({ fromRowId, toRowId, conflict });
  };

  for (const row of rows) {
    for (const target of linkIds(row, blockingPropertyId)) pushEdge(row.id, target);
    for (const blocker of linkIds(row, blockedByPropertyId)) pushEdge(blocker, row.id);
  }
  return edges;
}

// ---------------------------------------------------------------- Verification

const MAX_DATE_MS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

export function verifyRow(
  db: DatabaseDoc,
  rowId: string,
  propId: string,
  opts: { state: "verified" | "unverified"; verifiedBy?: string; days?: number | null; end?: string | null; now?: string },
): DatabaseDoc {
  assertWritable(db);
  const prop = db.properties.find((p) => p.id === propId);
  if (!prop) throw new EtudeError(`no property with id "${propId.slice(0, 120)}"`, 404);
  const endAfter = (days: number): string => {
    const end = new Date(parseIsoMs(stamp) + days * DAY_MS);
    if (!(Math.abs(days) <= MAX_VERIFICATION_DAYS) || !(end.getTime() <= MAX_DATE_MS)) {
      throw new EtudeError(`verification days must be at most ${MAX_VERIFICATION_DAYS}, ending by the year 9999`);
    }
    return end.toISOString();
  };
  if (prop.type !== "verification") throw new EtudeError(`"${prop.name}" is not a verification property`);
  const stamp = opts.now ?? new Date().toISOString();
  let value: DatabaseVerification;
  if (opts.state === "unverified") {
    value = { state: "unverified" };
  } else {
    let end: string | null = null;
    if (opts.end !== undefined) {
      end = opts.end !== null && /^\d{4}-\d{2}-\d{2}$/.test(opts.end) ? `${opts.end}T23:59:59.999Z` : opts.end;
    } else if (opts.days !== undefined) {
      end = opts.days === null ? null : endAfter(opts.days);
    } else if (prop.verificationDefaultDays != null) {
      end = endAfter(prop.verificationDefaultDays);
    }
    value = {
      state: "verified",
      ...(opts.verifiedBy ? { verifiedBy: opts.verifiedBy } : {}),
      start: stamp,
      end,
    };
  }
  return editRow(db, rowId, { props: { [propId]: value } }, opts.verifiedBy);
}

// ---------------------------------------------------------------- Buttons & Local Automations

export interface StepExecutionContext {
  now?: string;
  /** The day "@today" and date filters mean. Left out: the day `now` names, or this computer's local day. */
  today?: string;
  actor?: string;
  confirmed?: boolean;
  databases?: Record<string, DatabaseDoc>;
  depth?: number;
}
export interface ExternalRowWrite {
  databaseId: string;
  row: Partial<DatabaseRow>;
  templateId?: string | null;
}
export interface ConfirmationRequest {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}
export interface StepExecutionResult {
  doc: DatabaseDoc;
  createdRowIds: string[];
  externalWrites: ExternalRowWrite[];
  notifications: string[];
  openTarget?: string;
  needsConfirmation?: ConfirmationRequest;
}

/** The same day `queryDatabase` uses, so an automation agrees with the view that shows its result. */
function dayOf(ctx: StepExecutionContext): string {
  if (ctx.today ?? ctx.now) return (ctx.today ?? ctx.now!).slice(0, 10);
  return localDayKey(new Date());
}

function resolveDynamicValue(prop: DatabaseProperty | undefined, raw: ActionPropValue, nowIso: string, today: string, actor?: string): CellValue {
  if (raw === "@now") {
    return prop?.type === "date" ? { start: nowIso, includeTime: true } : nowIso;
  }
  if (raw === "@today") {
    return prop?.type === "date" ? { start: today } : today;
  }
  if (raw === "@me") {
    if (prop?.type === "person") return actor ? [actor] : [];
    return actor ?? "";
  }
  return raw;
}

function resolveActionProps(
  db: DatabaseDoc | undefined,
  input: Record<string, ActionPropValue>,
  nowIso: string,
  today: string,
  actor: string | undefined,
  existingProps?: Record<string, CellValue>,
  mode: "set" | "add" | "remove" = "set",
): Record<string, CellValue> {
  const out: Record<string, CellValue> = {};
  const byId = db ? new Map(db.properties.map((p) => [p.id, p])) : undefined;
  const byName = db ? new Map(db.properties.map((p) => [p.name.toLowerCase(), p])) : undefined;
  for (const [k, rawVal] of Object.entries(input)) {
    const prop = byId?.get(k) ?? byName?.get(k.toLowerCase());
    if (db && !prop) throw new EtudeError(`unknown property "${k.slice(0, 100)}"`);
    if (prop && isComputed(prop.type)) throw new EtudeError(`${prop.name} is a computed property`);
    const key = prop?.id ?? k;
    const resolved = resolveDynamicValue(prop, rawVal, nowIso, today, actor);
    if (mode === "set" || !prop || !existingProps) {
      out[key] = resolved;
      continue;
    }
    const prev = existingProps[key];
    if (prop.type === "multi_select" || prop.type === "relation" || prop.type === "person" || prop.type === "files") {
      const cur = Array.isArray(prev) ? prev : [];
      const deltaRaw = Array.isArray(resolved) ? resolved : resolved == null ? [] : [String(resolved)];
      const normalize = (item: string) =>
        prop.type === "multi_select"
          ? prop.options?.find((o) => o.id === item || o.name.toLowerCase() === item.toLowerCase())?.id ?? item
          : item;
      const delta = deltaRaw.map(normalize);
      if (mode === "add") {
        const merged = [...new Set([...cur, ...delta])];
        out[key] = prop.limit === 1 && merged.length > 1 ? merged.slice(-1) : merged;
      } else {
        const drop = new Set(delta);
        out[key] = cur.filter((id) => !drop.has(id));
      }
    } else if (prop.type === "number" && typeof resolved === "number") {
      const base = typeof prev === "number" ? prev : 0;
      out[key] = mode === "add" ? base + resolved : base - resolved;
    } else if (mode === "remove") {
      out[key] = prop.type === "title" ? "" : prop.type === "checkbox" ? false : null;
    } else {
      out[key] = resolved;
    }
  }
  return out;
}

export function executeSteps(
  db: DatabaseDoc,
  rowId: string | null,
  steps: readonly DatabaseActionStep[],
  ctx: StepExecutionContext = {},
): StepExecutionResult {
  assertWritable(db);
  const nowIso = ctx.now ?? new Date().toISOString();
  const today = dayOf(ctx);
  if (!ctx.confirmed) {
    const prompt = steps.find((s): s is Extract<DatabaseActionStep, { type: "confirm" }> => s.type === "confirm");
    if (prompt) {
      return {
        doc: db,
        createdRowIds: [],
        externalWrites: [],
        notifications: [],
        needsConfirmation: {
          title: prompt.title,
          ...(prompt.body !== undefined && { body: prompt.body }),
          ...(prompt.confirmLabel !== undefined && { confirmLabel: prompt.confirmLabel }),
          ...(prompt.cancelLabel !== undefined && { cancelLabel: prompt.cancelLabel }),
        },
      };
    }
  }

  let current = db;
  const createdRowIds: string[] = [];
  const externalWrites: ExternalRowWrite[] = [];
  const notifications: string[] = [];
  let openTarget: string | undefined;

  for (const step of steps.slice(0, 32)) {
    switch (step.type) {
      case "confirm":
        break;
      case "edit_row": {
        if (!rowId) throw new EtudeError("edit_row requires a target row", 400);
        const existing = current.rows.find((r) => r.id === rowId);
        if (!existing) throw new EtudeError(`no row with id "${rowId.slice(0, 120)}"`, 404);
        const props = resolveActionProps(current, step.props, nowIso, today, ctx.actor, existing.props, step.mode ?? "set");
        current = editRow(current, rowId, { props }, ctx.actor);
        break;
      }
      case "add_row": {
        if (!step.databaseId || step.databaseId === "self") {
          const newId = databaseId();
          const props = step.props ? resolveActionProps(current, step.props, nowIso, today, ctx.actor) : {};
          current = addRow(current, { id: newId, props }, step.templateId, ctx.actor);
          createdRowIds.push(newId);
        } else {
          const targetDb = ctx.databases && Object.hasOwn(ctx.databases, step.databaseId) ? ctx.databases[step.databaseId] : undefined;
          const props = step.props ? resolveActionProps(targetDb, step.props, nowIso, today, ctx.actor) : {};
          externalWrites.push({
            databaseId: step.databaseId,
            templateId: step.templateId,
            row: { props },
          });
        }
        break;
      }
      case "verify_row": {
        if (!rowId) throw new EtudeError("verify_row requires a target row", 400);
        const verProp = current.properties.find((p) => p.type === "verification");
        if (!verProp) throw new EtudeError("no verification property in this database");
        current = verifyRow(current, rowId, verProp.id, {
          state: step.state,
          verifiedBy: ctx.actor,
          days: step.days,
          now: nowIso,
        });
        break;
      }
      case "archive_row": {
        if (!rowId) throw new EtudeError("archive_row requires a target row", 400);
        current = editRow(current, rowId, { archived: true }, ctx.actor);
        break;
      }
      case "open_page": {
        if (!isSafeOpenTarget(step.target)) throw new EtudeError("unsafe or invalid open_page target", 400);
        const target = step.target.trim();
        if (target === "this") openTarget = rowId ?? undefined;
        else if (target === "created") openTarget = createdRowIds.at(-1);
        else openTarget = target;
        break;
      }
      case "notify":
        notifications.push(step.message);
        break;
    }
  }

  return {
    doc: current,
    createdRowIds,
    externalWrites,
    notifications,
    ...(openTarget !== undefined && { openTarget }),
  };
}

export interface AutomationEvent {
  type: "page_added" | "property_edited";
  rowId: string;
  changedProps?: readonly string[];
  beforeRow?: DatabaseRow;
}
export interface AutomationRunResult {
  doc: DatabaseDoc;
  ranIds: string[];
  createdRowIds: string[];
  externalWrites: ExternalRowWrite[];
  notifications: string[];
  errors: Record<string, string>;
}

function changedPropSet(event: AutomationEvent, row: DatabaseRow): Set<string> {
  if (event.changedProps) return new Set(event.changedProps);
  const changed = new Set<string>();
  if (!event.beforeRow) return changed;
  const keys = new Set([...Object.keys(event.beforeRow.props), ...Object.keys(row.props)]);
  for (const key of keys) {
    if (JSON.stringify(event.beforeRow.props[key]) !== JSON.stringify(row.props[key])) changed.add(key);
  }
  return changed;
}

export function runAutomations(
  db: DatabaseDoc,
  event: AutomationEvent,
  ctx: StepExecutionContext = {},
): AutomationRunResult {
  const empty: AutomationRunResult = { doc: db, ranIds: [], createdRowIds: [], externalWrites: [], notifications: [], errors: {} };
  // Never run automations on a locked DB or recursively from inside another automation.
  if (db.locked || (ctx.depth ?? 0) !== 0 || !db.automations?.length) return empty;

  const initialRow = db.rows.find((r) => r.id === event.rowId);
  if (!initialRow) return empty;

  const nowIso = ctx.now ?? new Date().toISOString();
  const today = dayOf(ctx);
  // Evaluate all triggers and view filters against the pre-automation row snapshot so
  // Automation A's mutations cannot chain into Automation B in the same invocation.
  const changed = event.type === "property_edited" ? changedPropSet(event, initialRow) : new Set<string>();
  const match = createFilterMatcher(db, { now: nowIso, today, actor: ctx.actor, databases: ctx.databases });

  let current = db;
  const ranIds: string[] = [];
  const createdRowIds: string[] = [];
  const externalWrites: ExternalRowWrite[] = [];
  const notifications: string[] = [];
  const errors: Record<string, string> = {};

  for (const auto of db.automations) {
    if (!auto.enabled || !auto.triggers.length) continue;
    if (!current.rows.some((r) => r.id === event.rowId)) break;

    if (auto.viewId) {
      const view = db.views.find((v) => v.id === auto.viewId);
      if (view?.filter && !match(view.filter, initialRow)) continue;
    }

    const matchTrigger = (t: (typeof auto.triggers)[number]): boolean => {
      if (t.type === "page_added") return event.type === "page_added";
      if (event.type !== "property_edited") return false;
      if (!t.propertyId) return changed.size > 0;
      if (!changed.has(t.propertyId)) return false;
      if (t.operator) return match({ propertyId: t.propertyId, operator: t.operator, value: t.value }, initialRow);
      if (t.value !== undefined) return match({ propertyId: t.propertyId, operator: "is", value: t.value }, initialRow);
      return true;
    };
    const matched = auto.triggerMatch === "all" ? auto.triggers.every(matchTrigger) : auto.triggers.some(matchTrigger);
    if (!matched) continue;

    try {
      const result = executeSteps(current, event.rowId, auto.actions, {
        ...ctx,
        now: nowIso,
        today,
        confirmed: true,
        depth: (ctx.depth ?? 0) + 1,
      });
      current = result.doc;
      if (auto.lastError && current.automations) {
        current = {
          ...current,
          automations: current.automations.map((a) => {
            if (a.id !== auto.id) return a;
            const copy = { ...a };
            delete copy.lastError;
            return copy;
          }),
        };
      }
      ranIds.push(auto.id);
      createdRowIds.push(...result.createdRowIds);
      externalWrites.push(...result.externalWrites);
      notifications.push(...result.notifications);
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
      errors[auto.id] = message;
      if (current.automations) {
        current = {
          ...current,
          automations: current.automations.map((a) => (a.id === auto.id ? { ...a, enabled: false, lastError: message } : a)),
        };
      }
    }
  }

  return { doc: current, ranIds, createdRowIds, externalWrites, notifications, errors };
}
