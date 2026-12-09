import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { installStickyPrompt, stickyPromptOf } from "../runtime/dock.js";

const visible = (el: any) => {
  for (let e = el; e; e = e.parentElement) if (e.ownerDocument.defaultView.getComputedStyle(e).display === "none") return false;
  return true;
};

const card = (html: string) => {
  const dom = new JSDOM(`<!doctype html><head></head><body><div id="card">${html}</div></body>`);
  return dom.window.document.getElementById("card")!;
};

const setRect = (el: any, rect: { top?: number; bottom?: number; width?: number; height?: number }) => {
  const top = rect.top ?? 0;
  const height = rect.height ?? Math.max(0, (rect.bottom ?? 0) - top);
  const bottom = rect.bottom ?? top + height;
  const width = rect.width ?? 600;
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: width, width, height, x: 0, y: top, toJSON() {} });
};

test("stickyPromptOf: extracts kicker + question above a map and ignores hints below it", () => {
  const root = card(`
    <div class="kicker" style="text-transform: uppercase; color: rgb(244, 114, 182)">Find it on the map</div>
    <h1 class="q">Thüringen</h1>
    <div class="map"><svg></svg></div>
    <p class="hint">Tap a state</p>
    <p class="sub">Drag to move; scroll or pinch to zoom.</p>
  `);
  setRect(root.querySelector(".kicker"), { top: 0, bottom: 18, height: 18 });
  setRect(root.querySelector(".q"), { top: 24, bottom: 62, height: 38 });
  setRect(root.querySelector("svg"), { top: 76, bottom: 560, width: 640, height: 484 });

  assert.deepEqual(stickyPromptOf(root, visible), {
    kicker: "Find it on the map",
    kickerColor: "rgb(244, 114, 182)",
    question: "Thüringen",
    bottom: 62,
  });
});

test("stickyPromptOf: extracts an uppercase-only prompt above a map", () => {
  const root = card(`
    <div class="kicker" style="text-transform: uppercase; color: rgb(244, 114, 182)">Which state is this?</div>
    <div class="map"><svg></svg></div>
    <input placeholder="State name">
    <p>Drag to move; scroll or pinch to zoom.</p>
  `);
  setRect(root.querySelector(".kicker"), { top: 0, bottom: 20, height: 20 });
  setRect(root.querySelector("svg"), { top: 34, bottom: 520, width: 640, height: 486 });

  assert.deepEqual(stickyPromptOf(root, visible), {
    kicker: "Which state is this?",
    kickerColor: "rgb(244, 114, 182)",
    question: "",
    bottom: 20,
  });
});

test("stickyPromptOf: stops before multiple-choice options", () => {
  const root = card(`
    <div class="prose"><p>Which of these is true about FSRS-6?</p></div>
    <div class="options" role="group">
      <button>Option A</button>
      <button>Option B</button>
    </div>
  `);
  setRect(root.querySelector("p"), { top: 0, bottom: 28, height: 28 });

  assert.deepEqual(stickyPromptOf(root, visible), {
    kicker: "",
    kickerColor: "",
    question: "Which of these is true about FSRS-6?",
    bottom: 28,
  });
});

test("stickyPromptOf: honours explicit data-etude-prompt and skips image-first cards with no top prompt", () => {
  const explicit = card(`
    <div class="banner">Ignored</div>
    <div data-etude-prompt class="q">Explicit question</div>
    <div class="body">Lots of content</div>
  `);
  setRect(explicit.querySelector("[data-etude-prompt]"), { top: 40, bottom: 72, height: 32 });
  assert.deepEqual(stickyPromptOf(explicit, visible), {
    kicker: "",
    kickerColor: "",
    question: "Explicit question",
    bottom: 72,
  });

  const imageFirst = card(`
    <div class="stage"><img src="x.png"></div>
    <p>Caption below the picture</p>
  `);
  setRect(imageFirst.querySelector("img"), { top: 0, bottom: 400, width: 600, height: 400 });
  assert.equal(stickyPromptOf(imageFirst, visible), null);
});

test("installStickyPrompt: sends prompt once and re-emits when content changes", async () => {
  const root = card(`<h1 class="q">Initial</h1><input>`);
  setRect(root.querySelector(".q"), { top: 0, bottom: 30, height: 30 });
  const sent: [string, any][] = [];
  const handle = installStickyPrompt({ root, mode: "answer" }, (type, data) => sent.push([type, data]), visible);
  handle.check();
  handle.check();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "prompt");
  assert.equal(sent[0][1].prompt.question, "Initial");

  root.querySelector(".q")!.textContent = "Updated";
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.length, 2);
  assert.equal(sent[1][1].prompt.question, "Updated");
  handle.stop();
});
