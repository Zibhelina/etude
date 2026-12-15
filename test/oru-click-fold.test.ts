import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformSync } from "rolldown/experimental";
import { clickFold, foldAt, foldGeometry, hatPose } from "../web/src/components/etudex-oru-fold.ts";

test("one click opens the sheet, holds it for 620 ms, and lands exactly at rest even after a skipped frame", () => {
  assert.deepEqual(foldAt(null, 10), { phase: "crane", t: 1 });
  const state = clickFold(null, 10, false);
  assert.deepEqual(foldAt(state, 10), { phase: "unfolding", t: 1 });
  assert.equal(foldAt(state, 265).t, 0.5);
  assert.deepEqual(foldAt(state, 520), { phase: "paper", t: 0 });
  assert.equal(foldAt(state, 1139).phase, "paper");
  assert.deepEqual(foldAt(state, 1140), { phase: "refolding", t: 0 });
  assert.equal(foldAt(state, 1500).t, 0.5);
  for (const now of [1860, 100_000]) assert.deepEqual(foldAt(state, now), { phase: "crane", t: 1 });
});

test("a second click accelerates the current unfold and repeated taps keep resetting the hold", () => {
  const first = clickFold(null, 0, false);
  let state = clickFold(first, 196, false);
  assert.equal(foldAt(state, 196).t, foldAt(first, 196).t);
  assert.ok(state.arrival < first.arrival);
  assert.equal(state.impulses, 0);
  for (let i = 1; i <= 20; i++) {
    const now = 510 + 120 * i;
    state = clickFold(state, now, false);
    assert.equal(state.impulses, i);
    assert.deepEqual(foldAt(state, now + 619), { phase: "paper", t: 0 });
    assert.equal(foldAt(state, now + 620).phase, "refolding");
  }
  assert.equal(foldAt(state, state.release + 720).t, 1);
});

test("paper taps bend toward the hit, overlap without resetting a wave and settle completely", () => {
  const open = clickFold(null, 0, false);
  const left = clickFold(open, 530, false, -0.9, -0.7);
  const right = clickFold(open, 530, false, 0.9, -0.7);
  const both = clickFold(left, 580, false, 0.9, 0.7);
  const sheet = (state: typeof open, now: number) => foldGeometry(0, { x: 0, y: 0, now, taps: state.taps });
  assert.notDeepEqual(sheet(left, 580).panels, sheet(right, 580).panels);
  assert.deepEqual(sheet(both, 580).panels, sheet(left, 580).panels);
  assert.equal(sheet(both, 645).glints.length, 2);
  assert.deepEqual(sheet(both, 1100), sheet(open, 1100));
});

test("interrupting any refold reverses from the same progress and the same hat pose", () => {
  const first = clickFold(null, 0, false);
  for (const elapsed of [1, 120, 320, 548, 620, 695, 719]) {
    const now = first.release + elapsed;
    const t = foldAt(first, now).t;
    const reversed = clickFold(first, now, false);
    assert.deepEqual(foldAt(reversed, now), { phase: "unfolding", t });
    assert.deepEqual(hatPose(foldAt(reversed, now).t), hatPose(t));
    assert.ok(foldAt(reversed, now + 1).t < t);
    assert.equal(foldAt(reversed, reversed.arrival + 619).phase, "paper");
    assert.deepEqual(foldAt(reversed, reversed.release + 720), { phase: "crane", t: 1 });
  }
});

test("the cap clears the crown, disappears over the sheet, bounces and seats exactly", () => {
  assert.equal(hatPose(0).opacity, 0);
  assert.ok(hatPose(0.81).y < -60);
  assert.ok(hatPose(0.948).y > 0);
  assert.deepEqual(hatPose(1), { x: 0, y: 0, angle: 0, opacity: 1 });
  for (let i = 0; i <= 1000; i++) {
    const { x, y, angle, opacity } = hatPose(i / 1000);
    assert.ok(opacity >= 0 && opacity <= 1 && Math.abs(angle) <= 24);
    assert.ok(Math.abs(x) <= 46 && y >= -163 && y <= 12);
  }
});

test("reduced motion keeps the hold and reversal but skips tap impulses", () => {
  const first = clickFold(null, 0, true);
  assert.equal(foldAt(first, 100).phase, "paper");
  const tap = clickFold(first, 650, true);
  assert.equal(tap.impulses, 0);
  assert.deepEqual(tap.taps, []);
  assert.equal(foldAt(tap, 1269).phase, "paper");
  assert.equal(foldAt(tap, 1330).t, 0.5);
  assert.equal(foldAt(clickFold(tap, 1330, true), 1330).t, 0.5);
  assert.equal(foldAt(tap, 1390).phase, "crane");
});

const hooks = registerHooks({
  load(url, context, next) {
    if (url.endsWith("/winter-oru-logo.css")) return { shortCircuit: true, format: "module", source: "" };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { code } = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
    return { shortCircuit: true, format: "module", source: code };
  },
});
const components = "../web/src/components";
const { EtudexOruBrand } = await import(`${components}/etudex-oru-brand.tsx`);
const { WinterOruBrand } = await import(`${components}/winter-oru-logo.tsx`);
const { Logo } = await import(`${components}/logo.tsx`);
hooks.deregister();

import { points } from "./fixtures/oru-master.ts";

test("the compact UI mark uses one cut-paper path without gradients", () => {
  const mark = JSDOM.fragment(renderToStaticMarkup(createElement(Logo, {})));
  assert.equal(mark.querySelectorAll('svg[data-oru-mark="cut"] > path').length, 1);
  assert.equal(mark.querySelectorAll("linearGradient, radialGradient").length, 0);
});

test("every projected fold is finite and the landing frame exactly matches the master artwork", () => {
  for (let i = 0; i <= 500; i++) {
    const { panels, creases } = foldGeometry(i / 500);
    assert.ok(panels.length >= 3);
    for (const { path } of [...panels, ...creases]) assert.doesNotMatch(path, /NaN|Infinity/);
  }
  assert.equal(points.length, 7);
  assert.deepEqual(
    foldGeometry(1).panels.map((p) => p.path),
    points.map((p) => "M" + p.replaceAll(" ", "L") + "Z")
  );
});

for (const Brand of [EtudexOruBrand, WinterOruBrand]) {
  test(`${Brand.name} renders one accessible mark, seven canonical faces, and a separate title`, () => {
    const brand = JSDOM.fragment(renderToStaticMarkup(createElement(Brand, { title: "Etudex" })));
    assert.equal(brand.querySelectorAll("svg").length, 1);
    const button = brand.querySelector('button[type="button"]')!;
    assert.ok(button.getAttribute("aria-label"));
    const svg = button.querySelector("svg.et-logo-tonal")!;
    assert.equal(svg.getAttribute("viewBox"), "88 164 848 650");
    assert.equal(svg.getAttribute("aria-hidden"), "true");
    assert.equal(button.querySelector("h1"), null);
    assert.equal(brand.querySelector("h1.agent-empty-title")?.textContent, "Etudex");
    const wrapper = brand.querySelector(".oru-metallic");
    assert.ok(wrapper);
    assert.deepEqual(
      Array.from(svg.querySelectorAll("use.winter-oru-face"), (use) =>
        brand.getElementById(use.getAttribute("href")!.slice(1))!.getAttribute("points")
      ),
      points
    );
    assert.ok(svg.querySelector("linearGradient[id$='-glass-sheen']"));
    assert.ok(svg.querySelector("radialGradient[id$='-spot']"));
    assert.ok(svg.querySelector("linearGradient[id$='-prism']"));
    if (Brand === WinterOruBrand) {
      assert.ok(wrapper.classList.contains("winter-oru"));
      assert.ok(svg.querySelector(".winter-oru-hat"));
    } else {
      assert.ok(!wrapper.classList.contains("winter-oru"));
      assert.equal(svg.querySelector(".winter-oru-hat"), null);
    }
  });
}
