import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  TabScrollStore,
  applyPaneScroll,
  blockSignature,
  capturePaneScroll,
  isInternalScrollView,
  tabScrollKey,
} from "../web/src/lib/tab-scroll.ts";

test("TabScrollStore saves per-pane with cross-pane fallback, screen-route keying, clear, and rename", () => {
  const store = new TabScrollStore();

  // Normal note tab saves per pane and falls back when moved to another pane.
  store.save("p1", tabScrollKey("note-a"), { top: 1840, left: 0, anchor: { index: 12, offset: -8, sig: "P:Hello" } });
  assert.equal(store.get("p1", tabScrollKey("note-a"))?.top, 1840);
  assert.equal(store.get("p2", tabScrollKey("note-a"))?.top, 1840);

  // Two panes can keep distinct scroll positions for the same key.
  store.save("p2", tabScrollKey("note-a"), { top: 420, left: 0 });
  assert.equal(store.get("p1", tabScrollKey("note-a"))?.top, 1840);
  assert.equal(store.get("p2", tabScrollKey("note-a"))?.top, 420);

  // Screen tabs isolate scroll per screen/scope while ignoring in-place query params (?item=, ?q=, ?rename=).
  const kHome = tabScrollKey("screen:s1", "/");
  const kDeck = tabScrollKey("screen:s1", "/deck?name=Math");
  const kDeckCardsA = tabScrollKey("screen:s1", "/deck?name=Math&tab=cards&item=1");
  const kDeckCardsB = tabScrollKey("screen:s1", "/deck?name=Math&tab=cards&item=2&rename=1");
  const kBrowseA = tabScrollKey("screen:s1", "/browse?q=algebra&item=1");
  const kBrowseB = tabScrollKey("screen:s1", "/browse?q=geometry&item=2");
  assert.notEqual(kHome, kDeck);
  assert.notEqual(kDeck, kDeckCardsA);
  assert.equal(kDeckCardsA, kDeckCardsB);
  assert.equal(kBrowseA, kBrowseB);
  assert.equal(tabScrollKey("screen:s1", "/calendar"), tabScrollKey("screen:s1", "/agenda"));
  store.save("p1", kHome, { top: 640, left: 0 });
  assert.equal(store.get("p1", kHome)?.top, 640);
  assert.equal(store.get("p1", kDeck), undefined);

  // Clearing a screen tab removes all of its saved routes across panes.
  store.clear("p1", "screen:s1");
  assert.equal(store.get("p1", kHome), undefined);

  // Closing a tab in p2 after it was previously scrolled in p1 clears p1's stale entry too.
  store.save("p1", "note-moved", { top: 1800, left: 0 });
  store.save("p2", "note-moved", { top: 900, left: 0 });
  store.clear("p2", "note-moved");
  assert.equal(store.get("p1", "note-moved"), undefined);
  assert.equal(store.get("p2", "note-moved"), undefined);

  // File, PDF, and canvas view states follow disk renames (both exact file and folder prefixes).
  store.save("p1", "fs:root/dir/notes.etude", { top: 900, left: 0 });
  store.saveFile("p1", "fs:root/dir/readme.md", { top: 310, left: 0, anchor: 42, head: 42 });
  store.savePdf("p1", "fs:root/dir/book.pdf", { top: 2200, left: 10, zoom: 1.25, at: 7 });
  store.saveCanvas("p1", "fs:root/dir/board.etude", { scrollX: -120, scrollY: -80, zoom: 0.8 });

  store.rename("fs:root/dir", "fs:root/renamed");
  assert.equal(store.get("p1", "fs:root/dir/notes.etude"), undefined);
  assert.equal(store.get("p1", "fs:root/renamed/notes.etude")?.top, 900);
  assert.equal(store.getFile("p1", "fs:root/renamed/readme.md")?.top, 310);
  assert.equal(store.getPdf("p1", "fs:root/renamed/book.pdf")?.at, 7);
  assert.equal(store.getCanvas("p1", "fs:root/renamed/board.etude")?.scrollX, -120);

  // Clearing a closed tab removes all view states for it.
  store.clear("p1", "fs:root/renamed/readme.md");
  assert.equal(store.getFile("p1", "fs:root/renamed/readme.md"), undefined);
  assert.equal(store.getFile("p2", "fs:root/renamed/readme.md"), undefined);
});

test("DOM scroll helpers ignore loading shells, skip hidden chats, and restore multi-pane scroll", () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div class="notes-split is-multi">
      <div class="note-pane-box">
        <section class="notes-main note-pane" data-pane="p1">
          <div class="note-canvas-page note-chat-page is-hidden"></div>
          <article class="note-page" data-note-loading=""></article>
        </section>
      </div>
    </div>
  </body>`);
  const doc = dom.window.document;
  const box = doc.querySelector<HTMLElement>(".note-pane-box")!;
  const pane = doc.querySelector<HTMLElement>("[data-pane='p1']")!;

  // Hidden background chat must not mark the pane as an internal-scroll view.
  assert.equal(isInternalScrollView(pane), false);

  // Loading shell must not overwrite saved scroll with 0.
  assert.equal(capturePaneScroll(pane, true), null);

  // Replace loading shell with a loaded page and test capture + restore on .note-pane-box.
  const article = pane.querySelector("article")!;
  article.removeAttribute("data-note-loading");
  article.innerHTML = `<div class="note-topbar"></div><div class="note-prose"><p>Intro paragraph</p><p>Second block</p></div>`;
  assert.equal(blockSignature(article.querySelector(".note-prose p")!), "P:Intro paragraph");

  Object.defineProperty(box, "scrollHeight", { configurable: true, value: 4000 });
  Object.defineProperty(box, "clientHeight", { configurable: true, value: 800 });
  box.scrollTop = 1450;
  box.scrollLeft = 0;

  const snap = capturePaneScroll(pane, true, false);
  assert.ok(snap);
  assert.equal(snap.top, 1450);

  // Switching to an unseen tab resets pane scroll to 0.
  applyPaneScroll(pane, true, undefined);
  assert.equal(box.scrollTop, 0);

  // Switching back restores exact scrollTop.
  const res = applyPaneScroll(pane, true, snap);
  assert.equal(res.satisfied, true);
  assert.equal(box.scrollTop, 1450);

  // Active full-height canvas page is detected as an internal scroll view.
  const chat = pane.querySelector(".note-chat-page")!;
  chat.classList.remove("is-hidden");
  assert.equal(isInternalScrollView(pane), true);
});
