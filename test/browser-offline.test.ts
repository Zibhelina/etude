import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { collectPrecacheAssets, renderServiceWorker } from "../src/browser/vite.config.ts";

test("offline installation includes the initial routes and their static dependencies", () => {
  const bundle = {
    "assets/main.js": { type: "chunk", isEntry: true, facadeModuleId: "/repo/src/browser/index.html" },
    "assets/types.js": { type: "chunk", facadeModuleId: "/repo/web/src/pages/types.tsx", imports: ["assets/field.js"] },
    "assets/field.js": { type: "chunk", viteMetadata: { importedAssets: new Set(["assets/tick.mp3"]) } },
    "assets/editor.js": { type: "chunk", facadeModuleId: "C:/repo/web/src/components/card-composer.tsx" },
    "assets/item-editor.js": { type: "chunk", facadeModuleId: "/repo/web/src/components/item-editor.tsx" },
    "assets/desktop-home.js": { type: "chunk", facadeModuleId: "/repo/web/src/components/desktop-home.tsx" },
    "assets/desktop-notes.js": { type: "chunk", facadeModuleId: "/repo/web/src/components/desktop-notes.tsx" },
    "assets/winter-greeting.js": { type: "chunk", facadeModuleId: "/repo/web/src/components/winter-greeting.tsx" },
    "assets/panel.js": { type: "chunk", facadeModuleId: "C:\\repo\\web\\src\\components\\agent-panel.tsx" },
    "assets/course.js": { type: "chunk", facadeModuleId: "/repo/web/src/pages/course.tsx" },
    "assets/plugin.js": { type: "chunk", facadeModuleId: "/repo/web/src/pages/plugin-screen.tsx" },
    "assets/optional.js": { type: "chunk", facadeModuleId: "/repo/web/src/pages/canvas.tsx" },
    "assets/cover.webp": { type: "asset", originalFileNames: ["../../web/src/assets/deck-skins/crane-moon.webp"] },
    "assets/icon.webp": { type: "asset", originalFileNames: ["web\\src\\assets\\deck-icons\\math.webp"] },
    "assets/home-horizon.webp": { type: "asset", originalFileNames: ["web/src/assets/home-horizon.webp"] },
    "assets/optional.webp": { type: "asset", originalFileNames: ["web/src/assets/minimi/idle.webp"] },
  };
  const assets = collectPrecacheAssets(bundle, "/app/");
  assert.deepEqual(
    assets,
    ["course.js", "cover.webp", "desktop-home.js", "desktop-notes.js", "editor.js", "field.js", "home-horizon.webp", "icon.webp", "item-editor.js", "main.js", "panel.js", "plugin.js", "tick.mp3", "types.js", "winter-greeting.js"].map((name) => `/app/assets/${name}`),
  );

  const sw = renderServiceWorker(readFileSync(new URL("../src/browser/sw.js", import.meta.url), "utf8"), "/app", bundle);
  const m = sw.match(/const PRECACHE = (\[[^\n]+\]);/);
  assert.ok(m, "rendered sw.js must embed PRECACHE");
  const precache = JSON.parse(m[1]) as string[];
  assert.ok(precache.includes("/app/kit/kit.js"), "kit/kit.js must be precached for offline card frames");
});
