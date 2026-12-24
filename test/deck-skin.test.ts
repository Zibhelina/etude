import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run as runCli } from "../src/cli/run.ts";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { checkEntry } from "../src/core/market.ts";
import { APPROVED_LOCALES } from "../src/i18n/locales.ts";
import { createApp } from "../src/server/app.ts";
import {
  DECK_SKINS,
  classifyImageAspectRatio,
  defaultEditorialSkin,
  resolveSkinBundle,
  supportsEtudimOverlay,
} from "../web/src/lib/deck-skins.ts";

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

test("signature, manim, atelier, studio, and editorial bundles ship valid card, square, and banner WebP assets", () => {
  for (const id of [...DECK_SKINS.signature, ...DECK_SKINS.manim, ...DECK_SKINS.atelier, ...DECK_SKINS.studio, ...DECK_SKINS.editorial]) {
    for (const suffix of ["", "--square", "--banner"] as const) {
      const file = readFileSync(new URL(`../web/src/assets/deck-skins/${id}${suffix}.webp`, import.meta.url));
      assert.equal(file.toString("ascii", 0, 4), "RIFF", `${id}${suffix}`);
      assert.equal(file.toString("ascii", 8, 12), "WEBP", `${id}${suffix}`);
    }
  }
});

test("signature, manim, and atelier libraries have localized names across all 18 locales and signature is the default fallback", () => {
  assert.equal(DECK_SKINS.signature.length, 22);
  assert.equal(DECK_SKINS.manim.length, 22);
  assert.equal(DECK_SKINS.atelier.length, 19);
  const fallback = defaultEditorialSkin("Calculus");
  assert.ok(fallback.startsWith("skin:signature-"), `expected Etude Signature default fallback, got ${fallback}`);
  assert.equal(supportsEtudimOverlay(null), false);
  assert.equal(supportsEtudimOverlay(fallback), false);
  assert.equal(supportsEtudimOverlay("skin:manim-surface"), false);
  assert.equal(supportsEtudimOverlay("skin:atelier-armillary"), false);
  assert.equal(supportsEtudimOverlay("skin:editorial-sea-bridge"), true);
  assert.equal(supportsEtudimOverlay(`media:files/${"a".repeat(64)}.webp`), true);

  const keys = [
    "decks.skin.group.signature",
    "decks.skin.group.manim",
    "decks.skin.group.atelier",
    ...DECK_SKINS.signature.map((id) => `decks.skin.art.${id}`),
    ...DECK_SKINS.manim.map((id) => `decks.skin.art.${id}`),
    ...DECK_SKINS.atelier.map((id) => `decks.skin.art.${id}`),
  ];
  for (const locale of [...APPROVED_LOCALES, "en.context"]) {
    const messages = JSON.parse(readFileSync(new URL(`../i18n/locales/${locale}.json`, import.meta.url), "utf8"));
    for (const key of keys) {
      const label = locale === "en.context" ? messages[key]?.description : messages[key];
      assert.equal(typeof label, "string", `${locale} missing ${key}`);
      assert.ok(label.trim().length > 0, `${locale} empty ${key}`);
    }
  }
});

test("custom skinBundle validates, persists across resets, protects media, and round-trips through packs", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  e.upsertItem({ id: "chord.1", deck: "Music", type: "basic", fields: { front: "Cmaj7", back: "C E G B" } });
  const app = createApp(e);
  const patch = (body: unknown) => app.request("/api/deck?name=Music", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const cardFile = `files/${"1".repeat(64)}.webp`;
  const bannerFile = `files/${"2".repeat(64)}.webp`;
  const squareFile = `files/${"3".repeat(64)}.webp`;

  // Reject empty objects, arrays, unknown slots, and invalid refs.
  for (const bad of [{}, [], { wide: `media:${bannerFile}` }, { card: "https://example.org/a.webp" }]) {
    assert.equal((await patch({ skinBundle: bad })).status, 400);
  }

  // Banner-only bundle auto-sets fallback skin and protects its media file.
  assert.equal((await patch({ skinBundle: { banner: `media:${bannerFile}` } })).status, 200);
  assert.deepEqual(e.deck("Music").config.skinBundle, { banner: `media:${bannerFile}` });
  assert.equal(e.deck("Music").config.skin, `media:${bannerFile}`);
  assert.ok(!("skinBundle" in e.deck("Music").resolved));

  // Full 3-slot bundle survives scheduling config resets and protects all 3 media files.
  const full = { card: `media:${cardFile}`, square: `media:${squareFile}`, banner: `media:${bannerFile}` };
  assert.equal((await patch({ skinBundle: full })).status, 200);
  e.updateDeck("Music", { config: { newPerDay: 12 } });
  assert.deepEqual(e.deck("Music").config.skinBundle, full);
  assert.equal(e.deck("Music").config.skin, `media:${cardFile}`);
  const inUse = e.mediaInUse([cardFile, squareFile, bannerFile]);
  assert.equal(inUse?.(cardFile), true);
  assert.equal(inUse?.(squareFile), true);
  assert.equal(inUse?.(bannerFile), true);
  assert.deepEqual(buildHomeSummary(e).today.topDecks.find((d) => d.name === "Music")?.skinBundle, full);

  // Round-trip via pack export/import.
  const exported = e.exportPack({ deck: "Music" });
  assert.deepEqual(exported.decks[0]?.config?.skinBundle, full);

  // Picking a built-in skin supersedes custom skinBundle.
  assert.equal((await patch({ skin: "skin:jazz-brass" })).status, 200);
  assert.equal(e.deck("Music").config.skin, "skin:jazz-brass");
  assert.equal(e.deck("Music").config.skinBundle, undefined);
});

test("resolveSkinBundle gates layouts and cover shapes strictly to what the bundle provides", () => {
  const catalog = {
    "../assets/deck-skins/jazz-brass.webp": "/assets/jazz-brass.webp",
    "../assets/deck-skins/jazz-brass--square.webp": "/assets/jazz-brass--square.webp",
    "../assets/deck-skins/jazz-brass--banner.webp": "/assets/jazz-brass--banner.webp",
    "../assets/deck-skins/physics.webp": "/assets/physics.webp",
  };

  // 3-format bundle unlocks all 3 layouts and both shapes.
  const full = resolveSkinBundle({ skin: "skin:jazz-brass" }, catalog);
  assert.deepEqual(full.availableLayouts, ["poster", "card", "split"]);
  assert.deepEqual(full.availableShapes, ["square", "card"]);
  assert.equal(full.slots.banner, "/assets/jazz-brass--banner.webp");
  assert.equal(full.slots.square, "/assets/jazz-brass--square.webp");
  assert.equal(full.slots.card, "/assets/jazz-brass.webp");

  // Card-only bundle hides Poster and hides the 1:1 | 3:4 shape switch.
  const cardOnly = resolveSkinBundle({ skin: "skin:physics" }, catalog);
  assert.deepEqual(cardOnly.availableLayouts, ["card", "split"]);
  assert.deepEqual(cardOnly.availableShapes, ["card"]);
  assert.equal(cardOnly.slots.banner, undefined);

  // Banner-only custom upload shows ONLY Poster.
  const bannerOnly = resolveSkinBundle({
    skinBundle: { banner: `media:files/${"a".repeat(64)}.webp` },
  }, catalog);
  assert.deepEqual(bannerOnly.availableLayouts, ["poster"]);
  assert.deepEqual(bannerOnly.availableShapes, []);

  // Square-only custom upload hides Poster and locks shape to square.
  const squareOnly = resolveSkinBundle({
    skinBundle: { square: `media:files/${"b".repeat(64)}.webp` },
  }, catalog);
  assert.deepEqual(squareOnly.availableLayouts, ["card", "split"]);
  assert.deepEqual(squareOnly.availableShapes, ["square"]);

  // Aspect ratio classifier maps wide, square, and portrait uploads accurately.
  assert.equal(classifyImageAspectRatio(1600, 640), "banner");
  assert.equal(classifyImageAspectRatio(600, 600), "square");
  assert.equal(classifyImageAspectRatio(420, 560), "card");
});

test("CLI deck skin reads and writes multi-slot bundles and deck unset --all preserves skinBundle", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-deck-skin-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const exec = async (args: string[]) => {
    let out = "", err = "";
    const code = await runCli(args, {
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      stdin: () => "",
      isTTY: false,
      env: { ETUDE_HOME: dir },
    });
    assert.equal(code, 0, err || out);
    return JSON.parse(out);
  };
  await exec(["deck", "create", "Atlas"]);
  const card = `media:files/${"a".repeat(64)}.webp`;
  const banner = `media:files/${"b".repeat(64)}.webp`;
  const setBundle = await exec(["deck", "skin", "Atlas", "--card", card, "--banner", banner]);
  assert.equal(setBundle.changed, true);
  assert.equal(setBundle.skin, card);
  assert.deepEqual(setBundle.skinBundle, { card, banner });

  const readBundle = await exec(["deck", "skin", "Atlas"]);
  assert.deepEqual(readBundle.skinBundle, { card, banner });

  await exec(["deck", "set", "Atlas", "newPerDay=15"]);
  await exec(["deck", "unset", "Atlas", "--all"]);
  const afterReset = await exec(["deck", "skin", "Atlas"]);
  assert.deepEqual(afterReset.skinBundle, { card, banner });

  const cleared = await exec(["deck", "skin", "Atlas", "default"]);
  assert.equal(cleared.changed, true);
  assert.equal(cleared.skin, null);
  const afterClear = await exec(["deck", "skin", "Atlas"]);
  assert.equal(afterClear.skin, null);
  assert.equal(afterClear.skinBundle, undefined);
});
