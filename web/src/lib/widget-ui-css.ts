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
  "--ew-surface:var(--card,rgba(24,24,27,.024))",
  "--ew-surface-subtle:color-mix(in oklab,var(--foreground,#1f1e1c) 3%,transparent)",
  "--ew-control-bg:color-mix(in oklab,var(--foreground,#1f1e1c) 4.5%,transparent)",
  "--ew-control-active:var(--popover,#ffffff)",
  "--ew-border:var(--border,rgba(24,24,27,.11))",
  "--ew-border-strong:color-mix(in oklab,var(--foreground,#1f1e1c) 20%,transparent)",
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
  "--accent:rgba(24,24,27,.06)",
  "--primary:#2563a8",
  "--primary-foreground:#ffffff",
].join(";");

const STANDALONE_DARK_VARS = [
  "--background:transparent",
  "--foreground:#eceae4",
  "--muted-foreground:#9c988f",
  "--card:#201f1d",
  "--popover:#282725",
  "--border:rgba(255,255,255,.10)",
  "--accent:rgba(255,255,255,.08)",
  "--primary:#89b4fa",
  "--primary-foreground:#161618",
].join(";");

/** Generates the `<style>` tag injected into every sandboxed widget iframe. */
export function buildWidgetLookCss(fonts: WidgetFontUrls): string {
  const fontFaces: string[] = [];
  if (fonts.mainRegular) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:normal;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainRegular))}) format("woff2")}`
    );
  }
  if (fonts.mainItalic) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:italic;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainItalic))}) format("woff2")}`
    );
  }
  if (fonts.mainBold) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Main";font-weight:700;font-style:normal;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mainBold))}) format("woff2")}`
    );
  }
  if (fonts.mathItalic) {
    fontFaces.push(
      `@font-face{font-family:"KaTeX_Math";font-weight:400;font-style:italic;font-display:swap;src:url(${JSON.stringify(resolveWidgetAssetUrl(fonts.mathItalic))}) format("woff2")}`
    );
  }

  const css = [
    ...fontFaces,
    `:root:not([data-etude-host="1"]){${STANDALONE_DARK_VARS}}`,
    `:root:not([data-etude-host="1"])[data-etude-scheme="light"],:root:not([data-etude-host="1"])[data-scheme="light"]{${STANDALONE_LIGHT_VARS}}`,
    `@media (prefers-color-scheme: light){:root:not([data-etude-host="1"]):not([data-etude-scheme="dark"]):not([data-scheme="dark"]){${STANDALONE_LIGHT_VARS}}}`,
    `:root{` +
      `--ew-font-ui:var(--font-sans,"Inter",ui-sans-serif,system-ui,-apple-system,sans-serif);` +
      `--ew-font-cm:"KaTeX_Main","New Computer Modern","Latin Modern Roman","CMU Serif",Georgia,serif;` +
      `--ew-font-math:"KaTeX_Math","KaTeX_Main","Latin Modern Roman",Georgia,serif;` +
      `--ew-font-mono:var(--font-mono,"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace);` +
      `--ew-radius:10px;` +
      `--ew-radius-sm:6px;` +
      `--ew-fg:var(--foreground,#eceae4);` +
      `--ew-muted:var(--muted-foreground,#9c988f);` +
      `--ew-surface:var(--card,rgba(255,255,255,.026));` +
      `--ew-surface-subtle:color-mix(in oklab,var(--foreground,#eceae4) 3.5%,transparent);` +
      `--ew-control-bg:color-mix(in oklab,var(--foreground,#eceae4) 5%,transparent);` +
      `--ew-control-active:color-mix(in oklab,var(--foreground,#eceae4) 10%,var(--card,#201f1d));` +
      `--ew-border:var(--border,rgba(255,255,255,.10));` +
      `--ew-border-strong:color-mix(in oklab,var(--foreground,#eceae4) 22%,transparent);` +
      `--ew-halo:var(--card,#201f1d);` +
      `--ew-blue:#89b4fa;--ew-blue-bg:rgba(137,180,250,.12);--ew-blue-bd:rgba(137,180,250,.42);` +
      `--ew-gold:#e5c158;--ew-gold-bg:rgba(229,193,88,.13);--ew-gold-bd:rgba(229,193,88,.44);` +
      `--ew-peach:#fab387;--ew-peach-bg:rgba(250,179,135,.12);--ew-peach-bd:rgba(250,179,135,.42);` +
      `--ew-green:#a6e3a1;--ew-green-bg:rgba(166,227,161,.12);--ew-green-bd:rgba(166,227,161,.40);` +
      `--ew-rose:#f38ba8;--ew-rose-bg:rgba(243,139,168,.12);--ew-rose-bd:rgba(243,139,168,.42)` +
    `}`,
    `:root[data-etude-scheme="light"],:root[data-scheme="light"]{${LIGHT_VARS}}`,
    `@media (prefers-color-scheme: light){:root:not([data-etude-scheme="dark"]):not([data-scheme="dark"]){${LIGHT_VARS}}}`,
    // Zero-specificity base HTML defaults so custom/React/Tailwind widgets are never clobbered.
    `:where(*,*::before,*::after){box-sizing:border-box}`,
    `:where(body){margin:0;padding:8px 10px;background:transparent;color:var(--ew-fg);font-family:var(--ew-font-ui);-webkit-font-smoothing:antialiased;overflow-x:hidden}`,
    `:where(button,input,select,textarea){font:inherit;color:inherit}`,
    `:where(button){display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--ew-border);background:var(--ew-control-bg);font-weight:500;cursor:pointer;transition:background-color .12s,border-color .12s,color .12s}`,
    `:where(button:hover:not(:disabled)){background:var(--accent,var(--ew-control-active))}`,
    `:where(button:disabled){opacity:.42;cursor:default}`,
    `:where(button.primary){background:var(--primary,var(--ew-blue));border-color:transparent;color:var(--primary-foreground,#161618)}`,
    `:where(button.primary:hover:not(:disabled)){filter:brightness(1.06)}`,
    `:where(input,select,textarea){padding:5px 9px;border-radius:6px;border:1px solid var(--ew-border);background:var(--ew-surface-subtle)}`,
    `:where(input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible){outline:2px solid var(--ew-blue);outline-offset:1px}`,
    `:where(input[type=checkbox],input[type=radio]){padding:0;accent-color:var(--ew-blue)}`,
    `:where(input[type=range]){padding:0;border:0;background:transparent;height:6px;accent-color:var(--ew-blue);cursor:pointer}`,
    `:where(h1,h2,h3){margin:.2em 0 .4em;font-family:var(--ew-font-ui);font-weight:600;letter-spacing:-0.015em;line-height:1.3}`,
    `:where(h1){font-size:1.2em}:where(h2){font-size:1.08em}:where(h3){font-size:.96em}`,
    `:where(code,pre){font-family:var(--ew-font-mono);font-size:.86em;font-variant-ligatures:none}`,
    `:where(a){color:var(--ew-blue)}`,

    // Notion x 3Blue1Brown Frameless Editorial Frame (.ew-frame) — DEFAULT
    `.ew-frame{width:100%;max-width:640px;margin:0 auto;padding:8px 0;display:flex;flex-direction:column;background:transparent;border:0;border-top:1px solid var(--ew-border);border-bottom:1px solid var(--ew-border);border-radius:0;font-family:var(--ew-font-ui);font-size:14px;line-height:1.5;color:var(--ew-fg);user-select:none}`,
    `.ew-frame-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 12px;padding:0 0 7px;border-bottom:1px solid var(--ew-border);font-family:var(--ew-font-ui)}`,
    `.ew-frame-titles{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;min-width:0}`,
    `.ew-frame-title{font-size:13px;font-weight:500;letter-spacing:-0.01em;color:var(--ew-fg)}`,
    `.ew-frame-sub{font-size:12px;color:var(--ew-muted)}`,
    `.ew-frame-meta{flex-shrink:0;font-family:var(--ew-font-cm);font-size:13px;color:var(--ew-muted);white-space:nowrap}`,
    `.ew-frame-stage{position:relative;width:100%;padding:10px 0}`,
    `.ew-frame-stage>svg,.ew-frame-stage>canvas{display:block;width:100%;height:auto}`,
    `.ew-frame-split{display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:12px;padding:8px 0}`,
    `@media (min-width: 520px){.ew-frame-split{grid-template-columns:minmax(0,1fr) 188px}}`,
    `.ew-frame-side{display:flex;flex-direction:column;gap:8px;min-width:0}`,
    `@media (min-width: 520px){.ew-frame-side{border-left:1px solid var(--ew-border);padding-left:14px}}`,
    `.ew-frame-side-label{font-family:var(--ew-font-ui);font-size:11px;font-weight:500;color:var(--ew-muted)}`,

    // Notion Property Rows (.ew-props)
    `.ew-props{display:flex;flex-direction:column;gap:4px;padding:8px 0 4px;border-top:1px solid var(--ew-border);font-size:12.5px}`,
    `.ew-props.is-inline{flex-direction:row;flex-wrap:wrap;gap:6px 18px;align-items:baseline}`,
    `.ew-prop-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-height:20px}`,
    `.ew-props.is-inline .ew-prop-row{justify-content:flex-start;gap:7px}`,
    `.ew-prop-key{font-family:var(--ew-font-ui);font-size:12px;font-weight:400;color:var(--ew-muted)}`,
    `.ew-prop-val{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-variant-numeric:tabular-nums;font-size:13.5px;color:var(--ew-fg);text-align:right}`,
    `.ew-prop-val.is-blue{color:var(--ew-blue)}.ew-prop-val.is-gold{color:var(--ew-gold)}.ew-prop-val.is-peach{color:var(--ew-peach)}.ew-prop-val.is-green{color:var(--ew-green)}.ew-prop-val.is-rose{color:var(--ew-rose)}.ew-prop-val.is-muted{color:var(--ew-muted)}`,

    // Notion Straight-Underline Tabs (.ew-tabs / .ew-tab)
    `.ew-tabs{display:inline-flex;align-items:center;gap:14px;border:0;border-radius:0;background:transparent;padding:0;font-family:var(--ew-font-ui);color:var(--ew-muted)}`,
    `.ew-frame-head .ew-tabs{margin-bottom:-8px}`,
    `.ew-tab{position:relative;display:inline-flex;height:30px;align-items:center;justify-content:center;white-space:nowrap;border:0;border-radius:0;padding:0 2px;font-family:var(--ew-font-ui);font-size:12.5px;font-weight:500;background:transparent;color:var(--ew-muted);cursor:pointer;transition:color .12s}`,
    `.ew-tab:hover:not(:disabled){color:var(--ew-fg);background:transparent}`,
    `.ew-tab[aria-selected="true"],.ew-tab.is-active{background:transparent;color:var(--ew-fg);border:0;box-shadow:inset 0 -1.5px 0 var(--ew-fg)}`,

    // Legend & subtle hints
    `.ew-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:4px 0 6px;font-family:var(--ew-font-ui);font-size:11.5px;color:var(--ew-muted)}`,
    `.ew-legend-item{display:inline-flex;align-items:center;gap:6px}`,
    `.ew-legend-swatch{width:12px;height:2px;border-radius:1px;display:inline-block}`,
    `.ew-hint{font-family:var(--ew-font-ui);font-size:11px;color:var(--ew-muted);padding-top:2px}`,
    `.ew-error{padding:10px 12px;border-top:1px solid var(--ew-rose-bd);border-bottom:1px solid var(--ew-rose-bd);background:var(--ew-rose-bg);color:var(--ew-rose);font-family:var(--ew-font-ui);font-size:12.5px;line-height:1.45}`,

    // Backward-compatible & structured Etude Widget UI Kit components (.ew-*)
    `.ew-root{width:100%;max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:10px;user-select:none;font-family:var(--ew-font-ui);font-size:14px;line-height:1.5;color:var(--ew-fg)}`,
    `.ew-topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-height:30px;border-bottom:1px solid var(--ew-border);padding-bottom:6px}`,
    `.ew-topbar .ew-tabs{margin-bottom:-7px}`,
    `.ew-seg{display:inline-flex;height:28px;align-items:center;border-radius:7px;border:1px solid var(--ew-border);background:var(--ew-control-bg);padding:2px;gap:2px;font-family:var(--ew-font-ui)}`,
    `.ew-seg-btn{display:inline-flex;height:22px;align-items:center;justify-content:center;white-space:nowrap;border-radius:5px;padding:0 9px;font-family:var(--ew-font-ui);font-size:12px;font-weight:500;border:1px solid transparent;background:transparent;color:var(--ew-muted);cursor:pointer;transition:background-color .12s,color .12s,border-color .12s}`,
    `.ew-seg-btn:hover:not(:disabled){color:var(--ew-fg);background:transparent}`,
    `.ew-seg-btn[aria-pressed="true"],.ew-seg-btn.is-active{background:var(--ew-control-active);color:var(--ew-fg);border-color:var(--ew-border)}`,
    `.ew-icon-btn{display:inline-flex;height:28px;width:28px;padding:0;align-items:center;justify-content:center;border-radius:7px;border:1px solid var(--ew-border);background:var(--ew-control-bg);color:var(--ew-muted);cursor:pointer;transition:color .12s,background-color .12s}`,
    `.ew-icon-btn:hover:not(:disabled){color:var(--ew-fg);background:var(--ew-control-active)}`,
    `.ew-surface{border-radius:var(--ew-radius);border:1px solid var(--ew-border);background:var(--ew-surface);overflow:hidden;display:flex;flex-direction:column}`,
    // Structural anti-double-card flattening rules
    `.ew-surface .ew-surface,.ew-frame .ew-surface{border:0;border-radius:0;background:transparent}`,
    `.ew-head{padding:9px 12px 4px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-family:var(--ew-font-ui)}`,
    `.ew-head-title{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:12.5px;font-weight:500;color:var(--ew-fg)}`,
    `.ew-head-meta{flex-shrink:0;font-size:12px;color:var(--ew-muted)}`,
    `.ew-dot{width:6px;height:6px;border-radius:9999px;flex-shrink:0;background:var(--ew-blue);display:inline-block}`,
    `.ew-dot.is-gold{background:var(--ew-gold)}.ew-dot.is-peach{background:var(--ew-peach)}.ew-dot.is-green{background:var(--ew-green)}.ew-dot.is-rose{background:var(--ew-rose)}`,
    `.ew-stage{position:relative;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `.ew-stage>svg,.ew-stage>canvas{display:block;width:100%;height:auto}`,
    `.ew-controls{border-top:1px solid var(--ew-border);background:transparent;padding:8px 0 4px;display:flex;flex-direction:column;gap:8px}`,
    `.ew-surface .ew-controls{background:var(--ew-surface-subtle);padding:9px 12px}`,
    `.ew-slider-row{display:flex;align-items:center;gap:12px;font-family:var(--ew-font-ui)}`,
    `.ew-slider-row>label,.ew-slider-row>span:first-child{font-size:12px;font-weight:500;color:var(--ew-fg);white-space:nowrap;display:inline-flex;align-items:center;gap:4px}`,
    `.ew-slider-row input[type=range]{flex:1;min-width:0}`,
    `.ew-readout{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-size:13.5px;min-width:52px;text-align:right;color:var(--ew-fg);font-variant-numeric:tabular-nums}`,
    `.ew-data-row{border-top:1px solid var(--ew-border);background:var(--ew-surface-subtle);padding:7px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px}`,
    `.ew-data-key{font-family:var(--ew-font-ui);font-size:12px;font-weight:500;color:var(--ew-muted)}`,
    `.ew-data-val{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-size:14px;color:var(--ew-fg)}`,
    `.ew-caption{display:block;margin:0;padding-top:8px;border-top:1px solid var(--ew-border);font-family:var(--ew-font-cm);font-size:14px;line-height:1.45;color:var(--ew-muted);user-select:text}`,
    `.ew-root>.ew-caption{border-top:0;padding-top:0}`,
    `.ew-caption-split{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;column-gap:12px;row-gap:4px}`,
    `.ew-split{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}`,
    `@media (min-width: 500px){.ew-split{grid-template-columns:repeat(2,minmax(0,1fr))}}`,
    `.ew-stepper{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 0 4px;border-top:1px solid var(--ew-border);font-family:var(--ew-font-ui)}`,
    `.ew-root>.ew-stepper{border-top:0;padding:0}`,
    `.ew-step-dots{display:inline-flex;align-items:center;gap:4px}`,
    `.ew-step-dot{height:6px;width:6px;padding:0;border:0;border-radius:9999px;background:var(--ew-border-strong);cursor:pointer;transition:width .15s,background-color .15s}`,
    `.ew-step-dot:hover:not(:disabled){background:var(--ew-muted)}`,
    `.ew-step-dot[aria-selected="true"],.ew-step-dot.is-active{width:18px;background:var(--ew-blue)}`,
    `.ew-code{border-radius:var(--ew-radius-sm);border:1px solid var(--ew-border);background:var(--ew-surface-subtle);overflow-x:auto;padding:6px 0;margin:8px 0;user-select:text}`,
    `.ew-code-line{display:flex;align-items:baseline;gap:12px;padding:2px 12px;font-family:var(--ew-font-mono);font-size:12.5px;line-height:1.55;color:var(--ew-muted);white-space:pre}`,
    `.ew-code-line.is-active{background:var(--ew-blue-bg);color:var(--ew-fg)}`,
    `.ew-code-num{font-family:var(--ew-font-ui);font-size:11px;width:16px;text-align:right;flex-shrink:0;user-select:none;font-variant-numeric:tabular-nums;color:var(--ew-muted);opacity:.78}`,
    `.ew-code-line.is-active .ew-code-num{color:var(--ew-blue);font-weight:600;opacity:1}`,
    `.ew-code-note{margin-left:auto;padding-left:16px;font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-blue);white-space:nowrap}`,
    `.ew-btn{display:inline-flex;height:28px;align-items:center;justify-content:center;gap:5px;border-radius:6px;border:1px solid var(--ew-border);background:var(--ew-control-bg);padding:0 10px;font-family:var(--ew-font-ui);font-size:12px;font-weight:500;color:var(--ew-fg);cursor:pointer;transition:background-color .12s,border-color .12s,color .12s}`,
    `.ew-btn:hover:not(:disabled){background:var(--accent,var(--ew-control-active))}`,
    `.ew-btn:disabled{opacity:.4;cursor:default}`,
    `.ew-btn.is-primary{background:var(--ew-blue);border-color:transparent;color:var(--primary-foreground,#161618)}`,
    `.ew-btn.is-primary:hover:not(:disabled){filter:brightness(1.06)}`,
    `.ew-math{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap}`,
    `.ew-var{font-family:var(--ew-font-math);font-style:italic;line-height:1}`,
    `.ew-var sub,.ew-math sub{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;bottom:-.22em;vertical-align:baseline}`,
    `.ew-var sup,.ew-math sup{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;top:-.42em;vertical-align:baseline}`,
    `.ew-tuple{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap;font-variant-numeric:tabular-nums}`,
  ].join("");

  return `<style id="etude-widget-ui-kit">${css}</style>`;
}
