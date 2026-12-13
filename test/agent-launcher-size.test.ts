import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_LAUNCHER_SIZE,
  DEFAULT_LAUNCHER_SIZE_INDEX,
  LAUNCHER_SIZE_PRESETS,
  MAX_LAUNCHER_SIZE,
  MIN_LAUNCHER_SIZE,
  getAgentLauncherSize,
  launcherSizeIndex,
  resetAgentLauncherSize,
  setAgentLauncherSize,
  setAgentLauncherSizeIndex,
  snapLauncherSize,
} from "../web/src/lib/agent-launcher-size.ts";

describe("agent launcher size", () => {
  it("defaults to 44px (~20% smaller than the previous 56px button) at the center preset", () => {
    assert.equal(DEFAULT_LAUNCHER_SIZE, 44);
    assert.equal(DEFAULT_LAUNCHER_SIZE_INDEX, 2);
    assert.equal(LAUNCHER_SIZE_PRESETS[DEFAULT_LAUNCHER_SIZE_INDEX].px, 44);
    assert.equal(resetAgentLauncherSize(), 44);
    assert.equal(getAgentLauncherSize(), 44);
    assert.equal(launcherSizeIndex(44), 2);
  });

  it("snaps arbitrary, invalid, and out-of-range sizes to the nearest preset", () => {
    assert.equal(snapLauncherSize(Number.NaN), DEFAULT_LAUNCHER_SIZE);
    assert.equal(snapLauncherSize(Number.POSITIVE_INFINITY), DEFAULT_LAUNCHER_SIZE);
    assert.equal(snapLauncherSize(-10), DEFAULT_LAUNCHER_SIZE);
    assert.equal(snapLauncherSize(10), MIN_LAUNCHER_SIZE);
    assert.equal(snapLauncherSize(200), MAX_LAUNCHER_SIZE);
    assert.equal(snapLauncherSize(36), 38);
    assert.equal(snapLauncherSize(45), 44);
    assert.equal(snapLauncherSize(55), 56);
    assert.equal(snapLauncherSize(68), 72);
  });

  it("sets sizes by preset index, clamps bounds, and persists cleanly to localStorage", () => {
    const store = new Map<string, string>();
    const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      resetAgentLauncherSize();
      assert.equal(store.has("etude.askLauncher.size"), false);

      assert.equal(setAgentLauncherSizeIndex(3), 56);
      assert.equal(store.get("etude.askLauncher.size"), "56");
      assert.equal(launcherSizeIndex(getAgentLauncherSize()), 3);

      assert.equal(setAgentLauncherSizeIndex(99), MAX_LAUNCHER_SIZE);
      assert.equal(store.get("etude.askLauncher.size"), String(MAX_LAUNCHER_SIZE));

      assert.equal(setAgentLauncherSizeIndex(-5), MIN_LAUNCHER_SIZE);
      assert.equal(store.get("etude.askLauncher.size"), String(MIN_LAUNCHER_SIZE));

      assert.equal(setAgentLauncherSizeIndex(Number.NaN), DEFAULT_LAUNCHER_SIZE);
      assert.equal(store.has("etude.askLauncher.size"), false);

      assert.equal(setAgentLauncherSizeIndex(3), 56);
      assert.equal(setAgentLauncherSize(44), DEFAULT_LAUNCHER_SIZE);
      assert.equal(store.has("etude.askLauncher.size"), false);
    } finally {
      if (prevStorage) Object.defineProperty(globalThis, "localStorage", prevStorage);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
