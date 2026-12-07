import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { buildFeedback, marketDeckFor, sendFeedback } from "../src/core/feedback.ts";

const home = () => mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-feedback-"));

async function collection() {
  const dir = home();
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.db.setSetting("market", { installed: { "hanzi-daoshi": { kind: "deck", name: "Hanzi Daoshi", version: "1.0.0", updated: "2026-12-01", at: "2026-12-01", ids: ["Hanzi Daoshi"] } } });
  e.upsertItem({ id: "hsk1-xiexie", type: "basic", deck: "Hanzi Daoshi::HSK 1", fields: { front: "<b>谢谢</b>", back: "thanks a lot" } });
  e.upsertItem({ id: "mine-1", type: "basic", deck: "My Spanish", fields: { front: "secret word", back: "palabra" } });
  const card = (item: string) => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", item)!.id;
  return { e, market: card("hsk1-xiexie"), mine: card("mine-1") };
}

test("feedback: a Market card sends its deck, version, item and plain fields; own decks send nothing of theirs", async () => {
  const { e, market, mine } = await collection();
  assert.deepEqual(marketDeckFor(e, "Hanzi Daoshi::HSK 1"), { slug: "hanzi-daoshi", version: "1.0.0" });
  assert.equal(marketDeckFor(e, "My Spanish"), null);
  assert.equal(e.present(market).market, "hanzi-daoshi");
  assert.equal(e.present(mine).market, undefined);

  const p = buildFeedback(e, { kind: "translation", message: "谢谢 is thank you", cardId: market, side: "back", screen: "study", locale: "pt-BR" });
  assert.equal(p.kind, "translation");
  assert.equal(p.locale, "pt-BR");
  assert.deepEqual(p.card, { deckId: "hanzi-daoshi", deckVersion: "1.0.0", deck: "Hanzi Daoshi::HSK 1", item: "hsk1-xiexie", type: "basic", side: "back", fields: { front: "谢谢", back: "thanks a lot" } });

  // A bug on one's own card goes without the card; a content report on it is refused.
  const bug = buildFeedback(e, { kind: "bug", message: "The card froze", cardId: mine });
  assert.equal(bug.card, undefined);
  assert.doesNotMatch(JSON.stringify(bug), /secret word|My Spanish/);
  assert.throws(() => buildFeedback(e, { kind: "content", message: "wrong", cardId: mine }), /Market decks/);
  assert.throws(() => buildFeedback(e, { kind: "bug", message: "x" }), /at least 3/);
  assert.throws(() => buildFeedback(e, { kind: "bug", message: "broken", contact: "nope" }), /email/);
  assert.throws(() => buildFeedback(e, { kind: "rant" as any, message: "broken" }), /kind/);
  e.close();
});

test("feedback: sends to Etude's server and answers with the reference; errors are readable", async () => {
  const { e, market } = await collection();
  const got: { url: string; body: any }[] = [];
  const fake = (status: number, json: unknown) => async (url: string, init: { body: string }) => {
    got.push({ url, body: JSON.parse(init.body) });
    return { status, json: async () => json };
  };
  const r = await sendFeedback(e, { kind: "content", message: "The audio says 再见", cardId: market, contact: "ana@example.com" }, { fetch: fake(201, { id: "fb_abcdefghjk" }), server: "https://cloud.test/" });
  assert.equal(r.id, "fb_abcdefghjk");
  assert.equal(got[0].url, "https://cloud.test/v1/feedback");
  assert.equal(got[0].body.contact, "ana@example.com");
  assert.equal(got[0].body.card.deckId, "hanzi-daoshi");

  await assert.rejects(sendFeedback(e, { kind: "bug", message: "broken" }, { fetch: fake(429, {}) }), /try again in an hour/);
  await assert.rejects(sendFeedback(e, { kind: "bug", message: "broken" }, { fetch: fake(422, { error: { code: "invalid", message: "platform must be one of …" } }) }), /platform must be/);
  await assert.rejects(sendFeedback(e, { kind: "bug", message: "broken" }, { fetch: async () => { throw new Error("offline"); } }), /couldn't reach/);
  e.close();
});

test("feedback: /api/feedback previews without sending", async () => {
  const { e, market } = await collection();
  const app = createApp(e);
  const res = await app.request("/api/feedback", { method: "POST", headers: { "content-type": "application/json", host: "127.0.0.1" }, body: JSON.stringify({ kind: "content", message: "wrong tone mark", cardId: market, preview: true }) });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.sent.card.item, "hsk1-xiexie");
  e.close();
});
