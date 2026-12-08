---
title: Etude vs Obsidian — Open-Source Local Notes + Flashcards
description: Compare Etude and Obsidian. Both put local-first privacy and plain Markdown files first; see how Etude adds AGPL-3.0 open-source licensing, a Notion-style block editor, native FSRS-6 flashcards, and built-in AI agents.
kicker: Compare
kicker-sub: etude vs obsidian
last-updated: 2026-12-08
---

# Etude vs Obsidian

> **Short version:** Both Etude and Obsidian share the local-first, file-over-app philosophy: your notes belong on your own disk, work offline, and never require an account. Choose **Obsidian** for pure-Markdown minimalism, its interactive backlink graph, and a massive 2,000+ community plugin ecosystem. Choose **Etude** if you want **open-source (AGPL-3.0)** code, a cleaner Notion-style visual block editor over those same local Markdown folders, native **FSRS-6** programmable flashcards, and built-in AI agents with zero plugin juggling.

In fact, you don't even have to choose exclusively: Etude opens existing local folders of `.md` files directly in place, so you can point Etude right at an Obsidian vault without migrating or breaking your files.

## Feature comparison

| Feature | Etude | Obsidian |
|---|---|---|
| Storage philosophy | Local-first: SQLite + plain Markdown & native files directly on disk | Local-first: plain Markdown files directly on disk |
| Works on the same folder? | Yes — opens plain `.md` vaults directly in place | Yes |
| License | **Open source (AGPL-3.0)** | Proprietary (closed source) |
| Editor experience | Clean Notion-style visual block editor (columns, callouts, toggles, tables, KaTeX, code) | Markdown-first live preview editor |
| Whiteboards & boards | Built-in Excalidraw canvases, Kanban boards & PDFs | Built-in Canvas & PDFs (Excalidraw/Kanban via plugins) |
| Spaced repetition | Native **FSRS-6** engine, exam deadlines, stats & 28+ interactive card types | Via community plugins (basic Markdown cards, no exam engine) |
| Programmable cards | First-class HTML/CSS/JS sandboxed cards with script & AI grading | Not native |
| AI & external agents | Built-in Ask panel, ACP (Claude Code, Codex, Gemini CLI), MCP server & 360+ CLI commands | Via third-party community plugins |
| UI customization | 5 workspace presets, right-click sidebar hiding, 7 themes + live CSS + declarative UI plugins (**Interface Studio** + Safe Mode), 18 UI languages | CSS snippets, community themes & community plugins |
| Community plugins | Early plugin system + Market for decks, card types, courses & themes | Mature catalog of 2,000+ community plugins |
| Graph view | No | Signature interactive backlink graph |
| Encrypted sync | Optional E2E Sync: $5/mo (2 GB) · $10/mo (20 GB) · $20/mo (100 GB) + AI credits, or free self-host | Obsidian Sync: $4–5/mo (1 GB) · $8–10/mo (10 GB), proprietary server |
| Core pricing | Free forever ($0) — personal & commercial | Free forever ($0) — optional commercial support license |
| Mobile apps | Offline web app (installable PWA on iOS & Android) | Native iOS & Android apps |

## Where Etude stands out

- **Actually open source, built to widen user control.** Obsidian is beloved and local-first, yet its application source code and Sync server remain closed-source. Both Etude and Etude's Sync server are open source under AGPL-3.0, and every layer — workspace presets, sidebar tabs, themes, declarative UI layouts (Interface Studio + `Ctrl+Shift+Alt+0` Safe Mode), card types, and schedulers — is designed so updates expand flexibility rather than locking users in.
- **No plugin assembly required for studying.** Trying to turn Obsidian into a real Anki replacement usually means gluing together three fragile plugins (or syncing back out to Anki). Etude ships native FSRS-6, forgetting curves, exam forecasts, Anki `.apkg` import, and 28+ interactive card types out of the box.
- **Notion-like clarity on top of local files.** Columns, callouts, toggles, clean tables, inline KaTeX math, numbered pseudocode blocks, Kanban boards, and Excalidraw canvases work nicely right away without tweaking CSS snippets.
- **Built for AI agents from the ground up.** Every UI action mirrors a JSON CLI command and MCP tool (`etude mcp`), so agents can read your notes, edit blocks surgically, generate validated flashcard decks, and quiz you inside chat without brittle workarounds.
- **More Sync storage + self-hosting.** Etude Sync gives you 2 GB (Basic), 20 GB (Plus), or 100 GB (Max) with E2E encryption plus monthly AI credits — or host your own Sync server for free.

## Where Obsidian still wins

- **Plugin ecosystem.** With over 2,000 community plugins (Dataview, Templater, Omnisearch, Zotero bridges, and more), Obsidian can bend into almost any note-taking workflow imaginable.
- **Pure-Markdown discipline & graph view.** Everything in Obsidian stays relentlessly plain text (plus a fast graph view for exploring links across thousands of notes).
- **Mature native mobile apps.** Obsidian's iOS and Android apps are native, fast, and years ahead in mobile polish.

## FAQ

### Is Etude more intuitive than Obsidian if I don't want to mess with Markdown or plugins?
Yes. You do not need to memorize Markdown syntax, install community plugins, or edit CSS snippets just to get clean notes, tables, callouts, Kanban boards, Excalidraw canvases, or spaced-repetition flashcards. Everything works visually out of the box with zero coding — while still storing plain `.md` files right on your own computer.

### Can I open my existing Obsidian vault in Etude?
Yes. Etude opens local folders directly on disk and edits standard `.md` files in place, preserving your folder structure. Rich Etude-only layouts are stored as `.etude` files beside your Markdown notes rather than locking everything inside a closed blob.

### Does Etude have a free self-hosted Sync option?
Yes. Beyond folder syncing (Syncthing, git, Dropbox, Tailscale), Etude's end-to-end encrypted Sync server itself is open source so you can host it on your own machine or VPS at zero cost.

### Is Etude meant for PKM only, or active studying?
Both, with an emphasis on **active recall**. If you mainly archive notes and connect references, Obsidian excels. If you want to read notes *and* retain and practice them until they stick (math, coding, exams, languages, music), Etude keeps everything in one cohesive loop.
