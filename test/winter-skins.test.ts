/// <reference types="vite/client" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APPROVED_LOCALES } from "../src/i18n/locales.ts";
import {
  ANIMATED_SKIN_FX, DECK_SKINS, MYTHIC_SKIN_FX, WINTER_SKIN_FX,
  animatedSkinId, getAnimatedSkinFx, getWinterSkinFx, isAnimatedSkin, isMythicSkin, isWinterSkin, mythicSkinId, winterSkinId,
} from "../web/src/lib/deck-skins.ts";

test("winter covers follow the gallery order with distinct effects at the artwork focal points", () => {
  const ids = DECK_SKINS.winter;
  assert.deepEqual(ids.map((id) => {
    const { kind, fxX, fxY } = WINTER_SKIN_FX[id];
    return [id, kind, fxX, fxY];
  }), [
    ["winter-frosted-engraving", "frost-etch", 50, 47],
    ["winter-frost-crane", "crystal", 50, 48],
    ["winter-crimson-prism", "scarlet", 50, 49],
    ["winter-crimson-crest", "crimson", 50, 49],
    ["winter-cryo-core", "cryo", 50, 48],
    ["winter-liquid-chrome", "chrome", 50, 49],
    ["winter-frostfire", "frostfire", 50, 47],
    ["winter-icecrown", "icecrown", 50, 50],
  ]);
  assert.deepEqual(Object.keys(WINTER_SKIN_FX).sort(), [...ids].sort());
});

test("each winter skin has a WebP cover", () => {
  for (const id of DECK_SKINS.winter) {
    const file = readFileSync(new URL(`../web/src/assets/deck-skins/${id}.webp`, import.meta.url));
    assert.equal(file.toString("ascii", 0, 4), "RIFF", id);
    assert.equal(file.toString("ascii", 8, 12), "WEBP", id);
  }
});

test("winter titles match the catalogue and keep Oru in every locale", () => {
  const keys = DECK_SKINS.winter.map((id) => `decks.skin.art.${id}`).sort();
  for (const locale of APPROVED_LOCALES) {
    const file = new URL(`../i18n/locales/${locale}.json`, import.meta.url);
    const messages = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(Object.keys(messages).filter((key) => key.startsWith("decks.skin.art.winter-")).sort(), keys, locale);
    assert.match(messages["decks.skin.art.winter-frost-crane"], /\bOru\b/, locale);
  }
});

test("winter effects resolve by catalogue ID and stored deck skin", () => {
  for (const id of DECK_SKINS.winter) {
    for (const value of [id, `skin:${id}`]) {
      assert.equal(winterSkinId(value), id);
      assert.equal(isWinterSkin(value), true);
      assert.equal(getWinterSkinFx(value), WINTER_SKIN_FX[id]);
    }
  }
});

test("automatic, uploaded, non-winter and malformed skins have no winter effects", () => {
  for (const value of [undefined, null, "", "skin:", "skin:physics", "skin:winter-unknown", "skin:skin:winter-frost-crane",
    "skin:winter-frost-crane.webp", "skin:constructor", "__proto__", `media:files/${"a".repeat(64)}.webp`]) {
    assert.equal(winterSkinId(value), undefined);
    assert.equal(isWinterSkin(value), false);
    assert.equal(getWinterSkinFx(value), undefined);
  }
});

test("mythic covers follow the gallery order and focus on the painted emblems", () => {
  const ids = DECK_SKINS.mythic;
  assert.deepEqual(ids.map((id) => {
    const { kind, fxX, fxY } = MYTHIC_SKIN_FX[id];
    return [id, kind, fxX, fxY];
  }), [
    ["mythic-event-horizon", "singularity", 50, 50],
    ["mythic-neon-ronin", "cyber", 50, 49],
    ["mythic-solar-eclipse", "eclipse", 50, 50],
    ["mythic-void-nexus", "void", 50, 50],
    ["mythic-overdrive-core", "reactor", 50, 50],
    ["mythic-jade-dragon", "jade", 50, 50],
    ["mythic-prism-wave", "synth", 50, 49],
    ["mythic-astral-oru", "astral", 50, 52],
  ]);
  assert.deepEqual(Object.keys(MYTHIC_SKIN_FX).sort(), [...ids].sort());
  assert.deepEqual(Object.keys(ANIMATED_SKIN_FX).sort(), [...DECK_SKINS.winter, ...ids].sort());
});

test("each mythic cover is a WebP", () => {
  for (const id of DECK_SKINS.mythic) {
    const file = readFileSync(new URL(`../web/src/assets/deck-skins/${id}.webp`, import.meta.url));
    assert.equal(file.toString("ascii", 0, 4), "RIFF", id);
    assert.equal(file.toString("ascii", 8, 12), "WEBP", id);
  }
});

test("animated lookups resolve raw and stored IDs without mixing editions", () => {
  for (const edition of ["winter", "mythic"] as const) {
    for (const id of DECK_SKINS[edition]) {
      for (const value of [id, `skin:${id}`]) {
        assert.equal(animatedSkinId(value), id);
        assert.equal(isAnimatedSkin(value), true);
        assert.equal(getAnimatedSkinFx(value), ANIMATED_SKIN_FX[id]);
        assert.equal(getAnimatedSkinFx(value)?.edition, edition);
        assert.equal(isMythicSkin(value), edition === "mythic");
        assert.equal(mythicSkinId(value), edition === "mythic" ? id : undefined);
        assert.equal(isWinterSkin(value), edition === "winter");
        assert.equal(getWinterSkinFx(value), edition === "winter" ? ANIMATED_SKIN_FX[id] : undefined);
      }
    }
  }
});

test("animated lookups reject uploads, static covers, malformed IDs and inherited properties", () => {
  for (const value of [undefined, null, "", "skin:", "physics", "skin:engraved-botany", "mythic-unknown",
    "skin:skin:mythic-jade-dragon", "mythic-astral-oru.webp", "skin:mythic-void-nexus ", "skin:../mythic-prism-wave",
    "__proto__", "skin:__proto__", "constructor", "skin:constructor", "skin:toString", "valueOf",
    `media:files/${"a".repeat(64)}.webp`]) {
    assert.equal(animatedSkinId(value), undefined);
    assert.equal(mythicSkinId(value), undefined);
    assert.equal(isAnimatedSkin(value), false);
    assert.equal(isMythicSkin(value), false);
    assert.equal(getAnimatedSkinFx(value), undefined);
  }
});

test("mythic labels and titles match the English context and retain Oru across all 18 locales", () => {
  const keys = ["decks.skin.group.mythic", "decks.skin.mythicEvent", ...DECK_SKINS.mythic.map(id => `decks.skin.art.${id}`)].sort();
  assert.equal(APPROVED_LOCALES.length, 18);
  for (const locale of [...APPROVED_LOCALES, "en.context"]) {
    const messages = JSON.parse(readFileSync(new URL(`../i18n/locales/${locale}.json`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(messages).filter(key => key.startsWith("decks.skin.") && key.includes("mythic")).sort(), keys, locale);
    for (const key of keys) {
      const label = locale === "en.context" ? messages[key].description : messages[key];
      assert.ok(label.trim(), `${locale} ${key}`);
    }
    if (locale !== "en.context") assert.match(messages["decks.skin.art.mythic-astral-oru"], /\bOru\b/, locale);
  }
});
