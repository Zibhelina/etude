import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import type { Etude } from "../src/core/engine.ts";
import { DEFAULT_MARKET, fetchIndex } from "../src/core/market.ts";
import { marketRoutes } from "../src/server/routes-market.ts";

test("Market covers: only current versioned public covers can skip revalidation, and redraws bypass the asset cache", async (t) => {
  let generated = "v1";
  let reads = 0;
  const url = DEFAULT_MARKET.url;
  const cover = "covers/decks/sample.webp";
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input.startsWith("https://api.github.com/")) return new Response(null, { status: 404 });
    if (input === `${url}/index.json`) return Response.json({ etude: "market/1", generated, entries: [{ kind: "deck", id: "sample", cover }] });
    assert.equal(input, `${url}/${cover}`);
    reads++;
    return new Response(generated);
  });
  const app = new Hono();
  marketRoutes(app, { settings: () => ({}) } as unknown as Etude);
  const path = "/api/market/cover/deck/sample";
  const first = await app.request(`${path}?v=v1`);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, max-age=300");
  assert.equal(first.headers.get("vary"), "Authorization");
  assert.equal(first.headers.get("x-content-type-options"), "nosniff");
  assert.equal(first.headers.get("content-type"), "image/webp");
  assert.equal(await first.text(), "v1");
  const etag = first.headers.get("etag");
  assert.ok(etag);
  const headers = { "if-none-match": etag };
  const unchanged = await app.request(`${path}?v=v1`, { headers });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get("cache-control"), first.headers.get("cache-control"));
  assert.equal((await app.request(path)).headers.get("cache-control"), "no-cache");
  assert.equal((await app.request(`${path}?v=other`)).headers.get("cache-control"), "no-cache");
  assert.equal(reads, 1);

  generated = "v2";
  await fetchIndex(url, { refresh: true });
  const changed = await app.request(`${path}?v=v2`, { headers });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get("etag"), etag);
  assert.equal(await changed.text(), "v2");
  assert.equal(reads, 2);
});
