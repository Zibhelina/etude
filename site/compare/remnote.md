---
title: Etude vs RemNote — Open-Source, Local-First Alternative
description: Honest comparison of Etude vs RemNote for notes and flashcards. Compare open-source AGPL-3.0 ownership, local files, free image occlusion and PDFs, programmable cards, FSRS-6, AI agents, and pricing.
kicker: Compare
kicker-sub: etude vs remnote
last-updated: 2026-12-08
---

# Etude vs RemNote

> **Short version:** Both Etude and RemNote unify note-taking and spaced-repetition flashcards with FSRS. Choose **RemNote** if you love strict outliner-style notes where every indented bullet turns inline into a flashcard and you want established native mobile apps. Choose **Etude** if you want a **free, open-source, local-first** workspace with Notion-style block pages, unlimited PDFs and image occlusion at $0, programmable interactive card types, and bring-your-own-AI agents.

Students often try RemNote to escape the split between Notion and Anki, then hit two snags: proprietary cloud lock-in and paid gates on core study tools (PDF limits, image occlusion, exam scheduling, AI). Etude solves the same unified study problem while keeping the entire core app open source, offline, and free.

## Feature comparison

| Feature | Etude | RemNote |
|---|---|---|
| Core price | Free forever ($0) — all app features unlocked | Free tier (caps PDFs at 3, gates occlusion & exam scheduler) |
| Paid tiers | Optional E2E Sync + AI: $5 / $10 / $20 mo (or $40 / $80 / $160 yr) | Pro $8–10/mo; Pro with AI $18–20/mo (25% student discount) |
| License | Open source (AGPL-3.0) | Proprietary |
| Storage & ownership | Local-first SQLite + plain Markdown folders on disk | Cloud-first knowledge base with offline cache |
| Note editor style | Clean Notion-style block editor, Excalidraw canvases, Kanban & plain files | Indented bullet outliner (`Rem`) with inline card syntax |
| PDFs & image occlusion | Unlimited on the free tier | Limited on free; unlimited on Pro |
| Spaced repetition | FSRS-6 default + built-in exam deadlines free + custom schedulers | FSRS & SM-2; exam scheduler requires Pro |
| Card types | 28+ programmable HTML/CSS/JS types (math, code, maps, chess, chords, games) | Basic, descriptor, cloze, image occlusion, concept cards |
| AI flexibility | Free BYOK (ChatGPT Plus/Pro, OpenRouter, Claude, Gemini, local Ollama) or hosted credits | Built-in AI credits inside Pro / Pro with AI plans |
| CLI & external agents | 360+ CLI commands (JSON), MCP server (`etude mcp`), ACP agents | Plugin SDK only (no native CLI/MCP agent layer) |
| Anki import | Native `.apkg` and `.colpkg` import with review history | Imports `.apkg` decks |
| Mobile apps | Offline web app (installable PWA on iOS & Android) | Native iOS & Android apps |

## Where Etude stands out

- **No paywalls on core studying.** Unlimited PDFs, image occlusion, FSRS-6 weight optimization, exam-date scheduling, custom card types, and canvases are all free forever.
- **True local-first ownership.** Open folders directly from your disk as plain Markdown and native files. No account required, no proprietary cloud format holding your years of notes hostage, and you can self-host Sync for free.
- **Clean pages instead of forced bullet trees.** If RemNote's nested-bullet UI feels visually busy, Etude gives you a calm Notion-like block page alongside whiteboards, Kanban boards, and PDFs.
- **Cards that go beyond cloze text.** Drill procedural numeric problems with fresh numbers, verify algebra by equivalence, run code tests, drag historical timelines, or ask your AI agent to turn a lecture PDF into an interactive study mini-game.
- **Bring your own AI.** Already pay for ChatGPT Plus/Pro, Claude, or run Ollama locally? Plug it straight into Etude with zero markup.

## Where RemNote still wins

- **Inline outliner-to-card speed.** Typing `>>` or `::` inside a bullet to spawn a flashcard automatically while taking lecture notes is RemNote's signature superpower, especially for reading-heavy courses like biology or medicine.
- **PDF highlight-to-flashcard polish & lecture recorder.** RemNote has deep, mature workflows for pinning highlights directly from PDFs into bullets and recording lectures on its AI tier.
- **Native mobile apps.** RemNote already ships established native iOS and Android apps; Etude currently runs on phones via its offline-capable web app.

## FAQ

### Is Etude simpler and more intuitive than RemNote?
For students who prefer clean document pages over nested bullet outlines, yes. You write notes naturally (like Notion) and make flashcards with clicks and typing — no coding, no special bullet syntax required, and zero paywalls on PDFs, image occlusion, or exam deadlines.

### Is Etude free for image occlusion, PDFs, and exam deadlines?
Yes. Every study feature — including unlimited PDFs, image occlusion, FSRS-6 optimization, exam deadlines, and custom card types — is included in the free, open-source version of Etude.

### Can I keep using my existing AI subscription instead of paying extra?
Yes. Unlike closed AI tiers, Etude lets you sign in with your ChatGPT Plus or Pro plan, paste your own API key (OpenRouter, Anthropic, OpenAI, Google Gemini, DeepSeek, Groq), or point to a local llama.cpp / Ollama server at no extra fee.

### Is my data stuck in Etude if I leave?
No. Local folders stay as standard files on your computer, decks export cleanly as open JSON packs, and the entire collection lives in a standard SQLite file under AGPL-3.0 code.
