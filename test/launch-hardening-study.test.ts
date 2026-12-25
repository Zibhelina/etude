import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { JSDOM } from "jsdom";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { ANKI_CARD_JS, ankiClozeToBuiltin } from "../src/core/anki/cloze.ts";
import { isSafeAnkiMediaName } from "../src/core/anki/convert.ts";
import { AnkiFormatError, readProto } from "../src/core/anki/package.ts";
import { compile, QueryError, quoteQueryValue } from "../src/core/query.ts";
import { validateTypeShape } from "../src/core/types.ts";
import { createApp } from "../src/server/app.ts";
import { quote, searchWords } from "../web/src/pages/browse/query.ts";

async function fresh(t: TestContext) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-lh-study-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { e, dir };
}

/** Builds an uncompressed (STORE) ZIP buffer for synthetic .apkg fixtures. */
function buildZip(entries: { name: string; data: Buffer; method?: number }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.method ?? 0;
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, entry.data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + entry.data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, eocd]);
}

function buildLegacyCollection(opts: {
  cloze?: boolean;
  notes: { guid: string; fields: string[]; ords?: number[] }[];
  deckName?: string;
  corruptModelsJson?: string;
  omitCol?: boolean;
}): Buffer {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-anki-col-"));
  const file = join(dir, "collection.anki2");
  const db = new DatabaseSync(file);
  try {
    if (!opts.omitCol) {
      db.exec(`
        CREATE TABLE col (id integer primary key, crt integer, models text, decks text, dconf text);
        CREATE TABLE notes (id integer primary key, guid text, mid integer, tags text, flds text);
        CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, type integer, queue integer, due integer, ivl integer, reps integer, lapses integer, left integer, odue integer, odid integer, data text);
        CREATE TABLE revlog (id integer primary key, cid integer, ease integer, ivl integer, type integer, time integer);
      `);
      const models = opts.corruptModelsJson ?? JSON.stringify({
        "1": opts.cloze
          ? {
              id: 1,
              name: "Cloze",
              type: 1,
              css: "",
              flds: [{ name: "Text", ord: 0 }, { name: "Extra", ord: 1 }],
              tmpls: [{ name: "Cloze", ord: 0, qfmt: "{{cloze:Text}}{{type:cloze:Text}}", afmt: "{{cloze:Text}}<br>{{Extra}}" }],
            }
          : {
              id: 1,
              name: "Basic",
              type: 0,
              css: "",
              flds: [{ name: "Front", ord: 0 }, { name: "Back", ord: 1 }],
              tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr id=answer>{{Back}}" }],
            },
      });
      const decks = JSON.stringify({ "1": { id: 1, name: opts.deckName ?? "Imported", dyn: 0, conf: 1, desc: "" } });
      const dconf = JSON.stringify({ "1": { id: 1, name: "Default", new: { delays: [1, 10], perDay: 20, bury: true }, lapse: { delays: [10] }, rev: { perDay: 200, maxIvl: 36500, bury: true } } });
      db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, ?)").run(Math.floor(Date.now() / 1000) - 86400, models, decks, dconf);
      let cid = 1;
      opts.notes.forEach((n, idx) => {
        const nid = idx + 1;
        db.prepare("INSERT INTO notes VALUES (?, ?, 1, '', ?)").run(nid, n.guid, n.fields.join("\x1f"));
        for (const ord of n.ords ?? [0]) {
          db.prepare("INSERT INTO cards VALUES (?, ?, 1, ?, 0, 0, 1, 0, 0, 0, 0, 0, 0, '')").run(cid++, nid, ord);
        }
      });
    } else {
      db.exec("CREATE TABLE unrelated (x integer)");
    }
    db.close();
    return readFileSync(file);
  } finally {
    try { db.close(); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ Bug 1

test("P0 Anki media safety: allows a..b.mp3 and sentence...mp3, rejects ., .., /, \\, NUL in both rewrite and disk write", async (t) => {
  assert.equal(isSafeAnkiMediaName("a..b.mp3"), true);
  assert.equal(isSafeAnkiMediaName("sentence...mp3"), true);
  assert.equal(isSafeAnkiMediaName("café.png"), true);
  assert.equal(isSafeAnkiMediaName(""), false);
  assert.equal(isSafeAnkiMediaName("."), false);
  assert.equal(isSafeAnkiMediaName(".."), false);
  assert.equal(isSafeAnkiMediaName("sub/a.mp3"), false);
  assert.equal(isSafeAnkiMediaName("sub\\a.mp3"), false);
  assert.equal(isSafeAnkiMediaName("bad\0.mp3"), false);

  const { e } = await fresh(t);
  const col = buildLegacyCollection({
    notes: [
      {
        guid: "media-dots",
        fields: [
          '[sound:a..b.mp3] [sound:sentence...mp3] [sound:bad\0.mp3] <img src="."> <img src="..">',
          "back",
        ],
      },
    ],
  });
  const mediaJson = JSON.stringify({
    "0": "a..b.mp3",
    "1": "sentence...mp3",
    "2": "bad\0.mp3",
    "3": ".",
    "4": "..",
    "5": "dir/evil.mp3",
  });
  const apkg = buildZip([
    { name: "collection.anki2", data: col },
    { name: "media", data: Buffer.from(mediaJson, "utf8") },
    { name: "0", data: Buffer.from("ID3-ab") },
    { name: "1", data: Buffer.from("ID3-dots") },
    { name: "2", data: Buffer.from("nul") },
    { name: "3", data: Buffer.from("dot") },
    { name: "4", data: Buffer.from("dotdot") },
    { name: "5", data: Buffer.from("slash") },
  ]);

  const report = e.importAnki(apkg);
  assert.equal(report.media.files, 2);
  assert.equal(existsSync(join(e.mediaDir, "anki", "a..b.mp3")), true);
  assert.equal(existsSync(join(e.mediaDir, "anki", "sentence...mp3")), true);
  assert.equal(report.skipped.filter((s) => s.what === "media").length, 4);
  const item = e.item("anki-media-dots");
  const front = String(item.fields.Front);
  assert.match(front, /src="\/media\/anki\/a\.\.b\.mp3"/);
  assert.match(front, /src="\/media\/anki\/sentence\.\.\.mp3"/);
  assert.doesNotMatch(front, /\/media\/anki\/bad/);
  assert.doesNotMatch(front, /\/media\/anki\/\./);

  // Sibling path: pack export also bundles `a..b.mp3` and `sentence...mp3`.
  const pack = e.exportPack();
  assert.equal(Object.keys(pack.mediaFiles ?? {}).length, 2);
});

test("P0 Anki media rollback restores existing files, removes new files, cleans staging, and returns HTTP 400 without path leaks", async (t) => {
  const { e, dir } = await fresh(t);
  const ankiDir = join(e.mediaDir, "anki");
  mkdirSync(ankiDir, { recursive: true });
  writeFileSync(join(ankiDir, "keep.mp3"), Buffer.from("ORIGINAL"));

  const col = buildLegacyCollection({
    notes: [{ guid: "rollback-1", fields: ["[sound:keep.mp3] [sound:fresh.mp3] [sound:broken.mp3]", "b"] }],
  });
  const mediaJson = JSON.stringify({ "0": "keep.mp3", "1": "fresh.mp3", "2": "broken.mp3" });
  const apkg = buildZip([
    { name: "collection.anki2", data: col },
    { name: "media", data: Buffer.from(mediaJson, "utf8") },
    { name: "0", data: Buffer.from("REPLACED") },
    { name: "1", data: Buffer.from("FRESH") },
    // Entry "2" uses method 8 (deflate) with corrupt payload so m.load() fails mid-import.
    { name: "2", data: Buffer.from([0xff, 0xff, 0xff, 0xff]), method: 8 },
  ]);

  let caught: unknown;
  try {
    e.importAnki(apkg);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof EtudeError, "must throw EtudeError");
  assert.equal(caught.status, 400);
  assert.equal(caught.message.includes(dir), false, `leaked local path: ${caught.message}`);
  assert.equal(readFileSync(join(ankiDir, "keep.mp3"), "utf8"), "ORIGINAL", "existing media restored");
  assert.equal(existsSync(join(ankiDir, "fresh.mp3")), false, "newly written media rolled back");
  assert.deepEqual(readdirSync(ankiDir).filter((f) => f.startsWith(".import-")), [], "staging dir cleaned");
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM items")!.n, 0, "DB rolled back");
});

test("P0 Anki import wraps corrupt SQLite/JSON into EtudeError 400 without leaking paths, caps protobuf varints, and allows Unicode deckPrefix", async (t) => {
  const { e, dir } = await fresh(t);

  // Corrupt legacy JSON (SyntaxError) -> 400
  const badJsonApkg = buildZip([
    { name: "collection.anki2", data: buildLegacyCollection({ notes: [], corruptModelsJson: "{not json" }) },
  ]);
  assert.throws(
    () => e.importAnki(badJsonApkg),
    (err: unknown) => err instanceof EtudeError && err.status === 400 && !err.message.includes(dir) && !err.message.includes(tmpdir()),
  );

  // Missing `col` table (SQLite error) -> 400
  const noColApkg = buildZip([
    { name: "collection.anki2", data: buildLegacyCollection({ notes: [], omitCol: true }) },
  ]);
  assert.throws(
    () => e.importAnki(noColApkg),
    (err: unknown) => err instanceof EtudeError && err.status === 400 && !err.message.includes(dir) && !err.message.includes(tmpdir()),
  );

  // Missing source path -> 400 without path leak
  assert.throws(
    () => e.importAnki(join(dir, "does-not-exist.apkg")),
    (err: unknown) => err instanceof EtudeError && err.status === 400 && !err.message.includes(dir),
  );

  // Protobuf varint capped at 10 bytes
  const valid10 = Buffer.from([0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]);
  assert.ok(readProto(valid10).get(1)?.length === 1);
  const bad11 = Buffer.from([0x08, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x01]);
  assert.throws(() => readProto(bad11), AnkiFormatError);
  const bad10Continues = Buffer.from([0x08, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80]);
  assert.throws(() => readProto(bad10Continues), AnkiFormatError);

  // Unicode deckPrefix works; NUL, empty segments, and >500 chars fail
  const goodApkg = buildZip([
    { name: "collection.anki2", data: buildLegacyCollection({ notes: [{ guid: "uni-1", fields: ["olá", "hello"] }], deckName: "Deck" }) },
  ]);
  e.importAnki(goodApkg, { deckPrefix: "Português::Vocabulário (日本語)" });
  assert.equal(e.item("anki-uni-1").deck, "Português::Vocabulário (日本語)::Deck");
  assert.throws(() => e.importAnki(goodApkg, { deckPrefix: "bad\0prefix" }), EtudeError);
  assert.throws(() => e.importAnki(goodApkg, { deckPrefix: "::" }), EtudeError);
  assert.throws(() => e.importAnki(goodApkg, { deckPrefix: "x".repeat(501) }), EtudeError);
});

// ------------------------------------------------------------------ Bug 2

test("P1 Anki cloze preserves LaTeX braces, renders [$]/[$$] and cloze-in-LaTeX, and uses sparse <=1000 faces", async (t) => {
  // Built-in cloze converter handles `}}}` and nested braces cleanly.
  assert.deepEqual(ankiClozeToBuiltin("{{c1::\\frac{1}{2}}}"), { text: "{{\\frac{1}{2}}}", blanks: 1 });
  assert.deepEqual(ankiClozeToBuiltin("{{c1::{a^{b}}}} + {{c2::\\{1,2\\}::set}}"), { text: "{{{a^{b}}}} + {{\\{1,2\\}::set}}", blanks: 2 });

  const { e } = await fresh(t);
  const col = buildLegacyCollection({
    cloze: true,
    notes: [
      {
        guid: "cloze-latex",
        fields: ["\\(\\frac{1}{{{c1::\\frac{a}{b}}}}\\) and {{c500::sparse}} and {{c50000::ignored}}", "extra"],
        ords: [0, 499],
      },
    ],
  });
  const apkg = buildZip([{ name: "collection.anki2", data: col }]);
  e.importAnki(apkg);

  // Sparse face allocation (only c1 and c500; c50000 excluded; never dense 1..50000).
  assert.deepEqual(e.type("anki-cloze").faces, ["c1", "c500"]);

  const c1 = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'anki-cloze-latex' AND face = 'c1'")!.id;
  const front = String(e.present(c1, 1).view.html);
  assert.match(front, /\\\(\\frac\{1\}\{<span class="cloze">\[\.\.\.\]<\/span>\}\\\)/, `no leaked brace: ${front}`);
  const graded = await e.grade(c1, 1, { typed: "\\frac{a}{b}" });
  assert.equal(graded.grade.score, 1, "typed cloze answer preserves \\frac{a}{b}");
  const back = String((graded.prep.key as { answerHtml: string }).answerHtml);
  assert.match(back, /\\\(\\frac\{1\}\{<span class="cloze">\\frac\{a\}\{b\}<\/span>\}\\\)/);

  // Validate 1000-face cap in validateTypeShape.
  const baseType = {
    id: "many-faces",
    name: "Many",
    fields: [{ name: "q", kind: "text" as const }],
    template: { html: "{{q}}" },
    grader: { kind: "self" as const },
  };
  assert.deepEqual(validateTypeShape({ ...baseType, faces: Array.from({ length: 1000 }, (_, i) => `f${i}`) }), []);
  assert.ok(validateTypeShape({ ...baseType, faces: Array.from({ length: 1001 }, (_, i) => `f${i}`) }).length > 0);

  // Execute ANKI_CARD_JS in JSDOM to verify [$]/[$$] and cloze-inside-LaTeX rendering (front & back).
  const dom = new JSDOM('<!doctype html><body><div class="card" id="anki-face"></div></body>');
  const texCalls: { tex: string; display: boolean }[] = [];
  let onResultCb: ((payload: { key: { answerHtml: string }; answer: unknown }) => void) | null = null;
  const fakeEtude = {
    $: (sel: string) => dom.window.document.querySelector(sel),
    tex: (tex: string, display: boolean) => {
      texCalls.push({ tex, display });
      return `<katex data-display="${display ? "1" : "0"}">${tex}</katex>`;
    },
    view: {
      html: '<span class="cloze">Outside</span> [$]x^2[/$] [$$]\\sum i[/$$] \\(\\frac{1}{<span class="cloze">[...]</span>}\\)',
    },
    onResult: (cb: (payload: { key: { answerHtml: string }; answer: unknown }) => void) => { onResultCb = cb; },
    getAnswer: () => {},
    setReady: () => {},
    submit: () => {},
  };
  const runCard = new Function("etude", "HAS_TYPE", "document", "window", "NodeFilter", "getComputedStyle", ANKI_CARD_JS);
  runCard(fakeEtude, false, dom.window.document, dom.window, dom.window.NodeFilter, dom.window.getComputedStyle.bind(dom.window));

  const faceEl = dom.window.document.querySelector("#anki-face")!;
  assert.ok(texCalls.some((c) => c.tex === "x^2" && !c.display), "inline [$]...[/$] rendered");
  assert.ok(texCalls.some((c) => c.tex === "\\sum i" && c.display), "display [$$]...[/$$] rendered");
  assert.ok(texCalls.some((c) => c.tex.includes("\\frac{1}{{\\text{ANKICLOZE")), "cloze inside LaTeX uses placeholder");
  assert.equal(faceEl.querySelectorAll("span.cloze").length, 2, "both outside and inside-math cloze spans restored");
  assert.equal(faceEl.querySelector("katex span.cloze")?.textContent, "[...]");
  assert.equal(faceEl.firstElementChild?.className, "cloze");
  assert.equal(faceEl.firstElementChild?.textContent, "Outside");

  // Trigger answer side: revealed cloze inside LaTeX also renders through etude.tex.
  texCalls.length = 0;
  onResultCb!({ key: { answerHtml: '\\(\\frac{1}{<span class="cloze">\\frac{a}{b}</span>}\\)' }, answer: null });
  assert.ok(texCalls.some((c) => c.tex === "\\frac{a}{b}" && !c.display), "revealed cloze LaTeX rendered");
  assert.ok(faceEl.querySelector("katex span.cloze katex"), "inner KaTeX sits inside .cloze span");
});

// ------------------------------------------------------------------ Bug 3

test("P1/P2 cross-deck undo scoping via API and leech tag cleanup on undo", async (t) => {
  const { e } = await fresh(t);
  e.upsertItem({ id: "a1", type: "basic", deck: "Deck A", fields: { front: "a", back: "A" } });
  e.upsertItem({ id: "b1", type: "basic", deck: "Deck B", fields: { front: "b", back: "B" } });
  const cardA = e.item("a1").cards[0].id;
  const app = createApp(e);
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  const rated = e.rate(cardA, 3);
  // Undoing while scoped to Deck B must NOT undo Deck A's review.
  const wrongDeck = await post("/api/study/undo", { deck: "Deck B" });
  assert.equal(wrongDeck.status, 200);
  assert.equal(await wrongDeck.json(), null);
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reviews")!.n, 1);

  // Mismatched expectedReviewId returns 409.
  const stale = await post("/api/study/undo", { expectedReviewId: rated.reviewId + 99 });
  assert.equal(stale.status, 409);
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reviews")!.n, 1);

  // Scoped to Deck A undoes Deck A's review.
  const rightDeck = await post("/api/study/undo", { deck: "Deck A" });
  assert.equal(rightDeck.status, 200);
  assert.deepEqual(await rightDeck.json(), { cardId: cardA, itemId: "a1" });
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reviews")!.n, 0);

  // Backwards compatibility: undo with no args still undoes latest review.
  e.rate(cardA, 3);
  const plain = await post("/api/study/undo", {});
  assert.equal(plain.status, 200);
  assert.deepEqual(await plain.json(), { cardId: cardA, itemId: "a1" });

  // Leech tag added by rate() is removed by undo() (along with suspension).
  e.updateDeck("Deck A", { config: { leechThreshold: 2, leechAction: "suspend" } });
  e.db.run("UPDATE cards SET state = 2, stability = 5, difficulty = 5, reps = 3, lapses = 1, last_review = ? WHERE id = ?", new Date(Date.now() - 86400_000).toISOString(), cardA);
  const leechRate = e.rate(cardA, 1);
  assert.ok(leechRate.leech);
  assert.ok(e.item("a1").tags.includes("leech"));
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM item_tags WHERE item_id = 'a1' AND tag = 'leech'")!.n, 1);
  assert.equal(e.db.get<{ suspended: number }>("SELECT suspended FROM cards WHERE id = ?", cardA)!.suspended, 1);

  e.undo();
  assert.equal(e.item("a1").tags.includes("leech"), false, "newly added leech tag removed on undo");
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM item_tags WHERE item_id = 'a1' AND tag = 'leech'")!.n, 0);
  assert.equal(e.db.get<{ suspended: number }>("SELECT suspended FROM cards WHERE id = ?", cardA)!.suspended, 0);

  // Pre-existing leech tag is preserved on undo.
  e.upsertItem({ id: "a1", type: "basic", deck: "Deck A", fields: { front: "a", back: "A" }, tags: ["leech"] });
  e.rate(cardA, 1);
  e.undo();
  assert.equal(e.item("a1").tags.includes("leech"), true, "pre-existing leech tag preserved on undo");
});

// ------------------------------------------------------------------ Bug 4

test("P1 search query handles escaped quotes/backslashes in deck names and caps paren nesting depth at 64", async (t) => {
  const { e } = await fresh(t);
  const quotedDeck = 'Quotes "2026" \\ Lab';
  e.upsertItem({ id: "q1", type: "basic", deck: quotedDeck, fields: { front: "hello", back: "world" } });
  e.upsertItem({ id: "q2", type: "basic", deck: "Other", fields: { front: "hello", back: "world" } });

  const qVal = quoteQueryValue(quotedDeck);
  assert.equal(qVal, '"Quotes \\"2026\\" \\\\ Lab"');
  assert.equal(e.search(`deck:${qVal}`).total, 1);
  assert.equal(e.search(`deck:${qVal}`).rows[0].itemId, "q1");
  assert.equal(e.search(`deck:${quote(quotedDeck)}`).total, 1);
  assert.deepEqual(searchWords(`deck:${quote(quotedDeck)} hello`), ["hello"]);
  assert.throws(() => compile('deck:"unclosed\\"'), QueryError);

  // Paren depth limit: 64 passes, 65 and 5000 throw QueryError (HTTP 400).
  assert.ok(compile("(".repeat(64) + "hello" + ")".repeat(64)).where);
  assert.throws(() => compile("(".repeat(65) + "hello" + ")".repeat(65)), QueryError);
  assert.throws(() => compile("(".repeat(5000) + "hello" + ")".repeat(5000)), QueryError);

  const app = createApp(e);
  const res = await app.request(`/api/items?q=${encodeURIComponent("(".repeat(65) + "hello" + ")".repeat(65))}`);
  assert.equal(res.status, 400);
});

// ------------------------------------------------------------------ Bug 5

test("P1 exportPack bundles custom deck skin and skinBundle media files when includeMedia is enabled", async (t) => {
  const { e } = await fresh(t);
  e.upsertItem({ id: "s1", type: "basic", deck: "Art", fields: { front: "q", back: "a" } });
  e.upsertItem({ id: "s2", type: "basic", deck: "Art::Gallery", fields: { front: "q2", back: "a2" } });
  const m1 = e.storeMedia("card.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]));
  const m2 = e.storeMedia("square.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 2]));
  const m3 = e.storeMedia("banner.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 3]));
  const ref = (url: string) => url.replace(/^\/media\//, "media:");
  e.updateDeck("Art", { skin: ref(m1.url) });
  e.updateDeck("Art::Gallery", { skinBundle: { card: ref(m1.url), square: ref(m2.url), banner: ref(m3.url) } });

  const packWithMedia = e.exportPack({ deck: "Art" });
  const keys = Object.keys(packWithMedia.mediaFiles ?? {});
  assert.equal(keys.length, 3, "all 3 skin/skinBundle media files exported");

  const packNoMedia = e.exportPack({ deck: "Art", includeMedia: false });
  assert.equal(packNoMedia.mediaFiles, undefined, "includeMedia: false omits skin media");

  const { e: target } = await fresh(t);
  target.importPack(packWithMedia);
  for (const k of keys) assert.equal(existsSync(join(target.mediaDir, "files", k)), true);
  assert.equal(target.deck("Art").config.skin, ref(m1.url));
  assert.deepEqual(target.deck("Art::Gallery").config.skinBundle, { card: ref(m1.url), square: ref(m2.url), banner: ref(m3.url) });
});

// ------------------------------------------------------------------ Bug 6

test("P1 perf: watchList uses pre-indexed title (1-2 SQL queries) and subtree deck read promotes at >= 4 configs", async (t) => {
  const { e } = await fresh(t);
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 5; j++) {
      e.upsertItem({ id: `w-${i}-${j}`, type: "basic", deck: `Course::Sub${i}`, fields: { front: `Title ${i}-${j}`, back: "ans" } });
    }
  }
  const gets = t.mock.method(e.db, "get");
  const alls = t.mock.method(e.db, "all");
  const list = e.watchList({ deck: "Course" });
  assert.equal(list.length, 100);
  assert.equal(list[0].title.startsWith("Title "), true);
  const watchQueries = gets.mock.callCount() + alls.mock.callCount();
  const typeReads = [...gets.mock.calls, ...alls.mock.calls].filter((c) => String(c.arguments[0]).includes("FROM types")).length;
  assert.ok(typeReads <= 1, `watchList ran ${typeReads} type lookups for 100 items (expected O(1) <= 1)`);
  assert.ok(watchQueries <= 12, `watchList ran ${watchQueries} queries for 100 items (expected O(1) <= 12)`);

  // Fallback when an item has an empty cached title still works cleanly.
  e.db.run("UPDATE items SET title = '' WHERE id = 'w-0-0'");
  const fallbackList = e.watchList({ deck: "Course" });
  assert.equal(fallbackList.find((x) => x.itemId === "w-0-0")?.title, "Title 0-0");

  // Subtree deck read promotes at >= 4 configs instead of running 40+ per-deck lookups.
  gets.mock.resetCalls();
  alls.mock.resetCalls();
  e.queue({ deck: "Course" });
  const queueDeckLookups = gets.mock.calls.filter((c) => String(c.arguments[0]).includes("FROM decks WHERE name = ?")).length;
  assert.ok(queueDeckLookups <= 5, `subtree queue() ran ${queueDeckLookups} individual deck lookups (expected <= 5)`);

  gets.mock.resetCalls();
  alls.mock.resetCalls();
  e.next({ deck: "Course" });
  const nextDeckLookups = gets.mock.calls.filter((c) => String(c.arguments[0]).includes("FROM decks WHERE name = ?")).length;
  assert.ok(nextDeckLookups <= 10, `subtree next() ran ${nextDeckLookups} individual deck lookups (expected <= 10)`);
});

// ------------------------------------------------------------------ Bug 7 & 8

test("P2 study-ahead honors noNew/limit/order, renameDeck refuses archived merge, whole-library layers settings safely", async (t) => {
  const { e } = await fresh(t);
  for (let i = 0; i < 4; i++) {
    e.upsertItem({ id: `r${i}`, type: "basic", deck: "Study", fields: { front: `q${i}`, back: "a" } });
  }
  e.upsertItem({ id: "n1", type: "basic", deck: "Study", fields: { front: "new", back: "a" } });
  const ids = [0, 1, 2, 3].map((i) => e.item(`r${i}`).cards[0].id);
  const day = 86400_000;
  // Make r0 soonest due (low stability -> low retrievability) and r3 later due (high stability -> high retrievability).
  e.db.run("UPDATE cards SET state = 2, stability = 1, difficulty = 5, reps = 2, last_review = ?, due = ? WHERE id = ?", new Date(Date.now() - 5 * day).toISOString(), new Date(Date.now() + 1 * day).toISOString(), ids[0]);
  e.db.run("UPDATE cards SET state = 2, stability = 10, difficulty = 5, reps = 2, last_review = ?, due = ? WHERE id = ?", new Date(Date.now() - 2 * day).toISOString(), new Date(Date.now() + 3 * day).toISOString(), ids[1]);
  e.db.run("UPDATE cards SET state = 2, stability = 20, difficulty = 5, reps = 2, last_review = ?, due = ? WHERE id = ?", new Date(Date.now() - 1 * day).toISOString(), new Date(Date.now() + 6 * day).toISOString(), ids[2]);
  e.db.run("UPDATE cards SET state = 2, stability = 100, difficulty = 5, reps = 2, last_review = ?, due = ? WHERE id = ?", new Date(Date.now() - 1 * day).toISOString(), new Date(Date.now() + 10 * day).toISOString(), ids[3]);

  const aheadFiltered = e.queue({ deck: "Study", ahead: true, noNew: true, limit: 2, order: "retrievability" });
  assert.equal(aheadFiltered.news.length, 0, "ahead respects noNew");
  assert.equal(aheadFiltered.reviews.length, 2, "ahead respects limit");
  assert.equal(aheadFiltered.reviews[0].id, ids[3], "ahead respects order: retrievability (highest first)");
  assert.equal(e.counts({ deck: "Study", ahead: true, noNew: true, limit: 2 }).review, 2);

  // renameDeck refuses merging an active deck into an archived clash (409).
  e.upsertItem({ id: "act", type: "basic", deck: "ActiveDeck", fields: { front: "a", back: "b" } });
  e.upsertItem({ id: "arc", type: "basic", deck: "ArchivedDeck", fields: { front: "c", back: "d" } });
  e.setDeckArchived("ArchivedDeck", true);
  assert.throws(
    () => e.renameDeck("ActiveDeck", "ArchivedDeck"),
    (err: unknown) => err instanceof EtudeError && err.status === 409 && /archived/i.test(err.message),
  );
  assert.equal(e.item("act").deck, "ActiveDeck", "active deck untouched after refused merge");
  assert.equal(e.deck("ArchivedDeck").archived, true);

  // Whole-library study layers defaultPreset() settings (newMix, reviewOrder) and preserves narrow-row safety for retrievability*.
  e.db.run("UPDATE cards SET due = ? WHERE id IN (?, ?)", new Date(Date.now() - 3600_000).toISOString(), ids[0], ids[3]);
  for (const reviewOrder of ["retrievability", "retrievability-desc"] as const) {
    e.updateSettings({ reviewOrder, newMix: "last" });
    const nextCard = e.next({});
    assert.ok(nextCard.card, `whole-library next() succeeds with reviewOrder=${reviewOrder}`);
    assert.equal(
      nextCard.card.cardId,
      reviewOrder === "retrievability-desc" ? ids[3] : ids[0],
      `whole-library honors reviewOrder=${reviewOrder}`,
    );
  }
  e.updateSettings({ reviewOrder: "due", newMix: "first" });
  const firstNew = e.next({});
  assert.equal(firstNew.card?.state, 0, "whole-library honors newMix=first from settings");
});

test("P1/P2 frontend helpers: course/2 & course/3 import detection, card-frame lastIndexOf </head>, touch target & guards", () => {
  const deckHelpersSrc = readFileSync(new URL("../web/src/pages/deck-helpers.tsx", import.meta.url), "utf8");
  assert.match(deckHelpersSrc, /isCourseImportPayload/);
  assert.match(deckHelpersSrc, /navigate\("\/courses"\)/);
  const courseSchemaSrc = readFileSync(new URL("../src/shared/courses-schema.ts", import.meta.url), "utf8");
  assert.match(courseSchemaSrc, /course\/2/);
  assert.match(courseSchemaSrc, /course\/3/);

  const cardFrameSrc = readFileSync(new URL("../web/src/components/card-frame.tsx", import.meta.url), "utf8");
  assert.match(cardFrameSrc, /lastIndexOf\("<\/head>"\)/);

  const textSectionSrc = readFileSync(new URL("../web/src/pages/deck/text-section.tsx", import.meta.url), "utf8");
  assert.match(textSectionSrc, /min-h-\[44px\] min-w-\[44px\]/);

  const embedSrc = readFileSync(new URL("../web/src/pages/embed.tsx", import.meta.url), "utf8");
  assert.match(embedSrc, /doneBefore\.current = 0/);
  assert.match(embedSrc, /setDone\(\[\]\)/);

  const bulkSrc = readFileSync(new URL("../web/src/pages/browse/use-bulk-actions.ts", import.meta.url), "utf8");
  assert.match(bulkSrc, /busyRef\.current/);
});
