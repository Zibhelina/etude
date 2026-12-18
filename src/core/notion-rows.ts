import { rowTitle, type DatabaseDoc, type DatabaseProperty, type DatabaseRow } from "./database.ts";
import { linkId, sourceId, stem } from "./notion-archive.ts";
import { heading } from "./notion-markdown.ts";
import type { Warn } from "./notion-types.ts";
import { notionReferences } from "./notion-properties.ts";

export interface Table {
  path: string;
  title: string;
  id: string;
  database: DatabaseDoc;
}

export interface RowRef { table: Table; row: DatabaseRow }
type Page = { path: string; title: string; text: string; match?: RowRef };
const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

function group<T>(index: Map<string, T[]>, name: string, item: T) {
  const list = index.get(name);
  if (list) list.push(item);
  else index.set(name, [item]);
}

/** A page's full H1 often disambiguates two filenames clipped to the same 50 characters. */
export function matchRows(table: Table, pages: Page[], ids: Map<string, RowRef>, aliases: Map<string, string>, warn: Warn) {
  const db = table.database;
  const titles = new Map<string, DatabaseRow[]>(), prefixes = new Map<string, DatabaseRow[]>();
  const title = db.properties.find((p) => p.type === "title")!;
  for (const row of db.rows) {
    const refs = notionReferences(rowTitle(db, row));
    if (refs.length === 1 && refs[0].title) {
      const id = linkId(refs[0].href);
      if (id) ids.set(id, { table, row });
      row.props[title.id] = refs[0].title;
    }
    const name = key(rowTitle(db, row));
    group(titles, name, row);
    if (name.length >= 40) group(prefixes, name.slice(0, 40), row);
  }
  const claimed = new Set<DatabaseRow>();
  const remaining = new Set(pages);
  function bind(page: Page, row: DatabaseRow) {
    if (claimed.has(row)) return;
    const id = sourceId(stem(page.path));
    claimed.add(row);
    remaining.delete(page);
    page.match = { table, row };
    if (id) ids.set(id, page.match);
  }
  for (const page of pages) {
    const hit = ids.get(sourceId(stem(page.path)) ?? "");
    if (hit?.table === table) bind(page, hit.row);
  }
  for (const page of remaining) {
    const id = sourceId(stem(page.path));
    const names = [heading(page.text), id && aliases.get(id), page.title].filter((s): s is string => !!s);
    const candidates = names.map((name) => titles.get(key(name))).find(Boolean);
    if (!candidates) continue;
    if (candidates.length === 1) bind(page, candidates[0]);
    else if (candidates.length <= 100) {
      // A repeated title can still be unique once the exported property lines are included.
      const meta = page.text.trimStart().replace(/^# .*\n/, "").trimStart().split(/\n\s*\n/, 1)[0].split("\n");
      const score = (row: DatabaseRow) => db.properties.reduce((sum, p) => {
        const value = row.props[p.id];
        const label = p.options?.find((o) => o.id === value)?.name ?? value;
        return sum + Number(label != null && meta.includes(p.name + ": " + label));
      }, 0);
      const ranked = candidates.map((row) => ({ row, score: score(row) })).sort((a, b) => b.score - a.score);
      if (ranked[0].score > ranked[1].score) bind(page, ranked[0].row);
    }
  }
  for (const page of remaining) {
    const name = key(page.title);
    const prefix = prefixes.get(name.slice(0, 40));
    if (name.length >= 40 && prefix && prefix.length <= 100) {
      const hits = prefix.filter((r) => !claimed.has(r) && key(rowTitle(db, r)).startsWith(name));
      if (hits.length === 1) bind(page, hits[0]);
    }
    if (!page.match && (prefix || titles.has(name))) warn("ambiguous", page.title);
  }
}

export function referenceTitles(tables: Table[]) {
  const titles = new Map<string, string>();
  for (const { database } of tables) {
    for (const row of database.rows) {
      for (const value of Object.values(row.props)) {
        if (typeof value !== "string" || !value.includes("(")) continue;
        for (const { title, href } of notionReferences(value)) {
          const id = linkId(href);
          if (id && title) titles.set(id, title);
        }
      }
    }
  }
  return titles;
}

/** Pair inverse properties only when their edges agree. Independent links can join the same two tables. */
export function connectRows(tables: Table[], resolve: (from: string, href: string, label: string) => RowRef | undefined, warn: Warn) {
  const relations: { source: Table; target: Table; prop: DatabaseProperty; edges: Set<string> }[] = [];
  for (const source of tables) {
    for (const prop of source.database.properties) {
      if (prop.type !== "text") continue;
      const cells = new Map<DatabaseRow, string[]>();
      const edges = new Set<string>();
      let target: Table | undefined;
      let invalid = false, references = false;
      for (const row of source.database.rows) {
        const value = row.props[prop.id];
        if (!value || typeof value !== "string") continue;
        const links = notionReferences(value);
        if (!links.length) { invalid = true; continue; }
        references = true;
        const ids = new Set<string>();
        for (const link of links) {
          const hit = resolve(source.path, link.href, link.title);
          if (!hit || target && hit.table !== target) { invalid = true; break; }
          target = hit.table;
          ids.add(hit.row.id);
          edges.add(row.id + "/" + hit.row.id);
        }
        cells.set(row, [...ids]);
      }
      if (invalid || !target) {
        if (references) warn("unresolved", source.title + " / " + prop.name);
        continue;
      }
      prop.type = "relation";
      prop.wrap = true;
      for (const view of source.database.views) {
        if (view.layout === "table") (view.widths ??= {})[prop.id] = 232;
      }
      prop.databaseId = source === target ? "self" : target.id;
      for (const row of source.database.rows) row.props[prop.id] = cells.get(row) ?? [];
      relations.push({ source, target, prop, edges });
    }
  }
  const namedSelfPair = (a: string, b: string) =>
    (/^parent(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i.test(a) && /^sub(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i.test(b))
    || (/^sub(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i.test(a) && /^parent(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i.test(b))
    || (/^(?:blocking|blocks)$/i.test(a) && /^blocked[\s_-]+by$/i.test(b))
    || (/^blocked[\s_-]+by$/i.test(a) && /^(?:blocking|blocks)$/i.test(b));
  const inverse = (a: typeof relations[number]) => relations.filter((b) =>
    b !== a && b.target === a.source && b.source === a.target && b.edges.size === a.edges.size &&
    [...b.edges].every((pair) => a.edges.has(pair.split("/").reverse().join("/"))));
  for (const rel of relations) {
    if (rel.prop.inverseId) continue;
    let candidates = inverse(rel).filter((c) => !c.prop.inverseId);
    if (candidates.length > 1 && rel.source === rel.target) {
      const named = candidates.filter((c) => namedSelfPair(rel.prop.name, c.prop.name));
      if (named.length === 1) candidates = named;
    }
    if (candidates.length !== 1) continue;
    const targetInv = inverse(candidates[0]).filter((c) => !c.prop.inverseId);
    if (targetInv.length > 1 && !(rel.source === rel.target && namedSelfPair(rel.prop.name, candidates[0].prop.name))) continue;
    const other = candidates[0].prop;
    rel.prop.inverseId = other.id;
    rel.prop.inverseName = other.name;
    other.inverseId = rel.prop.id;
    other.inverseName = rel.prop.name;
  }
  return relations.length;
}
