---
title: Spaced Repetition (FSRS-6) & Exam Deadlines
description: How Etude schedules reviews with FSRS-6, collection-wide defaults, Easy Days & load balancing, today-only limits, leech handling, exam-date deadline pull-in, warmup queues, non-destructive backlog spreading, weight optimization, and pluggable schedulers.
section: Study & Cards
order: 7
schema: article
last-updated: 2026-12-12
---

Etude schedules decks with **FSRS-6** (via `ts-fsrs`) by default, adds **exam-date deadline pull-in** so no card is left unreviewed past test day, supports **Easy Days**, **load balancing**, **today-only limits**, **warmup queues**, and **non-destructive backlog spreading**, and lets you swap FSRS per deck for `drill`, `leitner`, or your own JavaScript scheduler. All scheduling settings resolve through a transparent inheritance chain from collection-wide defaults down to individual decks.

## FSRS-6 defaults and core parameters

When a deck uses `scheduler: "fsrs"`, Etude applies FSRS-6 with 21 published default weights and deterministic fuzzing so rating previews, saved reviews, rescheduling, and multi-device Sync always agree on the exact same due date.

| Setting | Default | Details |
| --- | --- | --- |
| `desiredRetention` | `0.9` | Target recall probability, strictly in `(0.5, 1)`. Higher values shorten intervals and increase daily reviews. |
| `learningSteps` | `["1m", "10m"]` | Short-term steps for new cards (strings like `"1m"`, `"10m"`, `"1h"`, `"1d"`). |
| `relearningSteps` | `["10m"]` | Short-term steps after a lapse (**Again** on a review card). |
| `maximumInterval` | `36500` | Maximum interval in days. |
| `enableFuzz` | `true` | Deterministic fuzz seeded by `<cardKey>:<reviewNumber>` (no wall clock or floating-point drift across devices). |
| `enableShortTerm` | `true` | Enables FSRS-6 short-term memory stability adjustments. |
| `easyDays` | `null` | Optional 7-number array (`[Sun, Mon, Tue, Wed, Thu, Fri, Sat]`) of workload multipliers in `0..1` (at least one `> 0`) to shift scheduled reviews away from lighter weekdays or weekends. |
| `enableLoadBalance` | `false` | Spreads newly scheduled reviews within the FSRS fuzz window toward quieter upcoming days. |
| `weights` | 21 default weights | Accepts custom 17-, 19-, or 21-weight arrays (or fitted via FSRS Optimize). |
| `optimizeIgnoreBefore` | `null` | Optional ISO date string; reviews recorded before this timestamp are excluded when fitting FSRS weights with `optimize`. |
| `newPerDay` / `reviewsPerDay` | `20` / `200` | Daily limits across a deck and its subdecks. Per-face limits can be set via `newPerFace` (e.g. `newPerFace.t1=5`). |
| `newCardsIgnoreReviewLimit` | `true` | When `true`, hitting `reviewsPerDay` does not block your daily `newPerDay` quota. |
| `todayLimits` | `null` *(deck-only)* | Temporary today-only `{ day, newPerDay?, reviewsPerDay? }` override set via `etude deck set <deck> --today newPerDay=40` and cleared automatically tomorrow (or with `etude deck unset <deck> --today`). |
| `newOrder` / `reviewOrder` / `newMix` | `added` / `due` / `mix` | `newOrder`: `added \| added-desc \| random \| deck`; `reviewOrder`: `due \| retrievability \| retrievability-desc \| random`; `newMix`: `mix \| first \| last`. |
| `burySiblings` / `buryReviewSiblings` | `true` / `false` | Hides other new (or review) faces of the same item until the next study day. |
| `leechThreshold` / `leechAction` | `8` / `tag` | Automatic leech detection after `leechThreshold` lapses (`0` disables): `tag` adds the `leech` tag; `suspend` tags and suspends the card. |
| `maxAnswerSeconds` / `audioAutoplay` | `60` / `true` | Caps recorded per-card answer duration in review stats (`0` uncapped) and controls automatic audio playback when a card renders. |
| `autoRate` / `autoApply` | `{ good: 0.95, hard: 0.5 }` / `false` | Maps a grader score (`0..1`) to suggested rating (**Good** `>= 0.95`, **Hard** `>= 0.5`, else **Again**). Set `autoApply=true` to commit without confirmation. |

### Review experience & queue controls

Collection-wide **Settings → Study** (and `etude settings set`) also govern how active review sessions feel:

- **Display & input controls:** `showButtonIntervals` (next-interval labels on rating buttons), `showRemainingCount` (remaining queue counters, including cards waiting inside your `learnAheadMinutes` window), `showCardTimer`, `spaceAnswersCard`, `audioInterruptOnAnswer`, `minimalReviewChrome` (distraction-free review chrome), and `reduceMotion` (`system | on | off`).
- **Sticky question pinning:** On tall cards (long derivations, multi-part prompts, or reading passages), Etude automatically pins the prompt header while you scroll through the answer and feedback.
- **Warm-up sessions (`--warmup`):** Start a confidence-building, review-only warm-up queue ordered by highest FSRS retrievability first (skipping new cards) from **Home / Morning Desk** or the CLI (`etude study next --warmup --limit 15`, `etude study counts --warmup --limit 15`).
- **Non-destructive backlog spreading:** Coming back after a break? Spread due and overdue review cards evenly across `2`–`30` days (highest retrievability first) without altering FSRS stability, difficulty, reps, or lapses—and undo anytime if you change your mind:

```sh
# Preview spreading your backlog across 7 days, apply it, or undo it cleanly
etude home spread-backlog --days 7 --dry-run
etude home spread-backlog --days 7
etude home undo-spread
```

## Exam-date deadline scheduling

Standard spaced repetition ignores test dates: if FSRS schedules a well-known card 25 days out and your exam is in 10 days, you will not see it again before the exam. Etude's **exam mode** caps every card inside a deck using two settings:

- `deadline`: ISO date-time with timezone offset (for example, `2026-10-23T16:30:00-07:00`).
- `deadlineMargin`: buffer in hours before the exam during which nothing may fall due (default **`12`** hours).

### Exact pull-in rule

Whenever FSRS calculates a next due date `due` at time `now` (while `deadline > now`), Etude computes:

- `latest = deadline - deadlineMargin` (in hours)
- `half = now + (deadline - now) / 2`

If `due <= latest`, the normal FSRS date is kept untouched. If `due > latest`, Etude pulls the card in to **`min(half, latest)`** (or `half` if `now` is already past `latest`).

### Worked example

Suppose today is **October 13 at 16:30**, your exam `deadline` is **October 23 at 16:30** (10 days away), and `deadlineMargin` is the default **12 hours** (`latest` = October 23 at 04:30):

1. You review Card A and FSRS proposes a **4-day** interval (October 17). Because October 17 is before `latest`, it stays on **October 17**.
2. You review Card B (an older card you know well) and FSRS proposes a **18-day** interval (October 31). That falls after `latest`, so Etude computes `half` = 5 days from now (**October 18 at 16:30**) and `latest` = **October 23 at 04:30**, scheduling Card B for `min(half, latest)` = **October 18 at 16:30**.
3. On October 18 you review Card B again; if FSRS again overshoots, it pulls in to halfway between October 18 and October 23 (~October 21), guaranteeing a final pre-exam check without cramming everything onto the final morning.

```sh
# Create an exam preset and attach it to a course deck
etude preset create midterm --name "Midterm" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92 newPerDay=60
etude deck preset "Networks" midterm --reschedule

# Preview daily review load up to exam day
etude stats forecast --deck "Networks"

# Clear the deadline once the exam is over
etude preset unset midterm deadline
```

> [!TIP]
> Every deck deadline automatically appears in [Calendar & Agenda](courses-and-agenda#agenda) and exports to iCalendar (`.ics`).

## Preset inheritance chain

Effective deck settings resolve in layers, where later layers override earlier ones:

1. **Collection-wide FSRS & daily-limit defaults** (configured in **Settings → Study** or `etude settings set` on top of built-in `DEFAULT_PRESET`, viewable with `etude preset defaults` — covers `newPerDay`, `reviewsPerDay`, `desiredRetention`, `learningSteps`, `relearningSteps`, `newOrder`, `reviewOrder`, `newMix`, `burySiblings`, `buryReviewSiblings`, `newCardsIgnoreReviewLimit`, `leechThreshold`, `leechAction`, `maxAnswerSeconds`, and `audioAutoplay`).
2. **Ancestor decks** from the root down to the parent: for each ancestor, its attached preset, then its own deck overrides.
3. **The deck's own preset** (if attached via `etude deck preset <deck> <presetId>`).
4. **The deck's own overrides** (`etude deck set <deck> key=value`, including deck-only `--today` temporary limits).

Two special rules apply:

- **Key-by-key merging:** `schedulerOptions` and `newPerFace` merge individual keys across layers (setting a face to `null` drops an inherited limit).
- **`home` and `todayLimits` never inherit:** A deck's custom Deck Home (`"queue"`, `"catalog"`, `{"type": "<id>"}`, or custom template) and temporary `todayLimits` apply only to that deck and never cascade down to subdecks.
- **Card-type base scheduler:** If a card type declares `"scheduler"` (like `typing` or `flippy` declaring `"drill"`), its cards automatically use that scheduler whenever no deck or preset layer explicitly overrides `scheduler`. Once any deck layer sets `scheduler` (even explicitly to `"fsrs"`), the deck layer wins.

Inspect where every single setting on a deck comes from at any time:

```sh
etude deck show "Networks::Delay"
```

## FSRS weight optimization

Once a preset (or a deck with its own `weights` override) has accumulated at least **`400` reviews** (`MIN_REVIEWS = 400`), you can fit personalized FSRS-6 weights to your actual recall history using `fsrs-rs` (via the optional `@open-spaced-repetition/binding` package, the same optimizer Anki uses). Set `optimizeIgnoreBefore` on a preset or deck if you want to exclude older review history from before a change in study habits:

```sh
# Evaluate fit without saving (reports review count, log loss, and RMSE before/after)
etude preset optimize midterm

# Save fitted weights only if RMSE improves, then replay history
etude preset optimize midterm --apply --reschedule

# Or optimize whichever weights layer a specific deck uses
etude deck optimize "Networks" --apply --reschedule
```

## Rescheduling after configuration changes

Changing `desiredRetention`, `learningSteps`, `relearningSteps`, `maximumInterval`, `weights`, `deadline`, `easyDays`, or `scheduler` affects future reviews by default. To apply the new settings to existing cards by replaying their review log from scratch, pass `--reschedule` on preset/deck commands or run:

```sh
etude card reschedule --deck "Networks"
etude card reschedule --query 'deck:"Networks" is:review' --dry-run
```

## Built-in alternative schedulers

Swap FSRS per deck whenever a skill is better trained than memorized (see [Custom Schedulers](custom-schedulers) to write your own `schedule.js`):

| Scheduler | Ratings | Options & Defaults | How it works |
| --- | --- | --- | --- |
| `fsrs` | Yes (1–4) | FSRS-6 preset keys | Default memory model predicting optimal review intervals. |
| `drill` | No (**Next** / **Go again**) | `perDay` (`1`, `0` = unlimited), `everyDays` (`1`) | For measurable skills (typing speed, scales, mental arithmetic). Cards stay ready `perDay` times per practice day and Stats charts the card type's `metrics` over time instead of a forgetting curve. |
| `leitner` | Yes (1–4) | `boxes` (`"1, 2, 4, 8, 16, 32"`) | Classic Leitner boxes: right answers move up one box (**Easy** moves two), **Again** returns to box 1. Stats shows a **Cards by box** histogram. |

```sh
etude deck set "Typing" scheduler=drill schedulerOptions.perDay=3
etude deck set "Vocab" scheduler=leitner schedulerOptions.boxes="1, 3, 7, 14, 30"
```

> [!NOTE]
> Switching schedulers never deletes review history. Running `etude card reschedule --deck "<name>"` replays every recorded attempt through the new scheduler (converting unrated drill scores back into ratings via `autoRate` if you switch back to `fsrs`).

## Prerequisite gating & adaptive decks

- **Prerequisites (`prerequisites=true`):** Tag items with `concept::<path>` and `needs::<path>` so new cards wait until their foundational concepts are mastered (`masteryStreak` default `1`, `masteryShare` default `1`, `conceptsInProgress` default `2`). Turn on `implicitReviews=true` to credit a due prerequisite review when you correctly answer a dependent card. Inspect the dependency graph with `etude stats concepts "<deck>"`.
- **Adaptive pacing & challenge (`adaptivePace`, `adaptiveChallenge`):** Optional per-deck switches that dynamically adjust daily new-card caps (`newPerDayMin`..`newPerDayMax`, `minutesPerDay`) and pass a `learner` profile into card types and generators for level placement (`etude study next --deck "<deck>" --placement <session>`).
