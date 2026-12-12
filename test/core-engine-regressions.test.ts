import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import katex from "katex";
import { marked } from "marked";
import { Etude, EtudeError, normDeck } from "../src/core/engine.ts";
import * as sched from "../src/core/scheduler.ts";
import { DEFAULT_PRESET } from "../src/core/model.ts";
import { compile, QueryError } from "../src/core/query.ts";
import { initSandbox, runScript } from "../src/core/sandbox.ts";
import { buildHomeSummary, HOME_MIN_DWELL_MS, recordHomeVisit, spreadBacklog } from "../src/core/home.ts";
import { activityFor } from "../src/core/activity.ts";
import { convertCollection } from "../src/core/anki/convert.ts";
import { readCollection, type AnkiCollection } from "../src/core/anki/collection.ts";
import { runFrameHtml } from "../src/core/run-frame.ts";
import { createWasmConnection } from "../src/core/sql-wasm.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { install as installSync } from "../src/core/sync/log.ts";
import math from "../runtime/mathexpr.js";
import { dockableField, promptOf, stickyPromptOf } from "../runtime/dock.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/anki/${name}`, import.meta.url));
const repoFile = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

async function openTemp(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-bh-core-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { e, dir };
}

describe("P0-7: ensureCards uses explicit existence check + plain INSERT", () => {
  it("inserts missing faces without OR IGNORE suppressing trigger behavior and keeps existing cards", async (t) => {
    const { e } = await openTemp(t);
    e.saveType({
      id: "twoface",
      name: "Two face",
      faces: ["f1", "f2"],
      fields: [{ name: "q", kind: "text" }],
      template: { html: "{{q}}" },
      grader: { kind: "self" },
    });
    e.upsertItem({ id: "item.1", type: "basic", deck: "Main", fields: { front: "q", back: "a" } });
    const beforeId = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'item.1'")!.id;
    // Switch from basic (1 face: main) -> twoface (2 faces: f1, f2): carryCards moves main -> f1, ensureCards inserts f2.
    e.upsertItem({ id: "item.1", type: "twoface", deck: "Main", fields: { q: "q" } });
    const rows = e.db.all<{ id: number; face: string }>("SELECT id, face FROM cards WHERE item_id = 'item.1' ORDER BY id");
    assert.deepEqual(rows.map((r) => r.face), ["f1", "f2"]);
    assert.equal(rows[0].id, beforeId);

    // Install a strict AFTER INSERT trigger that rejects a marker face; plain INSERT must surface the error rather than silently ignoring it.
    e.db.sql.exec(
      "CREATE TRIGGER test_block_bad_face AFTER INSERT ON cards WHEN NEW.face = 'blocked' BEGIN SELECT RAISE(ABORT, 'trigger-fired'); END;",
    );
    e.saveType({
      id: "blockedtype",
      name: "Blocked",
      faces: ["f1", "blocked"],
      fields: [{ name: "q", kind: "text" }],
      template: { html: "{{q}}" },
      grader: { kind: "self" },
    });
    assert.throws(
      () => e.upsertItem({ id: "item.2", type: "blockedtype", deck: "Main", fields: { q: "x" } }),
      /trigger-fired/,
    );
  });
});

describe("P1-1: capToDeadline never delays Again / short learning steps before exam", () => {
  it("keeps learning steps earlier than half-to-deadline even inside deadlineMargin", () => {
    const now = new Date("2026-10-10T10:00:00Z");
    const deadline = new Date("2026-10-10T12:00:00Z"); // 2 hours left
    const cfg = { ...DEFAULT_PRESET, deadline: deadline.toISOString(), deadlineMargin: 6 }; // latest = 06:00 <= now

    const again1m = new Date(now.getTime() + 60_000);
    const step10m = new Date(now.getTime() + 10 * 60_000);
    const farReview = new Date(now.getTime() + 3 * 86_400_000);

    assert.equal(sched.capToDeadline(again1m, now, cfg).toISOString(), again1m.toISOString());
    assert.equal(sched.capToDeadline(step10m, now, cfg).toISOString(), step10m.toISOString());
    // A far review is still pulled in to half of the remaining time (11:00).
    assert.equal(sched.capToDeadline(farReview, now, cfg).toISOString(), "2026-10-10T11:00:00.000Z");
  });

  it("still caps far reviews outside deadlineMargin while keeping short steps intact", () => {
    const now = new Date("2026-10-10T10:00:00Z");
    const deadline = new Date("2026-10-12T10:00:00Z"); // 48 hours left
    const cfg = { ...DEFAULT_PRESET, deadline: deadline.toISOString(), deadlineMargin: 6 }; // latest = 42h, half = 24h

    const step10m = new Date(now.getTime() + 10 * 60_000);
    const farReview = new Date(now.getTime() + 5 * 86_400_000);

    assert.equal(sched.capToDeadline(step10m, now, cfg).toISOString(), step10m.toISOString());
    assert.equal(sched.capToDeadline(farReview, now, cfg).toISOString(), "2026-10-11T10:00:00.000Z");
  });
});

describe("P1-2, P2-4 & P2-57: runtime.js expand(), renderMath() data-etude-tex, focusCard(), and dock.js", () => {
  function loadRuntimeFns(opts: { crossOrigin?: boolean; hasBeenActive?: boolean; hasFocus?: boolean } = {}) {
    const dom = new JSDOM("<!doctype html><html><head></head><body><div id='card'></div></body></html>");
    const fakeParent = opts.crossOrigin ? { postMessage() {} } : dom.window;
    const doc = dom.window.document;
    if (opts.hasFocus !== undefined) {
      Object.defineProperty(doc, "hasFocus", { value: () => opts.hasFocus, configurable: true });
    }
    const nav = opts.hasBeenActive !== undefined ? { userActivation: { hasBeenActive: opts.hasBeenActive } } : {};
    // Strip ESM imports/exports from runtime/runtime.js so it executes directly against node_modules marked/katex in tests.
    const src = repoFile("runtime/runtime.js")
      .replace(/^import .*$/gm, "")
      .replace(/import\.meta\.url/g, '"http://localhost/runtime/runtime.js"')
      .replace(/^export function /gm, "function ")
      .replace(/^export \{[\s\S]*?\};?\s*$/m, "");
    const wrapped = new Function(
      "marked",
      "katex",
      "math",
      "cardAudio",
      "markFrontAudio",
      "selectCardAudio",
      "installDock",
      "installStickyPrompt",
      "applyCardI18n",
      "window",
      "__parent",
      "document",
      "navigator",
      "getComputedStyle",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLImageElement",
      "HTMLMediaElement",
      `${src.replace("const parent = window.parent;", "const parent = __parent;")}\nreturn { expand, md, renderMath, focusCard };`,
    );
    const fns = wrapped(
      marked,
      katex,
      math,
      () => ({ install() {}, play() {}, stop() {} }),
      () => [],
      () => [],
      () => null,
      () => null,
      () => {},
      dom.window,
      fakeParent,
      doc,
      nav,
      dom.window.getComputedStyle.bind(dom.window),
      dom.window.HTMLElement,
      dom.window.HTMLInputElement,
      dom.window.HTMLTextAreaElement,
      dom.window.HTMLImageElement,
      dom.window.HTMLMediaElement,
    ) as {
      expand: (tpl: string, data: Record<string, unknown>) => string;
      md: (text: string, opts?: { inline?: boolean }) => string;
      renderMath: (src: string, display: boolean) => string;
      focusCard: (root: Element) => void;
    };
    return { ...fns, dom };
  }

  it("P1-2: expand() does not corrupt {{...}} syntax inside Markdown/code fields", () => {
    const { expand } = loadRuntimeFns();

    const html = expand("<div>{{md:front}}</div><p>{{mdi:sub}}</p><span>{{plain}}</span>", {
      front: "Use `{{plain}}` and `{{mdi:sub}}` in templates.",
      sub: "Literal {{plain}} stays",
      plain: "EXPANDED",
    });
    assert.ok(html.includes("<code>{{plain}}</code>"), `expected {{plain}} preserved in code: ${html}`);
    assert.ok(html.includes("<code>{{mdi:sub}}</code>"), `expected {{mdi:sub}} preserved in code: ${html}`);
    assert.ok(html.includes("Literal {{plain}} stays"), `expected {{plain}} preserved in mdi: ${html}`);
    assert.ok(html.includes("<span>EXPANDED</span>"), `expected top-level {{plain}} expanded: ${html}`);
  });

  it("P2-4: renderMath attaches data-etude-tex and dock.js preserves formulas and inline math inputs", () => {
    const { md } = loadRuntimeFns();

    const visible = (el: any) => {
      for (let e = el; e; e = e.parentElement) if (e.ownerDocument.defaultView.getComputedStyle(e).display === "none") return false;
      return true;
    };

    const rendered = md("Solve $x^2 = 9$ for x.");
    assert.ok(rendered.includes('data-etude-tex="x^2 = 9"'), `missing data-etude-tex: ${rendered}`);
    assert.ok(!rendered.includes("katex-mathml"), "keeps output: 'html' for cloze compatibility");

    const dom = new JSDOM(`<!doctype html><body><div id="card"><div class="prose">${rendered}</div><input></div></body>`);
    const root = dom.window.document.getElementById("card")!;
    assert.equal(promptOf(root, [], visible).question, "Solve x^2 = 9 for x.");
    assert.equal(stickyPromptOf(root, visible)?.question, "Solve x^2 = 9 for x.");

    // Inline math beside an input counts as words, so the phone dock keeps the input in place.
    const inlineDom = new JSDOM(
      `<!doctype html><body><div id="card"><p>${md("$f(x) =$", { inline: true })} <input id="ans"></p></div></body>`,
    );
    assert.equal(dockableField(inlineDom.window.document.getElementById("card")!, visible), null);

    // Cloze placeholder markers inside LaTeX must not leak into data-etude-tex attributes.
    const clozeMath = md("$$\\frac{{\\text{ETUDEBLANKAX}}}{2}$$");
    assert.ok(!/data-etude-tex="[^"]*ETUDEBLANK/.test(clozeMath), `cloze marker leaked into data-etude-tex: ${clozeMath}`);
  });

  it("P2-57: focusCard skips el.focus() in unfocused cross-origin iframe without user activation, and focuses once focused/activated", () => {
    const testFocus = (opts: { crossOrigin: boolean; hasBeenActive: boolean; hasFocus: boolean }) => {
      const { focusCard, dom } = loadRuntimeFns(opts);
      const root = dom.window.document.getElementById("card")!;
      root.innerHTML = `<input id="ans" data-autofocus>`;
      const input = root.querySelector("input") as any;
      let focused = 0;
      input.getClientRects = () => [{ width: 100, height: 20 }];
      input.focus = () => {
        focused++;
        Object.defineProperty(dom.window.document, "activeElement", { value: input, configurable: true });
      };
      focusCard(root);
      return focused;
    };

    assert.equal(testFocus({ crossOrigin: true, hasBeenActive: false, hasFocus: false }), 0, "must not call focus() without activation or document focus");
    assert.equal(testFocus({ crossOrigin: true, hasBeenActive: false, hasFocus: true }), 1, "must focus when host focused iframe");
    assert.equal(testFocus({ crossOrigin: true, hasBeenActive: true, hasFocus: false }), 1, "must focus after user activation");
    assert.equal(testFocus({ crossOrigin: false, hasBeenActive: false, hasFocus: false }), 1, "must focus in top-level frame");
  });
});

describe("P1-3, P2-6, P3-6: Anki importer fixes", () => {
  it("P1-3, P2-6: handles $$/$' in templates, card.left % 1000, new card due, and normalized/decoded media names", async () => {
    await initSandbox();
    const media = new Map<string, () => Buffer>([
      ["clip.mp3", () => Buffer.from("mp3")],
      ["my pic.png", () => Buffer.from("png")],
      ["my font.ttf", () => Buffer.from("ttf")],
    ]);
    const col: AnkiCollection = {
      created: 1_700_000_000,
      notetypes: [
        {
          id: 1,
          name: "Math $' Note $$",
          cloze: false,
          css: "@font-face { src: url('my%20font.ttf'); }",
          fields: [
            { name: "Front", ord: 0 },
            { name: "Back", ord: 1 },
          ],
          templates: [
            {
              name: "Card 1",
              ord: 0,
              qfmt: "<div>{{Front}} $$a + b$$ $' $&</div>",
              afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
            },
          ],
        },
      ],
      decks: [{ id: 1, name: "Study", configId: 1, description: "", filtered: false }],
      configs: [
        {
          id: 1,
          name: "Default",
          learnSteps: [1, 10],
          relearnSteps: [10],
          newPerDay: 20,
          reviewsPerDay: 200,
          maximumInterval: 36500,
          desiredRetention: 0.9,
          buryNew: false,
          buryReviews: false,
          fsrsWeights: [],
        },
      ],
      notes: [
        {
          id: 10,
          guid: "guid-new",
          notetypeId: 1,
          fields: ['<img src="my%20pic.png">[sound: clip.mp3 ]', "Answer"],
          tags: [],
        },
        {
          id: 11,
          guid: "guid-learn",
          notetypeId: 1,
          fields: ["Q2", "A2"],
          tags: [],
        },
      ],
      cards: [
        {
          id: 100,
          noteId: 10,
          deckId: 1,
          ord: 0,
          type: 0, // new card
          queue: 0,
          due: 42, // queue position, NOT a 1970 unix timestamp
          interval: 0,
          reps: 0,
          lapses: 0,
          left: 0,
          originalDue: 0,
          originalDeckId: 0,
          data: "",
        },
        {
          id: 101,
          noteId: 11,
          deckId: 1,
          ord: 0,
          type: 1, // learning card
          queue: 1,
          due: Math.floor(Date.now() / 1000) + 600,
          interval: 0,
          reps: 1,
          lapses: 0,
          left: 1001, // 1 step remaining today, 1 step total out of 2 steps => learningSteps = 1
          originalDue: 0,
          originalDeckId: 0,
          data: "",
        },
      ],
      reviews: [],
    };

    const plan = convertCollection(col, { scheduling: true, media });
    assert.equal(plan.types.length, 1);
    // Execute generated prepare script in QuickJS to verify $$/$' did not corrupt JS syntax or output.
    const out = runScript<{ view: { html: string } }>(plan.types[0].prepare!, {
      params: ["fields", "face"],
      args: { fields: plan.items[0].fields, face: "t0" },
      where: "anki-test/prepare",
    });
    assert.ok(out.view.html.includes("$$a + b$$ $' $&"), `template $ tokens corrupted: ${out.view.html}`);
    // Media URLs normalized and decoded without double-encoding or whitespace.
    assert.ok(out.view.html.includes('src="/media/anki/my%20pic.png"'), out.view.html);
    assert.ok(out.view.html.includes('src="/media/anki/clip.mp3"'), out.view.html);
    assert.ok(plan.types[0].template.css!.includes("url('/media/anki/my%20font.ttf')"), plan.types[0].template.css ?? "");

    // New card due is current time, not 1970.
    const newCard = plan.cards.find((c) => c.itemId === "anki-guid-new")!;
    assert.ok(new Date(newCard.due).getFullYear() >= 2025, `unexpected 1970 due: ${newCard.due}`);

    // Learning card left=1001 uses left % 1000 = 1 => 2 - 1 = 1 step completed.
    const learnCard = plan.cards.find((c) => c.itemId === "anki-guid-learn")!;
    assert.equal(learnCard.learningSteps, 1);
  });

  it("P2-6: importAnki offsets item ord past existing items", async (t) => {
    const { e } = await openTemp(t);
    for (let i = 1; i <= 5; i++) {
      e.upsertItem({ id: `pre.${i}`, type: "basic", deck: "Existing", fields: { front: `F${i}`, back: `B${i}` } }, { ord: i });
    }
    e.importAnki(fixture("sample.apkg"));
    const ankiOrds = e.db.all<{ ord: number }>("SELECT ord FROM items WHERE id LIKE 'anki-%' ORDER BY ord").map((r) => r.ord);
    assert.ok(ankiOrds.length > 0);
    assert.ok(ankiOrds[0] >= 6, `expected Anki ord >= 6, got ${ankiOrds[0]}`);
  });

  it("P3-6: readCollection cleans up temp directory when patching corrupt sqlite bytes fails", (t) => {
    const isolatedTmp = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-bh-p36-"));
    const prev = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    process.env.TMPDIR = isolatedTmp;
    process.env.TEMP = isolatedTmp;
    process.env.TMP = isolatedTmp;
    t.after(() => {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(isolatedTmp, { recursive: true, force: true });
    });
    assert.throws(() => readCollection(Buffer.from("this is not a sqlite database file")));
    const leaked = readdirSync(isolatedTmp).filter((f) => f.startsWith("etude-anki-"));
    assert.deepEqual(leaked, [], `leaked temp dirs: ${leaked.join(", ")}`);
  });
});

describe("P1-4, P1-5, P3-22: deck case-variant isolation, updateDeck merge, and deck name validation", () => {
  it("P1-4: ensureDeck reuses existing parent casing and operations do not bleed across case variants", async (t) => {
    const { e } = await openTemp(t);
    const parentId = e.ensureDeck("Alpha");
    e.ensureDeck("alpha::Beta");
    const decks = e.db.all<{ id: number; name: string }>("SELECT id, name FROM decks ORDER BY id");
    assert.deepEqual(decks.map((d) => d.name), ["Alpha", "Alpha::Beta"]);
    assert.equal(decks[0].id, parentId);

    // Seed pre-existing case-variant decks directly (as from a legacy DB or sync) to verify prefix isolation.
    e.db.run("INSERT INTO decks (name) VALUES ('Gamma'), ('Gamma::Sub'), ('gamma'), ('gamma::Other')");
    e.saveType({ id: "tscript", name: "Scripted", scheduler: "leitner", fields: [{ name: "q", kind: "text" }], template: { html: "{{q}}" }, grader: { kind: "self" } });
    const idOf = (name: string) => e.db.get<{ id: number }>("SELECT id FROM decks WHERE name = ?", name)!.id;
    const ts = new Date().toISOString();
    for (const [itemId, deckName, type] of [
      ["g1", "Gamma::Sub", "tscript"],
      ["g2", "gamma::Other", "tscript"],
    ]) {
      e.db.run("INSERT INTO items (id, type, deck_id, fields, created, updated) VALUES (?, ?, ?, '{\"q\":\"x\"}', ?, ?)", itemId, type, idOf(deckName), ts, ts);
      e.db.run("INSERT INTO cards (item_id, face, due) VALUES (?, 'main', ?)", itemId, ts);
    }

    assert.deepEqual(e.deckUsage("Gamma"), { items: 1, cards: 1 });
    assert.equal(e.typeSchedulers("Gamma")[0].cards, 1);

    const arch = e.setDeckArchived("Gamma", true, { subdecks: true });
    assert.deepEqual(arch.decks, ["Gamma", "Gamma::Sub"]);
    assert.equal(e.db.get<{ archived: number }>("SELECT archived FROM decks WHERE name = 'gamma::Other'")!.archived, 0);
    e.setDeckArchived("Gamma", false, { subdecks: true });

    e.renameDeck("Gamma", "Delta");
    assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'Delta::Sub'"));
    assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'gamma::Other'"));

    e.deleteDeck("Delta", { items: true });
    assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'Delta'"), undefined);
    assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'gamma::Other'"));
    assert.ok(e.db.get("SELECT 1 FROM items WHERE id = 'g2'"));

    // renameTag also uses case-sensitive prefix matching.
    e.upsertItem({ id: "t1", type: "basic", deck: "Alpha", tags: ["topic::a"], fields: { front: "a", back: "b" } });
    e.upsertItem({ id: "t2", type: "basic", deck: "Alpha", tags: ["Topic::b"], fields: { front: "c", back: "d" } });
    e.renameTag("topic", "subject");
    assert.deepEqual(e.item("t1").tags, ["subject::a"]);
    assert.deepEqual(e.item("t2").tags, ["Topic::b"]);
  });

  it("P1-5: updateDeck with colliding name merges into surviving deck and applies patch fields", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({ id: "s1", type: "basic", deck: "Source", fields: { front: "fs", back: "bs" } });
    e.upsertItem({ id: "d1", type: "basic", deck: "Target", fields: { front: "ft", back: "bt" } });
    e.updateDeck("Target", { description: "old target", instructions: "keep instructions" });

    const merged = e.updateDeck("Source", { name: "Target", description: "merged desc", icon: "emoji:⭐" });
    assert.equal(merged.name, "Target");
    assert.equal(merged.description, "merged desc");
    assert.equal(merged.instructions, "keep instructions");
    assert.equal(merged.icon, "emoji:⭐");
    assert.throws(() => e.deck("Source"), /unknown deck/);
    assert.equal(e.item("s1").deck, "Target");
    assert.equal(e.item("d1").deck, "Target");
  });

  it("P3-22: normDeck strips NUL and ensureDeck/renameDeck reject NUL bytes and >500 char names", async (t) => {
    const { e } = await openTemp(t);
    assert.equal(normDeck("Foo\u0000Bar"), "FooBar");
    assert.throws(() => e.ensureDeck("Bad\u0000Name"), (err: unknown) => err instanceof EtudeError);
    assert.throws(() => e.ensureDeck("A".repeat(501)), (err: unknown) => err instanceof EtudeError);
    e.ensureDeck("Valid");
    assert.throws(() => e.renameDeck("Valid", "Bad\u0000Target"), (err: unknown) => err instanceof EtudeError);
    assert.throws(() => e.renameDeck("Valid", "B".repeat(501)), (err: unknown) => err instanceof EtudeError);
  });
});

describe("P1-6 & P3-5: mathexpr.js equivalence, infinity, shifted domains, factorials, nested log subscripts", () => {
  it("handles canonical short-circuit, shifted domains, factorials, infinity, and nested braces in subscripts", () => {
    const same: [string, string][] = [
      ["\\sqrt{x-4}", "\\sqrt{x-4}"],
      ["\\sqrt{x-4}", "(x-4)^{1/2}"],
      ["\\ln(x-5)", "\\ln(x-5)"],
      ["\\ln(x-5)", "\\ln(2x-10) - \\ln(2)"],
      ["\\sqrt{x-1000}", "\\sqrt{x-1000}"],
      ["n!", "n!"],
      ["n!", "n*(n-1)!"],
      ["\\infty", "\\infty"],
      ["-\\infty", "-\\infty"],
      ["\\log_{\\frac{1}{2}}(x)", "-\\log_2(x)"],
      ["\\log_{\\frac{1}{2}}(8)", "-3"],
      ["\\log_e(x)", "\\ln(x)"],
      ["y = \\sqrt{x-1000}", "\\sqrt{x-1000} = y"],
    ];
    for (const [a, b] of same) assert.equal(math.equivalent(a, b).equal, true, `expected ${a} ~ ${b}`);

    const diff: [string, string][] = [
      ["\\infty", "-\\infty"],
      ["\\infty", "1"],
      ["--x", "-x"],
      ["\\sqrt{-1}", "\\sqrt{-2}"],
      ["\\sqrt{-1}", "\\sqrt{-1}"],
      ["\\sqrt{x-4}", "-\\sqrt{x-4}"],
      ["\\sqrt{x-4}", "\\sqrt{x-10}"],
      ["n!", "n^2"],
    ];
    for (const [a, b] of diff) assert.equal(math.equivalent(a, b).equal, false, `expected ${a} !~ ${b}`);

    // Nested braces in variable subscript parse cleanly.
    const subNode = math.parse("x_{a_{1}}");
    assert.equal(subNode.t, "var");
  });
});

describe("P1-7: computeStats streak is not capped by days window", () => {
  it("counts full current streak beyond a 7-day window while keeping bestStreak and heatmap scoped", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({ id: "s.1", type: "basic", deck: "Streak", fields: { front: "q", back: "a" } });
    const cardId = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 's.1'")!.id;
    const todayStart = e.dayStart();
    const dayAt = (offset: number) => {
      const d = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + offset, todayStart.getHours() + 2, 0, 0, 0);
      return d;
    };
    // 10 consecutive study days ending today.
    for (let i = -9; i <= 0; i++) e.rate(cardId, 3, { at: dayAt(i) });

    const s7 = e.stats({ deck: "Streak" }, 7);
    assert.equal(s7.streak, 10);
    assert.equal(s7.days.length, 7);
    assert.equal(s7.bestStreak, 7);
  });

  it("counts streak ending yesterday even when days=1", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({ id: "s.2", type: "basic", deck: "Yest", fields: { front: "q", back: "a" } });
    const cardId = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 's.2'")!.id;
    const todayStart = e.dayStart();
    for (let i = -4; i <= -1; i++) {
      const d = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + i, todayStart.getHours() + 2, 0, 0, 0);
      e.rate(cardId, 3, { at: d });
    }
    const s1 = e.stats({ deck: "Yest" }, 1);
    assert.equal(s1.streak, 4);
  });
});

describe("P2-1, P2-2, P2-3, P3-3: Home v2 summary & spreadBacklog fixes", () => {
  it("P2-1: jumpBackIn deck uses daily-limit-capped due count matching topDecks", async (t) => {
    const { e } = await openTemp(t);
    e.ensureDeck("Capped");
    e.updateDeck("Capped", { config: { newPerDay: 5, reviewsPerDay: 100 } });
    for (let i = 0; i < 20; i++) {
      e.upsertItem({ id: `c.${i}`, type: "basic", deck: "Capped", fields: { front: `Q${i}`, back: `A${i}` } });
    }
    const summary = buildHomeSummary(e);
    assert.equal(summary.today.topDecks[0].due, 5);
    const jbiDeck = summary.jumpBackIn.find((x) => x.kind === "deck" && x.name === "Capped");
    assert.ok(jbiDeck && jbiDeck.kind === "deck");
    assert.equal(jbiDeck.due, 5);
  });

  it("P2-2: todayRevByDeck counts reviews from subdecks whose cards are now buried/suspended", async (t) => {
    const { e } = await openTemp(t);
    e.ensureDeck("Root");
    e.updateDeck("Root", { config: { newPerDay: 2, reviewsPerDay: 100 } });
    e.upsertItem({ id: "b.1", type: "basic", deck: "Root::SubA", fields: { front: "1", back: "1" } });
    e.upsertItem({ id: "b.2", type: "basic", deck: "Root::SubB", fields: { front: "2", back: "2" } });
    e.upsertItem({ id: "b.3", type: "basic", deck: "Root::SubB", fields: { front: "3", back: "3" } });
    const c1 = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'b.1'")!.id;
    e.rate(c1, 3);
    e.setSuspended([c1], true); // Root::SubA now has 0 rows in cardAgg

    const summary = buildHomeSummary(e);
    // newPerDay=2, 1 new done today in Root::SubA => only 1 new left in Root::SubB.
    assert.equal(summary.today.dueNew, 1);
  });

  it("P2-3: local_home_visits promotes note #40 and chat #12 past LIMIT 32 / LIMIT 8", async (t) => {
    const { e } = await openTemp(t);
    const { agentFor } = await import("../src/core/agent.ts");
    const base = Date.parse("2026-11-01T10:00:00Z");

    const noteIds: string[] = [];
    for (let i = 0; i < 40; i++) {
      const n = e.notes.create({ title: `Note ${i}` });
      noteIds.push(n.id);
      const ts = new Date(base + i * 60_000).toISOString();
      e.db.run("UPDATE notes SET created = ?, updated = ? WHERE id = ?", ts, ts, n.id);
    }

    const agent = agentFor(e);
    const chatIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = agent.createConversation("custom:test");
      chatIds.push(c.id);
      const ts = new Date(base + i * 60_000).toISOString();
      e.db.run("UPDATE agent_conversations SET title = ?, created = ?, updated = ? WHERE id = ?", `Chat ${i}`, ts, ts, c.id);
      e.db.run("INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'user', ?, ?, 0)", c.id, JSON.stringify({ text: `Prompt ${i}` }), ts);
    }

    const visitAt = new Date(base + 100 * 60_000);
    // Visit the very oldest note (#0) and oldest chat (#0).
    recordHomeVisit(e, { kind: "page", id: noteIds[0], dwellMs: HOME_MIN_DWELL_MS, now: visitAt });
    recordHomeVisit(e, { kind: "chat", id: chatIds[0], dwellMs: HOME_MIN_DWELL_MS, now: visitAt });

    const summary = buildHomeSummary(e, { now: visitAt });
    assert.equal(summary.jumpBackIn.find((x) => x.kind === "page")?.id, noteIds[0]);
    assert.equal(summary.jumpBackIn.find((x) => x.kind === "chat")?.id, chatIds[0]);
  });

  it("P2-3: spreadBacklog filters out non-FSRS (script-scheduled) cards", async (t) => {
    const { e } = await openTemp(t);
    const now = new Date("2026-12-10T18:00:00Z");
    const overdue = new Date(now.getTime() - 4 * 86_400_000).toISOString();
    const lastRev = new Date(now.getTime() - 8 * 86_400_000).toISOString();

    e.ensureDeck("FsrsDeck");
    e.ensureDeck("LeitnerDeck");
    e.updateDeck("LeitnerDeck", { config: { scheduler: "leitner" } });
    for (let i = 0; i < 4; i++) {
      e.upsertItem({ id: `f.${i}`, type: "basic", deck: "FsrsDeck", fields: { front: `f${i}`, back: "a" } });
      e.upsertItem({ id: `l.${i}`, type: "basic", deck: "LeitnerDeck", fields: { front: `l${i}`, back: "a" } });
    }
    e.db.run("UPDATE cards SET state = 2, due = ?, stability = 5, difficulty = 5, reps = 3, last_review = ?", overdue, lastRev);

    const res = spreadBacklog(e, { days: 4, now });
    assert.equal(res.count, 4, "only the 4 FSRS cards should be spread");

    const leitnerDues = e.db.all<{ due: string }>("SELECT c.due FROM cards c JOIN items i ON i.id = c.item_id WHERE i.id LIKE 'l.%'").map((r) => r.due);
    assert.ok(leitnerDues.every((d) => d === overdue), "Leitner cards must keep their exact original due dates");
  });
});

describe("P2-5: search query parser fixes", () => {
  it("handles quoted 'or'/'OR', quoted colons, case-insensitive prop:DUE, bounded dates, and rated rating validation", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({ id: "q.1", type: "basic", deck: "My Deck", fields: { front: "Error: timeout on http://example.com or retry", back: "fix" } });
    e.upsertItem({ id: "q.2", type: "basic", deck: "My Deck", fields: { front: "plain card", back: "ok" } });

    assert.equal(e.search('"or"').total, 1);
    assert.equal(e.search('"OR"').total, 1);
    assert.equal(e.search('"Error: timeout"').total, 1);
    assert.equal(e.search('"http://example.com"').total, 1);
    // deck:"My Deck" and front:"Error: timeout" still work as key:value filters.
    assert.equal(e.search('deck:"My Deck"').total, 2);
    assert.equal(e.search('front:"Error: timeout"').total, 1);

    // Case-insensitive prop:DUE
    const compiledDue = compile("prop:DUE<=1");
    assert.ok(compiledDue.where.includes("c.due <="));

    // Overflowing days throw QueryError, never uncaught RangeError.
    assert.throws(() => compile("prop:due<=99999999999999999"), QueryError);
    assert.throws(() => compile("prop:due>=-99999999999999999"), QueryError);
    assert.throws(() => compile("rated:99999999999999999"), QueryError);

    // rated rating validation (integer 1..4 only)
    for (const ok of ["rated:7", "rated:7:1", "rated:7:2", "rated:7:3", "rated:7:4"]) {
      assert.ok(compile(ok).where.includes("reviews"));
    }
    for (const bad of ["rated:7:0", "rated:7:5", "rated:7:-1", "rated:7:1.5", "rated:7:abc", "rated:7:", "rated:7:1:2"]) {
      assert.throws(() => compile(bad), QueryError, bad);
    }
  });
});

describe("P2-7: std.parseNumber and numeric unit stripping", () => {
  it("parses leading zeros, unary minus before exponent, decimals, and scientific notation", async () => {
    await initSandbox();
    const evalNum = (s: string) => runScript<number | null>("const v = std.parseNumber(x); return Number.isNaN(v) ? null : v;", { params: ["x"], args: { x: s }, where: "test/parseNumber" });
    assert.equal(evalNum("05"), 5);
    assert.equal(evalNum("08"), 8);
    assert.equal(evalNum("00"), 0);
    assert.equal(evalNum("0.5"), 0.5);
    assert.equal(evalNum("1e-05"), 1e-5);
    assert.equal(evalNum("-2^2"), -4);
    assert.equal(evalNum("(-2)^2"), 4);
    assert.equal(evalNum("-10^3"), -1000);
    assert.equal(evalNum("2^-3"), 0.125);
    assert.equal(evalNum("2^3^2"), 512);
    assert.equal(evalNum("2**3"), 8);
    assert.equal(evalNum("1,5"), 1.5);
    assert.equal(evalNum("1/0"), null);
    assert.equal(evalNum("abc"), null);
  });

  it("strips explicit p.unit and exponent/symbol units in numeric grader", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({
      id: "num.units",
      type: "numeric",
      deck: "Phys",
      fields: {
        prompt: "Units",
        parts: [
          { label: "g", answer: 9.8, unit: "m/s^2" },
          { label: "area", answer: 25, unit: "cm^2" },
          { label: "temp", answer: 100, unit: "°C" },
          { label: "res", answer: 470, unit: "Ω" },
        ],
      },
    });
    const cid = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'num.units'")!.id;
    assert.equal((await e.grade(cid, 1, ["9.8 m/s^2", "25 cm^2", "100 °C", "470 Ω"])).grade.score, 1);
    assert.equal((await e.grade(cid, 1, ["9.8 m/s²", "25 cm²", "100°c", "470"])).grade.score, 1);

    e.upsertItem({ id: "num.neg", type: "numeric", deck: "Phys", fields: { prompt: "Power", answer: -4 } });
    const cidNeg = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'num.neg'")!.id;
    assert.equal((await e.grade(cidNeg, 1, ["-2^2"])).grade.score, 1);
    assert.equal((await e.grade(cidNeg, 1, ["(-2)^2"])).grade.score, 0);

    e.upsertItem({ id: "num.zero", type: "numeric", deck: "Phys", fields: { prompt: "Five", answer: 5 } });
    const cidZero = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'num.zero'")!.id;
    assert.equal((await e.grade(cidZero, 1, ["05"])).grade.score, 1);
    // "5e^2" must NOT strip "e^2" and falsely grade as 5.
    assert.equal((await e.grade(cidZero, 1, ["5e^2"])).grade.score, 0);
  });
});

describe("P2-8: Activity.summary returns exact days including today across calendar transitions", () => {
  it("always produces exact day count ending on today", async (t) => {
    const { e } = await openTemp(t);
    e.updateSettings({ dayStartHour: 2 });
    const a = activityFor(e);
    a.setPrefs({ on: true });
    // Spring-forward week in US/EU zones (March) and autumn fall-back (November)
    for (const dateStr of ["2026-03-10T12:00:00Z", "2026-03-31T12:00:00Z", "2026-11-03T12:00:00Z"]) {
      const at = new Date(dateStr);
      const s = a.summary(10, { at });
      assert.equal(s.days.length, 10, `expected 10 days for ${dateStr}`);
      assert.equal(s.days.at(-1)!.day, s.today, `today dropped for ${dateStr}`);
    }
  });
});

describe("P2-9: Etude.undo() replays card when newer remote review exists in synced collection", () => {
  it("replays remaining newer review instead of clobbering card with card_before", async (t) => {
    const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-bh-undo-"));
    const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
    const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
    t.after(() => {
      a.close();
      b.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const sa = syncFor(a), sb = syncFor(b);
    const pw = "test-sync-pass";
    sa.setup({ folder: join(dir, "shared") });
    sb.setup({ folder: join(dir, "shared") });
    await sa.unlock({ password: pw });
    await sb.unlock({ password: pw });

    a.upsertItem({ id: "u.1", type: "basic", deck: "Sync", fields: { front: "q", back: "a" } });
    await sa.now({ waitMedia: true });
    await sb.now({ waitMedia: true });

    const cardOf = (e: Etude) => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'u.1'")!.id;
    const t1 = new Date("2026-10-01T10:00:00.000Z");
    const t2 = new Date("2026-10-02T10:00:00.000Z");

    // Device A reviews at T1, syncs to B; Device B reviews SAME card at T2, syncs back to A.
    a.rate(cardOf(a), 3, { at: t1 });
    await sa.now({ waitMedia: true });
    await sb.now({ waitMedia: true });
    b.rate(cardOf(b), 3, { at: t2 });
    await sb.now({ waitMedia: true });
    await sa.now({ waitMedia: true });

    // Device A undoes its own T1 review while B's T2 review remains.
    const undone = a.undo();
    assert.equal(undone?.itemId, "u.1");

    const rowA = a.db.get<{ state: number; reps: number; last_review: string | null }>("SELECT state, reps, last_review FROM cards WHERE id = ?", cardOf(a))!;
    assert.equal(rowA.reps, 1, "B's review must remain reflected in reps");
    assert.ok(rowA.state >= 1, "card must not be reset to state 0");
    assert.equal(rowA.last_review, t2.toISOString());

    // After syncing, A and B converge to identical scheduling state.
    await sa.now({ waitMedia: true });
    await sb.now({ waitMedia: true });
    const rowB = b.db.get<{ state: number; reps: number; last_review: string | null }>("SELECT state, reps, last_review FROM cards WHERE id = ?", cardOf(b))!;
    assert.deepEqual(rowA, rowB);
  });
});

describe("P2-10: Etude.reschedule() script scheduler accuracy and sync_reset filtering", () => {
  it("computes real elapsed_days/scheduled_days and passes exact at + in-memory history", async (t) => {
    const { e } = await openTemp(t);
    e.saveScheduler({
      id: "trace",
      name: "Trace",
      ratings: true,
      schedule: `
        const log = Array.isArray(card.state?.log) ? card.state.log.slice() : [];
        log.push({ now: ctx.now, day0: ctx.day[0], histLen: ctx.history.length, doneToday: ctx.doneToday });
        return { due: ctx.day[3], state: { log } };
      `,
    });
    e.upsertItem({ id: "sc.1", type: "basic", deck: "Trace", fields: { front: "q", back: "a" } });
    e.updateDeck("Trace", { config: { scheduler: "trace" } });
    const cid = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'sc.1'")!.id;

    // Review 1 right on dayStart boundary (where at - 1ms would fall in the previous study day!).
    const d1 = e.dayStart(new Date("2026-08-10T12:00:00Z"));
    const d2 = new Date(d1.getTime() + 2 * 86_400_000);
    e.rate(cid, 3, { at: d1 });
    e.rate(cid, 3, { at: d2 });

    e.reschedule({ deck: "Trace" });
    const row = e.db.get<{ elapsed_days: number; scheduled_days: number; sched_state: string }>(
      "SELECT elapsed_days, scheduled_days, sched_state FROM cards WHERE id = ?",
      cid,
    )!;
    assert.ok(row.elapsed_days > 1.9 && row.elapsed_days < 2.1, `expected elapsed_days ~2, got ${row.elapsed_days}`);
    assert.ok(row.scheduled_days > 2.9 && row.scheduled_days < 3.1, `expected scheduled_days ~3, got ${row.scheduled_days}`);
    const state = JSON.parse(row.sched_state) as { log: { now: string; day0: string; histLen: number; doneToday: number }[] };
    assert.equal(state.log.length, 2);
    assert.equal(state.log[0].now, d1.toISOString());
    assert.equal(state.log[0].day0, d1.toISOString(), "day0 must match exact boundary review day, not previous day");
    assert.equal(state.log[0].histLen, 0);
    assert.equal(state.log[1].now, d2.toISOString());
    assert.equal(state.log[1].histLen, 1);
  });

  it("filters pre-reset reviews out of runScheduler in synced collections", async (t) => {
    const { e } = await openTemp(t);
    installSync(e.db);
    e.saveScheduler({
      id: "histcount",
      name: "History Count",
      ratings: true,
      schedule: "return { due: ctx.day[1], state: { histLen: ctx.history.length } };",
    });
    e.upsertItem({ id: "sr.1", type: "basic", deck: "Reset", fields: { front: "q", back: "a" } });
    e.updateDeck("Reset", { config: { scheduler: "histcount" } });
    const cid = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'sr.1'")!.id;

    e.rate(cid, 3, { at: new Date("2026-08-01T10:00:00Z") });
    e.resetCards([cid]);
    // Set sync_reset explicitly before our next review so it's deterministic.
    e.db.run("UPDATE cards SET sync_reset = ? WHERE id = ?", "2026-08-05T00:00:00.000Z", cid);
    e.rate(cid, 3, { at: new Date("2026-08-06T10:00:00Z") });

    const state = JSON.parse(e.db.get<{ sched_state: string }>("SELECT sched_state FROM cards WHERE id = ?", cid)!.sched_state);
    assert.equal(state.histLen, 0, "pre-reset review must not appear in ctx.history");
  });
});

describe("P2-11: run-frame.ts Pyodide worker boot retry & PyProxy cleanup", () => {
  it("resets ready on boot failure and destroys ns in finally on Python exception", async () => {
    const html = runFrameHtml("http://127.0.0.1:4610/");
    const m = /const sources = \{ js: (".*?"), python: (".*?") \};/s.exec(html);
    assert.ok(m, "expected worker sources in runFrameHtml");
    const pyWorkerSrc = JSON.parse(m[2]) as string;

    // Verify source contains retryable boot catch and finally cleanup.
    assert.match(pyWorkerSrc, /ready \?\?= boot\(\)\.catch\(/);
    assert.match(pyWorkerSrc, /finally\s*\{[\s\S]*ns\?\.destroy\?\.\(\)/);

    // Execute worker script with mocked Pyodide import and lifecycle.
    let bootCalls = 0;
    let nsDestroyed = 0;
    const messages: any[] = [];
    const fakePy = {
      setStdin() {},
      setStdout() {},
      setStderr() {},
      async loadPackagesFromImports() {},
      globals: {
        get() {
          return () => ({
            set() {},
            destroy() {
              nsDestroyed++;
            },
          });
        },
      },
      async runPythonAsync(code: string) {
        if (code.includes("eval_code_async")) throw new Error("ZeroDivisionError");
        return { toJs: () => [], destroy() {} };
      },
    };
    const patchedSrc = pyWorkerSrc.replace(
      /const \{ loadPyodide \} = await import\([^)]+\);/,
      `const loadPyodide = async () => { bootCalls++; if (bootCalls === 1) throw new Error("network down"); return fakePy; };`,
    );
    const ref: { handler: ((e: { data: { code: string } }) => Promise<void>) | null } = { handler: null };
    const runner = new Function("postMessage", "fakePy", "getBootCalls", "incBootCalls", "setHandler", `
      let bootCalls = 0;
      let onmessage = null;
      ${patchedSrc.replace("bootCalls++", "bootCalls = incBootCalls()")}
      setHandler(onmessage);
    `);
    runner(
      (msg: any) => messages.push(msg),
      fakePy,
      () => bootCalls,
      () => ++bootCalls,
      (fn: (e: { data: { code: string } }) => Promise<void>) => (ref.handler = fn),
    );
    assert.ok(ref.handler);

    // First run: boot fails, ready must reset.
    await ref.handler({ data: { code: "1 + 1" } });
    assert.equal(bootCalls, 1);
    assert.equal(messages.at(-1)?.ok, false);

    // Second run: boot retries & succeeds, then user code throws -> ns.destroy() MUST run in finally!
    await ref.handler({ data: { code: "1 / 0" } });
    assert.equal(bootCalls, 2, "boot must retry after initial failure");
    assert.equal(nsDestroyed, 1, "PyProxy ns must be destroyed even when runPythonAsync throws");
    assert.equal(messages.at(-1)?.ok, false);
  });
});

describe("P2-57 & P3-1: card script focus guard and $-safe template replacement", () => {
  it("P2-57: runtime.js, code/card.js, and math/card.js guard .focus() in unfocused cross-origin iframes", () => {
    for (const file of ["runtime/runtime.js", "types/code/card.js", "types/math/card.js"]) {
      const src = repoFile(file);
      assert.match(src, /navigator\.userActivation\s*&&\s*!navigator\.userActivation\.hasBeenActive\s*&&\s*!document\.hasFocus\(\)/, file);
    }
  });

  it("P3-1: typed, numeric, and math cards render $$/$&/$' answers literally without replace corruption", () => {
    const runTypedResult = (given: string, also: string[]) => {
      const dom = new JSDOM(`<!doctype html><body><div id="card"><div class="q">Q</div><input id="answer"><div class="ex-yours"></div><div class="ex-big"></div><div class="ex-also"></div></div></body>`);
      const root = dom.window.document.getElementById("card")!;
      let onRes: ((r: any) => void) | null = null;
      const etude = {
        root,
        answer: null,
        locale: "en",
        $: (s: string) => root.querySelector(s),
        $$: (s: string) => [...root.querySelectorAll(s)],
        escape: (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!),
        t: (_k: string, fb: string, p?: Record<string, string>) => fb.replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? ""),
        getAnswer() {},
        submit() {},
        onLocale() {},
        onResult(fn: (r: any) => void) { onRes = fn; },
      };
      new Function("etude", "document", repoFile("types/typed/card.js"))(etude, dom.window.document);
      onRes!({ grade: { score: 0 }, key: { answers: ["ok", ...also] }, answer: given });
      return { yours: root.querySelector(".ex-yours")!.textContent, also: root.querySelector(".ex-also")!.textContent };
    };
    const typed = runTypedResult("$$ $& $' $100", ["$$alt $'"]);
    assert.equal(typed.yours, "You wrote $$ $& $' $100");
    assert.equal(typed.also, "Also accepted: $$alt $'");

    // Numeric card also preserves $ tokens in "You wrote {answer}".
    const numDom = new JSDOM(`<!doctype html><body><div id="card"><div class="q">Q</div><div class="parts"></div></div></body>`);
    const numRoot = numDom.window.document.getElementById("card")!;
    let onNumRes: ((r: any) => void) | null = null;
    const numEtude = {
      root: numRoot,
      view: { parts: [{ label: "Price", unit: "USD" }] },
      answer: ["$$ $' $&"],
      $: (s: string) => numRoot.querySelector(s),
      $$: (s: string) => [...numRoot.querySelectorAll(s)],
      escape: (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!),
      mdInline: (s: string) => s,
      t: (_k: string, fb: string, p?: Record<string, string>) => fb.replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? ""),
      getAnswer() {},
      submit() {},
      onResult(fn: (r: any) => void) { onNumRes = fn; },
    };
    new Function("etude", "document", repoFile("types/numeric/card.js"))(numEtude, numDom.window.document);
    onNumRes!({ grade: { details: { parts: [{ correct: false }] } }, key: { parts: [{ answer: 10, unit: "USD" }] } });
    assert.equal(numRoot.querySelector(".ex-yours")!.textContent, "You wrote $$ $' $& USD");
  });
});

describe("P3-2, P3-3, P3-4: prereqs capitalized tags, DST-safe burying, and sql-wasm attachImage", () => {
  it("P3-2: capitalized Concept:: and Needs:: tags gate prerequisites properly", async (t) => {
    const { e } = await openTemp(t);
    e.upsertItem({ id: "p.1", type: "basic", deck: "Prereq", tags: ["Concept::alpha"], fields: { front: "a", back: "a" } });
    e.upsertItem({ id: "p.2", type: "basic", deck: "Prereq", tags: ["Concept::beta", "Needs::alpha"], fields: { front: "b", back: "b" } });
    e.updateDeck("Prereq", { config: { prerequisites: true, newPerDay: 100 } });

    assert.deepEqual(e.queue({ deck: "Prereq" }).news.map((c) => c.item_id), ["p.1"]);
    assert.equal(e.counts({ deck: "Prereq" }).locked, 1);
  });

  it("P3-3: setBuried and sibling burying use nextDayStart", async (t) => {
    const { e } = await openTemp(t);
    e.saveType({ id: "pair", name: "Pair", faces: ["a", "b"], fields: [{ name: "q", kind: "text" }], template: { html: "{{q}}" }, grader: { kind: "self" } });
    e.upsertItem({ id: "sib.1", type: "pair", deck: "Bury", fields: { q: "x" } });
    e.upsertItem({ id: "sib.2", type: "basic", deck: "Bury", fields: { front: "y", back: "z" } });
    const [a, b] = e.db.all<{ id: number }>("SELECT id FROM cards WHERE item_id = 'sib.1' ORDER BY face").map((r) => r.id);
    const solo = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'sib.2'")!.id;

    const at = new Date("2026-03-08T14:00:00Z");
    e.rate(a, 3, { at });
    assert.equal(e.db.get<{ buried_until: string }>("SELECT buried_until FROM cards WHERE id = ?", b)!.buried_until, e.nextDayStart(at).toISOString());

    e.setBuried([solo]);
    assert.equal(e.db.get<{ buried_until: string }>("SELECT buried_until FROM cards WHERE id = ?", solo)!.buried_until, e.nextDayStart().toISOString());
  });

  it("P3-4: sql-wasm attachImage handles WAL header bytes and detaches on deserialize failure", async () => {
    const src = await createWasmConnection();
    const dst = await createWasmConnection();
    try {
      src.exec("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)");
      src.prepare("INSERT INTO kv VALUES (?, ?)").run("hello", "world");
      const walBytes = src.serialize!().slice();
      // Mark header bytes 18-19 as WAL (2).
      walBytes[18] = 2;
      walBytes[19] = 2;

      // First try attaching corrupt/truncated bytes (triggers deserialize error) -> must detach cleanly.
      assert.throws(() => dst.attachImage!("ext", new Uint8Array([1, 2, 3, 4])));

      // Reusing the SAME schema name 'ext' with valid WAL-marked bytes must now succeed!
      dst.attachImage!("ext", walBytes);
      const row = dst.prepare("SELECT v FROM ext.kv WHERE k = ?").get("hello") as { v: string };
      assert.equal(row.v, "world");
    } finally {
      src.close();
      dst.close();
    }
  });
});
