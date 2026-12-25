import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ETUDIM_SPEC_KINDS,
  isEtudimSpecKind,
  resolveEtudimConfig,
} from "../web/src/pages/course/widgets/etudim-spec.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relPath: string) => readFileSync(join(ROOT, relPath), "utf8");

describe("course v2 player foundation", () => {
  it("validates all 8 declarative Etudim spec kinds and rejects malformed configs", () => {
    const expectedKinds = ["tree", "graph", "plane", "trace", "plot", "surface3d", "equation", "manim"];
    assert.deepEqual([...ETUDIM_SPEC_KINDS].sort(), [...expectedKinds].sort());

    for (const kind of expectedKinds) {
      assert.equal(isEtudimSpecKind(kind), true);
      const spec = { kind, title: `Demo ${kind}` };
      const res = resolveEtudimConfig({ spec });
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.kind, kind);
        assert.strictEqual(res.spec, spec, "clean spec preserves referential stability");
        assert.equal(res.height, undefined, "auto-sizes iframe when no explicit frame height is provided");
      }
    }

    // Trims surrounding whitespace on kind without mutating caller spec.
    const spaced = { kind: "  plot  ", fn: "sin(x)" };
    const trimmed = resolveEtudimConfig({ spec: spaced });
    assert.equal(trimmed.ok, true);
    if (trimmed.ok) {
      assert.equal(trimmed.kind, "plot");
      assert.equal(trimmed.spec.kind, "plot");
      assert.equal(spaced.kind, "  plot  ");
    }

    // Explicit frame height clamping & precedence (`frameHeight` > `height`).
    const withHeight = resolveEtudimConfig({ spec: { kind: "graph" }, height: 340.4 });
    assert.equal(withHeight.ok, true);
    if (withHeight.ok) assert.equal(withHeight.height, 340);

    const clampedLow = resolveEtudimConfig({ spec: { kind: "tree" }, height: 40 });
    assert.equal(clampedLow.ok, true);
    if (clampedLow.ok) assert.equal(clampedLow.height, 120);

    const clampedHigh = resolveEtudimConfig({ spec: { kind: "surface3d" }, frameHeight: 9000, height: 300 });
    assert.equal(clampedHigh.ok, true);
    if (clampedHigh.ok) assert.equal(clampedHigh.height, 1800);

    const badHeight = resolveEtudimConfig({ spec: { kind: "plot" }, height: Number.NaN });
    assert.equal(badHeight.ok, true);
    if (badHeight.ok) assert.equal(badHeight.height, undefined);

    // Invalid configs fail cleanly.
    assert.deepEqual(resolveEtudimConfig(undefined), { ok: false, reason: "missing-spec" });
    assert.deepEqual(resolveEtudimConfig({}), { ok: false, reason: "missing-spec" });
    assert.deepEqual(resolveEtudimConfig({ spec: null }), { ok: false, reason: "missing-spec" });
    assert.deepEqual(resolveEtudimConfig({ spec: [] }), { ok: false, reason: "missing-spec" });
    assert.deepEqual(resolveEtudimConfig({ spec: "plot" }), { ok: false, reason: "missing-spec" });
    assert.deepEqual(resolveEtudimConfig({ spec: {} }), { ok: false, reason: "missing-kind" });
    assert.deepEqual(resolveEtudimConfig({ spec: { kind: "   " } }), { ok: false, reason: "missing-kind" });
    assert.deepEqual(resolveEtudimConfig({ spec: { kind: 42 } }), { ok: false, reason: "missing-kind" });
    assert.deepEqual(resolveEtudimConfig({ spec: { kind: "unknown-kind" } }), {
      ok: false,
      reason: "unsupported-kind",
      kind: "unknown-kind",
    });
  });

  it("exports SpecWidget cleanly and wires modular lazy course widget & mini-game registries", () => {
    const agentWidgets = read("web/src/components/agent-rich/widgets.tsx");
    assert.match(agentWidgets, /export function SpecWidget\(/);
    assert.match(agentWidgets, /export const DECLARATIVE_SPEC_KINDS\b/);

    const widgetIndex = read("web/src/pages/course/widgets/index.tsx");
    assert.match(widgetIndex, /\bSuspense\b/);
    assert.match(widgetIndex, /\blazy\b/);
    assert.match(widgetIndex, /Object\.hasOwn\(COURSE_WIDGET_REGISTRY/);
    assert.doesNotMatch(widgetIndex, /^import\s+\{[^}]*\}\s+from\s+["']\.\/(calc|chem)-widgets["']/m);
    for (const key of [
      "etudim",
      "limit-zoom",
      "derivative-tangent",
      "riemann-integral",
      "ftc-accumulator",
      "atom-builder",
      "periodic-trends",
      "bond-polarity",
      "ph-titration",
    ]) {
      assert.match(widgetIndex, new RegExp(`["']?${key}["']?\\s*:`), `widget registry missing ${key}`);
    }

    const gamesIndex = read("web/src/pages/course/blocks/games.tsx");
    assert.match(gamesIndex, /\bSuspense\b/);
    assert.match(gamesIndex, /\blazy\b/);
    assert.match(gamesIndex, /Object\.hasOwn\(COURSE_GAME_REGISTRY/);
    assert.doesNotMatch(gamesIndex, /^import\s+\{[^}]*\}\s+from\s+["']\.\/game-/m);
    for (const key of ["slope-slicer", "area-forge", "equation-balancer", "compound-forge"]) {
      assert.match(gamesIndex, new RegExp(`["']${key}["']\\s*:`), `game registry missing ${key}`);
    }
  });

  it("enforces cross-device video playsInline, scrollable KaTeX, touch targets, and figure styling", () => {
    const videoPlayer = read("web/src/pages/course/blocks/video-player.tsx");
    assert.match(videoPlayer, /<video[\s\S]*?\bplaysInline\b/);
    assert.match(videoPlayer, /\bonPointerCancel=/);

    const playerCss = read("web/src/pages/course/player.css");
    assert.match(playerCss, /\.cv2-block-md \.katex-display[\s\S]*?\.cb-solution \.katex-display[\s\S]*?\.cv2-callout \.katex-display[\s\S]*?overflow-x:\s*auto;[\s\S]*?overflow-y:\s*hidden;[\s\S]*?max-width:\s*100%;[\s\S]*?-webkit-overflow-scrolling:\s*touch;/);
    assert.match(playerCss, /\.cv2-figure\s*\{[\s\S]*?border:\s*1px solid var\(--border\);/);
    assert.doesNotMatch(playerCss, /\.cv2-figure[^{]*\{[^}]*border-left:/);

    const widgetsCss = read("web/src/pages/course/widgets/widgets.css");
    assert.match(widgetsCss, /svg\.cw-svg[\s\S]*?touch-action:\s*pan-y;/);
    assert.match(widgetsCss, /\.cw-stage-interactive\s*\{[\s\S]*?touch-action:\s*none;/);
    assert.match(widgetsCss, /\.cw-metrics\b/);
    assert.match(widgetsCss, /@media \(max-width:\s*640px\)/);
    assert.match(widgetsCss, /min-height:\s*44px;/);

    const blocksCss = read("web/src/pages/course/blocks/blocks.css");
    assert.match(blocksCss, /@media \(pointer:\s*coarse\)[\s\S]*?\.cb-video-icon-btn[\s\S]*?min-height:\s*44px;/);
    assert.match(blocksCss, /\[data-device="phone"\]\s+\.cb-video-icon-btn[\s\S]*?min-height:\s*44px;/);
  });

  it("preserves quiz-deck inline math, mobile scroll-margins, scrollable tabs, kicker ellipsis, and Inter prose hyphenation", () => {
    const overview = read("web/src/pages/course/player-overview.tsx");
    assert.match(overview, /cv2-deck-card-title">\s*<InlineMathText text=\{deck\.title\}/);
    assert.match(overview, /cv2-deck-card-desc">\s*<InlineMathText text=\{deck\.description\}/);

    const deckBlock = read("web/src/pages/course/blocks/deck-block.tsx");
    assert.match(deckBlock, /cb-title">\s*<InlineMathText text=\{title\}/);
    assert.match(deckBlock, /cb-subtitle">\s*<InlineMathText text=\{description\}/);

    const coursesCss = read("web/src/pages/courses.css");
    assert.match(coursesCss, /\.crs-kicker\s*\{[^}]*display:\s*block;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s);
    assert.match(coursesCss, /\.crs-chips\s*\{[^}]*mask-image:\s*linear-gradient\(/s);
    assert.doesNotMatch(coursesCss, /\.crs-page\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s);

    const playerCss = read("web/src/pages/course/player.css");
    assert.doesNotMatch(playerCss, /\.cv2-root\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s);
    assert.match(playerCss, /\.cv2-block-md\s*\{[^}]*scroll-margin-top:\s*72px;/s);
    assert.match(playerCss, /\.cv2-figure\s*\{[^}]*scroll-margin-top:\s*72px;/s);

    const widgetsCss = read("web/src/pages/course/widgets/widgets.css");
    assert.match(widgetsCss, /\.cw-root\s*\{[^}]*scroll-margin-top:\s*72px;/s);
    assert.match(widgetsCss, /\[data-device="phone"\]\s+\.cw-tabs\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;/s);
    assert.match(widgetsCss, /@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.cw-tabs\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;/s);

    const blocksCss = read("web/src/pages/course/blocks/blocks.css");
    assert.match(blocksCss, /\.cb-block\s*\{[^}]*scroll-margin-top:\s*72px;/s);
  });
});
