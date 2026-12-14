import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import {
  hasSeenWinterGreeting, isWinterGreetingLandingRoute, markWinterGreetingSeen, openWinterGreeting, shouldShowWinterGreeting,
  WINTER_GREETING_OPEN_EVENT, WINTER_GREETING_SEEN_KEY,
} from "../web/src/lib/winter.ts";

const winter = new Date(2026, 11, 25);
const summer = new Date(2026, 6, 1);

function replaceGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

test("the winter greeting opens once in season, with an explicit preview override", (t) => {
  const storage = new Map<string, string>();
  replaceGlobal(t, "localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  assert.equal(hasSeenWinterGreeting(), false);
  assert.equal(shouldShowWinterGreeting(winter, ""), true);
  assert.equal(shouldShowWinterGreeting(summer, ""), false);
  assert.equal(shouldShowWinterGreeting(summer, "?winter-card=1"), true);
  storage.set(WINTER_GREETING_SEEN_KEY, "true");
  assert.equal(hasSeenWinterGreeting(), false);
  markWinterGreetingSeen();
  assert.equal(storage.get("etude.winter.greetingSeen2026"), "1");
  assert.equal(hasSeenWinterGreeting(), true);
  assert.equal(shouldShowWinterGreeting(winter, ""), false);
  assert.equal(shouldShowWinterGreeting(winter, "?winter-card=0"), false);
  assert.equal(shouldShowWinterGreeting(summer, "?lang=en&winter-card=1"), true);
  storage.clear();
  assert.equal(hasSeenWinterGreeting(), false);
});

test("blocked storage still remembers dismissal for this session", (t) => {
  function blocked() { throw new Error("Storage blocked"); }
  replaceGlobal(t, "localStorage", { getItem: blocked, setItem: blocked });
  assert.equal(hasSeenWinterGreeting(), false);
  markWinterGreetingSeen();
  assert.equal(hasSeenWinterGreeting(), true);
  assert.equal(shouldShowWinterGreeting(winter, ""), false);
  assert.equal(shouldShowWinterGreeting(winter, "?winter-card=1"), true);
});

test("the appearance shortcut dispatches the greeting event", (t) => {
  const target = new EventTarget();
  replaceGlobal(t, "window", target);
  const events: Event[] = [];
  target.addEventListener(WINTER_GREETING_OPEN_EVENT, (event) => events.push(event));
  openWinterGreeting();
  assert.equal(events.length, 1);
  assert.ok(events[0] instanceof CustomEvent);
  assert.equal(events[0].type, "etude:winter-greeting-open");
});

test("the foil pack is a WebP asset", () => {
  const pack = readFileSync(new URL("../web/src/assets/winter/winter-gift-pack.webp", import.meta.url));
  assert.equal(pack.toString("ascii", 0, 4), "RIFF");
  assert.equal(pack.toString("ascii", 8, 12), "WEBP");
});

test("auto-open stays scoped to calm landing routes only", () => {
  assert.equal(isWinterGreetingLandingRoute("/"), true);
  assert.equal(isWinterGreetingLandingRoute("/start"), true);
  assert.equal(isWinterGreetingLandingRoute("/decks"), true);
  assert.equal(isWinterGreetingLandingRoute("/", "?library=1"), false);
  assert.equal(isWinterGreetingLandingRoute("/", "?archive=1"), false);
  assert.equal(isWinterGreetingLandingRoute("/browse"), false);
  assert.equal(isWinterGreetingLandingRoute("/deck", "?name=Demo"), false);
  assert.equal(isWinterGreetingLandingRoute("/notes"), false);
  assert.equal(isWinterGreetingLandingRoute("/study"), false);
  assert.equal(isWinterGreetingLandingRoute("/settings"), false);
  assert.equal(isWinterGreetingLandingRoute("/agents"), false);
});
