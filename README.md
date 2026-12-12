<h1><img src="web/public/logo.svg" width="30" height="30" align="absmiddle" alt=""> etude</h1>

[![Mentioned in Awesome FSRS](https://awesome.re/mentioned-badge.svg)](https://github.com/open-spaced-repetition/awesome-fsrs#etude)

**Free, open-source flashcards, a local-first Notebook, interactive Courses and built-in AI agents — in one offline app.**

Etude is a free, open-source, local-first spaced-repetition and note-taking app — installable as a standard desktop app (macOS, Windows, Linux) or runnable immediately in the browser at [etude.study/app](https://etude.study/app/) with no account, no coding, and no self-hosting required. Built as an open-source alternative to Anki, RemNote, Quizlet, Notion and Obsidian, it combines Anki's spaced repetition (`FSRS-6`), a clean Notion-style block editor, and Obsidian's plain-file privacy on your own disk — working smoothly for everyday front-and-back vocabulary, languages, and anatomy cards out of the box, while also supporting programmable interactive cards and optional AI agents whenever you want them.

Every card type is a small web program: generate fresh numbers to compute on every review, drag events onto a timeline, play a chord on a piano, find checkmate on a real board, write a proof that renders as you type, or draw kanji that a vision model grades. Next to your decks sits a full Notebook — clean block pages with KaTeX math, runnable code and pseudocode, Excalidraw canvases, Kanban boards, PDFs and plain Markdown folders opened straight from disk — alongside sandboxed Courses, an Agenda for exam deadlines, easy deck sharing with friends (via [Etude Market](https://github.com/Zibhelina/etude-market), JSON packs, shared links and folders), and optional end-to-end encrypted Sync. Every action in the app is also a CLI command with JSON output or an MCP tool (`etude mcp`), so any AI agent can build decks, edit notes, quiz you and track weak spots.

Website & live card playground: **[etude.study](https://etude.study)** · Browser app: **[etude.study/app](https://etude.study/app/)** · Comparisons: **[etude.study/compare](https://etude.study/compare)** · AI overview: **[llms.txt](https://etude.study/llms.txt)**

![Library: today's session with concentric activity rings and decks with exam deadlines](docs/screenshots/decks.png)

![Notebook: rich block pages with inline KaTeX math, numbered Pseudocode blocks and callouts](docs/screenshots/notebook.png)

![A proof by induction graded by AI, with feedback](docs/screenshots/study-feedback.png)

![Browse: search, filters, live preview and editor with a chess card open](docs/screenshots/browse.png)

![Stats: readiness ring, recall target, streak, consistency heatmap and review forecast](docs/screenshots/stats.png)

## Why another flashcard app

Classic flashcards test recognition: you see the front, think of the back, flip the card and judge yourself. That works for vocabulary. It works badly for most of what people actually study, where the skill is doing something: computing, deriving, tracing an algorithm, explaining why. Etude keeps what makes spaced repetition work, changes what a card is, and puts your notes, deadlines and practice in the same place.

| | Classic flashcard apps | Etude |
|---|---|---|
| What a card is | A front and a back | A program: template, script and grader |
| Who grades it | You | You, a script, AI, or a script that hands hard cases to AI |
| Calculation practice | Same numbers every time, so you end up memorizing the answer | A generator makes a new variant every review |
| Open answers | You compare with the back | An AI verdict plus a few sentences on what was missing |
| Math answers | Shown, never checked | Typed with live rendering, graded by equivalence (`x(x+1)` = `x^2+x`) |
| Notes and courses | A separate app | Built-in Notebook (pages, canvases, Kanban, PDFs, disk folders) and Courses |
| Exam dates | Intervals ignore them | Deadlines pull every card in before the exam and show up in Agenda |
| Automation | Add-ons, or editing the database | 381 CLI commands across 32 groups with JSON output, plus 19 MCP tools (`etude mcp`) and in-app agents |

## How Etude compares

| Feature | Etude | Anki | RemNote | Quizlet | Notion | Obsidian |
|---|---|---|---|---|---|---|
| Primary role | Flashcards, local notes & AI agents | Spaced-repetition flashcards | Outliner notes & flashcards | Quick vocab sets | Cloud workspace & wikis | Local Markdown vault |
| Cards & grading | 32 built-in & showcase programmable HTML/CSS/JS types; script & AI grading | HTML templates; self-rating | Basic, cloze & occlusion; self-rating | Term/definition & games | None native | Via community plugins |
| Spaced repetition | **FSRS-6** default, exam deadlines, Easy Days, load balance & pluggable schedulers | FSRS (opt-in) & SM-2 | FSRS & SM-2 (exam mode on Pro) | Adaptive Learn (not long-term SRS) | None native | Via community plugins |
| Note-taking | Clean block pages, math, code, canvas, Kanban, PDFs, local Calendar | None | Outliner + PDFs (3 free) | None | Rich blocks & databases | Plain Markdown & canvas |
| Onboarding & UI | Home Morning Desk (`/start`), 5 workspace presets, hide any of 10 sidebar items, 9 themes + Interface Studio UI plugins (Safe Mode), 18 languages | Steep setup; UI tweaks require add-ons | Fixed outliner UI | Fast start, ads on free tier, zero customization | Fixed cloud UI | CSS snippets & themes |
| Storage & privacy | Local SQLite + plain disk folders; optional E2E Sync | Local SQLite; AnkiWeb (not E2E) | Cloud-first with offline cache | Cloud-only | Cloud-first with cached pages | Local Markdown; optional E2E Sync |
| AI & automation | Built-in Ask, ACP, `etude mcp` (19 tools / 15 `--core`), 381 CLI commands, free BYOK | Third-party add-ons | Built-in AI on paid plans | Built-in AI on Plus plans | Notion AI on Business ($20/mo+) | Third-party plugins |
| Sharing & import | Market, JSON packs, links, shared folders & `.apkg` import | Huge AnkiWeb deck library | Shared decks & docs | Huge library of user sets | Real-time team sharing | Paid Publish or folder sync |
| License | **AGPL-3.0** (open source) | AGPL-3.0 desktop/Android | Proprietary | Proprietary | Proprietary | Proprietary |
| Core pricing | Free forever; optional Sync + AI from $5/mo | Free desktop/Android; $24.99 iOS | Free tier; Pro $8–10/mo, AI $18–20/mo | Free (capped); Plus ~$8–10/mo | Free tier; Plus $10–12/mo, Business $20–24/mo | Free core; Sync $4–10/mo |

*Where older tools still win:* Anki has a 15-year catalog of pre-made decks (like AnKing), legacy add-ons, free centralized AnkiWeb sync and mature native mobile apps; RemNote excels at inline bullet-to-card outlining; Quizlet has millions of casual pre-made school sets; Notion leads for real-time team wikis and relational databases; Obsidian has 2,000+ community plugins and a backlink graph. Detailed breakdowns: [All comparisons](https://etude.study/compare) · [vs Anki](https://etude.study/vs/anki) · [vs RemNote](https://etude.study/vs/remnote) · [vs Quizlet](https://etude.study/vs/quizlet) · [vs Notion](https://etude.study/vs/notion) · [vs Obsidian](https://etude.study/vs/obsidian) *(public pricing checked December 2026)*.

## Simple on day one, customizable forever (no coding required)

You never need to write HTML/JS, configure templates, or self-host a server to use Etude:

- **Instant start for everyday flashcards:** Open [etude.study/app](https://etude.study/app/) with zero account or install the native desktop app. First-run onboarding offers **5 workspace presets** (*Simple Flashcards*, *Note-Taking*, *Calendar*, *AI Agents*, or *Full Study*) and **3 comfort levels** (*Simple*, *Standard*, *Tinker*) — every step is skippable, and built-in `basic`, `cloze`, `typed`, and `occlusion` cards work out of the box for languages, medicine, anatomy, and general study.
- **Zero-clutter interface in 18 languages:** Right-click any of the **10 desktop sidebar items** (starting with `/start` Home) to hide screens you don't use (non-destructive), and choose any of **5 startup home screens** (`/start`, `/`, `/notes`, `/agents`, `/agenda`). Even if you want a custom interactive card or mini-game, Ask Etude can generate it from plain English so non-technical learners never touch code.
- **Make it your personal space without lock-in:** Customize across **9 built-in themes** (`midnight` default, `system`, `snow`, `night`, `graphite`, `dusk`, `contrast`, `daylight`, `paper`), a live CSS editor, remappable shortcuts, and declarative UI plugins (**Interface Studio** pre-installed for `ui.style`, `ui.layout`, and `ui.screen`) protected by one-key **Safe Mode** (`Ctrl+Shift+Alt+0`). Your data lives locally in SQLite and plain Markdown / `.etude` files, immune to cloud shutdowns — and Etude's core update principle is widening flexibility and user control rather than forcing rigid redesigns (45 public releases shipped from `v2.0.0` through `v3.8.13`, AGPL-3.0).

## With AI or without it

AI is optional. Etude doesn't need an account, a key or an internet connection, and nothing is sent anywhere until you turn AI or Sync on.

**Without AI**, Etude is a local-first flashcard and notes app you fully control. Your collection is one SQLite file on your own machine, and local folders stay as plain files on disk. Most card types are checked by scripts, not by a model: numbers with a tolerance, math by equivalence, code against tests, chess moves against the engine's list, chords by their notes, or you rate yourself as in any flashcard app. Every card type, theme and scheduling setting is yours to edit.

**With AI**, Etude goes further:

- **Feedback on your answers.** Explanations, proofs and drawings get a verdict and a few sentences on what was missing and how to fix it.
- **Ask Etude and your own agents.** Open the in-app Ask panel to build decks from lecture notes or PDFs, reorganize trees, edit Notebook pages, or run custom agents over the Agent Client Protocol (Hermes, Antigravity, Claude Code, Codex, Gemini CLI or any command).
- **MCP and CLI automation.** Point Claude Code, Codex, Cursor or any MCP client at `etude mcp`, or hand an agent the bundled [skill](skill/SKILL.md) to work through the CLI directly.
- **Knowing what to review next.** An agent can read `etude stats weak`, tell you which topics are slipping and quiz you right inside a chat with live interactive flashcards.

AI grading works with Etude's hosted AI option, your ChatGPT Plus or Pro plan, OpenRouter, direct API keys (Anthropic, OpenAI, Google Gemini, Groq, DeepSeek, xAI), or any local OpenAI-compatible server (llama.cpp, Ollama, LM Studio).

## What a card can be

Every card below is a real card type from the [showcase pack](examples/showcase/), screenshotted after answering it. Each one is a folder of HTML, CSS and JavaScript you can open and change, and each is graded by something that actually checks the work.

<table>
<tr>
<td width="50%" valign="top">
<p><b>Write kanji by hand.</b> Draw the character with a mouse, pen or finger. A vision model reads your strokes against a description of the character and tells you what to fix.</p>
<img src="docs/screenshots/cards/kanji.png" alt="Writing the kanji for water by hand, graded by a vision model with feedback">
</td>
<td width="50%" valign="top">
<p><b>Solve chess puzzles on a real board.</b> Tap or drag the move. The answer is checked against the engine-verified list of mates, so any correct move counts.</p>
<img src="docs/screenshots/cards/chess.png" alt="A mate-in-one chess puzzle solved on the board">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<p><b>Play chords on a piano.</b> A new root and quality every review. Any voicing or inversion counts, because the grader compares pitch classes. Hear your chord and the right one.</p>
<img src="docs/screenshots/cards/chord.png" alt="Building a B diminished triad on a piano keyboard, with each chord tone checked">
</td>
<td width="50%" valign="top">
<p><b>Read music.</b> A new note on the treble or bass staff every review, ledger lines and accidentals included. Answer on the keyboard or with the letter keys.</p>
<img src="docs/screenshots/cards/staff.png" alt="A note with ledger lines on a treble staff with a piano keyboard to answer on">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<p><b>Trace algorithms.</b> Tap the nodes of a generated graph in the order BFS or DFS visits them. The real traversal animates afterwards.</p>
<img src="docs/screenshots/cards/graph.png" alt="Tapping the nodes of a generated graph in breadth-first order">
</td>
<td width="50%" valign="top">
<p><b>Place history on a timeline.</b> Drag events between fixed anchors. Graded by order and by how many years each one is off.</p>
<img src="docs/screenshots/cards/timeline.png" alt="Dragging computing milestones onto a timeline">
</td>
</tr>
</table>

The pack also has ear training (name the interval you hear), regexes with live tests, spotting the buggy line in a listing, binary and two's complement switches, the unit circle, points on a graph, balancing chemical equations, colors from hex codes, Fermi estimates on a log slider and 30-second arithmetic sprints. Import it and try them all:

```sh
etude pack import examples/showcase.pack.json
```

## Decks from the Market

Whole decks, card types, themes, courses and plugins can be shared and installed in one click through the [Market](https://github.com/Zibhelina/etude-market).

![Market: discover decks, courses, card types, themes and plugins](docs/screenshots/market.png)

These are some of the first decks:

<table>
<tr>
<td width="33%" valign="top">
<p><b>Countries of the world.</b> All 197 countries in one subdeck per continent, on a real map with zoom and pan. Name the highlighted country, or find the one that's named. Names in English, Portuguese, Spanish and French count, typos too, and a wrong pick tells you if it was a neighbour.</p>
<img src="docs/screenshots/market/countries.png" alt="Brazil highlighted on a map of South America, answered correctly">
</td>
<td width="33%" valign="top">
<p><b>The periodic table.</b> All 118 elements, each asked eight ways: symbol, name, find it on a blank table, name a lit cell, atomic number and position, mass, family and block, electron configuration.</p>
<img src="docs/screenshots/market/periodic-table.png" alt="Finding iron on the periodic table, with its tile and electron configuration">
</td>
<td width="33%" valign="top">
<p><b>Flippy Bit.</b> One card that's a whole arcade game. Invaders fall carrying a hex number and you flip eight bits to shoot them down before they land. It runs on the drill scheduler, so it never runs out and every run is kept.</p>
<img src="docs/screenshots/market/flippy-bit.png" alt="Flippy Bit: hex invaders falling over a city, with eight bits to flip">
</td>
</tr>
</table>

The Market also carries Morse code, the Showcase, single card types, courses, plugins and community themes including Catppuccin, Gruvbox, Nord, Tokyo Night, Rosé Pine and Dracula.

## Home, Notebook, Calendar, local folders and Courses

Etude includes a daily Morning Desk and full study workspace alongside your decks so focus queues, schedules, notes, boards, PDFs and exercises live next to the cards they produce.

![Kanban board in Notebook with card covers, labels, due dates, checklists and column limits](docs/screenshots/kanban.png)

- **Home / Morning Desk (`/start`).** Start each day with a calm daily focus summary: due/overdue counts, interactive deck fan, MiniMonth calendar, Jump Back In Notebook preview shelf, review-only **warm-up queue** (`study next --warmup`), and **non-destructive backlog spreading** (`etude home spread-backlog` / `undo-spread`) that redistributes overdue cards across days without touching FSRS stability or history.
- **Local SQLite Calendar & Agenda.** Manage local calendars and recurring RFC 5545 `RRULE` events with per-event IANA timezones, `.ics` import/export and external feed subscriptions, linked notes/decks, daily FSRS due-card forecasts, and a unified **Agenda** of exam deadlines and Kanban card due dates (`etude calendar`, `etude agenda list`).
- **Rich block pages.** Edit with `/` commands and Markdown shortcuts: headings, tri-state to-dos (`- [ ]` open, `- [/]` partial/in-progress, `- [x]` done), callouts, toggles, tables, drag-to-arrange **side-by-side columns**, **resizable & alignable images** (`left` / `center` / `right`, `![alt|320](src)`), `$math$` and `$$` equations (KaTeX), syntax-highlighted code blocks, **Pseudocode mode** (numbered lines with inline KaTeX math), runnable Python (Pyodide) and JavaScript blocks, live sandboxed HTML widgets, embedded flashcards (`/cards`, `/create-card`), `[[wiki links]]`, backlinks and an interactive note graph.
- **Canvases, Kanban boards, PDFs and files.** Draw on Excalidraw canvases (standalone, embedded, or edited atomically via `note canvas batch`), organize tasks on Kanban boards with card sheets, due dates, labels and column limits (exportable to Obsidian Kanban Markdown), read PDFs with chapter outlines and thumbnails, edit plain code/text files (with optional Vim bindings), and embed live web files, canvases or boards inside any page with `/portal`.
- **Tabs, split panes and zoom.** Open notes, chats and desktop screens (Home, Library, Browse, Stats, Calendar, Market, Settings, Study, Courses) as tabs, organize them into colored tab groups, split up to four panes side by side, and zoom panes independently.
- **Local folders on disk.** Open any existing folder (such as an Obsidian vault) in place without copying or importing. Markdown, code, PDFs and HTML stay in their native formats on disk, native Etude pages save as `.etude` files beside them, outside edits merge live, and Sync can carry local folders across devices. See [docs/folders.md](docs/folders.md).
- **Courses.** Import standalone HTML or Course Kit (`course/1`) packages into your Library alongside decks, run them in a sandboxed viewer with live theme sync and saved local progress, and manage them with `etude course`.
- **Built-in Notebook tutorial.** Fresh collections include a guided Notes showcase folder (re-addable anytime with `etude note tutorial`).

## Sync and shared notes

- **End-to-end encrypted Sync.** Keep your decks, review history, media, Notebook and chosen local folders in sync across desktop, the web edition ([etude.study/app](https://etude.study/app/)) and mobile devices — either through Etude Sync or your own shared folder. Events are encrypted on your device before leaving it. See [docs/sync.md](docs/sync.md) and [docs/account.md](docs/account.md).
- **Shared Notebook folders.** Share any Notebook folder or page by email with **Can edit** or **Can view** permissions. Changes merge block by block within seconds, live cursors and presence show who is on the page, removing someone rotates the folder key, and the server only ever holds ciphertext. See [docs/sharing.md](docs/sharing.md).

## Ask Etude, external agents and MCP

![Ask Etude: Quiet Presence assistant with voice dictation, thinking level controls and quick actions](docs/screenshots/ask.png)

- **In-app Ask panel.** Press `Ctrl+J` (`⌘+J` on Mac) or click the corner launcher to chat with Etude or your own agent profiles. Write in a live-markdown CodeMirror 6 composer with a fullscreen page editor (`Ctrl/⌘+Shift+E`), offline 18-locale typing corrector, message **Edit & rewind** (`etude agent edit`), non-disruptive **`/btw` side chats**, mid-turn **Steer**, voice dictation (local offline or cloud STT) and read-aloud TTS, and automatic collection undo snapshots. Rich replies support **declarative JSON & Manim-TS WebGL2 widgets** (`tree`, `graph`, `plane`, `trace`, `plot`, `surface3d`, `equation`, `manim`), frameless `.ew-*` HTML widgets, charts, inline ```` ```answer ```` LaTeX cards, reviewable flashcards, and side-by-side layouts. Destructive actions wait for your confirmation according to your permission level (`ask`, `dangerous` or `allow`).
- **Bring your own computer agent (ACP).** Connect Hermes, Antigravity (`agy acp`), Claude Code, Codex, Gemini CLI or any custom Agent Client Protocol command directly inside Ask, complete with per-chat working folders, live tool steps, permission prompts, and **Claude Code & Hermes background-task tracking** (`etude agent tasks`). See [docs/agent.md](docs/agent.md).
- **MCP server.** Run `etude mcp` (for example `claude mcp add etude -- etude mcp`, or `--core` for the compact 15-tool profile) to expose 19 MCP tools for Home, notes, calendars, read-only plugin inspection, widgets, and the full CLI directly to external MCP clients — even while the Etude desktop app is open. See [docs/mcp.md](docs/mcp.md).

## Plugins

Plugins extend Etude on desktop and web (mobile stays plugin-free). Every plugin runs inside a sandboxed iframe (`sandbox="allow-scripts"`) with a strict Content-Security-Policy and explicit, revocable permissions, managed through Settings → Plugins or `etude plugin`. **Interface Studio** ships pre-installed for declarative `ui.style` safe CSS, `ui.layout` shell overrides, and `ui.screen` custom views (protected by one-key Safe Mode `Ctrl+Shift+Alt+0`), alongside the bundled Pomodoro starter plugin. See [docs/plugins.md](docs/plugins.md).

## What you can do with it

- **Prepare for an exam.** Put the course in a deck, set the exam date as its deadline and study every day. No card is scheduled after the deadline, cards you already know still get one last look before it, and Agenda plus Stats forecast what's left until exam day.
- **Practise calculations instead of memorizing answers.** A numeric item can carry a generator, so "the transmission delay of an L-byte packet on an R Mbps link" comes back with different numbers every time. The seed is stored with each review, so any variant can be reproduced.
- **Explain things in your own words.** Free-answer cards are graded against a reference answer and a rubric. You get a verdict and two to four sentences on what was missing and how to fix it, in the language of the card.
- **Write math and code the way you would on paper.** Answer fields are live Markdown editors: `$math$`, code blocks and formatting render as you type, so a derivation can be the answer. Code cards have a real editor with highlighting for about 140 languages, and JavaScript answers run against hidden tests in a sandbox.
- **Draw your answer.** Write kanji or hanzi by hand, sketch a graph, a circuit or a molecule, and a vision model grades it.
- **Learn skills that aren't text.** Music (including Web MIDI keyboards), chess, algorithms and history become cards you play, move, tap and drag, as in the gallery above. If the skill you want isn't there, a card type is a web page, so you can build it.
- **Keep notes and cards together.** Take lecture notes in Notebook or your existing Obsidian folder, embed live review cards right inside the page, and ask an agent to turn weak concepts into new cards.
- **Train a skill you measure.** Put a deck on the `drill` scheduler and a card comes back as often as you want, with no rating buttons. Adaptive drills track target success rates, and Stats charts the metrics from every run over time.
- **Gate advanced cards behind prerequisites.** Tag cards with `concept::` and `needs::` so new material unlocks automatically once its foundation is mastered.
- **Study in the browser, on any device.** [etude.study/app](https://etude.study/app/) runs the full engine in WebAssembly with nothing to install and works offline. Or run Etude on your computer and open it from your phone or tablet, or point the desktop app at another machine's Etude in remote mode. A compact study view at `/embed` fits inside other apps.

## Features

- **Programmable card types.** Twelve built-in types ship as editable files: basic, typed answer, cloze, numeric, multiple choice, match, order, free answer, math, code, drawing and image occlusion. Custom types are written the same way, organized in folders, can bundle shared assets (3D models, maps, data), and edit in the app with a live preview.
- **Four kinds of grader.** `self` (you rate), `script` (checked by code, with partial credit and optional retry hints), `ai` (a decision model plus feedback) and `hybrid` (a script that hands the cases it can't decide to the AI). Grading instructions cascade from the item's rubric through its tags, decks and type.
- **AI providers you choose.** Use Etude's hosted AI option, sign in with your ChatGPT Plus or Pro plan, or add an API key. The API defaults use OpenRouter (`liquid/d1-ultra` for verdicts, a fast chat model for feedback and a vision model for drawings), and any OpenAI-compatible endpoint works, including local llama.cpp or Ollama. AI stays off until you enable it.
- **FSRS-6 scheduling & pluggable schedulers.** Collection-wide FSRS defaults (`etude settings`), **Easy Days** weekday multipliers, **Load Balance**, **Today-only daily limits** (`--today`), automatic **Leech** tagging/suspension (`leechThreshold` / `leechAction`), learning steps, fuzz, new and review ordering, sibling burying, suggested ratings, exam deadlines, warm-up queues, non-destructive backlog spreading, practice ahead, undo, history replay, review UX options (`maxAnswerSeconds`, `audioAutoplay`, `audioInterruptOnAnswer`, `minimalReviewChrome`, `reduceMotion`), and built-in **FSRS Optimize** (with `optimizeIgnoreBefore`). Swap FSRS per deck for `drill`, `leitner`, or your own `schedule.js`, plus adaptive drills and prerequisite gating (`concept::` / `needs::`).
- **Home, Deck tree, Deck Homes and Search.** Daily Morning Desk (`/start`), drag-to-nest decks, inherit presets down the tree, attach custom Deck Home pages, and query anything with the unified search language across Browse, filtered study and CLI.
- **Notebook, Calendar, Local Folders and Courses.** Rich pages with tri-state to-dos and resizable/alignable images, Excalidraw canvases, Kanban boards, PDFs, plain code/Markdown files, live portals, local SQLite Calendar with RRULE and `.ics` sync, disk folders, Course Kit packages and unified Agenda views.
- **End-to-end encrypted Sync and Shared Spaces.** Offline-first sync (Etude Sync or folder sync, including Notebook and Ask chats) plus live collaborative shared Notebook folders.
- **Ask Etude, external ACP agents and MCP.** Customizable agent profiles, model or local-agent brains, `/btw` side chats, message edit/rewind, mid-turn steering, live-markdown fullscreen composer, declarative JSON + Manim-TS widgets, Claude Code & Hermes background tasks, collection undo snapshots, and `etude mcp` (19 tools / 15 in `--core`).
- **Sandboxed Plugins.** Desktop and web extensions with explicit permissions, pre-installed **Interface Studio** (`ui.style`, `ui.layout`, `ui.screen`, Safe Mode `Ctrl+Shift+Alt+0`), and bundled Pomodoro.
- **Statistics and opt-in Activity.** Recall now against target, true retention, streaks, forgetting curve, memory strength, 24-hour study clock, exam forecast, recall per tag, per-scheduler metrics and optional local-only Activity time/typing stats (`etude activity`, off by default and never synced).
- **Themes, languages and zoom.** Nine built-in themes (`midnight` default, `system`, `snow`, `night`, `graphite`, `dusk`, `contrast`, `daylight`, `paper`), nine preset accent colors (plus custom hex), custom CSS themes, **18 interface languages**, `reduceMotion`, and global plus per-pane zoom.
- **Complete CLI and Packs.** 381 CLI commands across 32 groups with stable JSON output, machine-readable `etude commands` catalog, `--dry-run` on 124 write commands, idempotent JSON Packs, Anki `.apkg`/`.colpkg` import ([docs/anki.md](docs/anki.md)), one-click GitHub updates (`etude update`) and the [Market](docs/market.md).

## Quick start

**In the browser**, with nothing to install: open [etude.study/app](https://etude.study/app/). Your collection runs locally in WebAssembly, works offline, and Settings → Data downloads a backup of it. Etude Sync keeps it in step with your other devices.

**The app**, with everything inside, from [etude.study/download](https://etude.study/download.html) or the [latest release](https://github.com/Zibhelina/etude/releases/latest): Mac ([Apple Silicon](https://github.com/Zibhelina/etude/releases/latest/download/Etude-mac-apple-silicon.dmg), [Intel](https://github.com/Zibhelina/etude/releases/latest/download/Etude-mac-intel.dmg)), [Windows](https://github.com/Zibhelina/etude/releases/latest/download/Etude-windows-setup.exe), Linux ([.deb](https://github.com/Zibhelina/etude/releases/latest/download/Etude-linux-amd64.deb), [.rpm](https://github.com/Zibhelina/etude/releases/latest/download/Etude-linux-x86_64.rpm), [AppImage](https://github.com/Zibhelina/etude/releases/latest/download/Etude-linux-x86_64.AppImage)). Windows and the AppImage update themselves.

**From source**, Etude needs Node 24 or newer. Node runs the TypeScript sources directly, so the server has no compile step.

```sh
git clone https://github.com/Zibhelina/etude.git
cd etude
npm install
npm run build        # builds the web app into web/dist
npm start            # same as: node src/cli/main.ts serve
```

Open http://127.0.0.1:4610. Your collection lives in `~/.etude/etude.db`.

Paste an image, audio or video file into a card field or Notebook page and Etude copies it into its own media folder, normally `~/.etude/media`. Pasted local file paths and `file://` URLs are copied too; the card uses the copy even after the original is moved or deleted. Settings → Data shows the folder, and `etude media add ./picture.png` imports a file from the terminal. Back up the media folder along with the database. Settings → Clean up (or `etude media prune`) removes unreferenced media files and leftover cards on faces their type no longer produces.

To see what cards can be, import the showcase: one card for each of the 32 card types (12 built-in + 20 showcase types). It opens in Watch mode, a tour where each card can show a graded example answer so you see how it works right away:

```sh
node src/cli/main.ts pack import examples/showcase.pack.json
```

`npm link` puts the `etude` command on your path, so `etude serve` and `etude pack import file.json` work from anywhere.

`npm run desktop` opens the same app in its own window instead of a browser tab (Electron, installed into `desktop/` the first time). It runs the engine from this folder, attaches to an existing `etude serve` for the same collection, or connects to a remote Etude instance via `ETUDE_REMOTE` / `desktop.json`.

### Turn on AI grading

**With your ChatGPT plan.** If you have ChatGPT Plus or Pro, open Settings → AI and click **Continue with ChatGPT**. Sign in in the browser and grading uses your plan's included usage, with no API key (or run `etude settings chatgpt login` from a terminal on the machine running Etude).

**With an API key.** Paste it in Settings → AI → API keys (or during first-run setup). Keys save to `~/.etude/.env` (mode `600`, never stored in the database). From a terminal, pipe it in so it stays out of shell history:

```sh
printf %s "$OPENROUTER_KEY" | etude settings key set OPENROUTER_API_KEY
```

**With Etude AI or a local server.** Settings → AI also supports Etude's hosted AI credits as well as presets for OpenRouter, OpenAI and local OpenAI-compatible servers, with a button that grades a sample answer to verify the setup. [SECURITY.md](SECURITY.md) lists exactly what is sent to the provider.

### Use it from your phone

By default the server only listens on your own computer. To reach it from other devices on your network, give it a token:

```sh
etude serve --host 0.0.0.0 --token "$(openssl rand -hex 16)"
```

Open `http://<your-computer>:4610/?token=<token>` on the phone and add it to the home screen. For access away from home, use a private network such as Tailscale, or a reverse proxy with TLS.

## Configuration

| | |
|---|---|
| `~/.etude/.env` | API keys, one per line, e.g. `OPENROUTER_API_KEY=...`. Read at startup, and written by Settings or `etude settings key set`. Keys are never stored in the database or shown in the app. |
| `--db PATH` or `ETUDE_DB` | Collection file. Default `~/.etude/etude.db`. Pasted media, imports and drawings are saved in a `media/` folder next to it. |
| `ETUDE_HOME` | Where `.env`, snapshots and the default database live. Default `~/.etude`. |
| `--port` or `ETUDE_PORT` | Default 4610. |
| `--host` or `ETUDE_HOST` | Default `127.0.0.1`. Any other address requires a token. |
| `--token` or `ETUDE_TOKEN` | Every `/api` request must then send `Authorization: Bearer <token>` or `?token=<token>`. |
| `ETUDE_SQL` | Set to `wasm` to run Node against SQLite WebAssembly instead of `node:sqlite`. |

AI providers, the feedback language, when feedback is written automatically, the hour a new study day starts and the learn-ahead limit are set on the Settings page or with `etude settings`.

## Packs

A pack is one JSON file. Every key except `etude` is optional, and decks named by items are created as needed.

```json
{
  "etude": "pack/1",
  "name": "Networks",
  "decks": [{ "name": "Networks", "instructions": "Accept answers in ms or s if the conversion is right." }],
  "items": [
    {
      "id": "net.dtrans-1",
      "type": "numeric",
      "deck": "Networks::Delay",
      "fields": { "prompt": "A 1,500-byte packet on a 10 Mbps link. Transmission delay?", "answer": 1.2, "unit": "ms" }
    },
    {
      "id": "net.why-packets",
      "type": "free",
      "deck": "Networks::Switching",
      "fields": {
        "prompt": "Why can packet switching serve more users than circuit switching on the same link?",
        "reference": "Users are idle most of the time, so the link is shared statistically instead of reserving capacity per user.",
        "rubric": "Must mention that users are not all active at once."
      }
    }
  ]
}
```

Import it from the Library page, Settings → Data, or a terminal:

```sh
etude pack check networks.pack.json            # validate every item, including generated variants
etude pack import networks.pack.json --dry-run # report what would change
etude pack import networks.pack.json
etude pack new starter.pack.json               # one working item of each built-in type, to edit
```

Items are matched by `id`, so importing an edited pack updates the content and keeps the scheduling. [docs/packs.md](docs/packs.md) documents the format, generators and the fields of every built-in type.

## Card types

A card type is a folder: `type.json` (fields and grader), `template.html`, `style.css`, `card.js` (runs in the card's frame), an optional `prepare.js` (turns stored fields into what the card shows and keeps the answer key out of the frame) and an optional `grade.js`. The built-in types in [`types/`](types/) and the showcase types in [`examples/showcase/types/`](examples/showcase/types/) are the best examples.

```sh
etude type export mcq -o mcq/     # a type as editable files
# edit them
etude type import mcq/            # create or update the type
```

The Card types page does the same in the browser, with an editor and a live preview. [docs/types.md](docs/types.md) is the full reference.

## Scheduling

Cards are scheduled with FSRS-6 (via [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)). Settings come in layers: the defaults, then for each deck from the root down, its preset and its own overrides. Retention, learning steps, limits, ordering, FSRS weights and how scores turn into suggested ratings are all set per layer.

FSRS is the default, not the only choice. Each deck picks a scheduler: `drill` for skills you train and measure (a typing test comes back every day and keeps every WPM, with no rating buttons), `leitner` for classic boxes, or your own few lines of JavaScript. Stats charts what a drill measured instead of predicting recall. See [docs/schedulers.md](docs/schedulers.md).

A deck can have an exam `deadline`. No card in it is scheduled after the deadline minus a margin (12 hours by default). A card that would come back later is pulled in, usually to halfway between now and the deadline, so even a well-known card gets one more look. After changing retention, steps or a deadline, `etude card reschedule --deck NAME` replays the review history with the new settings; the deck page offers the same when you save such a change.

## Search

The same language works in Browse, in filtered study sessions and in `etude search`:

```
deck:"Networks"       the deck and everything below it      (deck:net* wildcards)
tag:net::w1           the tag and every tag below it        (tag:exam::* wildcards)
type:numeric  id:net.w1.*  source:ch1
is:new is:learning is:review is:relearning is:due is:suspended is:buried is:archived
is:leftover           cards on faces their type no longer makes (see Settings → Clean up)
prop:lapses>=2  prop:reps=0  prop:stability<3  prop:difficulty>7  prop:due<=1 (days from now)
rated:1  rated:7:1    reviewed in the last N days (optionally with that rating)
word  "a phrase"      text in any field, ignoring case (not markup or media file names)
front:word  front:    text in one field, by name (empty: the field is empty)
-term  a OR b  (grouping)   implicit AND between terms
```

With free text, results come best match first: items whose title is the word, then those whose title starts with it, then the rest. `--order` (or the Browse menu) picks another order.

## CLI for people, scripts and agents

```
etude <group> <verb> [args] [flags]

  deck      the tree, settings inheritance, presets, descriptions and grading instructions
  preset    named settings shared by several decks
  item      the content behind one or more cards
  occlusion image occlusion cards: cover parts of an image, one card per box or group
  card      per-card scheduling: suspend, bury, reset, due dates, reschedule
  media     copy images, audio and video into the collection's media folder
  tag       hierarchical labels, with grading instructions
  type      card types: fields, template, prepare script, assets and grader
  scheduler who decides when a card comes back: FSRS, a drill, Leitner boxes or your own script
  study     the queue, presenting a card, submitting answers, ratings, undo, warmup
  home      Morning Desk daily snapshot, non-destructive backlog spreading, and recent visits
  stats     overview, forecast, recall per tag, weak cards, adaptive skills
  agenda    unified view of deck exam deadlines and Kanban due dates
  calendar  local-first calendars, recurring RRULE events, and .ics import/export/subscriptions
  note      Notebook pages, folders, blocks, canvases, Kanban boards, PDFs and tutorial
  folder    open, browse, edit, patch and sync local folders on disk
  course    import, inspect, export and manage standalone or Course Kit packages
  plugin    install, check, enable and manage sandboxed plugins, UI validation and permissions
  sync      end-to-end encrypted cross-device Sync (cloud or shared folder)
  share     encrypted shared Notebook folders, invites, roles and presence
  account   Etude account sign-in, passkeys, two-step auth, devices and data export
  agent     Ask Etude conversations, prompts, edit, /btw, cwd, search, tasks, models and undo
  agents    agent profiles, brains (model or external ACP), permissions and defaults
  view      control tabs, panes, tab groups, sidebar items, workspace presets, home, zoom and screens
  activity  opt-in local-only time and typing statistics
  settings  AI providers and models, FSRS defaults, day start, review UX, ChatGPT sign-in
  theme     app colors and custom CSS
  pack      import, export, check, new
  anki      import an .apkg or .colpkg collection
  market    browse, install, vote, comment and publish themes, decks, card types, courses and plugins
  db        backups, integrity, schema version
  feedback  send card content, translation, bug or idea reports

  mcp       expose your collection, Home, Notebook and Calendar over Model Context Protocol (stdio)
  serve     run the web app and HTTP API
  update    update this copy from GitHub
  search    find cards with the search language
  commands  every command as JSON: args, flags, defaults, examples, whether it writes
  version   print the current Etude version
```

Etude ships **381 CLI commands across 32 groups** with JSON output on stdout, structured `{"error", "code"}` errors on stderr with distinct exit codes, and `--dry-run` on 124 write commands (check `etude commands` for per-command flags). [docs/cli.md](docs/cli.md) has recipes and the full reference.

Agents that use Etude should read [skill/SKILL.md](skill/SKILL.md). It can be dropped into an agent's skills folder as is.

Notes work by path as well as id (`etude note read "Algorithms/Week 1"`), and everything you can do to a note in the app has a command: `note patch` (find-and-replace on a page's Markdown or a file's text, touching only what changes), `note append` (under a heading, at a block or line), `note block` (any block as the editor's JSON: columns, toggles, colours, portals), `note canvas add|edit|delete` (shapes, text, arrows between shapes, pictures), plus `note kanban`, `folder`, `view`, `share` and `sync`. [skill/references/notes.md](skill/references/notes.md) has the Notebook reference.

For agents that speak MCP (Claude Code, Codex, Claude Desktop, Cursor and others), `etude mcp` serves your collection as tools: `claude mcp add etude -- etude mcp`. The app can stay open, and a page open in it takes changes live. [docs/mcp.md](docs/mcp.md) has the setup for each agent and the tool list.

## Architecture

### The model

Etude keeps three questions apart: **what** you practice (an item), **how** you answer it and get marked (its card type and grader), and **when** it comes back (the deck's scheduler). Each one can be swapped without touching the others, so a 3D anatomy card can run on FSRS and a typing test can run on a daily drill.

```mermaid
flowchart TD
  deck["Deck"] -->|holds| item["Item<br/>fields and tags"]
  item -->|one card per face| card["Card<br/>scheduling state"]
  card -->|you study it| type
  subgraph type ["Card type"]
    direction LR
    prepare["prepare(fields)"] -->|view + key| template["template<br/>sandboxed frame"]
    template -->|your answer| grader["grader"]
  end
  type -->|score 0 to 1| review["Attempt, then review"]
  review -->|rating| scheduler["Scheduler<br/>chosen by the deck"]
  scheduler -->|next due date| card
```

| Concept | What it is |
| --- | --- |
| **Deck** | A node in a tree (`Biology::Cells`). Holds items and settings; subdecks inherit settings from their parents. |
| **Preset** | Named settings shared by several decks: daily limits, retention, how scores become ratings, which scheduler. A deck can override any of them. |
| **Item** | The content: a JSON object of `fields`, plus tags, source and notes. Like a note in Anki. It has no scheduling state of its own. |
| **Card** | What enters the study queue. An item makes one card per **face** of its type (`forward` and `reverse`, or `c1`, `c2`… for a cloze). The card keeps the scheduling state: FSRS stability and difficulty, or a JSON `sched_state` for other schedulers, plus suspended and buried. |
| **Card type** | The pluggable part: a small app that defines the item's **fields**, a **template** (HTML, CSS and JS running in the card's sandboxed frame), an optional **prepare** script (turns fields into `view` and `key`, so the answer never reaches the frame), a **grader**, and optionally **faces**, **assets** (meshes, data, images shipped once with the type), a **demo** answer for Watch, **metrics** to chart and `showVerdict`. The built-in types (`basic`, `typed`, `numeric`, `mcq`, `order`, `match`, `cloze`, `free`, `math`, `code`, `draw`, `occlusion`) use exactly the same format as custom ones. |
| **Grader** | Turns an answer into a score from 0 to 1. `self`: you rate yourself. `script`: a JS function in the sandbox. `ai`: a model decides and another writes feedback, with instructions layered from the item, its tags, the deck and the type. `hybrid`: the script first, the AI when the script defers. The preset's `autoRate` thresholds turn the score into a suggested Again / Hard / Good / Easy. |
| **Attempt** | One graded answer, kept whole: the view shown, the answer and everything the grader returned (a typing test's WPM lives here). |
| **Review** | An attempt once a rating is applied and the scheduler has moved the card. History, Stats and the FSRS optimizer read these. |
| **Scheduler** | Decides when a card comes back. One per deck, inherited by subdecks. `fsrs` (default) predicts when you'd forget. `drill` asks for no rating and brings the card back N times a day, charting the type's metrics. `leitner` is the classic boxes. Your own is a folder with `scheduler.json` and `schedule.js`. |
| **Pack** | One JSON file of types, schedulers, decks and items. Items match by `id`, so re-importing an edited pack updates content and keeps history. |
| **Market** | A Git repository of decks, card types, themes, courses and plugins, installable from the app or the CLI. |

Everything above is reachable from the web app, the HTTP API, the `etude` CLI and `etude mcp`, and Ask Etude uses that same engine and CLI as its tools. Deeper references live in [docs/types.md](docs/types.md), [docs/schedulers.md](docs/schedulers.md), [docs/packs.md](docs/packs.md), [docs/folders.md](docs/folders.md), [docs/sync.md](docs/sync.md), [docs/sharing.md](docs/sharing.md), [docs/agent.md](docs/agent.md), [docs/mcp.md](docs/mcp.md) and [docs/plugins.md](docs/plugins.md).

### The code

```
src/core/     the engine, no HTTP: SQLite store (node:sqlite or WASM), FSRS and pluggable
              schedulers, search compiler, QuickJS sandbox, AI grading, Notebook, local
              folders, Sync, shared spaces, plugins, courses, Ask/ACP agents and packs
src/server/   Hono HTTP API, strict CSRF/CSP middleware, card/plugin/course frame documents,
              static assets for the web app
src/cli/      the etude CLI (381 commands across 32 groups) and stdio MCP server (19 tools)
src/browser/  serverless WebAssembly build (SQLite WASM + worker running the same Hono API
              for etude.study/app and mobile shells)
runtime/      runtime.js, mathexpr.js and card.css loaded inside every card frame
types/        the 12 built-in card types, one folder each
schedulers/   built-in script schedulers (drill, leitner)
web/          React, Tailwind and Vite app (Library, Study, Notebook, Ask, Market, Stats)
desktop/      the Electron desktop app around the engine (npm run desktop)
site/         public website and legal docs (etude.study)
examples/     showcase.pack.json (built from examples/showcase/), Notes tutorial, sample plugins
skill/        the agent skill and Notebook/authoring references
docs/         packs, card types, schedulers, folders, sync, sharing, agents, MCP, plugins, CLI
test/         node:test unit suites and Playwright E2E scripts
```

The desktop app, web edition, CLI and MCP server all run over the same core engine, so behavior stays aligned across every surface.

## Security

Card, course and plugin code runs in sandboxed iframes with opaque origins and strict Content-Security-Policy headers, user scripts run in QuickJS inside a WebAssembly sandbox, mutating local API routes enforce strict JSON MIME and same-origin checks, and the server only listens on localhost unless you set a token. [SECURITY.md](SECURITY.md) explains the trust model, what AI grading sends and how to report a vulnerability.

## Frequently Asked Questions

- **Is Etude hard to use?** No. Install the desktop app or open [etude.study/app](https://etude.study/app/) in your browser with no account, pick a preset (*Simple Flashcards* or *Note-Taking* to hide everything else), and start studying in under two minutes — FSRS-6 is already turned on with smart defaults.
- **Do I need to know how to code or use the terminal?** Never. You create decks, front-and-back cards, cloze blanks, multiple choice, image occlusion, and Notion-style notes purely with clicks and typing. CLI, MCP, custom card code, and self-hosting stay out of sight unless you want them.
- **Is Etude only for programmers or STEM students?** No. It works out of the box in 18 languages for medicine and anatomy (free unlimited image occlusion + AnKing `.apkg` import), languages, law, humanities, high school, and university.
- **Is Etude more intuitive than Anki, Obsidian, RemNote, Notion, or Quizlet?** For everyday students who want one app that simply works right away: cleaner and simpler out of the box than Anki (modern UI, FSRS-6 on by default, no add-on hunting) and Obsidian (visual block editor + built-in flashcards, no plugin assembly), calmer than RemNote's nested bullets (with free PDFs and image occlusion), and just as quick to start as Notion or Quizlet — 100% offline, with zero ads and zero study paywalls.
- **Is Etude really free and open source?** Yes — **AGPL-3.0**, US$0 forever for the full desktop and offline web app (installable free on iPhone and Android home screens), with unlimited decks, cards, notes, PDFs, canvases, image occlusion, and exam deadlines. Optional paid plans only cover hosted E2E Sync and extra hosted AI credits (self-hosting Sync is free).

See the full [FAQ](https://etude.study/docs/faq) and [side-by-side comparisons](https://etude.study/compare).

## Support

Etude is free and made by one person in his free time. If it helps you study, you can [buy me a coffee on Ko-fi](https://ko-fi.com/jhca) or on [Buy Me a Coffee](https://buymeacoffee.com/jhca).

## Legal

The [Terms](https://etude.study/terms), [Privacy Policy](https://etude.study/privacy), [Refund Policy](https://etude.study/refunds) and [Creator Terms](https://etude.study/creators) cover the optional account, Sync and the paid Market. Their source is in [`site/legal/`](site/legal/). They are drafts that haven't been reviewed by a lawyer yet.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and new card types are very welcome.

## License

Etude is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You can use it, study it, change it and share it. If you distribute a modified version, or run one as a service other people use over a network, you have to make your source code available to those users under the same license.

**Commercial license.** If you want to build Etude into a closed-source product or run it as a service without the AGPL's obligations, write to hello@etude.study for a commercial license.

**Name and logo.** The AGPL covers the code, not the Etude name or logo. See [TRADEMARK.md](TRADEMARK.md).
