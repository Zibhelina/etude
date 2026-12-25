<h1><img src="web/public/logo.svg" width="30" height="30" align="absmiddle" alt=""> etude</h1>

[![Mentioned in Awesome FSRS](https://awesome.re/mentioned-badge.svg)](https://github.com/open-spaced-repetition/awesome-fsrs#etude)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-zibhelina-etude-a0d7e01c/badge.svg)](https://www.tensorblock.co/mcp/servers/github-zibhelina-etude-a0d7e01c)

**Free, open-source flashcards, a local-first Notebook, interactive Courses and a built-in AI study guide — in one intuitive, offline app.**

Etude is a free, open-source (AGPL-3.0), local-first spaced-repetition and note-taking app designed to be **more intuitive, engaging, and effortless to use than legacy study tools like Anki**. Install the desktop app (macOS, Windows, Linux) or open [etude.study/app](https://etude.study/app/) in your browser with **zero account, zero coding, and zero setup** — write your first question and answer, and review immediately with FSRS-6 spaced repetition already tuned for you.

Most flashcard apps force an archaic, manual workflow — clicking through dated menus, wrestling with card templates, hunting for add-ons, and grinding plain text cards alone. Etude flips that completely:

- **Gamified and tactile from day one:** Daily concentric activity rings, streaks, readiness meters, engraved and animated deck skins, and interactive playable cards and mini-games (piano keyboards, chess boards, world maps, periodic table, ear training, timelines, 3D anatomy, and arcade drills like Flippy Bit) keep studying rewarding instead of a chore.
- **Built-in AI guide & study organizer (`Ask Etude`):** You never have to figure out menus or organize everything by hand. Press `Ctrl+J` (`⌘+J` on Mac) to ask Etude's built-in assistant how any feature works, turn lecture PDFs or notes into flashcards or playable mini-games, reorganize decks, or diagnose weak topics — with preview confirmations and one-click undo snapshots. (AI is strictly optional and off by default until you turn it on.)
- **Clean, calm, zero-clutter interface in 18 languages:** A modern Notion-style block Notebook, Calendar, and Decks workspace with **9 built-in themes**, rearrangeable sidebar (hide any screen you don't use), and zero ads or study paywalls.
- **Thoroughly documented — for humans and for any AI:** A growing library of **narrated bilingual video tutorials** on [YouTube (@etudeapp)](https://www.youtube.com/@etudeapp) and [etude.study/tutorials](https://etude.study/tutorials), an in-app interactive Notebook tutorial, a `⌘K`-searchable docs portal ([etude.study/docs](https://etude.study/docs/)), plus machine-readable [`llms.txt`](https://etude.study/llms.txt), [`llms-full.txt`](https://etude.study/llms-full.txt), and `.md` mirrors on every doc page — so if you ever hit a question, **any** AI (ChatGPT, Claude, Gemini, or Ask Etude) can read Etude's official docs directly and guide you in seconds.
- **100% Open Source (AGPL-3.0) — stronger data security, local control & yours to reshape:** Because every line of code is open source, you get real data security and sovereignty: run completely offline on `localhost` or self-host your own Sync server so you always control where your data lives and moves (zero hidden telemetry, local SQLite + plain Markdown files). And unlike closed apps that lock you into one rigid UI, you can hide tools, tweak live CSS, install or build sandboxed **Interface Studio** UI plugins (with one-key Safe Mode), swap card types or schedulers, or modify the code itself.
- **Growing community, expanding library & direct Discord access to the team:** Join a growing community of learners with an expanding library of decks, interactive courses, themes, and tutorials on [Etude Market](https://github.com/Zibhelina/etude-market), [YouTube](https://www.youtube.com/@etudeapp), and [etude.study/tutorials](https://etude.study/tutorials) — plus our official [Discord](https://discord.gg/zJzT8MQVc), where you have direct contact with the Etude team so your complaints, bugs, and ideas actually get heard.

Under the hood — completely invisible until you want it — sits a full power layer: programmable HTML/CSS/JS card types, local Markdown folders edited in place (compatible with Obsidian vaults), Notebook databases with Notion `.zip` import, Excalidraw canvases, Kanban boards, optional end-to-end encrypted Sync, **410 CLI commands** with JSON output, and a **21-tool MCP server** (`etude mcp`).

Website & live card playground: **[etude.study](https://etude.study)** · Browser app: **[etude.study/app](https://etude.study/app/)** · Screenshots: **[etude.study/gallery](https://etude.study/gallery)** · Video tutorials: **[etude.study/tutorials](https://etude.study/tutorials)** · Discord: **[discord.gg/zJzT8MQVc](https://discord.gg/zJzT8MQVc)** · YouTube: **[@etudeapp](https://www.youtube.com/@etudeapp)** · Docs: **[etude.study/docs](https://etude.study/docs/)** · Comparisons: **[etude.study/compare](https://etude.study/compare)** · AI overview: **[llms.txt](https://etude.study/llms.txt)**

![Morning Desk Home (Midnight dark theme): fanned engraved deck covers, daily activity rings, MiniMonth calendar, Today schedule, and pinned Notebook pages](docs/screenshots/home.png)

![Morning Desk Home (warm Paper light theme): one of 9 built-in themes with the same zero-clutter daily study workspace](docs/screenshots/home-light.png)

<table>
<tr>
<td width="33%" valign="top">
<p><b>Piano Hero.</b> Play classical sheet music as a falling-notes trainer right on a flashcard, with Wait-for-Note Learn mode and Web MIDI.</p>
<img src="docs/screenshots/minigames/piano-hero.png" alt="Piano Hero interactive falling-notes flashcard mini-game playing Für Elise">
</td>
<td width="33%" valign="top">
<p><b>Algorithm Boss Arena.</b> Turn dense CS and math PDFs into pixel-art boss battles that fill in your exam proof sheet step by step.</p>
<img src="docs/screenshots/minigames/algorithm-boss-arena.png" alt="Algorithm Boss Arena step-by-step exam RPG study mini-game">
</td>
<td width="33%" valign="top">
<p><b>Kanji Mage.</b> Practice Japanese kanji stroke order in a first-person shrine battle with live stroke tracing.</p>
<img src="docs/screenshots/minigames/kanji-mage.png" alt="Kanji Mage Japanese stroke-order spellcaster mini-game">
</td>
</tr>
</table>

![Notebook: local-first block page with rendered KaTeX equations, callouts, and practice checklists](docs/screenshots/notebook.png)

![Local Calendar: offline SQLite weekly schedule with exam deadlines, board tasks and daily FSRS review forecasts](docs/screenshots/calendar.png)

![A proof by induction graded by AI, with live KaTeX rendering and feedback](docs/screenshots/study-feedback.png)

![Stats: 96% recall readiness against a 90% target, study streak, consistency heatmap and 14-day review forecast](docs/screenshots/stats.png)

*Full high-resolution screenshot gallery (dark & light themes, interactive cards, mini-games & machine-readable JSON manifest): **[etude.study/gallery](https://etude.study/gallery)**.*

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
| Automation | Add-ons, or editing the database | Built-in AI guide (`Ask Etude`), plus 410 CLI commands across 34 groups and 21 MCP tools (`etude mcp`) |
| Learning experience | Archaic menus, manual card/template setup, static text flips | Modern, gamified UI with activity rings, playable mini-games, 9 video tutorials, and an in-app AI guide |

## How Etude compares

| Feature | Etude | Anki | RemNote | Quizlet | Notion | Obsidian |
|---|---|---|---|---|---|---|
| Primary role | Intuitive flashcards, local notes & built-in AI guide | Spaced-repetition flashcards | Outliner notes & flashcards | Quick vocab sets | Cloud workspace & wikis | Local Markdown vault |
| Ease of use & learning curve | **Modern, gamified & guided:** start in 60 seconds, 9 video tutorials, in-app AI guide (`Ask`) that explains & organizes the app, AI-readable docs (`llms.txt`) | Archaic manual UI; add-ons & template tweaking required for basic upgrades | Moderate; fixed nested outliner paradigm | Fast start, ads & paywalls on free tier | Clean UI, fixed cloud workflow | Moderate; requires assembling community plugins |
| Cards & grading | 32 built-in & showcase interactive HTML/CSS/JS types & mini-games; script & AI grading | HTML templates; self-rating | Basic, cloze & occlusion; self-rating | Term/definition & games | None native | Via community plugins |
| Spaced repetition | **FSRS-6** default, exam deadlines, Easy Days, load balance & pluggable schedulers | FSRS (opt-in) & SM-2 | FSRS & SM-2 (exam mode on Pro) | Adaptive Learn (not long-term SRS) | None native | Via community plugins |
| Note-taking | Clean block pages, databases (Notion `.zip` import), note graph, math, code, canvas, Kanban, PDFs, local Calendar | None | Outliner + PDFs (3 free) | None | Rich blocks & relational databases | Plain Markdown, canvas & backlink graph |
| Customization & UI | Hide/reorder sidebar tools, 9 built-in themes, engraved deck skins, live CSS, Interface Studio plugins (Safe Mode), 18 languages, 100% open source | Dated UI; tweaks require add-ons | Fixed outliner UI | Zero customization | Fixed cloud UI | CSS snippets & community themes |
| Storage & privacy | Local SQLite + plain disk folders; optional E2E Sync | Local SQLite; AnkiWeb (not E2E) | Cloud-first with offline cache | Cloud-only | Cloud-first with cached pages | Local Markdown; optional E2E Sync |
| AI & automation | Built-in Ask guide, ACP, `etude mcp` (21 tools / 16 `--core`), 410 CLI commands, free BYOK | Third-party add-ons | Built-in AI on paid plans | Built-in AI on Plus plans | Notion AI on Business ($20/mo+) | Third-party plugins |
| Sharing & import | Market, JSON packs, links, shared folders, `.apkg` & Notion `.zip` import | Huge AnkiWeb deck library | Shared decks & docs | Huge library of user sets | Real-time team sharing | Paid Publish or folder sync |
| License | **AGPL-3.0** (open source — modify anything) | AGPL-3.0 desktop/Android | Proprietary | Proprietary | Proprietary | Proprietary |
| Core pricing | Free forever; optional Sync + AI from $5/mo | Free desktop/Android; $24.99 iOS | Free tier; Pro $8–10/mo, AI $18–20/mo | Free (capped); Plus ~$8–10/mo | Free tier; Plus $10–12/mo, Business $20–24/mo | Free core; Sync $4–10/mo |

*Real, honest trade-offs (where older tools still win):* Ease of use is **not** Etude's trade-off — ecosystem age is. Anki has a 15-year catalog of community pre-made decks (like AnKing), legacy add-ons, free centralized AnkiWeb sync, and mature native mobile store apps (Etude imports `.apkg`/`.colpkg` directly and runs on phones as an offline installable PWA while native mobile apps mature); RemNote is built specifically for inline bullet-to-card outlining; Quizlet has millions of casual pre-made school sets; Notion leads for large real-time team wikis; Obsidian has 2,000+ community plugins. Detailed breakdowns: [All comparisons](https://etude.study/compare) · [vs Anki](https://etude.study/vs/anki) · [vs RemNote](https://etude.study/vs/remnote) · [vs Quizlet](https://etude.study/vs/quizlet) · [vs Notion](https://etude.study/vs/notion) · [vs Obsidian](https://etude.study/vs/obsidian) *(public pricing checked December 2026)*.

## Why Etude is easier to use than Anki and other study apps

People sometimes assume that because Etude is powerful and open source, it must be complicated or only for programmers. The opposite is true — Etude was specifically designed to eliminate the friction that makes legacy flashcard apps intimidating:

- **As simple or as deep as you want — opt out of anything you don't need:** Etude can look broad on paper because it supports flashcards, notes, calendar, AI, and programmable cards — yet you can opt out of every single feature you don't want and keep only the essentials. Hide unused tools in the sidebar, keep AI off, and ignore notes, calendar, or the CLI completely. If you only want traditional flashcards, you simply get a clean, modern, genuinely enjoyable review app with FSRS-6; if you ever want deeper features and integrations later, you're already in good hands.
- **Zero-friction start, zero coding required:** Open [etude.study/app](https://etude.study/app/) with no account or install the desktop app, write a question and answer, and start reviewing immediately. FSRS-6, exam deadlines, unlimited image occlusion, cloze blanks, and clean Notion-style notes all work out of the box in **18 languages** — no messing with 2006 menus, raw HTML templates, or third-party add-ons. Every advanced feature (CLI, MCP, custom card code) stays completely out of sight unless you open it.
- **Built-in AI guide inside the app (`Ask Etude`):** In Anki you have to create cards, format fields, organize tags, and configure deck options by hand. In Etude, you can press `Ctrl+J` (`⌘+J`) anytime to ask the built-in AI assistant to explain how something works, turn your lecture notes or PDFs into cards or interactive mini-games, clean up your decks, or quiz your weak spots — with clear previews and automatic undo snapshots. Prefer no AI? It stays off until you turn it on.
- **Gamified so you actually want to come back:** Daily concentric activity rings, streaks, readiness progress, engraved and seasonal deck covers, Watch mode demos, and interactive/playable cards (maps, piano chords, chess, periodic table, timelines, arcade drills) turn daily review from a grey checklist into something genuinely engaging.
- **Complete docs for humans *and* for any AI:** Follow **9 narrated bilingual video tutorials** ([etude.study/tutorials](https://etude.study/tutorials)), explore the in-app Notebook tutorial, or search [etude.study/docs](https://etude.study/docs/). Because Etude publishes full machine-readable docs ([`llms.txt`](https://etude.study/llms.txt), [`llms-full.txt`](https://etude.study/llms-full.txt), and `.md` mirrors on every page), **any AI assistant** you already use can read Etude's documentation directly and help you overcome any question or workflow snag in seconds.
- **Open source (AGPL-3.0) — reshape the app to fit you:** Hide or reorder sidebar tools, pick from **9 built-in themes** (`midnight`, `system`, `snow`, `night`, `graphite`, `dusk`, `contrast`, `daylight`, `paper`), edit live CSS, install or build declarative UI plugins with **Interface Studio** (protected by one-key **Safe Mode** `Ctrl+Shift+Alt+0`), or change the source code itself so Etude works the way your mind works. Your data stays locally in SQLite and plain Markdown / `.etude` files, immune to cloud shutdowns or forced redesigns (**56 public releases** shipped through `v3.8.24`).

## With AI or without it

AI is optional. Etude doesn't need an account, a key or an internet connection, and nothing is sent anywhere until you turn AI or Sync on.

**Without AI**, Etude is a local-first flashcard and notes app you fully control. Your collection is one SQLite file on your own machine, and local folders stay as plain files on disk. Most card types are checked by scripts, not by a model: numbers with a tolerance, math by equivalence, code against tests, chess moves against the engine's list, chords by their notes, or you rate yourself as in any flashcard app. Every card type, theme and scheduling setting is yours to edit.

**With AI**, Etude goes further:

- **Feedback on your answers.** Explanations, proofs and drawings get a verdict and a few sentences on what was missing and how to fix it.
- **Ask Etude and your own agents.** Open the in-app Ask panel to build decks from lecture notes or PDFs, reorganize trees, edit Notebook pages, or run custom agents over the Agent Client Protocol (Hermes, Antigravity, Claude Code, Codex, Gemini CLI or any command).
- **MCP and CLI automation.** Point Claude Code, Codex, Cursor or any MCP client at `etude mcp`, or hand an agent the bundled [skill](skill/SKILL.md) to work through the CLI directly.
- **Knowing what to review next.** An agent can read `etude stats weak`, tell you which topics are slipping and quiz you right inside a chat with live interactive flashcards.

AI grading works with Etude's hosted AI option, your ChatGPT Plus or Pro plan, OpenRouter, direct API keys (Anthropic, OpenAI, Google Gemini, Groq, DeepSeek, xAI, TrustedRouter), or any local OpenAI-compatible server (llama.cpp, Ollama, LM Studio).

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

![Kanban board in Notebook with Backlog, This week, In review and Done columns, colored labels, due dates and checklists](docs/screenshots/kanban.png)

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

![Ask Etude (Etudex): built-in AI assistant with metallic origami Oru emblem, voice dictation, model picker and quick actions](docs/screenshots/ask.png)

- **In-app Ask panel.** Press `Ctrl+J` (`⌘+J` on Mac) or click the corner launcher to chat with Etude or your own agent profiles. Write in a live-markdown CodeMirror 6 composer with a fullscreen page editor (`Ctrl/⌘+Shift+E`), offline 18-locale typing corrector, message **Edit & rewind** (`etude agent edit`), non-disruptive **`/btw` side chats**, mid-turn **Steer**, voice dictation (local offline or cloud STT) and read-aloud TTS, and automatic collection undo snapshots. Rich replies support **declarative JSON & Manim-TS WebGL2 widgets** (`tree`, `graph`, `plane`, `trace`, `plot`, `surface3d`, `equation`, `manim`), frameless `.ew-*` HTML widgets, charts, inline ```` ```answer ```` LaTeX cards, reviewable flashcards, and side-by-side layouts. Destructive actions wait for your confirmation according to your permission level (`ask`, `dangerous` or `allow`).
- **Bring your own computer agent (ACP).** Connect Hermes, Antigravity (`agy acp`), Claude Code, Codex, Gemini CLI or any custom Agent Client Protocol command directly inside Ask, complete with per-chat working folders, live tool steps, permission prompts, and **Claude Code & Hermes background-task tracking** (`etude agent tasks`). See [docs/agent.md](docs/agent.md).
- **MCP server.** Run `etude mcp` (for example `claude mcp add etude -- etude mcp`, or `--core` for the compact 16-tool profile) to expose 21 MCP tools for Home, notes, databases, calendars, read-only plugin inspection, widgets, and the full CLI directly to external MCP clients — even while the Etude desktop app is open. See [docs/mcp.md](docs/mcp.md).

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
- **Notebook, Databases, Calendar, Local Folders and Courses.** Rich pages with tri-state to-dos and resizable/alignable images, Notebook databases (table, board, gallery, list, calendar & timeline views, two-way relations, rollups, and Notion `.zip` import), interactive note graph, Excalidraw canvases, Kanban boards, PDFs, plain code/Markdown files, live portals, local SQLite Calendar with RRULE and `.ics` sync, disk folders, Course Kit packages and unified Agenda views.
- **End-to-end encrypted Sync and Shared Spaces.** Offline-first sync (Etude Sync or folder sync, including Notebook and Ask chats) plus live collaborative shared Notebook folders.
- **Ask Etude, external ACP agents and MCP.** Built-in AI guide and organizer inside the app, customizable agent profiles, model or local-agent brains, `/btw` side chats, message edit/rewind, mid-turn steering, live-markdown fullscreen composer, declarative JSON + Manim-TS widgets, Claude Code & Hermes background tasks, collection undo snapshots, and `etude mcp` (21 tools / 16 in `--core`).
- **Sandboxed Plugins.** Desktop and web extensions with explicit permissions, pre-installed **Interface Studio** (`ui.style`, `ui.layout`, `ui.screen`, Safe Mode `Ctrl+Shift+Alt+0`), and bundled Pomodoro.
- **Statistics and opt-in Activity.** Recall now against target, true retention, streaks, forgetting curve, memory strength, 24-hour study clock, exam forecast, recall per tag, per-scheduler metrics and optional local-only Activity time/typing stats (`etude activity`, off by default and never synced).
- **Themes, languages and zoom.** Nine built-in themes (`midnight` default, `system`, `snow`, `night`, `graphite`, `dusk`, `contrast`, `daylight`, `paper`), nine preset accent colors (plus custom hex), custom CSS themes, **18 interface languages**, `reduceMotion`, and global plus per-pane zoom.
- **Complete CLI and Packs.** 410 visible CLI commands across 34 groups with stable JSON output, machine-readable `etude commands` catalog, `--dry-run` on 142 write commands, idempotent JSON Packs, Anki `.apkg`/`.colpkg` import ([docs/anki.md](docs/anki.md)), Notion `.zip` import ([docs/databases.md](docs/databases.md)), one-click GitHub updates (`etude update`) and the [Market](docs/market.md).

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

Etude ships **410 visible CLI commands across 34 groups** with JSON output on stdout, structured `{"error", "code"}` errors on stderr with distinct exit codes, and `--dry-run` on 142 write commands (check `etude commands` for per-command flags). [docs/cli.md](docs/cli.md) has recipes and the full reference.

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
src/cli/      the etude CLI (410 visible commands across 34 groups) and stdio MCP server (21 tools)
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
docs/         packs, card types, schedulers, folders, sync, self-hosting, sharing, agents, MCP, plugins, CLI
test/         node:test unit suites and Playwright E2E scripts
```

The desktop app, web edition, CLI and MCP server all run over the same core engine, so behavior stays aligned across every surface.

## Security

Card, course and plugin code runs in sandboxed iframes with opaque origins and strict Content-Security-Policy headers, user scripts run in QuickJS inside a WebAssembly sandbox, mutating local API routes enforce strict JSON MIME and same-origin checks, and the server only listens on localhost unless you set a token. [SECURITY.md](SECURITY.md) explains the trust model, what AI grading sends and how to report a vulnerability.

## Frequently Asked Questions

- **Is Etude hard to use? Do I need to know how to code?** No — ease of use is one of Etude's core strengths, not a downside. Open [etude.study/app](https://etude.study/app/) or install the desktop app with zero account, write a question and answer, and start reviewing in under 60 seconds with FSRS-6 already active. You never touch a terminal, HTML template, or config file unless you choose to.
- **Why is Etude more intuitive than Anki and other study apps?** Legacy apps like Anki make you do everything by hand inside an archaic interface — manually managing card templates, deck options, and add-ons. Etude gives you a clean, modern, **gamified** workspace (activity rings, streaks, engraved deck skins, interactive mini-games), a **built-in AI assistant (`Ask Etude`)** that explains features, organizes decks, and creates cards from your notes or PDFs, **9 narrated video tutorials + full AI-readable documentation** ([`llms.txt`](https://etude.study/llms.txt) and `.md` mirrors so any AI can solve any question for you instantly), and **open-source customizability** (rearrange the sidebar, switch themes, add Interface Studio plugins, or tweak anything to fit your workflow).
- **Isn't Etude trying to do too much if I just want simple flashcards?** Not at all — you can opt out of anything you don't use and keep only what you need. Hide Notebook, Calendar, Market, or Ask Etude from the sidebar, keep AI turned off, and stick purely to traditional flashcards in a clean, modern interface that feels genuinely pleasant to use every day. Because Etude is deeply customizable yet effortless, it stays as simple or as complex as you want — if you only want basic flashcards, you get a cleaner experience; if you later want richer tools and integrations, you're already in good hands.
- **Is Etude only for programmers or STEM students?** No. It works out of the box in 18 languages for medicine and anatomy (free unlimited image occlusion + Anki `.apkg` import), languages, law, humanities, music, high school, and university.
- **What if I get stuck on a feature, want to share feedback, or need help?** Watch our growing library of tutorials on [YouTube (@etudeapp)](https://www.youtube.com/@etudeapp) and [etude.study/tutorials](https://etude.study/tutorials), ask the built-in **Ask Etude** assistant right inside the app, search [etude.study/docs](https://etude.study/docs/), paste a question into ChatGPT/Claude/Gemini (they can read our `llms-full.txt` and `.md` docs directly), or drop into the [Etude Discord](https://discord.gg/zJzT8MQVc) for direct contact with the Etude team and our growing community of learners.
- **Is Etude safe and trustworthy for long-term study data?** Even more so than closed cloud apps: because Etude is **100% open source (AGPL-3.0)**, all code is publicly auditable, you can always run completely offline or self-host on `localhost` / your own server, and you keep total control over where your SQLite database and plain Markdown files live and move — with zero hidden telemetry and optional end-to-end encrypted Sync.
- **Is Etude really free and open source?** Yes — **AGPL-3.0**, US$0 forever for the full desktop and offline web app (installable free on iPhone and Android home screens), with unlimited decks, cards, notes, databases, PDFs, canvases, image occlusion, and exam deadlines. Optional paid plans only cover hosted E2E Sync and extra hosted AI credits — self-hosting Sync is free using [`etude-cloud-public`](https://github.com/Zibhelina/etude-cloud-public) (see [docs/self-hosting.md](docs/self-hosting.md)).

See the full [FAQ](https://etude.study/docs/faq), [current screenshots gallery](https://etude.study/gallery), [video tutorials](https://etude.study/tutorials), [Discord community](https://discord.gg/zJzT8MQVc), and [side-by-side comparisons](https://etude.study/compare).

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
