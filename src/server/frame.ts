// Builds the HTML document a card renders in. The document is served from its own route and
// loaded into an iframe with `sandbox="allow-scripts"` (no same-origin), so a card's code can't
// read the app, its cookies or the API. It talks to the app only through postMessage.
import type { CardTypeDef, Template } from "../core/model.ts";
import { esc } from "./frame-html.ts";

export { pluginControllerFrame, pluginCsp, pluginViewFrame } from "./frame-plugin.ts";
export { courseCsp, courseFrame } from "./frame-course.ts";

/** What a card needs to find its type's assets: the type id and each asset's content hash. */
export interface FrameAssets {
  type: string;
  files: { name: string; hash: string }[];
}

/**
 * The frame's Content-Security-Policy: a card's code may load the runtime, KaTeX, its type's assets
 * and collection media from the Etude server, and data:/blob: URLs it makes itself, and nothing
 * else. That keeps a Market card type from sending what the user studies or types to another host.
 */
export function frameCsp(base: string): string {
  let origin: string;
  let baseUri: string;
  try {
    const u = new URL(base);
    origin = u.origin;
    // Capacitor's capacitor://localhost/ parses with an opaque "null" origin; keep resource
    // directives locked to 'none', while allowing the shell's own scheme+host in base-uri so
    // <base href="capacitor://localhost/"> isn't blocked in WKWebView.
    baseUri =
      origin !== "null"
        ? origin
        : u.protocol === "capacitor:" && u.host && !/[\s;,'"]/.test(u.host)
          ? `${u.protocol}//${u.host}`
          : "'none'";
  } catch {
    // A relative base (the static website's prebuilt frames) is served from the page's own origin.
    origin = "'self'";
    baseUri = "'self'";
  }
  const self = origin === "null" ? "'none'" : origin;
  return [
    "default-src 'none'",
    `script-src ${self} 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:`,
    `style-src ${self} 'unsafe-inline'`,
    `img-src ${self} data: blob:`,
    `media-src ${self} data: blob:`,
    `font-src ${self} data:`,
    `connect-src ${self} data: blob:`,
    `worker-src ${self} blob:`,
    "frame-src 'none'",
    "form-action 'none'",
    `base-uri ${baseUri}`,
  ].join("; ");
}

/**
 * HTTP Content-Security-Policy for `/frame-doc/:id` documents (HtmlFrame widgets and unsaved card previews).
 * Enforced at the HTTP header level so unclosed HTML comments or leading markup can never bypass CSP,
 * while individual documents' stricter `<meta>` CSPs continue to narrow it further.
 */
export function frameDocCsp(base: string): string {
  let origin: string;
  let baseUri: string;
  try {
    const u = new URL(base);
    origin = u.origin;
    baseUri =
      origin !== "null"
        ? origin
        : u.protocol === "capacitor:" && u.host && !/[\s;,'"]/.test(u.host)
          ? `${u.protocol}//${u.host}`
          : "'none'";
  } catch {
    origin = "'self'";
    baseUri = "'self'";
  }
  const self = origin === "null" ? "'none'" : origin;
  return [
    "sandbox allow-scripts allow-pointer-lock",
    "default-src 'none'",
    `script-src ${self} 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https: blob: data:`,
    `style-src ${self} 'unsafe-inline' https:`,
    `img-src ${self} data: blob: https:`,
    `media-src ${self} data: blob: https:`,
    `font-src ${self} data: https:`,
    `connect-src ${self} https: data: blob:`,
    `worker-src ${self} blob:`,
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    `base-uri ${baseUri}`,
  ].join("; ");
}

export function cardFrame(def: CardTypeDef, base: string, assets?: FrameAssets): string {
  const js = def.template.js ?? "";
  const assetMap = { type: assets?.type ?? def.id, files: Object.fromEntries((assets?.files ?? []).map((f) => [f.name, f.hash])) };
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${frameCsp(base)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="${base}">
<link rel="stylesheet" href="${base}runtime/vendor/katex.css">
<link rel="stylesheet" href="${base}runtime/card.css">
<link rel="stylesheet" href="${base}runtime/code.css">
<style id="etude-theme"></style>
<style>${esc(def.template.css ?? "")}</style>
</head>
<body data-mode="answer">
<div id="card"></div>
<script type="module">
import { boot } from "${base}runtime/runtime.js";
const template = ${JSON.stringify(def.template.html).replace(/</g, "\\u003c")};
boot(async (etude) => {
  const std = {
    normalize: (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/\\s+/g, " ").trim(),
  };
${esc(js)}
}, template, ${JSON.stringify(assetMap).replace(/</g, "\\u003c")});
</script>
</body>
</html>`;
}

/**
 * Sandboxed frame for a custom Deck Home (`home.html` / `home.css` / `home.js`).
 * Same opaque origin and strict Content-Security-Policy as a card frame: receives the deck's
 * subdecks, cards and progress over postMessage, and asks the app to open a subdeck, card or queue.
 */
export function deckHomeFrame(tpl: Template, base: string, assets?: FrameAssets): string {
  const js = tpl.js ?? "";
  const assetMap = { type: assets?.type ?? "", files: Object.fromEntries((assets?.files ?? []).map((f) => [f.name, f.hash])) };
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${frameCsp(base)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="${base}">
<link rel="stylesheet" href="${base}runtime/vendor/katex.css">
<link rel="stylesheet" href="${base}runtime/card.css">
<link rel="stylesheet" href="${base}runtime/code.css">
<style id="etude-theme"></style>
<style>${esc(tpl.css ?? "")}</style>
</head>
<body data-mode="home">
<div id="home"></div>
<script type="module">
import { bootHome } from "${base}runtime/runtime.js";
const template = ${JSON.stringify(tpl.html).replace(/</g, "\\u003c")};
bootHome(async (etude) => {
  const std = {
    normalize: (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/\\s+/g, " ").trim(),
  };
${esc(js)}
}, template, ${JSON.stringify(assetMap).replace(/</g, "\\u003c")});
</script>
</body>
</html>`;
}
