// A relation stores row ids in two ordinary note scenes. Only local edits are mirrored:
// incoming Sync and shared-space snapshots already carry both ends.
import { databaseId, editProperty, type DatabaseDoc, type DatabaseProperty, type DatabaseRow } from "./database.ts";
import type { DocNode } from "./notes-md.ts";
import { EtudeError } from "./errors.ts";

export type MirrorDatabase = (id: string, before: DatabaseDoc | null, after: DatabaseDoc) => void;

/** Called on a freshly checked document, before persistence. Undo must not rewind the id allocator. */
export function prepareDatabase(next: DatabaseDoc, before: DatabaseDoc | null, relocating = false) {
  if (before?.locked && next.locked !== false && !relocating) throw new EtudeError("unlock the database before editing it", 409);
  if (before) {
    next.nextUniqueId = Math.max(next.nextUniqueId, before.nextUniqueId);
    const rows = new Map(before.rows.map((r) => [r.id, r]));
    for (const row of next.rows) {
      const old = rows.get(row.id);
      if (!old) continue;
      if (row.created !== old.created || row.uniqueId !== old.uniqueId) throw new EtudeError("a row's creation time and unique id are permanent");
      if (!relocating && Date.parse(row.updated) <= Date.parse(old.updated)) {
        row.updated = old.updated;
        const nextOrder = row.order;
        row.order = old.order;
        const changed = JSON.stringify(row) !== JSON.stringify(old);
        row.order = nextOrder;
        if (changed) row.updated = new Date(Math.max(Date.now(), Date.parse(old.updated) + 1)).toISOString();
      }
    }
  }
  for (const p of next.properties) {
    if (p.type === "relation" && !p.inverseId && p.inverseName) {
      // Keep the native file in the same field order as checkDatabase.
      const name = p.inverseName;
      delete p.inverseName;
      p.inverseId = databaseId();
      p.inverseName = name;
    }
  }
}

const ids = (row: DatabaseRow, key: string): string[] => {
  const value = row.props[key];
  return Array.isArray(value) ? value : [];
};

function reverse(rows: DatabaseRow[], key: string): Map<string, Set<string>> {
  const byTarget = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const id of ids(row, key)) {
      let links = byTarget.get(id);
      if (!links) byTarget.set(id, links = new Set());
      links.add(row.id);
    }
  }
  return byTarget;
}

type Pair = DatabaseProperty & { type: "relation"; inverseId: string };
const paired = (p: DatabaseProperty): p is Pair => p.type === "relation" && !!p.inverseId;
const same = (a: Pair, b: Pair) => a.id === b.id && a.inverseId === b.inverseId && a.databaseId === b.databaseId;
const targetId = (p: DatabaseProperty, self: string) => !p.databaseId || p.databaseId === "self" ? self : p.databaseId;

/** Compute all affected documents before writing any of them. Applying only edge deltas lets either end edit a self relation. */
export function inverseChanges(
  sourceId: string, sourceTitle: string, before: DatabaseDoc | null, after: DatabaseDoc, read: (id: string) => DatabaseDoc,
): Map<string, DatabaseDoc> {
  const old = before?.properties.filter(paired) ?? [];
  const current = after.properties.filter(paired);
  const changes = new Map<string, DatabaseDoc>();
  const disconnectedSelf = new Set<string>();
  function apply(p: Pair, removing: boolean) {
    const target = targetId(p, sourceId);
    const previous = old.find((x) => same(p, x));
    const rename = previous && p.inverseName && p.inverseName !== previous.inverseName;
    const was = reverse(previous ? before!.rows : [], p.id);
    const next = reverse(removing ? [] : after.rows, p.id);
    const diff = new Set([...was.keys(), ...next.keys()]);
    for (const key of diff) {
      const a = was.get(key), b = next.get(key);
      if (a && b && a.size === b.size && [...a].every((v) => b.has(v))) diff.delete(key);
    }
    if (previous && !removing && !diff.size && !rename && previous.name === p.name) return;
    let doc = changes.get(target);
    if (!doc) {
      try {
        doc = structuredClone(read(target));
      } catch (error) {
        // A property pointing at a permanently removed note must still be removable.
        if (error instanceof EtudeError && error.status === 404 && previous && !rename && previous.name === p.name) {
          const adding = [...diff].some((id) => [...(next.get(id) ?? [])].some((row) => !was.get(id)?.has(row)));
          if (!adding) return;
        }
        throw error;
      }
    }
    const inverse = doc.properties.find((x) => x.id === p.inverseId);
    if (inverse && (inverse.type !== "relation" || targetId(inverse, target) !== sourceId || inverse.inverseId && inverse.inverseId !== p.id)) {
      throw new EtudeError("the inverse property is already in use", 409);
    }
    if (removing) {
      if (!inverse || inverse.inverseId !== p.id) return;
      // Keep the other property's identity and existing links intact as a one-way relation for views and rollups.
      delete inverse.inverseId;
      delete inverse.inverseName;
      if (target === sourceId) disconnectedSelf.add(inverse.id);
      changes.set(target, doc);
      return;
    } else if (!inverse) {
      const base = (p.inverseName || sourceTitle || "Related").slice(0, 80);
      let name = base;
      for (let n = 2; doc.properties.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${base} ${n}`;
      doc.properties.push({ id: p.inverseId, name, type: "relation", databaseId: target === sourceId ? "self" : sourceId, inverseId: p.id, inverseName: p.name });
    } else {
      inverse.inverseId = p.id;
      inverse.inverseName = p.name;
      if (rename) doc = editProperty(doc, inverse.id, { name: p.inverseName });
    }
    const targetInverse = doc.properties.find((x) => x.id === p.inverseId);
    const evictedForward: { sourceRowId: string; targetRowId: string }[] = [];
    for (const row of doc.rows) {
      if (!diff.delete(row.id)) continue;
      const existing = ids(row, p.inverseId);
      const keep = existing.filter((id) => !was.get(row.id)?.has(id) || next.get(row.id)?.has(id));
      let linked = [...new Set([...keep, ...(next.get(row.id) ?? [])])];
      if (targetInverse?.limit === 1 && linked.length > 1) {
        const kept = linked[linked.length - 1];
        for (const evictedId of linked.slice(0, -1)) {
          evictedForward.push({ sourceRowId: evictedId, targetRowId: row.id });
        }
        linked = [kept];
      }
      if (linked.length === existing.length && linked.every((v, i) => existing[i] === v)) continue;
      row.props[p.inverseId] = linked;
      row.updated = new Date().toISOString();
    }
    if ([...diff].some((id) => next.has(id))) throw new EtudeError("the related row no longer exists", 409);
    changes.set(target, doc);
    if (evictedForward.length) {
      const sourceDoc = changes.get(sourceId) ?? structuredClone(after);
      let sourceModified = false;
      for (const { sourceRowId, targetRowId } of evictedForward) {
        const srcRow = sourceDoc.rows.find((r) => r.id === sourceRowId);
        if (!srcRow) continue;
        const cur = ids(srcRow, p.id);
        const filtered = cur.filter((id) => id !== targetRowId);
        if (filtered.length !== cur.length) {
          srcRow.props[p.id] = filtered;
          srcRow.updated = new Date().toISOString();
          sourceModified = true;
        }
      }
      if (sourceModified) changes.set(sourceId, sourceDoc);
    }
  }
  for (const p of old) if (!current.some((x) => same(x, p))) apply(p, true);
  for (const p of current) if (!disconnectedSelf.has(p.id)) apply(p, false);
  return changes;
}

type ResolveId = (id: string) => string | undefined;

/** Only note references change on a move. Plain text equal to the source id stays literal. */
function repointPage(doc: DocNode, resolve: ResolveId): number {
  let changed = 0;
  const visit = (node: DocNode) => {
    if (["noteLink", "databaseEmbed", "canvasEmbed", "kanbanEmbed", "portal"].includes(node.type) && typeof node.attrs?.id === "string") {
      const next = resolve(node.attrs.id);
      if (next && next !== node.attrs.id) {
        node.attrs.id = next;
        changed++;
      }
    }
    node.content?.forEach(visit);
  };
  visit(doc);
  return changed;
}

export function repointDatabase(database: DatabaseDoc, resolve: ResolveId) {
  let changed = 0;
  for (const p of database.properties) {
    if (p.type !== "relation" || !p.databaseId) continue;
    const next = resolve(p.databaseId);
    if (next && next !== p.databaseId) {
      p.databaseId = next;
      changed++;
    }
  }
  for (const r of database.rows) changed += repointPage(r.doc, resolve);
  for (const t of database.templates) changed += repointPage(t.doc, resolve);
  return { value: database, changed };
}

export function movedDatabaseReferences<Board extends { cards: Record<string, { doc: DocNode }> }>(
  n: {kind:string; doc:DocNode; board?: Board | null; database?:DatabaseDoc | null}, from:string, to:string,
) {
  const resolve = (id: string) => id === from || id.startsWith(from + "/") ? to + id.slice(from.length) : undefined;
  if (n.database) {
    if (repointDatabase(n.database, resolve).changed) return { database: n.database };
  } else if (n.board) {
    let changed = 0;
    for (const card of Object.values(n.board.cards)) changed += repointPage(card.doc, resolve);
    if (changed) return { board: n.board };
  } else if (n.kind === "page" && repointPage(n.doc, resolve)) return { doc: n.doc };
}

// A whole scene is one last-writer-wins register. Also diff each two-way edge so editing a
// title offline cannot mask a concurrent addition or removal made from the other end.
// The scene stays complete for older clients. No local ids or additional tables are needed.
const edgeKey = (p: Pair, r: DatabaseRow) => p.id + ":" + p.inverseId + ":" + r.id;
export function relationRegisters(d: DatabaseDoc) {
  const links: Record<string, Record<string, true>> = {};
  for (const p of d.properties.filter(paired)) {
    if (!p.databaseId || p.databaseId === "self") continue;
    for (const r of d.rows) {
      // A marker survives deletion of the last link and distinguishes it from a pre-feature snapshot.
      if (r.props[p.id] !== undefined) links[edgeKey(p, r)] = { active: true, ...Object.fromEntries(ids(r, p.id).map((id) => ["+" + id, true])) };
    }
  }
  return links;
}

export function projectRelations(d: DatabaseDoc, registers: unknown): void {
  if (!registers || typeof registers !== "object") return;
  for (const p of d.properties.filter(paired)) {
    if (!p.databaseId || p.databaseId === "self") continue;
    for (const r of d.rows) {
      const cell = (registers as Record<string, Record<string, unknown>>)[edgeKey(p, r)];
      if (!cell || cell.active !== true) continue;
      const links = new Set(Object.keys(cell).filter((key) => key.startsWith("+") && cell[key] === true).map((key) => key.slice(1)));
      const prior = ids(r, p.id);
      const ordered = prior.filter((id) => links.delete(id)).concat([...links].sort());
      if (ordered.length || prior.length || r.props[p.id] === undefined) r.props[p.id] = ordered;
    }
  }
}
