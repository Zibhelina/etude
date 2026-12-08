---
title: Etude Documentation
description: Complete user and developer documentation for Etude — free, open-source spaced-repetition flashcards (FSRS-6), local-first Markdown notebooks, programmable card types, CLI, and MCP.
section: Start here
order: 1
schema: collection
last-updated: 2026-12-08
---

Etude (v{{VERSION}}) is a **simple, intuitive, free, open-source (AGPL-3.0)** spaced-repetition and note-taking app for **macOS, Windows, Linux, and the Web**. You do not need to know how to code, use a terminal, create an account, or self-host anything: open it and start studying everyday flashcards or writing clean Notion-style local notes in under two minutes, with **FSRS-6** and exam deadlines working out of the box. Under the hood — completely optional and out of your way until you want them — Etude also supports programmable interactive card types (HTML/CSS/JS), plain Markdown folders on disk, optional AI grading, and agent automation. Everything stays offline on your own device unless you turn on AI or end-to-end encrypted Sync.

## Start here

:::cards
- [Quick Start](quickstart) — Install Etude on desktop or open the browser app with zero setup and review your first cards in under two minutes.
- [Core Concepts & Architecture](concepts) — Decks, presets, items, cards, programmable card types, graders, schedulers, and on-disk storage.
- [Migrating from Anki](anki-migration) — Import .apkg and .colpkg collections with media, tags, image occlusion, and review history intact.
- [Frequently Asked Questions](faq) — Is Etude hard to use? Do I need to code? How it compares in simplicity and intuitiveness to Anki, Obsidian, RemNote, Notion, and Quizlet, plus pricing, privacy, and offline use.
:::

## Study & Cards

:::cards
- [Built-in & Interactive Card Types](card-types) — Complete reference for all 12 built-in types, procedural generators, and the 20 interactive showcase types.
- [Spaced Repetition (FSRS-6) & Exam Deadlines](scheduling) — How FSRS-6 scheduling, preset inheritance, exam pull-in, weight optimization, prerequisites, and drill/leitner work.
- [Search & Query Syntax](search) — Every filter operator (deck, tag, is, prop, rated, and field filters), boolean logic, and relevance ranking.
- [Interactive Courses & Agenda](courses-and-agenda) — Run sandboxed course/1 interactive courses with saved progress and track exam deadlines alongside Kanban due dates.
:::

## Notebook & Files

:::cards
- [Notebook & Rich Blocks](notebook) — Rich block pages, KaTeX math, runnable Python and JS, pseudocode, Excalidraw canvases, Kanban boards, PDFs, wikilinks, and embedded flashcards.
- [Local Folders & Plain Files](local-folders) — Open existing folders (including Obsidian vaults) directly from disk without importing or copying.
:::

## Sync & Sharing

:::cards
- [Etude Sync & End-to-End Encryption](sync) — Keep desktop, web, and phone in step with AES-256-GCM + Argon2id Sync, free self-hosting, or shared folders.
- [Sharing Notes & Decks](sharing) — Collaborate on Notebook folders and pages via encrypted shared spaces with live presence, or share decks via packs and Market.
- [Etude Market & Publishing](market) — Browse, preview, install, and publish decks, interactive courses, custom card types, plugins, and themes.
:::

## AI & Agents

:::cards
- [AI Grading, Providers & Privacy](ai-grading) — Configure optional AI and hybrid grading via Etude AI credits, ChatGPT Plus/Pro, OpenRouter, direct API keys, or local models.
- [Ask Etude & External Agents (ACP)](ask-and-acp) — Use the in-app Ask panel, connect external agents over ACP (Claude Code, Codex, Gemini CLI, Hermes, Antigravity), and manage undo snapshots.
- [MCP Server](mcp) — Expose your decks and Notebook to any Model Context Protocol client with the 14-tool etude mcp server.
:::

## Build & Extend

:::cards
- [Building Custom Card Types](custom-card-types) — Author HTML/CSS/JS card types with prepare.js, grade.js, shared assets, and live preview.
- [JSON Packs Format](packs) — Idempotent single-file JSON packs for sharing decks, backups, and agent-authored study material.
- [Custom Schedulers](custom-schedulers) — Write your own deterministic schedule.js to control availability, metrics charting, and retained state per deck.
- [Plugins](plugins) — Build and manage sandboxed desktop and web plugins with explicit, revocable permissions.
:::

## Reference

:::cards
- [CLI Reference](cli) — Automate every action across 356 CLI commands with stable JSON output, dry-run support, and etude commands.
- [Local HTTP API & Embeds](http-api) — Localhost REST endpoints, bearer-token authentication, security guards, and the /embed study view.
- [Security, Privacy & Data Flow](security) — Exact network flows, iframe and QuickJS sandboxes, agent guardrails, and vulnerability reporting.
:::

## At a glance

| Area | Capabilities in Etude v{{VERSION}} |
| --- | --- |
| **Flashcards** | 12 built-in card types (`basic` through `occlusion`), 20 interactive showcase types, procedural `generator` scripts, multi-face cards, and Anki `.apkg`/`.colpkg` import. |
| **Scheduling** | FSRS-6 default (`ts-fsrs`) with per-deck exam deadlines, preset inheritance, built-in `fsrs-rs` weight optimization, prerequisite gating (`concept::`/`needs::`), plus pluggable `drill`, `leitner`, and custom `schedule.js` schedulers. |
| **Notebook** | 7 note kinds (`page`, `folder`, `canvas`, `pdf`, `file`, `web`, `kanban`), KaTeX math, runnable Python (Pyodide) & JS, numbered pseudocode, Excalidraw, Kanban boards, wikilinks, backlinks, graph view, and plain local folders on disk. |
| **AI & Agents** | 100% optional and off by default. Supports `self`/`script`/`ai`/`hybrid` graders, BYOK (OpenRouter, Anthropic, OpenAI, Gemini, Groq, DeepSeek, xAI), ChatGPT Plus/Pro, Ollama/llama.cpp, in-app Ask panel, ACP agents, and `etude mcp`. |
| **Sync & Privacy** | Local SQLite (`~/.etude/etude.db`) + plain disk folders; no account required. Optional AES-256-GCM + Argon2id end-to-end encrypted Sync, free self-hosting, or shared folder sync. |
| **Automation** | 356 CLI commands with JSON stdout, `--dry-run` on 116 write commands, machine-readable `etude commands` catalog, idempotent `pack/1` JSON packs, and `/api/agenda.ics` calendar export. |

> [!TIP]
> **For AI agents & LLM systems:** Machine-readable documentation endpoints are served alongside these pages. Start with [`/llms.txt`](../llms.txt) for the concise overview, [`/llms-full.txt`](../llms-full.txt) for the full concatenated docs corpus, or [`/docs/sitemap.md`](sitemap.md) for the complete index. You can also append `.md` to any documentation URL (for example, `/docs/quickstart.md` or `/docs/search.md`) to fetch clean Markdown directly without HTML chrome.
