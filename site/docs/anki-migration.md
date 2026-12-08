---
title: Migrating from Anki
description: Import Anki .apkg decks and .colpkg collections into Etude with media, tags, notetypes, image occlusion, and FSRS review history intact.
section: Start here
order: 4
schema: howto
last-updated: 2026-12-08
---

Etude imports Anki `.apkg` deck exports and `.colpkg` full-collection exports in both the modern zstd-compressed format and the legacy schema. Decks, notes, cards, templates, CSS, tags, media, presets, image occlusion masks, and review history (including FSRS memory state) carry over cleanly — and re-importing updates in place without duplicating reviews or overwriting progress made in Etude.

## 1. Export from Anki

In Anki, choose **File → Export**:

- Pick **Anki Deck Package (`.apkg`)** to move one deck, or **Anki Collection Package (`.colpkg`)** to move your entire library.
- Keep **Include scheduling information** checked if you want your review log, due dates, and FSRS stability/difficulty brought into Etude.
- Keep **Include media** checked so images and audio travel inside the archive.

Both newer Anki 23.10+ exports (zstd format) and older `.apkg`/`.colpkg` exports are supported.

## 2. Preview the import (optional dry run)

Before writing to your collection, run a dry run from the CLI. Etude executes the entire import inside a database transaction and rolls it back, returning the exact report a real import will produce:

```sh
etude anki import spanish.apkg --dry-run
```

## 3. Import via UI, CLI, or HTTP API

- **In the app:** Open **Library**, click **Import**, and select your `.apkg` or `.colpkg` file (the same picker accepts Etude JSON packs).
- **From the CLI:**

```sh
# Import content, media, and scheduling/review history
etude anki import spanish.apkg

# Import content only (all cards start as new, no review history)
etude anki import spanish.apkg --no-scheduling

# Nest every imported deck under a parent deck (for example "Anki::Spanish")
etude anki import backlog.colpkg --deck-prefix "Anki"
```

- **Over the HTTP API:**

```sh
curl -X POST --data-binary @spanish.apkg \
  -H 'Content-Type: application/octet-stream' \
  'http://127.0.0.1:4610/api/anki/import?dryRun=1&scheduling=1&deckPrefix=Anki'
```

## 4. What comes across vs. what does not

### Preserved on import

| Anki | Etude |
| --- | --- |
| **Notetype** (fields, templates, CSS) | One card type named `anki-<name>`; templates compile into `prepare.js` with one face per template (`t0`, `t1`, …). |
| **Note** | One item with id `anki-<guid>`; fields are stored as `html` and editable as source. |
| **Card** | One card per template face (`t0`…) or active cloze (`c1`…). Empty clozes do not create cards. |
| **Deck hierarchy (`Parent::Child`)** | Matching `Parent::Child` deck tree (only decks holding cards are created), plus HTML deck descriptions with rewritten media URLs. |
| **Deck config** | Preset `anki-<name>` carrying learning/relearning steps, daily new/review limits, max interval, desired retention, sibling burying, and FSRS weights. |
| **Tags (`topic::sub`)** | Identical hierarchical tags. |
| **Media files** | Copied into `<collection>/media/anki/<name>` and rewritten to `/media/anki/<name>` in `<img src>`, `url()`, and `[sound:]`. |
| **Review log (`revlog`)** | Etude reviews keeping original timestamps, answer durations, and ratings (ease 1–4). |
| **FSRS memory state** (`s`, `d`, `lrt`) | Card `stability`, `difficulty`, and `last_review`. |
| **Card queues** | Suspended (`-1`) stays suspended; buried (`-2`/`-3`) stays buried until next day; new stays new. |
| **Template syntax & MathJax** | `{{FrontSide}}`, `{{#F}}`, `{{^F}}`, `{{cloze:F}}`, `{{type:F}}`, `{{type:cloze:F}}`, `{{hint:F}}`, `{{text:F}}`, `{{furigana:F}}`, `{{Tags}}`, `{{Deck}}`, `{{Subdeck}}`, `{{Card}}`, `{{Type}}`, plus `\(...\)` and `\[...\]` MathJax rendered by Etude's TeX renderer. |
| **Dark mode (`.nightMode`)** | Mapped to Etude's dark themes; forced Anki white backgrounds are stripped so your theme shows through. |
| **Type-in-answer (`{{type:}}`)** | Gets a `script` grader using loose comparison (falls back to self-grading if needed). All other imported notetypes default to `self` grading. |
| **Image Occlusion** | Converted directly into Etude's built-in [`occlusion`](card-types#occlusion-image-occlusion) card type (both Anki 23.10+ built-in IO and Image Occlusion Enhanced add-on). |

### How Image Occlusion converts

- **Anki built-in Image Occlusion (23.10+):** Rectangles, ellipses, and polygons (via bounding box) become normalized `0..1` boxes. Same-cloze shapes merge into one group (one card); `oi=1` maps to `hide-all` and without it to `hide-one` (using the majority if mixed). `Header`, `Back Extra`, and `Comments` map to `header` and `extra`, keeping history on face `cN`.
- **Image Occlusion Enhanced add-on:** Per-shape notes are merged into one `occlusion` item per SVG mask (`ao` → `hide-all`, `oa` → `hide-one`, `<g>` → group), preserving history on face `nN`. Unreadable masks fall back to a generic imported notetype and appear in `skipped`.
- **Adding typed labels later:** Because Anki IO formats store box coordinates rather than text answers, imported occlusion cards start as reveal-and-self-grade. Add a label to any box in Etude's editor to switch that card to typo-tolerant typed grading while keeping its full review history.

### What does not carry over

- **Filtered decks:** Skipped and listed in `skipped`; their cards import cleanly into their home decks.
- **Add-on template scripts and tags:** Add-on-specific tags (`{{TTS}}`, `{{tts}}`, add-on `{{#tag}}` conditionals) render empty, and `{{kanji:Field}}` renders as plain text without a drawing canvas.
- **Live `{{Tags}}` / `{{Deck}}` fields:** Imported as snapshot hidden fields (`Anki_Tags`, `Anki_Deck`), so moving or retagging an imported item later does not mutate those template placeholders unless you re-import.
- **Per-notetype browser options:** Only templates and CSS carry over.
- **Two-way sync back to Anki:** Scheduling import is one-way from Anki into Etude.

## 5. Understand the import report

Every import (and `--dry-run`) returns a structured JSON report:

```json
{
  "format": "new",
  "dryRun": false,
  "scheduling": true,
  "types": { "created": 7, "updated": 0, "unchanged": 0 },
  "presets": { "created": 2, "updated": 0, "unchanged": 0 },
  "decks": 3,
  "items": { "created": 10, "updated": 0, "unchanged": 0 },
  "cards": 14,
  "reviews": 16,
  "read": { "notes": 10, "cards": 14, "reviews": 16 },
  "media": { "files": 3, "bytes": 8123 },
  "skipped": [
    { "what": "deck", "name": "Cram", "reason": "filtered deck; its cards go to their home deck" }
  ]
}
```

- `read` reports raw counts in the Anki package before de-duplication.
- `skipped` explains anything intentionally omitted (filtered decks, unused notetypes, manual/ungraded revlog entries, unsafe media filenames).

## 6. Convert Anki cloze notes to typed built-in cloze (optional)

Imported Anki cloze notes preserve Anki's layout and remain self-graded. If you want to convert a note to Etude's built-in interactive [`cloze`](card-types#cloze-cloze) type (where you type each blank directly), use `etude anki cloze` to rewrite the markers:

```sh
etude anki cloze 'Two {{c1::sheep::sheep}} and three {{c2::geese::goose}} were grazing.'
# {"text":"Two {{sheep::sheep}} and three {{geese::goose}} were grazing.","blanks":2}
```

Pass `--slash-alternatives` to expand slash forms like `in/into` into `{{in|into|in/into}}`. All `c1`, `c2`, … markers become blanks on the built-in type's single card; convert any surrounding HTML in the field to Markdown before saving.

## 7. Re-importing safely

Because item IDs derive from Anki note GUIDs (`anki-<guid>`) and type/preset IDs derive from their names, importing an updated export of the same deck or collection is safe and idempotent:

- Edited notes update in place; unchanged items and presets report `unchanged`.
- Reviews and cards are never duplicated.
- **Progress made in Etude is protected:** Any card that already has reviews recorded in Etude keeps its Etude state and history instead of being reset to Anki's copy.
- Cards are never auto-deleted when a cloze or optional reverse disappears from an Anki export; delete unwanted cards manually or inspect leftover faces with `etude card list is:leftover`.

> [!NOTE]
> Media files from a re-imported package overwrite existing files of the same path under `media/anki/`.
