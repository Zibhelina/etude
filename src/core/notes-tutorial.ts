// The Notes tutorial: a folder of pages (one per topic, each ending in a short "Try it yourself"), a canvas,
// a PDF, two code files and the six cards its pages hold, shipped in examples/notes-tutorial. Imported only on request.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EtudeError } from "./engine.ts";
import type { Etude } from "./engine.ts";
import type { DocNode, NoteKind, NoteLook, CanvasScene } from "./notes.ts";

/** The meta key that says this collection has had the tutorial (its value is the bundle's version). */
export const NOTES_TUTORIAL_FLAG = "notes_tutorial";
const TUTORIAL_LOCATION = "notes_tutorial_location";
export const NOTES_TUTORIAL_TITLE = "Notes showcase";

interface TutorialNote {
  key: string;
  parent: string | null;
  kind: NoteKind;
  title: string;
  icon: string | null;
  look?: NoteLook;
  /** Pinned to the start page, in this order. */
  pinned?: number;
  doc?: DocNode;
  scene?: CanvasScene;
  content?: string;
  file?: string;
}
/** The pack of cards that comes with the notes; importPack checks the rest of it. */
interface TutorialPack {
  items: { id: string; source: string }[];
  decks: { name: string }[];
}
export interface TutorialBundle {
  etude: "notes-tutorial/1";
  version: number;
  media: Record<string, string>;
  notes: TutorialNote[];
  pack: TutorialPack;
}

export interface TutorialResult {
  added: boolean;
  /** Legacy automatic request (seen) or verified existing examples (exists). */
  reason?: "seen" | "exists";
  /** The tutorial's folder and its Start here page (null for automatic requests). */
  root: string | null;
  start: string | null;
  notes: number;
  items: number;
  dryRun?: boolean;
}

// Static URLs, so the browser build ships these files as assets (fetched only when the tutorial is added) while
// Node reads them from the install.
const FILES: Record<string, URL> = {
  "tutorial.json": new URL("../../examples/notes-tutorial/tutorial.json", import.meta.url),
  "minimi-faces.webp": new URL("../../examples/notes-tutorial/media/minimi-faces.webp", import.meta.url),
  "spaced-retrieval.pdf": new URL("../../examples/notes-tutorial/media/spaced-retrieval.pdf", import.meta.url),
};

async function readBundled(url: URL): Promise<Uint8Array> {
  if (url.protocol === "file:") return readFileSync(fileURLToPath(url));
  const r = await fetch(url);
  if (
    r.status === 0 &&
    r.type !== "opaque" &&
    r.type !== "opaqueredirect" &&
    r.type !== "error" &&
    url.protocol !== "http:" &&
    url.protocol !== "https:"
  ) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.byteLength > 0) return bytes;
  }
  if (!r.ok) throw new EtudeError(`couldn't load the Notes tutorial (${r.status})`, 502);
  return new Uint8Array(await r.arrayBuffer());
}

/** The tutorial and its media files. */
export async function loadTutorial(): Promise<{ bundle: TutorialBundle; media: Map<string, Uint8Array> }> {
  let bundle: TutorialBundle;
  try {
    bundle = JSON.parse(new TextDecoder().decode(await readBundled(FILES["tutorial.json"])));
  } catch (e) {
    if (e instanceof EtudeError) throw e;
    throw new EtudeError(`the Notes tutorial isn't in this install (${(e as Error).message.slice(0, 120)})`, 404);
  }
  if (bundle?.etude !== "notes-tutorial/1" || !Array.isArray(bundle.notes)) throw new EtudeError("examples/notes-tutorial/tutorial.json isn't a Notes tutorial");
  const media = new Map<string, Uint8Array>();
  for (const name of Object.keys(bundle.media)) {
    const url = FILES[name];
    if (!url) throw new EtudeError(`the Notes tutorial has no media file "${name}"`);
    media.set(name, await readBundled(url));
  }
  return { bundle, media };
}

// New imports remember stable IDs, so even renamed or edited examples can be reopened.
// Old imports only recorded a version. Verify their card sources and the bundled start
// page itself; a matching folder name, deck name or version alone proves nothing.
function existingTutorial(e: Etude, bundle: TutorialBundle): TutorialResult | null {
  const reopen = (root: string, start: string): TutorialResult => ({ added: false, reason: "exists", root, start, notes: 0, items: 0 });
  const saved = e.db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", TUTORIAL_LOCATION);
  if (saved) {
    const [root, start] = saved.value.split(":");
    if (root && start && e.db.get(`SELECT 1 FROM notes r JOIN notes s ON s.parent_id = r.id
        WHERE r.id = ? AND r.kind = 'folder' AND r.archived = 0 AND s.id = ? AND s.kind = 'page' AND s.archived = 0`, root, start)) return reopen(root, start);
  }
  const sources = new Map<string, string>();
  const roots = new Set<string>();
  for (const item of bundle.pack.items) {
    const row = e.db.get<{ id: string; parent_id: string }>(`SELECT n.id, n.parent_id FROM items i
      JOIN notes n ON i.source = 'note:' || n.id JOIN notes r ON r.id = n.parent_id
      WHERE i.id = ? AND n.kind = 'page' AND n.archived = 0 AND r.kind = 'folder' AND r.archived = 0`, item.id);
    if (!row || (sources.has(item.source) && sources.get(item.source) !== row.id)) return null;
    roots.add(row.parent_id);
    sources.set(item.source, row.id);
  }
  if (roots.size !== 1 || new Set(sources.values()).size !== sources.size) return null;
  const [root] = roots;
  const shape = (doc: DocNode) => JSON.stringify(doc, (key, value) => key === "id" ? null : value);
  const expected = shape(bundle.notes.find((n) => n.key === "start")!.doc!);
  const candidates = e.db.all<{ id: string }>(`SELECT id FROM notes WHERE parent_id = ? AND kind = 'page' AND archived = 0`, root).filter(({ id }) => {
    const doc = e.notes.get(id).doc;
    const links = JSON.stringify(doc);
    return shape(doc) === expected && [...sources.values()].every((source) => links.includes(`"id":"${source}"`));
  });
  return candidates.length === 1 ? reopen(root, candidates[0].id) : null;
}

/** Explicit imports only. Check again inside the transaction after loading the bundle. */
export async function addNotesTutorial(e: Etude, opts: { ifNew?: boolean; dryRun?: boolean } = {}): Promise<TutorialResult> {
  if (opts.ifNew) return { added: false, reason: "seen", root: null, start: null, notes: 0, items: 0 };
  const { bundle, media: files } = await loadTutorial();
  void e.notes; // Initialize the lazy Notes schema outside the dry-run transaction.
  const media = new Map<string, { file: string; url: string }>();
  const stored = (name: string) => {
    if (!media.has(name)) {
      const data = files.get(name);
      if (!data) throw new EtudeError(`the Notes tutorial has no media file "${name}"`);
      const m = e.storeMedia(name, data, { dryRun: opts.dryRun });
      media.set(name, { file: m.file, url: m.url });
    }
    return media.get(name)!;
  };
  let result: TutorialResult | null = null;
  try {
    e.db.tx(() => {
      result = build();
      if (opts.dryRun) throw new DryRun();
    });
  } catch (err) {
    if (!(err instanceof DryRun)) throw err;
  }
  return opts.dryRun ? { ...result!, dryRun: true } : result!;

  function build(): TutorialResult {
    const existing = existingTutorial(e, bundle);
    if (existing) return existing;
    // importPack upserts by ID and deck name. Never overwrite unrelated or archived work.
    if (bundle.pack.items.some((item) => e.db.get("SELECT 1 FROM items WHERE id = ?", item.id)) ||
        e.db.get("SELECT 1 FROM decks WHERE name = ? COLLATE NOCASE", bundle.pack.decks[0].name)) {
      throw new EtudeError("The example cards or deck already exist. Nothing was changed.", 409);
    }
    const ids = new Map<string, string>();
    const idOf = (k: string) => {
      const id = ids.get(k);
      if (!id) throw new EtudeError(`the Notes tutorial points at a note it doesn't have (${k})`);
      return id;
    };
    // Every note first (parents come before their pages), then the bodies, whose links need every id.
    for (const n of bundle.notes) {
      const parentId = n.parent ? idOf(n.parent) : null;
      const made = e.notes.create({
        title: n.title,
        parentId,
        kind: n.kind,
        icon: n.icon,
        look: n.look,
        ...(n.kind === "canvas" ? { scene: n.scene } : {}),
        ...(n.kind === "file" ? { content: n.content ?? "" } : {}),
        ...(n.kind === "pdf" ? { file: stored(String(n.file).replace(/^media:/, "")).file } : {}),
      });
      ids.set(n.key, made.id);
    }
    const fill = (node: DocNode): DocNode => {
      const out: DocNode = { ...node };
      if (node.attrs) {
        const a: Record<string, unknown> = { ...node.attrs };
        for (const [k, v] of Object.entries(a)) {
          if (typeof v !== "string") continue;
          if (v.startsWith("media:")) a[k] = stored(v.slice(6)).url;
          else if ((k === "id" && (node.type === "noteLink" || node.type === "canvasEmbed")) && v.startsWith("@")) a[k] = idOf(v.slice(1));
        }
        out.attrs = a;
      }
      if (node.content) out.content = node.content.map(fill);
      return out;
    };
    for (const n of bundle.notes) if (n.kind === "page" && n.doc) e.notes.update(idOf(n.key), { doc: fill(n.doc) });
    const pins = bundle.notes.filter((n) => n.pinned).sort((a, b) => a.pinned! - b.pinned!);
    const t0 = Date.now();
    pins.forEach((n, i) => e.db.run("UPDATE notes SET pinned = ? WHERE id = ? AND pinned IS NULL", new Date(t0 + i).toISOString(), idOf(n.key)));
    const pack = JSON.parse(JSON.stringify(bundle.pack));
    for (const it of pack.items ?? []) if (typeof it.source === "string" && it.source.startsWith("note:@")) it.source = `note:${idOf(it.source.slice(6))}`;
    const report = e.importPack(pack);
    for (const [key, value] of [[NOTES_TUTORIAL_FLAG, String(bundle.version)], [TUTORIAL_LOCATION, `${idOf("folder")}:${idOf("start")}`]]) {
      e.db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
    }
    return { added: true, root: idOf(bundle.notes[0].key), start: ids.get("start") ?? null, notes: bundle.notes.length, items: report.items.created + report.items.updated + report.items.unchanged };
  }
}

class DryRun extends Error {}
