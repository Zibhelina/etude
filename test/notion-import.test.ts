import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { strToU8, zipSync } from "fflate";
import { parseInvocation, run } from "../src/cli/run.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { serializeCsv } from "../src/core/database-csv.ts";
import { rowTitle, type DatabaseDoc } from "../src/core/database.ts";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { docLinks, type DocNode } from "../src/core/notes-md.ts";
import { checkDoc, docText } from "../src/core/notes.ts";
import { importNotionZip, previewNotionZip } from "../src/core/notion-import.ts";
import { NOTION_MAX_UPLOAD } from "../src/core/notion-types.ts";
import { createApp } from "../src/server/app.ts";
import { cover, notionFixture } from "./notion-fixture.ts";

const zip = notionFixture();
const media = (bytes: Uint8Array, ext: string) => "files/" + createHash("sha256").update(bytes).digest("hex") + "." + ext;
const png = media(cover, "png");

async function setup(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-notion-")));
  const e = await Etude.open(join(dir, "collection.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { e, dir };
}

function column(db: DatabaseDoc, name: string) {
  const p = db.properties.find((p) => p.name === name);
  assert.ok(p, "Missing property " + name);
  return p;
}

function values(db: DatabaseDoc, name: string) {
  const { id } = column(db, name);
  return db.rows.map((row) => row.props[id]);
}

function nodes(doc: DocNode, type: string): DocNode[] {
  return [...(doc.type === type ? [doc] : []), ...(doc.content ?? []).flatMap((n) => nodes(n, type))];
}

test("Notion nested ZIP preview deduplicates views and dry runs write neither notes nor media", async (t) => {
  const { e } = await setup(t);
  const summary = previewNotionZip(zip);
  assert.deepEqual(e.previewNotionZip(zip), summary);
  assert.ok(summary.rootName);
  assert.equal(summary.databases, 2);
  assert.equal(summary.rows, 13);
  assert.equal(summary.rowBodies, 13);
  assert.equal(summary.relations, 2);
  assert.equal(summary.pages, 3);
  assert.equal(summary.pdfs, 1);
  assert.equal(summary.media, 2);
  assert.ok(summary.folders >= 1);
  assert.deepEqual(summary.warnings, []);
  assert.equal(summary.items.find((x) => x.title === "Projects")?.rows, 6);
  assert.ok(summary.items.every((x) => !/[a-f\d]{32}/i.test(x.title)));
  const dry = e.importNotionZip(zip, { dryRun: true });
  assert.deepEqual(dry.stats, summary);
  assert.equal(dry.rootId, null);
  assert.deepEqual(dry.createdIds, []);
  assert.deepEqual(e.notes.list(), []);
  assert.equal(e.readMediaFile(png), null);
});

test("Notion reconstructs folders, child notes, links, database embeds and rich row pages with shared media", async (t) => {
  const { e } = await setup(t);
  const parent = e.notes.create({ title: "Imports", kind: "folder" });
  const result = importNotionZip(e, zip, { parentId: parent.id, rootTitle: "Atlas Studio" });
  assert.ok(result.rootId);
  assert.deepEqual(result.warnings, []);
  const root = e.notes.get(result.rootId);
  assert.equal(root.parentId, parent.id);
  assert.equal(root.title, "Atlas Studio");
  assert.deepEqual(result.createdIds.toSorted(), e.notes.list().map((n) => n.id).filter((id) => id !== parent.id).sort());
  const projects = e.notes.resolve("Projects");
  const tasks = e.notes.resolve("Tasks");
  const overview = e.notes.resolve("Overview");
  const notes = e.notes.resolve("Field notes");
  for (const n of [projects, tasks, overview, notes]) assert.equal(n.parentId, root.id);
  assert.deepEqual(docLinks(overview.doc), [notes.id]);
  assert.deepEqual(docLinks(notes.doc), [overview.id]);
  assert.equal(nodes(overview.doc, "databaseEmbed")[0]?.attrs?.id, projects.id);
  const row = projects.database!.rows[0];
  assert.equal(rowTitle(projects.database!, row), "Dusk atlas");
  assert.deepEqual(row.doc, checkDoc(row.doc));
  assert.doesNotMatch(docText(row.doc), /Dusk atlas|Status:|Progress:|Due:|Printed:/);
  const callout = nodes(row.doc, "callout")[0];
  assert.equal(callout.attrs?.icon, "🌄");
  assert.match(docText(callout), /Keep the last light/);
  const details = nodes(row.doc, "details")[0];
  assert.equal(docText(nodes(details, "detailsSummary")[0]), "Print settings");
  assert.match(docText(nodes(details, "detailsContent")[0]), /two inks/);
  assert.deepEqual(nodes(details, "taskItem").map((n) => n.attrs?.checked), [true, false]);
  assert.ok(docLinks(row.doc).includes(notes.id));
  assert.ok(docLinks(row.doc).includes(e.notes.resolve("Color study").id));
  assert.equal(nodes(row.doc, "image")[0]?.attrs?.src, "/media/" + png);
  assert.equal(column(projects.database!, "Files").type, "files");
  assert.deepEqual(values(projects.database!, "Files")[0], [png]);
  assert.deepEqual(Buffer.from(e.readMediaFile(png)!), cover);
  const last = tasks.database!.rows.at(-1)!;
  assert.match(rowTitle(tasks.database!, last), /from the studio$/);
  assert.equal(docText(last.doc), "Check the violet separations.");
  const pdf = e.notes.resolve("Paper sizes");
  assert.equal(pdf.kind, "pdf");
  assert.equal(pdf.parentId, e.notes.resolve("Reference").id);
  assert.equal(e.notes.get(pdf.parentId!).kind, "folder");
  assert.match(pdf.file!, /^files\/[a-f\d]{64}\.pdf$/);
  assert.equal(Buffer.from(e.readMediaFile(pdf.file!)!).subarray(0, 5).toString(), "%PDF-");
});

test("Notion URL and path relations use exact target IDs, with inverse edits and native date, choice and progress values", async (t) => {
  const { e } = await setup(t);
  e.importNotionZip(zip);
  const projects = e.notes.resolve("Projects");
  const tasks = e.notes.resolve("Tasks");
  const p = projects.database!, q = tasks.database!;
  const a = column(p, "Tasks"), b = column(q, "Project");
  assert.equal(a.type, "relation");
  assert.equal(b.type, "relation");
  assert.equal(a.databaseId, tasks.id);
  assert.equal(b.databaseId, projects.id);
  assert.equal(a.inverseId, b.id);
  assert.equal(b.inverseId, a.id);
  assert.deepEqual(p.rows[0].props[a.id], [q.rows[0].id, q.rows[6].id]);
  assert.deepEqual(q.rows[6].props[b.id], [p.rows[0].id]);
  e.databases.change(tasks.id, "row-edit", { props: { [b.id]: [] } }, q.rows[6].id);
  assert.deepEqual(e.databases.get(projects.id).database.rows[0].props[a.id], [q.rows[0].id]);
  assert.equal(column(p, "Status").type, "status");
  assert.deepEqual(values(p, "Status").map((id) => column(p, "Status").options!.find((o) => o.id === id)?.group),
    ["in_progress", "todo", "complete", "in_progress", "todo", "complete"]);
  assert.equal(column(p, "Progress").format, "percent");
  assert.deepEqual(values(p, "Progress"), [75, 0, 100, 50, 0, 100]);
  assert.deepEqual(values(p, "Printed"), [false, false, true, false, false, true]);
  const due = values(p, "Due");
  assert.deepEqual(due.slice(0, 4), ["12", "15", "02", "18"].map((day) => ({ start: "2026-12-" + day })));
  assert.deepEqual(due[4], { start: "2026-12-20T15:30", includeTime: true });
  assert.deepEqual(due[5], { start: "2026-12-01", end: "2026-12-04" });
  assert.deepEqual(values(q, "Done").slice(0, 2), [false, true]);
  assert.equal(column(q, "Priority").type, "select");
  const tags = column(q, "Tags");
  assert.equal(tags.type, "multi_select");
  const selected = q.rows[0].props[tags.id];
  assert.ok(Array.isArray(selected));
  assert.deepEqual(selected.map((id) => tags.options!.find((o) => o.id === id)?.name), ["Design", "Ink"]);
  assert.ok(tags.options!.every((o) => o.color));
});

test("Notion infers typed values in a single database and keeps self-relations within the import", async (t) => {
  const { e } = await setup(t);
  const db = "Catalog " + "c".repeat(32);
  const first = "Paper " + "d".repeat(32);
  const second = "Ink " + "e".repeat(32);
  const csv = serializeCsv([
    ["Name", "Base", "Local", "Print", "Freight", "Pieces", "Paid", "Contact", "Phone", "URL", "Period", "Next"],
    ["Paper", "$1,234.50", "€99", "R$ 50", "CA$120", "34", "true", "ink@example.invalid", "+1 (555) 010-0010", "https://example.invalid/paper",
      "2026-10-10 → 2026-10-13", "Ink (" + encodeURI(db + "/" + second + ".md") + ")"],
    ["Ink", "", "", "", "", "", "false", "", "", "", "", ""],
  ]);
  const bytes = zipSync({
    [db + ".csv"]: strToU8(csv),
    [db + "/" + first + ".md"]: strToU8("# Paper\nPaid: true\n\nSheet count: keep a spare."),
    [db + "/" + second + ".md"]: strToU8("# Ink\n\nPaid: false\n\nInk samples."),
  });
  const { rootId } = e.importNotionZip(bytes);
  const catalog = e.notes.resolve("Catalog");
  assert.equal(catalog.id, rootId);
  const d = catalog.database!;
  assert.deepEqual(["Base", "Local", "Print", "Freight"].map((name) => column(d, name).currency), ["USD", "EUR", "BRL", "CAD"]);
  assert.deepEqual(["Base", "Local", "Print", "Freight", "Pieces", "Paid"].map((name) => values(d, name)[0]), [1234.5, 99, 50, 120, 34, true]);
  assert.deepEqual(["Contact", "Phone", "URL"].map((name) => column(d, name).type), ["email", "phone", "url"]);
  assert.deepEqual(values(d, "Period")[0], { start: "2026-10-10", end: "2026-10-13" });
  assert.equal(docText(d.rows[0].doc), "Sheet count: keep a spare.");
  assert.equal(column(d, "Next").type, "relation");
  assert.ok(["self", catalog.id].includes(column(d, "Next").databaseId!));
  assert.deepEqual(values(d, "Next")[0], [d.rows[1].id]);
});

test("Notion merges sibling folders with their pages, disambiguates relative links and preserves Markdown blocks", async (t) => {
  const { e } = await setup(t);
  const parent = "Handbook " + "f".repeat(32);
  const path = encodeURI(parent) + "/";
  const page = [
    "# Handbook", "## Process", `Refer to [the west edition](${path}West/Guide.md) or [the east edition](${path}East/Guide.md).`,
    "> Measure the paper.", "- Paper\n- Ink", "1. Prepare\n2. Print", "Scale by $x$.", "$$\nx^2\n$$",
    "~~~html\n<aside>literal</aside>\n~~~", "| Size | Price |\n| --- | --- |\n| A4 | 10 |",
  ].join("\n\n");
  const bytes = zipSync({
    [parent + ".md"]: strToU8(page),
    [parent + "/West/Guide.md"]: strToU8("# Guide\n\nWest"),
    [parent + "/East/Guide.md"]: strToU8("# Guide\n\nEast"),
    [parent + "/Samples.csv"]: strToU8("Name\nProof\n"),
    [parent + "/Samples/Proof.md"]: strToU8("# Proof\n\nTesting ink."),
    [parent + "/Samples/Proof/Batches.csv"]: strToU8("Name\nFirst\n"),
  });
  e.importNotionZip(bytes);
  const book = e.notes.resolve("Handbook");
  assert.equal(book.kind, "page");
  assert.equal(book.children, 3);
  assert.equal(e.notes.resolve("Samples").parentId, book.id);
  const batch = e.notes.resolve("Batches");
  assert.equal(batch.kind, "database");
  assert.ok(JSON.stringify(e.notes.resolve("Samples").database!.rows[0].doc).includes(batch.id));
  assert.deepEqual(docLinks(book.doc).map((id) => e.notes.get(id).text), ["West", "East"]);
  for (const type of ["heading", "blockquote", "bulletList", "orderedList", "mathInline", "mathBlock", "table"]) {
    assert.equal(nodes(book.doc, type).length, 1, type);
  }
  assert.equal(nodes(book.doc, "callout").length, 0);
  assert.equal(docText(nodes(book.doc, "codeBlock")[0]), "<aside>literal</aside>");
});

test("Notion matches clipped names and duplicate titles without pairing rows by archive order", async (t) => {
  const { e } = await setup(t);
  const title = "Test the first edition of the spring catalog under daylight";
  const missing = "Unexported page (https://www.notion.so/" + "0".repeat(32) + ")";
  const csv = serializeCsv([
    ["Name", "Priority", "Related"],
    ["Proof", "High", ""], ["Proof", "Low", ""], [title, "Low", missing],
  ]);
  const bytes = zipSync({
    "Prints.csv": strToU8(csv),
    ["Prints/Proof " + "1".repeat(32) + ".md"]: strToU8("# Proof\n\nPriority: Low\n\nSecond proof."),
    ["Prints/" + title.slice(0, 50) + " " + "2".repeat(32) + ".md"]: strToU8("Priority: Low\n\nInspect the ink."),
    ["Prints/Proof " + "3".repeat(32) + ".md"]: strToU8("# Proof\n\nPriority: High\n\nFirst proof."),
  });
  const result = e.importNotionZip(bytes);
  const prints = e.notes.resolve("Prints").database!;
  assert.deepEqual(prints.rows.map((r) => docText(r.doc)), ["First proof.", "Second proof.", "Inspect the ink."]);
  assert.ok(result.warnings.some((w) => w.includes("Related")));
  assert.equal(column(prints, "Related").type, "text");
  assert.equal(values(prints, "Related")[2], missing);
});

test("Notion retains ambiguous pages separately when identical titles give no evidence for matching", async (t) => {
  const { e } = await setup(t);
  const bytes = zipSync({
    "Labels.csv": strToU8("Name\nProof\nProof\n"),
    ["Labels/Proof " + "a".repeat(32) + ".md"]: strToU8("# Proof\n\nOrange ink."),
    ["Labels/Proof " + "b".repeat(32) + ".md"]: strToU8("# Proof\n\nBlue ink."),
  });
  const result = e.importNotionZip(bytes);
  assert.ok(result.warnings.length);
  assert.equal(result.stats.rowBodies, 0);
  assert.deepEqual(e.notes.resolve("Labels").database!.rows.map((r) => docText(r.doc)), ["", ""]);
  const pages = e.notes.list().filter((n) => n.kind === "page");
  assert.deepEqual(pages.map((page) => e.notes.get(page.id).text).sort(), ["Blue ink.", "Orange ink."]);
});

test("Notion IDs take precedence over repeated titles, including links into a second copy of the export", async (t) => {
  const { e } = await setup(t);
  const a = "a".repeat(32), b = "b".repeat(32);
  const target = (id: string) => "https://www.notion.so/Proof-" + id;
  const bytes = zipSync({
    "Labels.csv": strToU8(serializeCsv([["Name"], ["Proof (" + target(a) + ")"], ["Proof (" + target(b) + ")"]])),
    ["Labels/Proof " + b + ".md"]: strToU8("# Proof\n\nBlue ink."),
    ["Labels/Proof " + a + ".md"]: strToU8("# Proof\n\nOrange ink."),
    "Brief.md": strToU8("# Brief\n\nSee [blue](" + target(b) + ")."),
  });
  const previous = e.importNotionZip(bytes);
  const copy = e.importNotionZip(bytes);
  assert.ok(copy.createdIds.every((id) => !previous.createdIds.includes(id)));
  const notes = copy.createdIds.map((id) => e.notes.get(id));
  const labels = notes.find((note) => note.title === "Labels")!;
  const db = labels.database!;
  assert.deepEqual(db.rows.map((r) => [rowTitle(db, r), docText(r.doc)]), [["Proof", "Orange ink."], ["Proof", "Blue ink."]]);
  const brief = notes.find((note) => note.title === "Brief")!;
  const link = nodes(brief.doc, "noteLink")[0];
  assert.equal(link.attrs?.id, labels.id);
  assert.equal(link.attrs?.rowId, db.rows[1].id);
});

test("Notion keeps attached audio, video and generic files in collection media and links their exact bytes", async (t) => {
  const { e } = await setup(t);
  const audio = strToU8("ID3 test audio"), video = strToU8("ftyp test video"), text = strToU8("Quiet until noon.");
  const bytes = zipSync({
    "Session.md": strToU8("# Session\n\n[Sound](Session/field%20sound.mp3)\n\n[Film](Session/film.mp4)\n\n[Script](Session/script.txt)"),
    "Clips.csv": strToU8("Name,Files\nTape,Session/script.txt"),
    "Session/field sound.mp3": audio,
    "Session/film.mp4": video,
    "Session/script.txt": text,
  });
  e.importNotionZip(bytes);
  const doc = JSON.stringify(e.notes.resolve("Session").doc);
  for (const [bytes, ext] of [[audio, "mp3"], [video, "mp4"], [text, "txt"]] as const) {
    const path = media(bytes, ext);
    assert.ok(doc.includes("/media/" + path), ext);
    assert.deepEqual(Buffer.from(e.readMediaFile(path)!), Buffer.from(bytes));
  }
  const path = media(text, "txt");
  assert.deepEqual(values(e.notes.resolve("Clips").database!, "Files")[0], [path]);
  const file = await createApp(e).request("/media/" + path);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-type")!, /application\/octet-stream/);
  assert.match(file.headers.get("content-disposition")!, /attachment/);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), text);
});

test("Notion rejects unsafe or broken archives and oversized entries before writing", async (t) => {
  const { e } = await setup(t);
  const page = strToU8("# Page");
  for (const path of ["../Page.md", "x/../../Page.md", "/Page.md", "C:/Page.md", "x\\..\\Page.md", "bad\0name.md"]) {
    const bytes = zipSync({ "Export-part.zip": zipSync({ [path]: page }), "Safe.md": page });
    assert.throws(() => e.importNotionZip(bytes), (err) => err instanceof EtudeError && /path/i.test(err.message));
  }
  assert.throws(() => previewNotionZip(strToU8("outside an archive")), EtudeError);
  assert.throws(() => previewNotionZip(zipSync({ "Export-again.zip": zip })), /nest/i);
  // Set the declared expanded size in the central directory without allocating a large fixture.
  const large = Buffer.from(zipSync({ "Page.md": page }));
  const central = large.readUInt32LE(large.length - 6);
  large.writeUInt32LE(1024 ** 3, central + 24);
  assert.throws(() => e.importNotionZip(large), (err) => err instanceof EtudeError && err.status === 413 && /large|size|limit/i.test(err.message));
  assert.throws(() => e.importNotionZip(zip, { parentId: "missing" }), EtudeError);
  assert.deepEqual(e.notes.list(), []);
  assert.equal(e.readMediaFile(png), null);
});

test("Notion shares file count and decompressed size limits across ZIP parts", () => {
  const empty = new Uint8Array();
  const part = zipSync(Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [i + ".md", empty])), { level: 0 });
  const many = zipSync({ "A/Export-1.zip": part, "B/Export-2.zip": part }, { level: 0 });
  assert.throws(() => previewNotionZip(many), (err) => err instanceof EtudeError && err.status === 413 && /entries/i.test(err.message));
  // A directory counts against the declared size budget but never needs decompressing.
  const large = Buffer.from(zipSync({ "Archive/": empty }, { level: 0 }));
  large.writeUInt32LE(100 * 1024 ** 2, large.readUInt32LE(large.length - 6) + 24);
  const parts = zipSync(Object.fromEntries(Array.from({ length: 6 }, (_, i) => ["Export-" + i + ".zip", large])));
  assert.throws(() => previewNotionZip(parts), (err) => err instanceof EtudeError && err.status === 413 && /size|limit/i.test(err.message));
});

test("Notion HTTP accepts multipart and raw ZIP bytes, supports previews and rejects invalid uploads", async (t) => {
  const { e } = await setup(t);
  const parent = e.notes.create({ title: "Studio", kind: "folder" });
  const app = createApp(e);
  const path = "/api/notes/import/notion";
  const raw = (query: string, type: string, data = zip) =>
    app.request(path + query, { method: "POST", headers: { "content-type": type }, body: Buffer.from(data) });
  for (const type of ["application/zip", "application/octet-stream"]) {
    const res = await raw("?preview=1", type);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).rows, 13);
  }
  const form = new FormData();
  form.set("file", new Blob([Buffer.from(zip)], { type: "application/zip" }), "Atlas Studio.zip");
  form.set("dryRun", "1");
  form.set("parentId", parent.id);
  const post = () => app.request(path, { method: "POST", body: form });
  const preview = await post();
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).databases, 2);
  const broken = await raw("", "application/zip", strToU8("invalid"));
  assert.equal(broken.status, 400);
  assert.match((await broken.json()).error, /zip/i);
  assert.equal((await raw("", "text/plain")).status, 415);
  const oversize = await app.request(path, {
    method: "POST", headers: { "content-type": "application/zip", "content-length": String(NOTION_MAX_UPLOAD + 1) }, body: Buffer.from(zip),
  });
  assert.equal(oversize.status, 413);
  assert.equal(e.notes.list().length, 1);
  assert.equal(e.readMediaFile(png), null);
  form.delete("dryRun");
  const res = await post();
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.stats.rows, 13);
  assert.equal(e.notes.get(result.rootId).parentId, parent.id);
  assert.deepEqual(Buffer.from(e.readMediaFile(png)!), cover);
  const page = await raw("?parentId=" + parent.id, "application/octet-stream", zipSync({ "Sketch.md": strToU8("# Sketch\n\nDraft") }));
  assert.equal(page.status, 200);
  assert.equal(e.notes.get((await page.json()).rootId).parentId, parent.id);
});

test("Notion CLI previews and imports a local ZIP, Ask accepts attachments, MCP accepts base64 input only", async (t) => {
  const { e, dir } = await setup(t);
  const file = join(dir, "Workspace.zip"), attachmentDir = join(dir, "attachments");
  const attached = join(attachmentDir, "Workspace.zip");
  mkdirSync(attachmentDir);
  for (const path of [file, attached]) writeFileSync(path, zip);
  const parent = e.notes.create({ title: "Destination", kind: "folder" });
  const args = (source: string) => ["note", "import-notion", source, "--parent", parent.id, "--json"];
  const command = async (...flags: string[]) => {
    const out: string[] = [];
    const code = await run([...args(file), ...flags], {
      stdout: (s) => out.push(s), stderr: (s) => out.push(s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: dir },
    }, { etude: e });
    assert.equal(code, 0, out.join(""));
    return JSON.parse(out.join(""));
  };
  const dry = await command("--dry-run");
  assert.equal(dry.dryRun, true);
  assert.equal(dry.stats.rows, 13);
  assert.equal(e.notes.list().length, 1);
  assert.equal(e.readMediaFile(png), null);
  for (const source of [file, attached, "-"]) {
    const inv = parseInvocation(args(source))!;
    assert.equal(agentRefusal({ ...inv, attachmentDir }) === null, source !== file);
    assert.equal(mcpRefusal(inv.cmd, inv.values, inv.named) === null, source === "-");
  }
  const proc = spawnSync(process.execPath, [join(import.meta.dirname, "..", "src", "cli", "main.ts"), "--db", e.path, "mcp", "--read-only"], {
    env: { ...process.env, ETUDE_HOME: e.home }, encoding: "utf8", timeout: 30_000,
    input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: "etude_run", arguments: { argv: [...args("-"), "--dry-run"], stdin: Buffer.from(zip).toString("base64") },
    } }) + "\n",
  });
  assert.equal(proc.status, 0, proc.stderr);
  const result = JSON.parse(proc.stdout).result;
  assert.ok(!result.isError, result.content[0].text);
  assert.equal(JSON.parse(result.content[0].text).stats.rows, 13);
  assert.equal(e.notes.list().length, 1);
  const imported = await command();
  assert.equal(e.notes.get(imported.rootId).parentId, parent.id);
  assert.equal(e.notes.resolve("Projects").database!.rows.length, 6);
});

test("Notion preserves handwritten headings, property-like prose and partially missing file cells", async (t) => {
  const { e } = await setup(t);
  const title = "A reading list for the history of cartography in print";
  const file = strToU8("Text");
  const original = "Brief.txt, https://example.invalid/missing.pdf";
  const result = e.importNotionZip(zipSync({
    [title.slice(0, 50) + " " + "a".repeat(32) + ".md"]: strToU8("# " + title + "\n\n[[Draft]]"),
    ["Catalog " + "a1".repeat(16) + ".csv"]: strToU8(serializeCsv([
      ["Name", "Notes", "Files"], ["Draft", "Review", original], ["Outline", "Revise", ""],
    ])),
    "Catalog/Draft.md": strToU8("# Draft\n\nNotes: Keep the original artwork."),
    "Catalog/Outline.md": strToU8("# Our first edition\n\nUse a wide margin."),
    "Brief.txt": file,
  }));
  const catalog = e.notes.resolve("Catalog");
  const d = catalog.database!;
  assert.equal(result.stats.rowBodies, 2);
  assert.ok(result.warnings.some((w) => w.includes("Files")));
  assert.equal(docText(d.rows[0].doc), "Notes: Keep the original artwork.");
  assert.equal(nodes(d.rows[1].doc, "heading")[0].content![0].text, "Our first edition");
  assert.deepEqual(values(d, "Files")[0], [media(file, "txt")]);
  assert.equal(values(d, "Files (Notion)")[0], original);
  const link = nodes(e.notes.resolve(title).doc, "noteLink")[0];
  assert.equal(link.attrs?.id, catalog.id);
  assert.equal(link.attrs?.rowId, d.rows[0].id);
});

test("Notion uses table-scoped paths for relations even without Markdown row files", async (t) => {
  const { e } = await setup(t);
  const project = "Prints (Projects/Prints%20" + "b".repeat(32) + ".md)";
  const task = "Review (Tasks/Review%20" + "c".repeat(32) + ".md)";
  e.importNotionZip(zipSync({
    "Projects.csv": strToU8(serializeCsv([["Name", "Tasks"], ["Prints", task]])),
    "Tasks.csv": strToU8(serializeCsv([["Name", "Project"], ["Review", project]])),
    "Other.csv": strToU8("Name\nReview\n"),
  }));
  const projects = e.notes.resolve("Projects").database!, tasks = e.notes.resolve("Tasks").database!;
  assert.deepEqual(values(projects, "Tasks")[0], [tasks.rows[0].id]);
  assert.deepEqual(values(tasks, "Project")[0], [projects.rows[0].id]);
  assert.equal(column(tasks, "Project").inverseId, column(projects, "Tasks").id);
});

test("Notion renders media blocks and keeps inline file links in paragraphs", async (t) => {
  const { e } = await setup(t);
  const page = "[PDF](guide.pdf)\n\n[Track](song.mp3)\n\n[Movie](film.mov)\n\nSee [details](guide.pdf).";
  const bytes = strToU8("Sample");
  e.importNotionZip(zipSync({ "Album.md": strToU8(page), "guide.pdf": bytes, "song.mp3": bytes, "film.mov": bytes }));
  const doc = e.notes.resolve("Album").doc;
  assert.equal(nodes(doc, "notePdf")[0].attrs!.src, "/media/" + media(bytes, "pdf"));
  assert.deepEqual(nodes(doc, "noteVideo").map((n) => n.attrs?.src), ["mp3", "mov"].map((ext) => "/media/" + media(bytes, ext)));
  assert.equal(nodes(doc, "paragraph")[0].content?.[1].marks?.[0].attrs?.href, "/media/" + media(bytes, "pdf"));
});

test("Notion preserves comma text like City, ST and prose without corrupting into multi_select, and supports all 21 currencies", async (t) => {
  const { e } = await setup(t);
  const csv = serializeCsv([
    ["Name", "Location", "HQ", "Contact Name", "Summary", "Topics", "JPY", "KRW", "INR", "CHF", "AUD", "NZD", "SGD", "HKD", "MXN", "SEK", "PLN", "TRY"],
    ["Alpha", "Austin, TX", "Portland, OR", "Smith, Jane", "Short note, with a comma that is longer than forty characters.", "Math, Physics", "¥5000", "₩15000", "₹750", "CHF 85", "A$42", "NZ$30", "S$18", "HK$90", "MX$250", "199 kr", "45 zł", "₺120"],
    ["Beta", "Denver, CO", "Seattle, WA", "Doe, John", "Second sentence, also containing a comma and over forty chars.", "Math, CS", "¥1200", "₩2000", "₹150", "CHF 10", "A$12", "NZ$10", "S$5", "HK$20", "MX$50", "50 kr", "15 zł", "₺30"],
  ]);
  const res = e.importNotionZip(zipSync({ "Directory.csv": strToU8(csv) }));
  assert.deepEqual(res.warnings, []);
  const d = e.notes.resolve("Directory").database!;
  // Comma-containing locations, Last/First names, and prose stay text!
  assert.equal(column(d, "Location").type, "text");
  assert.equal(values(d, "Location")[0], "Austin, TX");
  assert.equal(column(d, "HQ").type, "text");
  assert.equal(values(d, "HQ")[0], "Portland, OR");
  assert.equal(column(d, "Contact Name").type, "text");
  assert.equal(column(d, "Summary").type, "text");
  // Repeating comma tags still become multi_select!
  assert.equal(column(d, "Topics").type, "multi_select");
  // Currencies map accurately.
  const expectedCurrencies = [
    ["JPY", "JPY", 5000], ["KRW", "KRW", 15000], ["INR", "INR", 750], ["CHF", "CHF", 85],
    ["AUD", "AUD", 42], ["NZD", "NZD", 30], ["SGD", "SGD", 18], ["HKD", "HKD", 90],
    ["MXN", "MXN", 250], ["SEK", "SEK", 199], ["PLN", "PLN", 45], ["TRY", "TRY", 120],
  ] as const;
  for (const [colName, code, amount] of expectedCurrencies) {
    assert.equal(column(d, colName).type, "number", colName);
    assert.equal(column(d, colName).format, "currency", colName);
    assert.equal(column(d, colName).currency, code, colName);
    assert.equal(values(d, colName)[0], amount, colName);
  }
});

test("Notion detects Person, Created by, Last edited by, Created/Edited time, Unique ID, Verification, Sub-items, Dependencies and warns on Button columns", async (t) => {
  const { e } = await setup(t);
  const dbDir = "Roadmap " + "a".repeat(32);
  const p1 = "Epic " + "1".repeat(32);
  const p2 = "Task A " + "2".repeat(32);
  const p3 = "Task B " + "3".repeat(32);
  const ref = (title: string, page: string) => `${title} (${encodeURI(dbDir + "/" + page + ".md")})`;
  const csv = serializeCsv([
    ["Name", "ID", "Assignee", "Created by", "Last edited by", "Created time", "Last edited time", "Verification", "Parent item", "Sub-item", "Blocking", "Blocked by", "Action"],
    ["Epic", "ENG-10", "Ada Lovelace, Alan Turing", "Ada Lovelace", "Grace Hopper", "August 1, 2025 9:00 AM", "August 10, 2025 2:15 PM", "Verified until December 31, 2030", "", ref("Task A", p2), "", "", ""],
    ["Task A", "ENG-11", "Grace Hopper", "Alan Turing", "Ada Lovelace", "August 2, 2025", "August 11, 2025 4:00 PM", "Expired", ref("Epic", p1), "", ref("Task B", p3), "", ""],
    ["Task B", "ENG-15", "sam@example.invalid", "Grace Hopper", "Grace Hopper", "2025-08-03", "2025-08-12 10:30", "Unverified", "", "", "", ref("Task A", p2), ""],
  ]);
  const bytes = zipSync({
    [dbDir + ".csv"]: strToU8(csv),
    [dbDir + "/" + p1 + ".md"]: strToU8("# Epic\n\nTop level milestone."),
    [dbDir + "/" + p2 + ".md"]: strToU8("# Task A\n\nFirst deliverable."),
    [dbDir + "/" + p3 + ".md"]: strToU8("# Task B\n\nDependent deliverable."),
  });
  const result = e.importNotionZip(bytes);
  const d = e.notes.resolve("Roadmap").database!;

  // Button warning emitted non-silently.
  assert.ok(result.warnings.some((w) => w.includes("Notion button actions are not included in Markdown & CSV exports") && w.includes("Action")));
  assert.equal(column(d, "Action").type, "button");

  // Unique ID with prefix and nextUniqueId = max + 1.
  assert.equal(column(d, "ID").type, "unique_id");
  assert.equal(column(d, "ID").prefix, "ENG");
  assert.deepEqual(d.rows.map((r) => r.uniqueId), [10, 11, 15]);
  assert.equal(d.nextUniqueId, 16);

  // Person, Created by, Last edited by + db.people directory.
  assert.equal(column(d, "Assignee").type, "person");
  assert.equal(column(d, "Created by").type, "created_by");
  assert.equal(column(d, "Last edited by").type, "last_edited_by");
  assert.ok(d.people && d.people.length === 4);
  const personName = (id: string | undefined) => d.people!.find((p) => p.id === id)?.name;
  assert.deepEqual((values(d, "Assignee")[0] as string[]).map(personName), ["Ada Lovelace", "Alan Turing"]);
  assert.equal(personName(d.rows[0].createdBy), "Ada Lovelace");
  assert.equal(personName(d.rows[0].updatedBy), "Grace Hopper");
  assert.equal(d.people.find((p) => p.email === "sam@example.invalid")?.name, "sam@example.invalid");

  // Created time & Last edited time preserve real timestamps.
  assert.equal(column(d, "Created time").type, "created_time");
  assert.equal(column(d, "Last edited time").type, "last_edited_time");
  assert.equal(d.rows[0].created, "2025-08-01T09:00");
  assert.equal(d.rows[0].updated, "2025-08-10T14:15");
  assert.equal(d.rows[1].created, "2025-08-02T00:00:00.000Z");

  // Verification cells.
  assert.equal(column(d, "Verification").type, "verification");
  assert.deepEqual(values(d, "Verification")[0], { state: "verified", end: "2030-12-31" });
  assert.deepEqual(values(d, "Verification")[1], { state: "verified", end: "1970-01-01T00:00:00.000Z" });
  assert.deepEqual(values(d, "Verification")[2], { state: "unverified" });

  // Sub-items & Dependencies auto-wired from paired self-relations.
  assert.equal(d.subitems?.enabled, true);
  assert.equal(d.subitems?.parentPropertyId, column(d, "Parent item").id);
  assert.equal(d.subitems?.childPropertyId, column(d, "Sub-item").id);
  assert.deepEqual(d.rows[0].props[d.subitems!.childPropertyId], [d.rows[1].id]);
  assert.deepEqual(d.rows[1].props[d.subitems!.parentPropertyId], [d.rows[0].id]);

  assert.equal(d.dependencies?.enabled, true);
  assert.equal(d.dependencies?.blockingPropertyId, column(d, "Blocking").id);
  assert.equal(d.dependencies?.blockedByPropertyId, column(d, "Blocked by").id);
  assert.deepEqual(d.rows[1].props[d.dependencies!.blockingPropertyId], [d.rows[2].id]);
  assert.deepEqual(d.rows[2].props[d.dependencies!.blockedByPropertyId], [d.rows[1].id]);
});
