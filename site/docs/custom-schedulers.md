---
title: Custom Schedulers (schedule.js)
description: Pair any deck or card type with FSRS-6, built-in Drill or Leitner schedulers, or your own deterministic schedule.js script running in QuickJS, plus prerequisite graphs and custom Stats histograms.
section: Build & Extend
order: 20
schema: article
last-updated: 2026-12-08
---

In Etude, **card types** decide how a card renders and grades, while **schedulers** decide *when* the card comes back. Every deck uses **FSRS-6** by default, or you can assign built-in `drill`, built-in `leitner`, or your own JavaScript scheduler (`schedule.js`) to any deck, preset, or card type. Switching schedulers never deletes review history—rescheduling replays your log cleanly through the new algorithm.

## Built-in schedulers

Assign a scheduler in a deck's **Options**, inside a preset, with `etude deck set "Deck" scheduler=<id>`, or as a card type's default (`"scheduler": "drill"` in `type.json`, which applies whenever no deck/preset/parent overrides it):

| Scheduler ID | Prompts for 1–4 rating | Default options | Best for |
| --- | --- | --- | --- |
| `fsrs` *(default)* | Yes (Again / Hard / Good / Easy) | Preset FSRS weights, retention, deadline | Long-term memory retention; predicts recall and schedules just before forgetting. |
| `drill` | No (**Next** / **Go again**) | `perDay: 1` (`0` = unlimited), `everyDays: 1` | Skill training with measurable metrics (typing WPM, scales, mental math, sight reading). |
| `leitner` | Yes (Again / Hard / Good / Easy) | `boxes: "1, 2, 4, 8, 16, 32"` | Classic box progression: pass moves up 1 box (Easy +2), miss returns to box 1. |

```bash
# Turn a deck into a 3-run daily drill
etude deck set "Typing" scheduler=drill schedulerOptions.perDay=3 schedulerOptions.everyDays=1
```

## Writing a custom scheduler

A custom scheduler is a folder with two files:

```text
every-monday/
  scheduler.json
  schedule.js
```

### Manifest (`scheduler.json`)

```json
{
  "id": "every-monday",
  "name": "Every Monday",
  "description": "Schedules the card for the next Monday, every N weeks.",
  "ratings": false,
  "stats": { "groupBy": "weekBucket", "label": "Week bucket" },
  "options": [
    { "name": "weeks", "kind": "number", "label": "Every", "suffix": "weeks", "default": 1, "min": 1, "max": 52 }
  ]
}
```

- **`id`:** Lowercase slug (`^[a-z0-9][a-z0-9-]{0,63}$`). Cannot be `"fsrs"`.
- **`ratings`:** `true` shows Again / Hard / Good / Easy buttons after grading; `false` shows **Next** and **Go again** and records the grader's score/details directly.
- **`options`:** Configurable per-deck parameters (`kind`: `"number"`, `"boolean"`, or `"text"`). Values coerce automatically, clamp `min`/`max` for numbers, appear in the deck's Options UI, and can be set via `etude deck set "Deck" schedulerOptions.<name>=<value>`.
- **`stats` *(optional)*:** `{ "groupBy": "box", "label": "Box" }` charts a histogram in Stats from any top-level or dotted path in the returned `state` object.

### Script (`schedule.js`)

`schedule.js` is the body of `function (card, attempt, options, ctx)` and must return `{ due, state }`:

```js
// Return the start of the study day on the Nth upcoming Monday.
let target = 0;
let seen = 0;
for (let i = 1; i < ctx.day.length; i++) {
  if (new Date(ctx.day[i]).getDay() === 1 && ++seen === options.weeks) {
    target = i;
    break;
  }
}
const runs = (card.state?.runs ?? 0) + 1;
return {
  due: ctx.day[target],
  state: { runs, weekBucket: Math.min(runs, 5) }
};
```

#### Arguments passed to `schedule.js`

| Parameter | Shape & meaning |
| --- | --- |
| `card.state` | Whatever your script returned as `state` on the previous review (`null` on the first review). |
| `card.reps`, `card.due`, `card.lastReview`, `card.created` | Review count (excluding this attempt) and ISO timestamps. |
| `attempt.rating` | `1`–`4` when `ratings: true`, otherwise `null`. |
| `attempt.score`, `attempt.verdict` | Grader score (`0..1`) and verdict (`"correct"`, `"partial"`, `"incorrect"`), or `null` when self-rated. |
| `attempt.details` | Structured object returned by the card type's grader (e.g. `{ wpm, acc }`). |
| `attempt.ms`, `attempt.at` | Answer duration in milliseconds and ISO timestamp. |
| `options` | Resolved option values (deck overrides merged onto `scheduler.json` defaults). |
| `ctx.now` | Current review timestamp as an ISO string. |
| `ctx.day` | Array of **400** ISO timestamps representing the start of each study day (`ctx.day[0]` is today, `ctx.day[1]` is tomorrow, up to 399 days ahead). |
| `ctx.doneToday` | Number of reviews already recorded for this card today (excluding this one). |
| `ctx.history` | Up to **50** prior results for this card, oldest first: `[{ at, rating, score }]`. |

#### Return value

Return `{ due, state }`:
- **`due`:** An ISO date string, Unix millisecond timestamp, or `null` (defaults to `ctx.now`). Returning `ctx.now` or a past date keeps the card immediately ready.
- **`state`:** Any JSON-serializable value (or `null`) persisted on the card and passed back as `card.state` on the next review.

## QuickJS sandbox & determinism guarantees

Every scheduler script executes inside Etude's QuickJS WebAssembly sandbox:

- **Strict isolation:** No network, filesystem, timers, or host globals; only JSON crosses the boundary.
- **500 ms timeout:** Runaway scripts abort cleanly. If `schedule.js` throws or times out, the review is not committed and the card stays untouched.
- **Deterministic clock:** `Date.now()` and argument-free `new Date()` are pinned to `ctx.now`.
- **Seeded `Math.random()`:** Seeded via FNV-1a from `<cardKey>:<reps + 1>`, so two cards answered identically draw different jitter while every device in a [synced collection](sync) replays the exact same schedule. Sync replays also use UTC study-day boundaries and stable review-ID tie-breaking.

## Charting metrics & state histograms in Stats

Stats adapts automatically to each deck's scheduler:

- **FSRS decks** display recall now, forgetting curve, memory strength, forecast, and weakest tags.
- **Rated script schedulers (`ratings: true`)** display due counts, forecast, pass rate, rating breakdown, practice days, and a state histogram when `stats.groupBy` is defined (for example Leitner's **Cards by box**).
- **Drills (`ratings: false`)** stay out of the due forecast ("N drills ready" on All Decks) and plot the card type's `metrics` over time:

```json
"metrics": [
  { "key": "wpm", "label": "WPM", "better": "higher", "digits": 0 },
  { "key": "acc", "label": "Accuracy", "unit": "%", "digits": 0 }
]
```

If a card type omits `metrics`, Stats charts `score` plus every top-level numeric key inside `grade.details`.

## Switching schedulers & rescheduling

When you change a deck's scheduler, existing reviews remain untouched in the database. Run **Reschedule** in the UI or `etude card reschedule --deck "Deck"` to replay history through the new scheduler:
- Switching to a script scheduler replays each review in order through `schedule.js`.
- Switching back to FSRS replays rated answers directly and maps unrated drill scores to ratings using the deck's `autoRate` thresholds.

## Prerequisites

While schedulers control *when* seen cards return, **prerequisites** control *which new cards unlock first*. Enable them per deck (`etude deck set "Algorithms" prerequisites=true`) and tag items with:

- `concept::<path>` — concept(s) the item teaches (e.g. `concept::algo::gcd`).
- `needs::<path>` — concept(s) that must be mastered first (`needs::algo::gcd` is satisfied by `concept::algo::gcd` and any child tag under it).

| Deck setting | Default | Effect |
| --- | --- | --- |
| `masteryStreak` | `1` | Consecutive passing answers required after graduating to review. |
| `masteryShare` | `1` | Fraction of a concept's cards that must be mastered to unlock dependents. |
| `conceptsInProgress` | `2` | Maximum active unmastered concepts introduced simultaneously (`0` = unlimited). |
| `implicitReviews` | `false` | Credits a due prerequisite card for one interval when a dependent card is answered correctly (without altering FSRS history). |

Inspect your prerequisite graph and mastery status with `etude stats concepts "Algorithms"`. Cycles are detected and reported without deadlocking study.

## What stays FSRS-only

Decks using non-FSRS schedulers skip FSRS-specific features: weight optimization (`etude deck optimize` / `etude preset optimize` / `/api/optimize`), exam deadlines, desired retention, learning steps, recall predictions, forgetting curves, memory strength, and true retention. Daily limits, sibling burying, prerequisites, and ordering still apply to every scheduler.

## CLI workflow (`etude scheduler`)

```bash
# Inspect built-in and custom schedulers
etude scheduler list
etude scheduler show leitner

# Export a built-in scheduler as a starting template
etude scheduler export drill -o ./my-drill

# Validate and import a custom scheduler (directory, JSON file, or stdin `-`)
etude scheduler validate ./every-monday
etude scheduler import ./every-monday --dry-run
etude scheduler import ./every-monday

# Point a deck at it and replay existing history if needed
etude deck set "Weekly Review" scheduler=every-monday schedulerOptions.weeks=2
etude card reschedule --deck "Weekly Review"

# Reset an edited built-in or delete an unused custom scheduler
etude scheduler reset drill --yes
etude scheduler delete every-monday --yes
```

Custom schedulers used by exported decks, presets, or types are bundled automatically in `pack.schedulers` when running `etude pack export`.

## Related docs

- [Building Custom Card Types](custom-card-types) — setting a default `scheduler` and `metrics` on a card type
- [JSON Packs Format](packs) — bundling custom schedulers and `concept::` / `needs::` tags
- [Etude Sync & End-to-End Encryption](sync) — deterministic cross-device replay of script schedulers
