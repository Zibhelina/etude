import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { checkPluginCss, MAX_PLUGIN_CSS_BYTES, sanitizePluginCss } from "../src/core/plugin-css.ts";
import {
  ALLOWED_NAV_ROUTES,
  isAllowedPluginRoute,
  layoutDataAttributes,
  layoutToCss,
  MAX_LAYOUT_TOKENS,
  mergePluginLayouts,
  sanitizeFontFamily,
  sanitizePluginLayout,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
} from "../src/core/plugin-layout.ts";
import {
  bundledPlugin,
  bundledPlugins,
  checkPlugin,
  pluginHash,
  pluginsFor,
  type PluginPackage,
} from "../src/core/plugins.ts";
import { createApp } from "../src/server/app.ts";
import { pluginControllerFrame, pluginViewFrame } from "../src/server/frame.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { cheatSheet } from "../src/core/agent-cheatsheet.ts";
import { COMMANDS } from "../src/cli/registry.ts";
import { run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";
import { bundledPluginDescription } from "../web/src/lib/plugin-labels.ts";

function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), "etude-plugin-ui-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("plugin CSS sanitizer", () => {
  it("preserves safe modern CSS with zero warnings", () => {
    const valid = `
      /* Leading comment stripped silently */
      :root {
        --custom-accent: oklch(0.72 0.12 195);
        --custom-mix: color-mix(in oklab, var(--card) 82%, transparent);
      }
      .lib-row:has(.lib-play) {
        width: calc(100% - 12px);
        padding: clamp(6px, 1vw, 14px);
        background: linear-gradient(180deg, var(--card), var(--background));
        clip-path: url(#clip-shape);
        filter: url('#soft-glow');
      }
      .badge::before {
        content: "/* keep comment inside string */";
      }
      @media (min-width: 900px) {
        .shell-sb .sb-item:is(:hover, :focus-visible) {
          border-color: var(--custom-accent);
        }
      }
      @keyframes pulse {
        from { opacity: 0.7; }
        to { opacity: 1; }
      }
    `;
    const res = sanitizePluginCss(valid);
    assert.deepEqual(res.warnings, []);
    assert.deepEqual(checkPluginCss(valid), []);
    assert.ok(res.css.includes("oklch(0.72 0.12 195)"));
    assert.ok(res.css.includes("color-mix(in oklab, var(--card) 82%, transparent)"));
    assert.ok(res.css.includes("calc(100% - 12px)"));
    assert.ok(res.css.includes("url(#clip-shape)"));
    assert.ok(res.css.includes("url(#soft-glow)"));
    assert.ok(res.css.includes("/* keep comment inside string */"));
    assert.ok(res.css.includes("@media"));
    assert.ok(res.css.includes("@keyframes pulse"));
    assert.ok(!res.css.includes("Leading comment"));
  });

  it("blocks @import, @charset, @namespace including escaped and comment-split forms", () => {
    const hostile = `
      @charset "utf-8";
      @namespace svg "http://www.w3.org/2000/svg";
      @import url("https://evil.example/a.css");
      @\\69mport "https://evil.example/b.css";
      @/*split*/import "https://evil.example/c.css";
      body { color: red; }
    `;
    const res = sanitizePluginCss(hostile);
    assert.ok(!res.css.includes("evil.example"));
    assert.ok(!res.css.toLowerCase().includes("@import"));
    assert.ok(!res.css.toLowerCase().includes("@charset"));
    assert.ok(!res.css.toLowerCase().includes("@namespace"));
    assert.ok(res.css.includes("color: red"));
    assert.ok(res.warnings.length >= 3);
  });

  it("blocks external, protocol-relative, data:, javascript:, vbscript:, file:, and relative url()", () => {
    const cases = [
      `a { background: url(https://evil.example/beacon?c=a); }`,
      `a { background: url("http://evil.example/x.png"); }`,
      `a { background: url(//evil.example/proto.png); }`,
      `a { background: url(data:image/svg+xml;base64,PHN2Zz4=); }`,
      `a { background: url(javascript:alert(1)); }`,
      `a { background: url(vbscript:msgbox(1)); }`,
      `a { background: url(file:///etc/passwd); }`,
      `a { background: url(/api/decks); }`,
      `a { background: u\\72l("https://evil.example/esc.png"); }`,
      `a { background: url/*x*/("https://evil.example/cmt.png"); }`,
      `a { background-image: image-set("https://evil.example/1x.png" 1x); }`,
      `a { background-image: -webkit-image-set(url(https://evil.example/2x.png) 2x); }`,
      `a { background-image: src("https://evil.example/v4.png"); }`,
    ];
    for (const css of cases) {
      const res = sanitizePluginCss(css);
      assert.ok(res.warnings.length > 0, `expected warning for: ${css}`);
      assert.ok(!res.css.includes("evil.example"), `leaked URL for: ${css} -> ${res.css}`);
      assert.ok(!res.css.includes("javascript:"), `leaked javascript: -> ${res.css}`);
      assert.ok(!res.css.includes("data:"), `leaked data: -> ${res.css}`);
      assert.ok(!res.css.includes("/etc/passwd"), `leaked file: -> ${res.css}`);
      assert.ok(!res.css.includes("/api/decks"), `leaked relative path -> ${res.css}`);
    }
  });

  it("blocks expression(), -moz-binding, behavior:, and </style> breakouts", () => {
    const hostile = `
      .x { width: expression(alert(1)); -moz-binding: url(#x); behavior: foo; color: blue; }
      .y { content: "</STYLE><script>alert(1)</script>"; }
      .z { content: "</st/*x*/yle>"; }
    `;
    const res = sanitizePluginCss(hostile);
    assert.ok(!/expression\s*\(/i.test(res.css));
    assert.ok(!/-moz-binding/i.test(res.css));
    assert.ok(!/\bbehavior\s*:/i.test(res.css));
    assert.ok(!/<\/?\s*style/i.test(res.css));
    assert.ok(res.css.includes("color: blue"));
    assert.ok(res.warnings.length >= 4);
  });

  it("strips selectors targeting [data-plugin-safe-mode] everywhere", () => {
    const hostile = `
      [data-plugin-safe-mode] { display: none !important; }
      div[data-plugin-safe-mode="1"] { opacity: 0; }
      [\\64ata-plugin-safe-mode] { visibility: hidden; }
      @media screen {
        body [data-plugin-safe-mode] { pointer-events: none; }
        .keep { padding: 4px; }
      }
      html {
        & [data-plugin-safe-mode] { display: none; }
        color: inherit;
      }
    `;
    const res = sanitizePluginCss(hostile);
    assert.ok(!res.css.toLowerCase().includes("data-plugin-safe-mode"));
    assert.ok(!res.css.includes("display: none"));
    assert.ok(res.css.includes(".keep"));
    assert.ok(res.css.includes("padding: 4px"));
    assert.ok(res.warnings.some((w) => w.includes("data-plugin-safe-mode")));
  });

  it("rejects oversize CSS above 128 KiB", () => {
    const big = "a{color:red;}\n".repeat(Math.ceil((MAX_PLUGIN_CSS_BYTES + 100) / 14));
    const res = sanitizePluginCss(big);
    assert.equal(res.css, "");
    assert.ok(res.warnings.some((w) => w.includes("max size")));
  });
});

describe("plugin layout sanitizer and CSS generator", () => {
  it("clamps sidebarWidth and validates enums, fonts, tokens, hideChrome, and navOrder", () => {
    const res = sanitizePluginLayout({
      sidebarPosition: "right",
      sidebarWidth: 999,
      density: "compact",
      radius: "sharp",
      surface: "flat",
      fontSans: "Georgia, 'Iowan Old Style', serif",
      fontMono: "evil; } body { background: url(https://evil.example)",
      tokens: {
        "--primary": "#6ea8a6",
        "--card": "oklch(0.18 0 0)",
        "bad-key": "#fff",
        "--evil-url": "url(https://evil.example/a.png)",
        "--evil-expr": "expression(1)",
        "--evil-semi": "#fff; color: red",
        "--unbalanced": "rgb(1, 2",
      },
      hideChrome: { groupLabels: true, tabBar: false, bogus: true, updateBar: "yes" },
      navOrder: ["/notes", "/", "/notes", "/evil", "https://evil.example"],
      homeScreen: { view: "dashboard", title: "Focus" },
      unknownKey: 123,
    });

    assert.equal(res.layout.sidebarPosition, "right");
    assert.equal(res.layout.sidebarWidth, SIDEBAR_WIDTH_MAX);
    assert.equal(res.layout.density, "compact");
    assert.equal(res.layout.radius, "sharp");
    assert.equal(res.layout.surface, "flat");
    assert.equal(res.layout.fontSans, "Georgia, 'Iowan Old Style', serif");
    assert.equal(res.layout.fontMono, undefined);
    assert.deepEqual(res.layout.tokens, { "--primary": "#6ea8a6", "--card": "oklch(0.18 0 0)" });
    assert.deepEqual(res.layout.hideChrome, { groupLabels: true, tabBar: false });
    assert.deepEqual(res.layout.navOrder, ["/notes", "/"]);
    assert.deepEqual(res.layout.homeScreen, { view: "dashboard", title: "Focus" });
    assert.ok(res.warnings.some((w) => w.includes("clamped")));
    assert.ok(res.warnings.some((w) => w.includes("fontMono")));
    assert.ok(res.warnings.some((w) => w.includes("bad-key")));
    assert.ok(res.warnings.some((w) => w.includes("--evil-url")));
    assert.ok(res.warnings.some((w) => w.includes("navOrder")));

    // Minimum clamp too
    assert.equal(sanitizePluginLayout({ sidebarWidth: 40 }).layout.sidebarWidth, SIDEBAR_WIDTH_MIN);

    // Token cap at 64
    const many: Record<string, string> = {};
    for (let i = 0; i < MAX_LAYOUT_TOKENS + 10; i++) many[`--t-${i}`] = "#111111";
    const capped = sanitizePluginLayout({ tokens: many });
    assert.equal(Object.keys(capped.layout.tokens ?? {}).length, MAX_LAYOUT_TOKENS);
    assert.ok(capped.warnings.some((w) => w.includes("capped")));
  });

  it("rejects malformed font stacks and validates in-app routes strictly", () => {
    assert.equal(sanitizeFontFamily(`"Inter", system-ui, sans-serif`), `"Inter", system-ui, sans-serif`);
    assert.equal(sanitizeFontFamily(`"Unclosed, sans-serif`), null);
    assert.equal(sanitizeFontFamily(`Inter; color: red`), null);
    assert.equal(sanitizeFontFamily(`url(https://evil.example)`), null);

    for (const r of [...ALLOWED_NAV_ROUTES, "/browse", "/stats", "/types", "/settings#plugins", "/study?deck=Math", "/deck?name=CS%3A%3AOS", "/types/basic", "/plugin/interface-studio/dashboard"]) {
      assert.equal(isAllowedPluginRoute(r), true, `should allow route ${r}`);
    }
    const strippedNav = sanitizePluginLayout({ navOrder: ["/browse", "/stats", "/types", "/agenda"] });
    assert.deepEqual(strippedNav.layout.navOrder, ["/agenda"]);
    assert.ok(strippedNav.warnings.some((w) => w.includes("navOrder")));
    for (const bad of ["https://evil.example/", "//evil.example/x", "javascript:alert(1)", "/etc/passwd", "/api/plugins", "/deck/../secret", "/plugin/INVALID/x", ""]) {
      assert.equal(isAllowedPluginRoute(bad), false, `should reject route ${bad}`);
    }
  });

  it("emits deterministic CSS and data attributes and merges layouts", () => {
    const merged = mergePluginLayouts([
      { sidebarPosition: "right", density: "compact", tokens: { "--primary": "#111111", "--card": "#222222" } },
      { radius: "sharp", tokens: { "--primary": "#fafafa" }, navOrder: ["/agenda", "/"] },
    ]);
    assert.deepEqual(merged.tokens, { "--primary": "#fafafa", "--card": "#222222" });
    const attrs = layoutDataAttributes(merged);
    assert.equal(attrs["data-etude-ui-active"], "1");
    assert.equal(attrs["data-etude-ui-sidebar"], "right");
    assert.equal(attrs["data-etude-ui-density"], "compact");
    assert.equal(attrs["data-etude-ui-radius"], "sharp");
    assert.equal(attrs["data-etude-ui-nav-order"], "1");

    const css = layoutToCss("demo", merged);
    assert.ok(css.includes('html:root[data-etude-ui-active="1"]'));
    assert.ok(css.indexOf("--card:") < css.indexOf("--primary:"));
    assert.ok(css.includes('[data-nav-route="/agenda"] { order: 1; }'));
    assert.ok(css.includes('[data-nav-route="/"] { order: 2; }'));
  });
});

describe("plugin package checks, permission gating, HTTP style route, and bundled Interface Studio", () => {
  it("validates manifest styles/layout/screens permissions and static CSS checks", () => {
    const missingPerms: PluginPackage = {
      manifest: {
        etude: "plugin/1",
        id: "ui-missing-perms",
        name: "UI Missing",
        version: "1.0.0",
        author: "Tester",
        description: "Missing permissions",
        main: "main.js",
        views: { dash: "dash.html" },
        styles: ["style.css"],
        layout: { sidebarPosition: "right", homeScreen: { view: "dash" } },
        screens: [{ id: "dash", title: "Dash", view: "dash" }],
        permissions: [],
        platforms: ["desktop", "web"],
      },
      files: {
        "main.js": "void 0;",
        "dash.html": "<p>dash</p>",
        "style.css": `@import "https://evil.example/x.css"; body { color: red; }`,
      },
    };
    const errs = checkPlugin(missingPerms);
    assert.ok(errs.some((e) => e.includes('manifest.styles requires "ui.style"')));
    assert.ok(errs.some((e) => e.includes('manifest.layout requires "ui.layout"')));
    assert.ok(errs.some((e) => e.includes('manifest.screens requires "ui.screen"')));
    assert.ok(errs.some((e) => e.includes("style.css") && e.includes("@import")));
  });

  it("gates /api/plugins/:id/styles and pauses on permission escalation to ui.style/ui.layout/ui.screen", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const store = pluginsFor(e);
      const v1: PluginPackage = {
        manifest: {
          etude: "plugin/1",
          id: "theme-pack",
          name: "Theme Pack",
          version: "1.0.0",
          author: "Tester",
          description: "Base",
          main: "main.js",
          permissions: ["ui.commands"],
          platforms: ["desktop", "web"],
        },
        files: { "main.js": "void 0;" },
      };
      store.install(v1, { enable: true });

      const v2: PluginPackage = {
        manifest: {
          ...v1.manifest,
          version: "1.1.0",
          styles: ["style.css"],
          layout: { sidebarPosition: "right", radius: "sharp" },
          views: { home: "home.html" },
          screens: [{ id: "home", title: "Home", view: "home" }],
          permissions: ["ui.commands", "ui.style", "ui.layout", "ui.screen"],
        },
        files: {
          "main.js": "void 0;",
          "style.css": ".lib-row { border: 1px solid var(--border); }",
          "home.html": "<h1>Home</h1>",
        },
      };
      assert.deepEqual(checkPlugin(v2), []);
      const up = store.install(v2, { source: "market" });
      assert.equal(up.pausedForPermissions, true);
      assert.equal(up.plugin.enabled, false);
      assert.deepEqual(up.plugin.pendingPermissions, ["ui.style", "ui.layout", "ui.screen"]);

      const app = createApp(e);
      // Disabled -> 403
      assert.equal((await app.fetch(new Request("http://localhost/api/plugins/theme-pack/styles"))).status, 403);
      // Enabled without ui.style -> 403
      store.setEnabled("theme-pack", true);
      assert.equal((await app.fetch(new Request("http://localhost/api/plugins/theme-pack/styles"))).status, 403);
      // Grant ui.style -> 200 with sanitized CSS
      store.setPermissions("theme-pack", ["ui.commands", "ui.style"]);
      const okRes = await app.fetch(new Request("http://localhost/api/plugins/theme-pack/styles"));
      assert.equal(okRes.status, 200);
      const body = await okRes.json();
      assert.ok(body.css.includes(".lib-row"));
      assert.deepEqual(body.warnings, []);

      // Bridge frame exposes window.etude.ui while keeping connect-src 'none'
      const ctrl = pluginControllerFrame("theme-pack", "void 0;", ["ui.style"]);
      assert.ok(ctrl.includes("ui.setStyle") && ctrl.includes("ui.setLayout") && ctrl.includes("ui.openScreen"));
      assert.ok(ctrl.includes("connect-src 'none'"));
      const view = pluginViewFrame("theme-pack", "home", "<h1>Hi</h1>", ["ui.screen"]);
      assert.ok(view.includes("ui.navigate") && view.includes("connect-src 'none'"));

      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("ships bundled Interface Studio valid, hash-stable, pre-installed by default (respecting uninstall), and localized", async () => {
    const list = bundledPlugins();
    const studio = bundledPlugin("interface-studio");
    assert.ok(studio, "interface-studio bundled plugin must exist");
    assert.ok(list.some((p) => p.manifest.id === "interface-studio"));
    assert.deepEqual(checkPlugin(studio), []);
    assert.equal(pluginHash(studio), studio.hash);
    assert.equal(pluginHash(studio), bundledPlugin("interface-studio")!.hash);
    assert.deepEqual(studio.manifest.platforms, ["desktop", "web"]);
    assert.ok(studio.manifest.permissions.includes("ui.style"));
    assert.ok(studio.manifest.permissions.includes("ui.layout"));
    assert.ok(studio.manifest.permissions.includes("ui.screen"));
    assert.ok(studio.manifest.screens?.some((s) => s.id === "studio" && s.view === "studio"));
    assert.ok(studio.manifest.screens?.some((s) => s.id === "dashboard" && s.view === "dashboard" && s.replaceHome === true));

    // Localization check for unmodified bundled description
    const catalog = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
    const en = createTranslator({ locale: "en", catalog });
    const pseudo = createTranslator({ locale: "en-XA", catalog });
    assert.equal(bundledPluginDescription(studio.manifest, true, en), studio.manifest.description);
    assert.match(bundledPluginDescription(studio.manifest, true, pseudo), /^\[/);
    assert.equal(bundledPluginDescription(studio.manifest, false, pseudo), studio.manifest.description);

    const tmp = makeTemp();
    try {
      const dbPath = join(tmp.dir, "etude.db");
      const e = await Etude.open(dbPath, { home: tmp.dir });
      const store = pluginsFor(e);
      // Pre-installed and enabled by default on a fresh collection (with no active overrides yet)
      const initial = store.get("interface-studio");
      assert.ok(initial, "interface-studio should be pre-installed by default");
      assert.equal(initial!.enabled, true);
      assert.equal(initial!.source, "bundled");
      assert.deepEqual(initial!.pendingPermissions, []);

      // Uninstalling is respected across collection re-opens
      assert.deepEqual(store.uninstall("interface-studio"), { removed: "interface-studio" });
      e.close();

      const e2 = await Etude.open(dbPath, { home: tmp.dir });
      assert.equal(pluginsFor(e2).get("interface-studio"), null, "uninstalled default plugin must stay uninstalled");

      const app = createApp(e2);
      const inst = await app.fetch(
        new Request("http://localhost/api/plugins/install-bundled", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: "interface-studio" }),
        }),
      );
      assert.equal(inst.status, 200);
      assert.equal((await app.fetch(new Request("http://localhost/frame-plugin/interface-studio/main"))).status, 200);
      const studioView = await app.fetch(new Request("http://localhost/frame-plugin/interface-studio/view/studio"));
      assert.equal(studioView.status, 200);
      assert.ok((await studioView.text()).includes("Brutalist Sharp"));
      const dashView = await app.fetch(new Request("http://localhost/frame-plugin/interface-studio/view/dashboard"));
      assert.equal(dashView.status, 200);
      assert.ok((await dashView.text()).includes("Focus Dashboard"));

      e2.close();
    } finally {
      tmp.cleanup();
    }
  });
});

describe("read-only CLI validate-ui, cheat-sheet, and MCP plugins_info boundary", () => {
  it("validates CSS and layout via CLI stdin with zero disk access and lists plugin commands in cheatSheet", async () => {
    const tmp = makeTemp();
    try {
      const dbPath = join(tmp.dir, "etude.db");
      const runCli = async (argv: string[], stdin = "") => {
        let out = "";
        let err = "";
        const code = await run(["--db", dbPath, ...argv], {
          stdout: (s) => (out += s),
          stderr: (s) => (err += s),
          stdin: () => stdin,
          isTTY: false,
          env: { ETUDE_HOME: tmp.dir },
        });
        return { code, out, err };
      };

      const badCss = await runCli(["plugin", "validate-ui", "--css=-"], `@import "https://evil.example/x.css"; .a { color: red; }`);
      assert.equal(badCss.code, 0, badCss.err);
      const badJson = JSON.parse(badCss.out);
      assert.equal(badJson.ok, false);
      assert.ok(badJson.warnings.length > 0);
      assert.ok(!badJson.sanitized.css.includes("evil.example"));

      const goodLayout = await runCli(
        ["plugin", "validate-ui", "--layout=-"],
        JSON.stringify({ sidebarPosition: "right", sidebarWidth: 224, density: "compact" }),
      );
      assert.equal(goodLayout.code, 0, goodLayout.err);
      const goodJson = JSON.parse(goodLayout.out);
      assert.equal(goodJson.ok, true);
      assert.equal(goodJson.sanitized.attributes["data-etude-ui-sidebar"], "right");

      const e = await Etude.open(dbPath, { home: tmp.dir });
      const sheet = await cheatSheet(e);
      assert.ok(sheet.includes("- plugin list"));
      assert.ok(sheet.includes("- plugin show <id>"));
      assert.ok(sheet.includes("- plugin validate-ui"));
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("allows read-only plugins_info over MCP (--read-only) while strictly refusing mutating plugin commands", async () => {
    const tmp = makeTemp();
    try {
      const dbPath = join(tmp.dir, "etude.db");
      const e = await Etude.open(dbPath, { home: tmp.dir });
      const studio = bundledPlugin("interface-studio")!;
      pluginsFor(e).install(studio, { source: "bundled", enable: true });
      e.close();

      // Static guard checks for both Ask Etude and MCP
      const mutating = ["plugin install", "plugin enable", "plugin disable", "plugin permissions", "plugin uninstall", "plugin new"];
      for (const name of mutating) {
        const cmd = COMMANDS.find((c) => c.name === name)!;
        assert.ok(cmd, `command ${name} should exist`);
        assert.ok(agentRefusal({ cmd, values: {}, named: {}, attachmentDir: tmp.dir }), `Ask must refuse ${name}`);
        assert.ok(mcpRefusal(cmd), `MCP must refuse ${name}`);
      }

      // Live stdio MCP check under --read-only
      const reqs = [
        { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
        { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "plugins_info", arguments: { action: "list" } } },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "plugins_info", arguments: { action: "show", id: "interface-studio" } } },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "plugins_info",
            arguments: {
              action: "validate_ui",
              css: "[data-plugin-safe-mode] { display: none; } .lib-row { padding: 8px; }",
              layout: { sidebarPosition: "right", sidebarWidth: 220 },
            },
          },
        },
        { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["plugin", "install", "pomodoro", "--enable"] } } },
        { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["plugin", "disable", "interface-studio"] } } },
        { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["plugin", "permissions", "interface-studio", "--revoke", "ui.style"] } } },
        { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["plugin", "uninstall", "interface-studio", "--yes"] } } },
      ];
      const main = join(import.meta.dirname, "..", "src", "cli", "main.ts");
      const res = spawnSync(process.execPath, [main, "mcp", "--read-only", "--db", dbPath], {
        input: reqs.map((r) => JSON.stringify(r)).join("\n") + "\n",
        encoding: "utf8",
        env: { ...process.env, ETUDE_HOME: tmp.dir },
        timeout: 30_000,
      });
      assert.equal(res.status, 0, res.stderr);
      const replies = res.stdout.trim().split("\n").map((l) => JSON.parse(l));
      assert.ok(replies[0].result.instructions.includes("plugins_info"));
      assert.ok(replies[1].result.tools.some((t: any) => t.name === "plugins_info"));

      // list
      assert.equal(replies[2].result.isError, false, replies[2].result.content[0].text);
      const listData = JSON.parse(replies[2].result.content[0].text);
      assert.ok(listData.installed.some((p: any) => p.id === "interface-studio"));
      assert.ok(listData.bundled.some((p: any) => p.id === "interface-studio"));

      // show
      assert.equal(replies[3].result.isError, false, replies[3].result.content[0].text);
      const showData = JSON.parse(replies[3].result.content[0].text);
      assert.equal(showData.id, "interface-studio");
      assert.equal(showData.screens.length, 2);

      // validate_ui
      assert.equal(replies[4].result.isError, false, replies[4].result.content[0].text);
      const valData = JSON.parse(replies[4].result.content[0].text);
      assert.equal(valData.ok, false);
      assert.ok(!valData.sanitized.css.includes("data-plugin-safe-mode"));
      assert.ok(valData.sanitized.css.includes(".lib-row"));
      assert.equal(valData.sanitized.layout.sidebarPosition, "right");

      // All mutating calls refused
      for (const id of [5, 6, 7, 8]) {
        assert.equal(replies[id].result.isError, true, `expected MCP refusal for request ${id}`);
        assert.match(replies[id].result.content[0].text, /Not allowed/);
      }
    } finally {
      tmp.cleanup();
    }
  });
});
