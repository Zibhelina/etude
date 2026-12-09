// Etude's native Widget UI Kit stylesheet injected into every sandboxed ```widget iframe.
// Bundles KaTeX Computer Modern `.woff2` fonts via Vite `?url` imports and resolves them to
// absolute URLs at runtime so opaque-origin `srcdoc` iframes can load them under `font-src ${origin}`.
import katexMainRegular from "katex/dist/fonts/KaTeX_Main-Regular.woff2?inline";
import katexMainItalic from "katex/dist/fonts/KaTeX_Main-Italic.woff2?inline";
import katexMainBold from "katex/dist/fonts/KaTeX_Main-Bold.woff2?inline";
import katexMathItalic from "katex/dist/fonts/KaTeX_Math-Italic.woff2?inline";
import { buildWidgetLookCss, IN_CARD_FLATTEN_CSS, resolveWidgetAssetUrl, type WidgetFontUrls } from "../lib/widget-ui-css.ts";

export { buildWidgetLookCss, IN_CARD_FLATTEN_CSS, resolveWidgetAssetUrl, type WidgetFontUrls };

const KATEX_FONTS: WidgetFontUrls = {
  mainRegular: katexMainRegular,
  mainItalic: katexMainItalic,
  mainBold: katexMainBold,
  mathItalic: katexMathItalic,
};

/** Returns the `<style>` tag defining Computer Modern `@font-face` rules, flat `:where(...)` base controls, `--ew-*` tokens, and `.ew-*` widget classes. */
export function widgetLookCss(): string {
  return buildWidgetLookCss(KATEX_FONTS);
}
