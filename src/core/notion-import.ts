// Resolve the whole export before inserting anything. Row pages, forward links and inverse
// relations all need identities that may appear later, even in a different ZIP part.
import { checkDatabase, databaseId, rowTitle, type DatabaseDoc } from "./database.ts";
import type { Etude } from "./engine.ts";
import { EtudeError } from "./errors.ts";
import { mediaType } from "./media.ts";
import { checkDoc, type DocNode } from "./notes.ts";
import { base, clean, dir, linkId, readNotionZip, relativePath, sourceId, stem } from "./notion-archive.ts";
import { heading, notionDoc, rowBody } from "./notion-markdown.ts";
import { notionDatabase } from "./notion-properties.ts";
import { connectRows, matchRows, referenceTitles, type RowRef, type Table } from "./notion-rows.ts";
import type { NotionImportResult, NotionOptions, NotionPreview, NotionWarning, Warn } from "./notion-types.ts";
export { NOTION_MAX_UPLOAD, type NotionImportResult, type NotionOptions, type NotionPreview } from "./notion-types.ts";

interface Entry {
  path: string;
  id: string;
  title: string;
  kind: NotionPreview["items"][number]["kind"];
  parent?: Entry;
  match?: RowRef;
  text: string;
  doc?: DocNode;
  database?: DatabaseDoc;
  file?: string;
}

const make = (path: string, kind: Entry["kind"]): Entry => ({
  path, kind, title: clean(kind === "folder" ? path : stem(path)), id: databaseId(), text: "",
});
const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\r\n?/g, "\n");

function plan(bytes: Uint8Array, rootTitle?: string, engine?: Etude) {
  const { files, directories } = readNotionZip(bytes);
  const messages = new Map<string, NotionWarning>();
  const warn: Warn = (kind, detail) => {
    const reason = {
      ambiguous: "Ambiguous row kept as a page", unresolved: "Unresolved or mixed relation kept as text",
      units: "Mixed units kept as text", missingFiles: "Missing attachments", emptyFile: "Skipped empty file", missingLink: "Missing link",
      button: "Notion button actions are not included in Markdown & CSV exports",
    }[kind];
    messages.set(reason + ": " + detail, { kind, detail });
  };
  const assets = new Map<string, string>();
  function media(path: string) {
    const data = files.get(path);
    if (!data || /\.(?:md|csv)$/i.test(path)) return;
    if (!data.length) { warn("emptyFile", path); return; }
    let file = assets.get(path);
    if (!file) {
      // Preview needs valid references for schema checks, but needn't hash large attachments.
      file = engine ? engine.storeMedia(base(path), data, { dryRun: true, attachment: true }).file :
        "files/" + assets.size.toString(16).padStart(64, "0") + (mediaType(path)?.extension ?? ".bin");
      assets.set(path, file);
    }
    return file;
  }
  function attachment(from: string, href: string) {
    const path = relativePath(from, href);
    if (!path) return;
    if (files.has(path)) return media(path);
    // CSV paths may be relative to the database folder, or to the export root.
    const nested = relativePath(stem(from) + "/_", href);
    if (nested && files.has(nested)) return media(nested);
    const root = relativePath("", href);
    if (root) return media(root);
  }

  const paths = new Map<string, Entry>(), ids = new Map<string, Entry>();
  const siblings = new Map<string, Entry | null>();
  const siblingKey = (path: string) => dir(path) + "/" + clean(path);
  const sources: Entry[] = [];
  const tables: (Entry & Table)[] = [];
  const full = new Map<string, string>();
  for (const path of files.keys()) {
    const id = sourceId(stem(path));
    if (id && /_all\.csv$/i.test(path)) full.set(id, path);
  }
  for (const [path, data] of files) {
    const kind = /\.md$/i.test(path) ? "page" : /\.csv$/i.test(path) ? "database" : /\.pdf$/i.test(path) ? "pdf" : null;
    if (!kind) continue;
    const id = sourceId(stem(path));
    if (kind === "database" && id && full.has(id) && full.get(id) !== path) continue;
    const entry = make(path, kind);
    if (kind === "database") {
      try {
        const database = notionDatabase(decodeText(data), (href) => attachment(path, href), warn);
        tables.push(Object.assign(entry, { database }));
      } catch (error) {
        if (error instanceof EtudeError) throw new EtudeError(path + ": " + error.message, error.status);
        throw error;
      }
    } else if (kind === "page") {
      entry.text = decodeText(data);
    } else {
      entry.file = media(path);
      if (!entry.file) continue;
    }
    if (id) ids.set(id, entry);
    paths.set(path, entry);
    if (kind !== "pdf") {
      paths.set(stem(path), entry);
      const key = siblingKey(stem(path));
      siblings.set(key, siblings.has(key) ? null : entry);
    }
    sources.push(entry);
  }
  if (!sources.length) throw new EtudeError("No Markdown, CSV or PDF files found. Choose a Notion Markdown & CSV export.");

  function folder(path: string): Entry | undefined {
    if (!path) return;
    const id = sourceId(path);
    let item = paths.get(path) ?? (id && ids.get(id));
    if (!item) {
      const sibling = siblings.get(siblingKey(path));
      if (sibling && (!id || !sourceId(stem(sibling.path)))) item = sibling;
    }
    if (!item || dir(item.path) !== dir(path)) {
      item = make(path, "folder");
      sources.push(item);
    }
    if (id && !ids.has(id)) ids.set(id, item);
    paths.set(path, item);
    return item;
  }
  for (const path of directories) folder(path);
  const children = new Map<Entry, Entry[]>();
  for (const item of sources) {
    item.parent = folder(dir(item.path));
    if (item.parent) {
      const siblings = children.get(item.parent);
      if (siblings) siblings.push(item);
      else children.set(item.parent, [item]);
    }
  }
  const rows = new Map<string, RowRef>();
  const aliases = referenceTitles(tables);
  for (const table of tables) {
    const pages = (children.get(table) ?? []).filter((p) => p.kind === "page");
    matchRows(table, pages, rows, aliases, warn);
  }

  // Empty row pages may be absent from a Notion export. A path in a relation still
  // identifies the table, and a unique title within it identifies the row.
  const byTitle = new Map<string, RowRef | null>();
  for (const table of tables) {
    for (const row of table.database.rows) {
      const key = table.id + "/" + rowTitle(table.database, row).normalize("NFC").trim();
      byTitle.set(key, byTitle.has(key) ? null : { table, row });
    }
  }
  function target(from: string, href: string, label?: string) {
    const id = linkId(href);
    const path = relativePath(from, href);
    const item = (path ? paths.get(path) : undefined) ?? (id ? ids.get(id) : undefined);
    let match = item?.match ?? (id ? rows.get(id) : undefined);
    if (!match && !item && path && /\.md$/i.test(path)) {
      const folderPath = dir(path);
      const table = paths.get(folderPath) ?? ids.get(sourceId(folderPath) ?? "") ?? siblings.get(siblingKey(folderPath));
      if (table?.database) {
        const name = aliases.get(id ?? "") ?? clean(stem(path));
        match = byTitle.get(table.id + "/" + name) ?? (label && name.length >= 40 && label.startsWith(name) ? byTitle.get(table.id + "/" + label) : undefined) ?? undefined;
        if (match && id) rows.set(id, match);
      }
    }
    return { item, match };
  }
  const relations = connectRows(tables, (path, href, label) => target(path, href, label).match, warn);
  const subitemParent = /^parent(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i;
  const subitemChild = /^sub(?:[\s_-]+(?:item|task|page|issue|card|row|project))?s?$/i;
  const depBlocking = /^(?:blocking|blocks)$/i;
  const depBlockedBy = /^blocked[\s_-]+by$/i;
  for (const table of tables) {
    const db = table.database;
    const selfRels = db.properties.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self") && p.inverseId);
    if (!db.subitems) {
      const parentProp = selfRels.find((p) => {
        if (!subitemParent.test(p.name)) return false;
        const childProp = selfRels.find((q) => q.id === p.inverseId && q.inverseId === p.id);
        return !!childProp && subitemChild.test(childProp.name);
      });
      if (parentProp) {
        const childProp = selfRels.find((q) => q.id === parentProp.inverseId)!;
        if (db.rows.every((r) => !Array.isArray(r.props[parentProp.id]) || (r.props[parentProp.id] as string[]).length <= 1)) {
          parentProp.limit = 1;
        }
        db.subitems = { enabled: true, parentPropertyId: parentProp.id, childPropertyId: childProp.id };
      }
    }
    if (!db.dependencies) {
      const blockingProp = selfRels.find((p) => {
        if (!depBlocking.test(p.name)) return false;
        const blockedProp = selfRels.find((q) => q.id === p.inverseId && q.inverseId === p.id);
        return !!blockedProp && depBlockedBy.test(blockedProp.name);
      });
      if (blockingProp) {
        const blockedProp = selfRels.find((q) => q.id === blockingProp.inverseId)!;
        db.dependencies = {
          enabled: true,
          blockingPropertyId: blockingProp.id,
          blockedByPropertyId: blockedProp.id,
          shiftMode: "shift_overlapping",
        };
      }
    }
  }
  const titles = new Map<string, Entry | null>();
  for (const item of sources) {
    if (item.kind === "page" && !item.match) {
      const title = heading(item.text);
      if (title && (title === item.title || item.title.length >= 40 && title.startsWith(item.title))) {
        item.title = title;
        item.text = item.text.trimStart().replace(/^#[ \t]+[^\n]*\n?/, "");
      }
    }
    const key = item.title.toLowerCase();
    titles.set(key, titles.has(key) ? null : item);
  }
  const roots = sources.filter((e) => !e.parent);
  const root = roots.length === 1 ? roots[0] : make("", "folder");
  if (!root.path) {
    root.title = "Notion";
    for (const item of roots) item.parent = root;
    sources.unshift(root);
  }
  if (rootTitle?.trim()) root.title = rootTitle.trim();
  let rowBodies = 0;
  for (const item of sources) {
    if (item.kind !== "page") continue;
    const { path, match } = item;
    const body = match ? rowBody(item.text, match.table.database, match.row) : item.text;
    const links = new Set<string>();
    const doc = notionDoc(body, {
      wiki(title, label) {
        const ref = titles.get(title.toLowerCase())?.match;
        if (ref) return { type: "noteLink", attrs: { id: ref.table.id, rowId: ref.row.id, title: ref.table.title, label: label || title } };
      },
      page: (title) => titles.get(title.toLowerCase())?.id ?? null,
      media: (href) => {
        const file = attachment(path, href);
        return file ? "/media/" + file : null;
      },
      reference(href, label, image) {
        const resolved = target(path, href, label);
        if (resolved.match) {
          const { row, table } = resolved.match;
          return { type: "noteLink", attrs: { id: table.id, rowId: row.id, title: table.title, label: label || rowTitle(table.database, row) } };
        }
        const note = resolved.item;
        if (note) links.add(note.id);
        if (note && note.kind !== "pdf") {
          const csv = note.kind === "database" && /\.csv(?:[?#]|$)/i.test(href) && match?.table !== note;
          return { type: "noteLink", attrs: { id: note.id, title: note.title, label: label && label !== note.title ? label : null, ...(csv && { csv }) } };
        }
        if (/^(?:https?:|mailto:)/i.test(href)) return;
        const file = attachment(path, href);
        if (file) {
          const url = "/media/" + file;
          if (image && mediaType(file)?.kind === "image") return { type: "image", attrs: { src: url, alt: label || null } };
          return { type: "text", text: label || base(href), marks: [{ type: "link", attrs: { href: url } }] };
        }
        warn("missingLink", item.title + " → " + href);
        return { type: "text", text: label || href };
      },
    });
    if (match) {
      for (const child of children.get(item) ?? []) {
        if (!links.has(child.id)) doc.content!.push({ type: "paragraph", content: [{ type: "noteLink", attrs: { id: child.id, title: child.title } }] });
      }
      if (doc.content?.length) rowBodies++;
      match.row.doc = doc;
    } else item.doc = doc;
  }

  for (const table of tables) checkDatabase(table.database, checkDoc);
  const notes = sources.filter((p) => !p.match);
  for (const note of notes) if (note.parent?.match) note.parent = note.parent.parent;
  // Create parents first. Forward references already point at the reserved UUIDs.
  const depth = (e: Entry) => e.path ? e.path.split("/").length : 0;
  notes.sort((a, b) => depth(a) - depth(b));
  const count = (kind: Entry["kind"]) => notes.filter((entry) => entry.kind === kind).length;
  const stats: NotionPreview = {
    rootName: root.title, pages: count("page"), folders: count("folder"), databases: tables.length,
    rows: tables.reduce((n, t) => n + t.database.rows.length, 0), rowBodies, relations,
    media: assets.size, pdfs: count("pdf"), warnings: [...messages.keys()],
    ...(messages.size && { warningDetails: [...messages.values()] }),
    items: notes.map(({ title, kind, path, database }) => ({ title, kind, path, ...(database && { rows: database.rows.length }) })),
  };
  return { root, stats, notes, assets, files };
}

export function previewNotionZip(bytes: Uint8Array): NotionPreview {
  return plan(bytes).stats;
}

export function importNotionZip(engine: Etude, bytes: Uint8Array, options: NotionOptions = {}): NotionImportResult {
  const { root, stats, notes, assets, files } = plan(bytes, options.rootTitle, options.dryRun ? undefined : engine);
  const result: NotionImportResult = { rootId: null, createdIds: [], stats, warnings: stats.warnings };
  if (options.dryRun) return result;
  const store = engine.notes;
  return engine.db.tx(() => {
    for (const { id, parent, kind, title, file, database, doc } of notes) {
      // Both sides of paired relations are complete. Don't mirror into a not-yet-created table.
      store.create({ kind, title, parentId: parent?.id ?? options.parentId, file, database, doc }, { id, relocating: true });
      result.createdIds.push(id);
    }
    for (const path of assets.keys()) engine.storeMedia(base(path), files.get(path)!, { attachment: true });
    result.rootId = root.id;
    return result;
  });
}
