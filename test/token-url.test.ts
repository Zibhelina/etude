// A server token given in the address (?token=…, as the desktop app and `etude serve --token` hand it
// out) is kept by the app and taken out of the address; no page or frame sends a Referer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

test("every response says Referrer-Policy: no-referrer: pages, frames, the API, errors and refusals", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-referrer-"));
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => { e.close(); rmSync(dir, { recursive: true, force: true }); });
  const dist = join(dir, "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>app</title>");
  const open = createApp(e, { webDist: dist });
  const guarded = createApp(e, { webDist: dist, token: "s3cret" });
  const cases: [ReturnType<typeof createApp>, string, number][] = [
    [open, "/study?deck=x&token=s3cret", 200],
    [open, "/frame/basic", 200],
    [open, "/api/decks", 200],
    [open, "/api/items/nope", 404],
    [guarded, "/api/decks", 401],
  ];
  for (const [app, path, status] of cases) {
    const r = await app.request(path);
    assert.equal(r.status, status, path);
    assert.equal(r.headers.get("referrer-policy"), "no-referrer", path);
  }
});

type Win = { search: string; storage: Map<string, string>; failSet?: boolean };

/** Loads web/src/lib/transport.ts as a page with this address and storage would, and reports what it did. */
async function loadTransport(name: string, w: Win) {
  const replaced: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = ["location", "history", "localStorage"].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
  const mockLoc = { search: w.search, pathname: "/study", hash: "#top", href: `http://127.0.0.1:4610/study${w.search}#top`, origin: "http://127.0.0.1:4610" };
  Object.defineProperty(g, "location", { configurable: true, value: mockLoc });
  Object.defineProperty(g, "history", { configurable: true, value: { state: { n: 1 }, replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url) } });
  Object.defineProperty(g, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => w.storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (w.failSet) throw new Error("storage is off");
        w.storage.set(k, v);
      },
    },
  });
  try {
    const mod = await import(`../web/src/lib/transport.ts?${name}`);
    const withApiToken = (url: string): string => {
      const prev = Object.getOwnPropertyDescriptor(g, "location");
      Object.defineProperty(g, "location", { configurable: true, value: mockLoc });
      try {
        return mod.withApiToken(url);
      } finally {
        prev ? Object.defineProperty(g, "location", prev) : delete g.location;
      }
    };
    return { token: mod.apiToken() as string | null, replaced, withApiToken };
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(g, k, d) : delete g[k];
  }
}

test("the app keeps a ?token= from the address and takes it out, leaving the rest of the address", async () => {
  const storage = new Map<string, string>();
  const first = await loadTransport("first", { search: "?deck=Physics&token=s3cret", storage });
  assert.equal(first.token, "s3cret");
  assert.equal(storage.get("etude.token"), "s3cret");
  assert.deepEqual(first.replaced, ["/study?deck=Physics#top"]);

  const only = await loadTransport("only", { search: "?token=n3w", storage });
  assert.deepEqual(only.replaced, ["/study#top"]);

  // Later visits read the stored token and leave the address alone.
  const later = await loadTransport("later", { search: "?deck=Physics", storage });
  assert.equal(later.token, "n3w");
  assert.deepEqual(later.replaced, []);

  // Without storage the token still works for this page, and stays in the address so a reload keeps it.
  const blocked = await loadTransport("blocked", { search: "?token=s3cret", storage: new Map(), failSet: true });
  assert.equal(blocked.token, "s3cret");
  assert.deepEqual(blocked.replaced, []);
});

test("withApiToken appends ?token= to same-origin /api/ URLs only, and lets /api/folders/raw load", async (t) => {
  const authed = await loadTransport("with-token", { search: "?token=s3cret+1", storage: new Map() });
  assert.equal(
    authed.withApiToken("/api/folders/raw?id=fs%3Aabc%2Fnotes%20here%2Fdoc.pdf"),
    "/api/folders/raw?id=fs%3Aabc%2Fnotes%20here%2Fdoc.pdf&token=s3cret%201",
  );
  assert.equal(authed.withApiToken("/api/export"), "/api/export?token=s3cret%201");
  assert.equal(authed.withApiToken("/api/folders/raw?id=x#page=2"), "/api/folders/raw?id=x&token=s3cret%201#page=2");
  assert.equal(authed.withApiToken("/api/folders/raw?id=x&token=keep"), "/api/folders/raw?id=x&token=keep");
  assert.equal(authed.withApiToken("/media/files/sample.pdf"), "/media/files/sample.pdf");
  assert.equal(authed.withApiToken("https://evil.example/api/steal"), "https://evil.example/api/steal");
  assert.equal(authed.withApiToken("blob:http://127.0.0.1:4610/abc"), "blob:http://127.0.0.1:4610/abc");

  const open = await loadTransport("no-token", { search: "", storage: new Map() });
  assert.equal(open.withApiToken("/api/folders/raw?id=x"), "/api/folders/raw?id=x");

  // End-to-end against a token-guarded server serving a local folder PDF.
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-folder-token-"));
  const folder = join(dir, "docs");
  mkdirSync(folder, { recursive: true });
  const pdfBytes = Buffer.from("%PDF-1.4\n%%EOF\n");
  writeFileSync(join(folder, "sample.pdf"), pdfBytes);
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => { e.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApp(e, { token: "s3cret 1" });
  const opened = await app.request("/api/folders", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer s3cret 1" },
    body: JSON.stringify({ path: folder }),
  });
  assert.equal(opened.status, 200);
  const { id: fid } = (await opened.json()) as { id: string };
  const noteId = `fs:${fid}/sample.pdf`;
  const noteRes = await app.request(`/api/notes/${encodeURIComponent(noteId)}`, {
    headers: { authorization: "Bearer s3cret 1" },
  });
  assert.equal(noteRes.status, 200);
  const note = (await noteRes.json()) as { src: string };
  assert.equal((await app.request(note.src)).status, 401);
  const rawRes = await app.request(authed.withApiToken(note.src));
  assert.equal(rawRes.status, 200);
  assert.deepEqual(Buffer.from(await rawRes.arrayBuffer()), pdfBytes);
});
