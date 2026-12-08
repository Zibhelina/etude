---
title: MCP Server (etude mcp)
description: Connect Claude Desktop, Claude Code, Cursor, Codex, and any stdio Model Context Protocol client to your local Etude collection with 14 structured tools, read-only mode, local-folder support, and built-in safety guardrails.
section: AI & Agents
order: 17
schema: howto
last-updated: 2026-12-08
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
# Optional: target a specific collection or enforce read-only access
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

To pin a specific database or restrict the agent to read-only inspection:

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
> GUI apps like Claude Desktop often do not inherit your shell's `PATH`. If the server fails to start, replace `"etude"` with the full path from `which etude`. You can also select a database via the `ETUDE_DB` environment variable instead of `--db`.

## Complete reference of all 14 MCP tools

`etude mcp` registers **14 tools**: 12 specialized Notebook & workspace tools plus `etude_help` and `etude_run` for the entire Etude CLI (decks, items, study, stats, packs, types, themes, courses, and Market). When started with `--read-only`, write tools are omitted from `tools/list` and `etude_run` refuses any command that modifies data or writes files (dry runs and `--help` remain allowed).

| Tool | Access | Key parameters | What it does |
| --- | --- | --- | --- |
| `notes_tree` | Read | `under?`, `depth?`, `paths?` | Lists the Notebook tree (including opened local folders) with titles, kinds (`folder/`, `canvas`, `pdf`, `file`, `web`, `kanban`), and 8-character short IDs. |
| `notes_search` | Read | `query` *(req)*, `limit?` | Full-text search across pages, files, canvases, and Kanban boards; title matches rank first with snippets. |
| `notes_read` | Read | `note` *(req)*, `blocks?`, `lines?` | Reads a note as Markdown, file text, Kanban Markdown, canvas JSON, or folder listing. `blocks: true` numbers top-level page blocks (marking non-Markdown blocks with `*`); `lines: true` numbers file lines. |
| `notes_create` | Write | `title` *(req)*, `parent?`, `kind?`, `markdown?`, `content?`, `columns?`, `pdf?`, `icon?` | Creates a `page` (copying local images into media), `folder`, `file`, `web` (HTML/CSS/JS), `kanban`, `canvas`, or `pdf` note. |
| `notes_append` | Write | `note` *(req)*, `markdown?` \| `json?`, `under?`, `at?`, `top?` | Appends Markdown or editor block JSON to a page (at end, top, under a heading, or before block `N`) or text to a file (at end, top, or before line `N`) without altering existing blocks. |
| `notes_patch` | Write | `note` *(req)*, `old` *(req)*, `new` *(req)*, `all?`, `force?` | Targeted find-and-replace on a page's Markdown or file text; rewrites only touched blocks and preserves rich formatting where possible. |
| `notes_block` | Write | `note` *(req)*, `n` *(req)*, `action?` (`get`\|`set`\|`move`\|`delete`), `json?`, `markdown?`, `to?`, `count?` | Reads or edits individual top-level editor JSON blocks (columns, toggles, callouts, portals, flashcards, colored text). |
| `notes_canvas` | Write | `canvas` *(req)*, `action?` (`list`\|`add`\|`edit`\|`delete`\|`batch`), `type?`, `element?`, `elements?`, `ops?`, geometry/style props | Inspects or draws on Excalidraw canvases (`rectangle`, `ellipse`, `diamond`, `text`, `arrow`, `line`, `image`, `frame`). Supports bound arrows (`from`/`to`) and atomic multi-op `batch` saves with local aliases (`as`). |
| `notes_kanban` | Write | `board` *(req)*, `action?` (`show`\|`card`\|`add`\|`move`\|`edit`\|`archive`\|`restore`\|`column`), `card?`, `column?`, `at?`, `due?`, `labels?`, `cover?`, `markdown?`, `old?`/`new?`, `append?`, `full?` | Manages Kanban boards, cards, card pages, due dates, labels, covers, WIP limits, done flags, and columns. |
| `notes_edit` | Write | `note` *(req)*, `title?`, `icon?`, `markdown?`, `content?`, `cover?`, `width?`, `font?`, `size?` | Updates note metadata/appearance or replaces a page's entire body / file text. |
| `notes_organize` | Write | `note` *(req)*, `action` *(req: `move`\|`archive`\|`unarchive`\|`delete`\|`pin`\|`unpin`\|`portal`)*, `parent?`, `top?`, `index?`, `page?`, `at?`, `confirm?` | Moves, archives/unarchives, permanently deletes (`confirm: true`), pins/unpins, or embeds a portal to a web file/canvas/board inside a page. |
| `notes_view` | Write | `action` *(req: `show`\|`open`\|`close`\|`close-others`\|`focus`\|`pin`\|`unpin`\|`icon`\|`move`\|`group`\|`group-edit`\|`ungroup`\|`group-close`\|`group-move`\|`resize`\|`zoom`\|`sidebar`\|`pages`\|`panel`\|`go`)*, plus `note?`, `pane?`, `where?`, `beside?`, `before?`, `side?`, `tabs?`, `group?`, `size?`, `zoom?`, `mode?`, `open?`, `route?` | Inspects and controls the open desktop app UI via `etude view`: split panes, tabs, tab groups, pins, pane resize (`0.05`–`0.95`), per-pane `zoom` (`in`, `out`, `reset`, or `50%`–`300%` / `1.25`), sidebar mode, page tree, Ask panel, and navigation. Requires the app to be running locally. |
| `etude_help` | Read | `query?` | Searches the CLI command registry (`src/cli/registry.ts`): lists groups when empty, or matching commands with arguments, flags, and examples. |
| `etude_run` | Read/Write | `argv` *(req)*, `stdin?` | Runs any allowed Etude CLI command (omitting the leading `"etude"`) and returns its JSON output. Respects `--read-only`. |

### Addressing notes and local folders (`fs:`)

Every note tool accepts a note by **full ID**, **first 8 characters of its ID**, **exact title**, **hierarchical path** (`Fall 2026/Algorithms/Week 1`), or a **local-folder reference** (`fs:<folder-id>/<relative-path>` or a disk path inside an already-opened local folder). Local `.md` files, `.excalidraw` canvases, and `.etude` pages opened via Notebook folders work seamlessly with `notes_read`, `notes_patch`, `notes_append`, `notes_canvas`, and `notes_view`.

## Safety & denied commands

To prevent prompt injection or runaway agents from compromising credentials, running arbitrary programs, or exposing private data, `etude mcp` enforces two layers of protection:

1. **Pinned database:** Passing `--db` inside `etude_run` is always rejected—an MCP server operates strictly on the single collection it was launched with.
2. **Hard deny-list:** The following commands and settings are always refused over MCP:
   - **Process & database administration:** `serve`, `update`, `mcp`, `agent` (all subcommands), `db restore`, `media prune`.
   - **Credentials & AI secrets:** `settings key set`, `settings key unset`, `settings chatgpt login`, `settings chatgpt logout`, `settings chatgpt import`, `settings consent agree`, `settings consent withdraw`, and setting/unsetting `ai`, `ai.agents`, `agentProfiles`, `agentProfile`, `minimi`, or `aiConsent`.
   - **Agent profile & permission writes:** `agents add`, `agents edit`, `agents duplicate`, `agents remove`, `agents default`, `agents permission`.
   - **Local disk & privacy boundaries:** `folder open`, `folder close`, `folder edit`, `folder sync` writes (only `folder sync list` is allowed), `activity on`, `activity off`, `activity keep`, `activity clear`.
   - **Plugins:** `plugin new`, `plugin install`, `plugin enable`, `plugin disable`, `plugin permissions`, `plugin uninstall`.
   - **Sync, sharing & account writes:** `sync setup`, `sync signin`, `sync verify`, `sync second-factor`, `sync unlock`, `sync protect`, `sync unprotect`, `sync off` (`sync status` and `sync now` remain allowed); all `share` mutations (`create`, `invite`, `role`, `remove`, `accept`, `decline`, `leave`, `stop`); all `account` writes (only read-only views like `account status`, `library`, `market`, `listings`, `sales`, `devices`, `passkeys`, `creator` are allowed).
   - **Market publishing & social actions:** `market publish`, `--url` catalog overrides on any `market` command, and social writes (`market vote`, `market comment`, `market comment-edit`, `market comment-delete`, `market report`, `market block`, `market unblock`).

## Best practices for AI agents

- **Discover first:** Call `notes_tree` or `notes_search` before reading notes, and call `etude_help` before guessing CLI flags for `etude_run`.
- **Prefer surgical edits:** Use `notes_patch` and `notes_append` instead of `notes_edit` (`markdown`) so callouts, columns, portals, and embedded flashcards on the rest of the page stay untouched. Read with `blocks: true` before using `notes_block`.
- **Use packs for bulk flashcards:** When creating more than a few cards, build a single [JSON pack](packs), validate with `etude_run(["pack", "import", "-", "--dry-run"], stdin=...)`, and import atomically rather than issuing dozens of individual `item add` calls.
- **Dry-run destructive commands:** Commands that delete or overwrite data require `--yes`; always preview with `--dry-run` first and confirm with the user.
- **Pass long content via `stdin`:** When calling `etude_run`, pass large JSON or Markdown payloads via the `stdin` parameter with `-` instead of stuffing them into CLI arguments, and write flags as `--name=value` so values starting with `-` (such as Markdown lists) are never parsed as flags.

## Related docs

- [Ask Etude & External Agents (ACP)](ask-and-acp) — running external agents inside Etude's Ask panel
- [JSON Packs Format](packs) — authoring validated study packs programmatically
- [Security, Privacy & Data Flow](security) — full `agent-guard.ts` security model
