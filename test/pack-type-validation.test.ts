import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run } from "../src/cli/run.ts";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { installFile } from "../src/core/market.ts";
import { checkEntry, MarketError } from "../src/core/market-entry.ts";
import type { CardTypeDef } from "../src/core/model.ts";
import { validateType } from "../src/core/types.ts";
import { createApp } from "../src/server/app.ts";
import { cardFrame } from "../src/server/frame.ts";

const field = { name: "text", kind: "text" } as const;
const def: CardTypeDef = {
  id: "sample", name: "Sample", fields: [field], template: { html: "<p>Sample</p>" }, grader: { kind: "self" },
};
const item = { id: "one", type: def.id, deck: "Examples", fields: { text: "Original" } };
const entry = { etudeMarket: 1, id: "sample", name: "Sample", author: "Example" };
const invalid: [string, unknown][] = [
  ["template", { html: "", css: 17 }], ["template", null], ["template", []], ["template", 17], ["template", {}],
  ["template", { html: false }], ["template", { html: "", js: [] }],
  ["template", { html: "", css: null }], ["template", { html: "", js: false }],
  ["description", 17], ["prepare", 123], ["instructions", 42], ["prepare", null],
  ["id", 7], ["id", "Bad Id"], ["name", " "], ["name", 17],
  ["grader", null], ["grader", []], ["grader", { kind: "other" }], ["grader", { kind: "script" }],
  ["grader", { kind: "hybrid", code: [] }], ["grader", { kind: "self", code: 1 }],
  ["grader", { kind: "ai", vision: "yes" }], ["grader", { kind: "ai", instructions: 12 }],
  ["fields", [{ name: "score", kind: "number", default: "bad" }]],
  ["fields", [{ ...field, kind: "boolean", default: 0 }]], ["fields", [{ ...field, kind: "list", default: {} }]],
  ["fields", [{ ...field, default: false }]],
  ["fields", {}], ["fields", [null]], ["fields", [field, field]], ["fields", [{ ...field, kind: "other" }]],
  ["fields", [{ ...field, label: [] }]], ["fields", [{ ...field, description: false }]],
  ["fields", [{ ...field, language: 1 }]], ["fields", [{ ...field, editor: "other" }]],
  ["fields", [{ ...field, private: "false" }]], ["fields", [{ ...field, required: 1 }]],
  ["metrics", [null]], ["metrics", [{ key: "speed", label: 1 }]], ["metrics", [{ key: "speed", unit: {} }]],
  ["metrics", [{ key: "speed", digits: "2" }]], ["metrics", [{ key: "speed", digits: 101 }]],
  ["metrics", [{ key: "speed", digits: -1 }]], ["metrics", [{ key: "speed", digits: 1.5 }]],
  ["titleField", 1], ["fields", [{ ...field, name: 1 }]], ["fields", [[]]], ["demo", false],
  ["home", { html: "", js: [] }], ["home", { html: "", css: 7 }],
];

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-pack-types-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  e.importPack({ etude: "pack/1", types: [def], items: [item] });
  return { e, home };
}

async function rejectCli(e: Etude, group: string, body: string, source = "-") {
  let err = "", out = "";
  const code = await run([group, "import", source], {
    stdout: (s) => (out += s), stderr: (s) => (err += s), isTTY: false, env: {}, stdin: () => body,
  }, { etude: e });
  assert.equal(code, 4, body);
  assert.equal(out, "");
  const result = JSON.parse(err);
  assert.equal(result.code, "validation");
  return result.error;
}

test("invalid card types fail before pack writes and agree across engine, Market, HTTP and CLI", async (t) => {
  const { e } = await collection(t);
  const app = createApp(e);
  const snapshot = () => {
    const { exported: _time, ...pack } = e.exportPack();
    return { pack, types: e.listTypes(), presets: e.listPresets() };
  };
  const before = snapshot();
  const tx = t.mock.method(e.db, "tx");
  const dry = t.mock.method(e.db, "dryRunTx");
  for (const [key, value] of invalid) {
    const bad = { ...def, [key]: value };
    const pack = {
      etude: "pack/1", presets: [{ id: "extra" }], types: [{ ...def, id: "extra" }, bad],
      items: [{ ...item, fields: { text: "Changed" } }],
    };
    const body = JSON.stringify(pack);
    const calls = tx.mock.callCount();
    assert.throws(() => e.importPack(pack), { constructor: EtudeError, status: 400 }, body);
    assert.throws(() => e.importPack(pack, { dryRun: true }), { constructor: EtudeError, status: 400 }, body);
    assert.throws(() => e.saveType(bad), { constructor: EtudeError, status: 400 }, body);
    assert.equal(tx.mock.callCount(), calls, body);
    assert.equal(dry.mock.callCount(), 0, body);
    const errors = validateType(bad);
    assert.ok(errors.length, body);
    for (const kind of ["type", "deck"]) {
      assert.deepEqual(checkEntry({ ...entry, kind, content: pack }), [`type ${typeof bad.id === "string" ? bad.id : "?"}: ${errors.join("; ")}`]);
    }
    assert.throws(() => installFile(e, {
      ...entry, etudeMarket: 1, kind: "type", description: "", tags: [], version: "1", updated: "",
      content: { ...pack, etude: "pack/1" },
    }), { constructor: MarketError, status: 400 }, body);
    const headers = { "content-type": "application/json" };
    const res = await app.request("/api/import", { method: "POST", headers, body });
    assert.equal(res.status, 400, body);
    assert.equal(await rejectCli(e, "pack", body), (await res.json()).error);
    const typeBody = JSON.stringify(bad);
    const error = await rejectCli(e, "type", typeBody);
    if (key !== "id") { // The PUT route takes the id from the URL.
      const put = await app.request("/api/types/sample", { method: "PUT", headers, body: typeBody });
      assert.equal(put.status, 400, typeBody);
      assert.equal((await put.json()).error, error);
    }
    assert.deepEqual(snapshot(), before, body);
  }
  assert.match(cardFrame(e.type(def.id), "/"), /Sample/);
});

test("invalid scripts and assets roll back preceding type changes", async (t) => {
  const { e } = await collection(t);
  const original = e.typeWithAssets(def.id);
  for (const patch of [
    { prepare: "return {" }, { grader: { kind: "script", code: "return {" } },
    { template: { html: "", js: "if (" } }, { home: { html: "", js: "if (" } },
    { assets: { "file.txt": "!" } },
  ]) {
    const types = [{ ...def, name: "Changed", assets: { "file.txt": "YQ==" } }, { ...def, id: "extra", ...patch }];
    assert.throws(() => e.importPack({ etude: "pack/1", types }), { constructor: EtudeError, status: 400 });
    assert.deepEqual(e.typeWithAssets(def.id), original);
    assert.throws(() => e.type("extra"), { status: 404 });
  }
});

test("type directory imports reject malformed inline values before filling defaults", async (t) => {
  const { e, home } = await collection(t);
  for (const patch of [{ template: [] }, { template: { html: "", css: null } }, { grader: null }]) {
    const body = JSON.stringify({ ...def, ...patch });
    writeFileSync(join(home, "type.json"), body);
    await rejectCli(e, "type", body, home);
  }
  assert.equal(e.type(def.id).template.html, def.template.html);
});

test("valid optional metadata survives export, rendering and nested drill metrics", async (t) => {
  const { e } = await collection(t);
  const type = {
    ...def, scheduler: "drill", description: "Practice", instructions: "Be precise", prepare: "return { view: fields };",
    template: { html: "<p>Example</p>", css: "p { color: teal }", js: "await Promise.resolve();" },
    grader: { kind: "script", code: 'return { score: 1, details: { rows: [{ speed: "12.5" }], empty: null, word: "abc" } };' },
    metrics: [{ key: "rows.0.speed", label: "Speed", unit: "wpm", digits: 1 }, { key: "empty.speed" }, { key: "word.length" }, { key: "rows.constructor.length" }],
  };
  const content = { etude: "pack/1", types: [type], items: [item] };
  assert.deepEqual(checkEntry({ ...entry, kind: "type", content }), []);
  e.importPack(content);
  assert.deepEqual(e.exportPack().types, [type]);
  assert.match(cardFrame(e.type(def.id), "/"), /color: teal/);
  const card = e.next({ deck: item.deck }).card!;
  await e.submit(card.cardId, 1, "answer");
  assert.deepEqual(e.stats().practice[0].metrics.map((m) => [m.key, m.last]), [["rows.0.speed", 12.5], ["word.length", 3]]);
});

test("overflowing JSON defaults fail before type and pack writes on HTTP and CLI", async (t) => {
  const { e } = await collection(t);
  const before = e.type(def.id);
  const app = createApp(e);
  for (const [kind, value] of [["number", "1e400"], ["list", "[1,-1e400]"], ["json", '{"score":1e400}']]) {
    const type = JSON.stringify({ ...def, fields: [{ name: "score", kind, required: true, default: "overflow" }] }).replace('"overflow"', value);
    const pack = `{"etude":"pack/1","types":[${type}]}`;
    for (const dryRun of [true, false]) assert.throws(() => e.importPack(JSON.parse(pack), { dryRun }), /default/);
    for (const [group, url, body] of [["pack", "/api/import", pack], ["type", "/api/types/sample", type]]) {
      const res = await app.request(url, { method: group === "type" ? "PUT" : "POST", headers: { "content-type": "application/json" }, body });
      assert.equal(res.status, 400);
      assert.equal(await rejectCli(e, group, body), (await res.json()).error);
    }
    assert.deepEqual(e.type(def.id), before);
  }
  for (const value of [Infinity, -Infinity, NaN, "42", true, null, ""]) {
    assert.throws(() => e.saveType({ ...def, fields: [{ name: "score", kind: "number", default: value }] }), /default/);
  }
  const cycle: unknown[] = [];
  cycle.push(cycle);
  for (const value of [cycle, [undefined], [1n], Array(2), [new Date()], Object.assign(Array(1), { extra: 0 })]) {
    assert.match(validateType({ ...def, fields: [{ name: "data", kind: "list", default: value }] }).join(), /default/);
  }
  for (const kind of ["markdown", "text", "html", "code", "boolean"]) {
    assert.match(validateType({ ...def, fields: [{ name: "data", kind, default: 1 }] }).join(), /default/);
  }
  e.saveType({ ...def, fields: [{ name: "score", kind: "number", default: Number.MAX_VALUE }] });
  assert.equal(e.type(def.id).fields[0].default, Number.MAX_VALUE);
});
