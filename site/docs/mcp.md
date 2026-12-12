---
title: MCP Server (etude mcp)
description: Connect Claude Desktop, Claude Code, Cursor, Codex, and any stdio Model Context Protocol client to your local Etude collection with 19 structured tools, --core 15-tool and --read-only 9-tool profiles, local-folder support, and built-in safety guardrails.
section: AI & Agents
order: 17
schema: howto
last-updated: 2026-12-12
---

`etude mcp` exposes your local Etude collection over **stdio JSON-RPC** using the [Model Context Protocol (MCP)](https://modelcontextprotocol.io). It runs strictly on your own machine with zero cloud relay, and every tool call opens SQLite in WAL mode, executes a single command, and closes cleanly—so the Etude desktop app can stay open side-by-side and receive live merged edits on open pages.

## Prerequisites

Install the `etude` CLI command:
- From the desktop app: **Settings → Desktop app → Install the etude command** (Linux `.deb`/`.rpm` packages add it to `PATH` automatically).
- Or via npm: `npm install -g @zibhelina/etude`.

You can also view ready-to-paste snippets with the resolved binary path under **Settings → Desktop app → Use with an AI agent**.

## Client setup

### Claude Code

```bash
claude mcp add etude -- etude mcp
# Optional: lean 15-tool profile (--core), target a specific collection, or enforce 9-tool read-only access
claude mcp add etude -- etude mcp --core
claude mcp add etude -- etude mcp --db ~/Etude/etude.db --read-only
```

### Codex

```bash
codex mcp add etude -- etude mcp
```

### Claude Desktop, Cursor, Windsurf & generic stdio clients

Add the `etude` entry to your client's MCP configuration (`claude_desktop_config.json`, `.cursor/mcp.json`, or equivalent):

```json
{
  "mcpServers": {
    "etude": {
      "command": "etude",
      "args": ["mcp"]
    }
  }
}
```

To pin a specific database, use the lean `--core` profile, or restrict the agent to read-only inspection:

```json
{
  "mcpServers": {
    "etude": {
      "command": "/usr/local/bin/etude",
      "args": ["mcp", "--db", "/path/to/etude.db", "--read-only"]
    }
  }
}
```

> [!TIP]
> GUI apps like Claude Desktop often do not inherit your shell's `PATH`. If the server fails to start, replace `"etude"` with the full path from `which etude`. You can also select a database via `ETUDE_DB` instead of `--db`, or enable the `--core` profile via `ETUDE_MCP_PROFILE=core`.

## Profiles: Full (19), `--core` (15), and `--read-only` (9)

- **Full (default, 19 tools):** Exposes every specialized tool for Notebook, Morning Desk (`home_summary`), local Calendar (`calendar_read`, `calendar_write`), read-only plugin inspection (`plugins_info`), Widget UI Kit (`widget_ui`), and the CLI gateway (`etude_help`, `etude_run`).
- **`--core` (`ETUDE_MCP_PROFILE=core`, 15 upfront tools):** Trims initial tool-list tokens by listing the 15 everyday tools upfront (`notes_tree`, `notes_search`, `notes_read`, `notes_create`, `notes_append`, `notes_patch`, `notes_canvas`, `notes_edit`, `home_summary`, `calendar_read`, `calendar_write`, `plugins_info`, `widget_ui`, `etude_help`, `etude_run`) and deferring 4 specialized tools (`notes_block`, `notes_kanban`, `notes_organize`, `notes_view`). Those 4 tools remain callable directly and every underlying command (`note block`, `note kanban`, `note move/archive/pin/portal`, `view` including `view sidebar-items`, `view workspace`, and `view home`) stays reachable via `etude_help` + `etude_run`.
- **`--read-only` (9 read-only tools):** Omits all 10 writing tools from `tools/list` and serves only the 9 read-only tools (`notes_tree`, `notes_search`, `notes_read`, `home_summary`, `calendar_read` including `export_ics`, `plugins_info`, `widget_ui`, `etude_help`, and `etude_run`). `etude_run` refuses any command that modifies data or writes files (`--dry-run` and `--help` remain allowed).

## Complete reference of all 19 MCP tools

`etude mcp` registers **19 tools**: 12 specialized Notebook & UI control tools, 1 Morning Desk snapshot tool (`home_summary`), 2 local Calendar tools (`calendar_read`, `calendar_write`), 1 read-only plugin inspection & CSS/layout validator (`plugins_info`), 1 Widget UI Kit guide & spec validator (`widget_ui`), plus `etude_help` and `etude_run` for the entire Etude CLI (home, decks, items, study/warmup, stats, packs, types, themes, courses, and Market).

| Tool | Access | Key parameters | What it does |
| --- | --- | --- | --- |
| `notes_tree` | Read | `under?`, `depth?`, `paths?` | Lists the Notebook tree (including opened local folders) with titles, kinds (`folder/`, `canvas`, `pdf`, `file`, `web`, `kanban`), and 8-character short IDs. |
| `notes_search` | Read | `query` *(req)*, `limit?` | Full-text search across pages, files, canvases, and Kanban boards; title matches rank first with snippets. |
| `notes_read` | Read | `note` *(req)*, `blocks?`, `lines?` | Reads a note as Markdown, file text, Kanban Markdown, canvas JSON, or folder listing. `blocks: true` numbers top-level page blocks (marking non-Markdown blocks such as side-by-side `columns` with `*`); `lines: true` numbers file lines. |
| `notes_create` | Write | `title` *(req)*, `parent?`, `kind?`, `markdown?`, `content?`, `columns?`, `pdf?`, `icon?` | Creates a `page` (supporting tri-state to-dos `- [ ]` / `- [/]` / `- [x]`, sized images `![alt\|320](src)` or `![[img.png\|320]]`, and copying local images into media), `folder`, `file`, `web` (HTML/CSS/JS), `kanban`, `canvas`, or `pdf` note. |
| `notes_append` | Write | `note` *(req)*, `markdown?` \| `json?`, `under?`, `at?`, `top?` | Appends Markdown (including `- [/]` partial to-dos and `![alt\|320](src)` sized images) or editor block JSON (for side-by-side `columns`, toggles, image `align`/width, and rich nodes) to a page, or text to a file, without altering existing blocks. |
| `notes_patch` | Write | `note` *(req)*, `old` *(req)*, `new` *(req)*, `all?`, `force?` | Targeted find-and-replace on a page's Markdown (including toggling `- [ ]` / `- [/]` / `- [x]` to-dos and resizing images via `![alt\|320](src)`) or file text; rewrites only touched blocks and preserves rich formatting where possible. |
| `notes_block` | Write *(deferred in `--core`)* | `note` *(req)*, `n` *(req)*, `action?` (`get`\|`set`\|`move`\|`delete`), `json?`, `markdown?`, `to?`, `count?` | Reads or edits individual top-level editor JSON blocks: side-by-side `columns`, images with `width` and `align` (`left`/`center`/`right`), toggles, callouts, portals, flashcards, and colored text. |
| `notes_canvas` | Write | `canvas` *(req)*, `action?` (`list`\|`add`\|`edit`\|`delete`\|`batch`), `type?`, `element?`, `elements?`, `ops?`, geometry/style props | Inspects or draws on Excalidraw canvases (`rectangle`, `ellipse`, `diamond`, `text`, `arrow`, `line`, `image`, `frame`). Supports bound arrows (`from`/`to`) and atomic multi-op `batch` saves with local aliases (`as`). |
| `notes_kanban` | Write *(deferred in `--core`)* | `board` *(req)*, `action?` (`show`\|`card`\|`add`\|`move`\|`edit`\|`archive`\|`restore`\|`column`), `card?`, `column?`, `at?`, `due?`, `labels?`, `cover?`, `markdown?`, `old?`/`new?`, `append?`, `full?` | Manages Kanban boards, cards, card pages, due dates, labels, covers, WIP limits, done flags, and columns. |
| `notes_edit` | Write | `note` *(req)*, `title?`, `icon?`, `markdown?`, `content?`, `cover?`, `width?`, `font?`, `size?` | Updates note metadata/appearance or replaces a page's entire body / file text. |
| `notes_organize` | Write *(deferred in `--core`)* | `note` *(req)*, `action` *(req: `move`\|`archive`\|`unarchive`\|`delete`\|`pin`\|`unpin`\|`portal`)*, `parent?`, `top?`, `index?`, `page?`, `at?`, `confirm?` | Moves, archives/unarchives, permanently deletes (`confirm: true`), pins/unpins, or embeds a portal to a web file/canvas/board inside a page. |
| `notes_view` | Write *(deferred in `--core`)* | `action` *(req: `show`\|`open`\|`close`\|`close-others`\|`focus`\|`pin`\|`unpin`\|`icon`\|`move`\|`group`\|`group-edit`\|`ungroup`\|`group-close`\|`group-move`\|`resize`\|`zoom`\|`sidebar`\|`sidebar-items`\|`workspace`\|`home`\|`pages`\|`panel`\|`go`)*, plus `note?`, `pane?`, `where?`, `beside?`, `before?`, `side?`, `tabs?`, `group?`, `size?`, `zoom?`, `mode?`, `show?`, `hide?`, `only?`, `reset?`, `preset?`, `go?`, `open?`, `route?` | Inspects and controls the open desktop app via `etude view`: split panes, tabs, tab groups, pins, pane resize (`0.05`–`0.95`), per-pane `zoom` (`in`, `out`, `reset`, or `50%`–`300%` / `1.25`), sidebar mode, `sidebar-items` (customize all 10 desktop sidebar routes including `/start`), `workspace` focus presets (`study`, `agents`, `calendar`, `flashcards`, `notes` + optional `go`), `home` default startup screen (`/start`, `/`, `/notes`, `/agents`, `/agenda` + optional `go`), page tree, Ask panel, and `go` navigation (`home`/`start` → `/start`, `library` → `/`, `notes`, `agents`, `calendar`, `agenda`, etc.). Requires the app running locally. |
| `home_summary` | Read | *(none)* | Returns the Morning Desk daily snapshot: learner `state` (`blank`\|`early`\|`seasoned`\|`caught_up`\|`returning`), today's due/overdue/warm-up counts and decks, Jump Back In recent notes/decks/chats, upcoming 7-day exams/events/tasks, and progress. |
| `calendar_read` | Read | `action?` (`calendars`\|`events`\|`get`\|`agenda`\|`export_ics`), `start?`, `end?`, `calendar?`, `calendars?`, `include_cancelled?`, `query?`, `id?`, `past?`, `forecast?` | Reads local calendars (`calendars`), expanded recurring/single occurrences (`events` with optional `calendar`/`calendars` filter, `include_cancelled`, text `query`, and daily FSRS due-card `forecast`), raw events (`get`), exam/Kanban `agenda`, and raw RFC 5545 `.ics` export (`export_ics`, allowed in `--read-only`). |
| `calendar_write` | Write | `action` *(req: `add_event`\|`update_event`\|`remove_event`\|`create_calendar`\|`edit_calendar`\|`delete_calendar`\|`import_ics`)*, `id?`, `calendar?`, `name?`, `title?`, `start?`, `end?`, `all_day?`, `timezone?`, `rrule?`, `scope?` (`this`\|`following`\|`all`), `occurrence?`, `location?`, `url?`, `description?`, `color?`, `visible?`, `default?`, `order?`, `reminders?`, `status?`, `linked_note?`, `linked_deck?`, `ics?`, `confirm?` | Creates, edits, deletes, or imports local calendars and events (RFC 5545 `rrule` with IANA `timezone`, recurring edit `scope`, `default` and `order` calendar flags, linked notes/decks, and idempotent `import_ics` from raw RFC 5545 text via `ics`). External URL subscriptions/sync stay user-only. |
| `plugins_info` | Read | `action?` (`list`\|`show`\|`validate_ui`), `id?`, `css?`, `layout?` | Read-only plugin inspection and UI customization validator: `list` installed and bundled starter plugins (including Interface Studio), `show` a plugin's manifest/permissions/styles/layout/screens, or `validate_ui` to test inline `ui.style` CSS and `ui.layout` JSON without touching disk or mutating plugins. |
| `widget_ui` | Read | `section?` (`all`\|`specs`\|`tokens`\|`components`\|`examples`), `validate?` | Returns Etude's built-in Widget UI Kit reference for declarative JSON specs (`kind: tree \| graph \| plane \| trace \| plot \| surface3d \| equation \| manim`), frameless `.ew-*` HTML classes, and `--ew-*` tokens; pass `validate` with a JSON spec object to validate it before emitting a ```` ```widget ```` fence. |
| `etude_help` | Read | `query?` | Searches the CLI command registry (`src/cli/registry.ts`) or returns the Widget UI Kit when called with `query: "widget"`. Lists command groups when empty, or matching commands with arguments, flags, and examples. |
| `etude_run` | Read/Write | `argv` *(req)*, `stdin?` | Runs any allowed Etude CLI command (omitting the leading `"etude"`) and returns its JSON output. Respects `--read-only`. |

### Addressing notes and local folders (`fs:`)

Every note tool accepts a note by **full ID**, **first 8 characters of its ID**, **exact title**, **hierarchical path** (`Fall 2026/Algorithms/Week 1`), or a **local-folder reference** (`fs:<folder-id>/<relative-path>` or a disk path inside an already-opened local folder). Local `.md` files, `.excalidraw` canvases, and `.etude` pages opened via Notebook folders work seamlessly with `notes_read`, `notes_patch`, `notes_append`, `notes_canvas`, and `notes_view`.

## Safety & denied commands

To prevent prompt injection or runaway agents from compromising credentials, running arbitrary programs, or exposing private data, `etude mcp` enforces two layers of protection:

1. **Pinned database:** Passing `--db` inside `etude_run` is always rejected—an MCP server operates strictly on the single collection it was launched with.
2. **Hard deny-list:** The following commands and settings are always refused over MCP:
   - **Process & database administration:** `serve`, `update`, `mcp`, `agent` (all subcommands), `db restore`, `media prune`.
   - **Credentials & AI secrets:** `settings key set`, `settings key unset`, `settings chatgpt login`, `settings chatgpt logout`, `settings chatgpt import`, `settings consent agree`, `settings consent withdraw`, and setting/unsetting `ai`, `ai.agents`, `agentProfiles`, `agentProfile`, `minimi`, or `aiConsent` (only safe study, appearance, and model keys in `AGENT_SETTINGS` may be changed).
   - **Agent profile & permission writes:** `agents add`, `agents edit`, `agents duplicate`, `agents remove`, `agents default`, `agents permission`.
   - **Local disk & privacy boundaries:** `folder open`, `folder close`, `folder edit`, `folder sync` writes (only `folder sync list` is allowed), `activity on`, `activity off`, `activity keep`, `activity clear`.
   - **External calendar network fetches:** `calendar subscribe`, `calendar sync` (local calendar reads, edits, and raw-text `import_ics` remain allowed).
   - **Plugins:** `plugin new`, `plugin install`, `plugin enable`, `plugin disable`, `plugin permissions`, `plugin uninstall`, plus `market install --kind plugin` (`plugins_info`, `plugin list`, `plugin show`, `plugin check`, and `plugin validate-ui` stay available read-only).
   - **Sync, sharing & account writes:** `sync setup`, `sync signin`, `sync verify`, `sync second-factor`, `sync unlock`, `sync protect`, `sync unprotect`, `sync password`, `sync off` (`sync status` and `sync now` remain allowed); all `share` mutations (`create`, `invite`, `role`, `remove`, `accept`, `decline`, `leave`, `stop`); all `account` writes (only read-only views like `account status`, `library`, `market`, `listings`, `sales`, `devices`, `passkeys`, `creator` are allowed).
   - **Market publishing & social actions:** `market publish`, `market install --file`, `--url` catalog overrides on any `market` command, and social writes (`market vote`, `market comment`, `market comment-edit`, `market comment-delete`, `market report`, `market block`, `market unblock`).

## Best practices for AI agents

- **Discover first:** Call `home_summary` for today's study snapshot, `notes_tree` or `notes_search` before reading notes, `widget_ui` before authoring ```` ```widget ```` blocks, and `etude_help` before guessing CLI flags for `etude_run`.
- **Prefer surgical edits:** Use `notes_patch` and `notes_append` instead of `notes_edit` (`markdown`) so callouts, side-by-side columns, portals, and embedded flashcards on the rest of the page stay untouched. Read with `blocks: true` before using `notes_block`.
- **Use packs for bulk flashcards:** When creating more than a few cards, build a single [JSON pack](packs), validate with `etude_run(["pack", "import", "-", "--dry-run"], stdin=...)`, and import atomically rather than issuing dozens of individual `item add` calls.
- **Dry-run destructive commands:** Commands that delete or overwrite data require `--yes`; always preview with `--dry-run` first and confirm with the user.
- **Pass long content via `stdin`:** When calling `etude_run`, pass large JSON or Markdown payloads via the `stdin` parameter with `-` instead of stuffing them into CLI arguments, and write flags as `--name=value` so values starting with `-` (such as Markdown lists) are never parsed as flags.

## Related docs

- [Ask Etude & External Agents (ACP)](ask-and-acp) — running external agents inside Etude's Ask panel
- [Plugins](plugins) — safe CSS/layout customization and `plugins_info` validation
- [JSON Packs Format](packs) — authoring validated study packs programmatically
- [Security, Privacy & Data Flow](security) — full `agent-guard.ts` security model
