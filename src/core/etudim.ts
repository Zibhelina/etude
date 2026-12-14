// Etudim: Etude's built-in Manim-TS WebGL2 + declarative interactive visual engine.
// Wraps the bundled widget UI guide, strict spec validator, CSS tokens, and base/Manim runtimes.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { widgetUiGuide } from "./widget-ui-guide.ts";
import { validateWidgetSpec, type WidgetSpec, type WidgetSpecKind } from "./widget-spec-schema.ts";
import { buildWidgetLookCss } from "../../web/src/lib/widget-ui-css.ts";
import { ETUDE_WIDGETS_RUNTIME_JS } from "../../web/src/lib/etude-widgets-runtime.ts";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const MANIM_SPEC_KINDS: ReadonlySet<string> = new Set(["plane", "surface3d", "equation", "manim"]);
export const MANIM_REQUIRED_KINDS: ReadonlySet<string> = new Set(["surface3d", "equation", "manim"]);

export type EtudimEngine = "manim" | "base";
export type EtudimRenderMode = "etude-hosted" | "standalone";
export type EtudimGuideSection = "all" | "specs" | "tokens" | "components" | "examples" | "scene";

export interface EtudimValidationResult {
  ok: boolean;
  kind: WidgetSpecKind | string | null;
  engine: EtudimEngine;
  errors: string[];
}

export interface RenderEtudimOptions {
  spec?: unknown;
  script?: string;
  title?: string;
  mode?: EtudimRenderMode;
  engine?: "auto" | EtudimEngine;
}

export interface RenderEtudimResult {
  html: string;
  mode: EtudimRenderMode;
  engine: EtudimEngine;
  kind: WidgetSpecKind | "custom";
  title: string;
  bytes: number;
}

const ETUDIM_INTRO = `# Etudim — Etude Interactive Visual Engine

Etudim is Etude's built-in visual runtime combining Manim-TS WebGL2 math scenes (\`manim\`, \`plane\`, \`surface3d\`, \`equation\`), auto-laid-out diagrams (\`tree\`, \`graph\`, \`trace\`, \`plot\`), and the frameless Notion × 3Blue1Brown \`.ew-*\` component kit with automatic dark/light theme sync.

**The UI library is the foundation, not the ceiling:** keep \`.ew-frame\`, \`.ew-tabs\`, \`.ew-controls\`, \`.ew-props\`, \`.ew-caption\`, and \`var(--ew-*)\` tokens as your stable shell, and freely compose \`.ew-frame-stage\` with real maps, web photos/diagrams, generated images, procedural \`<canvas>\`/WebGL/shaders, or rendered video under exact vector overlays whenever pure UI/SVG primitives are not the best fit.

**When to emit declarative \`\`\`widget JSON vs rendered HTML:**
- **In Ask chat (default):** Validate your spec with \`etudim\` (\`action: "validate"\`) and emit a plain \`\`\`widget JSON fence directly. Etude mounts it natively with zero HTML boilerplate.
- **For hybrid multi-layer scenes (maps, photos, generated art, procedural canvas/WebGL/video):** Keep the \`.ew-frame\` chrome and layer real/generated/procedural media (\`https:\`, \`data:\`, \`blob:\`) behind exact coordinate-locked SVG/Canvas overlays inside \`.ew-frame-stage\`.
- **For reusable Notebook figures or custom JS scenes:** Call \`etudim\` with \`action: "render"\` and \`save_note: { title, parent? }\` (or \`etude etudim render --note "..."\`) to create a compact \`etude-hosted\` web file (\`kind: "web"\`) inside the collection that opens in Notebook tabs and page portals.
- **For offline standalone exports (CLI only):** Pass \`mode: "standalone"\` to bundle the full \`.ew-*\` stylesheet and runtime into a single self-contained HTML file.`;

const SCENE_SECTION = `## Custom Scenes (\`window.EtudeManimWidgets\` & \`window.EtudeWidgets\`)

When a lesson needs custom interaction beyond a single declarative JSON spec, pass \`script\` to \`etudim\` (\`action: "render"\`) or \`etude etudim render --script ...\`.

Your script runs after the runtime initializes inside an IIFE with four bindings:
- \`root\` — the mount element (\`<div id="etudim-root">\`)
- \`EtudeManimWidgets\` — available when \`engine: "manim"\`:
  - \`mount(el, spec)\` / \`render(el, spec)\` — render a validated \`plane\`, \`surface3d\`, \`equation\`, or \`manim\` spec into \`el\`
  - \`unmount(el)\` — dispose WebGL resources before remounting
  - \`validateWidgetSpec(spec)\`, \`isManimKind(kind)\`, \`MANIM_SPEC_KINDS\`
- \`EtudeWidgets\` — available when \`engine: "base"\`:
  - \`mount(el, spec)\` / \`mountWidgetSpec(spec, el)\` / \`renderWidgetSpec(el, spec)\` — render \`tree\`, \`graph\`, \`trace\`, \`plot\`, or fallback \`plane\` specs
  - \`validateWidgetSpec(spec)\`, \`buildTreeSvg(...)\`
- \`spec\` — the validated declarative spec object if one was also supplied (else \`null\`)

### Live theme sync & tokens

Etudim automatically synchronizes Etude's dark/light theme on \`:root\` (\`data-etude-scheme="dark" | "light"\`) and dispatches a window \`"etude:theme"\` \`CustomEvent\` whenever the host theme changes. Always style custom elements using \`.ew-*\` classes (\`.ew-frame\`, \`.ew-frame-head\`, \`.ew-frame-stage\`, \`.ew-controls\`, \`.ew-slider-row\`, \`.ew-props\`, \`.ew-tabs\`, \`.ew-caption\`) and \`var(--ew-*)\` CSS variables rather than hardcoded hex colors.

### Custom scene example (mounting & updating a Manim scene)

\`\`\`js
root.innerHTML = \`
  <div class="ew-frame">
    <div id="scene-host"></div>
    <div class="ew-controls">
      <div class="ew-slider-row">
        <label for="amp">Amplitude <span class="ew-var">A</span></label>
        <input id="amp" type="range" min="0.5" max="2" step="0.1" value="1">
        <span class="ew-readout" id="amp-val">1.0</span>
      </div>
    </div>
  </div>
\`;
const host = root.querySelector("#scene-host");
const slider = root.querySelector("#amp");
const out = root.querySelector("#amp-val");
function draw() {
  const a = Number(slider.value);
  out.textContent = a.toFixed(1);
  EtudeManimWidgets.unmount(host);
  EtudeManimWidgets.mount(host, {
    kind: "plane",
    title: "Scaled sine wave",
    viewBox: { x: [-4, 4], y: [-2.4, 2.4] },
    curves: [{ expr: \`\${a} * sin(x)\`, tone: "blue" }],
  });
}
slider.addEventListener("input", draw);
draw();
\`\`\``;

/** Compact .ew-* fallback stylesheet for etude-hosted HTML so web files stay <6 KB while matching Workspace Controls standalone or inside Etude. */
const HOSTED_BASE_CSS = [
  `:root:not([data-etude-host="1"]){--foreground:#eceae4;--muted-foreground:#9c988f;--card:#201f1d;--popover:#282725;--border:rgba(255,255,255,.1);--primary:#7db0b3;--primary-foreground:#1b1b1a}`,
  `:root:not([data-etude-host="1"])[data-etude-scheme="light"]{--foreground:#1f1e1c;--muted-foreground:#6e6b64;--card:#fff;--popover:#fff;--border:rgba(24,24,27,.11);--primary:#286d68;--primary-foreground:#fff}`,
  `@media(prefers-color-scheme:light){:root:not([data-etude-host="1"]):not([data-etude-scheme="dark"]){--foreground:#1f1e1c;--muted-foreground:#6e6b64;--card:#fff;--popover:#fff;--border:rgba(24,24,27,.11);--primary:#286d68;--primary-foreground:#fff}}`,
  `:root{--ew-font-ui:var(--font-sans,"Inter",system-ui,sans-serif);--ew-font-cm:"KaTeX_Main","Latin Modern Roman",Georgia,serif;--ew-font-math:"KaTeX_Math","KaTeX_Main",Georgia,serif;--ew-font-mono:var(--font-mono,ui-monospace,monospace);--ew-h:32px;--ew-fh:34px;--ew-fg:var(--foreground,#eceae4);--ew-muted:var(--muted-foreground,#9c988f);--ew-surface:var(--card,#201f1d);--ew-hover:color-mix(in oklab,var(--ew-fg) 6%,transparent);--ew-active:color-mix(in oklab,var(--ew-fg) 8%,transparent);--ew-border:color-mix(in oklab,var(--ew-fg) 9%,transparent);--ew-halo:var(--card,#201f1d);--ew-blue:#89b4fa;--ew-gold:#e5c158;--ew-peach:#fab387;--ew-green:#a6e3a1;--ew-rose:#f38ba8}`,
  `:root[data-etude-scheme="light"],:root:not([data-etude-scheme])[data-scheme="light"]{--ew-blue:#2563a8;--ew-gold:#b86b14;--ew-peach:#b85b22;--ew-green:#2d7a36;--ew-rose:#bf365e}`,
  `@media(prefers-color-scheme:light){:root:not([data-etude-scheme="dark"]):not([data-scheme="dark"]){--ew-blue:#2563a8;--ew-gold:#b86b14;--ew-peach:#b85b22;--ew-green:#2d7a36;--ew-rose:#bf365e}}`,
  `@media(pointer:coarse){:root{--ew-h:44px;--ew-fh:44px}}`,
  `*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent;color:var(--ew-fg);font:14px/1.5 var(--ew-font-ui)}#etudim-root{width:100%}`,
  `.ew-frame{display:flex;flex-direction:column;gap:8px;padding:6px 0 10px}`,
  `.ew-frame-head{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap}.ew-frame-titles{display:flex;align-items:baseline;gap:8px}.ew-frame-title{font-weight:600}.ew-frame-sub,.ew-prop-key{font:13.5px var(--ew-font-cm);color:var(--ew-muted)}`,
  `.ew-frame-stage{width:100%;overflow:hidden}.ew-controls{display:flex;flex-direction:column;gap:8px;padding:10px 14px;border:1px solid var(--ew-border);border-radius:12px;background:color-mix(in oklab,var(--ew-fg) 3.5%,transparent)}`,
  `.ew-btn,.ew-tab{display:inline-flex;align-items:center;cursor:pointer;font:500 13.5px/1 var(--ew-font-ui)}`,
  `.ew-btn{justify-content:center;gap:6px;height:var(--ew-h);padding:0 11px;border-radius:8px;border:1px solid var(--ew-border);background:var(--ew-surface);color:var(--ew-fg);font-weight:520}.ew-btn:hover:not(:disabled){background:var(--ew-hover)}.ew-btn.is-primary{background:var(--primary,var(--ew-blue));border-color:transparent;color:var(--primary-foreground,#1b1b1a)}.ew-btn.is-ghost{border-color:transparent;background:transparent;color:var(--ew-muted)}.ew-btn:disabled{opacity:.45;cursor:default}`,
  `.ew-slider-row{display:flex;align-items:center;gap:10px;min-height:var(--ew-h);font:14px var(--ew-font-cm)}.ew-slider-row input[type=range]{flex:1;accent-color:var(--primary,var(--ew-blue))}.ew-readout,.ew-prop-val{font-family:var(--ew-font-cm);font-variant-numeric:tabular-nums}`,
  `.ew-tabs{display:inline-flex;flex-wrap:wrap;gap:3px}.ew-tab{height:var(--ew-fh);border:0;background:transparent;color:var(--ew-muted);padding:0 12px;border-radius:9999px}.ew-tab:hover:not(:disabled,[aria-disabled="true"]){background:var(--ew-hover);color:var(--ew-fg)}.ew-tab[aria-selected="true"],.ew-tab.is-active{background:var(--ew-active);color:var(--ew-fg);font-weight:570}`,
  `.ew-props{display:flex;flex-direction:column;gap:4px}.ew-props.is-inline{flex-direction:row;flex-wrap:wrap;gap:6px 8px}.ew-prop-row{display:flex;align-items:baseline;gap:8px;font-size:13.5px}`,
  `.ew-caption{margin:0;font:14px/1.5 var(--ew-font-cm);color:var(--ew-muted)}.ew-math,.ew-tuple{font-family:var(--ew-font-cm)}.ew-var{font-family:var(--ew-font-math);font-style:italic}.ew-error{padding:10px 12px;border-radius:12px;border:1px solid var(--ew-border);color:var(--ew-rose);font-size:13px}`,
].join("");

const THEME_SYNC_JS = [
  `(()=>{if(document.getElementById("etude-host-theme"))return;`,
  `const apply=(vars,scheme)=>{let el=document.getElementById("etudim-host-theme");if(!el){el=document.createElement("style");el.id="etudim-host-theme";(document.head||document.documentElement).prepend(el)}`,
  `const d=Object.entries(vars||{}).filter(([k,v])=>typeof k==="string"&&k.startsWith("--")&&typeof v==="string").map(([k,v])=>k+":"+v).join(";");`,
  `const sc=scheme==="light"?"light":"dark";el.textContent=":root{color-scheme:"+sc+";"+d+"}";document.documentElement.dataset.etudeHost="1";document.documentElement.dataset.etudeScheme=sc;`,
  `window.dispatchEvent(new CustomEvent("etude:theme",{detail:{scheme:sc,vars:vars||{}}}))};`,
  `addEventListener("message",(e)=>{if(e.data&&e.data.etudeTheme===1)apply(e.data.vars,e.data.colorScheme)});})();`,
].join("");

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeInlineScript(s: string): string {
  return s.replace(/<\/script/gi, "<\\/script");
}

export function escapeInlineJson(s: string): string {
  return s.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

let cachedManimRuntime: string | null = null;

/** Loads Etude's bundled `manim-runtime.js` safely from the package root. */
export function loadManimRuntimeJs(): string {
  if (cachedManimRuntime !== null) return cachedManimRuntime;
  const candidates = [
    join(PACKAGE_ROOT, "web", "public", "etude-widgets", "manim-runtime.js"),
    join(PACKAGE_ROOT, "web", "dist", "etude-widgets", "manim-runtime.js"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      cachedManimRuntime = readFileSync(p, "utf8");
      return cachedManimRuntime;
    }
  }
  throw new Error("Bundled Etudim Manim runtime (manim-runtime.js) was not found.");
}

/** Returns the Etudim reference guide (`"all"`, `"specs"`, `"tokens"`, `"components"`, `"examples"`, or `"scene"`). */
export function etudimGuide(section?: string): string {
  const key = (section ?? "all").trim().toLowerCase();
  if (key === "scene") return `${ETUDIM_INTRO}\n\n${SCENE_SECTION}`;
  if (key === "specs" || key === "tokens" || key === "components" || key === "examples") {
    return `${ETUDIM_INTRO}\n\n${widgetUiGuide(key)}`;
  }
  return `${ETUDIM_INTRO}\n\n${widgetUiGuide("all")}\n\n${SCENE_SECTION}`;
}

/** Validates a declarative Etudim widget spec and reports its kind and runtime engine (`"manim"` or `"base"`). */
export function validateEtudimSpec(spec: unknown): EtudimValidationResult {
  const res = validateWidgetSpec(spec);
  if (res.ok) {
    const engine: EtudimEngine = MANIM_SPEC_KINDS.has(res.spec.kind) ? "manim" : "base";
    return { ok: true, kind: res.spec.kind, engine, errors: [] };
  }
  const rawKind = spec && typeof spec === "object" && !Array.isArray(spec) && typeof (spec as Record<string, unknown>).kind === "string"
    ? ((spec as Record<string, unknown>).kind as string)
    : null;
  const engine: EtudimEngine = rawKind && MANIM_SPEC_KINDS.has(rawKind) ? "manim" : "base";
  return { ok: false, kind: rawKind, engine, errors: res.errors };
}

/** Renders a validated declarative spec and/or custom scene script into `etude-hosted` or `standalone` HTML. */
export function renderEtudimHtml(opts: RenderEtudimOptions): RenderEtudimResult {
  const hasSpec = opts.spec !== undefined && opts.spec !== null;
  const scriptText = typeof opts.script === "string" && opts.script.trim().length > 0 ? opts.script : undefined;
  if (!hasSpec && !scriptText) {
    throw new Error("Provide a declarative spec, a custom scene script, or both.");
  }

  let validSpec: WidgetSpec | null = null;
  if (hasSpec) {
    const checked = validateWidgetSpec(opts.spec);
    if (!checked.ok) {
      throw new Error(`Invalid Etudim spec: ${checked.errors.join("; ")}`);
    }
    validSpec = checked.spec;
  }

  const mode: EtudimRenderMode = opts.mode ?? "etude-hosted";
  if (mode !== "etude-hosted" && mode !== "standalone") {
    throw new Error(`Invalid render mode "${String(opts.mode)}" (use "etude-hosted" or "standalone").`);
  }

  const reqEngine = opts.engine ?? "auto";
  if (reqEngine !== "auto" && reqEngine !== "manim" && reqEngine !== "base") {
    throw new Error(`Invalid engine "${String(opts.engine)}" (use "auto", "manim", or "base").`);
  }

  if (validSpec && reqEngine === "base" && MANIM_REQUIRED_KINDS.has(validSpec.kind)) {
    throw new Error(`Widget kind "${validSpec.kind}" requires engine "manim".`);
  }

  const engine: EtudimEngine =
    reqEngine !== "auto"
      ? reqEngine
      : validSpec
      ? MANIM_SPEC_KINDS.has(validSpec.kind)
        ? "manim"
        : "base"
      : "manim";

  const kind: WidgetSpecKind | "custom" = validSpec ? validSpec.kind : "custom";
  const title = (opts.title ?? validSpec?.title ?? "Etudim scene").trim() || "Etudim scene";

  const headCss =
    mode === "standalone" || engine === "base"
      ? `${buildWidgetLookCss({ mainRegular: "", mainItalic: "", mainBold: "", mathItalic: "" })}<style>html,body{margin:0;padding:0;background:transparent;color:var(--ew-fg);font-family:var(--ew-font-ui)}#etudim-root{width:100%}</style>`
      : `<style id="etudim-hosted-base">${HOSTED_BASE_CSS}</style>`;

  let runtimeTag = "";
  if (engine === "manim") {
    runtimeTag =
      mode === "standalone"
        ? `<script>${escapeInlineScript(loadManimRuntimeJs())}</script>`
        : `<script src="/etude-widgets/manim-runtime.js"></script>`;
  } else {
    const needsBaseRuntime = mode === "standalone" || validSpec !== null || Boolean(scriptText && /\bEtudeWidgets\b/.test(scriptText));
    if (needsBaseRuntime) {
      runtimeTag = `<script>${escapeInlineScript(ETUDE_WIDGETS_RUNTIME_JS)}</script>`;
    }
  }

  const specJson = validSpec ? escapeInlineJson(JSON.stringify(validSpec)) : "null";
  const mountLines: string[] = [];
  if (validSpec) {
    const runtimeGlobal = engine === "manim" ? "EtudeManimWidgets" : "EtudeWidgets";
    mountLines.push(
      `if(!window.${runtimeGlobal})throw new Error("${runtimeGlobal} failed to initialize");`,
      `window.${runtimeGlobal}.mount(root,spec);`,
    );
  }
  if (scriptText) {
    const scriptJson = escapeInlineJson(JSON.stringify(scriptText));
    mountLines.push(`(new Function("root","EtudeWidgets","EtudeManimWidgets","spec",${scriptJson}))(root,window.EtudeWidgets,window.EtudeManimWidgets,spec);`);
  }

  const bootScript =
    `<script>${THEME_SYNC_JS}(()=>{const root=document.getElementById("etudim-root");const spec=${specJson};` +
    `try{${mountLines.join("")}}catch(e){if(root){root.innerHTML="";const f=document.createElement("div");f.className="ew-frame";const d=document.createElement("div");d.className="ew-error";d.textContent="Etudim error: "+(e&&e.message?e.message:String(e));f.appendChild(d);root.appendChild(f);}}})();</script>`;

  const html =
    `<!doctype html><html lang="en" data-etudim="1"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(title)}</title>${headCss}</head>` +
    `<body><div id="etudim-root" data-etudim="1"></div>${runtimeTag}${bootScript}</body></html>`;

  return {
    html,
    mode,
    engine,
    kind,
    title,
    bytes: Buffer.byteLength(html, "utf8"),
  };
}
