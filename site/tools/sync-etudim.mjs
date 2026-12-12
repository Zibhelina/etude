// Refresh the vendored ESM from a checkout of @zibhelina/etude-widgets (cf0a0163).
// node site/tools/sync-etudim.mjs /path/to/etude-widgets
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const widgets = resolve(process.argv[2]);
const { build } = createRequire(join(widgets, "package.json"))("esbuild");
const licenses = ["LICENSE", "node_modules/three/LICENSE", "node_modules/earcut/LICENSE"]
  .map((file) => readFileSync(join(widgets, "packages/manim", file), "utf8"))
  .join("\n");

// Import the engine's leaves. The graphing and text barrels also register MathJax and its fonts.
await build({
  stdin: {
    resolveDir: widgets,
    contents: `
      export { Scene } from "./packages/manim/src/core/Scene.ts";
      export { VMobject } from "./packages/manim/src/core/VMobject.ts";
      export { Line } from "./packages/manim/src/mobjects/geometry/Line.ts";
      export { Polygon } from "./packages/manim/src/mobjects/geometry/Polygon.ts";
      export { TrueDot, GlowDot } from "./packages/manim/src/mobjects/point/GlowDot.ts";
      export { readEtudeManimPalette, watchEtudeTheme } from "./src/manim/theme.ts";
    `,
  },
  banner: { js: `/*! @license @zibhelina/etude-widgets (MIT)\n${licenses}*/` },
  format: "esm",
  bundle: true,
  minify: true,
  outfile: join(import.meta.dirname, "../etudim/engine.js"),
});
