# Etude for AI agents (MCP)

`etude mcp` makes your collection available to any AI agent that speaks the [Model Context Protocol](https://modelcontextprotocol.io): Claude Code, Codex, Claude Desktop, Cursor, Windsurf, Zed, VS Code and others. The agent can find, read, write and edit your notes (pages, files, web files, canvases, kanban boards, databases), organize them, and use everything else in Etude through the CLI.

It runs on your computer and talks to the agent over stdio. Nothing goes anywhere else, and each tool call opens the collection, does one thing and closes it, so the app can stay open: a page you have open takes the change live, merged with what you're typing.

## Set it up

You need the `etude` command: the desktop app installs it (Settings → Desktop app → Install the etude command; the Linux packages put it on the PATH), or `npm install -g @zibhelina/etude`. Settings → Desktop app → Use with an AI agent shows the lines below with the right path filled in.

**Claude Code**

```sh
claude mcp add etude -- etude mcp
```

**Codex**

```sh
codex mcp add etude -- etude mcp
```

**Claude Desktop, Cursor, Windsurf and others** take a JSON entry in their MCP settings (`claude_desktop_config.json`, `.cursor/mcp.json`, …):

```json
{
  "mcpServers": {
    "etude": { "command": "etude", "args": ["mcp"] }
  }
}
```

Some apps don't see your shell's PATH: use the full path (`which etude`, or the one Settings shows).

Options, added after `mcp`:

- `--db <file>` or the `ETUDE_DB` environment variable: another collection (by default the one the app uses).
- `--core` or `ETUDE_MCP_PROFILE=core`: lists the 16 everyday tools upfront (`notes_tree`, `notes_search`, `notes_read`, `notes_create`, `notes_append`, `notes_patch`, `notes_canvas`, `notes_edit`, `home_summary`, `calendar_read`, `calendar_write`, `plugins_info`, `widget_ui`, `etudim`, `etude_help`, `etude_run`) to keep the tool schema compact; the 5 deferred tools (`notes_block`, `notes_kanban`, `notes_database`, `notes_organize`, `notes_view`) remain callable directly by name or through `etude_help` + `etude_run`.
- `--read-only`: exposes only the 11 read-only tools (`notes_tree`, `notes_database` for reads and queries, `notes_search`, `notes_read`, `home_summary`, `calendar_read`, `plugins_info`, `widget_ui`, `etudim` with `save_note` refused, `etude_help`, and `etude_run` restricted to read-only commands, `--help`, and `--dry-run`; `calendar_read`'s `export_ics` stays available as long as it does not write to disk).
- `--slim` or `ETUDE_MCP_PROFILE=slim`: lists only `etude_help` and `etude_run`. Like `--core`, this changes discovery, not permissions: unlisted tools can still be called by name. Combine with `--read-only` to restrict writes. Explicit profile flags override the environment; `--slim` wins if both flags are given.

## The tools

Etude exposes **21** MCP tools by default (**16** listed upfront with `--core`, **11** with `--read-only`):

| Tool | What it does |
| --- | --- |
| `notes_tree` | The tree of notes: title, kind and short id of each (or full paths with `paths: true`). |
| `notes_search` | Notes whose title or text has every word. |
| `notes_read` | A page as Markdown (or numbered blocks with `blocks: true`), a file's text (or numbered lines with `lines: true`), a canvas's elements, a kanban board, a database, or a folder's contents. |
| `notes_create` | Create a page (Markdown body including tri-state to-dos `- [ ]` / `- [/]` / `- [x]`, sized images `![alt|320](src)` / `![[img.png|320]]`, and local pictures copied in), folder, file, web file, kanban board, database, canvas or PDF note. |
| `notes_append` | Add to a page (at the end, top, under a heading, or before a block) using Markdown (including `- [/]` partial to-dos and sized images `![alt|320](src)`) or block JSON (for side-by-side `columns`, toggles, image `align`/`width`, and other rich nodes), or add text to a file without touching the rest. |
| `notes_patch` | Find-and-replace on a page's Markdown (including updating tri-state to-dos `- [ ]` → `- [/]` → `- [x]` and image widths `![alt|320](src)`) or a file's text. Only what it touches changes. |
| `notes_block` | One block of a page as the editor's JSON: `get`, `set`, `move`, `delete`. For side-by-side `columns`, toggles, callouts, images with `width` and `align` (`left`\|`center`\|`right`), colours, portals, and flashcards. Deferred under `--core`. |
| `notes_canvas` | List, add, edit, delete, or atomically `batch` canvas elements (in the collection or an open local folder via `fs:` id/path): shapes with labels, text, arrows between shapes, lines, pictures, frames, and `as` aliases inside `batch` ops. |
| `notes_database` | [Read or edit a database](databases.md): inspect (`show`, `schema`, `row-show`), run queries (`query`), manage rows, properties (including soft-delete `prop-restore`/`prop-purge`), all 9 views, templates and local automations (`automation-add`/`edit`/`rm`), run button actions (`button-run`), verify pages (`verify-row`), toggle sub-items and dependencies (`subitems-enable`/`disable`, `dependencies-enable`/`disable`), import CSV or lossless JSON (`import-csv`, `import-json`) and export CSV (full or per-`view`), Markdown or JSON (`export`). Deferred under `--core`. |
| `notes_kanban` | Work a board: see it, read a card, add, move, edit (due, labels, cover, its page in part or whole), archive and restore cards; add, rename, colour, limit, move and remove columns. Deferred under `--core`. |
| `notes_edit` | Title, icon, cover, width, font and text size, or a whole new body. |
| `notes_organize` | Move, archive, unarchive, delete (with `confirm: true`), pin, unpin, and open portals. Deferred under `--core`. |
| `notes_view` | Inspect and control the open app window: `show` screen, panes, tabs, tab groups, sidebar mode, hidden sidebar items, workspace preset and default home; `open`, `close`, `close-others`, `focus`, `pin`/`unpin`, `icon`, `move`, `group`/`group-edit`/`ungroup`/`group-close`/`group-move`, `resize`, and per-pane `zoom` (`in`, `out`, `reset`, or `50%`–`300%`); `sidebar` (`open`\|`rail`\|`none`), `sidebar-items` across all 6 desktop sidebar items including `/start` and Etudex (`/agents`), `workspace` focus presets (`study`, `agents` (Etudex), `calendar`, `flashcards`, `notes`, with optional `go`), default startup `home` (`home`/`start` → `/start`, `library` → `/`, `notes` → `/notes`, `etudex`/`agents` → `/agents`, `agenda`/`calendar` → `/agenda`, with optional `go`), `pages`, `panel`, and `go` to another screen (`home`/`start` → `/start`, `library` → `/`, `notes`, `etudex`/`agents`, `calendar`, `agenda`, `study`, `browse`, `stats`, `types`, `market`, `settings`, or any path). Needs the app open on the same computer; goes through `etude view`. Deferred under `--core`. |
| `home_summary` | Read-only Morning Desk daily snapshot: learner `state` (`blank`\|`early`\|`seasoned`\|`caught_up`\|`returning`), today's due/overdue/warmup counts and decks, Jump Back In recent notes/decks/chats, upcoming 7-day exams/events/tasks, and progress. |
| `calendar_read` | Read-only access to `calendars`, expanded recurring and single `events` (`start`, `end`, `calendar` or `calendars` array, `include_cancelled`, `query`, optional FSRS `forecast`), a raw event by `id` (`get`), the exam/task `agenda` (with optional `past`), and RFC 5545 `export_ics` (safe under `--read-only`). |
| `calendar_write` | Add, update or remove local calendar events (with `timezone`, `rrule`, `scope: this\|following\|all`, and `occurrence` for recurring series), create, edit or delete local calendars (`default`, `order`, `visible`, `confirm: true` for delete), and idempotently import raw RFC 5545 `.ics` text. |
| `plugins_info` | Read-only plugin inspection and UI customization validator (stays available under `--read-only`). `list` installed and bundled plugins (including Interface Studio), `show` one plugin's manifest/permissions/styles/layout/screens, or `validate_ui` to run Etude's safe CSS sanitizer (`ui.style`) and layout validator (`ui.layout`) with zero disk access. |
| `widget_ui` | Read-only built-in Widget UI Kit reference and validator (stays available under `--read-only`). Returns schemas, `--ew-*` design tokens, `.ew-*` frameless HTML kit classes, and examples (`section: all\|specs\|tokens\|components\|examples`), or validates a declarative JSON widget spec (`kind: tree\|graph\|plane\|trace\|plot\|surface3d\|equation\|manim`) via `validate`. |
| `etudim` | Built-in Etudim visual engine (Manim-TS WebGL2 + declarative widgets + frameless `.ew-*` HTML; stays available under `--read-only` except `save_note`). `guide` (`all\|specs\|tokens\|components\|examples\|scene`), `validate` (returns `{ ok, kind, engine, errors }`), and `render` (compiles declarative `spec` or custom JS `script` into compact `etude-hosted` or offline `standalone` HTML, optionally saving directly to the Notebook as a web file via `save_note: { title, parent? }`). |
| `etude_help` | Look up any Etude CLI command group or command, or pass `query: "widget"` for the built-in Widget UI Kit. |
| `etude_run` | Run any permitted Etude CLI command (home, decks, cards, practice/warmup, stats, themes…) and get its JSON. |

Notes can be named by id, the first 8 characters of the id, exact title, path (`Fall 2026/Algorithms/Week 1`), or a local-folder `fs:` id or path inside an open folder.

## Running commands

Pass `etude_run` either `{"argv":["deck","list"]}` or a `batch` of 1–8 steps. Each step takes CLI words, not a shell command. Use `-` for inline input and supply that step's `stdin`. For example, to create a note and check the result in one call:

```json
{"batch":[{"argv":["note","new","Lab","--md=-"],"stdin":"Measure twice."},{"argv":["note","read","Lab"]}]}
```

The server validates the entire batch shape before running anything. It checks permissions, flags and confirmation separately for each command, in order. Each step sees previous writes. The response is `{"results":[{"ok":true,"result":...}, ...]}` in request order. On failure, the final entry is `{"ok":false,"error":"..."}` and the tool sets `isError`. Later steps are skipped; earlier writes are not rolled back. Inspect the results before retrying. Do not batch a preview with its confirmation. To use a returned ID, send a second call; there is no interpolation.

To preview a [Notion Markdown & CSV export](databases.md), call `etude_run` with `argv` set to `["note","import-notion","-","--dry-run"]` and the base64-encoded ZIP in `stdin`. Omit `--dry-run` to import and optionally add `--parent` followed by a collection note ID. MCP accepts inline bytes only for this command. For large workspaces, use the Notebook import dialog or pass the ZIP path to the CLI.

After initialization with MCP 2025-06-18 or newer, JSON results also appear in `structuredContent`: objects directly, arrays and primitives under `result`. The first text block keeps the original shape for existing clients. Plain text such as help and Markdown stays text-only; batch results include such text as strings. Earlier protocol versions receive only text and `isError`.

## Prompts and resources

`etude mcp` also exposes optional MCP **prompts** and **resources**:

- **Prompt `etude-tutor`** (`prompts/list`, `prompts/get` with optional `topic`, `level`, `deck` arguments): activates Etude's first-principles, visual-first tutoring playbook using Etudim widgets, inline active checks, Notebook notes, and spaced-repetition decks.
- **Resources** (`resources/list`, `resources/read`, `text/markdown`):
  - `etude://skills/etude-tutor` — bundled `etude-tutor` skill
  - `etude://skills/etude` — bundled `etude` skill
  - `etude://etudim/guide` — full Etudim visual engine reference

## Security boundaries

Over MCP, `--db` can't point a call at another collection, and the following user-only commands and settings are blocked or refused: `serve`, `update`, `mcp`, `agent` (including `agent cwd`), `db restore`, `media prune`, `settings chatgpt login/logout/import`, `settings key set/unset`, `settings consent agree/withdraw`, `agents add/edit/duplicate/remove/default/permission`, `folder open/close/edit` and `folder sync` writes (only `folder sync list` is allowed), `activity on/off/keep/clear`, `share` writes, `sync` setup/credentials/password commands (`sync status` and `sync now` stay allowed), external calendar feed fetches (`calendar subscribe`, `calendar sync`), `account` write commands (read-only views stay allowed), `market publish`, `market` social writes (`vote`, `comment`, `comment-edit`, `comment-delete`, `report`, `block`, `unblock`), `market install --kind plugin`, `market install --file`, `market ... --url`, `skill install`, disk writes via `etudim render --out`, and mutating plugin commands (`plugin install`, `enable`, `disable`, `permissions`, `uninstall`, `new`). `settings set`/`unset` is limited to safe study, appearance, and model-name preferences (never `ai.agents`, agent profiles, `aiConsent`, provider URLs, API key names, Market URLs, or raw theme arrays). Users manage plugin installation and permissions directly in **Settings → Plugins** or the CLI (emergency Safe Mode shortcut: `Ctrl+Shift+Alt+0` or `?safe-ui=1`).

## Without MCP

Every tool is a CLI command, so an agent with a terminal can do the same: `etude note tree`, `etude note read`, `etude note patch`, `etude note append`, `etude note block`, `etude note canvas …`, `etude etudim guide|validate|render`, `etude skill list|show`. [skill/SKILL.md](../skill/SKILL.md) and [skill/etude-tutor/SKILL.md](../skill/etude-tutor/SKILL.md) can also be installed directly into local agent skill folders with `etude skill install etude-tutor --target claude` (or `codex`, `hermes`, `antigravity`, `agents`, or a custom path), and [skill/references/notes.md](../skill/references/notes.md) explains notes in detail, including the JSON shape of every kind of block.
