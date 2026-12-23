---
title: Etude Documentation
description: Complete user and developer documentation for Etude — intuitive, gamified, free, open-source spaced-repetition flashcards (FSRS-6), local-first Markdown notebooks & databases, built-in Ask AI guide, 9 video tutorials, CLI, and 21-tool MCP server.
section: Start here
order: 1
schema: collection
last-updated: 2026-12-13
---

Etude (v{{VERSION}}) is a **simple, intuitive, gamified, free, open-source (AGPL-3.0)** spaced-repetition, calendar, and note-taking app for **macOS, Windows, Linux, and the Web**. You never need to code, open a terminal, create an account, or fight archaic menus like in legacy flashcard apps: open **Home** and start studying everyday flashcards, planning your week in the local Calendar, or writing clean Notion-style local notes and databases in under 60 seconds, with **FSRS-6**, exam deadlines, unlimited image occlusion, and **9 narrated video tutorials** ([etude.study/tutorials](../tutorials)) ready out of the box. An optional **built-in AI assistant (`Ask Etude`)** sits inside the app to explain features, organize decks and notes, and generate cards or playable mini-games for you — and because Etude is **100% open source** with complete human + AI-readable docs (`llms.txt` and `.md` mirrors), you can reshape anything in the app or get instant help from any AI assistant. Under the hood — invisible until you want them — sit programmable HTML/CSS/JS card types, local Markdown folders on disk, Interface Studio UI plugins, 410+ CLI commands, and a 21-tool MCP server. Everything stays offline on your own device unless you turn on AI or end-to-end encrypted Sync.

> [!NOTE]
> **As simple or as deep as you want — opt out of anything you don't need:** Etude ships with flashcards, notes, calendar, AI, and programmable cards, yet you can hide any tool you don't use from the sidebar and keep AI turned off. Want a clean, modern, genuinely enjoyable traditional flashcard app? Strip it down to Decks and Home. Want richer features and integrations later? Everything is already built in. Watch our [9 short video tutorials](../tutorials), follow the [Quick Start](quickstart), or press `Ctrl+J` (`⌘+J` on Mac) to ask **Ask Etude** how anything works. Any external AI can also read [`/llms.txt`](../llms.txt) and every `.md` doc page directly.

## Start here

:::cards
- [Quick Start](quickstart) — Install Etude on desktop or open the browser app with zero setup and review your first cards in under two minutes.
- [Core Concepts & Architecture](concepts) — Decks, presets, items, cards, programmable card types, graders, schedulers, Morning Desk, Calendar, and on-disk storage.
- [Migrating from Anki](anki-migration) — Import .apkg and .colpkg collections with media, tags, image occlusion, and review history intact.
- [Frequently Asked Questions](faq) — Is Etude hard to use? Do I need to code? How it compares in simplicity and intuitiveness to Anki, Obsidian, RemNote, Notion, and Quizlet, plus pricing, privacy, and offline use.
:::

## Study & Cards

:::cards
- [Built-in & Interactive Card Types](card-types) — Complete reference for all 12 built-in types, procedural generators, and the 20 interactive showcase types.
- [Spaced Repetition (FSRS-6) & Exam Deadlines](scheduling) — How FSRS-6 scheduling, collection-wide defaults, Easy Days, load balancing, exam pull-in, warmup sessions, backlog spreading, weight optimization, prerequisites, and drill/leitner work.
- [Search & Query Syntax](search) — Every filter operator (deck, tag, is, prop, rated, and field filters), boolean logic, and relevance ranking.
- [Interactive Courses, Calendar & Agenda](courses-and-agenda) — Run sandboxed course/1 interactive courses with saved progress, plan recurring events in the local SQLite Calendar with FSRS forecasts, and track exam deadlines alongside Kanban due dates.
:::

## Notebook & Files

:::cards
- [Notebook & Rich Blocks](notebook) — Rich block pages, interactive image resize & alignment, direct side-by-side columns, tri-state to-dos, KaTeX math, runnable Python and JS, pseudocode, Excalidraw canvases, Kanban boards, PDFs, wikilinks, and embedded flashcards.
- [Local Folders & Plain Files](local-folders) — Open existing folders (including Obsidian vaults) directly from disk without importing or copying.
:::

## Sync & Sharing

:::cards
- [Etude Sync & End-to-End Encryption](sync) — Keep desktop, web, and phone in step with AES-256-GCM + Argon2id Sync, free self-hosting, or shared folders.
- [Self-Hosting Etude Sync](self-hosting) — Run your own AGPL-3.0 etude-cloud server with Docker Compose, Tailscale, Synology NAS, or file-based sign-in codes (no SMTP required).
- [Sharing Notes & Decks](sharing) — Collaborate on Notebook folders and pages via encrypted shared spaces with live presence, or share decks via packs and Market.
- [Etude Market & Publishing](market) — Browse, preview, install, and publish decks, interactive courses, custom card types, plugins, and themes.
:::

## AI & Agents

:::cards
- [AI Grading, Providers & Privacy](ai-grading) — Configure optional AI and hybrid grading via Etude AI credits, ChatGPT Plus/Pro, OpenRouter, direct API keys, or local models.
- [Ask Etude & External Agents (ACP)](ask-and-acp) — Use the in-app Ask panel with declarative JSON + Manim-TS WebGL2 widgets and /btw side chats, connect external agents over ACP (Claude Code, Codex, Gemini CLI, Hermes, Antigravity), and manage undo snapshots.
- [MCP Server](mcp) — Expose your Home snapshot, decks, Calendar, Notebook, databases, plugins, and Widget UI Kit to any Model Context Protocol client with the 21-tool etude mcp server (16 tools in --core, 11 in --read-only).
:::

## Build & Extend

:::cards
- [Building Custom Card Types](custom-card-types) — Author HTML/CSS/JS card types with prepare.js, grade.js, shared assets, and live preview.
- [JSON Packs Format](packs) — Idempotent single-file JSON packs for sharing decks, backups, and agent-authored study material.
- [Custom Schedulers](custom-schedulers) — Write your own deterministic schedule.js to control availability, metrics charting, and retained state per deck.
- [Plugins](plugins) — Build and manage sandboxed desktop and web plugins with ui.style CSS, ui.layout shell overrides, ui.screen views, Interface Studio, and Safe Mode.
:::

## Reference

:::cards
- [CLI Reference](cli) — Browse the current commands, JSON output and dry-run options.
- [Local HTTP API & Embeds](http-api) — Localhost REST endpoints, multiplexed /api/ws WebSocket, bearer-token authentication, security guards, and the /embed study view.
- [Security, Privacy & Data Flow](security) — Exact network flows, iframe and QuickJS sandboxes, CSS sanitization, agent guardrails, and vulnerability reporting.
:::

## At a glance

| Area | Capabilities in Etude v{{VERSION}} |
| --- | --- |
| **Workspace & Home** | Make and review a first card from Home without a setup wizard. Reorder or hide sidebar tools, choose engraved deck skins and switch between 18 interface languages. |
| **Flashcards** | 12 built-in card types (`basic` through `occlusion`), 20 interactive showcase types, procedural `generator` scripts, multi-face cards, sticky question pinning, and Anki `.apkg`/`.colpkg` import. |
| **Scheduling** | FSRS-6 default (`ts-fsrs`) with collection-wide defaults, **Easy Days**, load balancing, today-only deck limits, automatic leech handling, per-deck exam deadlines, preset inheritance, built-in `fsrs-rs` weight optimization, prerequisite gating (`concept::`/`needs::`), plus pluggable `drill`, `leitner`, and custom `schedule.js` schedulers. |
| **Notebook & Calendar** | 7 note kinds (`page`, `folder`, `canvas`, `pdf`, `file`, `web`, `kanban`), interactive image resize/alignment, direct side-by-side column drag, tri-state to-dos (`- [/]`), KaTeX math, runnable Python (Pyodide) & JS, Excalidraw, Kanban, wikilinks, plain local folders on disk, plus a **local SQLite Calendar** (Day/Week/Month/Year, RFC 5545 `RRULE` + IANA timezones, daily FSRS forecast, `.ics` import/export & subscriptions). |
| **AI & Agents** | Off by default. Optional grading, Ask, external ACP tools and a local MCP server. |
| **Sync & Privacy** | Local SQLite (`~/.etude/etude.db`) + plain disk folders; no account required. Optional AES-256-GCM + Argon2id end-to-end encrypted Sync, free self-hosting, or shared folder sync. |
| **Automation** | JSON output, `--dry-run` where supported, the `etude commands` catalog, JSON packs and calendar export. |

> [!TIP]
> **For AI agents & LLM systems:** Machine-readable documentation endpoints are served alongside these pages. Start with [`/llms.txt`](../llms.txt) for the concise overview, [`/llms-full.txt`](../llms-full.txt) for the full concatenated docs corpus, or [`/docs/sitemap.md`](sitemap.md) for the complete index. You can also append `.md` to any documentation URL (for example, `/docs/quickstart.md` or `/docs/search.md`) to fetch clean Markdown directly without HTML chrome.
