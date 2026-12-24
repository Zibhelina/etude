import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { beginShellMotion, isShellMoving, onShellMotion, pulseShellMotion } from "../web/src/lib/shell-motion.ts";
import { createFocusWakeTracker } from "../web/src/lib/focus-wake.ts";
import { readCss } from "./helpers/read-css.ts";

const readWeb = (rel: string) => readFileSync(new URL(`../web/src/${rel}`, import.meta.url), "utf8");

test("shell-motion: beginShellMotion interrupting pulseShellMotion settles cleanly without leaking", async () => {
  const seen: boolean[] = [];
  const off = onShellMotion((m) => seen.push(m));
  try {
    assert.equal(isShellMoving(), false);
    pulseShellMotion(40);
    assert.equal(isShellMoving(), true);

    // Grabbing a drag handle mid-pulse must not leak active state once both finish.
    const end = beginShellMotion();
    assert.equal(isShellMoving(), true);
    end();

    // Wait for pulse timer to finish.
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(isShellMoving(), false);
    assert.deepEqual(seen, [true, false]);

    // And holding longer than the pulse timer must stay true until end() is called.
    seen.length = 0;
    pulseShellMotion(20);
    const end2 = beginShellMotion();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(isShellMoving(), true);
    end2();
    assert.equal(isShellMoving(), false);
    assert.deepEqual(seen, [true, false]);
  } finally {
    off();
  }
});

test("winter composer avoids blur filters, dual mask-composite, backdrop-filter, and delayed thaw RAF", () => {
  const css = readWeb("components/winter-composer.css");
  const tsx = readWeb("components/winter-composer.tsx");
  const composer = readWeb("components/agent/composer.tsx");

  assert.doesNotMatch(css, /filter\s*:/);
  assert.doesNotMatch(css, /backdrop-filter\s*:/);
  assert.doesNotMatch(css, /mask-composite\s*:\s*intersect/);
  assert.match(tsx, /Math\.min\(1\.5,\s*window\.devicePixelRatio/);
  assert.match(tsx, /MIN_FRAME_MS\s*=\s*30/);
  assert.match(tsx, /window\.addEventListener\("blur"/);
  assert.match(tsx, /window\.addEventListener\("focus"/);
  assert.doesNotMatch(tsx, /setTimeout\([\s\S]*?1200|pauseTimer/);
  assert.match(tsx, /export const WinterComposerDecor = memo\(/);
  assert.match(composer, /useCallback\(\(\) => setComposerSnow\(false\)/);
});

test("winter and mythic deck skins drop SVG drop-shadow filters and pause thumb, fan, and off-screen animations", () => {
  const css = readWeb("components/winter-skin-fx.css");
  const tsx = readWeb("components/winter-skin-fx.tsx");

  assert.doesNotMatch(css, /filter\s*:\s*drop-shadow/);
  assert.match(css, /\[data-mode="thumb"\] \.ws-living[^{]*\{[^}]*animation-play-state:\s*paused/);
  assert.match(css, /\.wg-thumb:is\(:hover, :focus-visible, \[aria-pressed="true"\]\)[^{]*\{[^}]*animation-play-state:\s*running/);
  assert.match(css, /\[data-mode="fan"\] :is\([^)]*\.ws-glint\)[^{]*\{[^}]*animation-play-state:\s*paused/);
  assert.match(css, /\.winter-fx\[data-offscreen="true"\][^{]*\{[^}]*animation-play-state:\s*paused !important/);
  assert.match(tsx, /new IntersectionObserver\(/);
  assert.match(tsx, /typeof IntersectionObserver === "undefined"/);
});

test("full-viewport scrims, studio rail flyout, and liquid-morph popovers avoid heavy backdrop/blur passes", () => {
  const indexCss = readCss();
  const marketCss = readWeb("components/market-gallery.css");
  const dialog = readWeb("components/ui/dialog.tsx");
  const alertDialog = readWeb("components/ui/alert-dialog.tsx");
  const sheet = readWeb("components/ui/sheet.tsx");
  const voice = readWeb("components/voice-dictation-dialog.tsx");
  const noteImg = readWeb("editor/note-image.tsx");

  assert.doesNotMatch(dialog, /backdrop-blur/);
  assert.doesNotMatch(alertDialog, /backdrop-blur/);
  assert.doesNotMatch(sheet, /backdrop-blur/);
  assert.doesNotMatch(voice, /backdrop-blur/);
  assert.doesNotMatch(noteImg, /backdrop-blur/);

  const block = (src: string, header: string) => {
    const start = src.indexOf(header);
    assert.notEqual(start, -1, `missing ${header}`);
    let depth = 0;
    for (let i = src.indexOf("{", start); i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
    }
    throw new Error(`unclosed block: ${header}`);
  };
  assert.doesNotMatch(block(indexCss, ".deck-finder-veil {"), /backdrop-filter/);
  assert.doesNotMatch(block(indexCss, ".note-graph-veil {"), /backdrop-filter/);
  assert.doesNotMatch(block(indexCss, ".kb-scrim {"), /backdrop-filter/);
  assert.doesNotMatch(block(marketCss, ".market-lightbox {"), /backdrop-filter/);
  assert.match(block(indexCss, ".sb-flyout {"), /backdrop-filter:\s*none/);
  assert.doesNotMatch(block(indexCss, "@keyframes et-liquid-morph-in {"), /border-radius/);
  assert.doesNotMatch(block(indexCss, "@keyframes et-liquid-morph-out {"), /border-radius/);
  assert.doesNotMatch(block(indexCss, "@keyframes et-liquid-morph-inner-in {"), /filter:/);
  assert.doesNotMatch(block(indexCss, "@keyframes et-liquid-morph-inner-out {"), /filter:/);
});

test("WinterGreetingModal stops idle RAF, caps canvas DPR, and uses GPU-composited seam shimmer", () => {
  const tsx = readWeb("components/winter-greeting.tsx");
  const css = readWeb("components/winter-greeting.css");

  assert.match(tsx, /Math\.min\(1\.5,\s*window\.devicePixelRatio/);
  assert.match(tsx, /if \(shards\.length > 0 \|\| rings\.length > 0\)/);
  assert.match(tsx, /visibilitychange/);
  assert.doesNotMatch(css, /background-position/);
  assert.match(css, /\.wg-pack\s*\{\s*filter:\s*drop-shadow\(0 14px 18px #06132d55\);\s*\}/);
});

test("focus-wake suppresses in-app iframe focus bounces and coalesces visibilitychange + focus without starving peers", () => {
  const win = new EventTarget();
  const docTarget = new EventTarget();
  let now = 10_000;
  let activeTag: string | undefined = "BUTTON";
  let vis = "visible";
  const doc = {
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    get activeElement() {
      return activeTag ? { tagName: activeTag } : null;
    },
    get visibilityState() {
      return vis;
    },
  };
  const tracker = createFocusWakeTracker(win, doc, () => now);
  let visWakes = 0;
  let focusWakes = 0;
  const offA = tracker.subscribe(() => { visWakes++; }, { visibility: true, cooldownMs: 1500 });
  const offB = tracker.subscribe(() => { focusWakes++; }, { cooldownMs: 1500 });

  try {
    // Entering an in-app Study card iframe blurs parent while activeElement is IFRAME; returning focus must NOT wake.
    activeTag = "IFRAME";
    win.dispatchEvent(new Event("blur"));
    now += 20_000; // Even after studying a card for 20 s, clicking a rating button returns from the iframe.
    activeTag = "BUTTON";
    win.dispatchEvent(new Event("focus"));
    now += 50; // Rapid duplicate focus echo when iframe unmounts is also suppressed.
    win.dispatchEvent(new Event("focus"));
    assert.equal(visWakes, 0);
    assert.equal(focusWakes, 0);

    // Real tab hide -> visible followed immediately by window focus: each subscriber runs exactly once.
    now += 2_000;
    vis = "hidden";
    docTarget.dispatchEvent(new Event("visibilitychange"));
    now += 5_000;
    vis = "visible";
    docTarget.dispatchEvent(new Event("visibilitychange"));
    now += 5;
    win.dispatchEvent(new Event("focus"));
    assert.equal(visWakes, 1);
    assert.equal(focusWakes, 1);

    // Another focus within cooldown is suppressed for both.
    now += 400;
    win.dispatchEvent(new Event("blur"));
    now += 400;
    win.dispatchEvent(new Event("focus"));
    assert.equal(visWakes, 1);
    assert.equal(focusWakes, 1);

    // After cooldown expires, a real external blur + focus wakes both.
    now += 2_000;
    activeTag = "DIV";
    win.dispatchEvent(new Event("blur"));
    now += 100;
    win.dispatchEvent(new Event("focus"));
    assert.equal(visWakes, 2);
    assert.equal(focusWakes, 2);
  } finally {
    offA();
    offB();
  }
});

test("view-remote debounces report bursts, dedupes identical payloads, and avoids redundant owner/state calls on focus", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/lib/view-remote.ts", import.meta.url)),
    resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
    external: (id) => id.startsWith("@/lib/") && !id.endsWith("focus-wake"),
  });
  const ownerCalls: string[] = [];
  const stateCalls: unknown[] = [];
  const timers: ReturnType<typeof setInterval>[] = [];
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const winTarget = new EventTarget();
    const docTarget = new EventTarget();
    const storage = new Map<string, string>();
    const localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
    };
    const fakeWin = Object.assign(winTarget, { localStorage });
    const fakeDoc = Object.assign(docTarget, {
      hasFocus: () => true,
      visibilityState: "visible",
      activeElement: { tagName: "DIV" },
    });
    const exports = {} as {
      startViewRemote(): void;
      reportShell(route: string, shell: unknown): void;
      reportView(route: string, panes: unknown[]): void;
    };
    const deps: Record<string, unknown> = {
      "@/lib/api": {
        api: {
          viewOwner: async (who: string) => { ownerCalls.push(who); return { owner: who }; },
          viewState: async (body: unknown) => { stateCalls.push(body); return {}; },
          viewCommands: async () => ({ seq: 0, commands: [], owner: null }),
        },
      },
      "@/lib/realtime": {
        isRealtimeConnected: () => true,
        onRealtimeState: () => () => {},
        subscribeView: () => () => {},
      },
      "@/lib/router": { appPath: () => "/notes", navigate: () => {} },
      "@/lib/transport": { isLocal: () => false },
    };
    const trackInterval = (fn: () => void, ms: number) => {
      const id = setInterval(fn, ms);
      timers.push(id);
      return id;
    };
    new Function(
      "exports", "require", "window", "document", "localStorage", "location", "navigator", "setInterval",
      output[0].code,
    )(
      exports,
      (id: string) => deps[id],
      fakeWin,
      fakeDoc,
      localStorage,
      { search: "" },
      {},
      trackInterval,
    );

    exports.startViewRemote();
    await Promise.resolve();
    assert.equal(ownerCalls.length, 1);

    // 4 rapid boot reports coalesce into a single debounced PUT /api/view/state.
    const shell = { sidebar: "rail", pages: true, panel: false };
    const panes = [{ n: 1, focused: true, front: null, tabs: [] }];
    exports.reportShell("/notes", shell);
    exports.reportView("/notes", panes);
    exports.reportShell("/notes", shell);
    exports.reportView("/notes", panes);
    assert.equal(stateCalls.length, 0);
    await new Promise((r) => setTimeout(r, 140));
    assert.equal(stateCalls.length, 1);

    // Reporting identical state again is deduped.
    exports.reportView("/notes", [{ n: 1, focused: true, front: null, tabs: [] }]);
    await new Promise((r) => setTimeout(r, 140));
    assert.equal(stateCalls.length, 1);

    // Re-focusing while already the active owner must NOT call PUT /api/view/owner or PUT /api/view/state.
    fakeWin.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(ownerCalls.length, 1);
    assert.equal(stateCalls.length, 1);

    // When another window takes over localStorage ownership, focusing this window reclaims and re-reports state.
    localStorage.setItem("etude.view.owner", `other-win ${Date.now()}`);
    fakeWin.dispatchEvent(new Event("focus"));
    await Promise.resolve();
    assert.equal(ownerCalls.length, 2);
    assert.equal(stateCalls.length, 2);
  } finally {
    for (const id of timers) clearInterval(id);
    await bundle.close();
  }
});

test("syncStatus coalesces concurrent boot callers and shares a 2 s cache across components", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/lib/sync.ts", import.meta.url)),
    external: (id) => id.endsWith("transport"),
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    let fetches = 0;
    let now = 5_000;
    const win = new EventTarget();
    const exports = {} as {
      syncStatus(fresh?: boolean): Promise<{ configured?: boolean; lastSync?: string | null } | null>;
      shareStatus(st: { lastSync?: string | null }): void;
    };
    new Function("exports", "require", "window", "Date", output[0].code)(
      exports,
      () => ({
        etudeFetch: async () => {
          fetches++;
          return { ok: true, json: async () => ({ configured: true, lastSync: "2026-01-01T00:00:00Z" }) };
        },
      }),
      win,
      { now: () => now },
    );

    const results = await Promise.all([exports.syncStatus(), exports.syncStatus(), exports.syncStatus(), exports.syncStatus()]);
    assert.equal(fetches, 1);
    assert.equal(results[0]?.lastSync, "2026-01-01T00:00:00Z");

    now += 1_900;
    await exports.syncStatus();
    assert.equal(fetches, 1);

    now += 200;
    await exports.syncStatus();
    assert.equal(fetches, 2);

    // shareStatus updates the shared cache so callers don't refetch immediately after.
    exports.shareStatus({ lastSync: "2026-01-02T00:00:00Z" });
    now += 500;
    const shared = await exports.syncStatus();
    assert.equal(fetches, 2);
    assert.equal(shared?.lastSync, "2026-01-02T00:00:00Z");
  } finally {
    await bundle.close();
  }
});

test("Wave 3B frontend hotspots: non-blocking main boot, memoized i18n/composer/notes, rAF drags, leaf study timer, and safe CSS containment", () => {
  const mainTsx = readWeb("main.tsx");
  const trafficTs = readWeb("lib/traffic.ts");
  const i18nTsx = readWeb("lib/i18n.tsx");
  const ctlBar = readWeb("components/agent/composer-controls-bar.tsx");
  const agentPanel = readWeb("components/agent-panel.tsx");
  const chatControls = readWeb("components/agent/use-chat-controls.ts");
  const toolRows = readWeb("components/agent/tool-rows.tsx");
  const agentChat = readWeb("components/agent/use-agent-chat.ts");
  const aiConsent = readWeb("components/ai-consent.tsx");
  const notesTsx = readWeb("pages/notes.tsx");
  const notePane = readWeb("pages/notes/note-pane.tsx");
  const notesViews = readWeb("pages/notes/page-view.tsx");
  const screenTs = readWeb("lib/screen.ts");
  const timeGrid = readWeb("pages/calendar/time-grid.tsx");
  const sidebar = ["components/sidebar.tsx", ...readdirSync(new URL("../web/src/components/sidebar/", import.meta.url)).map((file) => `components/sidebar/${file}`)].map(readWeb).join("\n");
  const studyTsx = readWeb("pages/study.tsx");
  const studyHeader = readWeb("pages/study/study-header.tsx");
  const oruBrand = readWeb("components/etudex-oru-brand.tsx");
  const indexCss = readCss();

  // Non-blocking boot (no top-level await in main.tsx).
  assert.doesNotMatch(mainTsx, /^\s*await\b/m);
  assert.match(mainTsx, /void syncBrowserTrafficFromUrl\(\);/);
  assert.match(trafficTs, /export function syncBrowserTrafficFromUrl\(/);

  // Memoized useI18n and hoisted locale tables.
  assert.match(i18nTsx, /const APPROVED_LOCALE_INFO/);
  assert.match(i18nTsx, /const resolveLocaleName/);
  assert.match(i18nTsx, /return useMemo\(/);

  // Composer keystroke isolation & childList-only rAF MutationObserver.
  assert.match(ctlBar, /mo\.observe\(el,\s*\{\s*childList:\s*true\s*\}\)/);
  assert.doesNotMatch(ctlBar, /subtree:\s*true|characterData:\s*true/);
  assert.match(ctlBar, /requestAnimationFrame/);
  assert.match(ctlBar, /cancelAnimationFrame/);
  assert.match(agentPanel, /const openFilePicker = useCallback/);
  assert.match(agentPanel, /<EmptyState[\s\S]*?onFile=\{openFilePicker\}/);
  assert.match(chatControls, /const EMPTY_COMMANDS/);
  assert.match(toolRows, /const EMPTY_DIFFS/);
  assert.match(agentChat, /const EMPTY_MESSAGES/);
  assert.match(agentChat, /const send = useCallback\(\(\) => sendRef\.current\(\), \[\]\)/);
  assert.match(agentChat, /const steer = useCallback\(\(\) => steerRef\.current\(\), \[\]\)/);
  assert.match(aiConsent, /return useMemo\(\(\) => \(\{ asks, agreed, missing, confirm, agree, dialog \}\)/);

  // Notes / NotePane / PageView / useScreenLines memoization.
  assert.match(notesTsx, /const ctx: PaneCtx = useMemo\(/);
  assert.match(notePane, /export const NotePane = memo\(function NotePane/);
  assert.match(notePane, /const homeNotebookCtx = useMemo\(/);
  assert.match(notesViews, /const onEscapeUp = useCallback\(/);
  assert.match(notesViews, /const editorPage = useMemo\(/);
  assert.doesNotMatch(screenTs, /JSON\.stringify|JSON\.parse/);
  assert.match(screenTs, /function sameLines\(/);

  // Calendar TimeGrid & Sidebar drag rAF coalescing + unified syncStatus in Sidebar.
  assert.match(timeGrid, /dragRaf = requestAnimationFrame\(/);
  assert.match(timeGrid, /getStageRect/);
  assert.match(timeGrid, /const gmtAnchor = days\[0\]/);
  assert.match(sidebar, /dragRaf = requestAnimationFrame\(/);
  assert.doesNotMatch(sidebar, /etudeFetch\("\/api\/sync\/status"\)/);

  // Study leaf timer & single ref-backed keydown listener.
  assert.doesNotMatch(studyTsx, /const \[elapsedSec, setElapsedSec\]/);
  assert.match(studyTsx, /const keyStateRef = useRef\(/);
  assert.match(studyHeader, /const CardElapsedTimer = memo\(function CardElapsedTimer/);

  // Cached getScreenCTM in MetallicOruBrand.
  assert.match(oruBrand, /cachedInverseCtm/);
  assert.match(oruBrand, /pointerenter/);

  // Safe CSS containment: layout+style on .csb-scroll & .home-section; style-only on .note-pane-box (preserves fixed overlays).
  assert.match(indexCss, /\.csb-scroll \{[^}]*contain: layout style;/);
  assert.match(indexCss, /\.home-section \{[^}]*contain: layout style;/);
  assert.match(indexCss, /\.notes-split\.is-multi \.note-pane-box \{[^}]*contain: style;/);
});
