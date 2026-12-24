// Turns a card frame from the server's shape (stylesheets and the runtime loaded from /runtime)
// into one self-contained document: a sandboxed srcdoc frame has nowhere to load them from.
import runtime from "./gen/frame-runtime.js?raw";
import css from "./gen/frame.css?raw";
import katexFontsCss from "./gen/katex-fonts.css?raw";
import shim from "./frame-shim.js?raw";

/**
 * The frame inherits the app page's policy (src/browser/csp-boot.js), which runs only scripts with
 * the page's nonce. The worker doesn't know it, so its scripts carry this placeholder, and
 * card-frame.tsx swaps in the nonce right before the frame is shown.
 */
export const FRAME_NONCE = 'nonce="%ETUDE_NONCE%"';

/** KaTeX's base64 woff2 `@font-face` rules, served on demand to card frames that render math. */
export const KATEX_FONTS_CSS = katexFontsCss;

const script = (js: string) => `<script ${FRAME_NONCE}>${js.replace(/<\/script/gi, "<\\/script")}</script>`;

/** Someone else's HTML can't carry the placeholder: only scripts stamped here get the nonce. */
const unmarked = (html: string) => html.replaceAll("%ETUDE_NONCE%", "");

/** The end of the server's own <head>. A type's stylesheet can't contain "</style", so it can't fake this. */
const HEAD_END = "</style>\n</head>";

export function localFrame(source: string, opts?: { inlineKatexFonts?: boolean }): string {
  const html = unmarked(source);
  const base = /<base href="([^"]*)">/.exec(html)?.[1] ?? "";
  const styles = opts?.inlineKatexFonts
    ? `<style>${css}</style>\n<style id="etude-katex-fonts">${katexFontsCss}</style>`
    : `<style>${css}</style>`;
  // Function replacements throughout: the minified runtime contains "$'" and "$&", which a
  // string replacement would expand.
  let out = html.replace(/<link rel="stylesheet" href="[^"]*runtime\/[^"]*">\n?/g, () => "");
  // Preserve the server's cascade. Runtime defaults come before the live theme
  // and the card type's own styles, including on a later host theme change.
  out = out.replace(/<style id="etude-theme">|<\/head>/, (tag) => `${styles}\n${tag}`);
  // The type's stylesheet comes before the real script and may quote the same text in a comment.
  const end = out.indexOf(HEAD_END);
  const at = end < 0 ? 0 : end + HEAD_END.length;
  const head = out.slice(0, at);
  out = out.slice(at);
  out = out.replace(`import { boot } from "${base}runtime/runtime.js";`, () => "const { boot } = globalThis.EtudeRuntime;");
  out = out.replace(`import { bootHome } from "${base}runtime/runtime.js";`, () => "const { bootHome } = globalThis.EtudeRuntime;");
  out = out.replace('<script type="module">', () => `${script(shim)}\n${script(runtime)}\n<script type="module" ${FRAME_NONCE}>`);
  return head + out;
}

/** Stamps the serverless page nonce onto `<script>` tags while skipping HTML comments and script bodies. */
function stampScriptNonces(html: string): string {
  return unmarked(html).replace(
    /(<!--[\s\S]*?(?:-->|$))|<script(\s[^>]*)?>([\s\S]*?(?:<\/script\s*>|$))/gi,
    (whole, comment, attrs = "", rest = "") => {
      if (comment) return comment;
      if (/\bnonce\s*=/i.test(attrs)) return whole;
      return `<script ${FRAME_NONCE}${attrs}>${rest}`;
    },
  );
}

/** Stamps the serverless page nonce onto inline scripts inside a sandboxed plugin frame. */
export function localPluginFrame(html: string): string {
  return stampScriptNonces(html);
}

/** Stamps the serverless page nonce onto inline scripts inside a sandboxed course frame. */
export function localCourseFrame(html: string): string {
  return stampScriptNonces(html);
}
