import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beginShellMotion, isShellMoving, onShellMotion, pulseShellMotion } from "../web/src/lib/shell-motion.ts";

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
  const indexCss = readWeb("index.css");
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
