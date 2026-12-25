---
title: Frequently Asked Questions
description: Straight answers on why Etude is easy and intuitive to use, how it compares to Anki and other study apps, gamification, built-in AI guidance, documentation, open-source customization, pricing, and offline privacy.
section: Start here
order: 5
schema: faq
last-updated: 2026-12-13
---

## Ease of Use & Getting Started

### Is Etude hard to use? Do I need to know how to code or use a terminal?

No — ease of use is one of Etude's core strengths, not a trade-off. You never need to write code, edit HTML templates, open a terminal, create an account, or self-host anything. Open the [web app](../app/) or [install Etude](../download.html), write a question and answer on Home, and start reviewing in under 60 seconds with **FSRS-6** already configured for you. Everything advanced (CLI commands, MCP, custom card code, local folders) stays completely out of sight unless you open it.

### Doesn't Etude try to do too much if I just want simple flashcards?

Not at all — you can opt out of anything you don't use and keep only the essentials. Right-click sidebar items to hide **Notebook**, **Calendar**, **Market**, or **Ask Etude**, leave AI turned off by default, and ignore the CLI or programmable card types completely. Because Etude is deeply customizable yet effortless to use, it can be **as simple or as complex as you want**: if you only want to practice traditional flashcards, you simply get a clean, modern, genuinely enjoyable review experience with FSRS-6; and if you later decide you want richer features, notes, exam planning, or AI integrations, you're already in good hands.

### Why is Etude more intuitive than Anki and other flashcard apps?

Legacy tools like Anki force an archaic, manual workflow — clicking through dated settings menus, wrestling with card templates, and hunting for add-ons just to get basic features like exam deadlines, clean themes, heatmaps, or image occlusion. Etude removes that friction in five concrete ways:

- **Modern, gamified experience:** Concentric daily activity rings, streaks, readiness progress, engraved deck skins, and interactive playable cards and mini-games make daily study feel rewarding rather than repetitive.
- **Built-in AI guide inside the app:** Press `Ctrl+J` (`⌘+J` on Mac) to ask [Ask Etude](ask-and-acp) how any feature works, turn lecture PDFs or notes into flashcards or playable mini-games, organize your decks, or spot weak concepts — instead of doing tedious setup by hand. (AI is optional and off until you turn it on.)
- **Complete tutorials & AI-readable docs:** Follow [9 narrated bilingual video tutorials](../tutorials), explore the in-app Notebook tutorial, or search these docs. Because every page also ships as clean Markdown (`.md`) alongside [`llms.txt`](../llms.txt) and [`llms-full.txt`](../llms-full.txt), **any AI assistant** (ChatGPT, Claude, Gemini, or Ask Etude) can read Etude's official docs directly and help you overcome any question in seconds.
- **Everything essential built in:** FSRS-6, exam deadlines, unlimited free image occlusion, Notion-style block notes, databases, canvases, and a local Calendar work out of the box in 18 languages.
- **100% Open Source (AGPL-3.0) & yours to reshape:** Hide or reorder sidebar tools, pick from 9 built-in themes, edit CSS, build or install sandboxed Interface Studio UI plugins (protected by one-key Safe Mode `Ctrl+Shift+Alt+0`), or modify the open-source code itself so the app bends around your workflow.

### How does the built-in AI assistant help me learn and organize the app?

Inside Etude, **Ask Etude** acts as an optional study guide and organizer right beside your decks and notes. You can ask it in plain language how a feature works, drop a lecture PDF to generate flashcards or interactive quizzes, reorganize messy deck trees, edit Notebook pages, or check which topics need review before an exam. Every change can show a preview confirmation first, and local collections keep automatic one-click undo snapshots. It works with free starter credits, ChatGPT Plus/Pro, your own API keys, or local models like Ollama — and stays completely off if you prefer pure offline study.

### What if I get stuck — how good is the documentation?

Etude is built so you never have to dig through decade-old forum threads to solve a simple issue. You have three fast layers of help:

1. **9 short step-by-step & video tutorials** at [etude.study/tutorials](../tutorials) (covering your first card, AI cards, notes, lecture transcription, calendar, databases, Market, sharing, and download), plus an interactive Notebook tutorial inside the app.
2. **Searchable official documentation** (`⌘K`) covering every feature from quick start to scheduling and migration.
3. **AI-ready documentation endpoints** ([`/llms.txt`](../llms.txt), [`/llms-full.txt`](../llms-full.txt), and `.md` mirrors on every doc page), so you can ask **any** AI assistant you already use — or Ask Etude inside the app — and get accurate, up-to-date answers based on real source docs.

### How is Etude gamified compared to classic flashcard apps?

Instead of flat text flips, Etude turns daily review into tactile, visible progress: concentric daily activity rings, streaks, readiness meters, engraved and seasonal deck covers, Watch mode guided previews, and interactive cards and mini-games — including Piano Hero, Algorithm Boss Arena, Kanji Mage, Flippy Bit, clickable world maps, periodic table drills, real chess boards, piano chords, ear training, and 3D anatomy. You can still use clean classic front-and-back cards whenever you want, or mix interactive drills into the same spaced-repetition queue.

### How does being open source make Etude safer and easier to adapt to my workflow?

Closed apps like Notion, RemNote, and Quizlet lock your notes on third-party servers and force rigid UI changes without asking. Because Etude is **100% open source (AGPL-3.0)**, you get **stronger data security and complete control**: every line of code is publicly auditable, you can always run Etude locally on `localhost` or self-host your own Sync server, and you always know and control exactly where your SQLite collection and plain Markdown files live and travel (zero hidden telemetry, optional AES-256-GCM end-to-end encryption). On the UX side, you can hide or reorder sidebar tools, switch between 9 built-in themes, tweak live CSS, install or author sandboxed UI plugins in **Interface Studio** (Safe Mode `Ctrl+Shift+Alt+0`), customize card types and schedulers, or modify the source code itself.

### Is there a community, tutorials, or a way to talk directly to the Etude team?

Yes — Etude has a **growing community of learners** along with a steadily expanding library of interactive decks, courses, themes, and plugins on Etude Market, plus narrated video tutorials on [YouTube (@etudeapp)](https://www.youtube.com/@etudeapp) and [etude.study/tutorials](../tutorials) to help anyone get comfortable fast. You can also join the official [Etude Discord](https://discord.gg/zJzT8MQVc) for direct contact with the Etude team so your questions, complaints, and feature ideas actually get heard. You can browse current screenshots of the app anytime in the [visual gallery](../gallery).

### Can I study without an account, coding or AI?

Yes. Open the [web app](../app/) or [install Etude](../download.html). Write a question and answer on Home, save, and review immediately. AI starts off by default. Rate your own answers or use local deterministic checks (typed answers, cloze, algebraic math equivalence, numerical tolerances, maps, chords, chess, or JavaScript tests). FSRS-6 schedules your next review automatically with zero setup.

### What does Etude cost?

Local study is free forever under AGPL-3.0, with zero ads, zero tracking, and no study paywalls on decks, cards, image occlusion, notes, databases, PDFs, canvases, custom cards, or exam scheduling. Optional hosted Sync costs $5, $10, or $20 per month ($40, $80, or $160 per year, USD), or you can self-host Sync for free. Hosted AI uses optional credits (free accounts include 1,000 welcome credits + 100/month), and bring-your-own-key (BYOK) or local models are free on every plan.

### Can I use a phone?

Open the [web app](../app/) in your phone browser and add it to the home screen (PWA). After loading, it works offline. The collection lives locally in that browser unless you turn on Sync — back up before clearing site data. Use the desktop app for direct local disk folders, external ACP agents, and the CLI.

### How do I change the layout?

Right-click sidebar items to hide or reorder tools, switch between 9 built-in themes and 9 accent colors, choose engraved deck skins, switch across 18 interface languages, or fine-tune layout and styles with **Interface Studio** UI plugins (protected by one-key Safe Mode `Ctrl+Shift+Alt+0`).

## Choosing a study tool

### Should I switch from Anki or Quizlet?

Try a small deck first — or import a `.apkg` / `.colpkg` file directly from Anki with review history intact. Choose Etude if you want a modern, gamified, intuitive workspace with FSRS-6, exam deadlines, unlimited image occlusion, interactive cards, notes, and optional in-app AI guidance out of the box. Keep Anki if you rely heavily on legacy Anki add-ons, free centralized AnkiWeb sync, or live AnkiHub deck subscriptions; keep Quizlet if your whole class already shares live sets there. See the [comparison](../compare), [Etude vs Anki](../vs/anki), and [subject guides](../for).

### Can Etude replace my notes app?

It can if you want offline local notes, Notebook databases (with Notion `.zip` import), interactive note graph, Excalidraw canvases, Kanban boards, PDFs, and FSRS-6 flashcards unified in one open-source app. Keep Notion for large real-time corporate team workspaces, Obsidian if you depend on its 2,000+ community plugins, or RemNote if you prefer making cards inside nested bullet outlines. Try a copy of a [Markdown folder](local-folders) before switching editors.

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
- **OpenRouter** (default API preset) or direct API keys for **Anthropic, OpenAI, Google Gemini, Groq, DeepSeek, xAI, and TrustedRouter**
- **Local models** via any OpenAI-compatible endpoint (**Ollama**, **llama.cpp**, **LM Studio**) for 100% offline AI grading

API keys are stored locally in `~/.etude/.env` (mode `600`), never written to the SQLite database, and never synced.

### How do hosted Etude AI credits work?

Every free Etude account receives **1,000 welcome AI credits** (one-time) plus **100 credits/month** with no credit card required. Paid Sync plans include 5,000 to 60,000 monthly credits, and non-expiring prepaid packs are available (10,000 credits for US$5 or 50,000 credits for US$20). Each credit equals US$0.0001 of model cost (minimum 1 credit per call). Because hosted credits must be metered, Etude AI requests route through Etude's server to OpenRouter without storing your cards or answers; use BYOK or local models if you prefer direct device-to-provider traffic.

## Studying, Scheduling & Migration

### How do exam deadlines work with FSRS-6?

When you set an ISO `deadline` on a deck or preset, Etude guarantees no card is scheduled past `deadline - deadlineMargin` (12 hours before the exam by default). If FSRS-6 computes a due date beyond that cutoff, Etude pulls the card in to `min(halfway between now and deadline, deadline - deadlineMargin)`. Even cards you already know well get one final review before test day, and every deck deadline appears automatically in **Agenda**. See [Spaced Repetition (FSRS-6) & Exam Deadlines](scheduling).

### Can I import my Anki decks with review history?

Yes. Import `.apkg` or `.colpkg` files from **Decks → Import** or `etude anki import <file>`. Notes, cards, templates, CSS, tags, media, presets, built-in and Enhanced image occlusion, review logs (`revlog`), and FSRS stability/difficulty all come across. Re-importing updates items in place without duplicating reviews or overwriting progress made in Etude. See [Migrating from Anki](anki-migration).

### Can I practice calculations or coding without memorizing fixed answers?

Yes. Any item can include a sandboxed JavaScript `fields.generator` that runs with a fresh random seed on each review, generating new numbers, circuits, graphs, or problem parameters every time while recording the seed so any variant is reproducible. For math, the `math` card type checks algebraic equivalence (`x(x+1)` equals `x^2+x`), and for JavaScript, `code` runs hidden unit tests inside a QuickJS sandbox. See [Built-in & Interactive Card Types](card-types).

## Automation & AI Agents

### How do AI agents connect to Etude (MCP, CLI, and ACP)?

Etude offers three native integration layers:

1. The [MCP server](mcp) exposes collection tools to compatible clients.
2. The [CLI reference](cli) lists commands and flags directly from the registry. Use `--dry-run` where supported before changing a collection.
3. [Ask and ACP](ask-and-acp) connect optional assistants on desktop. Check the provider and permissions before sharing private material.
