// Builds the Etude core for the browser: the same src/core, with node:* modules swapped for the
// shims in ./shims, plus the web app wired to it (index.html). `npm run build:browser` writes
// dist-browser/: the whole app as static files, and harness.html, a test page for the core alone.
import { build, defineConfig, type Plugin } from "vite";
import { appChunkGroups, inlineAsset } from "../../web/vite.config.ts";
import react from "@vitejs/plugin-react";
import { excalidrawLocalFonts } from "../../web/vite-excalidraw.ts";
import { enDatabaseLocaleSplit } from "../../web/vite-locale-split.ts";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const unavailable = here("./shims/unavailable.ts");
// The web edition on the site is served from a path (VITE_APP_BASE=/app → etude.study/app/); the
// phone apps load it from the bundle root. Relative URLs break reloads on /types/:id and /plugin/:id.
const webBase = (process.env.VITE_APP_BASE ?? "").replace(/\/+$/, "");

// Tailwind scans for class names from the Vite root (src/browser here). Point the app's stylesheet
// at the web app's sources too, without editing web/src/index.css.
const scanWebApp = {
  name: "etude-scan-web-app",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (id.split("?")[0].endsWith("/web/src/index.css")) return `${code}\n@source "./";\n`;
  },
};

const omitTerminal = {
  name: "etude-omit-terminal",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    // Inline the null browser shim so the palette's memoized commands can be folded away.
    if (/\/web\/src\/components\/deck-finder(?:-panel)?\.tsx$/.test(id)) return code.replaceAll("useTerminal()", "null");
    if (!/\/i18n\/locales\/[\w-]+\.json$/.test(id)) return;
    const catalog = JSON.parse(code) as Record<string, unknown>;
    for (const key of Object.keys(catalog)) {
      if (key === "terminal" || key.startsWith("terminal.")) delete catalog[key];
    }
    return JSON.stringify(catalog);
  },
};

type BundleItem = {
  type?: string;
  fileName?: string;
  originalFileNames?: string[];
  isEntry?: boolean;
  facadeModuleId?: string | null;
  imports?: string[];
  dynamicImports?: string[];
  viteMetadata?: { importedCss?: Set<string>; importedAssets?: Set<string> };
  source?: string | Uint8Array;
};

/** Collects the core boot, study, and offline-first note/viewer assets to precache in sw.js. */
export function collectPrecacheAssets(bundle: Record<string, BundleItem>, base: string): string[] {
  const prefix = base.replace(/\/+$/, "");
  const files = new Set<string>();
  const addChunk = (fileName: string) => {
    if (files.has(fileName)) return;
    const item = bundle[fileName];
    if (!item || item.type !== "chunk") return;
    files.add(fileName);
    for (const imp of item.imports ?? []) addChunk(imp);
    for (const css of item.viteMetadata?.importedCss ?? []) files.add(css);
    for (const asset of item.viteMetadata?.importedAssets ?? []) {
      if (/\.(css|wasm|mp3)$|\/(?:KaTeX_|Assistant-).*\.woff2$|\/pdf\.worker\..*\.mjs$/i.test(asset)) files.add(asset);
    }
  };
  for (const [name, item] of Object.entries(bundle)) {
    // The first page load can finish before the worker takes control. Keep everyday
    // destinations available offline even if their lazy imports escaped that first fetch.
    const source = item.facadeModuleId?.replaceAll("\\", "/") ?? "";
    const core = /\/web\/src\/(?:main|lib\/storekit|components\/(?:deck-finder-panel|app-context-menu|chat-sidebar|onboarding-tour|feedback-form|ai-consent|golden-ticket|phone-decks-sheets|note-graph|minimi-chat|home-shelf|desktop-home|desktop-notes|card-composer|agent-panel|winter-greeting|item-editor|lecture|phone-home|phone-drawer|phone-decks|phone-ask|phone-ask-popup|phone-ask-starters|update-popup|update-inbox-row|update-details)|editor\/note-editor|pages\/(?:decks|notes|study|embed|deck|deck-home|browse|more|types|stats|agenda|watch|settings|market|etudex|agent-graph|courses?|games|plugin-screen))\.(?:tsx?|ts)$/.test(source);
    // A local note can be opened for the first time without a connection.
    // Include the viewers and syntax parsers, but keep diagram tools and translations lazy.
    const viewer = source.endsWith("/web/src/editor/canvas-excalidraw.tsx")
      || /\/@excalidraw\/excalidraw\/dist\/prod\/(?:index\.(js|css)|locales\/en-\w+\.js)$/.test(source)
      || /\/(?:browser-fs-access\/dist\/(?:directory-open|file-open|file-save)-|canvas-roundrect-polyfill\/)/.test(source)
      || /\/pdfjs-dist\/build\/pdf(?:\.worker\.min)?\.mjs(?:\?url)?$/.test(source)
      || source.includes("/@codemirror/lang-");
    if (item.type === "chunk" && (item.isEntry || core || viewer)) addChunk(name);
  }
  const workerQueue: string[] = [];
  for (const [name, item] of Object.entries(bundle)) {
    if (item.type !== "asset") continue;
    // A populated library can show any built-in covers, icons, market/course/game covers, game voice sprites, and winter backdrops on its first visit.
    if (item.originalFileNames?.some((path) => /(?:^|\/)(?:assets\/(?:(?:deck-(?:icons|skins)|market-covers|winter|games)\/[^/]+|games\/[^/]+\/capsule|home-horizon)|examples\/courses\/[^/]+\/media\/cover)\.webp$|assets\/games\/[^/]+\.mp3$/.test(path.replaceAll("\\", "/")))) files.add(name);
    if (/(^|\/)sqlite3[^/]*\.wasm$/i.test(name)) files.add(name);
    if (/(^|\/)worker(?:-[^/]*)?\.js$/i.test(name)) workerQueue.push(name);
  }
  const seenAssets = new Set<string>();
  while (workerQueue.length) {
    const cur = workerQueue.shift()!;
    if (seenAssets.has(cur)) continue;
    seenAssets.add(cur);
    const item = bundle[cur];
    if (!item) continue;
    if (item.type === "chunk") {
      addChunk(cur);
      continue;
    }
    files.add(cur);
    if (!cur.endsWith(".js")) continue;
    const text = typeof item.source === "string" ? item.source : item.source ? new TextDecoder().decode(item.source) : "";
    const dir = cur.includes("/") ? cur.slice(0, cur.lastIndexOf("/") + 1) : "";
    for (const m of text.matchAll(/(["'`])(\.?\/[^"'`\s]+\.(?:js|wasm|css))\1/g)) {
      const ref = m[2];
      if (!ref.startsWith("./") && !ref.startsWith(prefix + "/")) continue;
      const target = ref.startsWith("./") ? dir + ref.slice(2) : ref.slice(prefix.length + 1);
      if (bundle[target] && !seenAssets.has(target)) workerQueue.push(target);
    }
  }
  return [...files].sort().map((f) => `${prefix}/${f.replace(/^\/+/, "")}`);
}

export function renderServiceWorker(template: string, base: string, bundle: Record<string, BundleItem>): string {
  const prefix = base.replace(/\/+$/, "");
  const precache = collectPrecacheAssets(bundle, prefix);
  // Canvas text uses local public files outside Vite's import graph.
  const fonts = readdirSync(here("../../web/public/excalidraw/fonts"), { recursive: true, encoding: "utf8" });
  for (const font of fonts.sort()) {
    if (font.endsWith(".woff2")) precache.push(`${prefix}/excalidraw/fonts/${font.replaceAll("\\", "/")}`);
  }
  // Precache kit/kit.js so offline code/free card frames never fail to load the editor kit.
  const kitUrl = `${prefix}/kit/kit.js`;
  if (!precache.includes(kitUrl)) precache.push(kitUrl);
  // A change confined to the HTML, kit/kit.js, or an unversioned boot file needs a new worker too.
  const kitSource = bundle["kit/kit.js"]?.source ?? readFileSync(here("../../web/src/editor/kit.ts"));
  const buildId = createHash("sha256")
    .update(template)
    .update(bundle["index.html"]?.source ?? readFileSync(here("./index.html")))
    .update(readFileSync(here("./csp-boot.js")))
    .update(readFileSync(here("../../web/public/theme-boot.js")))
    .update(readFileSync(here("../../web/public/etude-logo-fold.js")))
    .update(kitSource)
    .update([...Object.keys(bundle).sort(), ...precache].join("\n"))
    .digest("hex").slice(0, 12);
  const entry = Object.keys(bundle).find((file) => bundle[file].isEntry && bundle[file].facadeModuleId?.replaceAll("\\", "/").endsWith("/index.html"));
  if (!entry) throw new Error("Missing browser entry for index.html");
  const catalogs: Record<string, string[]> = {};
  for (const [name, item] of Object.entries(bundle)) {
    if (item.type !== "chunk") continue;
    const source = item.facadeModuleId?.replaceAll("\\", "/") ?? "";
    const locale = source.match(/\/i18n\/locales\/([\w-]+)\.json$/)?.[1];
    const board = source.match(/\/@excalidraw\/excalidraw\/dist\/prod\/locales\/([a-z]{2}-[A-Z]{2})-\w+\.js$/)?.[1];
    if (locale) (catalogs[locale] ??= []).push(`${base}/${name}`);
    if (board) {
      // Match both the full regional tag (pt-BR) and a base language (ja → ja-JP).
      (catalogs[board] ??= []).push(`${base}/${name}`);
      (catalogs[board.split("-")[0]] ??= []).push(`${base}/${name}`);
    }
  }
  return template
    .replace(/__BASE__/g, base)
    .replace(/__ENTRY__/g, `${base}/${entry}`)
    .replace(/__BUILD__/g, buildId)
    .replace("const CATALOGS = /*__CATALOGS__*/ {};", () => `const CATALOGS = ${JSON.stringify(catalogs)};`)
    .replace("const PRECACHE = /*__PRECACHE__*/ [];", () => `const PRECACHE = ${JSON.stringify(precache)};`);
}

// The web edition is also an installable app (Add to Home Screen) that opens offline: a manifest
// scoped to its path, and the service worker in ./sw.js, stamped with this build's id and core precache list.
const webEdition: Plugin = {
  name: "etude-web-edition",
  apply: "build",
  transformIndexHtml(html) {
    if (!webBase) return html;
    const links = `<link rel="manifest" href="${webBase}/app.webmanifest" />\n    <link rel="apple-touch-icon" href="${webBase}/apple-touch-icon.png" />\n  </head>`;
    return html.replace("</head>", () => links);
  },
  // Vite removes empty CSS proxy chunks during generateBundle. A single missing URL
  // rejects the entire offline install, so collect the final bundle after that pass.
  generateBundle: {
    order: "post",
    handler(_, bundle) {
      if (!webBase) return;
      const sw = renderServiceWorker(readFileSync(here("./sw.js"), "utf8"), webBase, bundle as Record<string, BundleItem>);
      this.emitFile({ type: "asset", fileName: "sw.js", source: sw });
      const manifest = {
        name: "Etude",
        short_name: "Etude",
        description: "Practice anything: flashcards that check your answers.",
        id: `${webBase}/`,
        start_url: `${webBase}/`,
        scope: `${webBase}/`,
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [
          { src: `${webBase}/apple-touch-icon.png`, sizes: "180x180", type: "image/png" },
          { src: `${webBase}/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
        ],
      };
      this.emitFile({ type: "asset", fileName: "app.webmanifest", source: JSON.stringify(manifest, null, 2) + "\n" });
    },
  },
};

// The app page's Content-Security-Policy (./csp-boot.js), first in <head> so it covers everything
// after it, in the web edition and the phone apps alike. Not in `vite dev`, whose inline React
// preamble it would block.
const appCsp: Plugin = {
  name: "etude-app-csp",
  apply: "build",
  transformIndexHtml(html, ctx) {
    if (!/[\\/]index\.html$/.test(ctx.filename)) return html;
    const src = `${webBase}/csp-boot.js`;
    return html.replace(/<meta charset="UTF-8" \/>\n/, (m) => `${m}    <script src="${src}"></script>\n`);
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "csp-boot.js", source: readFileSync(here("./csp-boot.js"), "utf8") });
  },
};

// The editor kit (code and markdown editors) next to the app, at kit/kit.js: card frames here have no
// server to import it from, so card-frame.tsx hands it to them (see frame-shim.js). One file, because
// a frame imports it from a blob URL, where relative imports of other chunks can't resolve.
const editorKit: Plugin = {
  name: "etude-editor-kit",
  apply: "build",
  // For the web edition (VITE_APP_BASE set), emit kit/kit.js into the bundle before webEdition's
  // post generateBundle runs so sw.js folds its exact bytes into buildId and precaches it.
  async generateBundle() {
    if (!webBase) return;
    process.env.ETUDE_KIT_SINGLE = "1";
    const built = await build({
      configFile: here("../../web/vite.kit.config.ts"),
      logLevel: "warn",
      build: { write: false },
    });
    const outputs = Array.isArray(built) ? built : [built];
    const kitChunk = outputs
      .flatMap((o) => ("output" in o ? o.output : []))
      .find((item) => item.fileName === "kit.js");
    if (!kitChunk) throw new Error("Missing built kit/kit.js output");
    const source = kitChunk.type === "chunk" ? kitChunk.code : kitChunk.source;
    this.emitFile({ type: "asset", fileName: "kit/kit.js", source });
  },
  async writeBundle(options: { dir?: string }) {
    if (webBase) return;
    process.env.ETUDE_KIT_SINGLE = "1";
    await build({ configFile: here("../../web/vite.kit.config.ts"), logLevel: "warn", build: { outDir: `${options.dir}/kit` } });
  },
};

export default defineConfig({
  root: here("."),
  base: `${webBase}/`,
  plugins: [excalidrawLocalFonts(), scanWebApp, omitTerminal, enDatabaseLocaleSplit(), react(), tailwindcss(), webEdition, appCsp, editorKit],
  publicDir: here("../../web/public"),
  resolve: {
    alias: [
      { find: /^(?:@\/components\/terminal-host|\.\/(?:routes-)?terminal\.ts)$/, replacement: here("./shims/terminal.ts") },
      { find: /^@\//, replacement: here("../../web/src") + "/" },
      { find: /^node:fs$/, replacement: here("./shims/fs.ts") },
      { find: /^node:fs\/promises$/, replacement: here("./shims/fs-promises.ts") },
      { find: /^node:path$/, replacement: "pathe" },
      { find: /^node:url$/, replacement: here("./shims/url.ts") },
      { find: /^node:os$/, replacement: here("./shims/os.ts") },
      { find: /^node:crypto$/, replacement: here("./shims/crypto.ts") },
      { find: /^node:zlib$/, replacement: here("./shims/zlib.ts") },
      { find: /^node:module$/, replacement: here("./shims/module.ts") },
      { find: /^node:util$/, replacement: here("./shims/util.ts") },
      { find: /^node:(child_process|dns(?:\/promises)?|http|net|sqlite)$/, replacement: unavailable },
      { find: /^@jitl\/quickjs-wasmfile-(debug-sync|debug-asyncify|release-asyncify)$/, replacement: here("./shims/quickjs-unused.ts") },
    ],
  },
  // Vite swaps a bare `process.env` for `{}`, so the core's `process.env[name]` (API keys, see
  // worker-core.ts) would always be empty. Point it at the object shims/globals.ts creates instead.
  define: { __ETUDE_BROWSER__: "true", "process.env": "globalThis.process.env", "process.env.NODE_ENV": JSON.stringify("production"), "import.meta.env.VITE_APP_BASE": JSON.stringify(webBase) },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  server: { fs: { allow: [here("../..")] }, headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
  build: {
    outDir: process.env.ETUDE_BROWSER_OUT ?? here("../../dist-browser"),
    emptyOutDir: true,
    assetsInlineLimit: inlineAsset,
    target: "es2022",
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      // Make the dynamic app entry eligible for $initial grouping without importing it before storage is ready.
      input: {
        index: here("./index.html"),
        main: here("../../web/src/main.tsx"),
        ...(!webBase && { harness: here("./harness.html") }),
      },
      output: {
        codeSplitting: {
          groups: [
            // Capture the bootstrap's static dependencies (Capacitor, transport and preload helper) first.
            {
              name: "bootstrap",
              tags: ["$initial"],
              test: /[\\/]src[\\/]browser[\\/](?:client|android-documents|native-shell|storage-check)\.ts$|vite[\\/](?:preload-helper|modulepreload-polyfill)/,
              priority: 50,
            },
            ...appChunkGroups,
          ],
        },
      },
    },
  },
});
