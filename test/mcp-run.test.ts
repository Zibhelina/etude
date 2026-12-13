import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(import.meta.dirname, "../src/cli/main.ts");
const init = (protocolVersion = "2025-06-18") => ({ method: "initialize", params: { protocolVersion } });
const list = { method: "tools/list" };
const call = (args: object, name = "etude_run") => ({ method: "tools/call", params: { name, arguments: args } });
const step = (...argv: string[]) => ({ argv });
const decks = step("deck", "list");

function session(messages: object[], flags: string[] = [], profile = "") {
  const home = mkdtempSync(join(tmpdir(), "mcp-run-"));
  try {
    const proc = spawnSync(process.execPath, [cli, "mcp", ...flags], {
      input: messages.map((m, id) => JSON.stringify({ jsonrpc: "2.0", id, ...m })).join("\n") + "\n",
      env: { ...process.env, ETUDE_HOME: home, ETUDE_DB: join(home, "test.db"), ETUDE_MCP_PROFILE: profile },
      cwd: home, encoding: "utf8", timeout: 30_000,
    });
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(existsSync(join(home, "other.db")), false, "MCP must not open another collection");
    const lines = proc.stdout.trimEnd().split("\n");
    assert.equal(lines.length, messages.length, proc.stderr);
    return lines.map((line, id) => {
      const reply = JSON.parse(line);
      assert.equal(reply.id, id);
      assert.ok(reply.result, line);
      return reply.result;
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function checkCatalog(hello: { instructions: string }, catalog: { tools: Record<string, any>[] }) {
  const file = "src/cli/commands/mcp.ts";
  const source = readFileSync(join(import.meta.dirname, "..", file), "utf8");
  const at = (needle: string) => `${file}:${source.split(needle)[0].split("\n").length}`;
  assert.ok(Buffer.byteLength(JSON.stringify(catalog)) <= 17_500, `${at("const TOOLS")} shorten tools/list to 17500 bytes; move examples to help`);
  assert.ok(Buffer.byteLength(hello.instructions) <= 900, `${at("instructions: [")} move long instructions to help`);
  const names = new Set<string>();
  for (const { name, description, inputSchema } of catalog.tools) {
    const where = `${at(`name: "${name}"`)} ${name}`;
    assert.ok(!names.has(name), `${where}: use a unique name`);
    names.add(name);
    assert.ok(description.trim() && Buffer.byteLength(description) <= 200, `${where}: give a 1–200 byte description`);
    assert.equal(inputSchema.type, "object", `${where}: declare an object input`);
    assert.ok(inputSchema.properties && !Array.isArray(inputSchema.properties), `${where}: declare named properties`);
    for (const key of inputSchema.required ?? []) assert.ok(Object.hasOwn(inputSchema.properties, key), `${where}: declare ${key} or remove it from required`);
  }
  const batch = catalog.tools.find((t) => t.name === "etude_run")!.inputSchema.properties.batch;
  assert.equal(batch.minItems, 1);
  assert.equal(batch.maxItems, 8);
  assert.equal(batch.items.additionalProperties, false);
  assert.deepEqual(batch.items.required, ["argv"]);
  assert.equal(batch.items.properties.argv.items.type, "string");
}

test("slim lists only discovery and execution; JSON and plain text retain legacy content", () => {
  const [, catalog, created, paths, text, batch] = session([
    init("2025-11-25"), list, call({ title: "Draft" }, "notes_create"), call(step("note", "tree", "--paths")),
    call({ query: "note append" }, "etude_help"), call({ batch: [
      { ...step("etude", "note", "append", "Draft", "--md=-"), stdin: "Check $HOME; literal" },
      step("note", "read", "Draft"), decks,
    ] }),
  ], ["--slim"], "core");
  assert.deepEqual(catalog.tools.map((t: { name: string }) => t.name), ["etude_help", "etude_run"]);
  assert.ok(Buffer.byteLength(JSON.stringify(catalog)) < 1100, "src/cli/commands/mcp.ts:1 shorten slim discovery to under 1100 bytes");
  assert.equal(created.structuredContent.title, "Draft");
  assert.deepEqual(created.structuredContent, JSON.parse(created.content[0].text));
  assert.deepEqual(paths.structuredContent.result, JSON.parse(paths.content[0].text));
  assert.equal(paths.structuredContent.result[0].id, created.structuredContent.id);
  assert.match(text.content[0].text, /note append/);
  assert.ok(!("structuredContent" in text));
  assert.equal(batch.isError, false, batch.content[0].text);
  assert.equal(JSON.stringify(batch.structuredContent), batch.content[0].text);
  const results = batch.structuredContent.results;
  assert.equal(results.length, 3);
  assert.equal(results[0].ok, true);
  assert.match(results[1].result, /Check \$HOME; literal/);
  assert.deepEqual(results[2], { ok: true, result: [] });
});

test("full catalog budget and schemas; batch prevalidation, partial success and stop on error", () => {
  const create = step("deck", "create", "Kept");
  const invalid = [null, [], Array(9).fill(create), ...[null, {}, { batch: [decks] }, step(), step("etude"), { argv: [1] }, { ...decks, stdin: {} }].map((bad) => [create, bad])];
  const malformed = [...invalid.map((batch) => call({ batch })), call({ ...create, batch: [create] }), call({ batch: [create], stdin: "x" })];
  const [hello, catalog, ...replies] = session([init(), list, ...malformed, call(decks),
    call({ batch: [create, step("deck", "delete", "Kept"), step("deck", "create", "Skipped")] }), call(decks),
    call({ batch: [step("note", "new", "X", "--md", "--", "--db=other.db")] }),
  ]);
  checkCatalog(hello, catalog);
  for (const reply of replies.slice(0, malformed.length)) {
    assert.equal(reply.isError, true);
    assert.match(reply.content[0].text, /batch/);
  }
  const [before, failed, after, override] = replies.slice(-4);
  assert.match(override.structuredContent.results[0].error, /--db can't/);
  assert.deepEqual(before.structuredContent.result, []);
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent.results.length, 2);
  assert.equal(failed.structuredContent.results[0].result.created, true);
  assert.match(failed.structuredContent.results[1].error, /--yes/);
  assert.deepEqual(after.structuredContent.result.map((d: { name: string }) => d.name), ["Kept"]);
});

test("slim read-only batches enforce per-command restrictions, including parsed db and file flags", () => {
  const denied = [
    step("serve"), step("mcp"), step("agent", "ask", "Hello"), step("settings", "set", "ai.agents=[]"),
    step("deck", "list", "--db=other.db"), step("note", "new", "X", "--md", "--", "--db=other.db"),
    step("deck", "create", "Forbidden"), step("etudim", "render", "--out=page.html"), step("skill", "install"),
  ];
  const [, catalog, dry, ...rest] = session([init(), list,
    call({ batch: [step("deck", "create", "Preview", "--dry-run"), decks] }),
    ...denied.map((bad) => call({ batch: [decks, bad, decks] })), call({ title: "X" }, "notes_create"),
  ], ["--read-only"], "slim");
  assert.equal(catalog.tools.length, 2);
  assert.equal(dry.structuredContent.results[0].result.dryRun, true);
  assert.deepEqual(dry.structuredContent.results[1].result, []);
  for (const [i, bad] of denied.entries()) {
    const r = rest[i];
    assert.equal(r.isError, true, bad.argv.join(" "));
    assert.equal(r.structuredContent.results.length, 2);
    assert.match(r.structuredContent.results[1].error, /isn't available|Not allowed|--db can't|read-only/);
  }
  assert.equal(rest.at(-1).isError, true);
});

test("pre-2025-06-18 clients receive text-only results even for batches", () => {
  const [, single, batch] = session([init("2025-03-26"), call(decks), call({ batch: [decks] })]);
  assert.deepEqual(single, { content: [{ type: "text", text: "[]" }], isError: false });
  assert.ok(!("structuredContent" in batch));
  assert.deepEqual(JSON.parse(batch.content[0].text), { results: [{ ok: true, result: [] }] });
});
