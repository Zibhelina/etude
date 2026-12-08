---
title: Etude vs Anki — Open-Source Flashcard Alternative
description: Compare Etude and Anki side by side. Both are open source (AGPL-3.0) with FSRS spaced repetition; see how Etude adds a clean UI, programmable interactive cards, AI grading, local notes, and built-in agents — plus lossless .apkg import.
kicker: Compare
kicker-sub: etude vs anki
last-updated: 2026-12-08
---

# Etude vs Anki

> **Short version:** Both Etude and Anki are free, open-source (AGPL-3.0), local-first spaced-repetition apps with FSRS scheduling. Choose **Anki** for its 15-year library of shared decks, legacy add-ons, and native mobile apps with free AnkiWeb sync. Choose **Etude** for a clean modern interface, programmable interactive cards with automatic/AI grading, exam-deadline scheduling, a built-in Notebook, and native AI agents — without losing your Anki decks.

Anki proved that spaced repetition works better than rereading notes. Etude keeps that exact foundation (`FSRS-6`, local SQLite ownership, full customizability, AGPL-3.0 license) and modernizes what a flashcard — and a study workspace — can be.

## Feature comparison

| Feature | Etude | Anki |
|---|---|---|
| Scheduling algorithm | FSRS-6 enabled by default, weight optimizer, pluggable schedulers (`drill`, `leitner`, custom JS) | SM-2 default, FSRS built in (opt-in) with weight optimizer |
| Exam-date scheduling | Built-in per-deck exam deadlines pull reviews before test day + forecast chart | Not built in (requires add-ons or filtered decks) |
| Card format | Sandboxed HTML/CSS/JS programs with seeded generators (fresh numbers every review) | HTML/CSS/JS templates (same static content unless manually scripted) |
| Grading | Self-rate, deterministic scripts (math equivalence, code tests, maps, chess, chords), AI, or hybrid | Self-rating (`Again / Hard / Good / Easy`) |
| Open-answer & proof grading | Optional AI verdict + short feedback explaining what you missed (handwriting/kanji too) | Not built in (via add-ons) |
| Built-in note-taking | Full local-first Notebook (block pages, Markdown folders, math, code, canvas, Kanban, PDFs) | None |
| Onboarding & learning curve | Guided first-run with 5 workspace presets (*Simple Flashcards* to *Full Study*), 3 comfort levels, skippable steps, instant zero-account web trial, 18 UI languages | Steep initial setup; beginners often need tutorials and add-ons for modern ergonomics |
| User interface & customization | Clean light/dark UI, 7 built-in themes, right-click sidebar hiding, live CSS, declarative UI plugins (**Interface Studio** + `Ctrl+Shift+Alt+0` Safe Mode), remappable shortcuts | Classic utilitarian Qt desktop interface; styling requires third-party add-ons |
| Agent & automation API | 360+ CLI commands (JSON), MCP server (`etude mcp`), ACP & in-app Ask assistant | Python add-ons / AnkiConnect plugin |
| Sharing decks | Etude Market (one-click), single-file JSON packs, shared links & folders | AnkiWeb shared decks (huge catalog) & `.apkg` files |
| Anki deck import | Native `.apkg` and `.colpkg` import (notetypes, decks, tags, media & review history) | Native format |
| Cloud sync | Optional E2E encrypted Sync (from $5/mo) or free self-hosting / folder sync | Free AnkiWeb sync (not end-to-end encrypted) |
| Desktop & web | macOS, Windows, Linux & full offline web app (`etude.study/app`) | macOS, Windows, Linux & AnkiWeb (online only) |
| Mobile access | Offline-capable web app installable on iOS & Android home screens | Native AnkiDroid (free) & AnkiMobile iOS ($24.99 one-time) |
| License | AGPL-3.0 | AGPL-3.0 (desktop/AnkiDroid); AnkiMobile proprietary |

## Where Etude stands out

- **Practice skills, not just memorization.** Classic front/back cards work well for vocabulary, poorly for calculus, algorithms, chemistry, chess, or music theory. Etude's cards generate new numbers every review, check algebraic equivalence (`x(x+1)` = `x^2+x`), run hidden code tests, play live piano audio, and grade drawn kanji or written proofs with AI.
- **Spend time practicing, not creating cards.** Drop lecture slides, a textbook chapter, or a PDF into Ask Etude (or point Claude Code / Codex at `etude mcp`) to draft validated packs, split cards you keep failing, and inspect `etude stats weak`.
- **Approachable from minute one, endlessly customizable.** Start in the browser with zero account, pick the *Simple Flashcards* preset during onboarding, hide any unused sidebar tab with a right-click, and use Etude in 18 languages — no ten-add-on setup just to get dark mode, readable typography, heatmaps, forgetting curves, exam forecasts, or image occlusion. When you want deeper control, edit CSS live or reshape layouts with Interface Studio UI plugins protected by Safe Mode (`Ctrl+Shift+Alt+0`).
- **Your workspace grows without locking you in.** Your decks and notes stay in local SQLite and plain Markdown/`.etude` files, immune to cloud shutdowns, and every core boundary (sidebar, themes, UI plugins, card types, `schedule.js` schedulers, AI providers) is swappable under AGPL-3.0 — backed by 32 public releases shipped in 6 weeks (`v2.0.0` → `v3.8.0`).
- **Notes and decks in one place.** Keep lecture notes, annotated diagrams, Kanban boards, and PDFs right beside the flashcards they came from — all stored locally on your machine.
- **Switch in seconds.** Import `.apkg` and `.colpkg` exports directly in Decks or with `etude anki import`. Your tags, media, card templates, and scheduling history come with you.

## Where Anki still wins

- **Shared-deck ecosystem.** Anki has 15+ years of massive community decks (especially AnKing for medicine and thousands of mature language decks). You can import `.apkg` files into Etude, though very complex legacy add-on-dependent decks may still run smoothest inside Anki.
- **Free centralized sync.** AnkiWeb syncs collections at no charge (funded by AnkiMobile's $24.99 iOS price). Etude offers free self-hosting and free local-folder sync (e.g. Syncthing), while hosted E2E encrypted Sync starts at $5/month.
- **Native mobile apps & add-on history.** AnkiDroid and AnkiMobile are battle-tested native phone apps, and Anki has over a decade of niche Python add-ons.

## FAQ

### Is Etude more intuitive than Anki — and do I need to know how to code?
Yes for most students, and **zero coding is required**. Etude opens immediately in the browser (`etude.study/app/`) with no install or account, includes a skippable onboarding flow with 5 workspace presets (including *Simple Flashcards* for zero extra clutter) and 18 UI languages, and ships modern stats, dark/light themes, free image occlusion, exam deadlines, and FSRS-6 turned on by default — so you never have to watch setup tutorials, hunt for add-ons, or touch HTML templates. Whenever you do want deeper customization, right-clicking hides any sidebar screen, 7 themes + live CSS + declarative UI plugins (**Interface Studio**) reshape the interface safely with `Ctrl+Shift+Alt+0` Safe Mode, and card types and `schedule.js` schedulers remain open under AGPL-3.0.

### Will importing my Anki deck keep my review history?
Yes. Etude reads Anki's `.apkg` and `.colpkg` exports and preserves your decks, subdecks, tags, notetypes, images, audio, and past review logs so FSRS-6 picks up where you left off.

### Does Etude use FSRS like Anki?
Yes — Etude ships with **FSRS-6** enabled by default, including weight optimization fitted to your own review history, per-deck presets inherited down the deck tree, sibling burying, and exam-date deadline pacing.

### Do I have to use AI with Etude?
No. AI is 100% optional and turned off until you connect a provider or use starter credits. Most interactive card types (math, numeric generators, code tests, maps, periodic table, chess, chords) grade locally with deterministic scripts offline.

### Is Etude completely free on iOS and Android?
Etude's full web edition at [etude.study/app](app/) is free, works offline, and installs to your iPhone or Android home screen without paying $24.99. Dedicated native mobile apps are not on public app stores yet — if you want a mature native mobile client today, AnkiDroid and AnkiMobile are further along.
