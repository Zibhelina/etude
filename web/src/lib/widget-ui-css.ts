// Generated from @zibhelina/etude-widgets — do not hand-edit.

// Pure zero-dependency stylesheet builder for the Etude Widget UI Kit.
// Compatible with host bundlers, Node tests, and standalone single-file widgets.

export interface WidgetFontUrls {
  mainRegular: string;
  mainItalic: string;
  mainBold: string;
  mathItalic: string;
}

/** Resolves a bundled asset URL to an absolute URL so opaque-origin `srcdoc` iframes can load it. */
export function resolveWidgetAssetUrl(url: string): string {
  if (typeof location !== "undefined") {
    try {
      return new URL(url, location.href).href;
    } catch {
      return url;
    }
  }
  return url;
}

/**
 * Injected by hosts when a widget is explicitly wrapped inside an outer card frame,
 * preventing nested card-in-a-card borders automatically.
 */
export const IN_CARD_FLATTEN_CSS =
  `<style id="etude-widget-in-card">.ew-surface,.ew-root>.ew-surface{border:0;border-radius:0;background:transparent}</style>`;

const LIGHT_VARS = [
  "--ew-fg:var(--foreground,#1f1e1c)",
  "--ew-muted:var(--muted-foreground,#6e6b64)",
  "--ew-surface:var(--card,var(--popover,#ffffff))",
  "--ew-surface-subtle:color-mix(in oklab,var(--ew-fg) 3%,transparent)",
  "--ew-input-bg:color-mix(in oklab,var(--ew-fg) 4.5%,transparent)",
  "--ew-border-strong:color-mix(in oklab,var(--foreground,#1f1e1c) 18%,transparent)",
  "--ew-select-chevron:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236e6b64' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
  "--ew-menu-shadow:0 0 0 0.5px rgb(0 0 0 / 0.06),0 1px 2px rgb(0 0 0 / 0.06),0 4px 10px -2px rgb(0 0 0 / 0.08)",
  "--ew-halo:var(--card,#ffffff)",
  "--ew-blue:#2563a8",
  "--ew-blue-bg:rgba(37,99,168,.09)",
  "--ew-blue-bd:rgba(37,99,168,.36)",
  "--ew-gold:#b86b14",
  "--ew-gold-bg:rgba(184,107,20,.10)",
  "--ew-gold-bd:rgba(184,107,20,.38)",
  "--ew-peach:#b85b22",
  "--ew-peach-bg:rgba(184,91,34,.09)",
  "--ew-peach-bd:rgba(184,91,34,.35)",
  "--ew-green:#2d7a36",
  "--ew-green-bg:rgba(45,122,54,.09)",
  "--ew-green-bd:rgba(45,122,54,.35)",
  "--ew-rose:#bf365e",
  "--ew-rose-bg:rgba(191,54,94,.09)",
  "--ew-rose-bd:rgba(191,54,94,.36)",
].join(";");

const STANDALONE_LIGHT_VARS = [
  "--background:transparent",
  "--foreground:#1f1e1c",
  "--muted-foreground:#6e6b64",
  "--card:#ffffff",
  "--popover:#ffffff",
  "--border:rgba(24,24,27,.11)",
  "--muted:rgba(24,24,27,.045)",
  "--accent:rgba(24,24,27,.06)",
  "--primary:#286d68",
  "--primary-foreground:#ffffff",
].join(";");

const STANDALONE_DARK_VARS = [
  "--background:transparent",
  "--foreground:#eceae4",
  "--muted-foreground:#9c988f",
  "--card:#201f1d",
  "--popover:#282725",
  "--border:rgba(255,255,255,.10)",
  "--muted:rgba(255,255,255,.055)",
  "--accent:rgba(255,255,255,.08)",
  "--primary:#7db0b3",
  "--primary-foreground:#1b1b1a",
].join(";");

/** Shared by standalone React, Manim and the host-injected HTML kit. */
export function ensureWidgetLookCss(fonts?: WidgetFontUrls): void {
  if (typeof document === "undefined" || !document.head || document.getElementById("etude-widget-ui-kit")) return;
  const style = document.createElement("style");
  style.id = "etude-widget-ui-kit";
  style.dataset.etudeBundled = "1";
  style.textContent = widgetStyles(fonts);
  document.head.prepend(style);
}

/** Generates the style tag injected into every sandboxed widget iframe. */
export function buildWidgetLookCss(fonts: WidgetFontUrls): string {
  return `<style id="etude-widget-ui-kit">${widgetStyles(fonts)}</style>`;
}

function widgetStyles(fonts?: WidgetFontUrls): string {
  const fontFaces: string[] = [];
  if (fonts?.mainRegular) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:normal;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainRegular))}) format("woff2")}`
    );
  }
  if (fonts?.mainItalic) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:italic;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainItalic))}) format("woff2")}`
    );
  }
  if (fonts?.mainBold) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:700;font-style:normal;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainBold))}) format("woff2")}`
    );
  }
  if (fonts?.mathItalic) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Math";font-weight:400;font-style:italic;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mathItalic))}) format("woff2")}`
    );
  }

  const range = ":where(.ew-frame,.ew-root,.ew-slider-row,.ew-controls) :where(input[type=range])";
  const thumb = "box-sizing:border-box;width:var(--ew-thumb);height:var(--ew-thumb);border-radius:50%;background:#ffffff;border:1px solid rgb(0 0 0 / 0.14);box-shadow:0 1px 4px rgb(0 0 0 / 0.28);transition:transform .16s var(--ew-spring)";
  const focus = "outline:2px solid var(--primary,var(--ew-blue));outline-offset:2px;box-shadow:none";
  const views = ":is(.ew-tab,.ew-seg-btn,.ew-notion-tab)";
  const uiFont = 'font-family:var(--ew-font-ui);font-feature-settings:"cv11","ss01"';
  return [
    ...fontFaces,
    `:root:not([data-etude-host="1"]){${STANDALONE_DARK_VARS}}`,
    `:root:not([data-etude-host="1"])[data-etude-scheme="light"],:root:not([data-etude-host="1"]):not([data-etude-scheme])[data-scheme="light"]{${STANDALONE_LIGHT_VARS}}`,
    `@media (prefers-color-scheme: light){:root:not([data-etude-host="1"]):not([data-etude-scheme="dark"]):not([data-scheme="dark"]){${STANDALONE_LIGHT_VARS}}}`,
    `:root{` +
      `--ew-font-ui:var(--font-sans,"Inter",ui-sans-serif,system-ui,-apple-system,sans-serif);` +
      `--ew-font-cm:"KaTeX_Main","New Computer Modern","Latin Modern Roman","CMU Serif",Georgia,serif;` +
      `--ew-font-math:"KaTeX_Math","KaTeX_Main","Latin Modern Roman",Georgia,serif;` +
      `--ew-font-mono:var(--font-mono,"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace);` +
      `--ew-control-h:32px;--ew-filter-h:34px;--ew-text:13.5px;--ew-thumb:16px;` +
      `--ew-radius:12px;--ew-radius-field:10px;--ew-radius-sm:8px;` +
      `--ew-spring:cubic-bezier(0.32,0.72,0,1);` +
      `--ew-fg:var(--foreground,#eceae4);` +
      `--ew-muted:var(--muted-foreground,#9c988f);` +
      `--ew-surface:var(--card,var(--popover,#201f1d));` +
      `--ew-surface-subtle:color-mix(in oklab,var(--ew-fg) 3.5%,transparent);` +
      `--ew-input-bg:color-mix(in oklab,var(--ew-fg) 5.5%,transparent);` +
      `--ew-border:color-mix(in oklab,var(--ew-fg) 9%,transparent);` +
      `--ew-hairline:color-mix(in oklab,var(--ew-fg) 8%,transparent);` +
      `--ew-hover:color-mix(in oklab,var(--ew-fg) 6%,transparent);` +
      `--ew-active-wash:color-mix(in oklab,var(--ew-fg) 8%,transparent);` +
      `--ew-track:color-mix(in oklab,var(--ew-fg) 14%,transparent);` +
      `--ew-control-bg:var(--muted,var(--ew-input-bg));--ew-control-active:var(--accent,var(--ew-active-wash));` +
      `--ew-border-strong:color-mix(in oklab,var(--foreground,#eceae4) 20%,transparent);` +
      `--ew-select-chevron:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%239c988f' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");` +
      `--ew-menu-shadow:0 0 0 0.5px rgb(0 0 0 / 0.36),0 1px 2px rgb(0 0 0 / 0.34),0 4px 10px -2px rgb(0 0 0 / 0.30),0 8px 16px -6px rgb(0 0 0 / 0.22);` +
      `--ew-halo:var(--card,#201f1d);` +
      `--ew-blue:#89b4fa;--ew-blue-bg:rgba(137,180,250,.12);--ew-blue-bd:rgba(137,180,250,.42);` +
      `--ew-gold:#e5c158;--ew-gold-bg:rgba(229,193,88,.13);--ew-gold-bd:rgba(229,193,88,.44);` +
      `--ew-peach:#fab387;--ew-peach-bg:rgba(250,179,135,.12);--ew-peach-bd:rgba(250,179,135,.42);` +
      `--ew-green:#a6e3a1;--ew-green-bg:rgba(166,227,161,.12);--ew-green-bd:rgba(166,227,161,.40);` +
      `--ew-rose:#f38ba8;--ew-rose-bg:rgba(243,139,168,.12);--ew-rose-bd:rgba(243,139,168,.42)` +
    `}`,
    `:root[data-etude-scheme="light"],:root:not([data-etude-scheme])[data-scheme="light"]{${LIGHT_VARS}}`,
    `@media (prefers-color-scheme: light){:root:not([data-etude-scheme="dark"]):not([data-scheme="dark"]){${LIGHT_VARS}}}`,
    // Zero-specificity base HTML defaults so custom/React/Tailwind widgets are never clobbered.
    `:where(*,*::before,*::after){box-sizing:border-box}`,
    `:where(body){margin:0;padding:8px 10px;background:transparent;color:var(--ew-fg);font-family:var(--ew-font-ui);-webkit-font-smoothing:antialiased;overflow-x:hidden}`,
    `@media (pointer: coarse){:root{--ew-control-h:44px;--ew-filter-h:44px;--ew-text:16px;--ew-thumb:18px}}`,
    `:where(button,input,select,textarea){font:inherit;${uiFont};color:var(--ew-fg)}`,
    `:where(button,input,select,textarea):where(:focus-visible),:is(.ew-btn,.ew-icon-btn,.ew-tab,.ew-notion-tab,.ew-seg-btn,.ew-step-dot,.ew-slider-thumb,.ew-switch,.ew-split-handle):focus-visible{${focus}}`,
    `:is(.ew-btn,.ew-icon-btn,.ew-tab,.ew-notion-tab,.ew-seg-btn,.ew-step-dot,.ew-slider,.ew-switch):is(:disabled,[aria-disabled=true],[data-disabled]){opacity:0.45;cursor:default}`,

    // Workspace Action. Keep bare element states at zero specificity, including hover.
    `:where(button),.ew-btn,.ew-icon-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:var(--ew-control-h);min-width:var(--ew-control-h);padding:0 11px;border-radius:var(--ew-radius-sm);border:1px solid var(--ew-border);background:var(--ew-surface);color:var(--ew-fg);box-shadow:none;${uiFont};font-size:13.5px;font-weight:520;cursor:pointer;transition:background-color .16s,color .16s,filter .16s,transform .2s var(--ew-spring)}`,
    `.ew-icon-btn{width:var(--ew-control-h);padding:0}`,
    `:where(button:hover:enabled:not([aria-disabled=true])),:is(.ew-btn,.ew-icon-btn):where(:hover:not(:disabled,[aria-disabled=true])){background:var(--ew-hover)}`,
    `:where(button:active:enabled:not([aria-disabled=true])),:is(.ew-btn,.ew-icon-btn):where(:active:not(:disabled,[aria-disabled=true])){transform:scale(0.97)}`,
    `:where(button.primary),.ew-btn.is-primary,.ew-icon-btn.is-primary{background:var(--primary,var(--ew-blue));border-color:transparent;color:var(--primary-foreground,#1b1b1a)}`,
    `:where(button.primary:hover:enabled:not([aria-disabled=true])),:is(.ew-btn,.ew-icon-btn).is-primary:where(:hover:not(:disabled,[aria-disabled=true])){filter:brightness(1.06)}`,
    `:is(.ew-btn,.ew-icon-btn).is-ghost{border-color:transparent;background:transparent;color:var(--ew-muted)}`,
    `:is(.ew-btn,.ew-icon-btn).is-ghost:is(:hover,[aria-pressed=true],[aria-expanded=true]):where(:not(:disabled,[aria-disabled=true])){background:var(--ew-hover);color:var(--ew-fg)}`,

    // Field and ChoiceTrigger. Native toggles and ranges keep their own geometry.
    `:where(input:not([type=checkbox],[type=radio],[type=range]),select,textarea){height:var(--ew-control-h);min-width:0;max-width:100%;border-radius:var(--ew-radius-field);border:1px solid var(--ew-border);background-color:var(--ew-input-bg);padding:0 10px;font-size:var(--ew-text);line-height:1.4;color:var(--ew-fg);transition:background-color .16s,border-color .16s}`,
    `:where(select){-webkit-appearance:none;appearance:none;padding:0 32px 0 10px;background-image:var(--ew-select-chevron);background-repeat:no-repeat;background-position:right 9px center;background-size:16px 16px;cursor:pointer}`,
    `:where(select option){background-color:var(--popover,var(--ew-surface));color:var(--ew-fg)}`,
    `:where(textarea){height:auto;padding:8px 10px}`,
    `:where(select:hover:enabled){background-color:var(--ew-hover)}`,
    `.ew-math-field{position:relative;display:inline-flex;align-items:center;height:var(--ew-control-h);min-width:0;max-width:100%;border-radius:var(--ew-radius-field);border:1px solid var(--ew-border);background-color:var(--ew-input-bg);padding:0 10px;color:var(--ew-fg);cursor:text;transition:background-color .16s,border-color .16s}`,
    `.ew-math-field:hover{background-color:var(--ew-hover)}`,
    `.ew-math-field:focus-within{outline:2px solid var(--primary,var(--ew-blue));outline-offset:2px}`,
    `.ew-math-field-view{display:inline-flex;align-items:baseline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:var(--ew-font-cm);font-size:15px;line-height:1.2;color:var(--ew-fg)}`,
    `.ew-math-field input{width:100%;height:100%;padding:0;margin:0;border:0;border-radius:0;background:transparent;outline:none;box-shadow:none;font-family:var(--ew-font-mono);font-size:12.5px;color:var(--ew-fg)}`,
    `.ew-math-field:not(.is-editing) input{position:absolute;inset:0;opacity:0;pointer-events:none}`,
    `.ew-math-field.is-editing .ew-math-field-view{display:none}`,
    `.ew-choice{position:relative;display:inline-flex;min-width:0;max-width:100%}`,
    `.ew-choice-trigger{display:inline-flex;align-items:center;justify-content:space-between;gap:10px;height:var(--ew-control-h);min-width:150px;max-width:100%;border-radius:var(--ew-radius-field);border:1px solid var(--ew-border);background-color:var(--ew-input-bg);padding:0 10px;${uiFont};font-size:var(--ew-text);font-weight:400;line-height:1.4;color:var(--ew-fg);box-shadow:none;cursor:pointer;transition:background-color .16s,border-color .16s}`,
    `.ew-choice-trigger:hover:enabled,.ew-choice-trigger[aria-expanded=true]{background-color:var(--ew-hover)}`,
    `.ew-choice-trigger:active:enabled{transform:none}`,
    `.ew-choice-trigger:focus-visible{${focus}}`,
    `.ew-choice-trigger>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:start}`,
    `.ew-choice-trigger>svg{flex:none;width:16px;height:16px;color:var(--ew-muted)}`,
    `.ew-choice-menu{position:absolute;top:calc(100% + 6px);left:0;z-index:120;min-width:max(168px,100%);max-width:calc(100vw - 24px);padding:5px;border-radius:var(--ew-radius);border:1px solid var(--ew-border);background:var(--ew-surface);color:var(--ew-fg);box-shadow:var(--ew-menu-shadow);backdrop-filter:none;-webkit-backdrop-filter:none;display:flex;flex-direction:column;gap:1px}`,
    `.ew-choice-menu[hidden]{display:none}`,
    `.ew-choice-item{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:var(--ew-control-h);height:auto;padding:5px 10px;border:0;border-radius:var(--ew-radius-sm);background:transparent;color:var(--ew-fg);${uiFont};font-size:13.5px;font-weight:450;text-align:start;box-shadow:none;cursor:pointer;transition:background-color .12s}`,
    `.ew-choice-item:hover,.ew-choice-item[data-highlighted=true],.ew-choice-item:focus-visible{background:var(--ew-hover);outline:none}`,
    `.ew-choice-item:active{transform:none}`,
    `.ew-choice-item>svg{flex:none;width:15px;height:15px;color:var(--ew-muted);opacity:0}`,
    `.ew-choice-item[aria-selected=true]>svg{opacity:1}`,
    `:where(input[type=checkbox],input[type=radio],input[type=range]){accent-color:var(--primary,var(--ew-blue))}`,

    // Native and Radix sliders share the track, thumb, hit area and focus treatment.
    `${range},.ew-slider{height:var(--ew-control-h);min-width:0;margin:0;padding:0;border:0;background:transparent;cursor:pointer}`,
    `${range}{-webkit-appearance:none;appearance:none;border-radius:var(--ew-radius-sm)}`,
    `${range}::-webkit-slider-runnable-track{height:6px;border-radius:9999px;background:linear-gradient(to right,var(--primary,var(--ew-blue)) var(--ew-fill,0%),var(--ew-track) var(--ew-fill,0%))}`,
    `${range}::-moz-range-track{height:6px;border-radius:9999px;background:var(--ew-track);border:0}`,
    `${range}::-moz-range-progress{height:6px;border-radius:9999px;background:var(--primary,var(--ew-blue))}`,
    `${range}::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;margin-top:calc((6px - var(--ew-thumb)) / 2);${thumb}}`,
    `${range}::-moz-range-thumb{${thumb}}`,
    `${range}:where(:hover:enabled)::-webkit-slider-thumb{transform:scale(1.08)}`,
    `${range}:where(:hover:enabled)::-moz-range-thumb{transform:scale(1.08)}`,
    `.ew-slider-track{position:relative;flex:1;height:6px;border-radius:9999px;overflow:hidden;background:var(--ew-track)}`,
    `.ew-slider-range{position:absolute;height:100%;background:var(--primary,var(--ew-blue))}`,
    `.ew-slider-thumb{display:block;${thumb}}`,
    `.ew-slider:hover:not([data-disabled]) .ew-slider-thumb{transform:scale(1.08)}`,
    `:where(button,input,select,textarea):where(:disabled){cursor:default;opacity:0.45}`,
    `:where(h1,h2,h3){margin:.2em 0 .4em;font-family:var(--ew-font-ui);font-weight:600;letter-spacing:-0.015em;line-height:1.3}`,
    `:where(h1){font-size:1.2em}:where(h2){font-size:1.08em}:where(h3){font-size:.96em}`,
    `:where(code,pre){font-family:var(--ew-font-mono);font-size:.86em;font-variant-ligatures:none}`,
    `:where(a){color:var(--primary,var(--ew-blue))}`,

    // Seamless Etude Frameless Container (.ew-frame) — DEFAULT
    `.ew-frame{width:100%;margin:0;padding:6px 0 10px;display:flex;flex-direction:column;gap:4px;background:transparent;border:0;border-radius:0;font-family:var(--ew-font-ui);font-size:14px;line-height:1.5;color:var(--ew-fg);user-select:none}`,
    `.ew-frame-body{display:contents}`,
    `.ew-frame[tabindex]:focus-visible{outline:2px solid var(--primary,var(--ew-blue));outline-offset:-2px}`,
    `.ew-frame-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;padding:0 0 6px;border:0;font-family:var(--ew-font-ui)}`,
    `.ew-frame-titles{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 9px;min-width:0}`,
    `.ew-frame-title{font-size:14px;font-weight:600;letter-spacing:-0.015em;color:var(--ew-fg)}`,
    `.ew-frame-sub{font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-muted)}`,
    `.ew-frame-meta{font-variant-numeric:tabular-nums;flex-shrink:0;font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-muted);white-space:nowrap}`,
    `.ew-frame-stage{position:relative;width:100%;padding:6px 0}`,
    `.ew-frame-stage>svg,.ew-frame-stage>canvas{display:block;width:100%;height:auto}`,
    `.ew-frame-split{display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:14px;padding:4px 0}`,
    `@media (min-width: 520px){.ew-frame-split{grid-template-columns:minmax(0,1fr) 188px}}`,
    `.ew-frame-side{display:flex;flex-direction:column;gap:8px;min-width:0}`,
    `@media (min-width: 520px){.ew-frame-side{border-left:1px solid var(--ew-hairline);padding-left:14px}}`,
    `.ew-frame-side-label{font-family:var(--ew-font-cm);font-size:12.5px;color:var(--ew-muted)}`,

    // Seamless Property Readouts (.ew-props)
    `.ew-props{display:flex;flex-direction:column;gap:5px;padding:6px 0 2px;border:0;font-size:13.5px}`,
    `.ew-props.is-inline{flex-direction:row;flex-wrap:wrap;gap:6px 8px;align-items:center}`,
    `.ew-prop-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-height:22px}`,
    `.ew-props.is-inline .ew-prop-row{justify-content:flex-start;gap:8px;padding:3px 10px;border-radius:var(--ew-radius-sm);font-variant-numeric:tabular-nums;background:var(--ew-surface-subtle);border:1px solid var(--ew-border)}`,
    `.ew-prop-key{font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-muted)}`,
    `.ew-prop-val{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-variant-numeric:tabular-nums;font-size:14px;color:var(--ew-fg);text-align:right}`,
    `.ew-prop-val.is-blue{color:var(--ew-blue)}.ew-prop-val.is-gold{color:var(--ew-gold)}.ew-prop-val.is-peach{color:var(--ew-peach)}.ew-prop-val.is-green{color:var(--ew-green)}.ew-prop-val.is-rose{color:var(--ew-rose)}.ew-prop-val.is-muted{color:var(--ew-muted)}`,

    // Workspace ViewTabs / ViewOptions have no enclosing tray.
    `.ew-tabs,.ew-seg{display:inline-flex;align-items:center;gap:3px;padding:0;border:0;border-radius:0;background:transparent;height:auto;max-width:100%;flex-wrap:wrap;box-shadow:none;${uiFont};color:var(--ew-muted)}`,
    `.ew-notion-tab,.ew-tab,.ew-seg-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:7px;height:var(--ew-filter-h);min-width:0;max-width:100%;padding:0 12px;border-radius:9999px;border:0;background:transparent;color:var(--ew-muted);${uiFont};font-size:13.5px;font-weight:500;box-shadow:none;cursor:pointer;transition:background-color .16s,color .16s}`,
    `${views}:where(:hover:not(:disabled,[aria-disabled=true])){background:var(--ew-hover);color:var(--ew-fg)}`,
    `${views}:is([aria-selected="true"],[aria-pressed="true"],[aria-checked="true"],.is-active){background:var(--ew-active-wash);color:var(--ew-fg);font-weight:570;box-shadow:none}`,

    // Legend & subtle hints
    `.ew-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:2px 0 4px;font-family:var(--ew-font-cm);font-size:13px;color:var(--ew-muted)}`,
    `.ew-legend-item{display:inline-flex;align-items:center;gap:6px}`,
    `.ew-legend-swatch{width:10px;height:3px;border-radius:999px;display:inline-block}`,
    `.ew-hint{font-family:var(--ew-font-cm);font-size:12.5px;color:var(--ew-muted);padding-top:2px}`,
    `.ew-error{padding:10px 14px;border-radius:12px;border:1px solid var(--ew-rose-bd);background:var(--ew-rose-bg);color:var(--ew-rose);font-family:var(--ew-font-ui);font-size:12.5px;line-height:1.45}`,

    // Backward-compatible & structured Etude Widget UI Kit components (.ew-*)
    `.ew-root{width:100%;margin:0;display:flex;flex-direction:column;gap:10px;user-select:none;font-family:var(--ew-font-ui);font-size:14px;line-height:1.5;color:var(--ew-fg)}`,
    `.ew-topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-height:var(--ew-control-h);padding-bottom:4px}`,
    `.ew-surface{box-shadow:none;border-radius:var(--ew-radius);border:1px solid var(--ew-border);background:var(--ew-surface);overflow:hidden;display:flex;flex-direction:column}`,
    // Structural anti-double-card flattening rules
    `.ew-surface .ew-surface,.ew-frame .ew-surface{border:0;border-radius:0;background:transparent}`,
    `.ew-head{padding:9px 12px 4px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-family:var(--ew-font-ui)}`,
    `.ew-head-title{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:13px;font-weight:560;color:var(--ew-fg)}`,
    `.ew-head-meta{flex-shrink:0;font-size:12px;color:var(--ew-muted)}`,
    `.ew-dot{width:6px;height:6px;border-radius:9999px;flex-shrink:0;background:var(--ew-blue);display:inline-block}`,
    `.ew-dot.is-gold{background:var(--ew-gold)}.ew-dot.is-peach{background:var(--ew-peach)}.ew-dot.is-green{background:var(--ew-green)}.ew-dot.is-rose{background:var(--ew-rose)}`,
    `.ew-stage{position:relative;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `.ew-stage>svg,.ew-stage>canvas{display:block;width:100%;height:auto}`,
    `.ew-controls{box-shadow:none;border:1px solid var(--ew-border);border-radius:var(--ew-radius);background:var(--ew-surface-subtle);padding:10px 14px;margin-top:4px;display:flex;flex-direction:column;gap:9px}`,
    `.ew-surface .ew-controls{border:0;border-top:1px solid var(--ew-hairline);border-radius:0;margin-top:0;background:var(--ew-surface-subtle);padding:10px 14px}`,
    `.ew-controls :is(.ew-controls,.ew-surface,.ew-code),.ew-surface .ew-code{border:0;border-radius:0;background:transparent}`,
    `.ew-slider-list{display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}`,
    `.ew-slider-row{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;min-height:var(--ew-control-h);font-family:var(--ew-font-cm)}`,
    `.ew-slider-row>label,.ew-slider-row>span:first-child{font-family:var(--ew-font-cm);font-size:14px;color:var(--ew-fg);white-space:nowrap;display:inline-flex;align-items:baseline;gap:5px}`,
    `.ew-slider-row :where(input[type=range],.ew-slider){flex:1 1 80px;min-width:0}`,
    `.ew-readout{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-size:14px;min-width:54px;text-align:right;color:var(--ew-fg);font-variant-numeric:tabular-nums}`,
    `.ew-data-row{border-top:1px solid var(--ew-hairline);background:var(--ew-surface-subtle);padding:7px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px}`,
    `.ew-data-key{font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-muted)}`,
    `.ew-data-val{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-variant-numeric:tabular-nums;font-size:14px;color:var(--ew-fg)}`,
    `.ew-caption{display:block;margin:0;padding-top:4px;border:0;font-family:var(--ew-font-cm);font-size:14px;line-height:1.5;color:var(--ew-muted);user-select:text}`,
    `.ew-root>.ew-caption{border-top:0;padding-top:0}`,
    `.ew-caption-split{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;column-gap:12px;row-gap:4px}`,
    `.ew-split{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}`,
    `@media (min-width: 500px){.ew-split{grid-template-columns:repeat(2,minmax(0,1fr))}}`,
    `.ew-stepper,.ew-manim-btn-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-width:0;${uiFont};font-variant-numeric:tabular-nums}`,
    `.ew-stepper{padding:6px 0 2px;border:0}`,
    `.ew-root>.ew-stepper{padding:0}`,
    `.ew-step-actions,.ew-manim-btn-group,.ew-step-nav,.ew-step-dots{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;max-width:100%}`,
    `.ew-equation-actions{flex-wrap:nowrap}`,
    `@media (max-width:420px){.ew-equation-actions>.ew-manim-btn-group{display:grid;grid-template-columns:repeat(2,1fr);flex:1}}`,
    `.ew-step-nav{gap:4px 10px;color:var(--ew-muted);font-size:13px}`,
    `.ew-step-dots{gap:0}`,
    `.ew-step-dot{display:inline-grid;place-items:center;height:var(--ew-control-h);width:24px;min-width:0;padding:0;border:0;border-radius:var(--ew-radius-sm);background:transparent;box-shadow:none;cursor:pointer}`,
    `.ew-step-dot::before{content:"";height:6px;width:6px;border-radius:9999px;background:var(--ew-border-strong);transition:background-color .15s}`,
    `.ew-step-dot:focus-visible{position:relative;z-index:1}`,
    `.ew-step-dot:hover:enabled::before{background:var(--ew-muted)}`,
    `.ew-step-dot:is([aria-selected="true"],.is-active)::before{width:18px;background:var(--primary,var(--ew-blue))}`,
    `@media (pointer: coarse){.ew-step-dot{width:var(--ew-control-h)}}`,
    `.ew-code{box-shadow:none;border-radius:var(--ew-radius);border:1px solid var(--ew-border);background:var(--ew-surface-subtle);overflow-x:auto;padding:8px 0;margin:4px 0;user-select:text}`,
    `.ew-code-line{display:flex;align-items:baseline;gap:12px;padding:3px 14px;font-family:var(--ew-font-mono);font-size:12.5px;line-height:1.55;color:var(--ew-muted);white-space:pre}`,
    `.ew-code-line.is-active{background:color-mix(in oklab,var(--primary,var(--ew-blue)) 14%,transparent);color:var(--ew-fg)}`,
    `.ew-code-num{font-family:var(--ew-font-ui);font-size:11px;width:16px;text-align:right;flex-shrink:0;user-select:none;font-variant-numeric:tabular-nums;color:var(--ew-muted);opacity:.72}`,
    `.ew-code-line.is-active .ew-code-num{color:var(--primary,var(--ew-blue));font-weight:600;opacity:1}`,
    `.ew-code-note{margin-left:auto;padding-left:16px;font-family:var(--ew-font-cm);font-size:13.5px;color:var(--primary,var(--ew-blue));white-space:nowrap}`,
    `@media (prefers-reduced-motion: reduce){` +
      `:where(button,input,select,textarea),.ew-btn,.ew-icon-btn,.ew-math-field,.ew-choice-trigger,.ew-choice-item,${views},.ew-step-dot,.ew-step-dot::before,.ew-slider-thumb,.ew-switch,.ew-switch>*,.ew-badge{transition:none!important;animation:none!important}` +
      `${range}::-webkit-slider-thumb{transition:none!important;animation:none!important}` +
      `${range}::-moz-range-thumb{transition:none!important;animation:none!important}` +
    `}`,
    `.ew-math{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap}`,
    `.ew-var{font-family:var(--ew-font-math);font-style:italic;line-height:1}`,
    `.ew-var sub,.ew-math sub{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;bottom:-.22em;vertical-align:baseline}`,
    `.ew-var sup,.ew-math sup{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;top:-.42em;vertical-align:baseline}`,
    `.ew-tuple{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap;font-variant-numeric:tabular-nums}`,
  ].join("");
}
