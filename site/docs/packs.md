---
title: JSON Packs Format
description: Complete reference for Etude's idempotent pack/1 JSON format covering all 12 built-in card types (including image occlusion), presets, decks, tags, custom types with assets, custom schedulers, inline media, validation, and AI authoring tips.
section: Build & Extend
order: 19
schema: article
last-updated: 2026-12-08
---

An Etude pack (`"etude": "pack/1"`) is a single portable JSON file that bundles presets, decks, tag instructions, custom schedulers, custom card types (with embedded assets), and flashcard items. Importing a pack is **transactional and idempotent**: items match by stable `id`, so re-importing an edited pack updates card content in place while preserving every review and FSRS schedule.

## Top-level pack schema

Every top-level key except `"etude": "pack/1"` is optional. Any deck referenced by an item but omitted from `decks` is created automatically with defaults.

```json
{
  "etude": "pack/1",
  "name": "Networks Midterm",
  "description": "Optional Markdown overview.",
  "presets": [
    {
      "id": "exam",
      "name": "Exam cram",
      "config": { "desiredRetention": 0.92, "deadline": "2026-10-23T16:30:00-07:00" }
    }
  ],
  "decks": [
    {
      "name": "Networks",
      "preset": "exam",
      "description": "Core transport and network layer concepts.",
      "instructions": "Grading notes read by the AI grader for every item in this deck."
    }
  ],
  "tags": [
    {
      "name": "net::delay",
      "description": "Packet delay formulas.",
      "instructions": "Accept equivalent SI units when the conversion is correct."
    }
  ],
  "schedulers": [],
  "types": [],
  "items": []
}
```

- **Order of application:** `importPack` applies `schedulers` → `presets` → `types` (including `assets`) → `decks` → `tags` → `items` inside a single SQLite transaction. If any item fails validation, the entire import rolls back.
- **Inline media in item fields:** Packs do not use a separate top-level `media` array. Instead, any item field whose entire value is a base64 `data:` URL (`image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/svg+xml`, `image/avif`, `audio/mpeg`, `audio/ogg`, `audio/wav`, `video/mp4`, `video/webm`) is automatically extracted into the collection's media store and rewritten to `/media/files/<sha256>.<ext>`. Shared card-type files travel inside each custom type's `"assets": { "<name>": "<base64>" }` map.
- **Notes:** Notebook pages live separately from `pack/1` flashcard packs; export notes individually (`etude note export` / `GET /api/notes/:id/export`) or collaborate via [shared spaces](sharing).

## Item shape

```json
{
  "id": "net.w1.dtrans-1",
  "type": "numeric",
  "deck": "Networks::1 Introduction",
  "tags": ["net::delay", "concept::net::transmission-delay"],
  "fields": {
    "prompt": "A 1000-byte packet on a 10 Mbps link. Transmission delay in ms?",
    "answer": 0.8,
    "unit": "ms"
  },
  "source": "Intro slides p. 27",
  "notes": "Optional private author note",
  "archived": false
}
```

- **`id`** *(required)*: Globally unique, lowercase dotted slug (`course.unit.topic-n`). Never reuse an ID for unrelated content.
- **`type`** *(required)*: One of the 12 built-in type IDs below or a custom type ID defined in `types` (or already in the collection).
- **`deck`** *(required)*: Full hierarchy path separated by `::`.
- **`tags`**: Hierarchical with `::`. Prefix with `concept::` and `needs::` to enable prerequisite ordering (see [Custom Schedulers](custom-schedulers#prerequisites)).
- **`fields`**: Type-specific fields. Markdown fields support GitHub Markdown, tables, syntax-highlighted code fences, images, and KaTeX (`$inline$`, `$$display$$`). Optional `fields.generator` runs JavaScript (`function (rng, learner)`) before `prepare` to produce fresh variants per review (keep valid static fields alongside it for search and previews). Optional `fields.demo` and `fields.demoGrade` supply example answers for watch-mode decks.
- **`source`**: Provenance shown after answering.

## All 12 built-in card types

Fields marked *(private)* never reach the card iframe until after submission.

### 1. `basic` — Front & back (self-rated)

| Field | Type | Notes |
| --- | --- | --- |
| `front` | markdown | Question side |
| `back` | markdown *(private)* | Answer side |
| `extra` | markdown *(private)*, optional | Additional context beneath the answer |

```json
{ "id": "demo.basic.1", "type": "basic", "deck": "Demo", "fields": { "front": "What does **FSRS** optimize?", "back": "Review intervals from memory stability and difficulty." } }
```

### 2. `typed` — Exact or loose text match

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `answers` | string[] *(private)* | Any entry counts as correct |
| `match` | `"loose"` (default) \| `"exact"` \| `"regex"` | `loose` ignores case, outer/repeated whitespace, and trailing punctuation |
| `placeholder` | text, optional | Input placeholder |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.typed.1", "type": "typed", "deck": "Demo", "fields": { "prompt": "Chemical symbol for gold?", "answers": ["Au"], "match": "loose" } }
```

### 3. `numeric` — Single or multi-part numbers with tolerance

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `answer` | number *(private)* | Single-part answer (accepts `1.5`, `1,5`, `3e-3`, `1/8`, simple arithmetic) |
| `unit` | text, optional | Displayed beside input |
| `tolerance` | number, optional | Relative tolerance, default `0.01` (1%) |
| `parts` | array, optional | Multi-part form: `[{ "label": "md", "answer": 1.2, "unit": "ms", "tolerance": 0.01 }]` |
| `explanation` | markdown *(private)*, optional | Worked solution |

```json
{ "id": "demo.numeric.1", "type": "numeric", "deck": "Demo", "fields": { "prompt": "Resistance for $V=12\\text{ V}$, $I=3\\text{ A}$?", "answer": 4, "unit": "Ω", "tolerance": 0.01 } }
```

### 4. `mcq` — Multiple choice (single or multi-select)

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `options` | `[{ "text": "md", "correct": true, "why": "md" }]` *(correctness private)* | Choice list |
| `multiple` | boolean, optional | Defaults to `true` when >1 option is correct |
| `shuffle` | boolean, default `true` | Shuffles option order per review |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.mcq.1", "type": "mcq", "deck": "Demo", "fields": { "prompt": "Which is prime?", "options": [{ "text": "21" }, { "text": "29", "correct": true, "why": "Divisible only by 1 and 29." }, { "text": "33" }] } }
```

### 5. `order` — Arrange steps in sequence

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `steps` | markdown[] *(private order)* | Listed in correct order; presented shuffled |
| `explanation` | markdown *(private)*, optional | Partial credit uses longest increasing subsequence (`std.lis`) |

```json
{ "id": "demo.order.1", "type": "order", "deck": "Demo", "fields": { "prompt": "Order from smallest to largest.", "steps": ["byte", "kilobyte", "megabyte", "gigabyte"] } }
```

### 6. `match` — Pair left and right items

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `pairs` | `[["left md", "right md"]]` *(private pairing)* | Right column is shuffled |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.match.1", "type": "match", "deck": "Demo", "fields": { "prompt": "Match layer to PDU.", "pairs": [["Transport", "Segment"], ["Network", "Datagram"], ["Link", "Frame"]] } }
```

### 7. `cloze` — Fill in the blanks

| Field | Type | Notes |
| --- | --- | --- |
| `text` | markdown with blanks | `{{answer}}`, alternatives `{{80|eighty}}`, hint `{{answer::hint}}` |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.cloze.1", "type": "cloze", "deck": "Demo", "fields": { "text": "HTTP defaults to port {{80::web}} and HTTPS to {{443}}." } }
```

### 8. `free` — Open-ended answer (AI-graded)

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `reference` | markdown *(private)* | Model answer |
| `rubric` | markdown *(private)*, optional | Required points, acceptable equivalents, common mistakes |
| `input` | `"long"` (default) \| `"text"` \| `"code"` \| `"plain"` | `long` renders live Markdown + KaTeX preview as you type |
| `language` | text, optional | Syntax language when `input: "code"` |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.free.1", "type": "free", "deck": "Demo", "fields": { "prompt": "Why does spaced repetition beat cramming?", "reference": "Reviewing just before forgetting increases memory stability more than massed repetition.", "rubric": "Must mention spacing or reviewing near forgetting." } }
```

### 9. `math` — Algebraic equivalence grading

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Question |
| `answers` | list *(private)* | Accepted LaTeX or plain expressions (`\frac{\sqrt3}{2}`, `sqrt(3)/2`) |
| `form` | `"any"` (default) \| `"exact"` \| `"same"` | `exact` gives half credit to decimals; `same` checks factored/simplified form |
| `ordered` | boolean, default `false` | Compare lists in order rather than as sets |
| `placeholder` | text, optional | Input hint |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.math.1", "type": "math", "deck": "Demo", "fields": { "prompt": "Factor $x^2 - 5x + 6$.", "answers": ["(x-2)(x-3)"], "form": "same" } }
```

### 10. `code` — Syntax-highlighted code editor + sandbox tests / AI

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Problem statement |
| `language` | text, default `"python"` | Any CodeMirror language (~140 supported) |
| `starter` | code, optional | Initial editor contents |
| `reference` | code *(private)* | Reference solution (`etude pack check` verifies JS references against `tests`) |
| `tests` | json *(private)*, optional | JavaScript only: `[["fn(3)", 6], ...]` evaluated in QuickJS |
| `rubric` | markdown *(private)*, optional | Guidance for AI grading (non-JS or no `tests`) |
| `explanation` | markdown *(private)*, optional | Shown after grading |

```json
{ "id": "demo.code.1", "type": "code", "deck": "Demo", "fields": { "prompt": "Write `square(n)` returning $n^2$.", "language": "js", "starter": "function square(n) {\n  \n}", "reference": "function square(n) { return n * n; }", "tests": [["square(4)", 16], ["square(-3)", 9]] } }
```

### 11. `draw` — Canvas drawing (vision AI or self-rated)

| Field | Type | Notes |
| --- | --- | --- |
| `prompt` | markdown | Drawing prompt |
| `reference` | markdown *(private)* | Description or reference image of a correct drawing |
| `rubric` | markdown *(private)*, optional | Vision grading criteria |
| `background` | `"blank"` \| `"grid"` (default) \| `"lines"` | Canvas backdrop |

```json
{ "id": "demo.draw.1", "type": "draw", "deck": "Demo", "fields": { "prompt": "Sketch a forgetting curve with one review.", "reference": "Exponential decay from 100%, jumping back up at the review with a flatter second decay.", "background": "grid" } }
```

### 12. `occlusion` — Image occlusion (one card per box or group)

| Field | Type | Notes |
| --- | --- | --- |
| `image` | text | Media URL (`/media/files/…`) or inline `data:image/...;base64,...` unpacked on import |
| `boxes` | json *(private)* | `[{ "id": "b1", "x": 0.12, "y": 0.3, "w": 0.1, "h": 0.05, "label": "Aorta\|aortic arch", "group": "vessels" }]` (coordinates `0..1`; empty `label` self-grades) |
| `mode` | `"hide-all"` (default) \| `"hide-one"` | Hide all boxes vs. hide only the tested box |
| `header` | markdown, optional | Heading shown above the image |
| `extra` | markdown *(private)*, optional | Revealed after answering |

```json
{
  "id": "demo.occlusion.1",
  "type": "occlusion",
  "deck": "Anatomy",
  "fields": {
    "header": "Name the highlighted vessel.",
    "image": "/media/files/heart-diagram.png",
    "mode": "hide-all",
    "boxes": [
      { "id": "aorta", "x": 0.42, "y": 0.18, "w": 0.14, "h": 0.08, "label": "Aorta|aortic arch" },
      { "id": "vena", "x": 0.25, "y": 0.22, "w": 0.12, "h": 0.08, "label": "Superior vena cava" }
    ]
  }
}
```

## Embedding custom types & assets

Include any custom card type objects directly in the top-level `types` array (see [Building Custom Card Types](custom-card-types)). Shared binary/data files travel as base64 inside each type's `assets` map (`"assets": { "map.json": "eyJ..." }`). `etude pack export` automatically bundles custom types, their assets, and any custom schedulers referenced by the exported decks, presets, or types.

## CLI workflow: scaffold, check, dry-run, import & export

```bash
# Scaffold a starter pack with valid examples
etude pack new physics.pack.json --deck "Physics" --prefix phys

# Validate JSON, fields, custom types, code tests, and generators across 200 seeds (no DB needed)
etude pack check physics.pack.json
etude pack check *.pack.json --seeds 1000 --with-db

# Preview exact counts without writing to SQLite
etude pack import physics.pack.json --dry-run

# Import transactionally (or pipe from stdin using `-`)
etude pack import physics.pack.json
cat physics.pack.json | etude pack import -

# Export a deck or search query (excludes review history and paid Market items)
etude pack export --deck "Physics" -o physics.pack.json
etude pack export --query "tag:exam::core" -o core.pack.json
```

## Tips for AI agents generating packs

- **Always run `etude pack check` before `etude pack import`:** `pack check` exits with code `4` on schema errors, missing `needs::` prerequisite targets, failing JavaScript reference tests, or generators that throw or return invalid fields over 200 random seeds (both with and without adaptive `learner` objects).
- **Prefer deterministic types when possible:** Use `numeric` (with `generator`), `math`, `code` (with `tests`), `cloze`, `order`, `match`, or `occlusion` so learners get instant offline grading; reserve `free` and `draw` for concepts that genuinely require open-ended synthesis.
- **Assign stable, descriptive IDs:** Use `<course>.<unit>.<slug>-<n>` so future edits update existing cards in place instead of creating duplicates.
- **Pair `generator` with static fields:** Always keep realistic static `prompt`, `answer`, and `explanation` values next to `fields.generator` so search indexing and Browse previews remain readable.

## Related docs

- [Building Custom Card Types](custom-card-types) — authoring types bundled in `pack.types`
- [Custom Schedulers (schedule.js)](custom-schedulers) — prerequisite tags and `pack.schedulers`
- [Etude Market & Publishing](market) — publishing packs to the community or paid Market
- [MCP Server (etude mcp)](mcp) — importing packs from AI agents via `etude_run`
