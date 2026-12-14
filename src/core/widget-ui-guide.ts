// Generated from @zibhelina/etude-widgets — do not hand-edit.

// Built-in reference for the Etude Widget UI Kit and declarative JSON spec runtime.
// Pure zero-dependency TypeScript module compatible with agent help tools and bundlers.

export type WidgetUiSection = "all" | "specs" | "tokens" | "components" | "examples";

const HEADER = `# Etude Widget UI Kit

Every \`\`\`widget fence automatically receives live host theme tokens (dark & light), Computer Modern fonts (KaTeX_Main + KaTeX_Math), flat base controls, the frameless Notion x 3Blue1Brown \`.ew-*\` stylesheet, and the zero-setup declarative JSON widget runtime.`;

const SPECS_SECTION = `## Tier 1 Default: Declarative JSON Specs (Recommended for All Models)

Before writing custom HTML, CSS, or hand-placed SVG coordinates, emit a JSON object with a \`kind\` field inside a plain \`\`\`widget fence (never \`\`\`widget card). The built-in runtime handles collision-free layout, Notion x 3Blue1Brown framing, Computer Modern math typography, and dark/light theme sync automatically.

Supported \`kind\` values:

1. **\`"tree"\`** — auto-laid-out hierarchy (\`d3-hierarchy\`, zero manual node coordinates)
   \`\`\`json
   {
     "kind": "tree",
     "title": "Binary space partition",
     "subtitle": "2 levels",
     "root": {
       "label": "Root · 6",
       "children": [
         { "label": "Left · 5", "tone": "blue" },
         { "label": "Right · 1", "tone": "peach" }
       ]
     },
     "properties": [{ "key": "Balance", "value": "5 : 1" }],
     "caption": "Each internal node stores an axis-aligned box enclosing its children."
   }
   \`\`\`
   Optional: \`orientation: "vertical" | "horizontal"\`, \`tabs: [{ id, label, root, caption?, properties? }]\`, node \`sub\`, \`dashed\`, \`edgeLabel\`.

2. **\`"graph"\`** — auto-laid-out DAG, pipeline, or state machine (\`dagre\` / \`elkjs\`)
   \`\`\`json
   {
     "kind": "graph",
     "title": "Ray traversal pipeline",
     "direction": "LR",
     "nodes": [
       { "id": "ray", "label": "Cast ray", "tone": "gold" },
       { "id": "box", "label": "Test AABB", "tone": "blue" },
       { "id": "skip", "label": "Prune subtree", "tone": "muted", "dashed": true },
       { "id": "tri", "label": "Intersect leaf", "tone": "green" }
     ],
     "edges": [
       { "from": "ray", "to": "box" },
       { "from": "box", "to": "skip", "label": "miss", "dashed": true },
       { "from": "box", "to": "tri", "label": "hit", "tone": "blue" }
     ],
     "caption": "Missed bounding boxes discard entire subtrees without touching leaf triangles."
   }
   \`\`\`
   Optional: \`direction: "LR" | "TB"\`, node \`group\`, \`sub\`, \`tabs\`.

3. **\`"plane"\`** — Manim-TS WebGL2 interactive 2D math scene (GPU Bezier \`curves\`, \`GlowDot\`/\`TrueDot\` \`points\`, \`vectors\`, \`segments\`, \`polygons\`, \`vectorField\`, \`labels\`, sliders, preset \`modes\`/\`tabs\`, optional draggable \`splitLine\` and live \`partition\` AABB + side tree)
   \`\`\`json
   {
     "kind": "plane",
     "title": "Cubic tangent line",
     "viewBox": { "x": [-3, 3], "y": [-2.2, 2.2] },
     "sliders": [{ "id": "x0", "label": "Point", "symbol": "x0", "min": -2.2, "max": 2.2, "step": 0.05, "value": 1.4 }],
     "curves": [{ "expr": "0.25 * x^3 - x", "range": [-2.6, 2.6], "tone": "blue", "animate": "create" }],
     "points": [{ "x": "x0", "y": "0.25 * x0^3 - x0", "tone": "gold", "glow": true }],
     "properties": [{ "key": "slope", "value": "{{round(0.75 * x0^2 - 1, 2)}}", "tone": "gold" }],
     "caption": "Drag x0 to trace how the tangent slope changes along the cubic."
   }
   \`\`\`

4. **\`"trace"\`** — interactive 1-line-per-click code and live variable state stepper
   \`\`\`json
   {
     "kind": "trace",
     "title": "In-place swap",
     "code": ["let tmp = a[i];", "a[i] = a[j];", "a[j] = tmp;"],
     "steps": [
       { "line": 1, "note": "tmp = 4", "state": [{ "key": "tmp", "value": 4, "tone": "blue" }], "caption": "Save a[i] before overwriting." },
       { "line": 2, "note": "a[i] = 9", "state": [{ "key": "a[i]", "value": 9, "tone": "gold" }, { "key": "tmp", "value": 4 }], "caption": "Move a[j] into slot i." },
       { "line": 3, "note": "a[j] = 4", "state": [{ "key": "a[i]", "value": 9 }, { "key": "a[j]", "value": 4, "tone": "green" }], "caption": "Restore saved value into slot j." }
     ]
   }
   \`\`\`

5. **\`"plot"\`** — editorial SVG data chart (\`mark: "line" | "bar" | "dot" | "area"\`)
   \`\`\`json
   {
     "kind": "plot",
     "title": "Traversal cost vs scene size",
     "mark": "line",
     "xLabel": "Triangles (log10 N)",
     "yLabel": "Box tests",
     "series": [
       { "name": "BVH", "tone": "blue", "data": [{ "x": 2, "y": 7 }, { "x": 4, "y": 14 }, { "x": 6, "y": 20 }] },
       { "name": "Linear", "tone": "peach", "dashed": true, "data": [{ "x": 2, "y": 25 }, { "x": 4, "y": 60 }, { "x": 6, "y": 95 }] }
     ],
     "caption": "Hierarchical pruning turns linear scans into logarithmic traversal."
   }
   \`\`\`

6. **\`"surface3d"\`** — interactive WebGL2 Manim-TS 3D surface (\`ThreeDScene\`, two-pass translucent \`Surface3D\`, \`SurfaceMesh\`, orbit/pan/zoom camera, optional \`sliders\`, \`points3d\`, \`vectors3d\`)
   \`\`\`json
   {
     "kind": "surface3d",
     "title": "Saddle surface",
     "expr": "a * (x^2 - y^2) * 0.2",
     "uRange": [-2.4, 2.4],
     "vRange": [-2.4, 2.4],
     "tone": "blue",
     "sliders": [{ "id": "a", "label": "Curvature", "symbol": "a", "min": -1.5, "max": 1.5, "step": 0.1, "value": 1.0 }],
     "caption": "Drag to orbit, scroll to zoom, and adjust curvature a."
   }
   \`\`\`

7. **\`"equation"\`** — offline MathJax vector \`MathTex\` stepper with \`t2c\` semantic coloring, \`TransformMatchingTex\` morphing (\`keyMap\` + LCS), and \`FlashAround\`
   \`\`\`json
   {
     "kind": "equation",
     "title": "Pythagorean identity",
     "steps": [
       { "latex": "a^2 + b^2 = c^2", "label": "Squares", "isolate": ["a^2", "b^2", "c^2", "+", "="], "t2c": { "a^2": "blue", "c^2": "gold" } },
       { "latex": "c = \\\\sqrt{a^2 + b^2}", "label": "Solve for c", "isolate": ["a^2", "b^2", "c", "+", "="], "t2c": { "a^2": "blue", "c": "gold" }, "keyMap": { "c^2": "c" }, "flash": "c" }
     ],
     "caption": "Step or morph between algebraic forms while tracking matching terms."
   }
   \`\`\`

8. **\`"manim"\`** — general declarative 2D/3D Manim-TS scene uniting \`axes\`, \`curves\`, \`surfaces\`, \`vectors\`, \`segments\`, \`polygons\`, \`points\`, \`equations\`, \`vectorField\`, \`sliders\`, \`tabs\`, and \`animate: "create"\`
   \`\`\`json
   {
     "kind": "manim",
     "title": "Harmonic wave and vector field",
     "mode": "2d",
     "axes": { "xRange": [-3, 3, 1], "yRange": [-2, 2, 1] },
     "sliders": [{ "id": "k", "label": "Frequency", "symbol": "k", "min": 0.5, "max": 2.5, "step": 0.1, "value": 1.2 }],
     "curves": [{ "expr": "sin(k * x)", "tone": "blue", "animate": "create" }],
     "equations": [{ "latex": "y = \\\\sin(k x)", "position": [1.8, 1.4], "t2c": { "k": "gold" } }],
     "animate": "create",
     "caption": "Adjust frequency k or replay the stroke creation animation."
   }
   \`\`\`

Allowed semantic \`tone\` values everywhere: \`"neutral"\`, \`"blue"\`, \`"gold"\`, \`"peach"\`, \`"green"\`, \`"rose"\`, \`"muted"\`.`;

const TOKENS_SECTION = `## Aesthetic Contract (Notion x 3Blue1Brown)

1. **Frameless by default:** Use \`.ew-frame\` (transparent canvas with a quiet header and caption). NEVER wrap \`.ew-frame\`, \`.ew-root\`, or \`.ew-surface\` inside \`\`\`widget card (no card-in-a-card).
2. **Calm monochrome + 1 to 2 accents:** Keep 85-90% of the canvas warm neutral ink and hairlines. Reserve \`--ew-blue\` (primary structure/hit) and \`--ew-gold\` (focal ray/highlight) plus \`--ew-peach\`, \`--ew-green\`, or \`--ew-rose\` for intentional meaning only.
3. **Strict 3-tier typography:**
   - **UI chrome -> Inter (\`var(--ew-font-ui)\`):** Titles, tabs, buttons and fields use \`cv11\` and \`ss01\`.
   - **Math, variables, tuples, slider labels, property rows, readouts, captions -> Computer Modern (\`var(--ew-font-cm)\`, \`var(--ew-font-math)\`):** Use \`.ew-math\`, \`.ew-var\` (with \`<sub>\`/\`<sup>\`), \`.ew-tuple\`, \`.ew-prop-val\`, \`.ew-readout\`, and \`.ew-caption\`. Never use monospace for math or raw Unicode subscripts like \`v₀\`.
   - **Code only -> Monospace (\`var(--ew-font-mono)\`):** Strictly inside \`.ew-code\` or \`<code>\` for source code, commands, and paths.
4. **Hard anti-slop bans:**
   - NEVER put hardcoded hex colors in HTML \`style="..."\` attributes; always use CSS tokens (\`var(--ew-blue)\`, \`var(--ew-fg)\`, \`var(--ew-muted)\`).
   - NEVER place decorative colored dots on every header.
   - NEVER use thick colored \`border-left\` accent bars (\`>= 3px\`) on callouts or cards.
   - NEVER use em dashes in UI titles, labels, or captions.
   - NEVER hand-eyeball complex graph, tree, curve, or 3D surface SVG coordinates when a declarative spec (\`tree\`, \`graph\`, \`plane\`, \`plot\`, \`surface3d\`, \`equation\`, \`manim\`) applies.

## Design Tokens (\`--ew-*\` & Host Theme)

When \`data-etude-host="1"\` is set, the host supplies live light and dark theme values on \`:root\`. Standalone controls default to mineral teal. Keep the five diagram accents independent of \`--primary\`.
- Surfaces & ink: \`--background\`, \`--foreground\`, \`--card\`, \`--popover\`, \`--muted\`, \`--muted-foreground\`, \`--border\`, \`--accent\`, \`--primary\`, \`--primary-foreground\`

Widget UI Kit tokens (auto-switching dark / light):
- Fonts: \`--ew-font-ui\`, \`--ew-font-cm\`, \`--ew-font-math\`, \`--ew-font-mono\`
- Ink & borders: \`--ew-fg\`, \`--ew-muted\`, \`--ew-border\`, \`--ew-hairline\`, \`--ew-border-strong\`, \`--ew-halo\`
- Subtle surfaces: \`--ew-surface\`, \`--ew-surface-subtle\`, \`--ew-control-bg\`, \`--ew-control-active\`
- Workspace sizing uses \`--ew-control-h\` (32px), \`--ew-filter-h\` (34px) and \`--ew-text\` (13.5px). Coarse pointers get 44px targets and 16px field text.
- Use \`--ew-radius-sm\` (8px) for actions, \`--ew-radius-field\` (10px) for fields and \`--ew-radius\` (12px) for panels.
- Fields use \`--ew-input-bg\`. Hover and selection use \`--ew-hover\` and \`--ew-active-wash\`.
- Semantic accents (each provides \`-bg\` and \`-bd\`):
  - \`--ew-blue\` / \`--ew-blue-bg\` / \`--ew-blue-bd\`
  - \`--ew-gold\` / \`--ew-gold-bg\` / \`--ew-gold-bd\`
  - \`--ew-peach\` / \`--ew-peach-bg\` / \`--ew-peach-bd\`
  - \`--ew-green\` / \`--ew-green-bg\` / \`--ew-green-bd\`
  - \`--ew-rose\` / \`--ew-rose-bg\` / \`--ew-rose-bd\``;

const COMPONENTS_SECTION = `## Frameless Editorial HTML Classes (\`.ew-*\`)

**The UI library is the foundation, not the ceiling.** Keep \`.ew-frame\`, \`.ew-frame-head\`, \`.ew-tabs\`, \`.ew-controls\`, \`.ew-props\`, \`.ew-caption\`, and \`var(--ew-*)\` tokens as the consistent, theme-synced shell, and feel free to power \`.ew-frame-stage\` with whatever external or programmatic layer produces the clearest result.

### Hybrid Multi-Layer Stages (Mixing Media & Procedural Engines)

Never hand-draw fake continents, maps, real-world objects, hardware, or dense physical fields as guessed SVG \`<polygon>\` blobs. When a visual needs more than declarative specs or simple SVG primitives, compose \`.ew-frame-stage\` from real layers inside the stable \`.ew-frame\` chrome:
- **Real maps & geography:** Use real cartography (e.g. Esri \`World_Dark_Gray_Base\` / \`World_Light_Gray_Base\` tiles cropped via exact Web Mercator, or \`d3-geo\` + Natural Earth TopoJSON) and project all nodes, labels, and great-circle geodesics through the exact same \`(lat, lon)\` transform.
- **Web imagery & reference diagrams:** Embed real photos or schematics (\`img-src\` allows \`https:\`, \`data:\`, and \`blob:\`) inside a locked \`aspect-ratio\` stage with interactive SVG/HTML callout pins, zoom lenses, or toggles on top.
- **Generated illustrations:** Use AI image generation for bespoke physical/organic/cutaway scenes (prompt for zero baked-in text and a uniform backdrop, extract a clean transparent WebP cutout when helpful so it floats across dark and light themes, measure layer pixel boundaries programmatically, and render all labels and arrows in crisp vector/Computer Modern on top).
- **Procedural & programmatic renders:** Pair HTML5 \`<canvas>\` simulations, WebGL/GLSL shaders, Three.js scenes, rasterized scientific plots, or pre-rendered Manim \`<video>\` clips (\`media-src\` allows \`https:\`, \`data:\`, \`blob:\`) with live \`.ew-controls\` sliders, tabs, and readouts.
- **Theme & legibility over rich stages:** Listen to \`data-etude-scheme\` / \`"etude:theme"\` to swap dark/light basemaps or framing, compress embedded rasters (WebP/JPEG \`<= 2x\` display width as \`data:\` URLs for offline reliability), and give overlaid SVG labels a \`paint-order: stroke\` halo using \`var(--ew-halo)\` so text stays crisp over detailed backgrounds.

Default frameless layout (preferred whenever custom HTML/JS is needed):
- \`.ew-frame\` — seamless full-width (\`width: 100%\`) transparent container
- \`.ew-frame-head\` — quiet top bar with \`.ew-frame-titles\` (\`.ew-frame-title\` + optional \`.ew-frame-sub\`) on the left and \`.ew-frame-meta\` or \`.ew-tabs\` on the right
- \`.ew-tabs\` / \`.ew-tab\` — Workspace ViewTabs with individual 34px pills, a 3px gap and no outer tray or shadow (\`aria-selected="true"\` or \`.is-active\`)
- \`.ew-frame-stage\` — transparent stage container for \`<svg>\` or \`<canvas>\`
- \`.ew-frame-split\` / \`.ew-frame-side\` — responsive main stage + right side panel (\`>= 520px\`)
- \`.ew-props\` / \`.ew-prop-row\` / \`.ew-prop-key\` / \`.ew-prop-val\` — Notion property list with tabular Computer Modern values (\`.is-inline\` for horizontal strip)
- \`.ew-controls\` / \`.ew-slider-row\` / \`.ew-readout\` — 6px tracks with a white 16px thumb (18px on touch) and tabular values. In custom HTML, update \`--ew-fill\` on the range input to the current percentage.
- \`.ew-caption\` — Computer Modern editorial caption below the stage

### Workspace Controls

- \`.ew-btn\` and plain buttons use a flat outline, 32px height and 8px corners. Use \`.is-primary\` for the focal action and \`.is-ghost\` for quiet actions. Label square \`.ew-icon-btn\` controls with \`aria-label\`. Keep visible keycaps out of buttons.
- \`.ew-seg\` / \`.ew-seg-btn\` use the same frameless pills as tabs. Set \`aria-pressed="true"\` on the active choice. For custom tabs and segments, keep one tab stop and handle Left, Right, Home and End.
- Text inputs and selects use 10px corners and the action height. Textareas size to their content rows. Focused controls get a 2px primary outline when navigating by keyboard.
- \`.ew-controls\`, \`.ew-surface\` and \`.ew-code\` are flat 12px panels. Use one layer. Inside a surface, controls share its border. Inline property rows use 8px corners and tabular values.
- Coarse pointers get 44px actions, tabs and fields. Controls respect reduced motion.
- \`.ew-code\` / \`.ew-code-line\` (\`.is-active\`) / \`.ew-code-num\` / \`.ew-code-note\` — monospace code trace with Computer Modern inline notes
- \`.ew-stepper\` / \`.ew-step-dots\` / \`.ew-step-dot\` — Prev and Next actions with keyboard-selectable step dots and a tabular counter
- \`.ew-math\`, \`.ew-var\` (with \`<sub>\`/\`<sup>\`), \`.ew-tuple\` — inline Computer Modern math typography

Offline CLI workflow (optional, for standalone single-file widgets or Typst figures):
- \`etude-widget-render <spec.json> <out.html>\` — render any JSON spec to a self-contained HTML file
- \`etude-typst-figure <in.typ> <out.html>\` — compile dark + light Typst/CeTZ figures into a frameless HTML shell
- \`etude-widget-build <entry.tsx> <out.html>\` — bundle a React + Manim-TS widget into one HTML file
- \`etude-manim-build <entry.ts> <out.html>\` — bundle a custom TypeScript Manim-TS WebGL2 scene into one HTML file
- \`etude-widget-check <file.html>\` — deterministic static + headless Chromium overlap, clipping, overflow, and contrast gate`;

const EXAMPLES_SECTION = `## Frameless HTML Copy-Paste Skeleton

\`\`\`html
<div class="ew-frame">
  <div class="ew-frame-head">
    <div class="ew-frame-titles">
      <span class="ew-frame-title">Hinge fold along <span class="ew-math"><span class="ew-var">v<sub>0</sub></span>–<span class="ew-var">v<sub>2</sub></span></span></span>
      <span class="ew-frame-sub">Interactive plane</span>
    </div>
    <div class="ew-tabs" role="tablist" aria-label="View mode">
      <button class="ew-tab" role="tab" aria-selected="true" data-mode="bent">Bent</button>
      <button class="ew-tab" role="tab" tabindex="-1" aria-selected="false" data-mode="flat">Planar</button>
    </div>
  </div>

  <div class="ew-frame-stage">
    <svg id="stage" viewBox="0 0 560 210" aria-label="Interactive diagram"></svg>
  </div>

  <div class="ew-controls">
    <div class="ew-slider-row">
      <label for="lift">Lift <span class="ew-var">z</span></label>
      <input id="lift" type="range" min="0" max="1.6" step="0.05" value="1.1" style="--ew-fill:68.75%">
      <span class="ew-readout" id="lift-out">+1.10</span>
    </div>
  </div>

  <div class="ew-props is-inline">
    <div class="ew-prop-row">
      <span class="ew-prop-key">Diagonal</span>
      <span class="ew-prop-val"><span class="ew-tuple">(0, 2)</span></span>
    </div>
    <div class="ew-prop-row">
      <span class="ew-prop-key">Dihedral</span>
      <span class="ew-prop-val" id="angle-out">42 deg</span>
    </div>
  </div>

  <p class="ew-caption">
    Lifting <span class="ew-var">v<sub>3</sub></span> out of the <span class="ew-math"><span class="ew-var">xy</span></span>-plane splits the quad cleanly along <span class="ew-tuple">(0, 2)</span>.
  </p>
</div>
\`\`\``;

/** Returns the built-in Widget UI Kit reference (`"all"`, `"specs"`, `"tokens"`, `"components"`, or `"examples"`). */
export function widgetUiGuide(section?: string): string {
  const key = (section ?? "all").trim().toLowerCase();
  if (key === "specs") return `${HEADER}\n\n${SPECS_SECTION}`;
  if (key === "tokens") return `${HEADER}\n\n${TOKENS_SECTION}`;
  if (key === "components") return `${HEADER}\n\n${COMPONENTS_SECTION}`;
  if (key === "examples") return `${HEADER}\n\n${EXAMPLES_SECTION}`;
  return `${HEADER}\n\n${SPECS_SECTION}\n\n${TOKENS_SECTION}\n\n${COMPONENTS_SECTION}\n\n${EXAMPLES_SECTION}`;
}
