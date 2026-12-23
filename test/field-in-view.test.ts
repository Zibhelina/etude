// fieldInView decides whether native-shell.ts scrolls the focused field above the on-screen keyboard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { fieldInView, updateKeyboardLift } from "../src/browser/field-in-view.ts";

/** A page whose screen shows `height` px (the visual viewport above the keyboard), with one field at `top`..`bottom`. */
function page(height: number, top: number, bottom: number) {
  const dom = new JSDOM(`<!doctype html><body><label id="wrap"><input id="f"></label><nav id="bar"></nav></body>`);
  const win = dom.window as unknown as Window;
  Object.defineProperty(win, "visualViewport", { value: { offsetTop: 0, height } });
  const field = win.document.getElementById("f")!;
  field.getBoundingClientRect = () => ({ top, bottom, left: 20, right: 300, width: 280, height: bottom - top, x: 20, y: top, toJSON() {} }) as DOMRect;
  let over: Element | null = field;
  win.document.elementFromPoint = () => over;
  return { win, field, cover: (el: Element | null) => (over = el), doc: win.document };
}

test("a field in the part of the page above the keyboard is in view", () => {
  const { win, field } = page(420, 200, 240);
  assert.equal(fieldInView(field, win), true);
});

test("a field under the keyboard or too close to it is out of view", () => {
  const under = page(420, 380, 440);
  assert.equal(fieldInView(under.field, under.win), false);
  const close = page(420, 370, 410); // 10 px above the keyboard: less than the room kept
  assert.equal(fieldInView(close.field, close.win), false);
});

test("a field above the top of the screen is out of view", () => {
  const p = page(420, -30, 10);
  assert.equal(fieldInView(p.field, p.win), false);
});

test("a bar fixed over the field hides it; the field's own wrapper doesn't", () => {
  const p = page(420, 200, 240);
  p.cover(p.doc.getElementById("bar"));
  assert.equal(fieldInView(p.field, p.win), false);
  p.cover(p.doc.getElementById("wrap"));
  assert.equal(fieldInView(p.field, p.win), true);
  p.cover(null);
  assert.equal(fieldInView(p.field, p.win), true);
});

test("the study answer stays at the keyboard edge even before WebKit delivers resize", () => {
  const dom = new JSDOM('<html data-device="phone"><body><footer class="st-slot"><form class="st-answer"><input></form></footer></body></html>', { url: "https://localhost/" });
  const win = dom.window as unknown as Window & typeof globalThis;
  const root = win.document.documentElement;
  const slot = win.document.querySelector("footer")!;
  const style = win.document.createElement("style");
  style.textContent = readFileSync(new URL("../web/src/index.css", import.meta.url), "utf8");
  win.document.head.append(style);
  const events: number[] = [];
  win.addEventListener("etude:keyboard-lift", (e) => events.push((e as CustomEvent<number>).detail));
  const resize = (height: number) => Object.defineProperty(win, "innerHeight", { value: height, configurable: true });
  const checkAnchor = () => {
    const css = win.getComputedStyle(slot);
    assert.equal(css.position, "fixed");
    assert.equal(css.bottom, "auto");
    assert.equal(css.top, "var(--keyboard-top)");
    assert.equal(css.transform, "translateY(-100%)");
    assert.equal(root.style.getPropertyValue("--keyboard-top"), "543px");
  };

  resize(844);
  updateKeyboardLift(win, 543);
  checkAnchor();
  resize(700);
  updateKeyboardLift(win, 543);
  checkAnchor();
  resize(543);
  checkAnchor(); // Native frame is already smaller. The resize listener hasn't run yet.
  updateKeyboardLift(win, 543);
  assert.equal(win.getComputedStyle(slot).bottom, "0px");
  assert.equal(win.getComputedStyle(slot).transform, "none");
  assert.equal(root.style.getPropertyValue("--keyboard-top"), "");
  assert.deepEqual(events, [301, 157, 0]);
  dom.window.close();
});

test("cancelling keyboard opening clears the pending lift and a repeated notification is a no-op", () => {
  const dom = new JSDOM();
  const win = dom.window as unknown as Window & typeof globalThis;
  const root = win.document.documentElement;
  const events: number[] = [];
  win.addEventListener("etude:keyboard-lift", (e) => events.push((e as CustomEvent<number>).detail));
  updateKeyboardLift(win, null);
  updateKeyboardLift(win, win.innerHeight - 301);
  updateKeyboardLift(win, win.innerHeight - 301);
  updateKeyboardLift(win, null);
  assert.deepEqual(events, [301, 0]);
  assert.equal(root.dataset.keyboardLift, undefined);
  assert.equal(root.style.getPropertyValue("--keyboard-lift"), "");
  assert.equal(root.style.getPropertyValue("--keyboard-top"), "");
  dom.window.close();
});
