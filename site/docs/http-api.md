---
title: Local HTTP API & Embeds
description: Reference for Etude's local HTTP API (127.0.0.1:4610), multiplexed /api/ws WebSocket, bearer authentication, DNS rebinding and CSRF guards, Home, Calendar, Study, Ask, and Plugin endpoints, plus the /embed flashcard widget.
section: Reference
order: 22
schema: article
last-updated: 2026-12-12
---

`etude serve` runs a local Hono HTTP server that powers the web UI, desktop app, and integrations over JSON REST endpoints and a multiplexed realtime WebSocket (`/api/ws`). It binds strictly to **`127.0.0.1:4610`** by default, requires an explicit bearer token before binding to any non-loopback interface, and exposes an `/embed` study widget route for embedding live flashcards in external dashboards, docs, or chat clients.

## Server binding, authentication & request rules

Start the server with `etude serve`:

```bash
# Localhost only (default 127.0.0.1:4610)
etude serve

# Custom port / network interface (non-localhost REQUIRES --token or $ETUDE_TOKEN)
etude serve --host 0.0.0.0 --port 4610 --token "$(openssl rand -hex 16)"

# Allow a custom hostname behind a reverse proxy (repeatable or comma-separated $ETUDE_ALLOW_HOSTS)
etude serve --allow-host study.example.com --token "$ETUDE_TOKEN"
```

- **Environment variables:** `ETUDE_HOST` (default `127.0.0.1`), `ETUDE_PORT` (default `4610`), `ETUDE_TOKEN`, `ETUDE_ALLOW_HOSTS`, `ETUDE_DB`, `ETUDE_HOME`.
- **Bearer authentication:** When `--token` / `ETUDE_TOKEN` is set, every `/api/*` request (including `/api/ws` upgrades) must include `Authorization: Bearer <token>` (or `?token=<token>`, which the web UI strips from the address bar immediately). Unauthenticated requests receive `401`. Note that `/frame/*`, `/runtime/*`, `/type-assets/*`, and `/media/*` are served without token auth so sandboxed opaque-origin iframes can load them.
- **DNS rebinding protection:** Without a remote token, Etude only answers `Host` headers matching `localhost`, `*.localhost`, `127.x.x.x`, `[::1]`, `*.ts.net` (Tailscale MagicDNS), or explicitly allowed names (`--allow-host`). Other hostnames receive `421`. On localhost, this check stays active even when `--token` is set.
- **CSRF & `Content-Type` enforcement:** Every mutating `/api/*` request (`POST`, `PUT`, `PATCH`, `DELETE`) must send `Content-Type: application/json` (else `415`)—except binary `application/octet-stream` uploads on `POST /api/anki/import`, `POST /api/media`, and `POST /api/agent/conversations/:id/attachments`. Any `Origin: null` or cross-origin non-loopback `Origin` header is rejected with `403` (including on `/api/ws` upgrades to prevent cross-site WebSocket hijacking).
- **Headers & TLS:** Every response sets `Referrer-Policy: no-referrer`. Etude speaks plain HTTP; place a TLS reverse proxy (Caddy, Nginx, Tailscale Serve) in front for remote access. The server respects `X-Forwarded-Proto` and `X-Forwarded-Host` when constructing frame URLs.

## Endpoint reference

All endpoints return JSON (except raw file exports, `.ics`, media/assets, HTML frames, SSE streams, and WebSocket upgrades).

### Home (Morning Desk)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/home` | Morning Desk daily snapshot (`state`, today's due/overdue/warm-up counts & decks, Jump Back In recents, upcoming 7-day exams/events/tasks, progress) |
| `POST` | `/api/home/visit` | Record a Jump Back In visit (`{ kind, id, dwellMs?, mutated? }`; passive visits under 10 s ignored unless `mutated: true`) |
| `POST` | `/api/home/spread-backlog` | Non-destructively spread due/overdue reviews across `days` (`2`–`30`, default `7`) without altering FSRS state; returns `undoToken` |
| `POST` | `/api/home/spread-backlog/undo` | Restore original due timestamps from a backlog spread (`{ token? }`) |

### Decks & presets

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/decks` | List deck tree with counts; create a deck |
| `GET` | `/api/decks/archive` | List archived decks |
| `POST` | `/api/decks/order`, `/api/decks/move` | Reorder or reparent decks |
| `GET`, `PATCH`, `DELETE` | `/api/deck` | Get, update, or delete one deck (`?name=`) |
| `GET` | `/api/deck/usage`, `/api/deck/faces`, `/api/decks/:name/home` | Inspect deck usage, faces, or custom deck home |
| `POST` | `/api/deck/archive` | Archive or unarchive a deck |
| `GET` | `/api/presets` | List scheduling presets |
| `PUT`, `DELETE` | `/api/presets/:id` | Create/update or delete a preset |

### Items, cards, tags & occlusion

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/items` | Search and list items/cards (`?q=&order=&limit=&offset=`) |
| `GET`, `PUT` | `/api/items/:id` | Read or upsert an item by stable ID |
| `POST` | `/api/items/:id/preview`, `/api/items/:id/ai-edit` | Prepare/preview an item or propose AI field edits |
| `POST` | `/api/items-bulk`, `/api/cards-bulk` | Bulk tag/move/archive/delete items or suspend/bury/reset/delete cards |
| `POST` | `/api/occlusion` | Create an image occlusion item |
| `GET`, `PUT` | `/api/tags` | List tags and tag metadata; update tag instructions/description |
| `POST` | `/api/tags/rename` | Rename a tag prefix across items |

### Study, watch, stats, calendar, agenda & activity

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/study/counts`, `/api/study/next`, `/api/study/card/:cardId` | Queue counts, next due card, or specific card. Query params on `counts`/`next`: `deck`, `q`, `ahead=1`, `placement`, `mode=warmup`, `limit`, `noNew=1`, `order=retrievability` |
| `POST` | `/api/study/submit`, `/api/study/record` | Grade an answer (or record a multi-run game attempt) |
| `POST` | `/api/study/feedback`, `/api/study/rate`, `/api/study/undo` | Request on-demand AI feedback, record rating (`1`–`4` / `0`), undo latest review |
| `GET`, `POST` | `/api/watch/list`, `/api/watch/card/:cardId`, `/api/watch/grade` | Watch-mode tour cards and demo grading |
| `POST` | `/api/reschedule`, `/api/optimize` | Replay history after scheduler change; optimize FSRS weights |
| `GET` | `/api/stats`, `/api/stats/skills`, `/api/stats/concepts` | Study overview/retention/metrics, adaptive skills, prerequisite concept graph |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/calendars`, `/api/calendars/:id`, `/api/calendars/:id/sync` | List, create (local or external `.ics` subscription via `source: "subscription"` + `sourceUrl`), update, delete, or refresh subscribed calendars (sync is desktop server only) |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/calendar/events`, `/api/calendar/events/:id` | List expanded recurring occurrences (`?start=&end=&calendars=&q=&includeCancelled=1&forecast=1`), create, fetch, update, or delete events (`scope=this\|following\|all`, `occurrenceKey`) |
| `POST`, `GET` | `/api/calendar/import`, `/api/calendar/export.ics` | Idempotent `.ics` import (`{ ics, calendarId?, calendarName?, color? }`) and `.ics` download (`?calendarId=`) |
| `GET` | `/api/agenda`, `/api/agenda.ics` | Upcoming study workload, exam deadlines, and Kanban due dates (JSON or iCalendar feed) |
| `GET`, `PATCH`, `POST`, `DELETE` | `/api/activity`, `/api/activity/summary` | Local activity log preferences, recording, clearing, and summary |

### Notebook & local folders

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/notes` | List Notebook tree; create a page, folder, file, web file, canvas, Kanban, or PDF note |
| `GET` | `/api/notes/search`, `/api/notes/graph`, `/api/notes/pinned`, `/api/notes/recent`, `/api/notes/previews`, `/api/notes/tree-stamp` | Search notes, link graph, pins, recents, previews, and change stamp |
| `POST` | `/api/notes/import`, `/api/notes/import-excalidraw`, `/api/notes/tutorial` | Import Markdown/Excalidraw notes or tutorial |
| `GET`, `PATCH`, `DELETE` | `/api/notes/:id` | Read, update, or delete a note (supports `fs:<folder>/<path>` local-folder IDs) |
| `GET` | `/api/notes/:id/stamp`, `/api/notes/:id/backlinks`, `/api/notes/:id/export` | Note revision stamp, backlinks, and Markdown/HTML export |
| `POST` | `/api/notes/:id/move`, `/api/notes/:id/archive`, `/api/notes/:id/pin`, `/api/notes/:id/opened`, `/api/notes/:id/portal` | Organize notes and insert portals |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/folders`, `/api/folders/:folder` | Manage mounted local disk folders |
| `GET`, `POST` | `/api/folders/entries`, `/api/folders/stamps`, `/api/folders/rows`, `/api/folders/resolve`, `/api/folders/raw`, `/api/folders/restore`, `/api/folders/place`, `/api/folders/take`, `/api/folders/bring`, `/api/folders/sort` | Read/write local folder entries, raw files, ordering, and cross-folder moves |
| `GET`, `POST` | `/api/folders/sync`, `/api/folders/sync/link`, `/api/folders/sync/off`, `/api/folders/sync/go` | Opt local folders in/out of Etude Sync |

### Card types & schedulers

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/types`, `/api/types/:id` | List all types or inspect one type definition + `assetFiles` |
| `PUT`, `DELETE` | `/api/types/:id` | Create/update (with optional `assets`) or delete a custom type |
| `POST` | `/api/types/:id/reset`, `/api/types-preview` | Reset edited built-in; preview unsaved type definition |
| `GET`, `PUT`, `DELETE` | `/api/types/:id/prefs` | Read, update, or reset per-type card preferences |
| `GET` | `/api/types/:id/usage`, `/api/types/:id/decks`, `/api/types/:id/leftover` | Inspect where a type is used and leftover cards |
| `GET`, `POST` | `/api/type-folders`, `/api/type-folders/rename`, `/api/type-folders/delete`, `/api/types/:id/move` | Organize card types into folders |
| `GET`, `PUT`, `DELETE`, `POST` | `/api/schedulers`, `/api/schedulers/:id`, `/api/schedulers/:id/reset` | Manage custom and built-in schedulers |

### Import/export, media & cleanup

| Method | Path | Purpose |
| --- | --- | --- |
| `POST`, `GET` | `/api/import`, `/api/export` | Import a `pack/1` JSON pack (`?dryRun=1`); export a pack (`?deck=&q=&name=`) |
| `POST` | `/api/anki/import` | Import `.apkg` / `.colpkg` binary (`application/octet-stream`) |
| `POST` | `/api/media`, `/api/media/import` | Upload media bytes (`application/octet-stream`) or import by path |
| `GET`, `POST` | `/api/cleanup`, `/api/cleanup/cards`, `/api/cleanup/media` | Inspect and prune leftover cards and unused media |

### Settings, AI, ChatGPT & themes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `PATCH` | `/api/settings`, `/api/defaults`, `/api/onboarding` | Read/update settings (never returns secret keys) and defaults |
| `POST` | `/api/settings/key` | Save or remove an API key in `$ETUDE_HOME/.env` (`0600`) |
| `POST`, `GET` | `/api/ai/test`, `/api/ai/local/detect` | Test active AI grading setup; probe local Ollama/LM Studio/llama.cpp servers |
| `GET`, `POST` | `/api/ai/consent`, `/api/ai/consent/withdraw` | Inspect, grant, or withdraw per-provider AI consent |
| `GET`, `POST` | `/api/chatgpt/status`, `/api/chatgpt/login`, `/api/chatgpt/cancel`, `/api/chatgpt/logout` | Manage ChatGPT Plus/Pro OAuth session |
| `GET`, `PUT`, `DELETE` | `/api/themes`, `/api/themes/:id`, `/api/theme` | Manage custom themes and active theme selection |

### Courses, plugins, Market & feedback

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST`, `DELETE` | `/api/courses`, `/api/courses/:id`, `/api/courses/import`, `/api/courses/:id/export` | List, inspect, import, export, or delete interactive courses |
| `GET`, `PUT`, `DELETE` | `/api/courses/:id/progress` | Persist or reset course progress state |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/plugins`, `/api/plugins/install`, `/api/plugins/install-bundled`, `/api/plugins/:id` | Install, enable/disable, update permissions, or uninstall plugins |
| `GET` | `/api/plugins/:id/styles` | Return sanitized manifest `ui.style` stylesheets for an installed plugin |
| `GET`, `PUT`, `POST` | `/api/plugins/:id/kv`, `/api/plugins/:id/kv/:key`, `/api/plugins/:id/events` | Per-plugin KV storage and append-only event log |
| `GET`, `POST` | `/api/market`, `/api/market/entry/:kind/:id`, `/api/market/install`, `/api/market/forget`, `/api/market/publish`, `/api/market/coming-soon`, `/api/market/hidden-authors` | Browse, install, publish, and manage Market entries (covers & media served via `/api/market/cover/...` and `/api/market/media/...`) |
| `POST` | `/api/feedback` | Submit bug reports, ideas, or Market deck content/translation reports |
| `GET`, `POST` | `/api/app-build`, `/api/update` | App version/build info and update checks |

### Sync, sharing & account

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/sync/status`, `/api/sync/setup`, `/api/sync/signin`, `/api/sync/verify`, `/api/sync/second-factor`, `/api/sync/unlock`, `/api/sync/protect`, `/api/sync/unprotect`, `/api/sync/password`, `/api/sync/auto`, `/api/sync/now`, `/api/sync/off` | Full Etude Sync setup, vault unlock/password management, and sync execution |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/share`, `/api/share/note/:id`, `/api/share/sync`, `/api/share/auto`, `/api/share/:space/invite`, `/api/share/:space/members/:member`, `/api/share/:space/accept`, `/api/share/:space/decline`, `/api/share/:space/leave`, `/api/share/:space`, `/api/share/presence`, `/api/share/:space/activity` | End-to-end encrypted shared Notebook spaces, presence, and activity |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | `/api/account`, `/api/account/signin`, `/api/account/verify`, `/api/account/second-factor`, `/api/account/signout`, `/api/account/two-factor`, `/api/account/authenticator`, `/api/account/passkeys/*`, `/api/account/devices/*`, `/api/account/email/*`, `/api/account/export`, `/api/account/delete`, `/api/account/billing/*`, `/api/account/ai/*`, `/api/account/market/*`, `/api/account/library/*`, `/api/account/creator/*`, `/api/account/listings/*` | Local proxy to `etude-cloud` for account auth, 2FA/passkeys, devices, Sync billing & credits, and paid Market |

### Realtime WebSocket, view control, Ask agent & sandboxed frames

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` *(WS)* | `/api/ws` | Multiplexed realtime WebSocket carrying view remote commands (`view.sub`), background task updates (`tasks.sub`), and live agent turn streams (`turn.sub`) over one socket per window |
| `PUT`, `GET` | `/api/view/owner`, `/api/view/commands`, `/api/view/state` | Live UI window/pane control backing `etude view` and `notes_view` |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | `/api/agent/models`, `/api/agent/local-progress`, `/api/agent/profiles/*`, `/api/agent/conversations/*`, `/api/agent/conversations/search`, `/api/agent/conversations/:id/messages` *(SSE)*, `/api/agent/conversations/:id/btw`, `/api/agent/conversations/:id/attachments`, `/api/agent/conversations/:id/shown`, `/api/agent/conversations/:id/undo`, `/api/agent/tasks`, `/api/agent/conversations/:id/tasks`, `/api/agent/conversations/:id/tasks/events` *(SSE)*, `/api/agent/turns/:turn/{confirm,look,stop,steer,events}`, `/api/agent/permission`, `/api/agent/controls`, `/api/agent/cwd/check`, `/api/agent/stt/models`, `/api/agent/stt/transcribe`, `/api/agent/tts/models`, `/api/agent/tts/speak` | Ask Etude conversations, search, `/btw` side chats, SSE turn streaming, background tasks (Claude Code & Hermes), local model progress, confirmations, steering, undo, ACP controls, and STT/TTS |
| `GET` | `/frame/:type`, `/frame-home/:name`, `/frame-plugin/:id/{main,view/:view}`, `/frame-course/:id`, `/frame-doc/:id`, `/type-assets/:type/:name`, `/media/*` | Sandboxed HTML frames, card runtime, content-hashed type assets, and collection media |

## The `/embed` flashcard widget & `lotus: 1` protocol

Any external app, chat client, or Notebook portal can embed an interactive, chromeless study session by framing `/embed`:

```html
<iframe
  src="http://127.0.0.1:4610/embed?deck=Algorithms&n=5&title=Quick+drill"
  style="width:100%; border:0; background:transparent"
></iframe>
```

### Query parameters

| Parameter | Description |
| --- | --- |
| `deck` | Deck path to study (e.g. `Algorithms::Graphs`). |
| `q` | Search query scope instead of (or combined with) `deck` (e.g. `tag:exam is:due`). |
| `card` | Numeric card ID to study a single specific card. |
| `n` | Maximum number of cards in the round (default `10`, minimum `1`). |
| `title` | Custom header title displayed above the card. |
| `host` | Pass `host=note` to apply compact Notebook-embed styling (`embed-note` class). |

### `lotus: 1` `postMessage` bridge

`/embed` automatically speaks the `lotus: 1` widget protocol with `window.parent` so the host frame resizes seamlessly and matches its color theme:

- **Embed → Host:**
  - `{ lotus: 1, type: "theme-request" }` — sent on mount to request the host palette.
  - `{ lotus: 1, type: "resize", height: <px> }` — emitted automatically via `ResizeObserver` and `MutationObserver` whenever content height changes.
  - `{ lotus: 1, type: "submit", text: "<session summary>" }` — sent when the learner clicks **Send results** after finishing a round (includes rating tally, missed item IDs, and remaining due counts).
- **Host → Embed:**
  - `{ lotus: 1, type: "resize-request" }` — asks the embed to re-report its current height.
  - `{ lotus: 1, type: "theme", theme: { mode: "light" | "dark", colors: { text, textMuted, border, surface, surfaceRaised }, typography?: { fontSans } } }` — maps host theme tokens directly onto Etude's CSS variables and `color-scheme` so the iframe stays visually seamless and transparent.

## Related docs

- [Security, Privacy & Data Flow](security) — auth, DNS rebinding, CSRF, CSWSH, and CSP details
- [Ask Etude & External Agents (ACP)](ask-and-acp) — `::card{}` and `::cards{}` embeds inside chat
- [MCP Server (etude mcp)](mcp) — driving Etude over stdio without running the HTTP server
