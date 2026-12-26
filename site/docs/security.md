---
title: Security, Privacy & Data Flow
description: Complete security architecture of Etude—every outbound network call, local credential permissions, iframe and QuickJS sandboxing, plugin CSS sanitization and Safe Mode, local HTTP, WebSocket and terminal protections, Ask/MCP agent guardrails, E2E Sync cryptography, and vulnerability reporting.
section: Reference
order: 23
schema: article
last-updated: 2026-12-23
---

Etude stores your collection in a local SQLite database and works offline. AI grading, cloud Sync and shared spaces stay off until you enable them. **Anonymous error reports and usage stats are on by default** on desktop, web and mobile. You can turn either off in **Settings → Privacy** from your first launch. Etude saves your choice and marks pending data for that option as revoked in the same transaction. It then removes that data from the local queue. Turning off usage stats also clears the random install ID and the salt used to hash private deck names. If the queue file cannot be updated, your choice still takes effect. Etude retries cleanup the next time it accesses the queue and excludes revoked data from future batches, even if you turn the option back on.

Untrusted card types, plugins, courses, and AI agents are isolated behind sandboxed iframes, a WebAssembly QuickJS runtime, and strict command guardrails.

## Complete network data-flow matrix

Every outbound network request Etude can make—and its default state:

| Feature | Default | Destination | What leaves your device |
| --- | --- | --- | --- |
| **Core study, Notebook, deterministic grading** | Active | None (100% local) | Nothing. Math, numeric, code (JS), cloze, MCQ, match, order, and occlusion grade locally. |
| **Local AI (Ollama / LM Studio / llama.cpp / vLLM)** | Off | `127.0.0.1` / `localhost` | Nothing leaves your machine. |
| **BYOK Direct AI (Anthropic, OpenAI, Google Gemini, Groq, DeepSeek, xAI, TrustedRouter) & OpenRouter** | Off | Selected provider's HTTPS API | For grading: only that card's prepared fields, instruction cascade, and answer (plus drawing image if applicable; never `generator` or other cards). For Ask: chat messages and tool outputs you authorize. |
| **ChatGPT Plus/Pro OAuth** | Off | `auth.openai.com`, `api.openai.com/v1/{models,responses}` | Same per-card grading context or Ask chat messages, authenticated via PKCE OAuth tokens. |
| **Etude AI (hosted credits)** | Off | `sync.etude.study/v1/ai/*` → OpenRouter | Same per-card grading context or Ask messages, proxied to meter credits (cards and answers are not stored by Etude). |
| **Voice STT / TTS in Ask** | Off | Local STT, direct STT, or OpenRouter audio endpoints | Only audio recorded for dictation or reply text you click **Read aloud** on; mobile non-local endpoints require explicit per-provider `aiConsent`. |
| **External `.ics` calendar subscriptions** | Off (desktop/CLI user-only) | User-supplied HTTPS `.ics` feed URL | Read-only GET fetch of the calendar URL only when you run `etude calendar subscribe` / `calendar sync` or click sync in Calendar (Ask Etude and `etude mcp` are blocked from fetching external URLs). |
| **Etude Sync (cloud)** | Off | `sync.etude.study` (or `$ETUDE_CLOUD_URL`) | AES-256-GCM ciphertext of events, snapshots, and blobs. With a Sync password (`mode: "password"`), zero-knowledge; server sees only email, storage size, and sync timing. |
| **Shared Notebook spaces** | Off | `sync.etude.study` (or `$ETUDE_CLOUD_URL`) | Per-device ECDH P-256 public keys and AES-256-GCM encrypted space events, media, and ephemeral presence payloads. |
| **Etude Market** | On demand (when you open Market) | `raw.githubusercontent.com/Zibhelina/etude-market` + `sync.etude.study` (official stats/paid index) | Read-only catalog fetches; anonymous install ping on free installs; signed-in votes/comments/purchases only when you act. |
| **Anonymous error reports and usage stats** | On by default on desktop, web and mobile. Opt out separately in Settings → Privacy. | `sync.etude.study`, even with self-hosted Sync | Error reports include scrubbed messages and stacks, app version and system details. Usage stats include daily counts and events such as screens visited and study progress under random local install and session IDs. |
| **Feedback** | On demand (when you send it from the app or run `etude feedback send`) | `sync.etude.study` | Your message, and the version and system details listed before you send it. Ask Etude and `etude mcp` can't send it. |
| **External media embeds in Notes** | On demand (when embedded in a note) | `youtube-nocookie.com`, `player.vimeo.com` | Only when you explicitly embed a YouTube or Vimeo video in a Notebook page (`frame-src` blocks all other third-party hosts). |

## Local files & credential storage

All collection data resides in your SQLite database (`etude.db`, WAL mode) and adjacent `media/` folder. Sensitive credentials are stored strictly outside SQLite and never sync across devices:

- **`$ETUDE_HOME/.env` (`0600`):** Stores BYOK API keys written via Settings or `etude settings key set`. Never returned by `/api/settings` or `etude settings get` (only boolean `keyStatus` is reported).
- **`$ETUDE_HOME/chatgpt.json` (`0600`, atomic write) & `chatgpt-host-id`:** Stores ChatGPT OAuth access, rotated refresh, and ID tokens (or iOS Keychain / Android Keystore on mobile). Tokens never enter the browser page.
- **`$ETUDE_HOME/account.json` (`0600`):** Stores your revocable Etude account device token; the web UI accesses account features exclusively via `/api/account/*` on the local server.
- **`$ETUDE_HOME/sync/` (dir `0700`, files `0600`):** Stores per-collection Sync device tokens and the unwrapped 256-bit vault key (OPFS-backed worker store in browser builds). Neither your Sync password nor your recovery key is ever written to disk.
- **`$ETUDE_HOME/share/<account-id>.json` (`0600`):** Stores your device's ECDH P-256 private key and unwrapped shared-space keys.

## Sandboxing: iframes & QuickJS

Because packs, Market entries, plugins, and courses can contain third-party HTML, CSS, and JavaScript, Etude treats all of them as **untrusted code**:

- **Card & Deck Home iframes:** Rendered in `<iframe sandbox="allow-scripts">` with an opaque origin (no `allow-same-origin`), so card JavaScript cannot read the host DOM, cookies, storage, or `/api/*`. Communication is strictly a fixed `postMessage` schema. `frameCsp` sets `default-src 'none'`, `frame-src 'none'`, `form-action 'none'`, and restricts `connect-src`, `img-src`, and `media-src` to Etude's own origin (`data:`/`blob:`) so a Market card type cannot exfiltrate answers to an external host. Private fields (`back`, `reference`, `answers`, `rubric`) are withheld from the frame until after submission.
- **Plugin iframes, `ui.style` CSS sanitizer & Safe Mode:** Controller (`main.js`), UI views, and full-screen `ui.screen` views run in `<iframe sandbox="allow-scripts">` with host-enforced `pluginCsp`: `default-src 'none'`, `connect-src 'none'` unless the user explicitly granted `net:<host>`, and static rejection of remote `<script src>`, dynamic remote `import()`, `importScripts()`, and remote `<link href>`. All `ui.style` stylesheets pass through Etude's pure CSS sanitizer (`src/core/plugin-css.ts`, 128 KiB limit), which strips `</style>` breakouts, `@import`/`@charset`/`@namespace`, `expression()`/`behavior:`, all non-hash `url(...)` values (preventing remote loads and CSS attribute-selector exfiltration beacons), and selectors targeting `[data-plugin-safe-mode]`. Emergency **Safe Mode** (`Ctrl+Shift+Alt+0` or `?safe-ui=1`) immediately suspends all plugin styles, layouts, and custom home redirects. Updates requesting new permissions automatically pause the plugin until approved.
- **Course iframes:** Run in `<iframe sandbox="allow-scripts allow-pointer-lock">` (pointer lock lets a 3D lesson capture the mouse; Esc releases it) with `connect-src 'none'`, `frame-src 'none'`, and a `postMessage` progress/theme bridge (`window.etudeCourse`).
- **Notebook HTML embeds (`/frame-doc/:id`):** Run in `<iframe sandbox="allow-scripts allow-pointer-lock">` with an opaque origin, so they can't read the app's page or storage. They may load scripts, images and data over HTTPS; `frame-src`, `object-src` and `form-action` are `'none'`.
- **Media and Market files:** `/media/*` and the web app's files are served only from inside their folders, after symlinks are resolved. Market covers and clips carry `default-src 'none'; sandbox`, so one opened on its own can't run as a page.
- **QuickJS WebAssembly sandbox:** All card `prepare.js`, `grade.js`, `demo.js`, item `generator`, and custom `schedule.js` scripts execute inside QuickJS WebAssembly—never in Node.js—with **64 MB memory**, **256 KiB stack**, **500 ms timeout** (`1,000 ms` for grading), no filesystem, no network, no timers, and JSON-only inputs/outputs.

## Local HTTP server & serverless CSP protections

- **Network boundary:** `etude serve` binds to `127.0.0.1` by default and refuses to listen on any non-loopback address unless `--token` (`ETUDE_TOKEN`) is configured.
- **DNS rebinding guard:** Requests carrying an unrecognized `Host` header (anything other than `localhost`, `*.localhost`, `127.x.x.x`, `[::1]`, `*.ts.net`, or `--allow-host`) receive `421`.
- **Cross-site write & WebSocket protection:** Mutating `/api/*` requests require `Content-Type: application/json` (except explicit binary upload routes) and reject `Origin: null` or foreign non-loopback `Origin` headers with `403`. The multiplexed `/api/ws` WebSocket endpoint enforces the same Host, Origin (blocking cross-site WebSocket hijacking), and bearer-token checks.
- **Phone app origins:** The iOS and Android apps can use your computer as the host for Ask and its folders. Their origins (`capacitor://localhost`, `https://localhost`) reach only `/api/agent/*`, `/api/folders*`, the notes of an open folder, note creation and the note lists, plus `/api/ws`. Writes anywhere else are refused with `403`.
- **Request limits:** A JSON request body over 64 MiB (512 MiB for imports) is refused with `413` while it's still being read.
- **App Content-Security-Policy & Referrer-Policy:** The local server sends `APP_CSP` (`script-src 'self'`, `connect-src 'self'`, `object-src 'none'`) and `Referrer-Policy: no-referrer` on every response (stripping `?token=` from URLs immediately). Serverless builds (`etude.study/app` and mobile WebViews) enforce an equivalent CSP using per-load script nonces.
- **TLS behind a reverse proxy:** Etude speaks plain HTTP. Always terminate TLS in front of any non-local deployment; Etude honors `X-Forwarded-Proto` and `X-Forwarded-Host`.

## Terminal

The Terminal tab in Etudex and `etude terminal` start real shells on the computer running `etude serve`, with your account's full access. They are not sandboxed, so who can reach them is limited:

- **Loopback only:** `/api/terminal/*` answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]` from the same origin (or from the desktop app with its token). A request carrying forwarding headers gets `403` unless you set `ETUDE_ALLOW_PROXIED_TERMINAL=1`. Set it only behind a private proxy that overwrites those headers. The browser and phone builds have no terminal.
- **User only:** Ask Etude and `etude mcp` can't list, open or close a terminal, whatever their permission level.
- **Lifetime:** On macOS and Linux, `src/server/terminal-pty.py` runs each shell in its own session and stops the shell and its jobs when the terminal closes. A job running as another user, such as one started with `sudo`, can outlive it. `ETUDE_TOKEN` is removed from the shell's environment. Etude keeps up to 12 terminals and the last 128 KiB of each one's output, in memory only.

## Ask Etude & MCP agent guardrails

`src/core/agent-guard.ts` enforces deterministic server-side checks before any command from Ask Etude or `etude mcp` executes:

- **Permission levels & `--yes`:** Destructive commands require confirmation (dry-run preview + Allow/Deny in UI, or explicit `--yes` in CLI). `etude mcp --read-only` strips all write tools and blocks writing CLI commands.
- **Immutable security boundaries:** Neither Ask Etude nor `etude mcp` can modify `ai.agents`, agent profiles (`etude agents add/edit/remove/default/permission`), AI provider consent, plugin installation/permissions (`plugins_info` and `plugin list`/`show`/`check`/`validate-ui` stay read-only), external calendar subscriptions (`calendar subscribe`, `calendar sync`), Sync credentials/setup, shared space membership, mounted local folders, Activity privacy settings, `settings key`, `settings chatgpt`, `db restore`, `market publish`, `feedback send`, `telemetry internal`, `telemetry reset-id`, terminals, `--db`, or `--url` Market overrides.
- **Attachment-scoped file access:** Model-backed Ask chats can only read files explicitly attached to that conversation (verified via `realpathSync` containment) and cannot write files to arbitrary disk paths. `etude mcp` also refuses commands that would write a file on disk (`db backup`, `--out`, `type new` and the like) and pictures given as a local path. Without an output path, exports come back as text.

## End-to-end encryption summary

- **Etude Sync (`mode: "password"`):** Random 256-bit vault key; Argon2id (64 MiB, 3 passes, 1 lane) password wrapping; checksummed 240-bit recovery key; HKDF subkeys; AES-256-GCM encryption for events, snapshots, and SHA-256 content-addressed ciphertext blobs with bound AAD. See [Etude Sync & End-to-End Encryption](sync).
- **Shared Spaces:** Per-device ECDH P-256 identity keys, per-epoch 256-bit space keys wrapped per device with ECIES (P-256 ECDH + HKDF + AES-256-GCM), automatic key rotation on member removal, and encrypted note events, media, and presence. See [Sharing Notes & Decks](sharing).

## Reporting a vulnerability

Please report sandbox escapes, authentication bypasses, privilege escalations in Ask/MCP guardrails, or cryptographic issues privately through a [GitHub Private Security Advisory](https://github.com/Zibhelina/etude/security/advisories/new) rather than a public issue. Include your Etude version, how the server or app was launched, and minimal reproduction steps or a minimal pack.

## Related docs

- [Etude Sync & End-to-End Encryption](sync) — vault encryption, recovery keys, and 2FA/passkeys
- [AI Grading, Providers & Privacy](ai-grading) — per-provider data flow, `.env` keys, and consent
- [Local HTTP API & Embeds](http-api) — server flags, auth, and route surface
- [MCP Server (etude mcp)](mcp) — complete MCP deny-list and read-only mode
