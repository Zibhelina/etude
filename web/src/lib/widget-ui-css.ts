// Pure stylesheet builder for Etude's native Widget UI Kit.
// Separated from Vite `?url` font asset imports (web/src/components/widget-ui-kit.ts) so Node tests
// can verify the generated CSS directly without a bundler.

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

const LIGHT_VARS = [
  "--ew-surface:var(--card,rgba(24,24,27,.028))",
  "--ew-surface-subtle:color-mix(in oklab,var(--foreground,#18181b) 3.5%,transparent)",
  "--ew-control-bg:color-mix(in oklab,var(--foreground,#18181b) 5%,transparent)",
  "--ew-control-active:var(--popover,#fff)",
  "--ew-border:var(--border,rgba(24,24,27,.12))",
  "--ew-border-strong:color-mix(in oklab,var(--foreground,#18181b) 18%,transparent)",
  "--ew-halo:var(--card,#fff)",
  "--ew-blue:#2d62c4",
  "--ew-blue-bg:rgba(45,98,196,.09)",
  "--ew-blue-bd:rgba(45,98,196,.34)",
  "--ew-peach:#b85b22",
  "--ew-peach-bg:rgba(184,91,34,.09)",
  "--ew-peach-bd:rgba(184,91,34,.34)",
  "--ew-green:#2d7a36",
  "--ew-green-bg:rgba(45,122,54,.09)",
  "--ew-green-bd:rgba(45,122,54,.34)",
  "--ew-rose:#bf365e",
  "--ew-rose-bg:rgba(191,54,94,.09)",
  "--ew-rose-bd:rgba(191,54,94,.36)",
].join(";");

/** Generates the `<style>` tag injected into every sandboxed chat widget iframe. */
export function buildWidgetLookCss(fonts: WidgetFontUrls): string {
  const mainReg = JSON.stringify(resolveWidgetAssetUrl(fonts.mainRegular));
  const mainIt = JSON.stringify(resolveWidgetAssetUrl(fonts.mainItalic));
  const mainBd = JSON.stringify(resolveWidgetAssetUrl(fonts.mainBold));
  const mathIt = JSON.stringify(resolveWidgetAssetUrl(fonts.mathItalic));

  const css = [
    `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:normal;font-display:swap;src:url(${mainReg}) format("woff2")}`,
    `@font-face{font-family:"KaTeX_Main";font-weight:400;font-style:italic;font-display:swap;src:url(${mainIt}) format("woff2")}`,
    `@font-face{font-family:"KaTeX_Main";font-weight:700;font-style:normal;font-display:swap;src:url(${mainBd}) format("woff2")}`,
    `@font-face{font-family:"KaTeX_Math";font-weight:400;font-style:italic;font-display:swap;src:url(${mathIt}) format("woff2")}`,
    `:root{` +
      `--ew-font-ui:var(--font-sans,"Inter",ui-sans-serif,system-ui,-apple-system,sans-serif);` +
      `--ew-font-cm:"KaTeX_Main","Latin Modern Roman","CMU Serif",Georgia,serif;` +
      `--ew-font-math:"KaTeX_Math","KaTeX_Main","Latin Modern Roman",Georgia,serif;` +
      `--ew-font-mono:var(--font-mono,"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace);` +
      `--ew-radius:12px;` +
      `--ew-radius-sm:8px;` +
      `--ew-surface:var(--card,rgba(255,255,255,.032));` +
      `--ew-surface-subtle:color-mix(in oklab,var(--foreground,#f4f4f5) 4%,transparent);` +
      `--ew-control-bg:color-mix(in oklab,var(--foreground,#f4f4f5) 5.5%,transparent);` +
      `--ew-control-active:color-mix(in oklab,var(--foreground,#f4f4f5) 11%,var(--card,#18181b));` +
      `--ew-border:var(--border,rgba(255,255,255,.095));` +
      `--ew-border-strong:color-mix(in oklab,var(--foreground,#f4f4f5) 18%,transparent);` +
      `--ew-halo:var(--card,#181819);` +
      `--ew-blue:#89b4fa;--ew-blue-bg:rgba(137,180,250,.12);--ew-blue-bd:rgba(137,180,250,.4);` +
      `--ew-peach:#fab387;--ew-peach-bg:rgba(250,179,135,.12);--ew-peach-bd:rgba(250,179,135,.4);` +
      `--ew-green:#a6e3a1;--ew-green-bg:rgba(166,227,161,.12);--ew-green-bd:rgba(166,227,161,.4);` +
      `--ew-rose:#f38ba8;--ew-rose-bg:rgba(243,139,168,.12);--ew-rose-bd:rgba(243,139,168,.42)` +
    `}`,
    `:root[data-etude-scheme="light"]{${LIGHT_VARS}}`,
    `@media (prefers-color-scheme: light){:root:not([data-etude-scheme="dark"]){${LIGHT_VARS}}}`,
    // Zero-specificity base HTML defaults so custom/React/Tailwind widgets are never clobbered.
    `:where(*,*::before,*::after){box-sizing:border-box}`,
    `:where(body){padding:10px 12px;-webkit-font-smoothing:antialiased}`,
    `:where(button,input,select,textarea){font:inherit;color:inherit}`,
    `:where(button){display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--border);background:var(--ew-control-bg);font-weight:500;cursor:pointer;transition:background-color .12s,border-color .12s,color .12s}`,
    `:where(button:hover:not(:disabled)){background:var(--accent,var(--ew-control-active))}`,
    `:where(button:disabled){opacity:.45;cursor:default}`,
    `:where(button.primary){background:var(--primary);border-color:transparent;color:var(--primary-foreground)}`,
    `:where(button.primary:hover:not(:disabled)){filter:brightness(1.06)}`,
    `:where(input,select,textarea){padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--ew-surface-subtle)}`,
    `:where(input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible){outline:2px solid var(--ew-blue);outline-offset:1px}`,
    `:where(input[type=checkbox],input[type=radio]){padding:0;accent-color:var(--ew-blue)}`,
    `:where(input[type=range]){padding:0;border:0;background:transparent;height:6px;accent-color:var(--ew-blue);cursor:pointer}`,
    `:where(h1,h2,h3){margin:.2em 0 .4em;font-family:var(--font-sans,var(--ew-font-ui));font-weight:600;letter-spacing:-0.015em;line-height:1.3}`,
    `:where(h1){font-size:1.25em}:where(h2){font-size:1.1em}:where(h3){font-size:.98em}`,
    `:where(code,pre){font-family:var(--font-mono,var(--ew-font-mono));font-size:.86em;font-variant-ligatures:none}`,
    `:where(a){color:var(--ew-blue)}`,
    // Standardized Etude Widget UI Kit components (.ew-*)
    `.ew-root{width:100%;max-width:600px;margin:0 auto;display:flex;flex-direction:column;gap:10px;user-select:none;font-family:var(--ew-font-ui);font-size:14px;line-height:1.5}`,
    `.ew-topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-height:32px}`,
    `.ew-tabs{display:inline-flex;height:32px;align-items:center;border-radius:9px;border:1px solid var(--ew-border);background:var(--ew-control-bg);padding:3px;gap:2px;font-family:var(--ew-font-ui);color:var(--muted-foreground)}`,
    `.ew-tab{display:inline-flex;height:24px;align-items:center;justify-content:center;white-space:nowrap;border-radius:6px;padding:0 10px;font-family:var(--ew-font-ui);font-size:12.5px;font-weight:500;border:1px solid transparent;background:transparent;color:var(--muted-foreground);cursor:pointer;transition:background-color .12s,color .12s,border-color .12s}`,
    `.ew-tab:hover:not(:disabled){color:var(--foreground);background:transparent}`,
    `.ew-tab[aria-selected="true"],.ew-tab.is-active{background:var(--ew-control-active);color:var(--foreground);border-color:var(--ew-border)}`,
    `.ew-seg{display:inline-flex;height:32px;align-items:center;border-radius:9px;border:1px solid var(--ew-border);background:var(--ew-control-bg);padding:3px;gap:2px;font-family:var(--ew-font-ui)}`,
    `.ew-seg-btn{display:inline-flex;height:24px;align-items:center;justify-content:center;white-space:nowrap;border-radius:6px;padding:0 10px;font-family:var(--ew-font-ui);font-size:12px;font-weight:500;border:1px solid transparent;background:transparent;color:var(--muted-foreground);cursor:pointer;transition:background-color .12s,color .12s,border-color .12s}`,
    `.ew-seg-btn:hover:not(:disabled){color:var(--foreground);background:transparent}`,
    `.ew-seg-btn[aria-pressed="true"],.ew-seg-btn.is-active{background:var(--ew-control-active);color:var(--foreground);border-color:var(--ew-border)}`,
    `.ew-icon-btn{display:inline-flex;height:32px;width:32px;padding:0;align-items:center;justify-content:center;border-radius:9px;border:1px solid var(--ew-border);background:var(--ew-control-bg);color:var(--muted-foreground);cursor:pointer;transition:color .12s,background-color .12s}`,
    `.ew-icon-btn:hover:not(:disabled){color:var(--foreground);background:var(--ew-control-active)}`,
    `.ew-surface{border-radius:var(--ew-radius);border:1px solid var(--ew-border);background:var(--ew-surface);overflow:hidden;display:flex;flex-direction:column}`,
    `.ew-head{padding:10px 14px 4px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-family:var(--ew-font-ui)}`,
    `.ew-head-title{display:inline-flex;align-items:center;gap:8px;min-width:0;font-size:12.5px;font-weight:500;color:var(--foreground)}`,
    `.ew-head-meta{flex-shrink:0;font-size:12px;color:var(--muted-foreground)}`,
    `.ew-dot{width:7px;height:7px;border-radius:9999px;flex-shrink:0;background:var(--ew-blue);display:inline-block}`,
    `.ew-dot.is-peach{background:var(--ew-peach)}.ew-dot.is-green{background:var(--ew-green)}.ew-dot.is-rose{background:var(--ew-rose)}`,
    `.ew-stage{position:relative;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `.ew-stage>svg,.ew-stage>canvas{display:block;width:100%;height:auto}`,
    `.ew-controls{border-top:1px solid var(--ew-border);background:var(--ew-surface-subtle);padding:10px 14px;display:flex;flex-direction:column;gap:8px}`,
    `.ew-slider-row{display:flex;align-items:center;gap:12px;font-family:var(--ew-font-ui)}`,
    `.ew-slider-row>label,.ew-slider-row>span:first-child{font-size:12.5px;font-weight:500;color:var(--foreground);white-space:nowrap;display:inline-flex;align-items:center;gap:4px}`,
    `.ew-slider-row input[type=range]{flex:1;min-width:0}`,
    `.ew-readout{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-size:14px;min-width:52px;text-align:right;color:var(--foreground);font-variant-numeric:tabular-nums}`,
    `.ew-data-row{border-top:1px solid var(--ew-border);background:var(--ew-surface-subtle);padding:8px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px}`,
    `.ew-data-key{font-family:var(--ew-font-ui);font-size:12px;font-weight:500;color:var(--muted-foreground)}`,
    `.ew-data-val{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;font-size:14.5px;color:var(--foreground)}`,
    `.ew-caption{display:block;margin:0;font-family:var(--ew-font-cm);font-size:14.5px;line-height:1.42;color:var(--muted-foreground);user-select:text}`,
    `.ew-caption-split{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;column-gap:12px;row-gap:4px}`,
    `.ew-split{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}`,
    `@media (min-width: 500px){.ew-split{grid-template-columns:repeat(2,minmax(0,1fr))}}`,
    `.ew-stepper{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-family:var(--ew-font-ui)}`,
    `.ew-step-dots{display:inline-flex;align-items:center;gap:4px}`,
    `.ew-step-dot{height:6px;width:6px;padding:0;border:0;border-radius:9999px;background:var(--ew-border-strong);cursor:pointer;transition:width .15s,background-color .15s}`,
    `.ew-step-dot:hover:not(:disabled){background:var(--muted-foreground)}`,
    `.ew-step-dot[aria-selected="true"],.ew-step-dot.is-active{width:18px;background:var(--ew-blue)}`,
    `.ew-code{border-radius:var(--ew-radius-sm);border:1px solid var(--ew-border);background:var(--ew-surface-subtle);overflow-x:auto;padding:6px 0;user-select:text}`,
    `.ew-code-line{display:flex;align-items:baseline;gap:12px;padding:2px 12px;font-family:var(--ew-font-mono);font-size:12.5px;line-height:1.55;color:var(--muted-foreground);white-space:pre}`,
    `.ew-code-line.is-active{background:var(--ew-blue-bg);color:var(--foreground)}`,
    `.ew-code-num{font-family:var(--ew-font-ui);font-size:11px;width:16px;text-align:right;flex-shrink:0;user-select:none;font-variant-numeric:tabular-nums;opacity:.5}`,
    `.ew-code-line.is-active .ew-code-num{color:var(--ew-blue);font-weight:600;opacity:1}`,
    `.ew-code-note{margin-left:auto;padding-left:16px;font-family:var(--ew-font-cm);font-size:13.5px;color:var(--ew-blue);white-space:nowrap}`,
    `.ew-btn{display:inline-flex;height:28px;align-items:center;justify-content:center;gap:5px;border-radius:7px;border:1px solid var(--ew-border);background:var(--ew-control-bg);padding:0 10px;font-family:var(--ew-font-ui);font-size:12px;font-weight:500;color:var(--foreground);cursor:pointer;transition:background-color .12s,border-color .12s,color .12s}`,
    `.ew-btn:hover:not(:disabled){background:var(--accent,var(--ew-control-active))}`,
    `.ew-btn:disabled{opacity:.4;cursor:default}`,
    `.ew-btn.is-primary{background:var(--ew-blue);border-color:transparent;color:var(--primary-foreground,#141416)}`,
    `.ew-btn.is-primary:hover:not(:disabled){filter:brightness(1.06)}`,
    `.ew-math{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap}`,
    `.ew-var{font-family:var(--ew-font-math);font-style:italic;line-height:1}`,
    `.ew-var sub,.ew-math sub{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;bottom:-.22em;vertical-align:baseline}`,
    `.ew-var sup,.ew-math sup{font-family:var(--ew-font-cm);font-style:normal;font-size:.72em;line-height:0;margin-left:.5px;position:relative;top:-.42em;vertical-align:baseline}`,
    `.ew-tuple{font-family:var(--ew-font-cm);font-style:normal;font-feature-settings:"lnum" 1;display:inline-flex;align-items:baseline;white-space:nowrap;font-variant-numeric:tabular-nums}`,
  ].join("");

  return `<style id="etude-widget-ui-kit">${css}</style>`;
}
