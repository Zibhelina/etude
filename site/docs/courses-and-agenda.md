---
title: Interactive Courses, Calendar & Agenda
description: Install and run self-contained course/1 interactive HTML courses with saved progress, plan classes and study blocks in Etude's local-first SQLite Calendar with RRULE recurrence and .ics interop, and track exam deadlines and Kanban due dates in Agenda.
section: Study & Cards
order: 9
schema: article
last-updated: 2026-12-12
---

Alongside decks and Notebook pages, Etude includes **Courses** for guided, self-contained interactive lessons stored in your Library, a **Local Calendar** with recurring events, FSRS due-card forecasts, and `.ics` interop, and **Agenda** for tracking all deck exam deadlines and Kanban task due dates in one timeline.

## Interactive Courses

An Etude course is a self-contained HTML application (`etude: "course/1"`, up to **16 MiB** per course) — either plain HTML/CSS/JS or built with Etude Course Kit — that sits in your Library next to your decks. Courses run offline, inherit your active Etude theme automatically, and persist progress locally in your collection's SQLite database.

### Security sandbox and live bridge

Installed courses render at `/frame-course/:id` inside an isolated sandboxed iframe (`Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; ...`) so untrusted course scripts cannot access your collection or app origin. The host page communicates with the course over `window.postMessage` keyed by `etudeCourse: "<id>"`:

- **Handshake:** When the course posts `{ etudeCourse: id, kind: "ready" }`, Etude immediately pushes the active theme and any saved progress state.
- **Live theme sync:** Etude posts `{ etudeCourse: id, kind: "theme", vars, colorScheme }` whenever the course loads or you switch themes/light/dark mode in Etude — passing standard CSS variables (`--background`, `--foreground`, `--card`, `--primary`, `--highlight`, `--success`, `--warning`, `--danger`, `--font-sans`, `--font-mono`, etc.) without reloading the iframe.
- **SQLite progress persistence:** When the course posts `{ etudeCourse: id, kind: "save" | "progress", state, doneCount, totalCount, minsLeft, currentId, currentTitle }`, Etude persists the state object (up to **512 KiB** JSON) in the `course_progress` table alongside your collection.

### Course package format (`course/1`)

A course package JSON contains `{ "manifest": { ... }, "html": "<!doctype html>..." }`:

| Manifest field | Required | Constraints / Purpose |
| --- | --- | --- |
| `etude` | Yes | Must be `"course/1"`. |
| `id` | Yes | Lowercase slug (`2`–`64` chars: `a-z`, `0-9`, `-`). |
| `name` | Yes | Course title (`1`–`120` chars). |
| `version` | Yes | Version string (`1`–`32` chars). |
| `subtitle`, `description`, `author`, `icon`, `language` | No | Display metadata shown in Library. |
| `tags`, `units`, `lessons` | No | Up to 12 tags, 64 unit titles, and 256 `{ id, title, unit?, minutes? }` lesson outlines (auto-extracted from Course Kit `window.COURSE` payloads when importing raw `.html`). |

You can import any of three sources:

1. **A local folder** containing `course.json` + `index.html` (or a standalone `index.html`).
2. **A standalone `.html` file** (Etude extracts `<title>`, `<meta name="description">`, and any embedded Course Kit metadata automatically).
3. **A `course/1` JSON package** or a **Market course** installed from the in-app Market or `etude market`.

### Managing courses via CLI

Every course operation is available through `etude course`:

```sh
# Validate a local course folder, .html file, or course/1 JSON before importing
etude course check ./my-course

# Import a course (supports --dry-run and metadata overrides like --id, --name, --icon)
etude course import ./my-course --dry-run
etude course import ./intro-dsp.html --name "Intro to DSP" --icon "🎛️"

# List installed courses and inspect outline + progress
etude course list
etude course show intro-dsp

# Export an installed course back to a portable course/1 JSON package
etude course export intro-dsp -o intro-dsp.course.json

# Reset saved progress or uninstall a course
etude course reset intro-dsp --yes
etude course remove intro-dsp --yes
```

Re-importing a course with the same `id` checks its deterministic SHA-256 hash (`manifest` + `html`), reporting `installed`, `updated`, or `unchanged` while keeping your saved progress intact.

## Local Calendar

Etude includes a full **local-first Calendar** stored directly in your collection's SQLite database (no cloud calendar account required, and synced end-to-end when [Etude Sync](sync) is enabled). Open it from the sidebar (**Calendar** / `/agenda`) to plan lectures, labs, exams, and study blocks alongside your review load:

- **Four calendar views:** Switch between **Day**, **Week**, **Month**, and **Year** views, toggle multiple color-coded local calendars on or off, and search across titles, locations, descriptions, URLs, and linked decks.
- **RFC 5545 `RRULE` recurrence & IANA timezones:** Schedule repeating classes or review blocks with standard recurrence rules (such as `FREQ=WEEKLY;BYDAY=TU,TH`) anchored to an IANA `timezone` (for example `America/Vancouver`) so recurring wall-clock times stay accurate across Daylight Saving Time transitions.
- **Scoped recurring edits (`this` / `following` / `all`):** Edit or delete a single occurrence (`this`), split a series from one date onward (`following`), or update the entire series (`all`).
- **Reminders & deep links:** Attach reminder offsets (minutes before start, such as `15, 60`) and link any event directly to an Etude **Notebook note** (`--note`) or **deck** (`--deck`) for one-click jumping from your schedule into your study material.
- **Daily FSRS due-card forecast overlay:** Overlay your projected daily FSRS due-card counts directly across calendar days (`--forecast` in CLI, `forecast: true` in MCP, or `?forecast=1` over HTTP) so you can balance study blocks against exam weeks.
- **`.ics` import, export & read-only subscriptions:** Import standard RFC 5545 `.ics` files idempotently by `UID`, export any single calendar or all calendars to `.ics`, and subscribe to external read-only `.ics` feeds on desktop / `etude serve` (`etude calendar subscribe` and `etude calendar sync`).

> [!NOTE]
> External `.ics` URL subscriptions (`calendar subscribe` / `calendar sync`) run strictly when initiated by you on the desktop server or CLI (browser builds block cross-origin feeds, and Ask Etude / `etude mcp` are blocked from fetching external calendar URLs). Offline `.ics` file import and export work everywhere.

### Calendar CLI & MCP tools

Every local calendar action is exposed through `etude calendar` and the [`calendar_read` / `calendar_write`](mcp) MCP tools:

```sh
# Create calendars and list expanded recurring events with FSRS due-card forecast
etude calendar create "Classes" --color "#6ca389"
etude calendar add "Linear Algebra Lecture" --calendar Classes \
  --start 2026-09-08T10:00:00-07:00 --end 2026-09-08T11:20:00-07:00 \
  --timezone America/Vancouver --rrule "FREQ=WEEKLY;BYDAY=TU,TH" \
  --reminder 15 --deck "Linear Algebra"
etude calendar events --start 2026-09-01 --end 2026-09-30 --forecast

# Edit or remove one occurrence, following occurrences, or the whole series
etude calendar update <event-id> --scope this --occurrence 2026-09-15T17:00:00.000Z --location "Room 204"
etude calendar remove <event-id> --scope following --occurrence 2026-10-01T17:00:00.000Z --yes

# Import, export, and manage external read-only .ics subscriptions
etude calendar import ./semester.ics --name "Fall Term"
etude calendar export --calendar Classes -o classes.ics
etude calendar subscribe "https://example.org/holidays.ics" --name "Holidays"
etude calendar sync --all
```

## Agenda

**Agenda** brings together every upcoming and overdue date across your workspace in a single read-only timeline alongside the Calendar:

- **Exam deadlines (`kind: "exam"`):** Drawn from active decks with a `deadline` (own, preset, or inherited). If a subdeck shares the same deadline as its parent, it is collapsed onto the parent row so the list stays clean. Each row shows the exam time, total cards, and unseen card count; clicking opens the deck.
- **Kanban tasks (`kind: "task"`):** Drawn from unarchived Kanban boards in your collection for cards with a due date outside done columns. Each row shows the board and column name; clicking opens the board.

> [!NOTE]
> Kanban boards stored as `.etude` files inside external local folders on disk are not currently included in Agenda. On phone builds (where the Notebook is hidden), task rows display as read-only information without opening a board.

### Timeline buckets and filters

Agenda automatically groups items by local date into five chronological buckets (omitting empty buckets):

1. **Overdue** — Kanban tasks whose due date is before today (highlighted in danger tone; exams are never marked overdue).
2. **Today** — Exams and tasks scheduled for today.
3. **Next 7 days** — Items due within the next 7 calendar days.
4. **Later** — Items beyond 7 days out.
5. **Past** — Exams whose deadline timestamp has already passed (hidden by default; toggle **Show past exams** or pass `--past` to view them).

Use the filter bar to switch between **All**, **Exams**, and **Tasks**.

### iCalendar (`.ics`) export and CLI

Click **Export** in Agenda (or call `/api/agenda.ics`) to download a standard `etude-agenda.ics` file compatible with Apple Calendar, Google Calendar, Outlook, and Thunderbird:

- Each **exam** exports as a **1-hour timed event** starting at the deck's deadline timestamp.
- Each **task** exports as an **all-day event** on its due date.
- Events keep stable UIDs across re-exports when dates or titles change (export is one-way from Etude to your calendar).

```sh
# View upcoming exams and Kanban tasks as JSON
etude agenda
etude agenda list --kind exam --past

# Export an iCalendar file
etude agenda export -o etude-agenda.ics
etude agenda export --kind exam --past -o exams.ics
```

Over HTTP, fetch `/api/agenda.ics` directly with optional `?kind=exam|task` and `?past=1` query parameters.
