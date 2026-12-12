---
title: Core Concepts & Architecture
description: Understand Etude's data model, card lifecycle, separation between card types and schedulers, Morning Desk, Local Calendar, Notebook, declarative UI plugins, and where files live on disk.
section: Start here
order: 3
schema: article
last-updated: 2026-12-12
---

Etude separates three concerns that traditional flashcard apps tangle together: **what** you practice (an *item*), **how** you answer and get graded (a *card type* and its *grader*), and **when** it comes back (the deck's *scheduler*). Because each layer is independent, any interactive card type can run on FSRS-6, Leitner boxes, a daily drill, or your own scheduling script without rewriting the card.

## Core entities

| Concept | What it is |
| --- | --- |
| **Deck** | A node in a `::`-delimited hierarchy (for example, `Biology::Cells::Membranes`). Holds items, optional descriptions, AI grading instructions, and scheduling overrides. Subdecks inherit settings from their ancestors. |
| **Preset** | A named, reusable bundle of scheduling settings (desired retention, learning steps, daily limits, `autoRate` thresholds, exam deadline, scheduler choice). Several decks can share one preset and override individual keys locally. |
| **Item** | The content unit (analogous to a *note* in Anki): a stable string `id`, a `type`, a `deck`, a JSON `fields` object, hierarchical `tags` (`course::week1`), `source`, `notes`, and an optional `fields.generator` script for procedural variants. An item holds no scheduling state of its own. |
| **Card** | One schedulable face of an item (for example, `main`, `forward`/`reverse`, `c1`/`c2`, or per-box faces on `occlusion`). Stores scheduling state — FSRS `stability`, `difficulty`, `state`, `due`, `reps`, and `lapses`, or a JSON `sched_state` for script schedulers — plus `suspended` and `buried_until`. |
| **Card Type** | A small self-contained web app defining an item's `fields`, a sandboxed `template` (`template.html`, `style.css`, `card.js`), an optional server-side `prepare.js`, a `grader`, optional `faces`/`facesWhen`, shared `assets`, `metrics`, Watch-mode `demo`, and an optional default `scheduler`. Built-in types (`basic` through `occlusion`) use the exact same format as custom types. |
| **Grader** | Turns a submitted answer into a score in `[0, 1]`, verdict, feedback, and structured `details`. Four modes exist: `self`, `script`, `ai`, and `hybrid`. |
| **Attempt** | A complete record of one graded submission: the generated seed, rendered `view`, learner's raw `answer`, score, feedback, and grader `details` (such as WPM on a typing test or per-test output on a code card). |
| **Review** | A committed scheduling event once a rating (or drill completion) is applied to an attempt and the scheduler computes the next due date. History, Stats, rescheduling, and FSRS weight optimization read reviews. |
| **Scheduler** | Decides when a card returns and what state persists across runs. Built-in choices are `fsrs` (default), `drill`, and `leitner`; custom schedulers are folders containing `scheduler.json` and `schedule.js`. |
| **Pack** | An idempotent single-file JSON format (`etude: "pack/1"`) bundling presets, decks, custom types, custom schedulers, and items. Re-importing matches items by `id`, updating content in place while preserving review history. |
| **Market** | A Git-backed catalog of community decks, courses, card types, plugins, and themes installable from the app or `etude market`. |
| **Home (Morning Desk)** | The `/start` daily workspace snapshot (`etude home`, `home_summary` MCP tool) showing learner state, today's due/overdue/warm-up counts, Jump Back In recent notes/decks/chats, 7-day upcoming schedule, and non-destructive backlog spreading. |
| **Notebook** | A tree of 7 note kinds (`page`, `folder`, `canvas`, `pdf`, `file`, `web`, `kanban`) with interactive image resize/align, direct side-by-side columns, and tri-state to-dos stored in the collection alongside live local folders opened straight from disk. |
| **Local Calendar** | Local-first SQLite calendars and recurring RFC 5545 `RRULE` events (with IANA timezone/DST support, Day/Week/Month/Year views, FSRS due-card forecasts, note/deck links, `.ics` import/export, and desktop subscriptions) alongside the unified Agenda timeline. |
| **Plugins** | Desktop and web extensions running in sandboxed iframes (`sandbox="allow-scripts"`) with strict CSP headers, explicit revocable permissions, declarative `ui.style` sanitized CSS, `ui.layout` shell overrides, `ui.screen` full-screen views, the bundled **Interface Studio** starter, and `Ctrl+Shift+Alt+0` Safe Mode. |
| **Courses** | Self-contained interactive HTML courses (`etude: "course/1"`, up to 16 MiB) displayed in Library, served in a sandboxed iframe with live theme sync and SQLite progress persistence. |

## End-to-end card lifecycle

Every time you study a card — whether in the desktop app, web app, CLI, or MCP — Etude executes the same deterministic pipeline:

```text
Stored item fields (+ optional generator & seed)
        │
        ▼
  prepare.js  (QuickJS WASM sandbox on engine/server)
   ├──▶ view  (public data sent to card iframe; private fields stripped)
   └──▶ key   (answer key kept server-side; never sent to the iframe)
        │
        ▼
  Sandboxed card iframe  (template.html + style.css + card.js + runtime.js)
        │  user interacts & submits answer
        ▼
  Grader  (self | script in QuickJS | ai | hybrid)
        │  returns { score (0..1), verdict, feedback, details }
        ▼
  Attempt saved  ──▶  autoRate suggests Again / Hard / Good / Easy (if rated)
        │
        ▼
  Review recorded  ──▶  Deck's Scheduler (FSRS-6 / drill / leitner / schedule.js)
        │
        ▼
  Card updated with next due date & retained scheduling state
```

1. **Generation & preparation:** If `fields.generator` is set, Etude runs it inside the QuickJS WebAssembly sandbox with a deterministic seeded `rng` (recording the seed with the attempt so any variant can be replayed later). Then `prepare.js` transforms fields into `{ view, key }`. Private fields (`"private": true`) and `key` stay inside the engine and never enter the browser iframe before grading.
2. **Rendering & interaction:** The card renders in a sandboxed iframe with an opaque origin and strict Content-Security-Policy, receiving only `view`, theme variables, and type assets via `runtime.js`.
3. **Grading:** When you submit, `card.js` returns your structured answer to the engine:
   - `self`: Reveals the private fields/back and waits for your self-rating (1–4).
   - `script`: Runs `grade.js(answer, key, view, fields)` inside the QuickJS sandbox (no network, no filesystem, 500 ms limit).
   - `ai`: Sends the prompt, answer, reference, and cascaded grading instructions (item `rubric` → tag instructions → deck & parent deck `instructions` → type `instructions`) to the configured decision/feedback (or vision) model.
   - `hybrid`: Runs `grade.js` first; if the script returns `{ defer: true }` (for example, a non-JavaScript `code` card without sandboxed tests), the engine hands off to the AI grader.
4. **Rating & scheduling:** For rated schedulers (`fsrs`, `leitner`, or custom scripts with `ratings: true`), `autoRate` converts `score` into a suggested rating (`Good` at `>= 0.95`, `Hard` at `>= 0.5`, else `Again`). For unrated drills (`ratings: false`), there are no rating buttons — **Next** or **Go again** immediately commits the attempt and passes `attempt` (`score`, `details`, `ms`) to the scheduler.

## The plugin boundary: card types vs. schedulers

A core design rule in Etude is the strict boundary between **card types** and **schedulers**:

- **Card types decide the activity and grading:** What fields exist, what UI renders, how answers are captured, how they are scored, and which numeric `metrics` (like WPM or accuracy) are reported in `details`.
- **Schedulers decide availability and retained state:** When the card next enters the queue, whether rating buttons appear, and what state (`stability`/`difficulty` for FSRS, or arbitrary JSON `state` for script schedulers) survives across runs.

| Example | Card type responsibility | Scheduler responsibility |
| --- | --- | --- |
| **Interactive `math` card on `fsrs`** | Renders a live LaTeX math input, checks algebraic equivalence (`x(x+1)` = `x^2+x`), returns `score: 1`. | Converts `score` into a suggested rating, updates FSRS-6 `stability` and `difficulty`, applies exam `deadline` pull-in, and sets the next `due` date. |
| **`typing` test on `drill`** | Runs a timed or word-count Monkeytype-style test, computes `wpm`, `acc`, `raw`, and `consistency` in `details`, hides the Correct/Incorrect banner (`showVerdict: false`). | Shows **Next** / **Go again** (no ratings), brings the card back `perDay` times every `everyDays` days, and lets Stats chart WPM over time instead of a forgetting curve. |

A card type can declare a default `"scheduler"` (for instance, `typing` and `flippy` default to `"drill"`). That default applies automatically in any deck that has not explicitly chosen a scheduler; as soon as a deck, preset, or parent deck sets `scheduler`, the deck layer wins.

## Engine architecture across surfaces

Etude's core engine (`src/core/`) has no HTTP dependency and runs identically across four surfaces:

- **Desktop app (Electron):** Bundles the Node/Hono local server (`src/server/`, including the multiplexed `/api/ws` WebSocket) and React/Vite UI (`web/`), with 10 customizable sidebar items, 5 workspace presets, 5 startup home choices, and 9 built-in themes (`midnight` default), or attaches to an existing `etude serve` process or remote instance (`ETUDE_REMOTE`).
- **Web app (`etude.study/app/`):** Runs the exact same core engine and Hono routes inside a Web Worker backed by SQLite WebAssembly (`@sqlite.org/sqlite-wasm`) and OPFS — no backend server needed.
- **CLI (`etude`):** Opens the SQLite database directly in WAL mode (381 visible commands across 32 groups, so you can run CLI commands while the desktop app or `etude serve` is open).
- **MCP server (`etude mcp`):** Exposes 19 structured tools (15 in `--core`, 9 in `--read-only`) over stdio for Home, Notebook, Local Calendar, read-only plugin info, declarative JSON + Manim-TS Widget UI Kit, and the full CLI using the same direct WAL-mode database access.

## Where data lives on disk

By default, Etude stores everything under `ETUDE_HOME` (`~/.etude` on macOS and Linux, `%USERPROFILE%\.etude` on Windows):

| Path / Variable | Purpose |
| --- | --- |
| `~/.etude/etude.db` (`ETUDE_DB` / `--db`) | Your collection's SQLite database (decks, presets, items, cards, attempts, reviews, Notebook notes, installed courses, custom types/schedulers, plugins, and Sync metadata). |
| `~/.etude/media/` | Images, audio, video, PDFs, and drawings copied into the collection (next to the active `.db` file). Back this folder up alongside `etude.db`. |
| `~/.etude/.env` | API keys (`OPENROUTER_API_KEY`, etc.), written with mode `600`. Never stored in `etude.db` and never synced. |
| `~/.etude/sync/` | Device-local Sync tokens and unwrapped vault keys (directory mode `700`, file mode `600`). |
| Local folders on disk | Plain `.md`, code, PDF, HTML, and native `.etude` JSON files stay exactly where you opened them on disk — never copied into `etude.db`. |

> [!NOTE]
> Use `etude db backup` (or **Settings → Data**) to create a safe backup of your database, and remember to copy the sibling `media/` directory when moving a collection to a new machine.
