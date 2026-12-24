import { blankPage } from "./database-starters.ts";
import { subitemLinkIds } from "./database-subitems.ts";
import { type CellValue, type DatabaseDoc, databaseId, type DatabasePerson, type DatabaseRow, type RowPage } from "./database-types.ts";
import { actorOf, bool, counter, coverOf, fail, finite, idOf, MAX_ROWS, now, personOf, string, unique } from "./database-validate-values.ts";
import { propsReader } from "./database-validate.ts";
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";

// Edits keep previous snapshots intact for undo. Whole scenes and rich documents are rechecked on save.
export function writable(db: DatabaseDoc) {
  if (db.locked) throw new EtudeError("unlock the database before editing it", 409);
}

export function requireId<T extends { id: string }>(items: T[], id: string, what: string): T {
  const item = items.find((x) => x.id === id);
  if (!item) throw new EtudeError(`no ${what} with id "${String(id).slice(0, 120)}"`, 404);
  return item;
}

function bodyOf(doc: DocNode | undefined): DocNode {
  if (doc === undefined) return blankPage();
  if (doc?.type !== "doc") fail("a database row body must be a rich document");
  return structuredClone(doc);
}

export function styleOf(input: Partial<RowPage>, base?: RowPage, copy = false) {
  const icon = input.icon === undefined ? base?.icon : input.icon;
  return {
    icon: icon == null ? null : string(icon, "icon", 120),
    cover: coverOf(input.cover === undefined ? base?.cover : input.cover),
    doc: input.doc === undefined && base && !copy ? base.doc : bodyOf(input.doc ?? base?.doc),
  };
}

function defaults(db: DatabaseDoc, actor?: string): Record<string, CellValue> {
  const props: Record<string, CellValue> = {};
  for (const p of db.properties) {
    if (p.type === "title") props[p.id] = "";
    if (p.type === "checkbox") props[p.id] = false;
    if (p.type === "status") {
      const explicit = p.defaultOptionId && p.options?.some((o) => o.id === p.defaultOptionId) ? p.defaultOptionId : undefined;
      props[p.id] = explicit ?? p.options?.find((o) => o.group === "todo")?.id ?? p.options?.[0]?.id ?? null;
    }
    if (p.type === "select" && p.defaultOptionId && p.options?.some((o) => o.id === p.defaultOptionId)) {
      props[p.id] = p.defaultOptionId;
    }
    if (p.type === "person" && p.defaultPerson) {
      if (p.defaultPerson === "created_by") {
        if (actor) props[p.id] = [actor];
      } else {
        props[p.id] = [p.defaultPerson];
      }
    }
  }
  return props;
}

export function uniquePropertyName(db: DatabaseDoc, base: string): string {
  const stem = (base.trim() || "Property").slice(0, 240);
  const used = new Set(db.properties.map((p) => p.name.toLowerCase()));
  if (!used.has(stem.toLowerCase())) return stem;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${stem} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  fail(`too many properties named "${stem.slice(0, 80)}"`);
}

export function uniqueTemplateName(db: DatabaseDoc, base: string): string {
  const stem = (base.trim() || "Template").slice(0, 240);
  const used = new Set(db.templates.map((t) => t.name.toLowerCase()));
  if (!used.has(stem.toLowerCase())) return stem;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${stem} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  fail(`too many templates named "${stem.slice(0, 80)}"`);
}

export function addPerson(db: DatabaseDoc, input: Omit<DatabasePerson, "id"> & { id?: string }): DatabaseDoc {
  writable(db);
  const person = personOf({ ...input, id: input.id ?? databaseId() });
  const people = unique([...(db.people ?? []), person], "person", false);
  if (people.length > 500) throw new EtudeError("at most 500 people", 413);
  return { ...db, people };
}

export function removePerson(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.people ?? [], id, "person");
  const people = (db.people ?? []).filter((p) => p.id !== id);
  const next: DatabaseDoc = { ...db };
  if (people.length) next.people = people;
  else delete next.people;
  return next;
}

/** Batch path keeps CSV import linear in row count. null explicitly bypasses the default template. */
export function addRows(db: DatabaseDoc, rows: Partial<DatabaseRow>[], templateId?: string | null, actor?: string): DatabaseDoc {
  writable(db);
  if (db.rows.length + rows.length > MAX_ROWS) throw new EtudeError(`at most ${MAX_ROWS} rows`, 413);
  const cleanActor = actor !== undefined && actor !== "" ? actorOf(actor, "actor") : undefined;
  const propsOf = propsReader(db.properties, true);
  const template = templateId === undefined ? db.templates.find((t) => t.isDefault) : templateId === null ? undefined : requireId(db.templates, templateId, "template");
  const init = defaults(db, cleanActor);
  const ids = new Set(db.rows.map((r) => r.id));
  const all = db.rows.slice();
  let nextUniqueId = db.nextUniqueId;
  let order = db.rows.reduce((n, r) => Math.max(n, r.order + 1), 0);
  for (const input of rows) {
    const id = idOf(input.id ?? databaseId());
    if (ids.has(id)) fail("duplicate row id");
    ids.add(id);
    const stamp = now();
    const props = { ...init, ...(template && structuredClone(template.props)), ...propsOf(input.props ?? {}) };
    const row: DatabaseRow = {
      id, ...styleOf(input, template, true), props, archived: bool(input.archived ?? false),
      created: stamp, updated: stamp, order: finite(input.order ?? order), uniqueId: counter(nextUniqueId++),
    };
    if (cleanActor) {
      row.createdBy = cleanActor;
      row.updatedBy = cleanActor;
    }
    all.push(row);
    order = Math.max(order, row.order + 1);
  }
  return { ...db, rows: all, nextUniqueId };
}

export function addRow(db: DatabaseDoc, input: Partial<DatabaseRow> = {}, templateId?: string | null, actor?: string): DatabaseDoc {
  return addRows(db, [input], templateId, actor);
}

type RowIds = ReadonlySet<string> | readonly string[];

function checkMissingRows(missing: Set<string>) {
  for (const id of missing) throw new EtudeError(`no row with id "${String(id).slice(0, 120)}"`, 404);
}

export function nextRowUpdated(prev: string): string {
  return new Date(Math.max(Date.now(), Date.parse(prev) + 1)).toISOString();
}

function syncAndValidateSubitems(
  db: DatabaseDoc,
  rows: DatabaseRow[],
  beforeEdited: ReadonlyMap<string, DatabaseRow>,
  parsedPatch: Record<string, CellValue>,
  cleanActor?: string,
): DatabaseRow[] {
  const sub = db.subitems;
  if (!sub?.enabled) return rows;
  const { parentPropertyId, childPropertyId } = sub;
  const modifiesParent = Object.hasOwn(parsedPatch, parentPropertyId);
  const modifiesChild = Object.hasOwn(parsedPatch, childPropertyId);
  if (!modifiesParent && !modifiesChild) return rows;

  const byId = new Map(rows.map((r) => [r.id, r]));
  const cloned = new Set<string>();
  const mutableRow = (rowId: string): DatabaseRow | undefined => {
    const cur = byId.get(rowId);
    if (!cur) return undefined;
    if (!cloned.has(rowId)) {
      const copy: DatabaseRow = {
        ...cur,
        props: { ...cur.props },
        updated: nextRowUpdated(cur.updated),
        ...(cleanActor ? { updatedBy: cleanActor } : {}),
      };
      byId.set(rowId, copy);
      cloned.add(rowId);
      return copy;
    }
    return cur;
  };
  const arraysEqual = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

  if (modifiesParent) {
    for (const [rowId, beforeRow] of beforeEdited) {
      const oldParents = subitemLinkIds(beforeRow, parentPropertyId);
      const newParents = subitemLinkIds(byId.get(rowId)!, parentPropertyId);
      for (const oldParentId of oldParents) {
        if (newParents.includes(oldParentId)) continue;
        const parentRow = byId.get(oldParentId);
        if (!parentRow) continue;
        const curChildren = subitemLinkIds(parentRow, childPropertyId);
        if (curChildren.includes(rowId)) {
          mutableRow(oldParentId)!.props[childPropertyId] = curChildren.filter((id) => id !== rowId);
        }
      }
      for (const newParentId of newParents) {
        if (newParentId === rowId) continue;
        const parentRow = byId.get(newParentId);
        if (!parentRow) continue;
        const curChildren = subitemLinkIds(parentRow, childPropertyId);
        if (!curChildren.includes(rowId)) {
          mutableRow(newParentId)!.props[childPropertyId] = [...curChildren, rowId];
        }
      }
    }
  }

  if (modifiesChild) {
    for (const [rowId, beforeRow] of beforeEdited) {
      const oldChildren = subitemLinkIds(beforeRow, childPropertyId);
      const newChildren = subitemLinkIds(byId.get(rowId)!, childPropertyId);
      for (const oldChildId of oldChildren) {
        if (newChildren.includes(oldChildId)) continue;
        const childRow = byId.get(oldChildId);
        if (!childRow) continue;
        const curParents = subitemLinkIds(childRow, parentPropertyId);
        if (curParents.includes(rowId)) {
          mutableRow(oldChildId)!.props[parentPropertyId] = curParents.filter((id) => id !== rowId);
        }
      }
      for (const newChildId of newChildren) {
        if (newChildId === rowId) continue;
        const childRow = byId.get(newChildId);
        if (!childRow) continue;
        const curParents = subitemLinkIds(childRow, parentPropertyId);
        if (!arraysEqual(curParents, [rowId])) {
          // Detach child from any prior parent before re-attaching under rowId.
          for (const prevParentId of curParents) {
            if (prevParentId === rowId) continue;
            const prevParentRow = byId.get(prevParentId);
            if (!prevParentRow) continue;
            const prevChildren = subitemLinkIds(prevParentRow, childPropertyId);
            if (prevChildren.includes(newChildId)) {
              mutableRow(prevParentId)!.props[childPropertyId] = prevChildren.filter((id) => id !== newChildId);
            }
          }
          mutableRow(newChildId)!.props[parentPropertyId] = [rowId];
        }
      }
    }
  }

  const candidateRows = rows.map((r) => byId.get(r.id)!);
  const adj = new Map<string, Set<string>>();
  const addEdge = (parent: string, child: string) => {
    let list = adj.get(parent);
    if (!list) adj.set(parent, list = new Set());
    list.add(child);
  };
  for (const row of candidateRows) {
    for (const childId of subitemLinkIds(row, childPropertyId)) {
      if (byId.has(childId)) addEdge(row.id, childId);
    }
    for (const parentId of subitemLinkIds(row, parentPropertyId)) {
      if (byId.has(parentId)) addEdge(parentId, row.id);
    }
  }
  const canReach = (start: string, target: string): boolean => {
    if (start === target) return true;
    const visited = new Set<string>([start]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      for (const next of adj.get(cur) ?? []) {
        if (next === target) return true;
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };
  for (const rowId of beforeEdited.keys()) {
    const row = byId.get(rowId)!;
    if (modifiesParent) {
      for (const parentId of subitemLinkIds(row, parentPropertyId)) {
        if (parentId === rowId || (byId.has(parentId) && canReach(rowId, parentId))) {
          throw new EtudeError("sub-item cycle is not allowed", 400);
        }
      }
    }
    if (modifiesChild) {
      for (const childId of subitemLinkIds(row, childPropertyId)) {
        if (childId === rowId || (byId.has(childId) && canReach(childId, rowId))) {
          throw new EtudeError("sub-item cycle is not allowed", 400);
        }
      }
    }
  }
  return candidateRows;
}

export function updateRows(db: DatabaseDoc, ids: RowIds, patch: Partial<DatabaseRow>, actor?: string): DatabaseDoc {
  writable(db);
  const missing = new Set(ids);
  if (!missing.size) return db;
  const cleanActor = actor !== undefined && actor !== "" ? actorOf(actor, "actor") : undefined;
  const propsOf = propsReader(db.properties, true);
  const parsedPatch = patch.props !== undefined ? propsOf(patch.props) : undefined;
  const tracksSubitems = !!(
    db.subitems?.enabled
    && parsedPatch
    && (Object.hasOwn(parsedPatch, db.subitems.parentPropertyId) || Object.hasOwn(parsedPatch, db.subitems.childPropertyId))
  );
  const beforeEdited = tracksSubitems ? new Map<string, DatabaseRow>() : undefined;
  const orderOnly = patch.order !== undefined
    && patch.props === undefined
    && patch.icon === undefined
    && patch.cover === undefined
    && patch.doc === undefined
    && patch.archived === undefined;
  const rows = db.rows.map((prev) => {
    if (!missing.delete(prev.id)) return prev;
    if (beforeEdited) beforeEdited.set(prev.id, prev);
    if (orderOnly) {
      const nextOrder = finite(patch.order);
      return nextOrder === prev.order ? prev : { ...prev, order: nextOrder };
    }
    const next: DatabaseRow = {
      ...prev, ...styleOf(patch, prev), props: parsedPatch ? { ...prev.props, ...structuredClone(parsedPatch) } : { ...prev.props },
      archived: bool(patch.archived ?? prev.archived), order: finite(patch.order ?? prev.order),
      updated: nextRowUpdated(prev.updated),
    };
    if (cleanActor) next.updatedBy = cleanActor;
    return next;
  });
  checkMissingRows(missing);
  const finalRows = beforeEdited && parsedPatch ? syncAndValidateSubitems(db, rows, beforeEdited, parsedPatch, cleanActor) : rows;
  return { ...db, rows: finalRows };
}

export function editRow(db: DatabaseDoc, id: string, patch: Partial<DatabaseRow>, actor?: string): DatabaseDoc {
  return updateRows(db, [id], patch, actor);
}

export function archiveRows(db: DatabaseDoc, ids: RowIds, actor?: string): DatabaseDoc {
  return updateRows(db, ids, { archived: true }, actor);
}

export function deleteRows(db: DatabaseDoc, ids: RowIds): DatabaseDoc {
  writable(db);
  const selected = ids instanceof Set ? ids : new Set(ids);
  if (!selected.size) return db;
  const missing = new Set<string>(selected);
  const self = db.properties.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
  function unlink<T extends RowPage>(row: T): T {
    let props = row.props;
    for (const p of self) {
      const links = props[p.id];
      if (!Array.isArray(links) || !links.some(key => selected.has(key))) continue;
      if (props === row.props) props = { ...row.props };
      props[p.id] = links.filter((key) => !selected.has(key));
    }
    return props === row.props ? row : { ...row, props, ...("updated" in row && { updated: now() }) };
  }
  const rows: DatabaseRow[] = [];
  for (const row of db.rows) if (!missing.delete(row.id)) rows.push(unlink(row));
  checkMissingRows(missing);
  return { ...db, rows, templates: db.templates.map(unlink) };
}

export function removeRow(db: DatabaseDoc, id: string): DatabaseDoc {
  return deleteRows(db, [id]);
}
