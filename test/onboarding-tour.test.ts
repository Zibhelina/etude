import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import {
  ONBOARDING_TOUR_STEPS,
  ONBOARDING_TOUR_STORAGE_KEY,
  clearOnboardingTourStatus,
  computeTourLayout,
  getOnboardingTourStatus,
  hasDismissedOnboardingTour,
  hasOpenModalOrMenu,
  isEditableElement,
  markOnboardingTourStatus,
  shouldAutoStartOnboardingTour,
  shouldIgnoreTourEnter,
} from "../web/src/lib/onboarding-tour.ts";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

let originalDescriptor: PropertyDescriptor | undefined;
let store: MemoryStorage;

describe("onboarding-tour logic", () => {
  beforeEach(() => {
    originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    store = new MemoryStorage();
    Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true, writable: true });
  });

  afterEach(() => {
    if (originalDescriptor) Object.defineProperty(globalThis, "localStorage", originalDescriptor);
    else delete (globalThis as Record<string, unknown>).localStorage;
  });

  it("defines the 4 concise spotlight steps with honest Market copy and matching en.json keys", () => {
    const en = JSON.parse(readFileSync(resolve(process.cwd(), "i18n/locales/en.json"), "utf8")) as Record<string, string>;
    assert.deepEqual(
      ONBOARDING_TOUR_STEPS.map((s) => s.id),
      ["decks", "market", "notes", "agenda"],
    );
    for (const step of ONBOARDING_TOUR_STEPS) {
      assert.equal(step.selector, `[data-tour="${step.id}"]`);
      assert.equal(step.fallbackSelector, '[data-tour="more"]');
      assert.ok(step.body.length > 20 && step.body.length <= 120, `concise copy for ${step.id}`);
      assert.equal(en[step.titleKey], step.title, `en.json matches title for ${step.id}`);
      assert.equal(en[step.bodyKey], step.body, `en.json matches body for ${step.id}`);
    }
    const market = ONBOARDING_TOUR_STEPS.find((s) => s.id === "market")!;
    assert.equal(
      market.body,
      "Explore interactive decks — world maps, piano, periodic table, chess, and more.",
    );
    assert.ok(!/\bfree\b/i.test(market.body), "Market step copy must not claim paid decks are free");
    assert.ok(!/3D anatomy/i.test(market.body), "Market step copy must not misrepresent paid 3D anatomy deck");
  });

  it("detects Radix and non-Radix modals/overlays including WinterGreeting", () => {
    const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>");
    const doc = dom.window.document;
    assert.equal(hasOpenModalOrMenu(doc), false);

    for (const html of [
      '<div role="dialog">Modal</div>',
      '<div role="alertdialog">Alert</div>',
      '<div role="menu" data-state="open">Menu</div>',
      '<div class="wg-overlay">Winter</div>',
      '<div class="winter-greeting">Winter</div>',
    ]) {
      doc.body.innerHTML = html;
      assert.equal(hasOpenModalOrMenu(doc), true, `detects open overlay: ${html}`);
    }

    doc.body.innerHTML = '<div role="menu" data-state="closed">Closed menu</div>';
    assert.equal(hasOpenModalOrMenu(doc), false, "closed menu does not block tour");
  });

  it("checks contentEditable and avoids hijacking Enter on external interactive controls", () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <input id="inp" />
      <div id="ce" contenteditable="true"><span id="ce-child">hi</span></div>
      <button id="ext-btn"><span id="ext-btn-label">Save</span></button>
      <a id="ext-link" href="/market">Market</a>
      <div id="ext-role-btn" role="button">Action</div>
      <div id="ext-tab" role="tab">Tab</div>
      <details><summary id="ext-summary">More</summary></details>
      <div id="tour-card" class="et-tour-card" tabindex="-1">
        <button id="tour-btn">Next</button>
      </div>
    </body></html>`);
    const doc = dom.window.document;

    assert.equal(isEditableElement(doc.getElementById("inp")), true);
    const ce = doc.getElementById("ce") as HTMLElement;
    const ceChild = doc.getElementById("ce-child") as HTMLElement;
    Object.defineProperty(ce, "isContentEditable", { value: true, configurable: true });
    Object.defineProperty(ceChild, "isContentEditable", { value: true, configurable: true });
    assert.equal(isEditableElement(ce), true);
    assert.equal(isEditableElement(ceChild), true);
    assert.equal(isEditableElement(doc.getElementById("tour-card")), false);
    assert.equal(isEditableElement(doc.getElementById("tour-btn")), false);

    for (const id of ["ext-btn", "ext-btn-label", "ext-link", "ext-role-btn", "ext-tab", "ext-summary", "tour-btn"]) {
      assert.equal(shouldIgnoreTourEnter(doc.getElementById(id)), true, `ignores Enter on #${id}`);
    }
    assert.equal(shouldIgnoreTourEnter(doc.getElementById("tour-card")), false, "allows Enter on focused tour card");
    assert.equal(shouldIgnoreTourEnter(doc.body), false, "allows Enter on document body");
  });

  it("guards auto-start against StrictMode cleanup races, modal collisions, z-index layering, and initial layout jump", () => {
    const tsx = readFileSync(resolve(process.cwd(), "web/src/components/onboarding-tour.tsx"), "utf8");
    const css = readFileSync(resolve(process.cwd(), "web/src/components/onboarding-tour.css"), "utf8");

    const setTimeoutIdx = tsx.indexOf("const timer = window.setTimeout(");
    const autoTriggerSetIdx = tsx.indexOf("autoTriggeredRef.current = true;");
    const setOpenIdx = tsx.indexOf("setOpen(true);", setTimeoutIdx);
    const modalGuardIdx = tsx.indexOf("if (!explicit && (hasOpenModalOrMenu() || isEditableElement(document.activeElement))) return;");

    assert.ok(setTimeoutIdx > 0, "schedules auto-start timeout");
    assert.ok(modalGuardIdx > setTimeoutIdx, "checks modal/editable guard inside timeout callback");
    assert.ok(
      autoTriggerSetIdx > modalGuardIdx && autoTriggerSetIdx < setOpenIdx,
      "marks autoTriggeredRef inside timeout callback after modal guard and right before setOpen(true)",
    );
    assert.ok(tsx.includes("tabIndex={-1}"), "makes tour card focusable for explicit open");
    assert.ok(tsx.includes("setPositioned(false)"), "resets positioned state before measuring layout");
    assert.ok(tsx.includes("setPositioned(true)"), "reveals card only after measuring layout");
    assert.match(css, /\.et-tour-layer\s*\{[^}]*z-index:\s*45;/s, "keeps tour layer z-index at 45 below dialogs");
  });

  it("persists done/skipped state and never nags returning or dismissed users", () => {
    assert.equal(getOnboardingTourStatus(), null);
    assert.equal(hasDismissedOnboardingTour(), false);

    assert.equal(
      shouldAutoStartOnboardingTour({
        isFreshInstall: true,
        phone: false,
        path: "/start",
        sidebarVisible: true,
      }),
      true,
    );

    markOnboardingTourStatus("skipped");
    assert.equal(store.getItem(ONBOARDING_TOUR_STORAGE_KEY), "skipped");
    assert.equal(hasDismissedOnboardingTour(), true);
    assert.equal(
      shouldAutoStartOnboardingTour({
        isFreshInstall: true,
        phone: false,
        path: "/start",
        sidebarVisible: true,
      }),
      false,
    );

    clearOnboardingTourStatus();
    markOnboardingTourStatus("done");
    assert.equal(getOnboardingTourStatus(), "done");
    assert.equal(
      shouldAutoStartOnboardingTour({
        isFreshInstall: true,
        phone: false,
        path: "/",
        sidebarVisible: true,
      }),
      false,
    );
  });

  it("gates auto-start cleanly on fresh install, desktop, sidebar, non-webdriver, and allows ?tour=1 preview", () => {
    assert.equal(
      shouldAutoStartOnboardingTour({ isFreshInstall: false, phone: false, path: "/start", sidebarVisible: true }),
      false,
      "never auto-starts for returning installs",
    );
    assert.equal(
      shouldAutoStartOnboardingTour({ isFreshInstall: true, phone: true, path: "/start", sidebarVisible: true }),
      false,
      "never auto-starts on phone",
    );
    assert.equal(
      shouldAutoStartOnboardingTour({ isFreshInstall: true, phone: false, path: "/start", sidebarVisible: false }),
      false,
      "never auto-starts when sidebar is hidden",
    );
    assert.equal(
      shouldAutoStartOnboardingTour({ isFreshInstall: true, phone: false, path: "/settings", sidebarVisible: true }),
      false,
      "only auto-starts on landing routes",
    );
    assert.equal(
      shouldAutoStartOnboardingTour({
        isFreshInstall: true,
        phone: false,
        path: "/start",
        sidebarVisible: true,
        webdriver: true,
      }),
      false,
      "never interrupts headless webdriver E2E tests",
    );
    assert.equal(
      shouldAutoStartOnboardingTour({
        isFreshInstall: false,
        phone: false,
        path: "/start",
        sidebarVisible: false,
        search: "?tour=1",
        webdriver: true,
      }),
      true,
      "explicit ?tour=1 preview works deterministically on desktop",
    );
  });

  it("keeps tooltip strictly inside viewport bounds at 1022x664 and 1280x800", () => {
    const card = { width: 312, height: 152 };
    const viewports = [
      { width: 1022, height: 664 },
      { width: 1280, height: 800 },
    ];
    for (const vp of viewports) {
      for (const target of [
        { left: 10, top: 8, width: 36, height: 36 }, // near top
        { left: 10, top: 220, width: 36, height: 36 }, // mid rail
        { left: 12, top: vp.height - 44, width: 216, height: 36 }, // near bottom expanded sidebar
        { left: vp.width - 52, top: 180, width: 36, height: 36 }, // right edge -> flips left
      ]) {
        const res = computeTourLayout(target, card, vp);
        assert.ok(res.spotlight);
        assert.ok(res.card.left >= 12, `left >= 12 (${res.card.left})`);
        assert.ok(res.card.top >= 12, `top >= 12 (${res.card.top})`);
        assert.ok(res.card.left + card.width <= vp.width - 12, `right inside viewport (${res.card.left + card.width} <= ${vp.width - 12})`);
        assert.ok(res.card.top + card.height <= vp.height - 12, `bottom inside viewport (${res.card.top + card.height} <= ${vp.height - 12})`);
        if (res.card.arrowY !== null) {
          assert.ok(res.card.arrowY >= 18 && res.card.arrowY <= card.height - 18);
        }
      }
    }

    // Center fallback when target is unavailable.
    const centered = computeTourLayout(null, card, { width: 1022, height: 664 });
    assert.equal(centered.spotlight, null);
    assert.equal(centered.card.placement, "center");
    assert.equal(centered.card.arrowY, null);
  });

  it("ships zero-network inline Oru boot loader in browser and web index.html", () => {
    for (const rel of ["src/browser/index.html", "web/index.html"]) {
      const html = readFileSync(resolve(process.cwd(), rel), "utf8");
      assert.ok(html.includes('class="et-boot"'), `${rel} keeps .et-boot container`);
      assert.ok(html.includes('class="et-boot-mark"'), `${rel} inlines Oru SVG mark`);
      assert.ok(html.includes('points="385,571 600,180 622,525 420,612"'), `${rel} uses exact Oru favicon polygons`);
      assert.ok(!html.includes("etude-logo-fold.js"), `${rel} makes zero extra script request for boot loader`);
    }
  });
});
