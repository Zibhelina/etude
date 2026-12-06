import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { buildIndex, buildSubmission, entryJson, entryPath } from "../src/core/market.ts";
import { isMarketSort, sortMarket } from "../src/core/market-sort.ts";
import { run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";

const rows = [
  { name: "beta", updated: "2026-03-01", downloads: 5, likes: 9 },
  { name: "Alpha", updated: "2026-05-01", downloads: 40, likes: 1 },
  { name: "gamma", updated: "", downloads: 5, likes: 2 },
  { name: "delta", updated: "2026-01-01" },
];
const names = (list: typeof rows) => list.map((r) => r.name);

test("sortMarket: downloads, likes, newest and name, ties kept in the incoming order", () => {
  assert.deepEqual(names(sortMarket(rows, "popular", (r) => r)), ["Alpha", "beta", "gamma", "delta"]);
  assert.deepEqual(names(sortMarket(rows, "liked", (r) => r)), ["beta", "gamma", "Alpha", "delta"]);
  assert.deepEqual(names(sortMarket(rows, "new", (r) => r)), ["Alpha", "beta", "delta", "gamma"]);
  assert.deepEqual(names(sortMarket(rows, "name", (r) => r)), ["Alpha", "beta", "delta", "gamma"]);
  const flat = rows.map((r) => ({ name: r.name }));
  assert.deepEqual(sortMarket(flat, "popular", (r) => r), flat, "no counts: the curated order stays");
  assert.deepEqual(names(rows), ["beta", "Alpha", "gamma", "delta"], "the input isn't changed");
  assert.ok(isMarketSort("new") && !isMarketSort("random") && !isMarketSort(null));
});

test("market list --sort orders the CLI's list; a market without counts gives null counts", async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-sort-"));
  try {
    const src = await Etude.open(":memory:");
    src.saveTheme({ id: "sea", name: "Sea", scheme: "dark", vars: {} });
    src.saveTheme({ id: "amber", name: "Amber", scheme: "light", vars: {} });
    const files = [buildSubmission(src, { kind: "theme", ref: "sea", author: "ana" }), buildSubmission(src, { kind: "theme", ref: "amber", author: "ana" })];
    src.close();
    const root = join(dir, "market");
    mkdirSync(join(root, "entries", "themes"), { recursive: true });
    for (const f of files) writeFileSync(join(root, entryPath(f.kind, f.id)), entryJson(f));
    const { index } = await buildIndex(root, { dryRunInto: () => Etude.open(":memory:") });
    writeFileSync(join(root, "index.json"), JSON.stringify(index));

    const home = join(dir, "home");
    const cli = async (...args: string[]) => {
      let out = "";
      const code = await run(["--db", join(dir, "etude.db"), ...args], { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } });
      return { code, json: out ? JSON.parse(out) : null };
    };
    const byName = await cli("market", "list", "--url", root, "--sort", "name");
    assert.equal(byName.code, 0);
    assert.deepEqual(byName.json.map((x: any) => x.name), ["Amber", "Sea"]);
    assert.deepEqual(byName.json.map((x: any) => [x.downloads, x.likes]), [[null, null], [null, null]]);
    assert.notEqual((await cli("market", "list", "--url", root, "--sort", "random")).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
