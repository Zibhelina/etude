# Plugins

Plugins extend Etude on **desktop and web** (mobile apps stay plugin-free). Every plugin runs inside a sandboxed iframe (`sandbox="allow-scripts"`, opaque origin) with a strict Content-Security-Policy and explicit, revocable permissions. Untrusted JavaScript never runs in the host window.

## Package layout

A plugin is a folder containing `plugin.json` plus its `.js`, `.html`, and optional `.css` files (no build step required):

```text
my-interface/
  plugin.json
  main.js
  style.css
  dashboard.html
```

Example `plugin.json` (backwards-compatible with `etude: "plugin/1"`):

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

## Permissions

Every call over the plugin bridge is checked against the permissions the user has **granted**, not just what the manifest declares:

- `ui.commands`: register entries in Ctrl/⌘K and the right-click menu.
- `ui.floating`: open, resize, and message a floating panel over Etude.
- `ui.sidebar` / `ui.tab` / `ui.block`: UI surfaces for plugins.
- `ui.style`: customize Etude's appearance with safe CSS stylesheets (manifest `styles` and runtime `etude.ui.setStyle()`).
- `ui.layout`: adjust shell layout (sidebar side, width, density, corner radii, surface style, font stacks, theme tokens, chrome visibility, sidebar nav order) via manifest `layout` and runtime `etude.ui.setLayout()`.
- `ui.screen`: register custom full-screen interface views rendered inside a sandboxed iframe at `/plugin/<pluginId>/<screenId>`.
- `storage`: private key/value store and append-only event log in the collection (`plugin_kv`, `plugin_events`), isolated per plugin ID.
- `notify`: show toast notifications and play a gentle chime.
- `read.decks` / `read.cards` / `read.reviews` / `read.notes`: read collection data (never private answers during active study).
- `write.cards` / `write.notes`: create or edit cards or notes.
- `events.review`: receive an event after each card is rated.
- `net:<host>`: allow `connect-src https://<host>` in the iframe's CSP. Without it, `connect-src` is `'none'`.

Plugins can never access AI API keys, Ask Etude agents, local disk folders, Sync credentials, or another plugin's storage.

When a plugin update requests additional permissions, Etude pauses it (`enabled = false`) until you review and approve the new permissions in **Settings -> Plugins** or with `etude plugin permissions`.

## Customizing the interface (`ui.style`, `ui.layout`, `ui.screen`)

### Manifest fields

- `styles`: optional array (max 16) of relative `.css` paths inside the plugin package. Requires `ui.style`. Applied automatically while the plugin is enabled and `ui.style` is granted.
- `layout`: optional declarative `PluginLayoutConfig`. Requires `ui.layout`:
  - `sidebarPosition`: `"left" | "right" | "hidden"`
  - `sidebarWidth`: number clamped to `180..360` (px)
  - `density`: `"compact" | "comfortable" | "spacious"`
  - `radius`: `"sharp" | "default" | "round" | "pill"`
  - `surface`: `"default" | "flat" | "glass"`
  - `fontSans`, `fontSerif`, `fontMono`: strictly whitelisted font-family stacks
  - `tokens`: up to 64 `--[a-z0-9-]+` CSS custom property overrides (safe values only)
  - `hideChrome`: `{ groupLabels?, updateBar?, profileName?, deckIcons?, tabBar? }`
  - `navOrder`: array of built-in routes (`"/"`, `"/notes"`, `"/agents"` (Etudex), `"/browse"`, `"/stats"`, `"/agenda"`, `"/archive"`, `"/types"`, `"/market"`)
  - `homeScreen`: `{ view, title? }` (requires `ui.screen`; only used when the user explicitly opts in under **Settings -> Plugins**)
- `screens`: optional array (max 16) of `{ id, title, view, replaceHome? }` referencing keys in `manifest.views`. Requires `ui.screen`.

### Runtime bridge API (`etude.ui`)

- `etude.ui.setStyle(css)` / `etude.ui.clearStyle()` / `etude.ui.getStyle()` (`ui.style`) — returns `{ css, warnings }` after sanitizing.
- `etude.ui.setLayout(layout)` / `etude.ui.clearLayout()` / `etude.ui.getLayout()` (`ui.layout`) — returns `{ layout, warnings }` after validating.
- `etude.ui.openScreen(screenId)` (`ui.screen`) — navigates to `/plugin/<id>/<screenId>`.
- `etude.ui.navigate(route)` (requires a UI permission) — navigates to an allowlisted in-app route (`/`, `/notes`, `/agents` (Etudex), `/browse`, `/stats`, `/agenda`, `/archive`, `/types`, `/market`, `/settings`, `/study`, `/watch`, `/deck?...`, `/home?...`, `/plugin/:id/:screen`).
- `etude.onUiReset(fn)` — called when the user clicks **Reset all interface styles** in **Settings -> Plugins**.

Runtime style and layout overrides are persisted per plugin when `storage` is also granted and are removed automatically when a plugin is disabled, uninstalled, or loses permission.

### CSS security rules

All manifest `.css` files and runtime `ui.setStyle()` calls pass through Etude's pure CSS sanitizer (`src/core/plugin-css.ts`):

- Maximum size: **128 KiB** UTF-8.
- Blocked constructs (stripped with warnings at runtime; rejected by `etude plugin check` and install):
  - `</style` and `<style` tag breakouts (case-insensitive)
  - `@import`, `@charset`, and `@namespace` rules
  - `expression(...)`, `-moz-binding`, and `behavior:`
  - **All `url(...)` values except local fragment hash refs (`url(#id)`)** — external `http:`/`https:`/`//`, `data:`, `javascript:`, `vbscript:`, `file:`, `blob:`, and relative paths are blocked so plugins cannot load remote assets or exfiltrate text/attributes via CSS attribute-selector background-image beacons
  - `image-set(...)` / `-webkit-image-set(...)` containing string or non-hash URLs, and `src(...)`
  - Any selector targeting `[data-plugin-safe-mode]` (so a plugin can never hide the Safe Mode recovery pill)
- Modern safe CSS (custom properties, `@media`, `@supports`, `@keyframes`, `@layer`, `@container`, `calc()`, `clamp()`, `oklch()`, `color-mix()`, gradients, SVG `url(#id)` references) works cleanly.

### Safe Mode (escape hatch)

If a plugin stylesheet or layout ever makes Etude hard to use, pause every interface override instantly:

- Press **`Ctrl+Shift+Alt+0`** anywhere in the app (works even while focused in a text input).
- Open Etude with **`?safe-ui=1`** in the URL.
- Toggle **Pause overrides (Safe Mode)** in **Settings -> Plugins**.

While Safe Mode is active, all plugin `<style>` tags, `data-etude-ui-*` layout attributes, and custom home-screen redirects are suspended, and a persistent recovery bar stays pinned at the bottom of the window with **Open Plugins** and **Exit Safe Mode** actions. You can also clear all runtime overrides at once with **Reset all interface styles**.

### Pre-installed starter: Interface Studio

Etude ships a free bundled **Interface Studio** plugin (`examples/plugins/interface-studio/`) that is pre-installed and enabled by default once per new collection (and stays disabled or uninstalled if you turn it off or remove it in **Settings -> Plugins**):

- **Presets**: 6 one-click visual presets (*Default Etude*, *Minimal Focus*, *Right Sidebar*, *Brutalist Sharp*, *Editorial Paper*, *Compact Power*) with wireframe thumbnails.
- **Layout**: sidebar side and width, density, corner radii, surface treatment, `Aa` font-pairing tiles, and quiet chrome visibility toggles.
- **Colors**: grouped token pickers (*Surfaces*, *Ink*, *Accent & Hairlines*) with live WCAG contrast ratio readouts (`AAA` / `AA` / `Large` / `Low`).
- **CSS**: live debounced monospace editor showing inline sanitizer warnings and quick snippet chips.
- **Export**: generates a standalone `plugin.json` / `style.css` / `main.js` or complete package JSON so you can copy, download, install, or submit your interface to the Etude Market.
- **Focus Dashboard**: example full-screen `ui.screen` view showing live decks and due counts with one-click study actions (optional Home screen opt-in).

## CLI workflow

```bash
etude plugin new my-plugin ./my-plugin
etude plugin check ./my-plugin
etude plugin validate-ui --css=- < style.css
etude plugin validate-ui --layout='{"sidebarPosition":"right","density":"compact"}'
etude plugin install ./my-plugin --enable
etude plugin install interface-studio --enable
etude plugin list
etude plugin show interface-studio
etude plugin permissions my-plugin --grant ui.commands --grant storage
etude plugin disable my-plugin
etude plugin uninstall my-plugin --yes
```

Ask Etude and MCP can inspect plugins and run zero-disk CSS/layout validation (`plugins_info`, `plugin list`, `plugin show`, `plugin validate-ui`), but **cannot** install, enable, disable, change permissions on, scaffold, or uninstall plugins.

## Publishing to the Etude Market

Plugins in the official Market are free. Pull requests to `Zibhelina/etude-market` under `entries/plugins/<id>.json` run automated static checks (manifest validation, CSS/layout safety checks, SHA-256 hash verification, and rejection of remote code loading) and require manual review and approval from both project maintainers before merging.
