import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import { Etude } from "../src/core/engine.ts";
import { helpText } from "../src/core/agent.ts";
import { showGuide } from "../src/core/agent-show.ts";
import { widgetUiGuide } from "../src/core/widget-ui-guide.ts";
import { validateWidgetSpec } from "../src/core/widget-spec-schema.ts";
import { buildWidgetLookCss, IN_CARD_FLATTEN_CSS, resolveWidgetAssetUrl } from "../web/src/lib/widget-ui-css.ts";
import { ETUDE_WIDGETS_RUNTIME_JS } from "../web/src/lib/etude-widgets-runtime.ts";

const CLI = join(import.meta.dirname, "..", "src", "cli", "main.ts");

test("widgetUiGuide covers declarative specs, typography contract, tokens, components, and examples", () => {
  const all = widgetUiGuide();
  assert.equal(all, widgetUiGuide("all"));
  assert.match(all, /Declarative JSON Specs/);
  assert.match(all, /Computer Modern/);
  assert.match(all, /\.ew-frame/);
  assert.match(all, /\.ew-math/);
  assert.match(all, /\.ew-var/);
  assert.match(all, /\.ew-tuple/);
  assert.match(all, /--ew-font-mono/);
  assert.match(all, /\.ew-code/);
  assert.match(all, /--ew-blue/);
  assert.match(all, /--ew-gold/);
  assert.match(all, /--ew-peach/);
  assert.match(all, /\.ew-frame/);
  assert.match(all, /\.ew-frame-split/);
  assert.match(all, /\.ew-stepper/);

  const specs = widgetUiGuide("specs");
  assert.match(specs, /"kind": "tree"/);
  assert.match(specs, /"kind": "graph"/);
  assert.match(specs, /"kind": "plane"/);
  assert.match(specs, /"kind": "trace"/);
  assert.match(specs, /"kind": "plot"/);
  assert.match(specs, /"kind": "surface3d"/);
  assert.match(specs, /"kind": "equation"/);
  assert.match(specs, /"kind": "manim"/);
  assert.doesNotMatch(specs, /Frameless HTML Copy-Paste Skeleton/);

  const tokens = widgetUiGuide("tokens");
  assert.match(tokens, /Aesthetic Contract/);
  assert.match(tokens, /--ew-halo/);
  assert.match(tokens, /--ew-gold/);
  assert.doesNotMatch(tokens, /Frameless HTML Copy-Paste Skeleton/);

  const components = widgetUiGuide("components");
  assert.match(components, /Frameless Editorial HTML Classes/);
  assert.match(components, /foundation, not the ceiling/);
  assert.match(components, /Hybrid Multi-Layer Stages/);
  assert.match(components, /\.ew-frame/);
  assert.match(components, /\.ew-props/);
  assert.match(components, /\.ew-slider-row/);
  assert.doesNotMatch(components, /Frameless HTML Copy-Paste Skeleton/);

  const examples = widgetUiGuide("examples");
  assert.match(examples, /class="ew-frame"/);
  assert.match(examples, /class="ew-tabs"/);
  assert.match(examples, /class="ew-props/);
  assert.doesNotMatch(examples, /Aesthetic Contract/);
});

test("helpText routes widget UI queries and lists widget-ui in empty overview", async () => {
  const overview = await helpText("");
  assert.match(overview, /- widget-ui:.*etude_help\("widget"\)/);

  for (const q of ["widget", "widgets", "widget-ui", "widget ui", "widget_ui", "ui kit", "ew-", "ew-surface"]) {
    const out = await helpText(q);
    assert.equal(out, widgetUiGuide("all"), `query "${q}" should return full widget UI guide`);
  }
  assert.equal(await helpText("widget specs"), widgetUiGuide("specs"));
  assert.equal(await helpText("widget tokens"), widgetUiGuide("tokens"));
});

test("showGuide advertises zero-setup declarative specs, built-in Widget UI Kit, and removes legacy green button wording", () => {
  for (const files of [true, false]) {
    const guide = showGuide(files);
    assert.match(
      guide,
      /"kind": "tree" \| "graph" \| "plane" \| "trace" \| "plot" \| "surface3d" \| "equation" \| "manim"/
    );
    assert.match(guide, /\.ew-frame/);
    assert.match(guide, /\.ew-math/);
    assert.match(guide, /\.ew-var/);
    assert.match(guide, /\.ew-tuple/);
    assert.match(guide, /foundation, not the ceiling/);
    assert.match(guide, /\bwidget_ui\b/);
    assert.match(guide, /etude_help/);
    assert.doesNotMatch(guide, /makes the one main button green/);
  }
});

test("widgetLookCss defines Computer Modern @font-face, flat :where(button), tokens, and all .ew-* classes", async (t) => {
  // Verify pure builder directly with explicit font paths and absolute URL resolution.
  const prevLocation = (globalThis as { location?: { href: string } }).location;
  (globalThis as { location?: { href: string } }).location = { href: "http://127.0.0.1:4610/notes" };
  t.after(() => {
    if (prevLocation === undefined) delete (globalThis as { location?: { href: string } }).location;
    else (globalThis as { location?: { href: string } }).location = prevLocation;
  });

  assert.equal(resolveWidgetAssetUrl("/assets/KaTeX_Main-Regular.woff2"), "http://127.0.0.1:4610/assets/KaTeX_Main-Regular.woff2");

  // Also load the real web/src/components/widget-ui-kit.ts by stubbing Vite `?url` font imports.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.endsWith(".woff2?url") || specifier.endsWith(".woff2?inline")) {
        return { url: `data:text/javascript,export default ${JSON.stringify("/assets/" + specifier.split("/").pop()!.replace(/\?(url|inline)$/, ""))};`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  const kitPath = "../web/src/components/widget-ui-kit.ts";
  const { widgetLookCss } = (await import(kitPath)) as { widgetLookCss: () => string };
  const css = widgetLookCss();

  assert.ok(css.startsWith("<style") && css.endsWith("</style>"));
  assert.match(css, /font-family:"KaTeX_Main".*font-weight:400;font-style:normal.*http:\/\/127\.0\.0\.1:4610\/assets\/KaTeX_Main-Regular\.woff2/);
  assert.match(css, /font-family:"KaTeX_Main".*font-weight:400;font-style:italic.*http:\/\/127\.0\.0\.1:4610\/assets\/KaTeX_Main-Italic\.woff2/);
  assert.match(css, /font-family:"KaTeX_Main".*font-weight:700;font-style:normal.*http:\/\/127\.0\.0\.1:4610\/assets\/KaTeX_Main-Bold\.woff2/);
  assert.match(css, /font-family:"KaTeX_Math".*font-weight:400;font-style:italic.*http:\/\/127\.0\.0\.1:4610\/assets\/KaTeX_Math-Italic\.woff2/);

  // Zero-specificity flat controls, never the old 3px Duolingo lip.
  assert.match(css, /:where\(button\)[,{]/);
  assert.match(css, /:where\(button\.primary\)[,{]/);
  assert.doesNotMatch(css, /border-bottom-width\s*:\s*3px/);
  assert.doesNotMatch(css, /translateY\(2px\)/);

  // Adaptive dark/light tokens & double-card flattening.
  assert.match(css, /:root\[data-etude-scheme="light"\]/);
  assert.match(css, /@media \(prefers-color-scheme: light\)/);
  assert.match(css, /--ew-blue:#89b4fa/);
  assert.match(css, /--ew-blue:#2563a8/);
  assert.match(css, /--ew-gold:#e5c158/);
  assert.match(css, /--ew-gold:#b86b14/);
  assert.match(css, /\.ew-surface \.ew-surface,/);
  assert.match(IN_CARD_FLATTEN_CSS, /\.ew-surface/);
  assert.ok(ETUDE_WIDGETS_RUNTIME_JS.length > 10_000 && ETUDE_WIDGETS_RUNTIME_JS.includes("EtudeWidgets"));

  // Required .ew-* classes (frameless Notion x 3b1b + backward-compatible set).
  for (const cls of [
    ".ew-frame",
    ".ew-frame-head",
    ".ew-props",
    ".ew-prop-row",
    ".ew-root",
    ".ew-topbar",
    ".ew-tabs",
    ".ew-tab",
    ".ew-seg",
    ".ew-seg-btn",
    ".ew-icon-btn",
    ".ew-surface",
    ".ew-head",
    ".ew-head-title",
    ".ew-head-meta",
    ".ew-dot",
    ".ew-stage",
    ".ew-controls",
    ".ew-slider-row",
    ".ew-readout",
    ".ew-data-row",
    ".ew-data-key",
    ".ew-data-val",
    ".ew-caption",
    ".ew-split",
    ".ew-stepper",
    ".ew-step-dots",
    ".ew-step-dot",
    ".ew-code",
    ".ew-code-line",
    ".ew-code-num",
    ".ew-code-note",
    ".ew-btn",
    ".ew-choice-trigger",
    ".ew-choice-menu",
    ".ew-math-field",
    ".ew-math",
    ".ew-var",
    ".ew-tuple",
  ]) {
    assert.ok(css.includes(cls), `expected widgetLookCss() to define ${cls}`);
  }

  // Sanity-check pure builder parity.
  const direct = buildWidgetLookCss({
    mainRegular: "/assets/KaTeX_Main-Regular.woff2",
    mainItalic: "/assets/KaTeX_Main-Italic.woff2",
    mainBold: "/assets/KaTeX_Main-Bold.woff2",
    mathItalic: "/assets/KaTeX_Math-Italic.woff2",
  });
  assert.equal(direct, css);
});

test("etude mcp exposes read-only widget_ui across full, --core, and --read-only profiles", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-widget-ui-mcp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, "etude.db");
  const e = await Etude.open(db, { home: dir });
  e.close();

  const runMcp = (flags: string[], reqs: object[]) => {
    const res = spawnSync(process.execPath, [CLI, "--db", db, "mcp", ...flags], {
      input: reqs.map((r) => JSON.stringify(r)).join("\n") + "\n",
      encoding: "utf8",
      env: { ...process.env, ETUDE_HOME: dir },
      timeout: 30_000,
    });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  };

  for (const flags of [[], ["--core"], ["--read-only"], ["--core", "--read-only"]]) {
    const replies = runMcp(flags, [
      { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "widget_ui", arguments: {} } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "widget_ui", arguments: { section: "specs" } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "etude_help", arguments: { query: "widget" } } },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "widget_ui", arguments: { validate: { kind: "tree", title: "Demo", root: { label: "R" } } } },
      },
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "widget_ui", arguments: { validate: { kind: "tree", title: "" } } },
      },
    ]);

    assert.match(replies[0].result.instructions, /\bwidget_ui\b/, `instructions for [${flags.join(" ")}]`);
    const tools = replies[1].result.tools as { name: string; inputSchema: { properties: { section: { enum: string[] } } } }[];
    const widgetTool = tools.find((x) => x.name === "widget_ui");
    assert.ok(widgetTool, `widget_ui should be listed for [${flags.join(" ")}]`);
    assert.deepEqual(widgetTool.inputSchema.properties.section.enum, ["all", "specs", "tokens", "components", "examples"]);

    assert.equal(replies[2].result.isError, false);
    assert.equal(replies[2].result.content[0].text, widgetUiGuide("all"));

    assert.equal(replies[3].result.isError, false);
    assert.equal(replies[3].result.content[0].text, widgetUiGuide("specs"));

    assert.equal(replies[4].result.isError, false);
    assert.equal(replies[4].result.content[0].text, widgetUiGuide("all"));

    assert.equal(replies[5].result.isError, false);
    assert.deepEqual(JSON.parse(replies[5].result.content[0].text), { ok: true, kind: "tree" });

    assert.equal(replies[6].result.isError, false);
    const badRes = JSON.parse(replies[6].result.content[0].text) as { ok: boolean; errors: string[] };
    assert.equal(badRes.ok, false);
    assert.ok(badRes.errors.length >= 1);
  }
  assert.equal(validateWidgetSpec({ kind: "tree", title: "OK", root: { label: "A" } }).ok, true);
});

test("validateWidgetSpec supports surface3d, equation, manim, and enriched plane specs plus static Manim runtime exists", () => {
  assert.equal(
    validateWidgetSpec({
      kind: "surface3d",
      title: "Saddle",
      expr: "a * (x^2 - y^2)",
      sliders: [{ id: "a", label: "Scale", min: -2, max: 2, value: 0.5 }],
      points3d: [{ x: 0, y: 0, z: 0, tone: "gold", glow: true }],
      vectors3d: [{ from: [0, 0, 0], to: [0, 0, "a"], tone: "blue" }],
    }).ok,
    true
  );

  assert.equal(
    validateWidgetSpec({
      kind: "equation",
      title: "Pythagorean morph",
      steps: [
        { latex: "a^2 + b^2 = c^2", isolate: ["a^2", "c^2"], t2c: { "a^2": "blue", "c^2": "gold" } },
        { latex: "c = \\sqrt{a^2 + b^2}", keyMap: { "c^2": "c" }, flash: "c" },
      ],
    }).ok,
    true
  );

  assert.equal(
    validateWidgetSpec({
      kind: "manim",
      title: "Wave",
      mode: "2d",
      axes: { xRange: [-3, 3, 1], yRange: [-2, 2, 1] },
      sliders: [{ id: "k", label: "Freq", min: 0.5, max: 3, value: 1 }],
      curves: [{ expr: "sin(k * x)", tone: "blue", animate: "create" }],
      vectorField: { fx: "-y", fy: "x", tone: "muted", step: 1, maxLength: 0.6 },
      equations: [{ latex: "y = \\sin(k x)", position: [1, 1], t2c: { k: "gold" } }],
      animate: "create",
    }).ok,
    true
  );

  assert.equal(
    validateWidgetSpec({
      kind: "plane",
      title: "Curve plane",
      viewBox: { x: [-3, 3], y: [-2, 2] },
      sliders: [{ id: "x0", label: "x0", min: -2, max: 2, value: 1 }],
      curves: [{ expr: "0.25 * x^3 - x", tone: "blue", animate: "create" }],
      points: [{ x: "x0", y: "0.25 * x0^3 - x0", tone: "gold", glow: true }],
    }).ok,
    true
  );

  const badSurface = validateWidgetSpec({ kind: "surface3d", title: "Bad", expr: "sin(nope)" });
  assert.equal(badSurface.ok, false);

  const badEq = validateWidgetSpec({ kind: "equation", title: "Empty", steps: [] });
  assert.equal(badEq.ok, false);

  const manimPublic = join(import.meta.dirname, "..", "web", "public", "etude-widgets", "manim-runtime.js");
  assert.equal(existsSync(manimPublic), true, "web/public/etude-widgets/manim-runtime.js must exist");
  const manimText = readFileSync(manimPublic, "utf8");
  assert.ok(manimText.includes("EtudeManimWidgets"));
  assert.ok(manimText.includes("@license"), "manim-runtime.js must retain third-party license attribution");

  // Regression: inline <script> escaping must only escape </script (not arbitrary </ inside regex literals like /</g).
  const escapeInlineScript = (s: string) => s.replace(/<\/script/gi, "<\\/script");
  for (const [label, src] of [
    ["etude-widgets-runtime", ETUDE_WIDGETS_RUNTIME_JS],
    ["manim-runtime", manimText],
  ] as const) {
    const escaped = escapeInlineScript(src);
    assert.doesNotMatch(escaped, /<\/script/i, `${label} must not contain raw </script after escaping`);
    assert.doesNotThrow(() => new vm.Script(escaped), `${label} must parse cleanly as valid JS after inline escaping`);
  }
});
