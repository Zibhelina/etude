---
title: Frequently Asked Questions
description: Direct answers to common questions about Etude's open-source license, offline mode, pricing, end-to-end encrypted Sync, self-hosting, AI providers, Anki migration, Obsidian compatibility, and comparisons.
section: Start here
order: 5
schema: faq
last-updated: 2026-12-08
---

Direct, honest answers about how Etude works, what is free, how privacy and Sync behave, and where other tools may still fit better.

## General & Licensing

### Is Etude free and open source?

Yes. Etude's core desktop apps, web app, CLI, MCP server, and sync server are **free forever** and open source under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. There are no feature paywalls: unlimited decks, cards, Notebook pages, PDFs, Excalidraw canvases, Kanban boards, image occlusion, custom card types, Anki imports, and bring-your-own-key / local AI are all free. Optional paid [Etude Sync](../sync) plans (starting at US$5/month or US$40/year) fund hosted encrypted storage and hosted AI credits.

### Does Etude work completely offline without AI or an account?

Yes. Etude requires no account, no API key, and no internet connection. AI is off by default and nothing leaves your device until you explicitly turn on AI or Sync. Every self-graded and script-graded card type (`basic`, `typed`, `cloze`, `numeric`, `math`, `mcq`, `match`, `order`, `occlusion`, JavaScript `code` tests, and all 20 showcase types), FSRS-6 scheduling, the Notebook, local folders, Courses, and Agenda all work 100% offline.

### Is Etude beginner-friendly if I just want simple flashcards (without coding or self-hosting)?

Yes. Etude installs like a normal desktop app (macOS, Windows, Linux) or opens instantly in your browser — you never need to self-host a server, write code, edit templates, or install add-ons:

- **Zero-account instant trial:** Open [etude.study/app/](../app/) straight in your browser (full offline SQLite/WASM engine, no sign-up or install).
- **Works great for everyday memorization too:** Built-in `basic` (front/back), `cloze`, `typed`, `mcq`, and `occlusion` cards work out of the box for languages, vocabulary, medicine, anatomy, and humanities — not just STEM or coding.
- **Adaptive first-run onboarding:** Desktop setup asks what you want to use Etude for (**5 workspace presets:** *Simple Flashcards*, *Note-Taking*, *Calendar*, *AI Agents*, or *Full Study*) and your comfort level (*Simple*, *Standard*, *Tinker*). Picking *Simple Flashcards* shows only decks, browsing, stats, and Market — and every onboarding step is skippable.
- **Non-destructive UI simplification:** Right-click any sidebar item at any time to hide screens you do not use, or switch across **18 interface languages**.
- **Optional AI help:** Free accounts include 1,000 welcome AI credits (+ 100/month), or connect your existing ChatGPT Plus/Pro plan, so you can turn a lecture PDF into flashcards — or generate interactive cards from plain English without touching code.

### How customizable is Etude, and what happens if I dislike a future design change?

Etude is built around two guarantees: **local file ownership** and **user-swappable layers**. Your collection lives locally in SQLite and plain Markdown / `.etude` files on your own disk, so a cloud outage or service change can never lock you out of your data. And unlike traditional software where a forced UI redesign or removed workflow leaves you stuck accepting it, every layer in Etude can be adapted:

- **Workspace & navigation:** 5 workspace presets plus right-click sidebar hiding and customizable keyboard shortcuts.
- **Appearance & layouts:** 7 built-in light/dark themes, a live CSS variable editor, and declarative UI plugins (**Interface Studio**) for custom styles, layouts, and screens — protected by one-key **Safe Mode** (`Ctrl+Shift+Alt+0` or `?safe-ui=1`).
- **Core engines:** Editable HTML/CSS/JS card types, pluggable schedulers (`fsrs`, `drill`, `leitner`, or your own `schedule.js`), and any AI provider (or none).
- **Evolution principle & license:** Etude's updates follow a strict design rule — expanding user flexibility, access, and customization rather than locking users into one rigid workflow (with 32 open-source releases shipped in 6 weeks from `v2.0.0` to `v3.8.0`, licensed AGPL-3.0).

### What platforms does Etude support?

Etude ships native desktop installers for **macOS** (Apple Silicon and Intel), **Windows**, and **Linux** (`.deb`, `.rpm`, and `AppImage`), plus an offline-capable **Web App** at [etude.study/app/](../app/) that runs the full SQLite engine in WebAssembly. On **iOS and Android**, you can install `etude.study/app/` to your home screen as a PWA or connect to your desktop `etude serve --host 0.0.0.0 --token ...` over LAN or Tailscale. Note that opening local folders directly from disk is available on desktop and `etude serve` only (not in the browser/phone edition).

## Comparisons

### How does Etude compare to Anki?

Etude uses the same **FSRS-6** algorithm (via `ts-fsrs` and `fsrs-rs` optimization) and imports Anki `.apkg`/`.colpkg` decks with history, while lowering the day-one barrier with a clean interface in 18 languages, 5 workspace presets (including *Simple Flashcards*), instant zero-account browser use, right-click sidebar simplification, 7 built-in themes + Interface Studio UI plugins (with Safe Mode), programmable interactive card types (math equivalence, code tests, generators, piano, chess, maps), exam-date deadline pull-in, optional AI grading, a built-in Notebook and local Calendar, 356+ CLI commands, and MCP. **Where Anki still wins:** Anki has a 15-year catalog of massive shared decks (like AnKing), legacy add-ons, free centralized AnkiWeb sync, and mature native iOS/Android apps. See the full [Etude vs Anki](../vs/anki) breakdown.

### How does Etude compare to RemNote?

Both combine notes and spaced repetition, but Etude is open source (AGPL-3.0), local-first (SQLite + plain Markdown folders on disk), and puts zero paywalls on PDFs, image occlusion, exam deadlines, or custom card types. **Where RemNote still wins:** RemNote specializes in an indented outliner where every bullet automatically becomes an inline flashcard, and offers mature native mobile apps out of the box. See [Etude vs RemNote](../vs/remnote).

### How does Etude compare to Notion?

Etude gives you a clean, Notion-style block editor (toggles, callouts, 2–3 column layouts, tables, KaTeX math, runnable code, Kanban boards, PDFs) stored locally on your own disk with built-in FSRS-6 flashcards and no subscription required. **Where Notion still wins:** Real-time multi-user team wikis, relational databases with complex linked views, and company-wide workspace administration. See [Etude vs Notion](../vs/notion).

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

1. **MCP server (`etude mcp`):** Connects Claude Code (`claude mcp add etude -- etude mcp`), Codex, Claude Desktop, Cursor, Windsurf, Zed, and VS Code over stdio with direct Notebook tools (`notes_read`, `notes_patch`, `notes_canvas`, `notes_kanban`, `notes_view`, etc.) plus `etude_run` for the entire CLI — even while the desktop app is open.
2. **CLI (`etude`):** 356 commands with structured JSON stdout, `--dry-run` on 116 write commands, and a machine-readable `etude commands` schema.
3. **In-app Ask & ACP (`Ctrl+J` / `⌘+J`):** Chat with built-in Ask Etude or plug in external computer agents over the Agent Client Protocol (Hermes, Antigravity, Claude Code, Codex, Gemini CLI, or any custom command) with live tool permissions and one-click collection undo snapshots.
