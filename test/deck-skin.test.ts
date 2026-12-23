import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { checkEntry } from "../src/core/market.ts";
import { APPROVED_LOCALES } from "../src/i18n/locales.ts";
import { createApp } from "../src/server/app.ts";
import { DECK_SKINS } from "../web/src/lib/deck-skins.ts";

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

test("studio covers have valid WebP assets and localized names across all 18 locales", () => {
  const expected = [
    "night-sky",
    "botanical-atlas",
    "impressionist-harbor",
    "jazz-brass",
    "anatomical-heart",
    "walnut-knight",
    "kyoto-autumn",
  ];
  assert.deepEqual([...DECK_SKINS.studio], expected);
  for (const id of DECK_SKINS.studio) {
    const file = readFileSync(new URL(`../web/src/assets/deck-skins/${id}.webp`, import.meta.url));
    assert.equal(file.toString("ascii", 0, 4), "RIFF", id);
    assert.equal(file.toString("ascii", 8, 12), "WEBP", id);
  }
  const keys = ["decks.skin.group.studio", ...DECK_SKINS.studio.map((id) => `decks.skin.art.${id}`)];
  for (const locale of [...APPROVED_LOCALES, "en.context"]) {
    const messages = JSON.parse(readFileSync(new URL(`../i18n/locales/${locale}.json`, import.meta.url), "utf8"));
    for (const key of keys) {
      const label = locale === "en.context" ? messages[key]?.description : messages[key];
      assert.equal(typeof label, "string", `${locale} missing ${key}`);
      assert.ok(label.trim().length > 0, `${locale} empty ${key}`);
    }
  }
});

test("importPack and market check preserve deck config.skin for built-in studio skins", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const pack = {
    etude: "pack/1" as const,
    name: "Night Sky Pack",
    decks: [{ name: "Night Sky", config: { skin: "skin:night-sky" } }],
    items: [{ id: "night-sky.polaris", type: "basic", deck: "Night Sky", fields: { front: "North Star", back: "Polaris" } }],
  };
  const marketEntry = {
    etudeMarket: 1 as const,
    kind: "deck" as const,
    id: "night-sky-sample",
    name: "Night Sky Sample",
    description: "Sample pack verifying studio deck skin persistence.",
    author: "Etude",
    tags: ["astronomy"],
    version: "1",
    updated: "2026-12-23",
    content: pack,
  };
  assert.deepEqual(checkEntry(marketEntry), []);
  const report = e.importPack(pack);
  assert.equal(report.decks, 1);
  assert.equal(e.deck("Night Sky").config.skin, "skin:night-sky");
  assert.equal(buildHomeSummary(e).today.topDecks.find((d) => d.name === "Night Sky")?.skin, "skin:night-sky");
  const exported = e.exportPack({ deck: "Night Sky" });
  assert.equal(exported.decks[0]?.config?.skin, "skin:night-sky");
});
