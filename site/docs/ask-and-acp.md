---
title: Ask Etude & External Agents (ACP)
description: Use the built-in Ask Etude assistant, connect external agents over the Agent Client Protocol (Claude Code, Codex, Gemini CLI, Hermes, Antigravity), and render declarative JSON + Manim-TS WebGL2 widgets, charts, cards, and layouts inside chat replies.
section: AI & Agents
order: 16
schema: article
last-updated: 2026-12-12
---

**Ask Etude** is an in-app AI panel (`Ctrl+J` / `⌘+J`, `Esc` to close) that reads and operates your collection through the exact same CLI engine you use in a terminal. Every chat belongs to an **agent profile** whose brain can be either a built-in model (Etude AI hosted with `meta/muse-ember-1.1` as the default chat model, ChatGPT, OpenRouter, direct API, or local LLM) or an **external agent subprocess** connected over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) such as Claude Code, Codex, Gemini CLI, Hermes, or Antigravity.

## Using Ask Etude

On desktop, Ask docks on the right and pushes the workspace over (drag its left edge to resize); on phones it opens full screen. It hides automatically during active flashcard practice.

- **Multi-chat tabs & Ask chat Sync:** Keep several conversations open simultaneously (`Alt+T` new tab, `Alt+W` close tab, `Alt+1`–`9` switch tabs). Each tab runs its own independent turn—one chat can generate a deck while you talk in another—tabs restore across reloads, and conversations sync across devices when [Etude Sync](sync) is enabled.
- **Live-markdown composer & fullscreen mode:** The message box uses a **CodeMirror 6** live-markdown editor with an **offline 18-locale typing corrector** and a **fullscreen mode** (`Ctrl+Shift+E` / `⌘+Shift+E`) for drafting longer prompts, code, or math.
- **Copy, edit/rewind, KaTeX copy-paste, quoting & query-nav rail:** Copy any message, **edit and rewind** your own earlier messages to branch a conversation from that point (`etude agent edit <conv-id> <msg-id> "<text>"`), copy rendered KaTeX equations back out cleanly, highlight any text in a reply to quote it with **Reply**, and jump across long conversations via the **query-nav rail** alongside the thread.
- **Attachments:** Drop, paste, or pick files up to **50 MB** each: images (`png`, `jpg`, `webp`, `gif`), PDFs, text/code/Markdown/CSV/JSON, and Anki packages (`.apkg`, `.colpkg`). Images pass directly to vision-capable models and save as collection media so generated cards can reference them.
- **Voice dictation (STT) & Read aloud (TTS):** Dictate prompts via `/api/agent/stt/transcribe` (supporting local Whisper/STT endpoints, direct providers, and OpenRouter STT models) and listen to replies with **Read aloud** (`/api/agent/tts/speak` via OpenRouter TTS models such as ElevenLabs, Gemini TTS, Grok Voice, MiniMax, Mistral Voxtral, or Kokoro).
- **Per-chat working folder:** For external ACP agents, pick a specific project directory per conversation in the message bar or with `etude agent cwd <conv-id> ~/Projects/app` (`--cwd` on `etude agent ask`). When unset, the agent uses its configured default folder or your home directory.
- **Built-in screen awareness (`read_screen` & `screenshot`):** Model-backed Ask chats can call `read_screen` (the live visible text inside Etude's open panes, tabs, and selection) and, for vision-capable models, `screenshot` (a JPEG capture of Etude's own window—never the rest of your desktop, and never revealing answers while you are actively answering a card).
- **Live steering, plans & background task tracking:** Typing while a reply is streaming turns **Stop** into **Steer**, injecting your message into the next tool step (or via the agent's `/steer` ACP command). Multi-step requests display a live checklist plan above the composer, and active **background tasks** spawned by **Claude Code** and **Hermes** sessions are tracked live in the panel and via `/api/agent/tasks` (from a standalone terminal, `etude agent tasks` inspects on-disk Hermes tasks directly).
- **Modes:** When an ACP agent exposes modes (such as Default, Accept edits, or Plan), a mode pill appears in the message bar. Bypass/auto-approve modes (`bypass`, `yolo`, `full access`, `dangerous`) are hidden and refused by the API unless Etude's own permission level is set to **Allow everything**.
- **Slash commands:** Type `/` at the start of a message:
  - `/btw <question>` — opens a **side chat** beside the current conversation that inherits its context, profile, model, and working folder without interrupting a running turn (`etude agent btw <conv-id> "<question>"`, `POST /api/agent/conversations/:id/btw`).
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
- **Safe `AGENT_SETTINGS` & hard limits:** Model turns cap at **25 tool calls** per message. Ask Etude and `etude mcp` may adjust only safe study, review UX, appearance, and model keys in `AGENT_SETTINGS` (such as `dayStartHour`, `learnAheadMinutes`, collection-wide FSRS defaults like `newPerDay`, `reviewsPerDay`, `desiredRetention`, `learningSteps`, `relearningSteps`, `newOrder`, `reviewOrder`, `newMix`, `burySiblings`, `buryReviewSiblings`, `newCardsIgnoreReviewLimit`, `leechThreshold`, `leechAction`, `maxAnswerSeconds`, `audioAutoplay`, review UI flags like `showButtonIntervals`, `showRemainingCount`, `showCardTimer`, `spaceAnswersCard`, `audioInterruptOnAnswer`, `minimalReviewChrome`, `reduceMotion`, appearance/feel preferences like `theme`, `accent`, `vim`, `sounds`, `fun`, `minimiFace`, `holiday`, `holidayDecor`, `holidaySnow`, and model choices). They are permanently blocked from changing `ai.agents`, agent profiles (`etude agents add/edit/remove/default/permission`), AI provider consent, plugin install/permissions, external calendar subscriptions (`calendar subscribe`/`sync`), Sync credentials, sharing membership, local folder mounts, Activity privacy, `serve`, `update`, `db restore`, `market publish`, `settings key`, `settings chatgpt`, `--db`, or `--url` overrides on Market commands. Model-backed chats can only read files explicitly attached to that conversation and can never write arbitrary files on disk.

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
- **Rich streaming:** Streams text chunks, collapsible tool calls with unified file diffs (up to 8 files of 60,000 chars per step), thought duration blocks, token usage rings, live Claude Code & Hermes background task badges, and interactive permission buttons.
- **Sync behavior:** Agent profile metadata (name, avatar, body/clips, banner, personality, default) and conversation histories sync across devices, while executable commands (`ai.agents`) never leave the machine where you configured them.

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

# Ask, search, branch with /btw, edit/rewind, or inspect background tasks from the terminal
etude agent ask "Build a 15-card deck on TCP congestion control" --attach lecture5.pdf
etude agent ask --profile claude --cwd ~/Projects/my-course "Check all packs in ./packs"
etude agent btw <conv-id> "Wait, which RFC defined CUBIC?"
etude agent edit <conv-id> 42 "Make it 20 cards instead of 10"
etude agent search "congestion control" --limit 10
etude agent tasks
etude agent list
etude agent show <conv-id>
etude agent undo <conv-id> --yes
```

## Rich chat output formats

Replies are plain Markdown (with GitHub tables, fenced code, and `$inline$` / `$$display$$` KaTeX math) enhanced with block-level directives and fences parsed by `agent-rich.ts`. Put each directive or fence on its own line outside other code fences:

### Interactive widgets, declarative JSON & Manim-TS WebGL2 (```` ```widget ````)

Every ```` ```widget ```` fence renders inside a sandboxed iframe with live dark/light theme sync, **Computer Modern math typography** (`KaTeX_Main` + `KaTeX_Math`), flat base controls, the frameless **`.ew-*` HTML kit** (`--ew-*` tokens), and Etude's zero-setup **declarative JSON + Manim-TS WebGL2** runtime. Agents can inspect the full kit and validate specs via the `widget_ui` MCP tool or `etude_help("widget")`.

- **Declarative JSON widgets (recommended default):** Emit a JSON object with a `kind` field inside a plain ```` ```widget ```` fence (no `card` flag needed) for collision-free, theme-synced visuals with zero hand-coded coordinates:
  - `tree` — auto-laid-out hierarchy (`d3-hierarchy`) with optional tabs and property strips.
  - `graph` — auto-laid-out DAG, pipeline, or state machine (`dagre`/`elkjs`).
  - `plane` — **Manim-TS WebGL2** interactive 2D math scene with GPU Bezier curves, glowing points, vectors, vector fields, sliders, preset modes, and live partition splits.
  - `trace` — interactive 1-line-per-click code and variable state stepper.
  - `plot` — multi-series line, area, bar, or dot plots with tabs and annotations.
  - `surface3d` — **Manim-TS WebGL2** interactive 3D mathematical surfaces.
  - `equation` — **Manim-TS** animated algebraic equation transformations.
  - `manim` — custom declarative **Manim-TS WebGL2** math animation scenes.
- **Custom HTML widgets & frameless `.ew-*` kit:** For custom layouts, write HTML/CSS/JS using the built-in `.ew-*` classes and `--ew-*` CSS tokens (plus `--foreground`, `--muted-foreground`, `--card`, `--border`, `--primary`) on a transparent background. Use ```` ```widget card ```` (or `"frame": "card"`) only when you want an explicit bordered card frame.
- **Two-way callbacks & external/local widget files:** Call `etude.send("text")` or put `data-etude-send="text"` on a button to send a message back to the agent as the user's next turn (Lotus's `hermes.send` and `data-hermes-send` also work). Instead of inline HTML or declarative JSON, a fence body can also reference a page: `{"url": "https://example.com", "height": 360}` or (for local ACP agents) `{"file": "/abs/path/widget.html"}`, or use `::widget{file="..."}` and `::preview{file="..." height=360}`.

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

- [MCP Server (etude mcp)](mcp) — exposing Etude directly to external MCP clients (including `widget_ui`)
- [AI Grading, Providers & Privacy](ai-grading) — configuring model providers and API keys
- [Local HTTP API & Embeds](http-api) — `/api/agent/*` endpoints, `/api/ws`, and `/embed` protocol
- [Security, Privacy & Data Flow](security) — `agent-guard.ts` protections and sandboxing
