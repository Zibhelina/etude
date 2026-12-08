import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Etude } from "../src/core/engine.ts";
import { helpText } from "../src/core/agent.ts";
import { showGuide } from "../src/core/agent-show.ts";
import { widgetUiGuide } from "../src/core/widget-ui-guide.ts";
import { buildWidgetLookCss, resolveWidgetAssetUrl } from "../web/src/lib/widget-ui-css.ts";

const CLI = join(import.meta.dirname, "..", "src", "cli", "main.ts");

test("widgetUiGuide covers typography contract, tokens, components, pedagogy, and examples", () => {
  const all = widgetUiGuide();
  assert.equal(all, widgetUiGuide("all"));
  assert.match(all, /Computer Modern/);
  assert.match(all, /\.ew-math/);
  assert.match(all, /\.ew-var/);
  assert.match(all, /\.ew-tuple/);
  assert.match(all, /--font-mono/);
  assert.match(all, /\.ew-code/);
  assert.match(all, /--ew-blue/);
  assert.match(all, /--ew-peach/);
  assert.match(all, /```answer/);
  assert.match(all, /\.ew-root/);
  assert.match(all, /\.ew-split/);
  assert.match(all, /\.ew-stepper/);

  const tokens = widgetUiGuide("tokens");
  assert.match(tokens, /Typography Contract/);
  assert.match(tokens, /--ew-halo/);
  assert.doesNotMatch(tokens, /Copy-Pasteable HTML Skeletons/);

  const components = widgetUiGuide("components");
  assert.match(components, /Component Classes/);
  assert.match(components, /\.ew-slider-row/);
  assert.doesNotMatch(components, /Copy-Pasteable HTML Skeletons/);

  const examples = widgetUiGuide("examples");
  assert.match(examples, /class="ew-root"/);
  assert.match(examples, /class="ew-split"/);
  assert.match(examples, /class="ew-stepper"/);
  assert.match(examples, /class="ew-code"/);
  assert.doesNotMatch(examples, /Typography Contract/);
});

test("helpText routes widget UI queries and lists widget-ui in empty overview", async () => {
  const overview = await helpText("");
  assert.match(overview, /- widget-ui:.*etude_help\("widget"\)/);

  for (const q of ["widget", "widgets", "widget-ui", "widget ui", "widget_ui", "ui kit", "ew-", "ew-surface"]) {
    const out = await helpText(q);
    assert.equal(out, widgetUiGuide("all"), `query "${q}" should return full widget UI guide`);
  }
  assert.equal(await helpText("widget tokens"), widgetUiGuide("tokens"));
});

test("showGuide advertises built-in Widget UI Kit and removes legacy green button wording", () => {
  for (const files of [true, false]) {
    const guide = showGuide(files);
    assert.match(guide, /\.ew-root/);
    assert.match(guide, /\.ew-math/);
    assert.match(guide, /\.ew-var/);
    assert.match(guide, /\.ew-tuple/);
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
      if (specifier.endsWith(".woff2?url")) {
        return { url: `data:text/javascript,export default ${JSON.stringify("/assets/" + specifier.split("/").pop()!.replace(/\?url$/, ""))};`, shortCircuit: true };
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
  assert.match(css, /:where\(button\)\{/);
  assert.match(css, /:where\(button\.primary\)\{/);
  assert.doesNotMatch(css, /border-bottom-width\s*:\s*3px/);
  assert.doesNotMatch(css, /translateY\(2px\)/);

  // Adaptive dark/light tokens.
  assert.match(css, /:root\[data-etude-scheme="light"\]/);
  assert.match(css, /@media \(prefers-color-scheme: light\)/);
  assert.match(css, /--ew-blue:#89b4fa/);
  assert.match(css, /--ew-blue:#2d62c4/);

  // Required .ew-* classes.
  for (const cls of [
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
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "widget_ui", arguments: { section: "examples" } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "etude_help", arguments: { query: "widget" } } },
    ]);

    assert.match(replies[0].result.instructions, /\bwidget_ui\b/, `instructions for [${flags.join(" ")}]`);
    const tools = replies[1].result.tools as { name: string; inputSchema: { properties: { section: { enum: string[] } } } }[];
    const widgetTool = tools.find((x) => x.name === "widget_ui");
    assert.ok(widgetTool, `widget_ui should be listed for [${flags.join(" ")}]`);
    assert.deepEqual(widgetTool.inputSchema.properties.section.enum, ["all", "tokens", "components", "examples"]);

    assert.equal(replies[2].result.isError, false);
    assert.equal(replies[2].result.content[0].text, widgetUiGuide("all"));

    assert.equal(replies[3].result.isError, false);
    assert.equal(replies[3].result.content[0].text, widgetUiGuide("examples"));

    assert.equal(replies[4].result.isError, false);
    assert.equal(replies[4].result.content[0].text, widgetUiGuide("all"));
  }
});
