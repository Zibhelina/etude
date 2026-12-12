---
title: Frequently Asked Questions
description: How to start studying offline, import Anki decks, back up your collection and choose whether to use Sync or AI grading.
section: Start here
order: 5
schema: faq
last-updated: 2026-12-12
---

## Getting started

### Can I study without an account, coding or AI?

Yes. Open the [web app](../app/) or [install Etude](../download.html). In the current web app, write a question and answer on Home, save, and review only what you made. AI starts off. Rate your own answers or use local checks, such as typed answers and numerical tolerances. FSRS-6 schedules the next review without setup.

### What does Etude cost?

Local study is free forever under AGPL-3.0, including image occlusion, PDFs, custom cards and exam scheduling. Optional hosted Sync costs $5, $10 or $20 per month, or $40, $80 or $160 per year, in US dollars. You can self-host instead. Hosted AI uses credits; an external provider may charge separately.

### Can I use a phone?

Open the web app in a browser and add it to the home screen. After loading, it works offline. The collection lives in that browser, not automatically on other devices. Back up before clearing site data. Use the desktop app for direct access to local folders, the CLI and external tools.

### How do I change the layout?

Reorder or hide sidebar tools and choose a deck skin, including engraved designs. The interface has 18 languages. You can add more tools later without moving your cards.

## Choosing a study tool

### Should I switch from Anki or Quizlet?

Try a small deck first. Etude suits practice that needs more than a flip, such as marking points on a graph or playing a chord. Keep Anki for add-ons you depend on or Quizlet for a shared class library. See the [comparison](../compare) and [subject guides](../for).

### Can Etude replace my notes app?

It can if you need local notes, PDFs and scheduled practice together. Keep Notion for team databases, Obsidian for vault plugins or RemNote if you prefer making flashcards inside outlines. Try a copy of a [Markdown folder](local-folders) before switching editors.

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

Yes. Import `.apkg` or `.colpkg` files from **Decks → Import** or `etude anki import <file>`. Notes, cards, templates, CSS, tags, media, presets, built-in and Enhanced image occlusion, review logs (`revlog`), and FSRS stability/difficulty all come across. Re-importing updates items in place without duplicating reviews or overwriting progress made in Etude. See [Migrating from Anki](anki-migration).

### Can I practice calculations or coding without memorizing fixed answers?

Yes. Any item can include a sandboxed JavaScript `fields.generator` that runs with a fresh random seed on each review, generating new numbers, circuits, graphs, or problem parameters every time while recording the seed so any variant is reproducible. For math, the `math` card type checks algebraic equivalence (`x(x+1)` equals `x^2+x`), and for JavaScript, `code` runs hidden unit tests inside a QuickJS sandbox. See [Built-in & Interactive Card Types](card-types).

## Automation & AI Agents

### How do AI agents connect to Etude (MCP, CLI, and ACP)?

Etude offers three native integration layers:

1. The [MCP server](mcp) exposes collection tools to compatible clients.
2. The [CLI reference](cli) lists commands and flags directly from the registry. Use `--dry-run` where supported before changing a collection.
3. [Ask and ACP](ask-and-acp) connect optional assistants on desktop. Check the provider and permissions before sharing private material.
