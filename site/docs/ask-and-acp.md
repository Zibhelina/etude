---
title: Ask Etude & External Agents (ACP)
description: Use the built-in Ask Etude assistant, connect external agents over the Agent Client Protocol (Claude Code, Codex, Gemini CLI, Hermes, Antigravity), and render rich interactive widgets, charts, cards, and layouts inside chat replies.
section: AI & Agents
order: 16
schema: article
last-updated: 2026-12-08
---

**Ask Etude** is an in-app AI panel (`Ctrl+J` / `⌘+J`, `Esc` to close) that reads and operates your collection through the exact same CLI engine you use in a terminal. Every chat belongs to an **agent profile** whose brain can be either a built-in model (Etude AI, ChatGPT, OpenRouter, direct API, or local LLM) or an **external agent subprocess** connected over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) such as Claude Code, Codex, Gemini CLI, Hermes, or Antigravity.

## Using Ask Etude

On desktop, Ask docks on the right and pushes the workspace over (drag its left edge to resize); on phones it opens full screen. It hides automatically during active flashcard practice.

- **Multi-chat tabs:** Keep several conversations open simultaneously (`Alt+T` new tab, `Alt+W` close tab, `Alt+1`–`9` switch tabs). Each tab runs its own independent turn—one chat can generate a deck while you talk in another—and tabs restore across reloads.
- **Attachments:** Drop, paste, or pick files up to **50 MB** each: images (`png`, `jpg`, `webp`, `gif`), PDFs, text/code/Markdown/CSV/JSON, and Anki packages (`.apkg`, `.colpkg`). Images pass directly to vision-capable models and save as collection media so generated cards can reference them.
- **Voice dictation (STT) & Read aloud (TTS):** Dictate prompts via `/api/agent/stt/transcribe` (supporting local Whisper/STT endpoints, direct providers, and OpenRouter STT models) and listen to replies with **Read aloud** (`/api/agent/tts/speak` via OpenRouter TTS models such as ElevenLabs, Gemini TTS, Grok Voice, MiniMax, Mistral Voxtral, or Kokoro).
- **Per-chat working folder:** For external ACP agents, pick a specific project directory per conversation in the message bar or with `etude agent cwd <conv-id> ~/Projects/app` (`--cwd` on `etude agent ask`). When unset, the agent uses its configured default folder or your home directory.
- **Live steering & plans:** Typing while a reply is streaming turns **Stop** into **Steer**, injecting your message into the next tool step (or via the agent's `/steer` ACP command). Multi-step requests display a live checklist plan above the composer.
- **Modes:** When an ACP agent exposes modes (such as Default, Accept edits, or Plan), a mode pill appears in the message bar. Bypass/auto-approve modes (`bypass`, `yolo`, `full access`, `dangerous`) are hidden and refused by the API unless Etude's own permission level is set to **Allow everything**.
- **Slash commands:** Type `/` at the start of a message:
  - `/clear` — starts a fresh context window for the model or opens a new ACP session while keeping earlier messages visible on screen.
  - `/compact [what to keep]` — summarizes earlier messages for model-backed chats (also triggered automatically once chat history passes ~400,000 characters, keeping the latest 6 messages intact).
  - **External agent commands** — any slash commands advertised by an ACP agent via `available_commands_update` (for example Claude Code skills or Hermes `/compress`) appear in the menu and are sent verbatim without extra context wrapping.

## Undo snapshots & safety guardrails

Ask Etude treats attached files, deck contents, and Market entries as untrusted material that could contain prompt injections:

- **Permission levels (`etude agents permission`):** Set globally per collection via the shield button or CLI:
  - `ask` (**Ask for everything**): every writing command waits for Allow/Deny.
  - `dangerous` (**Only dangerous**, default): commands marked `--yes` (deletes/replacements) show a dry-run preview and require confirmation. For ACP agents, Etude auto-approves reads and normal file edits while prompting for shell commands, deletes, unknown actions, and edits to `.env`, keys, `.git`, or `.ssh`.
  - `allow` (**Allow everything**): runs without prompting.
- **Automatic undo snapshots:** Before the first write in any reply, Etude snapshots the SQLite database with `VACUUM INTO` into `$ETUDE_HOME/agent-snapshots/` (keeping the last 10). Replies that modified data display **Undo these changes** (`etude agent undo <id> --yes`). On [synced collections](sync), whole-database undo is disabled to protect sync causality.
- **Hard limits & blocked commands:** Model turns cap at **25 tool calls** per message. Ask Etude and `etude mcp` are permanently blocked from changing `ai.agents`, agent profiles (`etude agents add/edit/remove/default/permission`), AI provider consent, plugin install/permissions, Sync credentials, sharing membership, local folder mounts, Activity privacy, `serve`, `update`, `db restore`, `market publish`, `settings key`, `settings chatgpt`, `--db`, or `--url` overrides on Market commands. Model-backed chats can only read files explicitly attached to that conversation and can never write arbitrary files on disk.

## Connecting external agents (ACP)

An agent profile's brain can run any local CLI that speaks the **Agent Client Protocol** (JSON-RPC over stdin/stdout). Configure profiles in **Settings → AI → Agents** or with `etude agents`:

| Preset | Subprocess command | Requirement |
| --- | --- | --- |
| **Hermes** | `hermes -p <profile> acp` | Hermes Agent |
| **Antigravity** | `agy acp` | Google Antigravity CLI |
| **Gemini CLI** | `gemini --acp` | Gemini CLI |
| **Claude Code** | `claude-agent-acp` | `npm install -g @agentclientprotocol/claude-agent-acp` |
| **Codex** | `codex-acp` | `npm install -g @agentclientprotocol/codex-acp` |
| **Custom command** | Any executable, args, `cwd`, and `env` | Any ACP-compliant agent |

### How Etude runs ACP agents

- **One persistent process per agent:** Starts lazily on the first message in its own process group, inherits your environment (minus Etude's API bearer token), runs in the chat's working folder, and stops cleanly when Etude exits.
- **Automatic `etude_app` MCP server:** On `session/new`, Etude attaches its own `etude mcp` server named `etude_app` pinned to `ETUDE_DB=<open collection>`, so the agent always edits the exact collection visible on screen.
- **Rich streaming:** Streams text chunks, collapsible tool calls with unified file diffs (up to 8 files of 60,000 chars per step), thought duration blocks, token usage rings, and interactive permission buttons.
- **Sync behavior:** Agent profile metadata (name, avatar, body/clips, banner, personality, default) syncs across devices, while executable commands (`ai.agents`) never leave the machine where you configured them.

### CLI examples (`etude agents` & `etude agent`)

```bash
# Manage agent profiles
etude agents list
etude agents add Tutor --hermes tutor --personality "Keep explanations concise." --default
etude agents edit minimi --provider openrouter --model deepseek/deepseek-v4.1-flash-1017 --effort low
etude agents permission dangerous    # ask | dangerous | allow

# Register a custom ACP command and attach it to a profile
etude settings set 'ai.agents=[{"id":"claude","name":"Claude Code","command":"claude-agent-acp","args":[]}]'
etude agents add Claude --external claude --cwd ~/Projects/my-course

# Ask from the terminal (prints JSON; streams command progress to stderr)
etude agent ask "Build a 15-card deck on TCP congestion control" --attach lecture5.pdf
etude agent ask --profile claude --cwd ~/Projects/my-course "Check all packs in ./packs"
etude agent ask -c <conv-id> --yes "Delete the Scratch deck"
etude agent list
etude agent show <conv-id>
etude agent undo <conv-id> --yes
```

## Rich chat output formats

Replies are plain Markdown (with GitHub tables, fenced code, and `$inline$` / `$$display$$` KaTeX math) enhanced with block-level directives and fences parsed by `agent-rich.ts`. Put each directive or fence on its own line outside other code fences:

### Interactive widgets (```` ```widget ````)

Renders custom HTML, CSS, and JavaScript inside a sandboxed iframe with the active Etude theme variables (`--foreground`, `--muted-foreground`, `--card`, `--border`, `--primary`) on a transparent background. Use ```` ```widget card ```` (or `"frame": "card"`) to wrap it in a bordered card.

- Call `etude.send("text")` or put `data-etude-send="text"` on a button to send a message back to the agent as the user's next turn (Lotus's `hermes.send` and `data-hermes-send` also work).
- Instead of inline HTML, the fence body can be JSON referencing a page: `{"url": "https://example.com", "height": 360}` or (for local ACP agents) `{"file": "/abs/path/widget.html"}`. Directive shortcuts `::widget{file="..."}` and `::preview{file="..." height=360}` are also supported.

### Charts (```` ```chart ````)

Renders interactive native charts from a JSON specification:

```json
{
  "type": "line",
  "title": "Retention by week",
  "subtitle": "Algorithms deck",
  "x": ["W1", "W2", "W3", "W4"],
  "series": [{ "name": "Recall", "data": [84, 88, 91, 93], "color": "green" }],
  "unit": "%",
  "target": { "value": 90, "label": "Goal" },
  "annotations": [{ "x": "W3", "label": "Midterm" }]
}
```

Supported `type` values: `line`, `bar`, `hbar`, `area`, `pie`, `donut`, and `scatter` (with `[x, y]` point arrays). Optional flags: `stacked`, `smooth`, `values`, `frame: "card" | "none"`, and per-series `type` (`bar` / `line` / `area`) for mixed charts.

### Inline answer editor (```` ```answer ```` & `::answer{}`)

Displays a live-preview Markdown + LaTeX answer box with a **Submit** button (`Ctrl/⌘+Enter`) that sends the user's response back as their next message—ideal for math proofs, derivations, or multi-part quizzes. Pass either plain starter Markdown inside ```` ```answer ```` or JSON `{ "title", "prompt", "placeholder", "initial", "submit", "minLines" }` (or inline attributes `::answer{title="Step 1" placeholder="Write your proof..."}`).

### Embedded flashcards, notes, panes & media

| Format | What it renders |
| --- | --- |
| ```` ```note ```` | JSON array of Notebook editor blocks (columns, callouts, toggles, portals, embeds) rendered read-only like a Notebook page. |
| `::card{id=42}` | Interactive single flashcard embedded via `/embed` (records real FSRS reviews). |
| `::cards{deck="Algorithms" n=5}` | Interactive mini study session for a deck or search query (`q="tag:graphs"`). |
| `::open{note="<id>" side="right"}` | Automatically opens a Notebook note or PDF in a split pane beside the chat (`left`, `right`, `top`, `bottom`). |
| `::sticker{file="/path/or/url"}` | Displays an image without a message bubble. |
| `MEDIA:/absolute/path` | Local ACP agents only: renders images (click to zoom), an audio voice player, video, inline PDF, or an `.html` file as a widget. Files up to 100 MB are copied into `agent-attachments/<conv>/shown/` when the reply saves. Model-only chats cannot read local disk paths. |

### Side-by-side layouts, asides & source citations

- **Columns (`:::row` / `:::col`):** Lay out text, images, charts, or widgets side by side; stacks automatically on narrow panels.

```markdown
:::row{widths="2 3"}
Left column content (text, chart, or widget).
:::col
Right column content.
:::
```

- **Floating infobox (`:::aside` / `:::clear`):** Floats a box (`side="left"|"right"`, `width="40%"`) that following prose wraps around until `:::clear` or the end of the reply. Rows and asides can be nested; each `:::` closes the innermost block.
- **Inline source citations:** Cite web pages or documents inline immediately after a claim using numbered Markdown links: `[1](https://example.com/paper "Paper title")`. Ask Etude converts numbered citations into compact superscript badges and renders a deduplicated **Sources** footer beneath the reply while leaving normal `[text](url)` links unchanged.
- **Custom typography spans:** `<span lang="TOKENS">text</span>` supports combinable tokens for fonts (`hand`, `marker`, `serif`, `cm`, `goth`, `type`, `script`, `loud`, `mono`), sizes (`xs`, `s`, `l`, `xl`, `xxl`, `huge`), styles (`b`, `thin`, `i`, `u`, `strike`, `caps`, `smallcaps`, `wide`), colors (`pink`, `red`, `blue`, `green`, `gold`, `purple`, `dim`, `glow`), and motion (`shake`, `wobble`, `pulse`, `tilt`).

## Related docs

- [MCP Server (etude mcp)](mcp) — exposing Etude directly to external MCP clients
- [AI Grading, Providers & Privacy](ai-grading) — configuring model providers and API keys
- [Local HTTP API & Embeds](http-api) — `/api/agent/*` endpoints and `/embed` protocol
- [Security, Privacy & Data Flow](security) — `agent-guard.ts` protections and sandboxing
