import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformSync } from "rolldown/experimental";

// Load both real marks so changes to the canonical Oru silhouette are caught here.
const hooks = registerHooks({
  load(url, context, next) {
    if (url.endsWith("/winter-oru-logo.css")) return { shortCircuit: true, format: "module", source: "" };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { code } = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
    return { shortCircuit: true, format: "module", source: code };
  },
});
const components = "../web/src/components";
const { WinterOruBrand, computeFacetHighlights } = await import(`${components}/winter-oru-logo.tsx`);
const { Logo } = await import(`${components}/logo.tsx`);
hooks.deregister();

const brand = JSDOM.fragment(renderToStaticMarkup(createElement(WinterOruBrand, { title: "Etudex" })));
const original = JSDOM.fragment(renderToStaticMarkup(createElement(Logo, { tone: "background" })));

test("Oru lighting is bounded across the mark and surrounding wordmark", () => {
  for (let x = -2; x <= 12; x++) {
    for (let y = 0; y <= 17; y++) {
      const lights = computeFacetHighlights(x / 10, y / 10);
      assert.equal(lights.length, 7);
      for (const light of lights) assert.ok(light >= 0 && light <= 1);
    }
  }
});

test("the light moves from beak, neck and chest to wing and tail, and from back wing to body", () => {
  const left = computeFacetHighlights(0, 0.5);
  const right = computeFacetHighlights(1, 0.5);
  const top = computeFacetHighlights(0.5, 0);
  const bottom = computeFacetHighlights(0.5, 1);
  for (const i of [2, 4, 5]) assert.ok(left[i] > right[i] + 0.3);
  for (const i of [1, 3]) assert.ok(right[i] > left[i] + 0.3);
  assert.ok(top[0] > bottom[0] + 0.3);
  assert.ok(bottom[6] > top[6] + 0.3);
});

test("the winter lockup retains the Etudex selectors and all seven Oru polygons in paint order", () => {
  assert.equal(brand.querySelectorAll("svg.et-logo-tonal").length, 1);
  assert.equal(brand.querySelector("h1.agent-empty-title")?.textContent, "Etudex");
  const svg = brand.querySelector("svg")!;
  assert.equal(svg.getAttribute("viewBox"), "88 164 848 650");
  const points = Array.from(original.querySelectorAll("polygon"), (p) => p.getAttribute("points"));
  assert.equal(points.length, 7);
  const shapes = (selector: string) => Array.from(svg.querySelectorAll(selector), (use) =>
    brand.getElementById(use.getAttribute("href")!.slice(1))!.getAttribute("points"));
  assert.deepEqual(shapes("use.winter-oru-face"), points);
  assert.deepEqual(shapes("clipPath[id$='-bird'] use"), points);
});

test("the hat stays in frame, clear of the back wing and seated on the crown", () => {
  const folds = brand.querySelectorAll(".winter-oru-hat [points]");
  assert.ok(folds.length > 0);
  for (const fold of folds) {
    for (const pair of fold.getAttribute("points")!.split(" ")) {
      const [x, y] = pair.split(",").map(Number);
      assert.ok(x >= 88 && x <= 936 && y >= 164 && y <= 814, pair);
      // Left edge of the back wing, then the beak and crown lines with a small cuff overlap.
      assert.ok(x < 600 - (y - 180) * 215 / 391, pair);
      assert.ok(y <= 360 + (x < 226 ? (226 - x) * 106 / 122 : (x - 226) * 27 / 63) + 10, pair);
    }
  }
  const brim = brand.querySelector("polygon[id$='-brim']")!.getAttribute("points")!;
  assert.ok(brim.includes("211,364") && brim.includes("300,397"));
});
