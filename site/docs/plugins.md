---
title: Plugins
description: Build, validate, permission, and publish sandboxed desktop and web plugins for Etude with isolated iframe execution, declarative ui.style CSS, ui.layout shell overrides, ui.screen full-screen views, Safe Mode, Interface Studio, and Market hash pinning.
section: Build & Extend
order: 21
schema: article
last-updated: 2026-12-12
---

Etude plugins extend the **desktop and web** apps (mobile apps stay plugin-free) with custom commands, floating panels, sidebar panels, Notebook tabs, embeddable blocks, sanitized CSS stylesheets (`ui.style`), declarative shell layouts (`ui.layout`), and custom full-screen views (`ui.screen`)—with **no build step required**. Every plugin executes inside an opaque-origin `<iframe sandbox="allow-scripts">` governed by a strict Content-Security-Policy and explicit, user-granted permissions. Untrusted JavaScript never runs in the host window.

## Package layout & limits

A plugin is a plain folder containing `plugin.json`, a controller `.js` file, and optional `.html` view and `.css` stylesheet files:

```text
my-interface/
  plugin.json
  main.js
  style.css
  dashboard.html
```

- **Size limits:** Up to **64 UTF-8 text files** and **2 MiB total** per plugin package (and **128 KiB** UTF-8 per stylesheet).
- **No remote code:** Static checks (`etude plugin check`, install, and Market CI) plus the runtime CSP strictly forbid remote `<script src>`, dynamic remote `import()`, `importScripts()`, and remote `<link href>` stylesheets. Everything a plugin runs must be bundled inside its package.

## Manifest schema (`plugin.json`)

```json
{
  "etude": "plugin/1",
  "id": "my-interface",
  "name": "My Interface",
  "version": "1.0.0",
  "author": "You",
  "description": "Right-hand compact sidebar, custom stylesheet, and minimal dashboard.",
  "main": "main.js",
  "views": {
    "dashboard": "dashboard.html"
  },
  "styles": ["style.css"],
  "layout": {
    "sidebarPosition": "right",
    "sidebarWidth": 224,
    "density": "compact",
    "radius": "default",
    "surface": "flat",
    "hideChrome": { "groupLabels": true }
  },
  "screens": [
    {
      "id": "dashboard",
      "title": "Focus Dashboard",
      "view": "dashboard",
      "replaceHome": true
    }
  ],
  "permissions": ["ui.style", "ui.layout", "ui.screen", "read.decks"],
  "platforms": ["desktop", "web"]
}
```

| Field | Requirement |
| --- | --- |
| `etude` | Must be `"plugin/1"`. |
| `id` | Lowercase slug, 2–64 chars (`^[a-z0-9][a-z0-9-]{1,63}$`). |
| `name`, `author` | Non-empty strings (1–80 chars). |
| `version` | Semver string (e.g. `"1.0.0"`). |
| `description` | Up to 500 chars. |
| `main` | Relative `.js` path inside the package; runs in a hidden controller iframe. |
| `views` | Optional map of view IDs (`^[a-z0-9][a-z0-9_-]{0,40}$`) to relative `.html` files. |
| `styles` | Optional array (max 16) of relative `.css` paths inside the package. Requires `ui.style`. |
| `layout` | Optional declarative `PluginLayoutConfig` object for shell overrides. Requires `ui.layout`. |
| `screens` | Optional array (max 16) of `{ id, title, view, replaceHome? }` referencing keys in `views`. Requires `ui.screen`. |
| `permissions` | Array of declared permission strings (see below). |
| `platforms` | Non-empty subset of `["desktop", "web"]`. |

## Permission model & user approval

Every bridge call from a plugin is enforced by the host against the plugin's **granted** permissions—never just what `plugin.json` declares:

| Permission | Capability granted |
| --- | --- |
| `ui.commands` | Register entries in `Ctrl/⌘K` command palette and the right-click menu. |
| `ui.floating` | Open, close, resize, and message a floating panel over Etude. |
| `ui.sidebar` | Render a panel in the sidebar. |
| `ui.tab` | Open a tab inside the Notebook. |
| `ui.block` | Provide an embeddable block for Notebook pages. |
| `ui.style` | Customize Etude's appearance with safe, sanitized CSS stylesheets (manifest `styles` and runtime `etude.ui.setStyle()`). |
| `ui.layout` | Apply declarative shell overrides (sidebar side and width, density, corner radii, surface style, whitelisted font stacks, CSS tokens, chrome visibility, sidebar nav order) via manifest `layout` and runtime `etude.ui.setLayout()`. |
| `ui.screen` | Register custom full-screen interface views rendered inside a sandboxed iframe at `/plugin/<pluginId>/<screenId>`. |
| `storage` | Access private per-plugin KV store (`plugin_kv`: up to 256 keys, 64 KiB/value) and append-only event log (`plugin_events`: up to 16 KiB/event). |
| `notify` | Display toast notifications and play a gentle chime. |
| `read.decks` | Read deck names and due counts. |
| `read.cards` | Read cards (private answers are never exposed during active study). |
| `read.reviews` | Read review history. |
| `read.notes` | Read Notebook pages. |
| `write.cards` | Create or edit cards. |
| `write.notes` | Create or edit Notebook pages. |
| `events.review` | Receive an event payload after each card rating. |
| `net:<host>` | Allow `connect-src https://<host>` in the iframe CSP (e.g. `net:api.example.com`). Without this, `connect-src` is `'none'`. |

> [!IMPORTANT]
> - **Hard boundaries:** Plugins can **never** access AI API keys, Ask Etude agents, local disk folders, Sync credentials, or another plugin's storage.
> - **Safe updates:** If a plugin update requests any permission not already granted, Etude automatically pauses it (`enabled = false`) until you review and approve the new permissions in **Settings → Plugins** or with `etude plugin permissions`.
> - **User-only management:** Ask Etude and `etude mcp` can inspect plugins and validate CSS/layout JSON read-only via `plugins_info` (or `plugin list` / `show` / `validate-ui`), but are permanently blocked from installing, enabling, disabling, scaffolding, uninstalling, or changing permissions on plugins.

## Customizing the interface (`ui.style`, `ui.layout`, `ui.screen`)

### Declarative `layout` options (`ui.layout`)

- `sidebarPosition`: `"left" | "right" | "hidden"`
- `sidebarWidth`: number clamped to `180..360` (px)
- `density`: `"compact" | "comfortable" | "spacious"`
- `radius`: `"sharp" | "default" | "round" | "pill"`
- `surface`: `"default" | "flat" | "glass"`
- `fontSans`, `fontSerif`, `fontMono`: strictly whitelisted font-family stacks
- `tokens`: up to 64 `--[a-z0-9-]+` CSS custom property overrides (safe values only)
- `hideChrome`: `{ groupLabels?, updateBar?, profileName?, deckIcons?, tabBar? }`
- `navOrder`: array of built-in routes (`"/"`, `"/notes"`, `"/agents"`, `"/browse"`, `"/stats"`, `"/agenda"`, `"/archive"`, `"/types"`, `"/market"`)
- `homeScreen`: `{ view, title? }` (requires `ui.screen`; only activates when the user explicitly opts in under **Settings → Plugins**)

### Safe CSS sanitizer rules (`ui.style`)

All manifest `.css` files and runtime `etude.ui.setStyle()` calls pass through Etude's pure CSS sanitizer (`src/core/plugin-css.ts`):

- **Size limit:** **128 KiB** UTF-8.
- **Blocked constructs** (stripped with warnings at runtime; rejected by `etude plugin check` and install):
  - `</style` and `<style` tag breakouts (case-insensitive)
  - `@import`, `@charset`, and `@namespace` rules
  - `expression(...)`, `-moz-binding`, and `behavior:`
  - **All `url(...)` values except local fragment hash refs (`url(#id)`)** — external `http:`/`https:`/`//`, `data:`, `javascript:`, `vbscript:`, `file:`, `blob:`, and relative paths are blocked so plugins cannot load remote assets or exfiltrate text/attributes via CSS attribute-selector background-image beacons
  - `image-set(...)` / `-webkit-image-set(...)` containing string or non-hash URLs, and `src(...)`
  - Any selector targeting `[data-plugin-safe-mode]` (so a plugin can never hide the Safe Mode recovery pill)
- Modern safe CSS (custom properties, `@media`, `@supports`, `@keyframes`, `@layer`, `@container`, `calc()`, `clamp()`, `oklch()`, `color-mix()`, gradients, and SVG `url(#id)` references) works cleanly.

### Emergency Safe Mode (escape hatch)

If a plugin stylesheet or layout ever makes Etude hard to use, pause every interface override immediately:

- Press **`Ctrl+Shift+Alt+0`** anywhere in the app (works even while focused inside a text input).
- Open Etude with **`?safe-ui=1`** in the URL.
- Toggle **Pause overrides (Safe Mode)** in **Settings → Plugins**.

While Safe Mode is active, all plugin `<style>` tags, `data-etude-ui-*` layout attributes, and custom home-screen redirects are suspended, and a persistent recovery bar stays pinned at the bottom of the window with **Open Plugins** and **Exit Safe Mode** actions. You can also clear all runtime overrides at once with **Reset all interface styles**.

### Bundled starter: Interface Studio

Etude ships a pre-bundled free **Interface Studio** starter plugin (`examples/plugins/interface-studio/`) that is pre-installed and enabled by default once per new collection (and stays disabled or uninstalled if you turn it off or remove it in **Settings → Plugins**; reinstall anytime from **Settings → Plugins** or `etude plugin install interface-studio --enable`):

- **Presets:** 6 one-click visual presets (*Default Etude*, *Minimal Focus*, *Right Sidebar*, *Brutalist Sharp*, *Editorial Paper*, *Compact Power*) with wireframe thumbnails.
- **Layout:** Sidebar side and width, density, corner radii, surface treatment, `Aa` font-pairing tiles, and quiet chrome visibility toggles.
- **Colors:** Grouped token pickers (*Surfaces*, *Ink*, *Accent & Hairlines*) with live WCAG contrast ratio readouts (`AAA` / `AA` / `Large` / `Low`).
- **CSS:** Live debounced monospace editor showing inline sanitizer warnings and quick snippet chips.
- **Export:** Generates a standalone `plugin.json` / `style.css` / `main.js` or complete package JSON so you can copy, download, install, or submit your interface to the Etude Market.
- **Focus Dashboard:** Example full-screen `ui.screen` view showing live decks and due counts with one-click study actions (optional Home screen opt-in).

## Sandboxed execution & JavaScript bridge (`window.etude`)

Both the hidden controller (`main.js` served at `/frame-plugin/:id/main`) and each HTML view (`/frame-plugin/:id/view/:view`) run inside `<iframe sandbox="allow-scripts">` with host-injected CSP (any author `<meta http-equiv="Content-Security-Policy">` or `<base>` tag is stripped). Etude posts the active theme's CSS custom properties and `colorScheme` automatically whenever the theme changes.

Every frame receives a frozen `window.etude` bridge (all methods return Promises except event listeners):

| API | Requires | Usage |
| --- | --- | --- |
| `etude.pluginId`, `etude.mode`, `etude.view` | — | Plugin ID, `"controller"` or `"view"`, and active view ID (or `null`). |
| `etude.commands.register({ id, label, shortcut?, contextMenu?, run })` | `ui.commands` | Register a palette/context-menu command. |
| `etude.floating.open({ view, title, width, height })` | `ui.floating` | Open a floating view frame. Also `.close()`, `.isOpen()`, `.resize({ width, height })`, `.post(payload)`. |
| `etude.ui.setStyle(css)`, `.clearStyle()`, `.getStyle()` | `ui.style` | Apply, clear, or inspect sanitized runtime CSS (returns `{ css, warnings }`). |
| `etude.ui.setLayout(layout)`, `.clearLayout()`, `.getLayout()` | `ui.layout` | Apply, clear, or inspect validated runtime layout overrides (returns `{ layout, warnings }`). |
| `etude.ui.openScreen(screenId)` | `ui.screen` | Navigate to `/plugin/<id>/<screenId>`. |
| `etude.ui.navigate(route)` | Any `ui.*` permission | Navigate to an allowlisted in-app route (`/`, `/notes`, `/agents`, `/browse`, `/stats`, `/agenda`, `/archive`, `/types`, `/market`, `/settings`, `/study`, `/watch`, `/deck?...`, `/home?...`, `/plugin/:id/:screen`). |
| `etude.onUiReset(fn)` | — | Called when the user clicks **Reset all interface styles** in **Settings → Plugins**. |
| `etude.storage.get(key)`, `.set(key, value)`, `.getAll()` | `storage` | Per-plugin KV store (`null`/`undefined` deletes the key; keys match `^[A-Za-z0-9_.:-]{1,80}$`). |
| `etude.storage.appendEvent(kind, payload)`, `.listEvents({ kind?, after?, limit? })` | `storage` | Append-only event log per plugin (`limit` up to 500). |
| `etude.notify({ title, description? })` | `notify` | Show an in-app toast notification. |
| `etude.read.decks()`, `.cards(opts)`, `.reviews(opts)`, `.notes(opts)` | `read.*` | Query collection records. |
| `etude.write.createCard(opts)`, `.createNote(opts)` | `write.*` | Create cards or notes. |
| `etude.onMessage(fn)`, `etude.onAction(fn)`, `etude.onReview(fn)` | `events.review` *(for `onReview`)* | Subscribe to controller↔view messages, host actions, or post-rating review events. |

Runtime style and layout overrides persist per plugin when `storage` is also granted and are removed automatically when a plugin is disabled, uninstalled, or loses permission.

### Minimal controller example (`main.js`)

```js
etude.commands.register({
  id: "toggle",
  label: "Focus Timer: Show / hide",
  async run() {
    if (await etude.floating.isOpen()) {
      await etude.floating.close();
    } else {
      await etude.floating.open({ view: "panel", title: "Focus Timer", width: 260, height: 180 });
    }
  }
});
```

## CLI & MCP workflow (`etude plugin` & `plugins_info`)

```bash
# Scaffold a starter plugin folder (plugin.json, main.js, panel.html)
etude plugin new my-timer --dir ./my-timer --name "My Timer" --author "Your Name"

# Run manifest, permission, syntax, CSS/layout safety, remote-code, and SHA-256 hash checks
etude plugin check ./my-timer

# Validate raw ui.style CSS or ui.layout JSON directly (also available read-only via MCP plugins_info)
etude plugin validate-ui --css=- < style.css
etude plugin validate-ui --layout='{"sidebarPosition":"right","density":"compact"}'

# Install from a local folder, JSON package, or bundled starter (e.g. interface-studio, pomodoro)
etude plugin install ./my-timer --dry-run
etude plugin install ./my-timer --enable
etude plugin install interface-studio --enable

# Inspect installed and bundled plugins
etude plugin list
etude plugin show interface-studio

# Grant or revoke individual permissions, toggle enabled state, or uninstall
etude plugin permissions my-timer --revoke notify
etude plugin permissions my-timer --grant storage
etude plugin disable my-timer
etude plugin enable my-timer
etude plugin uninstall my-timer --yes
```

Over [`etude mcp`](mcp), AI agents can call the read-only **`plugins_info`** tool (`action: "list" | "show" | "validate_ui"`) to inspect installed/bundled plugins and test `ui.style` CSS or `ui.layout` JSON without touching disk or mutating plugins.

## Publishing plugins to Etude Market

Plugins in the official [Etude Market](market) (`Zibhelina/etude-market`) are free and live at `entries/plugins/<id>.json`. Every pull request runs automated static checks (`manifest` validation, CSS/layout safety checks, forbidden remote-code scan, and deterministic SHA-256 `pluginHash` verification) and requires manual maintainer review before merging. When a user installs a plugin from the Market, Etude verifies the package's SHA-256 hash against the signed catalog entry before storing it.

## Related docs

- [Etude Market & Publishing](market) — submitting and updating catalog entries
- [MCP Server (etude mcp)](mcp) — read-only `plugins_info` inspection and CSS/layout validation
- [Local HTTP API & Embeds](http-api) — `/api/plugins/*`, `/api/plugins/:id/styles`, and `/frame-plugin/*` routes
- [Security, Privacy & Data Flow](security) — sandboxed iframe CSP, CSS sanitization, and Safe Mode guarantees
