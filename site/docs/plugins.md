---
title: Plugins
description: Build, validate, permission, and publish sandboxed desktop and web plugins for Etude with isolated iframe execution, granular revocable permissions, private KV/event storage, and Market hash pinning.
section: Build & Extend
order: 21
schema: article
last-updated: 2026-12-08
---

Etude plugins extend the **desktop and web** apps (mobile apps stay plugin-free) with custom commands, floating panels, sidebar panels, Notebook tabs, and embeddable blocks—with **no build step required**. Every plugin executes inside an opaque-origin `<iframe sandbox="allow-scripts">` governed by a strict Content-Security-Policy and explicit, user-granted permissions.

## Package layout & limits

A plugin is a plain folder containing `plugin.json`, a controller `.js` file, and optional HTML view files:

```text
pomodoro/
  plugin.json
  main.js
  timer.html
```

- **Size limits:** Up to **64 UTF-8 text files** and **2 MiB total** per plugin package.
- **No remote code:** Static checks (`etude plugin check`, install, and Market CI) plus the runtime CSP strictly forbid remote `<script src>`, dynamic remote `import()`, `importScripts()`, and remote `<link href>` stylesheets. Everything a plugin runs must be bundled inside its package.

## Manifest schema (`plugin.json`)

```json
{
  "etude": "plugin/1",
  "id": "pomodoro",
  "name": "Pomodoro",
  "version": "1.0.0",
  "author": "Etude",
  "description": "Floating focus and break timer with fold-to-pill, chime, and shortcuts.",
  "main": "main.js",
  "views": {
    "timer": "timer.html"
  },
  "permissions": ["ui.commands", "ui.floating", "storage", "notify"],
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
> - **User-only management:** Ask Etude and `etude mcp` are permanently blocked from installing, enabling, disabling, uninstalling, or changing permissions on plugins.

## Sandboxed execution & JavaScript bridge (`window.etude`)

Both the hidden controller (`main.js` served at `/frame-plugin/:id/main`) and each HTML view (`/frame-plugin/:id/view/:view`) run inside `<iframe sandbox="allow-scripts">` with host-injected CSP (any author `<meta http-equiv="Content-Security-Policy">` or `<base>` tag is stripped). Etude posts the active theme's CSS custom properties and `colorScheme` automatically whenever the theme changes.

Every frame receives a frozen `window.etude` bridge (all methods return Promises except event listeners):

| API | Requires | Usage |
| --- | --- | --- |
| `etude.pluginId`, `etude.mode`, `etude.view` | — | Plugin ID, `"controller"` or `"view"`, and active view ID (or `null`). |
| `etude.commands.register({ id, label, shortcut?, contextMenu?, run })` | `ui.commands` | Register a palette/context-menu command. |
| `etude.floating.open({ view, title, width, height })` | `ui.floating` | Open a floating view frame. Also `.close()`, `.isOpen()`, `.resize({ width, height })`, `.post(payload)`. |
| `etude.storage.get(key)`, `.set(key, value)`, `.getAll()` | `storage` | Per-plugin KV store (`null`/`undefined` deletes the key; keys match `^[A-Za-z0-9_.:-]{1,80}$`). |
| `etude.storage.appendEvent(kind, payload)`, `.listEvents({ kind?, after?, limit? })` | `storage` | Append-only event log per plugin (`limit` up to 500). |
| `etude.notify({ title, description? })` | `notify` | Show an in-app toast notification. |
| `etude.read.decks()`, `.cards(opts)`, `.reviews(opts)`, `.notes(opts)` | `read.*` | Query collection records. |
| `etude.write.createCard(opts)`, `.createNote(opts)` | `write.*` | Create cards or notes. |
| `etude.onMessage(fn)`, `etude.onAction(fn)`, `etude.onReview(fn)` | `events.review` *(for `onReview`)* | Subscribe to controller↔view messages, host actions, or post-rating review events. |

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

## CLI workflow (`etude plugin`)

```bash
# Scaffold a starter plugin folder (plugin.json, main.js, panel.html)
etude plugin new my-timer --dir ./my-timer --name "My Timer" --author "Your Name"

# Run manifest, permission, syntax, remote-code, and SHA-256 hash checks
etude plugin check ./my-timer

# Install from a local folder, JSON package, or bundled starter (e.g. pomodoro)
etude plugin install ./my-timer --dry-run
etude plugin install ./my-timer --enable
etude plugin install pomodoro --enable

# Inspect installed and bundled plugins
etude plugin list
etude plugin show my-timer

# Grant or revoke individual permissions, toggle enabled state, or uninstall
etude plugin permissions my-timer --revoke notify
etude plugin permissions my-timer --grant storage
etude plugin disable my-timer
etude plugin enable my-timer
etude plugin uninstall my-timer --yes
```

## Publishing plugins to Etude Market

Plugins in the official [Etude Market](market) (`Zibhelina/etude-market`) are free and live at `entries/plugins/<id>.json`. Every pull request runs automated static checks (`manifest` validation, forbidden remote-code scan, and deterministic SHA-256 `pluginHash` verification) and requires manual maintainer review before merging. When a user installs a plugin from the Market, Etude verifies the package's SHA-256 hash against the signed catalog entry before storing it.

## Related docs

- [Etude Market & Publishing](market) — submitting and updating catalog entries
- [Local HTTP API & Embeds](http-api) — `/api/plugins/*` and `/frame-plugin/*` routes
- [Security, Privacy & Data Flow](security) — sandboxed iframe CSP and plugin isolation guarantees
