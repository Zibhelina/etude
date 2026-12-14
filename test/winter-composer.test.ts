import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { test } from "node:test";
import {
  getComposerSnowEnabled, isWinterSeason, setComposerSnowEnabled,
  WINTER_COMPOSER_SNOW_KEY, WINTER_EVENT,
} from "../web/src/lib/winter.ts";

const winter = new Date(2026, 11, 13);
const summer = new Date(2026, 6, 1);

test("composer snow season includes November 15 through January 15 in local time", () => {
  assert.equal(isWinterSeason(new Date(2026, 10, 14, 23, 59)), false);
  assert.equal(isWinterSeason(new Date(2026, 10, 15)), true);
  assert.equal(isWinterSeason(winter), true);
  assert.equal(isWinterSeason(new Date(2027, 0, 15, 23, 59)), true);
  assert.equal(isWinterSeason(new Date(2027, 0, 16)), false);
});

test("composer snow defaults to the season and persists and broadcasts explicit choices", (t) => {
  const storage = new Map<string, string>();
  const window = new EventTarget();
  const events: unknown[] = [];
  window.addEventListener(WINTER_EVENT, (event) => events.push((event as CustomEvent).detail));
  for (const key of ["localStorage", "window"]) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: undefined });
  assert.equal(getComposerSnowEnabled(winter), true);
  assert.equal(getComposerSnowEnabled(summer), false);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => storage.get(key) ?? null, setItem: storage.set.bind(storage) },
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: window });
  assert.equal(getComposerSnowEnabled(winter), true);
  assert.equal(getComposerSnowEnabled(summer), false);
  storage.set(WINTER_COMPOSER_SNOW_KEY, "invalid");
  assert.equal(getComposerSnowEnabled(winter), true);
  assert.equal(getComposerSnowEnabled(summer), false);
  setComposerSnowEnabled(false);
  assert.equal(storage.get(WINTER_COMPOSER_SNOW_KEY), "0");
  assert.equal(getComposerSnowEnabled(winter), false);
  setComposerSnowEnabled(true);
  assert.equal(storage.get(WINTER_COMPOSER_SNOW_KEY), "1");
  assert.equal(getComposerSnowEnabled(summer), true);
  assert.deepEqual(events, [{ composerSnow: false }, { composerSnow: true }]);
});

test("both composer snow textures are present and non-empty", () => {
  for (const file of ["composer-frost-corner.webp", "composer-snow-cap.webp"]) {
    const asset = statSync(new URL(`../web/src/assets/winter/${file}`, import.meta.url));
    assert.ok(asset.isFile() && asset.size > 0, file);
  }
});
