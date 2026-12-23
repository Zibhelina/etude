import assert from "node:assert/strict";
import { test } from "node:test";
import { collectPrecacheAssets } from "../src/browser/vite.config.ts";

test("offline installation includes the initial routes and their static dependencies", () => {
  const assets = collectPrecacheAssets({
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
  }, "/app/");
  assert.deepEqual(
    assets,
    ["course.js", "cover.webp", "desktop-home.js", "desktop-notes.js", "editor.js", "field.js", "home-horizon.webp", "icon.webp", "item-editor.js", "panel.js", "plugin.js", "tick.mp3", "types.js", "winter-greeting.js"].map((name) => `/app/assets/${name}`),
  );
});
