---
title: Frequently Asked Questions
description: Direct answers to common questions about Etude: whether it is hard to use, whether coding is required, how it compares in intuitiveness to Anki, Obsidian, RemNote, Notion, and Quizlet, its free open-source license, offline mode, privacy, Sync, and AI.
section: Start here
order: 5
schema: faq
last-updated: 2026-12-12
---

Direct, honest answers about how easy Etude is to use, whether you need any technical background, what is free, how it compares to other study apps, and how privacy and Sync behave.

## Ease of Use & Everyday Students

### Is Etude hard to use?

No. Etude is built to feel simple, calm, and intuitive from the first minute — you install a normal desktop app (macOS, Windows, or Linux) or open [etude.study/app/](../app/) straight in your browser with no account, land on **Home / Morning Desk (`/start`)**, click **New deck**, add a card, and start reviewing. You never need to hunt for add-ons, read a manual, or tweak algorithm settings just to study. On first launch, Etude asks what you want to focus on (**5 workspace presets:** *Full Study*, *Simple Flashcards*, *Note-Taking*, *Calendar*, or *AI Agents*) and your comfort level (*Simple*, *Standard*, *Tinker*), and every step is skippable. Pick *Simple Flashcards* and everything else stays hidden until you want it; you can also customize which of the **10 desktop sidebar items** appear, pick any of **5 startup home screens** (`/start`, `/`, `/notes`, `/agents`, `/agenda`), or switch between **18 interface languages** and **9 built-in themes** (`midnight` default).

### Do I need to know how to code (or use the terminal) to use Etude?

No — **zero coding is required, ever**. You create decks, write front-and-back flashcards, fill-in-the-blank (cloze), multiple choice, matching, image occlusion, and Notion-style notes purely by clicking and typing. You never need to open a terminal, edit HTML/CSS/JSON, write scripts, or self-host a server. Features like custom HTML/JS card types, the CLI, and MCP exist under the hood for people who want to tinker or automate, and stay completely invisible to everyday students. Even if you want an interactive card or study mini-game without coding, you can install ready-made ones in one click from **Etude Market** or describe what you want in plain English to **Ask Etude**.

### Is Etude only for programmers or STEM students, or does it work for regular students?

Etude is built for **all students**, not just computer science or STEM majors. Everyday `basic` (front/back), `cloze` (fill-in-the-blank), `typed`, `mcq`, `match`, `order`, and `occlusion` (image occlusion) cards work out of the box alongside a clean block-based Notebook for:

- **Medicine, biology, and anatomy:** Unlimited free image occlusion, FSRS-6 spaced repetition, exam-date deadlines, and direct `.apkg` import for decks like AnKing.
- **Languages:** Vocabulary, audio, typed-answer checks, cloze deletions, and optional handwriting/kanji practice.
- **Law, history, humanities, and high school / undergrad classes:** Clean Notion-style lecture notes, PDF reading, timelines, Kanban boards, and optional AI feedback on written explanations or essays.
- **Math, physics, chemistry, music, and CS:** Everything above plus interactive cards (algebraic equivalence, freshly generated numbers, periodic table, piano chords, code tests) whenever you want them.

### Is Etude more intuitive than Anki, Obsidian, RemNote, Notion, or Quizlet?

For most everyday students who want an app that simply works out of the box, yes — while being honest about where each older tool still shines:

- **More intuitive than Anki:** Clean modern light/dark interface in 18 languages, **FSRS-6** enabled by default (no buried deck options), built-in image occlusion, stats, heatmaps, and exam-date scheduling without installing a pile of third-party add-ons.
- **More intuitive than Obsidian for studying:** You get a visual Notion-style block editor, Excalidraw canvases, Kanban boards, PDFs, and native FSRS-6 flashcards right away without learning raw Markdown syntax or gluing together community plugins — while still keeping plain Markdown files on your own disk.
- **Simpler than RemNote:** Clean document pages instead of forcing every note into dense nested bullet outlines, with unlimited PDFs, image occlusion, and exam deadlines included free.
- **As clean as Notion, without cloud friction:** Familiar `/` block commands, headings, callouts, toggles, columns, and tables — except it opens instantly 100% offline with zero account, no 5 MB upload cap, and built-in spaced-repetition flashcards.
- **As fast to start as Quizlet, with no ads or paywalls:** Open [etude.study/app/](../app/) in seconds with no sign-up, zero ads, unlimited study modes, and true long-term spaced repetition instead of short-term cramming.

### Do I need to configure FSRS or tweak complex settings before studying?

No. **FSRS-6** is already turned on by default with proven settings (plus optional collection-wide FSRS defaults, **Easy Days**, load balancing, warm-up queues, and non-destructive backlog spreading whenever you want them) so you can start reviewing immediately. If you have an upcoming test, simply pick the exam date on your deck and Etude automatically paces your reviews so every card peaks before test day — no math, no filtered decks, and no manual tuning required.

### Do I have to use AI, create an account, or self-host a server?

No to all three. Etude works **100% offline** with **no account**, **no API key**, and **no server setup** — just download the app or open the web app and study. AI is turned off by default and nothing leaves your device unless you explicitly turn on AI or Sync. Every self-graded and script-graded card type (`basic`, `typed`, `cloze`, `numeric`, `math`, `mcq`, `match`, `order`, `occlusion`, JavaScript `code` tests, and all 20 showcase types), FSRS-6 scheduling, the Notebook, local folders, Courses, Calendar, and Agenda all work 100% offline.

## General, Licensing & Long-Term Safety

### Is Etude really free and open source — are there any ads or hidden paywalls?

Yes, it is genuinely free and open source (**GNU Affero General Public License v3.0 / AGPL-3.0**) with **zero ads, zero tracking, and zero study paywalls**. The full desktop apps (macOS, Windows, Linux), offline web app, CLI, MCP server, and sync server are **free forever** with unlimited decks, cards, Notebook pages, PDFs, Excalidraw canvases, Kanban boards, image occlusion, exam-date scheduling, custom card types, Anki imports, and bring-your-own-key / local AI. Optional paid [Etude Sync](../sync) plans (starting at US$5/month or US$40/year) only exist to fund hosted end-to-end encrypted cloud storage and hosted AI credits — and you can self-host Sync or sync via a shared folder for US$0.

### Isn't Etude newer than Anki or Notion — what if the project changes or I want to leave?

Etude is built so you are **never locked in**, even if the website disappeared tomorrow:

- **Local files you own forever:** Your decks live in a standard local SQLite file (`~/.etude/etude.db`) with one-click open JSON export, and local Notebook folders stay as ordinary plain Markdown (`.md`) and `.etude` files right on your disk (readable in Obsidian, VS Code, or any text editor). Nothing is trapped in a proprietary cloud.
- **Open source (AGPL-3.0) with active velocity:** The complete source code — including the Sync server — is public on GitHub under AGPL-3.0, with **45 public tagged releases shipped in 7 weeks** (`v2.0.0` through `v3.8.13`), 1,000+ automated tests, and public changelogs.
- **No forced destructive redesigns:** Every layer is user-swappable: **5 workspace presets**, **5 startup home choices**, right-click hiding across **10 sidebar items**, **9 built-in themes** (`midnight` default), a live CSS editor, remappable shortcuts, declarative UI plugins (**Interface Studio** for `ui.style`, `ui.layout`, and `ui.screen` with one-key **Safe Mode** `Ctrl+Shift+Alt+0` or `?safe-ui=1`), editable card types, pluggable schedulers (`fsrs`, `drill`, `leitner`, or `schedule.js`), and any AI provider (or none). Etude's core update principle is widening user flexibility and ownership rather than forcing one rigid workflow.

### What platforms does Etude support — and can I use it on iPhone or Android for free?

Etude ships native desktop installers for **macOS** (Apple Silicon and Intel), **Windows**, and **Linux** (`.deb`, `.rpm`, and `AppImage`), plus a free, offline-capable **Web App** at [etude.study/app/](../app/) that runs the full SQLite/FSRS-6 engine in WebAssembly. On **iPhone, iPad, and Android**, open `etude.study/app/` and tap **Add to Home Screen** to use Etude offline for **US$0** (no US$24.99 fee like AnkiMobile), or connect to your desktop `etude serve --host 0.0.0.0 --token ...` over LAN or Tailscale. Note that opening local folders directly from disk is desktop/`etude serve` only, and dedicated native app-store mobile clients are not published yet — if a mature native mobile app is a hard requirement today, AnkiDroid, AnkiMobile, or Obsidian are still further along on phones.

## Comparisons

### How does Etude compare to Anki?

Etude uses the same **FSRS-6** algorithm (via `ts-fsrs` and `fsrs-rs` optimization) and imports Anki `.apkg`/`.colpkg` decks with history, while lowering the day-one barrier with **Home / Morning Desk (`/start`)**, a clean interface in **18 languages**, **5 workspace presets** (including *Simple Flashcards*), instant zero-account browser use, right-click sidebar simplification, **9 built-in themes** + **Interface Studio** UI plugins (with Safe Mode), collection-wide FSRS defaults + Easy Days + non-destructive backlog spreading, programmable interactive card types (math equivalence, code tests, generators, piano, chess, maps), exam-date deadline pull-in, optional AI grading, a built-in Notebook (with interactive image resize/align, direct side-by-side columns, and tri-state to-dos) and **local SQLite Calendar**, **381 CLI commands across 32 groups**, and a **19-tool MCP server**. **Where Anki still wins:** Anki has a 15-year catalog of massive shared decks (like AnKing), legacy add-ons, free centralized AnkiWeb sync, and mature native iOS/Android apps. See the full [Etude vs Anki](../vs/anki) breakdown.

### How does Etude compare to RemNote?

Both combine notes and spaced repetition, but Etude is open source (AGPL-3.0), local-first (SQLite + plain Markdown folders on disk), and puts zero paywalls on PDFs, image occlusion, exam deadlines, or custom card types. **Where RemNote still wins:** RemNote specializes in an indented outliner where every bullet automatically becomes an inline flashcard, and offers mature native mobile apps out of the box. See [Etude vs RemNote](../vs/remnote).

### How does Etude compare to Notion?

Etude gives you a clean, Notion-style block editor (toggles, callouts, interactive image resize & alignment, direct side-by-side column drag, tri-state `- [/]` to-dos, tables, KaTeX math, runnable code, Kanban boards, PDFs) stored locally on your own disk with built-in FSRS-6 flashcards, a local Calendar, and no subscription required. **Where Notion still wins:** Real-time multi-user team wikis, relational databases with complex linked views, and company-wide workspace administration. See [Etude vs Notion](../vs/notion).

### How does Etude compare to Obsidian?

Etude opens your existing local Markdown folders (including an Obsidian vault) directly in place without copying, supports `[[wikilinks]]`, `![[embeds]]`, `#tags`, callouts, YAML frontmatter, and `$math$`, and adds a visual Notion-style block editor (`.etude` pages) plus native FSRS-6 spaced repetition out of the box. **Where Obsidian still wins:** Pure-Markdown minimalism paired with 2,000+ community plugins and mature native mobile apps. See [Etude vs Obsidian](../vs/obsidian).

### How does Etude compare to Quizlet?

Etude is completely free, ad-free, offline-capable, and built around real long-term spaced repetition (FSRS-6) plus programmable cards and easy deck sharing via Etude Market, JSON packs, and links. **Where Quizlet still wins:** Millions of pre-made casual school vocabulary sets ready for quick lookup. See [Etude vs Quizlet](../vs/quizlet).

## Sync, Privacy & Self-Hosting

### How does Etude Sync work, and is it end-to-end encrypted?

Etude Sync is offline-first: every device keeps a complete local copy and exchanges encrypted events and blobs when online. With a **Sync password**, it is strictly end-to-end encrypted (**AES-256-GCM** with **Argon2id** key stretching and a 240-bit recovery key): your card text, answers, reviews, media, deck names, and synced local folders are encrypted on your device before upload, so the server only stores ciphertext. If you choose passwordless sync (`server` mode), data still travels and rests encrypted, but the server wraps the vault key for convenience (not end-to-end); you can upgrade to a Sync password anytime in **Settings → Sync**. Paid plans start at **Basic** (US$5/mo or US$40/yr for 2 GB + 5,000 AI credits/mo), **Plus** (US$10/mo or US$80/yr for 20 GB + 20,000 credits/mo), and **Max** (US$20/mo or US$160/yr for 100 GB + 60,000 credits/mo). See [Etude Sync](../sync).

### Can I self-host Sync or sync without paying?

Yes, in two ways. First, Etude's sync server is open source (AGPL-3.0), so you can run it on your own machine or VPS with no storage limits and zero fees. Second, on desktop computers you can use **shared-folder Sync** (via Syncthing, Dropbox, iCloud, or a network drive): Etude writes the same password-encrypted event files and blobs into a shared folder with no account and no server at all.

### Where are my files stored, and can I open an Obsidian vault?

Your collection lives in a single SQLite file at `~/.etude/etude.db` (configurable via `ETUDE_HOME` or `ETUDE_DB`) alongside a sibling `media/` directory. Local folders opened in Notebook stay untouched in their original location on disk — nothing is imported or duplicated. You can open an Obsidian vault with **Open a folder from this computer…** or `etude folder open ~/vault`, edit the same `.md` files in both apps, and see outside edits merge live. See [Local Folders & Plain Files](local-folders).

### What happens to my data if I cancel Sync?

Nothing on your devices changes. Every device keeps its full local collection and continues working offline forever. Sync remains active through the end of your paid billing period, after which the encrypted copy on Etude's server is retained for 90 days before deletion.

## AI Providers & Grading

### Can I use my own OpenAI, Anthropic, Gemini, or OpenRouter key — or Ollama locally?

Yes, and bring-your-own-key (BYOK) is **free on every plan**. In **Settings → AI**, you can connect:

- **ChatGPT Plus or Pro** (OAuth sign-in using your plan's included usage, no API key needed)
- **OpenRouter** (default API preset) or direct API keys for **Anthropic, OpenAI, Google Gemini, Groq, DeepSeek, and xAI**
- **Local models** via any OpenAI-compatible endpoint (**Ollama**, **llama.cpp**, **LM Studio**) for 100% offline AI grading

API keys are stored locally in `~/.etude/.env` (mode `600`), never written to the SQLite database, and never synced.

### How do hosted Etude AI credits work?

Every free Etude account receives **1,000 welcome AI credits** (one-time) plus **100 credits/month** with no credit card required. Paid Sync plans include 5,000 to 60,000 monthly credits, and non-expiring prepaid packs are available (10,000 credits for US$5 or 50,000 credits for US$20). Each credit equals US$0.0001 of model cost (minimum 1 credit per call). Because hosted credits must be metered, Etude AI requests route through Etude's server to OpenRouter without storing your cards or answers; use BYOK or local models if you prefer direct device-to-provider traffic.

## Studying, Scheduling & Migration

### How do exam deadlines work with FSRS-6?

When you set an ISO `deadline` on a deck or preset, Etude guarantees no card is scheduled past `deadline - deadlineMargin` (12 hours before the exam by default). If FSRS-6 computes a due date beyond that cutoff, Etude pulls the card in to `min(halfway between now and deadline, deadline - deadlineMargin)`. Even cards you already know well get one final review before test day, and every deck deadline appears automatically in **Agenda**. See [Spaced Repetition (FSRS-6) & Exam Deadlines](scheduling).

### Can I import my Anki decks with review history?

Yes. Import `.apkg` or `.colpkg` files from **Library → Import** or `etude anki import <file>`. Notes, cards, templates, CSS, tags, media, presets, built-in and Enhanced image occlusion, review logs (`revlog`), and FSRS stability/difficulty all come across. Re-importing updates items in place without duplicating reviews or overwriting progress made in Etude. See [Migrating from Anki](anki-migration).

### Can I practice calculations or coding without memorizing fixed answers?

Yes. Any item can include a sandboxed JavaScript `fields.generator` that runs with a fresh random seed on each review, generating new numbers, circuits, graphs, or problem parameters every time while recording the seed so any variant is reproducible. For math, the `math` card type checks algebraic equivalence (`x(x+1)` equals `x^2+x`), and for JavaScript, `code` runs hidden unit tests inside a QuickJS sandbox. See [Built-in & Interactive Card Types](card-types).

## Automation & AI Agents

### How do AI agents connect to Etude (MCP, CLI, and ACP)?

Etude offers three native integration layers:

1. **MCP server (`etude mcp`):** Connects Claude Code (`claude mcp add etude -- etude mcp`), Codex, Claude Desktop, Cursor, Windsurf, Zed, and VS Code over stdio with **19 structured tools** (**15** in `--core` / `ETUDE_MCP_PROFILE=core`, **9** in `--read-only`): `home_summary`, Notebook tools (`notes_read`, `notes_patch`, `notes_canvas`, `notes_kanban`, `notes_view`, etc.), local Calendar (`calendar_read`, `calendar_write`), read-only plugin inspection (`plugins_info`), Widget UI Kit (`widget_ui`), plus `etude_help` and `etude_run` for the entire CLI — even while the desktop app is open.
2. **CLI (`etude`):** **381 visible commands** (394 total) across **32 groups** with structured JSON stdout, `--dry-run` on **124** write commands, and a machine-readable `etude commands` schema.
3. **In-app Ask & ACP (`Ctrl+J` / `⌘+J`):** Chat with built-in Ask Etude (featuring declarative JSON + **Manim-TS WebGL2** widgets, `/btw` side chats, CodeMirror 6 live-markdown composer, and Ask chat Sync) or plug in external computer agents over the Agent Client Protocol (Hermes, Antigravity, Claude Code, Codex, Gemini CLI, or any custom command) with live tool permissions, Claude Code & Hermes background task tracking, and one-click collection undo snapshots.
