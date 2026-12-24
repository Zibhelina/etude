// Collection CRUD routes: notes, decks, presets, types, type folders, items, cards, schedulers, tags, and occlusion.
// Mounted AFTER folderRoutes so fs:* note ids are intercepted there first.
import type { Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import type { ItemInput } from "../core/engine-contracts.ts";
import type { ItemEditBase } from "../core/item-edit.ts";
import type { CardTypeDef, Preset } from "../core/model.ts";
import { archiveCount } from "../core/engine-stats.ts";
import { isFsId } from "../core/folders.ts";
import { DB_PARTS } from "../core/database-store.ts";
import { NOTION_MAX_UPLOAD } from "../core/notion-types.ts";
import { body, checkOptionalText, integerField, MAX_IMPORT_JSON_BYTES, mimeEssence, optionalFlag, optionalIndex, positiveId, readBody, requiredText } from "./http.ts";

type NoteInput = NonNullable<Parameters<Etude["notes"]["create"]>[0]>;

export function collectionRoutes(app: Hono, etude: Etude) {
  // ----------------------------------------------------------- occlusion
  app.post("/api/occlusion", async (c) => {
    const b = await body<Parameters<Etude["addOcclusion"]>[0] & { dryRun?: unknown }>(c);
    return c.json(etude.addOcclusion(b, { dryRun: !!b.dryRun || c.req.query("dryRun") === "1" }));
  });

  // --------------------------------------------------------------- notes
  app.get("/api/notes", async (c) => {
    const kind = c.req.query("kind") === "database" ? "database" : undefined;
    const notes = etude.notes.list({ archived: c.req.query("archived") === "1", kind });
    return c.json(kind ? [...notes, ...await etude.folders.databases()] : notes);
  });
  app.get("/api/notes/graph", (c) => c.json(etude.notes.graph()));
  app.get("/api/notes/tree-stamp", (c) => c.json({ stamp: etude.notes.treeStamp() }, 200, { "Cache-Control": "no-store" }));
  // Pins, Jump back in and search take in the files of folders open on this computer, beside the collection's notes.
  app.get("/api/notes/pinned", (c) => c.json([...etude.notes.pinnedList(), ...etude.folders.marked("pinned")].sort((a, b) => String(a.pinned).localeCompare(String(b.pinned)))));
  app.get("/api/notes/recent", (c) => {
    const limit = Number(c.req.query("limit") ?? 10) || 10;
    return c.json([...etude.notes.recent(limit), ...etude.folders.marked("opened", limit)].sort((a, b) => String(b.opened).localeCompare(String(a.opened))).slice(0, Math.max(1, Math.min(200, limit))));
  });
  app.get("/api/notes/previews", (c) => {
    const ids = (c.req.queries("id") ?? c.req.query("ids")?.split(",") ?? []).filter(Boolean);
    return c.json([...etude.notes.previews(ids.filter((i) => !isFsId(i))), ...etude.folders.previews(ids.filter(isFsId))]);
  });
  app.get("/api/notes/search", async (c) => {
    const q = c.req.query("q") ?? "";
    const limit = Number(c.req.query("limit") ?? 20) || 20;
    // The drawer already has every workspace title. Don't let those hits crowd out files on disk.
    if (c.req.query("scope") === "files") return c.json(await etude.folders.search(q, limit));
    const own = etude.notes.search(q, limit);
    return c.json([...own, ...(await etude.folders.search(q, Math.max(5, limit - Math.min(own.length, Math.floor(limit / 2)))))].slice(0, Math.max(limit, own.length)));
  });
  app.post("/api/notes", async (c) => {
    const b = await body<NoteInput & { unique?: unknown }>(c);
    checkOptionalText({ title: b.title, parentId: b.parentId, after: b.after });
    let database = b.database;
    if (database !== undefined && database !== null) {
      let space: string | undefined;
      if (b.parentId && !isFsId(b.parentId)) {
        try { space = etude.notes.get(b.parentId).share?.space; } catch { /* validated on create */ }
      }
      database = etude.databases.prepareImportedDatabase(database, { space });
    }
    // Made inside a folder on this computer: a file or folder on disk.
    if (isFsId(b.parentId)) return c.json(etude.folders.create(b.parentId, { title: b.title, kind: b.kind, content: b.content, doc: b.doc, scene: b.scene, board: b.board, database, template: b.template, icon: b.icon, look: b.look, unique: !b.title || b.unique === true || b.title === "New folder" }));
    return c.json(etude.notes.create({ title: b.title, parentId: b.parentId ?? null, doc: b.doc, icon: b.icon, look: b.look, after: b.after ?? null, kind: b.kind, scene: b.scene, file: b.file, content: b.content, board: b.board, database, template: b.template }));
  });
  // A .excalidraw file as a canvas (its inline pictures go into the media).
  app.post("/api/notes/import-excalidraw", async (c) => {
    const b = await body<Record<string, unknown> & { parentId?: string | null }>(c, MAX_IMPORT_JSON_BYTES);
    const { importDrawing } = await import("../core/note-operations.ts");
    if (typeof b.data !== "string" || b.data.length > 60 * 1024 * 1024) throw new EtudeError("give the drawing as data (the .excalidraw file's text, 60 MB at most)", b.data ? 413 : 400);
    let raw: unknown;
    try {
      raw = JSON.parse(b.data);
    } catch {
      throw new EtudeError("that file isn't an Excalidraw drawing (not JSON)");
    }
    const name = (raw as { appState?: { name?: unknown } } | null)?.appState?.name;
    const title = String(b.title ?? "").replace(/\.excalidraw(\.json)?$/i, "") || (typeof name === "string" && name.trim()) || "Canvas";
    return c.json(importDrawing(etude, raw, false, scene => etude.notes.create({ title, parentId: b.parentId ?? null, kind: "canvas", scene })));
  });
  app.post("/api/notes/import", async (c) => {
    const b = await body<Record<string, unknown> & { parentId?: string | null }>(c, MAX_IMPORT_JSON_BYTES);
    const files = Array.isArray(b.files) ? b.files.map((f: { path?: unknown; text?: unknown } | null) => ({ path: String(f?.path ?? ""), text: String(f?.text ?? "") })) : [];
    if (files.reduce((n: number, f: { text: string }) => n + f.text.length, 0) > 50 * 1024 * 1024) throw new EtudeError("that's too much markdown at once (50 MB at most)", 413);
    const media = b.media && typeof b.media === "object" ? Object.fromEntries(Object.entries(b.media).filter(([, v]) => typeof v === "string" && /^\/media\/files\/[0-9a-f]{64}\.[a-z0-9]+$/.test(v as string))) as Record<string, string> : {};
    const pdfs = Array.isArray(b.pdfs) ? b.pdfs.filter((f: { path?: unknown; file?: unknown } | null): f is { path: string; file: string } => typeof f?.path === "string" && typeof f?.file === "string").map((f) => ({ path: String(f.path), file: String(f.file) })) : [];
    return c.json(etude.notes.importMarkdown(files, { parentId: b.parentId ?? null, media, pdfs }));
  });
  app.post("/api/notes/import/notion", async (c) => {
    const contentType = c.req.header("content-type") ?? "";
    const multipart = mimeEssence(contentType) === "multipart/form-data";
    const tooLarge = `Notion exports must be ${NOTION_MAX_UPLOAD / 1024 ** 2} MiB or smaller`;
    // Bound the entire request before parsing the form, including uploads without Content-Length.
    const data = await readBody(c.req.raw, NOTION_MAX_UPLOAD + (multipart ? 64 * 1024 : 0), tooLarge);
    let bytes: Uint8Array = data;
    let form: FormData | undefined;
    if (multipart) {
      try {
        form = await new Response(data, { headers: { "content-type": contentType } }).formData();
      } catch {
        throw new EtudeError("invalid multipart form for Notion export");
      }
      const files = form.getAll("file");
      if (files.length !== 1 || typeof files[0] === "string") throw new EtudeError("attach one Notion ZIP in the file field");
      if (files[0].size > NOTION_MAX_UPLOAD) throw new EtudeError(tooLarge, 413);
      bytes = new Uint8Array(await files[0].arrayBuffer());
    }
    if (!bytes.length) throw new EtudeError("the Notion ZIP is empty");
    const param = (key: string) => {
      const values = [...(c.req.queries(key) ?? []), ...(form?.getAll(key) ?? [])];
      if (values.length > 1 || typeof values[0] === "object") throw new EtudeError(`expected a single ${key} value`);
      return values[0]?.trim() || undefined;
    };
    const preview = [param("preview"), param("dryRun")];
    if (preview.some((v) => v && !["0", "1", "true", "false"].includes(v))) throw new EtudeError("use 1 or 0 for preview and dryRun");
    if (preview.includes("1") || preview.includes("true")) return c.json(etude.previewNotionZip(bytes));
    return c.json(etude.importNotionZip(bytes, { parentId: param("parentId"), rootTitle: param("rootTitle") }));
  });
  // Old clients post ifNew on activation. Only an explicit request may import examples.
  app.post("/api/notes/tutorial", async (c) => {
    const b = await body(c);
    if (b?.ifNew !== undefined && b.ifNew !== false) return c.json({ added: false, reason: "seen", root: null, start: null, notes: 0, items: 0 });
    const { addNotesTutorial } = await import("../core/notes-tutorial.ts");
    return c.json(await addNotesTutorial(etude));
  });
  app.get("/api/notes/:id", (c) => c.json(etude.notes.get(c.req.param("id"))));
  // When the page last changed, so an open editor can notice a save made somewhere else without reading the whole page.
  app.get("/api/notes/:id/stamp", (c) => c.json(etude.notes.stamp(c.req.param("id"))));
  app.get("/api/notes/:id/backlinks", (c) => c.json(etude.notes.backlinks(c.req.param("id"))));
  app.get("/api/notes/:id/database/query", (c) => {
    const q: Record<string, unknown> = { ...c.req.query() };
    for (const k of ["archived", "all"]) if (typeof q[k] === "string") q[k] = q[k] === "true" || q[k] === "1";
    for (const k of ["filter", "sorts", "group", "subgroup", "calculations"]) {
      if (typeof q[k] !== "string") continue;
      try {
        q[k] = JSON.parse(q[k]);
      } catch {
        throw new EtudeError(`invalid JSON in ${k}`);
      }
    }
    return c.json(etude.databases.query(c.req.param("id"), q));
  });
  app.post("/api/notes/:id/database/query", async (c) => c.json(etude.databases.query(c.req.param("id"), await body(c))));
  for (const [part, noun] of Object.entries(DB_PARTS)) {
    const path = `/api/notes/:id/database/${part}` as const;
    app.post(path, async (c) => c.json(etude.databases.change(c.req.param("id"), `${noun}-add`, await body(c))));
    app.patch(`${path}/:key`, async (c) => c.json(etude.databases.change(c.req.param("id"), `${noun}-edit`, await body(c), c.req.param("key"))));
    app.delete(`${path}/:key`, async (c) => c.json(etude.databases.change(c.req.param("id"), `${noun}-rm`, await body(c), c.req.param("key"))));
  }
  app.patch("/api/notes/:id/database", async (c) => c.json(etude.databases.change(c.req.param("id"), "edit", await body(c))));
  app.post("/api/notes/:id/database/import-csv", async (c) => c.json(etude.databases.change(c.req.param("id"), "import-csv", await body(c))));
  app.post("/api/notes/:id/database/import-json", async (c) => c.json(etude.databases.change(c.req.param("id"), "import-json", await body(c))));
  app.post("/api/notes/:id/database/buttons/:propId/run", async (c) => {
    const b = await body(c);
    const rowId = typeof b.rowId === "string" ? b.rowId : "";
    return c.json(etude.databases.change(c.req.param("id"), "button-run", { ...b, propId: c.req.param("propId") }, rowId));
  });
  app.post("/api/notes/:id/database/rows/:rowId/verify", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "verify-row", await body(c), c.req.param("rowId"))));
  app.post("/api/notes/:id/database/subitems/enable", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "subitems-enable", await body(c))));
  app.post("/api/notes/:id/database/subitems/disable", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "subitems-disable", await body(c))));
  app.post("/api/notes/:id/database/dependencies/enable", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "dependencies-enable", await body(c))));
  app.post("/api/notes/:id/database/dependencies/disable", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "dependencies-disable", await body(c))));
  app.post("/api/notes/:id/database/properties/:key/restore", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "prop-restore", await body(c), c.req.param("key"))));
  app.delete("/api/notes/:id/database/deleted-properties/:key", async (c) =>
    c.json(etude.databases.change(c.req.param("id"), "prop-purge", await body(c), c.req.param("key"))));
  const exportDatabaseResponse = (id: string, format: string, viewId?: string) => {
    const n = etude.databases.get(id);
    const name = (n.title.trim() || "Untitled").replace(/[\\/:*?"<>|]+/g, " ").trim();
    const text = etude.databases.export(n.id, format, viewId ? { viewId } : undefined);
    const mime = format === "csv" ? "text/csv" : format === "json" ? "application/json" : "text/markdown";
    return new Response(text, { headers: { "content-type": `${mime}; charset=utf-8`, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${format}` } });
  };
  app.get("/api/notes/:id/database/export", (c) => exportDatabaseResponse(c.req.param("id"), c.req.query("format") ?? "csv", c.req.query("view") || undefined));
  app.get("/api/notes/:id/export", async (c) => {
    const { docToHtml, docToMarkdown } = await import("../core/notes-md.ts");
    const id = c.req.param("id");
    const n = isFsId(id) ? etude.folders.get(id) : etude.notes.get(id);
    const html = c.req.query("format") === "html";
    const name = (n.title.trim() || "Untitled").replace(/[\\/:*?"<>|]+/g, " ").trim();
    if (n.kind === "database") {
      return exportDatabaseResponse(n.id, c.req.query("format") ?? "csv", c.req.query("view") || undefined);
    }
    if (n.kind === "pdf") {
      const data = n.file ? etude.readMediaFile(n.file) : null;
      if (!data) throw new EtudeError("this PDF's file is missing from the media", 404);
      return new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/\.pdf$/i, ""))}.pdf` } });
    }
    // A web file downloads as the HTML page it is.
    if (n.kind === "web") {
      return new Response(n.content ?? "", { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/\.html?$/i, ""))}.html` } });
    }
    // A file downloads as itself, under its own name (it already has its extension).
    if (n.kind === "file") {
      const file = (n.title.trim() || "untitled.txt").replace(/[\\/:*?"<>|]+/g, " ").trim();
      return new Response(n.content ?? "", { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file)}` } });
    }
    // A board downloads as Markdown that Obsidian's Kanban plugin opens.
    if (n.kind === "kanban") {
      const { boardToMarkdown } = await import("../core/kanban.ts");
      return new Response(boardToMarkdown(n.board!, (d) => docToMarkdown(d)), { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.md` } });
    }
    if (n.kind === "canvas") {
      const { sceneToExcalidraw } = await import("../core/notes.ts");
      return new Response(JSON.stringify(sceneToExcalidraw(n.scene!, (m) => etude.readMediaFile(m)), null, 2), {
        headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.excalidraw` },
      });
    }
    return new Response(html ? docToHtml(n.doc, n.title) : docToMarkdown(n.doc, n.title), {
      headers: { "content-type": html ? "text/html; charset=utf-8" : "text/markdown; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${html ? "html" : "md"}` },
    });
  });
  app.patch("/api/notes/:id", async (c) => {
    const b = await body<NoteInput & { base?: unknown }>(c);
    checkOptionalText({ title: b.title });
    return c.json(etude.notes.update(c.req.param("id"), { title: b.title, doc: b.doc, icon: b.icon, look: b.look, kind: b.kind, scene: b.scene, content: b.content, board: b.board, database: b.database, base: b.base }));
  });
  app.post("/api/notes/:id/portal", async (c) => {
    const b = await body<Record<string, unknown> & { at?: number; height?: number | null }>(c);
    return c.json(etude.notes.portal(c.req.param("id"), String(b.note ?? ""), { at: b.at, height: b.height }));
  });
  app.post("/api/notes/:id/pin", async (c) => {
    const b = await body(c);
    return c.json(b.pinned === false ? etude.notes.unpin(c.req.param("id")) : etude.notes.pin(c.req.param("id")));
  });
  // The app tells the server when it opens a note (not on every read), for the start page's Jump back in.
  app.post("/api/notes/:id/opened", (c) => c.json(etude.notes.markOpened(c.req.param("id"))));
  app.post("/api/notes/:id/move", async (c) => {
    const b = await body<Record<string, unknown> & { parentId?: string | null }>(c);
    checkOptionalText({ parentId: b.parentId });
    return c.json(etude.notes.move(c.req.param("id"), b.parentId ?? null, optionalIndex(b.index)));
  });
  app.post("/api/notes/:id/archive", async (c) => {
    const b = await body(c);
    if (typeof b.archived !== "boolean") throw new EtudeError("archived must be a boolean");
    return c.json(etude.notes.setArchived(c.req.param("id"), b.archived));
  });
  app.delete("/api/notes/:id", (c) => c.json(etude.notes.delete(c.req.param("id"))));

  // --------------------------------------------------------------- decks
  app.get("/api/decks", (c) => c.json(etude.deckTree({ archived: c.req.query("archived") === "1" })));
  app.get("/api/decks/archive-count", (c) => c.json({ count: archiveCount(etude.db) }));
  app.get("/api/decks/archive", (c) => c.json(etude.archiveSummary()));
  app.post("/api/decks", async (c) => {
    const b = await body(c);
    if (typeof b.name !== "string") throw new EtudeError("deck name must be a string", 400);
    if (b.name.includes("\0")) throw new EtudeError("deck name cannot contain NUL bytes", 400);
    if (b.name.length > 500) throw new EtudeError("deck name is too long (500 characters at most)", 400);
    if (b.createOnly === true) etude.createDeck(b.name);
    else etude.ensureDeck(b.name);
    return c.json(etude.deck(b.name));
  });
  app.post("/api/decks/order", async (c) => {
    const b = await body(c);
    return c.json({ order: etude.reorderDecks(String(b.parent ?? ""), Array.isArray(b.order) ? b.order.map(String) : []) });
  });
  app.post("/api/decks/move", async (c) => {
    const b = await body<Record<string, unknown> & { parent?: string }>(c);
    checkOptionalText({ parent: b.parent });
    return c.json(etude.moveDeck(requiredText(b.name, "name"), b.parent ?? "", optionalIndex(b.index)));
  });
  app.get("/api/decks/:name/tags", (c) => {
    let name: string;
    try {
      name = decodeURIComponent(new URL(c.req.url).pathname.split("/").at(-2)!);
    } catch {
      throw new EtudeError("invalid deck name encoding", 400);
    }
    return c.json({ tags: etude.deckTags(name) });
  });
  app.get("/api/deck", (c) => {
    const name = c.req.query("name") ?? "";
    return c.json({ ...etude.deck(name), typeSchedulers: etude.typeSchedulers(name) });
  });
  app.get("/api/deck/usage", (c) => c.json(etude.deckUsage(c.req.query("name") ?? "")));
  app.post("/api/deck/archive", async (c) => {
    const b = await body(c);
    if (typeof b.archived !== "boolean") throw new EtudeError("archived must be a boolean");
    return c.json(etude.setDeckArchived(c.req.query("name") ?? "", b.archived, { subdecks: b.subdecks === true }));
  });
  app.get("/api/deck/faces", (c) => c.json(etude.deckFaces(c.req.query("name") ?? "")));
  app.patch("/api/deck", async (c) => c.json(etude.updateDeck(c.req.query("name") ?? "", await body(c))));
  app.delete("/api/deck", async (c) => {
    const b = await body(c);
    etude.deleteDeck(c.req.query("name") ?? "", { items: b.items === true });
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------- presets
  app.get("/api/presets", (c) => c.json(etude.listPresets()));
  app.put("/api/presets/:id", async (c) => {
    const b = await body<Preset>(c);
    checkOptionalText({ name: b.name });
    return c.json(etude.savePreset({ ...b, id: c.req.param("id") }));
  });
  app.delete("/api/presets/:id", (c) => {
    etude.deletePreset(c.req.param("id"));
    return c.json({ ok: true });
  });

  // --------------------------------------------------------------- types
  app.get("/api/types", (c) => c.json(etude.listTypes()));
  // The definition without asset bytes; `assetFiles` lists them (name, size, hash).
  app.get("/api/types/:id", (c) => c.json({ ...etude.type(c.req.param("id")), assetFiles: etude.typeAssets(c.req.param("id")) }));
  app.put("/api/types/:id", async (c) => {
    const r = etude.saveTypeReport({ ...(await body(c)), id: c.req.param("id") });
    return c.json({ ...r.type, leftover: r.leftover });
  });
  // What a type's cards saved for themselves (etude.setPref): read when a card opens, written by the card frame.
  app.get("/api/types/:id/prefs", (c) => c.json(etude.typePrefs(c.req.param("id"))));
  app.put("/api/types/:id/prefs", async (c) => {
    const b = await body<Record<string, unknown> & { key: string }>(c);
    return c.json(etude.setTypePref(c.req.param("id"), b.key, b.value ?? null));
  });
  app.delete("/api/types/:id/prefs", (c) => c.json(etude.resetTypePrefs(c.req.param("id"))));
  app.get("/api/types/:id/leftover", (c) => c.json(etude.leftoverReport({ type: c.req.param("id") })));
  app.get("/api/types/:id/usage", (c) => c.json(etude.typeUsage(c.req.param("id"))));
  app.get("/api/types/:id/decks", (c) => c.json(etude.typeDecks(c.req.param("id"))));
  app.delete("/api/types/:id", async (c) => {
    const r = etude.deleteType(c.req.param("id"), { items: optionalFlag((await body(c)).items, "items") });
    return c.json({ ok: true, ...r });
  });
  app.post("/api/types/:id/reset", (c) => {
    etude.resetType(c.req.param("id"));
    return c.json(etude.type(c.req.param("id")));
  });
  app.get("/api/type-folders", (c) => c.json(etude.listTypeFolders()));
  app.post("/api/type-folders", async (c) => {
    const b = await body(c);
    if (typeof b.path !== "string") throw new EtudeError("path must be a string", 400);
    return c.json({ path: etude.createTypeFolder(b.path) });
  });
  app.post("/api/type-folders/rename", async (c) => {
    const b = await body(c);
    if (typeof b.from !== "string" || typeof b.to !== "string") throw new EtudeError("from and to must be strings", 400);
    return c.json(etude.renameTypeFolder(b.from, b.to));
  });
  app.post("/api/type-folders/delete", async (c) => {
    const b = await body(c);
    if (typeof b.path !== "string") throw new EtudeError("path must be a string", 400);
    return c.json(etude.deleteTypeFolder(b.path));
  });
  app.post("/api/types/:id/move", async (c) => {
    const { folder } = await body<{ folder?: string }>(c);
    checkOptionalText({ folder });
    return c.json({ id: c.req.param("id"), folder: etude.moveType(c.req.param("id"), folder ?? "") });
  });
  app.post("/api/types-preview", async (c) => {
    const b = await body<Record<string, unknown> & { def: CardTypeDef; fields?: Record<string, unknown>; face?: string }>(c);
    checkOptionalText({ face: b.face });
    return c.json(await etude.previewType(b.def, b.fields ?? {}, { seed: b.seed == null ? undefined : integerField(b.seed, "seed"), face: b.face, answer: b.answer }));
  });

  // --------------------------------------------------------------- items
  app.get("/api/items", (c) => {
    const rawLimit = c.req.query("limit");
    const rawOffset = c.req.query("offset");
    const parsedLimit = rawLimit !== undefined && rawLimit !== "" ? Number(rawLimit) : 100;
    const parsedOffset = rawOffset !== undefined && rawOffset !== "" ? Number(rawOffset) : 0;
    const limit = Number.isFinite(parsedLimit) ? Math.max(0, Math.min(1000, Math.floor(parsedLimit))) : 100;
    const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.floor(parsedOffset)) : 0;
    return c.json(etude.search(c.req.query("q") ?? "", { limit, offset, order: c.req.query("order"), reverse: c.req.query("reverse") === "1" }));
  });
  app.post("/api/items", async (c) => {
    const b = await body<ItemInput & { createOnly?: boolean }>(c);
    checkOptionalText({ id: b.id, type: b.type, deck: b.deck });
    return c.json(etude.createItem(b));
  });
  app.get("/api/items/:id", (c) => c.json(etude.item(c.req.param("id"))));
  app.put("/api/items/:id", async (c) => {
    const b = await body<ItemInput & { createOnly?: boolean; editBase?: ItemEditBase }>(c);
    checkOptionalText({ type: b.type, deck: b.deck });
    if (b.createOnly !== undefined && typeof b.createOnly !== "boolean") throw new EtudeError("createOnly must be a boolean");
    if (b.createOnly) return c.json(etude.createItem({ ...b, id: c.req.param("id") }));
    const input = { ...b, id: c.req.param("id") };
    const result = b.editBase === undefined ? etude.upsertItem(input) : etude.editItem(input as Parameters<Etude["editItem"]>[0]);
    return c.json({ result, item: etude.item(input.id) });
  });
  app.post("/api/items/:id/preview", async (c) => {
    const b = await body<{ face?: string; seed?: unknown }>(c);
    checkOptionalText({ face: b.face });
    return c.json(etude.prepare(c.req.param("id"), b.face ?? "main", integerField(b.seed ?? 1, "seed")));
  });
  app.post("/api/items/:id/ai-edit", async (c) => {
    const b = await body<{ instruction: string; fields?: Record<string, unknown> }>(c);
    return c.json(await etude.suggestItemEdit(c.req.param("id"), b.instruction, { fields: b.fields }));
  });
  app.post("/api/items-bulk", async (c) => {
    const b = await body(c);
    if (!Array.isArray(b.ids) || !b.ids.every((x: unknown) => typeof x === "string")) {
      throw new EtudeError("ids must be an array of strings", 400);
    }
    const ids: string[] = b.ids;
    switch (b.action) {
      case "archive": etude.setArchived(ids, true); break;
      case "unarchive": etude.setArchived(ids, false); break;
      case "move":
        if (typeof b.deck !== "string") throw new EtudeError("deck must be a string", 400);
        etude.moveItems(ids, b.deck);
        break;
      case "tag": {
        if (b.add !== undefined && (!Array.isArray(b.add) || !b.add.every((x: unknown) => typeof x === "string"))) {
          throw new EtudeError("add must be an array of strings", 400);
        }
        if (b.remove !== undefined && (!Array.isArray(b.remove) || !b.remove.every((x: unknown) => typeof x === "string"))) {
          throw new EtudeError("remove must be an array of strings", 400);
        }
        etude.tagItems(ids, b.add ?? [], b.remove ?? []);
        break;
      }
      case "delete": etude.deleteItems(ids); break;
      default: throw new EtudeError(`unknown action ${b.action}`, 400);
    }
    return c.json({ ok: true, count: ids.length });
  });
  app.post("/api/cards-bulk", async (c) => {
    const b = await body(c);
    if (!Array.isArray(b.cardIds)) throw new EtudeError("cardIds must be an array", 400);
    let ids: number[] = b.cardIds.map((id: unknown) => positiveId(id, "cardIds"));
    switch (b.action) {
      case "suspend": ids = etude.setSuspended(ids, true); break;
      case "suspend-note": ids = etude.setSuspended(etude.noteCards(ids), true); break;
      case "unsuspend": etude.setSuspended(ids, false); break;
      case "reset": etude.resetCards(ids); break;
      case "bury": ids = etude.setBuried(ids, undefined, { preserveExisting: true }); break;
      case "bury-note": ids = etude.setBuried(etude.noteCards(ids), undefined, { preserveExisting: true }); break;
      case "unbury": etude.setBuried(ids, null); break;
      default: throw new EtudeError(`unknown action ${b.action}`, 400);
    }
    return c.json({ ok: true, count: ids.length, cardIds: ids });
  });

  // ---------------------------------------------------------- schedulers
  app.get("/api/schedulers", (c) => c.json(etude.listSchedulers()));
  app.get("/api/schedulers/:id", (c) => c.json(etude.scheduler(c.req.param("id"))));
  app.put("/api/schedulers/:id", async (c) => c.json(etude.saveScheduler({ ...(await body(c)), id: c.req.param("id") })));
  app.delete("/api/schedulers/:id", (c) => {
    etude.deleteScheduler(c.req.param("id"));
    return c.json({ deleted: c.req.param("id") });
  });
  app.post("/api/schedulers/:id/reset", (c) => {
    etude.resetScheduler(c.req.param("id"));
    return c.json({ reset: c.req.param("id") });
  });

  // ---------------------------------------------------------------- tags
  app.get("/api/tags", (c) => c.json(etude.listTags()));
  app.put("/api/tags", async (c) => {
    const b = await body(c);
    checkOptionalText({ instructions: b.instructions, description: b.description });
    etude.setTagMeta(requiredText(b.tag, "tag"), b);
    return c.json({ ok: true });
  });
  app.post("/api/tags/rename", async (c) => {
    const b = await body(c);
    etude.renameTag(requiredText(b.from, "from"), requiredText(b.to, "to"));
    return c.json({ ok: true });
  });
}
