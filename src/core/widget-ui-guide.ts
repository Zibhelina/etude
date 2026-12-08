// Built-in reference for Etude's native Widget UI Kit, served to agents via the `widget_ui` MCP tool
// and `etude_help("widget")`. Matches the stylesheet injected by web/src/components/widget-ui-kit.ts.

export type WidgetUiSection = "all" | "tokens" | "components" | "examples";

const HEADER = `# Etude Widget UI Kit

Every \`\`\`widget fence in Ask automatically receives Etude's live host theme tokens, Computer Modern fonts (KaTeX_Main + KaTeX_Math), modernized flat base controls, and the \`.ew-*\` component stylesheet — zero imports, CDN fetches, or build steps needed.`;

const TOKENS_SECTION = `## Typography Contract (Strict 3-Tier)

1. **UI chrome → Inter (\`var(--font-sans)\` / \`var(--ew-font-ui)\`)**
   Tabs, segmented controls, buttons, stage headers, slider verbs, section labels, and interaction hints.
2. **All mathematics & explanatory captions → Computer Modern (\`var(--ew-font-cm)\`, \`var(--ew-font-math)\`)**
   Use \`.ew-math\`, \`.ew-var\` (with \`<sub>\`/\`<sup>\`), \`.ew-tuple\`, \`.ew-readout\`, \`.ew-data-val\`, and \`.ew-caption\` for ALL mathematical objects, variable names, tuples \`(0, 1, 2)\`, edges \`v_0–v_1\`, coordinates, numeric readouts, equations, and explanatory captions.
   - NEVER use monospace for tuples, coordinates, indices, vectors, or math formulas.
   - NEVER use raw Unicode subscripts like \`v₀\` in sans-serif UI text — write \`<span class="ew-var">v<sub>0</sub></span>\` instead.
3. **Code only → Monospace (\`var(--font-mono)\` / \`var(--ew-font-mono)\`)**
   STRICTLY for source code, pseudocode, CLI commands, file paths, and raw identifiers (\`.ew-code\` or \`<code>\`).

## Pedagogy & UI/UX Discipline

- **Non-degenerate opening state (orientation-first):** Open on an immediately meaningful configuration (e.g., lifted/bent/mid-step, never flat at \`z = 0\` or empty).
- **Calm visual hierarchy (85–90% neutral surface):** Rely on Etude's neutral card/border surfaces + **1 focal accent** (\`--ew-blue\`) and at most **1 contrasting accent** (\`--ew-peach\`, \`--ew-green\`, or \`--ew-rose\`). Use quiet \`7px\` \`.ew-dot\` status indicators instead of loud colored slabs or thick left-bordered callouts.
- **Real 3D for spatial geometry:** When depicting 3D objects, use real perspective projection, pointer drag-to-orbit, a side/profile camera preset button, a subtle reference plane, and vertical height stems.
- **Native \`\`\`answer cards for typed replies:** When asking the user to type Markdown, LaTeX, derivations, or multi-part answers, emit an \`\`\`answer fence instead of building a custom \`<textarea>\` + \`<button class="primary">\` widget.

## Design Tokens (\`--ew-*\` & Host Theme)

Host tokens injected live on \`:root\` (auto-synced on dark/light switch):
- Surfaces & ink: \`--background\`, \`--foreground\`, \`--card\`, \`--popover\`, \`--muted-foreground\`, \`--border\`, \`--accent\`, \`--primary\`, \`--primary-foreground\`

Widget UI Kit tokens (adapt automatically to dark Mocha / light Latte):
- Fonts: \`--ew-font-ui\`, \`--ew-font-cm\`, \`--ew-font-math\`, \`--ew-font-mono\`
- Geometry: \`--ew-radius\` (\`12px\`), \`--ew-radius-sm\` (\`8px\`)
- Surfaces: \`--ew-surface\`, \`--ew-surface-subtle\`, \`--ew-control-bg\`, \`--ew-control-active\`, \`--ew-border\`, \`--ew-border-strong\`, \`--ew-halo\` (SVG text halo matching card background)
- Semantic accents (each has \`-bg\` tint and \`-bd\` border):
  - \`--ew-blue\` / \`--ew-blue-bg\` / \`--ew-blue-bd\` (primary focal accent)
  - \`--ew-peach\` / \`--ew-peach-bg\` / \`--ew-peach-bd\` (contrasting/secondary accent)
  - \`--ew-green\` / \`--ew-green-bg\` / \`--ew-green-bd\` (valid/pass state)
  - \`--ew-rose\` / \`--ew-rose-bg\` / \`--ew-rose-bd\` (conflict/error state)`;

const COMPONENTS_SECTION = `## Component Classes (\`.ew-*\`)

Layout & chrome (Inter):
- \`.ew-root\` — centered \`max-width: 600px\` vertical flex stack (\`gap: 10px\`)
- \`.ew-topbar\` — wrapping \`min-height: 32px\` top toolbar (\`justify-content: space-between\`)
- \`.ew-tabs\` / \`.ew-tab\` — 32px pill-in-rail tab strip; active state via \`aria-selected="true"\` or \`.is-active\`
- \`.ew-seg\` / \`.ew-seg-btn\` — 32px segmented control; active state via \`aria-pressed="true"\` or \`.is-active\`
- \`.ew-icon-btn\` — \`32×32px\` square icon button (e.g., reset view)
- \`.ew-btn\` — \`28px\` flat secondary button (\`.ew-btn.is-primary\` for primary action)
- \`.ew-split\` — responsive 1-col / 2-col (\`@media (min-width: 500px)\`) side-by-side comparison grid

Surface & stage:
- \`.ew-surface\` — \`12px\` bordered card container (\`overflow: hidden\`)
- \`.ew-head\` — compact header row with \`.ew-head-title\` (left) and \`.ew-head-meta\` (right)
- \`.ew-dot\` — quiet \`7px\` status indicator dot (\`style="background:var(--ew-peach)"\` or \`.is-peach\`, \`.is-green\`, \`.is-rose\`)
- \`.ew-stage\` — centered visual container for \`<svg>\` or \`<canvas>\`
- \`.ew-controls\` — subtle top-bordered footer bar for interactive controls
- \`.ew-slider-row\` — \`label\` + \`<input type="range">\` + \`.ew-readout\` (tabular Computer Modern)
- \`.ew-data-row\` — subtle top-bordered key/value strip with \`.ew-data-key\` (Inter) and \`.ew-data-val\` (Computer Modern)
- \`.ew-caption\` — Computer Modern editorial caption below the surface

Traces & code:
- \`.ew-stepper\` — previous/next buttons + \`.ew-step-dots\` (\`.ew-step-dot\` with \`aria-selected="true"\` / \`.is-active\`) + step counter
- \`.ew-code\` — code/pseudocode container (ONLY home of monospace)
  - \`.ew-code-line\` (\`.is-active\` highlights active line with \`--ew-blue-bg\`)
  - \`.ew-code-num\` (tabular line number) + \`<code>...</code>\` + optional \`.ew-code-note\` (Computer Modern inline annotation)

Math typography helpers (Computer Modern):
- \`.ew-math\` — inline upright Computer Modern math span (e.g. \`<span class="ew-math"><span class="ew-var">v<sub>0</sub></span>–<span class="ew-var">v<sub>1</sub></span></span>\`)
- \`.ew-var\` — italic math variable (\`KaTeX_Math\`) with upright \`<sub>\` / \`<sup>\` (\`KaTeX_Main\`)
- \`.ew-tuple\` — ordered tuple / coordinate triple in Computer Modern (e.g. \`<span class="ew-tuple">(0, 1, 2)</span>\`)
- In SVG diagrams: use \`font-family="var(--ew-font-math)" font-style="italic"\` for variables, \`font-family="var(--ew-font-cm)"\` for numbers/subscripts, and \`stroke="var(--ew-halo)" stroke-width="3.5" paint-order="stroke"\` for crisp halos over geometry.

Chat bridge:
- Call \`etude.send("text")\` or put \`data-etude-send="text"\` on a button to send a user turn back to the chat (only on direct user click).`;

const EXAMPLES_SECTION = `## Copy-Pasteable HTML Skeletons

### (a) Interactive Stage (Topbar + Tabs + Segmented View + Surface + Slider + Caption)

\`\`\`html
<div class="ew-root">
  <div class="ew-topbar">
    <div class="ew-tabs" role="tablist">
      <button class="ew-tab" role="tab" aria-selected="true" data-mode="bent">Bent fold</button>
      <button class="ew-tab" role="tab" aria-selected="false" data-mode="flat">Planar</button>
    </div>
    <div style="display:inline-flex;gap:6px;align-items:center">
      <div class="ew-seg" role="group">
        <button class="ew-seg-btn" aria-pressed="true" data-cam="iso">3D</button>
        <button class="ew-seg-btn" aria-pressed="false" data-cam="side">Side</button>
      </div>
      <button class="ew-icon-btn" id="reset" title="Reset view" aria-label="Reset view">↺</button>
    </div>
  </div>

  <div class="ew-surface">
    <div class="ew-head">
      <span class="ew-head-title"><span class="ew-dot"></span>Hinge lift along <span class="ew-math"><span class="ew-var">v<sub>0</sub></span>–<span class="ew-var">v<sub>2</sub></span></span></span>
      <span class="ew-head-meta">Drag to orbit</span>
    </div>
    <div class="ew-stage">
      <svg id="stage" viewBox="0 0 560 240" aria-label="Interactive diagram"></svg>
    </div>
    <div class="ew-controls">
      <div class="ew-slider-row">
        <label for="lift">Lift <span class="ew-var">z</span></label>
        <input id="lift" type="range" min="0" max="1.6" step="0.05" value="1.1">
        <span class="ew-readout" id="lift-out">+1.10</span>
      </div>
    </div>
  </div>

  <div class="ew-caption">
    <span>Lifting <span class="ew-var">v<sub>3</sub></span> out of the <span class="ew-math"><span class="ew-var">xy</span></span>-plane splits the quad along <span class="ew-tuple">(0, 2)</span>.</span>
  </div>
</div>
\`\`\`

### (b) Side-by-Side Comparison + Stepper + Active Code Trace

\`\`\`html
<div class="ew-root">
  <div class="ew-split">
    <div class="ew-surface">
      <div class="ew-head">
        <span class="ew-head-title"><span class="ew-dot"></span>Before swap</span>
        <span class="ew-head-meta">Step 1</span>
      </div>
      <div class="ew-stage">
        <svg viewBox="0 0 280 150"></svg>
      </div>
      <div class="ew-data-row">
        <span class="ew-data-key">Triple</span>
        <span class="ew-data-val"><span class="ew-tuple">(0, 1, 2)</span></span>
      </div>
    </div>
    <div class="ew-surface">
      <div class="ew-head">
        <span class="ew-head-title"><span class="ew-dot is-peach"></span>After swap</span>
        <span class="ew-head-meta">Step 2</span>
      </div>
      <div class="ew-stage">
        <svg viewBox="0 0 280 150"></svg>
      </div>
      <div class="ew-data-row">
        <span class="ew-data-key">Triple</span>
        <span class="ew-data-val"><span class="ew-tuple">(0, 2, 1)</span></span>
      </div>
    </div>
  </div>

  <div class="ew-code">
    <div class="ew-code-line"><span class="ew-code-num">1</span><code>let tmp = a[i];</code></div>
    <div class="ew-code-line is-active"><span class="ew-code-num">2</span><code>a[i] = a[j];</code><span class="ew-code-note"><span class="ew-var">a<sub>1</sub></span> ← 2</span></div>
    <div class="ew-code-line"><span class="ew-code-num">3</span><code>a[j] = tmp;</code></div>
  </div>

  <div class="ew-stepper">
    <div style="display:inline-flex;gap:6px">
      <button class="ew-btn" id="prev">Prev</button>
      <button class="ew-btn" id="next">Next</button>
    </div>
    <div style="display:inline-flex;align-items:center;gap:10px">
      <div class="ew-step-dots" role="tablist" aria-label="Steps">
        <button class="ew-step-dot" role="tab" aria-selected="false" aria-label="Step 1"></button>
        <button class="ew-step-dot" role="tab" aria-selected="true" aria-label="Step 2"></button>
        <button class="ew-step-dot" role="tab" aria-selected="false" aria-label="Step 3"></button>
      </div>
      <span class="ew-math" style="font-size:13px;color:var(--muted-foreground)">2 / 3</span>
    </div>
  </div>
</div>
\`\`\``;

/** Returns Etude's built-in Widget UI Kit reference for agents (`"all"`, `"tokens"`, `"components"`, or `"examples"`). */
export function widgetUiGuide(section?: string): string {
  const key = (section ?? "all").trim().toLowerCase();
  if (key === "tokens") return `${HEADER}\n\n${TOKENS_SECTION}`;
  if (key === "components") return `${HEADER}\n\n${COMPONENTS_SECTION}`;
  if (key === "examples") return `${HEADER}\n\n${EXAMPLES_SECTION}`;
  return `${HEADER}\n\n${TOKENS_SECTION}\n\n${COMPONENTS_SECTION}\n\n${EXAMPLES_SECTION}`;
}
