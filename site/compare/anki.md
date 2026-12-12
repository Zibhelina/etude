---
title: Etude vs Anki: flashcards, FSRS and imports
description: Compare Etude and Anki side by side: offline FSRS-6 flashcards, exam deadlines, interactive practice cards, local notes and .apkg/.colpkg import vs Anki add-ons.
kicker: Compare
kicker-sub: etude vs anki
last-updated: 2026-12-12
---

# Etude vs Anki: flashcards, FSRS and imports

> Both apps let you study offline with FSRS. Choose Etude for exam deadlines, interactive problems and notes alongside your cards. Keep Anki if you depend on add-ons, free AnkiWeb sync or managed deck updates. Importing a deck is not the same as moving its entire workflow.

## Side by side

| Feature | Etude | Anki |
|---|---|---|
| Scheduling algorithm | FSRS-6 enabled by default, weight optimizer, pluggable schedulers (`drill`, `leitner`, custom JS) | SM-2 default, FSRS built in (opt-in) with weight optimizer |
| Exam-date scheduling | Built-in per-deck exam deadlines pull reviews before test day + forecast chart | Not built in (requires add-ons or filtered decks) |
| Card format | Sandboxed HTML/CSS/JS programs with seeded generators (fresh numbers every review) | HTML/CSS/JS templates (same static content unless manually scripted) |
| Grading | Self-rate, deterministic scripts (math equivalence, code tests, maps, chess, chords), AI, or hybrid | Self-rating (`Again / Hard / Good / Easy`) |
| Open-answer & proof grading | Optional AI verdict + short feedback explaining what you missed (handwriting/kanji too) | Not built in (via add-ons) |
| Built-in note-taking | Full local-first Notebook (block pages, Markdown folders, math, code, canvas, Kanban, PDFs) | None |
| Sharing decks | Etude Market (one-click), single-file JSON packs, shared links & folders | AnkiWeb shared decks (huge catalog) & `.apkg` files |
| Anki deck import | Native `.apkg` and `.colpkg` import (notetypes, decks, tags, media & review history) | Native format |
| Desktop & web | macOS, Windows, Linux & full offline web app (`etude.study/app`) | macOS, Windows, Linux & AnkiWeb (online only) |
| License | AGPL-3.0 | AGPL-3.0 (desktop/AnkiDroid); AnkiMobile proprietary |

## A small test before you switch

Export a small `.apkg` deck or a `.colpkg` collection. Follow the [migration guide](docs/anki-migration) and check a card with audio, a cloze and a custom template. Compare their review history before retiring your original collection.

## FAQ

### Does an import keep updating?

No. It is a snapshot. Add-on scripts and custom templates may behave differently.

### Do I need to pay or use AI to study in Etude?

No. Make a card in the [web app](app/) and review it locally without an account. AI is off by default. Optional hosted [Sync](sync) costs $5, $10 or $20 per month. You can also self-host.
