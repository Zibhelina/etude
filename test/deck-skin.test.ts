import { test } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { createApp } from "../src/server/app.ts";

test("a deck's cover survives options resets, stays out of scheduling and follows the root onto Home", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  e.upsertItem({ id: "optics", deck: "Science::Light", type: "basic", fields: { front: "Light", back: "Photons" } });
  e.updateDeck("Science", { icon: "emoji:🔭", config: { newPerDay: 8 } });
  const app = createApp(e);
  const save = (skin: unknown) => app.request("/api/deck?name=Science", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ skin }),
  });
  const root = () => buildHomeSummary(e).today.topDecks.find((d) => d.name === "Science")!;
  assert.equal((await save("skin:physics")).status, 200);
  assert.deepEqual(e.deck("Science").config, { newPerDay: 8, skin: "skin:physics" });
  assert.equal(root().skin, "skin:physics");
  assert.equal(root().icon, "emoji:🔭");
  assert.ok(!("skin" in e.deck("Science").resolved));
  assert.ok(!("skin" in e.deck("Science::Light").resolved));
  e.updateDeck("Science", { config: {} });
  assert.deepEqual(e.deck("Science").config, { skin: "skin:physics" });
  const file = `files/${"a".repeat(64)}.webp`;
  e.updateDeck("Science", { config: { skin: `media:${file}` } });
  assert.equal(root().skin, `media:${file}`);
  assert.equal(e.mediaInUse([file])?.(file), true);
  for (const bad of [1, {}, "skin:../a", "media:files/bad.png", "https://example.org/a.png", `media:${file}.mp3`]) {
    assert.equal((await save(bad)).status, 400);
  }
  assert.equal(root().skin, `media:${file}`);
  assert.equal((await save(null)).status, 200);
  assert.deepEqual(e.deck("Science").config, {});
  assert.equal(root().skin, null);
  assert.equal(root().icon, "emoji:🔭");
});
