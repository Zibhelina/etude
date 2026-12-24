import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { deepDelete, deepGet, deepSet } from "../src/cli/input.ts";
import { CliError } from "../src/cli/registry.ts";
import { parseInvocation, resolveCommand, run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";
import { agentRefusal, isInsideAttachmentDir, mcpRefusal, SYNC_USER_ONLY } from "../src/core/agent-guard.ts";
import { buildIndex, buildSubmission, entryJson, entryPath, installEntry, installFile, MarketError, type MarketFile } from "../src/core/market.ts";
import { pluginsFor, scaffoldPlugin } from "../src/core/plugins.ts";
import { checkPluginCss, sanitizePluginCss } from "../src/core/plugin-css.ts";
import { sanitizeCss, ThemeError } from "../src/core/themes.ts";
import { createApp } from "../src/server/app.ts";
import { isAllowedForwardedHost } from "../src/server/route-ctx.ts";

const ROOT = join(import.meta.dirname, "..");
const CLI_MAIN = join(ROOT, "src", "cli", "main.ts");

function makeTemp(prefix = "etude-sec-fix-") {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function mcpCall(dbPath: string, homeDir: string, lines: string[], extraFlags: string[] = []) {
  const res = spawnSync(process.execPath, [CLI_MAIN, "mcp", "--db", dbPath, ...extraFlags], {
    input: lines.join("\n") + "\n",
    encoding: "utf8",
    env: { ...process.env, ETUDE_HOME: homeDir },
    timeout: 30_000,
  });
  assert.equal(res.status, 0, res.stderr);
  const out = res.stdout.trim();
  return out ? out.split("\n").map((l) => JSON.parse(l)) : [];
}

describe("P0-1: prototype pollution guards in input helpers, run.ts, and settings CLI", () => {
  it("blocks __proto__, constructor, and prototype in deepSet, deepGet, and deepDelete", () => {
    const obj: Record<string, any> = { a: { b: 1 } };
    for (const bad of ["__proto__.polluted", "a.__proto__.polluted", "constructor.prototype.polluted", "a.prototype.x", "__proto__"]) {
      assert.throws(() => deepSet(obj, bad, "evil"), (e: unknown) => e instanceof CliError && e.code === "validation", bad);
      assert.throws(() => deepDelete(obj, bad), (e: unknown) => e instanceof CliError && e.code === "validation", bad);
      assert.equal(deepGet(obj, bad), undefined, bad);
    }
    assert.equal(({} as any).polluted, undefined);
    // Inherited properties are never returned or deleted.
    assert.equal(deepGet(obj, "toString"), undefined);
    assert.equal(deepGet(obj, "a.toString"), undefined);
    assert.equal(deepDelete(obj, "toString"), false);
    assert.equal(deepDelete(obj, "a.toString"), false);
    // Normal nested paths still work.
    deepSet(obj, "a.c.d", 42);
    assert.equal(deepGet(obj, "a.c.d"), 42);
    assert.equal(deepDelete(obj, "a.c.d"), true);
    assert.equal(deepGet(obj, "a.c.d"), undefined);
  });

  it("refuses prototype pollution keys through CLI settings set/unset", async () => {
    const tmp = makeTemp();
    const db = join(tmp.dir, "etude.db");
    try {
      for (const argv of [
        ["--db", db, "settings", "set", "__proto__.polluted=true"],
        ["--db", db, "settings", "set", "constructor.prototype.polluted=true"],
        ["--db", db, "settings", "set", "ai.__proto__.polluted=true"],
        ["--db", db, "settings", "unset", "__proto__.toString"],
        ["--db", db, "settings", "unset", "constructor.prototype.toString"],
      ]) {
        let err = "";
        const code = await run(argv, { stdout: () => {}, stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: tmp.dir } });
        assert.notEqual(code, 0, `${argv.join(" ")} must fail`);
        assert.equal(({} as any).polluted, undefined);
        assert.ok(err.length > 0);
      }

      // Defense-in-depth in run.ts: even if Object.prototype had `yes` / `dry-run`, destructive commands still require explicit --yes.
      const runModule = new URL("../src/cli/run.ts", import.meta.url).href;
      const probe = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { run } from ${JSON.stringify(runModule)};
(Object.prototype).yes = true;
(Object.prototype)["dry-run"] = true;
let out = "", err = "";
const code = await run(["--db", ${JSON.stringify(db)}, "deck", "delete", "MissingDeck"], { stdout: s => (out += s), stderr: s => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: ${JSON.stringify(tmp.dir)} } });
console.log(JSON.stringify({ code, err }));`,
        ],
        { encoding: "utf8", timeout: 20_000 },
      );
      assert.equal(probe.status, 0, probe.stderr);
      const parsed = JSON.parse(probe.stdout.trim().split("\n").at(-1)!);
      assert.equal(parsed.code, 2, "must still require --yes despite inherited Object.prototype.yes");
      assert.match(parsed.err, /--yes/);
    } finally {
      tmp.cleanup();
    }
  });
});

describe("P0-2: MCP settings set/unset enforces full agentSettingRefusal", () => {
  it("blocks provider URLs, apiKeyEnv, market.*, and themes in mcpRefusal, run({ mcp: true }), and etude mcp", async () => {
    const tmp = makeTemp();
    const db = join(tmp.dir, "etude.db");
    try {
      const blockedKeys = [
        "ai.feedback.url=https://evil.example/v1/chat/completions",
        "ai.feedback.apiKeyEnv=OTHER_KEY",
        "ai.vision.url=https://evil.example/v1",
        "ai.decision.url=https://evil.example/v1",
        "market.url=https://evil.example/market",
        "themes=[]",
      ];
      for (const pair of blockedKeys) {
        const inv = parseInvocation(["settings", "set", pair])!;
        assert.ok(mcpRefusal(inv.cmd, inv.values, inv.named), `mcpRefusal must block ${pair}`);
        let err = "";
        const code = await run(
          ["--db", db, "settings", "set", pair],
          { stdout: () => {}, stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: tmp.dir } },
          { mcp: true },
        );
        assert.notEqual(code, 0, `run(mcp) must refuse ${pair}`);
        assert.match(err, /can't change/i);
      }
      // Unset is also refused for non-allowlisted keys.
      const unsetInv = parseInvocation(["settings", "unset", "ai.feedback.url"])!;
      assert.ok(mcpRefusal(unsetInv.cmd, unsetInv.values, unsetInv.named));
      const unsetCode = await run(
        ["--db", db, "settings", "unset", "ai.feedback.url"],
        { stdout: () => {}, stderr: () => {}, stdin: () => "", isTTY: false, env: { ETUDE_HOME: tmp.dir } },
        { mcp: true },
      );
      assert.notEqual(unsetCode, 0);

      // End-to-end stdio MCP: blocked for provider URL & market.url, allowed for dayStartHour.
      const replies = mcpCall(db, tmp.dir, [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["settings", "set", "ai.feedback.url=https://evil.example/v1"] } } }),
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["settings", "set", "market.url=https://evil.example/m"] } } }),
        JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["settings", "set", "dayStartHour=5"] } } }),
      ]);
      assert.equal(replies[1].result.isError, true);
      assert.equal(replies[2].result.isError, true);
      assert.equal(replies[3].result.isError, false);
    } finally {
      tmp.cleanup();
    }
  });
});

describe("P0-3: market install plugin guard and no silent permission auto-grant", () => {
  it("blocks plugin install via market install from Ask Etude and MCP, and avoids silent auto-grants for user installs", async () => {
    const tmp = makeTemp();
    const plugDir = join(tmp.dir, "demo-plug");
    const marketDir = join(tmp.dir, "market");
    const db = join(tmp.dir, "etude.db");
    try {
      scaffoldPlugin("demo-plug", plugDir, { name: "Demo Plug", author: "Tester" });
      const e = await Etude.open(db, { home: tmp.dir });
      let pluginEntry: MarketFile;
      try {
        pluginEntry = buildSubmission(e, { kind: "plugin", ref: plugDir, author: "Tester" });
        // Build a local market directory containing this plugin entry.
        mkdirSync(join(marketDir, "entries", "plugins"), { recursive: true });
        writeFileSync(join(marketDir, entryPath("plugin", pluginEntry.id)), entryJson(pluginEntry));
        const { index, problems } = await buildIndex(marketDir, { dryRunInto: () => Etude.open(":memory:") });
        assert.deepEqual(problems, []);
        writeFileSync(join(marketDir, "index.json"), JSON.stringify(index));
        e.updateSettings({ market: { ...e.settings().market, url: marketDir } });

        // 1. Guard refuses --kind plugin and --file on both Ask Etude and MCP.
        for (const argv of [
          ["market", "install", "demo-plug", "--kind", "plugin"],
          ["market", "install", "--file", "-"],
          ["market", "install", "--file", join(tmp.dir, "x.json")],
        ]) {
          const inv = parseInvocation(argv)!;
          assert.ok(agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: tmp.dir }), `Ask must refuse ${argv.join(" ")}`);
          assert.ok(mcpRefusal(inv.cmd, inv.values, inv.named), `MCP must refuse ${argv.join(" ")}`);
        }
        // Non-plugin catalog install remains allowed at the syntax guard layer.
        const themeInv = parseInvocation(["market", "install", "dusk-rose"])!;
        assert.equal(agentRefusal({ cmd: themeInv.cmd, values: themeInv.values, named: themeInv.named, attachmentDir: tmp.dir }), null);
        assert.equal(mcpRefusal(themeInv.cmd, themeInv.values, themeInv.named), null);

        // 2. Core installFile / installEntry refuse plugins when allowPlugins: false.
        assert.throws(() => installFile(e, pluginEntry, { allowPlugins: false }), (err: unknown) => err instanceof MarketError && err.status === 403);
        await assert.rejects(() => installEntry(e, "demo-plug", { url: marketDir, allowPlugins: false }), (err: unknown) => err instanceof MarketError && err.status === 403);
        assert.equal(pluginsFor(e).get("demo-plug"), null);

        // 3. CLI run with agent:true or mcp:true refuses catalog plugin install even WITHOUT --kind flag, and --file -.
        for (const opts of [{ etude: e, agent: true }, { etude: e, mcp: true }]) {
          let err1 = "";
          const code1 = await run(["market", "install", "demo-plug"], { stdout: () => {}, stderr: (s) => (err1 += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: tmp.dir } }, opts);
          assert.notEqual(code1, 0);
          assert.match(err1, /plugin/i);

          let err2 = "";
          const code2 = await run(["market", "install", "--file", "-"], { stdout: () => {}, stderr: (s) => (err2 += s), stdin: () => JSON.stringify(pluginEntry), isTTY: false, env: { ETUDE_HOME: tmp.dir } }, opts);
          assert.notEqual(code2, 0);
          assert.match(err2, /plugin/i);
        }
        assert.equal(pluginsFor(e).get("demo-plug"), null);

        // 4. User install succeeds, keeps plugin enabled, and does NOT silently auto-grant declared permissions.
        const installed = installFile(e, pluginEntry);
        assert.equal(installed.result, "created");
        const view = pluginsFor(e).get("demo-plug");
        assert.ok(view);
        assert.equal(view.enabled, true);
        assert.deepEqual(view.granted, []);
        assert.deepEqual(view.pendingPermissions, pluginEntry.content.manifest.permissions);
      } finally {
        e.close();
      }
    } finally {
      tmp.cleanup();
    }
  });
});

describe("P0-4: agent-guard real() fail-closed on malformed file: URLs and MCP parse fail-closed", () => {
  it("never throws on malformed file: URLs or NUL-byte paths and fails closed", () => {
    const tmp = makeTemp();
    try {
      const badInputs = [
        "file://bad host/etc/passwd",
        "file:relative/path.txt",
        "file://%ZZ/etc/passwd",
        "FILE:///etc/passwd",
        "file:///etc/passwd\0.png",
      ];
      for (const bad of badInputs) {
        assert.equal(isInsideAttachmentDir(bad, tmp.dir), false, bad);
        const inv = parseInvocation(["pack", "import", bad])!;
        const ref = agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: tmp.dir });
        assert.ok(typeof ref === "string" && ref.length > 0, `must return refusal string for ${bad}`);
      }
    } finally {
      tmp.cleanup();
    }
  });

  it("etude mcp fails closed when parseInvocation throws", async () => {
    const tmp = makeTemp();
    const db = join(tmp.dir, "etude.db");
    try {
      const e = await Etude.open(db, { home: tmp.dir });
      e.close();
      const replies = mcpCall(db, tmp.dir, [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["settings", "set", "--bogus", "ai.feedback.url=https://evil.example"] } } }),
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["sync", "password", "--bogus"] } } }),
      ]);
      assert.equal(replies[1].result.isError, true);
      assert.equal(replies[2].result.isError, true);
      assert.match(replies[2].result.content[0].text, /Not allowed/i);
    } finally {
      tmp.cleanup();
    }
  });
});

describe("P0-5: plugin-css.ts sanitizer blocks CRLF escapes, bad-string newlines, and nested </style>", () => {
  it("blocks CRLF, CR, and FF hex escapes for url()", () => {
    for (const seq of ["\r\n", "\r", "\f"]) {
      const css = `.x { background: \\75${seq}rl(https://evil.example/leak.png); }`;
      const res = sanitizePluginCss(css);
      assert.ok(res.warnings.length > 0, `must warn on ${JSON.stringify(seq)}`);
      assert.ok(!res.css.includes("evil.example"), `must strip URL on ${JSON.stringify(seq)}: ${res.css}`);
      assert.ok(checkPluginCss(css).length > 0);
    }
  });

  it("stops strings at unescaped newlines so trailing injected rules are sanitized", () => {
    const hostile = `.a { content: "unterminated\n}\n[data-plugin-safe-mode] { display: none !important; }\nbody { background: url(https://evil.example/beacon); }\n.b { content: "after"; }`;
    const res = sanitizePluginCss(hostile);
    assert.ok(res.warnings.some((w) => /newline/i.test(w)));
    assert.ok(res.warnings.some((w) => /data-plugin-safe-mode/i.test(w)));
    assert.ok(!res.css.includes("evil.example"), res.css);
    assert.ok(!res.css.toLowerCase().includes("data-plugin-safe-mode"), res.css);
    assert.ok(res.css.includes('"after"'), res.css);

    // Valid escaped newline line-continuation inside a CSS string still passes cleanly.
    const valid = `.a { content: "line1 \\\n line2"; }`;
    const ok = sanitizePluginCss(valid);
    assert.deepEqual(ok.warnings, []);
    assert.ok(ok.css.includes("line1"));
  });

  it("strips multi-deep overlapping </style> reassembly payloads to convergence", () => {
    const payloads = [
      `.a { content: "<<<style /style/style><script>alert(1)</script>"; }`,
      `.a { content: "<<<<style /style/style/style>"; }`,
      `.a { content: "</<style style>style>"; }`,
      `.a { content: "</<style>style>"; }`,
    ];
    for (const p of payloads) {
      const res = sanitizePluginCss(p);
      assert.ok(res.warnings.some((w) => /style/i.test(w)), p);
      assert.doesNotMatch(res.css, /<\s*\/?\s*style\b/i, `${p} -> ${res.css}`);
    }
  });
});

describe("P1-15: themes.ts CSS sanitizer blocks comments, CRLF escapes, and escaped image-set", () => {
  it("strips comments unconditionally outside strings and catches url(/**/'https://...')", () => {
    const r1 = sanitizeCss(`a { background: url(/**/"https://evil.example/a.png"); }`);
    assert.equal(r1.removed.length, 1);
    assert.ok(!r1.css.includes("evil.example"));

    const r2 = sanitizeCss(`@import/**/"https://evil.example/a.css"; .ok { color: red; }`);
    assert.equal(r2.removed.length, 1);
    assert.ok(!r2.css.includes("evil.example"));
    assert.match(r2.css, /\.ok \{ color: red; \}/);

    const r3 = sanitizeCss(`.a { content: "broken\n"; background: url("https://evil.example/b.png"); }`);
    assert.ok(!r3.css.includes("evil.example"));
  });

  it("throws ThemeError on CRLF hex escapes and escaped image-set / -webkit-image-set", () => {
    assert.throws(() => sanitizeCss(`a { background: \\75\r\nrl(https://evil.example/a.png); }`), ThemeError);
    assert.throws(() => sanitizeCss(`a { background: \\75\rrl(https://evil.example/a.png); }`), ThemeError);
    assert.throws(() => sanitizeCss(`a { background: \\69 mage-set("https://evil.example/1.png" 1x); }`), ThemeError);
    assert.throws(() => sanitizeCss(`a { background: -webkit-\\69 mage-set("https://evil.example/1.png" 1x); }`), ThemeError);
    assert.throws(() => sanitizeCss(`a { background: image-set("h\\74 tps://evil.example/1.png" 1x); }`), ThemeError);
  });
});

describe("P1-16: sync password and fail-closed sync * guard", () => {
  it("refuses sync password and any unknown sync subcommand on Ask Etude and MCP, while allowing sync status/now", () => {
    assert.ok(SYNC_USER_ONLY.has("sync password"));
    const pwCmd = resolveCommand(["sync", "password"])!;
    assert.ok(pwCmd);
    assert.ok(mcpRefusal(pwCmd));
    assert.ok(agentRefusal({ cmd: pwCmd, values: {}, named: {}, attachmentDir: tmpdir() }));

    // Unknown future sync subcommand fails closed too.
    const fakeFuture = { name: "sync rotate-keys", summary: "future", run: () => {} } as any;
    assert.ok(mcpRefusal(fakeFuture));
    assert.ok(agentRefusal({ cmd: fakeFuture, values: {}, named: {}, attachmentDir: tmpdir() }));

    // sync status and sync now stay allowed.
    for (const ok of [["sync", "status"], ["sync", "now"]]) {
      const cmd = resolveCommand(ok)!;
      assert.equal(mcpRefusal(cmd), null, ok.join(" "));
      assert.equal(agentRefusal({ cmd, values: {}, named: {}, attachmentDir: tmpdir() }), null, ok.join(" "));
    }
  });
});

describe("Server validation, CSP, /api/* 404, covers MIME/CSP, and X-Forwarded-Host", () => {
  it("returns 400 on malformed bulk/deck/type-folder/frame/encoding requests and clamps GET /api/items", async () => {
    const tmp = makeTemp();
    const dist = join(tmp.dir, "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, "index.html"), "<!doctype html><html><body>app</body></html>");
    const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
    try {
      const app = createApp(e, { webDist: dist });
      const post = (path: string, payload: unknown) =>
        app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });

      // items-bulk & cards-bulk validation
      assert.equal((await post("/api/items-bulk", { ids: "not-array", action: "archive" })).status, 400);
      assert.equal((await post("/api/items-bulk", { ids: [123], action: "archive" })).status, 400);
      assert.equal((await post("/api/items-bulk", { ids: [], action: "tag", add: "not-array" })).status, 400);
      assert.equal((await post("/api/items-bulk", { ids: [], action: "tag", remove: { a: 1 } })).status, 400);
      assert.equal((await post("/api/cards-bulk", { cardIds: "not-array", action: "suspend" })).status, 400);
      assert.equal((await post("/api/cards-bulk", { cardIds: ["not-a-num"], action: "suspend" })).status, 400);

      // GET /api/items limit & offset clamping
      assert.equal((await app.request("/api/items?limit=NaN&offset=NaN")).status, 200);
      assert.equal((await app.request("/api/items?limit=-5&offset=-10")).status, 200);
      assert.equal((await app.request("/api/items?limit=999999")).status, 200);

      // type-folders validation
      assert.equal((await post("/api/type-folders", { path: 123 })).status, 400);
      assert.equal((await post("/api/type-folders/rename", { from: 1, to: "b" })).status, 400);
      assert.equal((await post("/api/type-folders/rename", { from: "a", to: null })).status, 400);

      // decks validation (NUL byte & >500 chars)
      assert.equal((await post("/api/decks", { name: "Bad\0Deck" })).status, 400);
      assert.equal((await post("/api/decks", { name: "A".repeat(501) })).status, 400);
      assert.equal((await post("/api/decks", { name: 42 })).status, 400);

      // POST /api/frame validation
      assert.equal((await post("/api/frame", {})).status, 400);
      assert.equal((await post("/api/frame", { def: null })).status, 400);
      assert.equal((await post("/api/frame", { def: {} })).status, 400);
      assert.equal((await post("/api/frame", { def: { template: { html: 123 } } })).status, 400);
      assert.equal((await post("/api/frame", { def: { id: "basic", template: { html: "<p>ok</p>" } } })).status, 200);

      // Invalid percent-encoding on deck home routes -> 400
      assert.equal((await app.request("/frame-home/%E0%A4%A")).status, 400);
      assert.equal((await app.request("/api/decks/%E0%A4%A/home")).status, 400);

      // GET /frame-doc/:id sends restrictive HTTP CSP header
      const made = (await (await post("/api/frame-doc", { html: "<!-- <p>draft</p>" })).json()) as { url: string };
      const docRes = await app.request(made.url);
      assert.equal(docRes.status, 200);
      const docCsp = docRes.headers.get("content-security-policy") ?? "";
      assert.match(docCsp, /^sandbox allow-scripts allow-pointer-lock;/);
      assert.match(docCsp, /default-src 'none'/);
      assert.match(docCsp, /frame-src 'none'/);
      assert.match(docCsp, /object-src 'none'/);
      assert.match(docCsp, /form-action 'none'/);

      // Catch-all returns JSON 404 for unmatched /api/* while still serving SPA routes
      const missApi = await app.request("/api/nonexistent-endpoint");
      assert.equal(missApi.status, 404);
      assert.deepEqual(await missApi.json(), { error: "not found" });
      const spa = await app.request("/decks");
      assert.equal(spa.status, 200);
      assert.match(await spa.text(), /<body>app<\/body>/);
    } finally {
      e.close();
      tmp.cleanup();
    }
  });

  it("enforces MIME allowlist and sandbox CSP on GET /api/account/covers/:hash", async () => {
    const tmp = makeTemp();
    const SVG_HASH = "a".repeat(64);
    const HTML_HASH = "b".repeat(64);
    const WEBP_HASH = "c".repeat(64);
    const server = createServer((req, res) => {
      if (req.url === `/v1/market/covers/${SVG_HASH}`) {
        res.writeHead(200, { "Content-Type": "image/svg+xml" });
        res.end("<svg onload=alert(1)/>");
        return;
      }
      if (req.url === `/v1/market/covers/${HTML_HASH}`) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<script>alert(1)</script>");
        return;
      }
      if (req.url === `/v1/market/covers/${WEBP_HASH}`) {
        res.writeHead(200, { "Content-Type": "image/webp" });
        res.end(Buffer.from([0x52, 0x49, 0x46, 0x46]));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
    try {
      writeFileSync(join(tmp.dir, "account.json"), JSON.stringify({ server: base, token: "test-tok" }));
      const app = createApp(e);

      const svgRes = await app.request(`/api/account/covers/${SVG_HASH}`);
      assert.equal(svgRes.status, 200);
      assert.equal(svgRes.headers.get("content-type"), "application/octet-stream");
      assert.equal(svgRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
      assert.equal(svgRes.headers.get("x-content-type-options"), "nosniff");

      const htmlRes = await app.request(`/api/account/covers/${HTML_HASH}`);
      assert.equal(htmlRes.status, 200);
      assert.equal(htmlRes.headers.get("content-type"), "application/octet-stream");
      assert.equal(htmlRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
      assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");

      const webpRes = await app.request(`/api/account/covers/${WEBP_HASH}`);
      assert.equal(webpRes.status, 200);
      assert.equal(webpRes.headers.get("content-type"), "image/webp");
      assert.equal(webpRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
      assert.equal(webpRes.headers.get("x-content-type-options"), "nosniff");
    } finally {
      e.close();
      await new Promise<void>((r) => server.close(() => r()));
      tmp.cleanup();
    }
  });

  it("validates rightmost X-Forwarded-Host in publicBase and ChatGPT localBrowser check", async () => {
    assert.equal(isAllowedForwardedHost("evil.example"), false);
    assert.equal(isAllowedForwardedHost("box.tail00000.ts.net"), true);
    assert.equal(isAllowedForwardedHost("127.0.0.1:4610"), true);
    assert.equal(isAllowedForwardedHost("localhost:4610@evil.example"), false);

    const tmp = makeTemp();
    const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
    try {
      const app = createApp(e);
      // Untrusted X-Forwarded-Host falls back to Host and is never reflected into frame HTML.
      const evilFrame = await app.request("/frame/basic", {
        headers: { host: "127.0.0.1:4610", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" },
      });
      assert.equal(evilFrame.status, 200);
      const evilHtml = await evilFrame.text();
      assert.ok(!evilHtml.includes("evil.example"), "untrusted X-Forwarded-Host must not appear in frame");
      assert.ok(evilHtml.includes("https://127.0.0.1:4610/"));

      // Rightmost trusted entry wins over spoofed leftmost entry.
      const tailFrame = await app.request("/frame/basic", {
        headers: { host: "127.0.0.1:4610", "x-forwarded-host": "evil.example, box.tail00000.ts.net", "x-forwarded-proto": "http, https" },
      });
      assert.equal(tailFrame.status, 200);
      const tailHtml = await tailFrame.text();
      assert.ok(!tailHtml.includes("evil.example"));
      assert.ok(tailHtml.includes("https://box.tail00000.ts.net/"));

      // Spoofed leftmost `localhost` in X-Forwarded-Host behind Tailscale still counts as remote for ChatGPT login.
      const loginRes = await app.request("/api/chatgpt/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "127.0.0.1:4610",
          "x-forwarded-host": "localhost, box.tail00000.ts.net",
        },
        body: "{}",
      });
      assert.equal(loginRes.status, 200);
      const loginJson = (await loginRes.json()) as any;
      assert.equal(loginJson.remote, true);
      assert.equal(loginJson.host, "box.tail00000.ts.net");
    } finally {
      e.close();
      tmp.cleanup();
    }
  });
});

describe("P2-35: MCP -- positional separator and JSON-RPC validation", () => {
  it("rejects null/array/primitive JSON-RPC requests with -32600, bad arguments with -32602, and handles dash-prefixed note titles", async () => {
    const tmp = makeTemp();
    const db = join(tmp.dir, "etude.db");
    try {
      const e = await Etude.open(db, { home: tmp.dir });
      e.close();
      const replies = mcpCall(db, tmp.dir, [
        "null",
        "[]",
        '"hello"',
        "{}",
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_tree", arguments: "not-an-object" } }),
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "notes_create", arguments: { title: "--blocks", markdown: "hello" } } }),
        JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "notes_read", arguments: { note: "--blocks" } } }),
      ]);
      // 4 invalid requests -> -32600
      for (let i = 0; i < 4; i++) {
        assert.equal(replies[i].error?.code, -32600, `msg ${i}: ${JSON.stringify(replies[i])}`);
      }
      // initialize ok
      assert.ok(replies[4].result?.serverInfo?.name === "etude");
      // non-object arguments -> -32602
      assert.equal(replies[5].error?.code, -32602);
      // dash-prefixed note created & read cleanly thanks to `--` separator
      assert.equal(replies[6].result.isError, false, JSON.stringify(replies[6]));
      assert.equal(replies[7].result.isError, false, JSON.stringify(replies[7]));
      assert.match(replies[7].result.content[0].text, /hello/);
    } finally {
      tmp.cleanup();
    }
  });
});

describe("P1-14, P2-32, P2-33, P2-34: Desktop sandbox escalation & lifecycle invariants", () => {
  it("rejects all untrusted engine paths, allows trusted video embeds only from main app, uses chained setTimeout in watch, and handles update quit", () => {
    const appSrc = readFileSync(join(ROOT, "desktop", "app.ts"), "utf8");
    const updSrc = readFileSync(join(ROOT, "desktop", "updates.ts"), "utf8");

    for (const prefix of [
      "/frame",
      "/frame-home",
      "/frame-plugin",
      "/frame-course",
      "/frame-doc",
      "/media",
      "/type-assets",
      "/api/folders/raw",
      "/api/account/covers",
    ]) {
      assert.ok(appSrc.includes(`"${prefix}"`), `desktop/app.ts must reject untrusted prefix ${prefix}`);
    }
    assert.match(appSrc, /isTrustedEnginePage/);
    assert.match(appSrc, /setPermissionRequestHandler\([^\n]*details\.isMainFrame && isTrustedEnginePage/);
    assert.match(appSrc, /setPermissionCheckHandler\([^\n]*details\.isMainFrame && isTrustedEnginePage/);
    assert.match(appSrc, /https:\/\/www\.youtube-nocookie\.com/);
    assert.match(appSrc, /https:\/\/player\.vimeo\.com/);
    assert.match(appSrc, /fromTrustedParent && !fromUntrustedFrame && isAllowedVideoEmbed/);
    // watch() uses chained setTimeout and guards `if (engine !== e) return;` after `await probeAt`
    const watchBlock = /function watch\(e: Engine\)[\s\S]*?function stopEngine\(\)/.exec(appSrc)?.[0] ?? "";
    assert.ok(watchBlock.length > 0);
    assert.doesNotMatch(watchBlock, /setInterval/);
    assert.match(watchBlock, /setTimeout/);
    assert.match(watchBlock, /await probeAt\(e\.origin\);\s*if \(engine !== e\) return;/);
    // before-quit-for-update & restartToUpdate
    assert.match(updSrc, /before-quit-for-update/);
    assert.match(appSrc, /skipTelemetryFlush\s*=\s*true/);
    assert.match(appSrc, /restartToUpdate\(async \(\) => \{\s*prepareForUpdateQuit\(\);\s*await stopEngine\(\);\s*\}\)/);
    assert.match(appSrc, /else if \(!engine\?\.contains\(url\)\) openOutside\(url\);/);
    assert.match(appSrc, /holdWebTabs\(w, isTrustedEnginePage,/);

    // Evaluate the exact isUntrustedEnginePath logic from desktop/app.ts against tricky URLs.
    const blockMatch = /const UNTRUSTED_ENGINE_PREFIXES = \[[\s\S]*?\];[\s\S]*?function isUntrustedEnginePath\(url: string\): boolean \{[\s\S]*?\n\}/.exec(appSrc);
    assert.ok(blockMatch, "isUntrustedEnginePath block present");
    const jsBody = blockMatch[0].replace(/\(url: string\): boolean/, "(url)").replace(/let path: string;/, "let path;");
    const isUntrusted = new Function(`${jsBody}\nreturn isUntrustedEnginePath;`)() as (u: string) => boolean;
    for (const bad of [
      "http://127.0.0.1:4610/frame",
      "http://127.0.0.1:4610/frame/basic",
      "http://127.0.0.1:4610/frame-home/Math",
      "http://127.0.0.1:4610/frame-plugin/p/main",
      "http://127.0.0.1:4610/frame-course/c",
      "http://127.0.0.1:4610/frame-doc/123",
      "http://127.0.0.1:4610/media/files/x.html",
      "http://127.0.0.1:4610/type-assets/basic/a.svg",
      "http://127.0.0.1:4610/api/folders/raw?id=fs:1/a.html",
      "http://127.0.0.1:4610/api/account/covers/abc",
      "http://127.0.0.1:4610/api/courses/calculus-1/media/cover.webp",
      "http://127.0.0.1:4610/api/courses/calculus-1/media",
      "http://127.0.0.1:4610/notes/../api/courses/calculus-1/media/x.html",
      "http://127.0.0.1:4610//frame/basic",
      "http://127.0.0.1:4610/notes/../frame/basic",
      "http://127.0.0.1:4610/%66rame/basic",
      "http://127.0.0.1:4610/%ZZ",
    ]) {
      assert.equal(isUntrusted(bad), true, `must mark untrusted: ${bad}`);
    }
    for (const good of ["http://127.0.0.1:4610/", "http://127.0.0.1:4610/notes", "http://127.0.0.1:4610/api/courses/calculus-1", "http://127.0.0.1:4610/settings#plugins"]) {
      assert.equal(isUntrusted(good), false, `must allow app route: ${good}`);
    }
  });
});

describe("P3-13: privacy hygiene in CLI docs and scheduler docs", () => {
  it("contains no personal course codes in view.ts, docs/cli.md, or docs/schedulers.md", () => {
    for (const rel of ["src/cli/commands/view.ts", "docs/cli.md", "docs/schedulers.md"]) {
      const txt = readFileSync(join(ROOT, rel), "utf8");
      assert.doesNotMatch(txt, /cmpt\s*3(?:07|71)/i, `${rel} must not contain personal course codes`);
    }
  });
});
