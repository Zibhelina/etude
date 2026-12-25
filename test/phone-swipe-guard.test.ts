import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { shouldBlockPhoneDrawerSwipe, shouldIgnoreFullScreenSwipe } from "../web/src/lib/phone-nav.ts";

describe("phone drawer swipe guards", () => {
  it("blocks drawer/back swipes everywhere inside pan/zoom canvases and touch-action: none surfaces", () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div class="ag-canvas-wrap" data-no-swipe="all"><div class="ag-world"><div class="ag-node"><span>worker</span></div></div></div>
      <div class="cw-stage" style="touch-action: none"><svg><circle r="10"></circle></svg></div>
      <div class="excalidraw"><div class="layer"></div></div>
      <canvas id="graph"></canvas>
      <div class="normal-page"><p id="copy">Hello</p></div>
    </body></html>`);
    const { document } = dom.window;

    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector(".ag-node span")), true);
    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector(".ag-node span")?.firstChild ?? null), true);
    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector("circle")), true);
    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector(".excalidraw .layer")), true);
    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector("#graph")), true);

    assert.equal(shouldIgnoreFullScreenSwipe(document.querySelector(".ag-node span")), true);
    assert.equal(shouldIgnoreFullScreenSwipe(document.querySelector("circle")), true);

    assert.equal(shouldBlockPhoneDrawerSwipe(document.querySelector("#copy")), false);
    assert.equal(shouldIgnoreFullScreenSwipe(document.querySelector("#copy")), false);
  });

  it("ignores full-screen swipe on inputs, data-no-swipe regions, and horizontal scrollers while still allowing edge swipe", () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div class="cv3-kg-viewport" data-no-swipe><button id="node">Topic</button></div>
      <input id="field" type="text" />
      <div id="hscroll" style="overflow-x: auto"><span id="cell">Wide</span></div>
    </body></html>`);
    const { document } = dom.window;
    const hscroll = document.querySelector("#hscroll")!;
    Object.defineProperty(hscroll, "scrollWidth", { value: 900 });
    Object.defineProperty(hscroll, "clientWidth", { value: 360 });

    for (const sel of ["#node", "#field", "#cell"]) {
      const target = document.querySelector(sel);
      assert.equal(shouldBlockPhoneDrawerSwipe(target), false, `${sel} should still allow left-bezel swipe`);
      assert.equal(shouldIgnoreFullScreenSwipe(target), true, `${sel} should ignore full-screen swipe`);
    }
  });
});
