// Builds what a card frame needs when there is no server to load it from: the card runtime (with
// marked, KaTeX and mathexpr) as one classic script, the base stylesheet without KaTeX's embedded
// fonts, and KaTeX's woff2 @font-face rules in a separate stylesheet loaded on demand by math cards.
// Output: src/browser/gen/frame-runtime.js, frame.css, and katex-fonts.css (gitignored, rebuilt by build:browser).
import { build } from "vite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const out = join(here, "..", "gen");
const require = createRequire(import.meta.url);
const katexDist = join(dirname(require.resolve("katex/package.json")), "dist");
mkdirSync(out, { recursive: true });

await build({
  configFile: false,
  logLevel: "warn",
  resolve: {
    alias: [
      { find: /^\.\/vendor\/marked\.js$/, replacement: join(dirname(require.resolve("marked/package.json")), "lib", "marked.esm.js") },
      { find: /^\.\/vendor\/katex\.js$/, replacement: join(katexDist, "katex.mjs") },
    ],
  },
  build: {
    outDir: out,
    emptyOutDir: false,
    write: true,
    minify: true,
    lib: { entry: join(root, "runtime", "runtime.js"), formats: ["iife"], name: "EtudeRuntime", fileName: () => "frame-runtime.js" },
  },
});

// Split KaTeX's @font-face rules (inlined woff2 data URLs, ~340 KB) out of the base card CSS so
// non-math cards don't pay to parse them on every frame. Math cards inject katex-fonts.css on demand.
const katexRaw = readFileSync(join(katexDist, "katex.min.css"), "utf8");
const fontFaceRe = /@font-face\s*\{[^}]*\}/g;
const katexFaces = katexRaw.match(fontFaceRe) ?? [];
if (!katexFaces.length) throw new Error("Expected KaTeX @font-face rules in katex.min.css");
const katexFontsCss = katexFaces
  .join("\n")
  .replace(/src:url\(fonts\/([\w-]+)\.woff2\) format\("woff2"\)(,url\([^)]*\) format\("[^"]*"\))*/g, (_, f) => {
    const b64 = readFileSync(join(katexDist, "fonts", `${f}.woff2`)).toString("base64");
    return `src:url(data:font/woff2;base64,${b64}) format("woff2")`;
  });
const katexLayoutCss = katexRaw.replace(fontFaceRe, "");
const css = [katexLayoutCss, readFileSync(join(root, "runtime", "card.css"), "utf8"), readFileSync(join(root, "runtime", "code.css"), "utf8")].join("\n");
writeFileSync(join(out, "frame.css"), css);
writeFileSync(join(out, "katex-fonts.css"), katexFontsCss);
const js = readFileSync(join(out, "frame-runtime.js"), "utf8");
const leftover = (katexFontsCss.match(/url\(fonts/g) ?? []).length + (katexLayoutCss.match(/url\(fonts/g) ?? []).length;
console.log(
  `frame runtime ${(js.length / 1024).toFixed(0)} KB, css ${(css.length / 1024).toFixed(0)} KB, katex fonts ${(katexFontsCss.length / 1024).toFixed(0)} KB, fonts left as urls: ${leftover}`,
);
if (leftover > 0) throw new Error(`KaTeX fonts left as relative urls: ${leftover}`);
