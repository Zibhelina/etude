import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { isEmbedRoute } from "../src/server/routes-frames.ts";
import { stampScriptNonce } from "../web/src/lib/frame-nonce.ts";

test("app page has a strict CSP; card documents (saved and unsaved) are sandboxed", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-csp-"));
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => { e.close(); rmSync(dir, { recursive: true, force: true }); });
  const dist = join(dir, "dist");
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "index.html"), "<!doctype html><script src=\"/theme-boot.js\"></script>");
  writeFileSync(join(dist, "assets", "a.js"), "1");
  const app = createApp(e, { webDist: dist });

  const decksRes = await app.request("/decks");
  const csp = decksRes.headers.get("content-security-policy") ?? "";
  assert.match(csp, /script-src 'self'(;|$)/, "no inline or eval scripts on the app page");
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(decksRes.headers.get("x-frame-options"), "DENY");
  assert.equal((await app.request("/assets/a.js")).headers.get("content-security-policy"), null);
  assert.equal((await app.request("/assets/a.js")).headers.get("x-frame-options"), null);

  for (const appPath of [
    "/",
    "/settings",
    "/notes",
    "/index.html",
    "/embed/",
    "/embed/widget",
    "/embed/..%2fsettings",
    "//embed",
    "/%65mbed",
    "/embed/../settings",
  ]) {
    const res = await app.request(appPath);
    assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/, appPath);
    assert.equal(res.headers.get("x-frame-options"), "DENY", appPath);
  }
  assert.equal(isEmbedRoute("http://localhost/./embed"), false);
  assert.equal(isEmbedRoute("http://localhost/embed"), true);
  assert.equal(isEmbedRoute("http://localhost/embed?card=1&host=note"), true);
  for (const embedPath of ["/embed", "/embed?card=1&host=note"]) {
    const res = await app.request(embedPath);
    const embedCsp = res.headers.get("content-security-policy") ?? "";
    assert.match(embedCsp, /script-src 'self'(;|$)/, embedPath);
    assert.doesNotMatch(embedCsp, /frame-ancestors/, embedPath);
    assert.equal(res.headers.get("x-frame-options"), null, embedPath);
  }

  assert.equal((await app.request("/frame/basic")).headers.get("content-security-policy"), "sandbox allow-scripts");
  const made = await (await app.request("/api/frame-doc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ html: "<p>draft</p>" }) })).json();
  const doc = await app.request(made.url);
  const docCsp = doc.headers.get("content-security-policy") ?? "";
  assert.match(docCsp, /^sandbox allow-scripts\b/);
  assert.match(docCsp, /default-src 'none'/);
  assert.match(docCsp, /frame-src 'none'/);
  assert.match(docCsp, /object-src 'none'/);
  assert.match(docCsp, /form-action 'none'/);
  assert.equal(await doc.text(), "<p>draft</p>");
  assert.equal((await app.request("/frame-doc/nope")).status, 404);
});

test("app-build names the entry script the server hands out now, and notices a new build", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-build-"));
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => { e.close(); rmSync(dir, { recursive: true, force: true }); });
  const dist = join(dir, "dist");
  mkdirSync(join(dist, "assets"), { recursive: true });
  const page = (h: string) => `<!doctype html><script src="/theme-boot.js"></script><script type="module" crossorigin src="/assets/index-${h}.js"></script>`;
  writeFileSync(join(dist, "index.html"), page("AAA"));
  const app = createApp(e, { webDist: dist });
  const entry = async () => ((await (await app.request("/api/app-build")).json()) as { entry: string | null }).entry;
  assert.equal(await entry(), "/assets/index-AAA.js");
  // A rebuild writes a new index.html; the next look sees it (mtime changes, so bump it for a fast test).
  writeFileSync(join(dist, "index.html"), page("BBB"));
  const { utimesSync } = await import("node:fs");
  utimesSync(join(dist, "index.html"), new Date(), new Date(Date.now() + 5000));
  assert.equal(await entry(), "/assets/index-BBB.js");
  assert.equal((await app.request("/api/app-build")).headers.get("cache-control"), "no-store");
  assert.equal(((await (await createApp(e, { webDist: null }).request("/api/app-build")).json()) as any).entry, null);
});

test("stampScriptNonce adds the serverless page nonce to every script tag while skipping comments and script bodies", () => {
  const input = [
    "<!doctype html><html><head>",
    "<!-- <script>ignored()</script> -->",
    "<script>boot()</script>",
    '<script type="module" nonce="stale">const s = "<script>literal</script>";</script>',
    '</head><body><script src="https://example.com/lib.js"></script></body></html>',
  ].join("");
  const out = stampScriptNonce(input, "TEST_NONCE_123");
  assert.match(out, /<!-- <script>ignored\(\)<\/script> -->/);
  assert.match(out, /<script nonce="TEST_NONCE_123">boot\(\)<\/script>/);
  assert.match(out, /<script nonce="TEST_NONCE_123" type="module">const s = "<script>literal<\/script>";<\/script>/);
  assert.match(out, /<script nonce="TEST_NONCE_123" src="https:\/\/example\.com\/lib\.js"><\/script>/);
  assert.equal(stampScriptNonce(input, ""), input);
});
