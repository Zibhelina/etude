# Scheduling control

## Where settings come from

The value a deck uses is resolved in this order, each layer overriding the one before:

1. Collection-wide defaults (`etude settings`, falling back to built-in `etude preset defaults`)
2. Parent decks (their resolved settings)
3. The deck's preset
4. The deck's own overrides

```sh
etude deck show "Networks::Week 1"   # resolved, inherited, presetBase, own config, and where each value comes from
```

| Goal | Command |
| --- | --- |
| Change collection-wide defaults | `etude settings set newPerDay=30 desiredRetention=0.88` |
| Change one deck only | `etude deck set <deck> key=value...` |
| Change today-only limits for one deck | `etude deck set <deck> --today newPerDay=40 reviewsPerDay=300` (`deck unset <deck> --today` clears) |
| Change every deck using its preset | `etude deck set <deck> key=value --to-preset` or `etude preset set <id> key=value` |
| Reset a deck value to inherited | `etude deck unset <deck> key...` (`--all` for every override) |
| Attach or detach a preset | `etude deck preset <deck> <id\|none>` (`--clear-overrides` so the preset fully applies) |
| New preset from a deck's current settings | `etude preset create <id> --from-deck <deck> --apply` |
| Remove a preset | `etude preset decks <id>` (must be empty), then `etude preset delete <id> --yes` |

## Settings keys

| key | default | meaning |
| --- | --- | --- |
| `desiredRetention` | 0.9 | target recall probability; higher means more reviews |
| `learningSteps` | `["1m","10m"]` | steps for new cards (`"1m 10m 1h"` or a JSON list) |
| `relearningSteps` | `["10m"]` | steps after a lapse |
| `maximumInterval` | 36500 | days |
| `newPerDay` / `reviewsPerDay` | 20 / 200 | daily limits, counted across the deck and its subdecks; on an adaptive deck, across all of it, whichever subdeck is studied |
| `todayLimits` | null | deck-only temporary limits for today (`etude deck set <deck> --today newPerDay=… reviewsPerDay=…`, cleared with `deck unset <deck> --today`) |
| `newCardsIgnoreReviewLimit` | true | whether new cards still appear after `reviewsPerDay` is reached |
| `newPerFace` | `{}` | a face's own new-card limit within `newPerDay`, by face name: `newPerFace.t1=5`; `0` holds a face back, `null` drops an inherited limit. `etude deck faces <deck>` lists the faces |
| `newOrder` | added | `added` \| `added-desc` \| `random` \| `deck` |
| `reviewOrder` | due | `due` \| `retrievability` \| `retrievability-desc` \| `random` |
| `newMix` | mix | new cards `mix`, `first` or `last` |
| `deadline` | null | exam mode: an ISO date-time with offset, e.g. `2026-10-23T16:30:00-07:00` |
| `deadlineMargin` | 12 | hours before the deadline that nothing may be due after |
| `easyDays` | null | 7 weekday multipliers (Sun–Sat, each `0..1`, at least one `> 0`) to shift FSRS reviews away from lighter days |
| `enableLoadBalance` | false | spread FSRS reviews within the fuzz window toward quieter upcoming days |
| `optimizeIgnoreBefore` | null | ISO date cutoff: ignore older reviews when running `preset optimize` / `deck optimize` |
| `leechThreshold` / `leechAction` | 8 / `tag` | automatic leech handling after N lapses (`0` disables); `tag` adds the `leech` tag, `suspend` tags and suspends the card |
| `maxAnswerSeconds` | 60 | cap recorded per-card answer time (`0` uncapped) |
| `audioAutoplay` | true | automatically play front/answer card audio during study |
| `autoRate.good` / `autoRate.hard` | 0.95 / 0.5 | score thresholds for the suggested rating |
| `autoApply` | false | the app applies the suggested rating without asking |
| `burySiblings` | true | once a card is reviewed, the item's other new faces wait until tomorrow |
| `buryReviewSiblings` | false | the same for its faces due for review |
| `enableFuzz`, `enableShortTerm`, `weights` | | FSRS-6 options |
| `adaptiveChallenge` | false | card types get a `learner` argument and pick variants by goal: clearest when new, usual difficulty when FSRS measures memory and for placement probes and quick checks on any scheduler |
| `adaptivePace` | false | each day's new-card limit follows how well last week's young cards held (against `desiredRetention`; on a scheduler without a memory model, against `targetSuccess`) and the study time; placement probes and quick checks aren't new cards and don't count |
| `targetSuccess` | null | share of answers that should pass when practice sets the challenge (decks without a memory model); a drill run passes at its type's `passAt`, else at this score; null follows `desiredRetention` |
| `minutesPerDay` | 20 | study time the adaptive pace aims for |
| `newPerDayMin` / `newPerDayMax` | 5 / 25 | bounds for the adaptive pace |
| `levels` | `[]` | ordered levels by tag, each with an optional check tag: `[{"tag":"level::1","check":"check::1"}]` |
| `levelAdvanceAt` / `levelMix` | 0.8 / 0.2 | stable share of a level that opens the next one, and the next level's share of new cards |
| `quickChecksPerDay` | 30 | after a placement, earlier cards it judged known, on top of `newPerDay` and mixed in with the new cards; too many wrong in a level lowers the placement |
| `prerequisites` | false | new cards wait until the concepts their item `needs::` are mastered (`concept::` tags), and come in prerequisite order; see docs/schedulers.md#prerequisites |
| `masteryStreak` / `masteryShare` | 1 / 1 | a card is mastered in review with its last N answers passed; share of a concept's cards that must be |
| `conceptsInProgress` | 2 | concepts worked on at once; 0 = no limit |
| `implicitReviews` | false | skip a due review when a card that needs its concept was answered correctly after it fell due |

Changing retention, steps, maximum interval, weights or the deadline only affects future reviews. Add `--reschedule` (or run `etude card reschedule --deck X`) to replay history with the new settings. Commands print a `hint` when that's needed.

## Optimizing the weights

FSRS starts from published default weights. Once a preset's decks have a few hundred reviews, fit the weights to that history, as Anki's Optimize does (it is the same optimizer, fsrs-rs):

```sh
etude preset optimize exam                        # report only: reviews used, log loss and RMSE before and after
etude preset optimize exam --apply --reschedule   # save them if they fit better, then replay history with them
etude deck optimize "Networks"                    # the same for whatever weights this deck uses
```

Every deck whose weights come from the same place counts: a preset's decks, or a single deck that overrides `weights` itself. `--apply` only saves weights with a lower RMSE than the current ones. It needs at least 400 reviews and the optional package `@open-spaced-repetition/binding`, which `npm install` adds on supported platforms. Re-optimize every month or two, or after changing how you grade (moving from self-rated to typed answers changes your ratings).

## Exam deadlines

With `deadline` set, no card is scheduled past `deadline - deadlineMargin`. A card that would land later is pulled in, splitting the remaining time in half so even a well-known card gets one more look before the exam.

```sh
etude preset create exam --name "Midterm" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92 newPerDay=60
etude deck preset "Networks" exam --reschedule
etude stats forecast --deck "Networks"      # daily due counts up to the deadline
etude preset unset exam deadline            # after the exam
```

## Moving individual cards

```sh
etude card show <cardId|itemId>          # state, due, stability, difficulty, retrievability now, intervals per rating
etude card intervals <cardId>            # what again/hard/good/easy would do
etude card due <ids|--query> --in 1d     # also --date 2026-10-22 (start of that study day), --now
etude card bury <ids|--query> [--in 3d]  # hide until the next study day (or longer); unbury to undo
etude card suspend <ids|--query>         # out of study until unsuspended
etude card reset <ids|--query>           # forget: back to new (history is kept)
```

`card due` moves the date without recording a review: stability and difficulty stay, and a new card stays new but waits until that date. Always `--dry-run` a `--query` first and check `count`.

## Finding weak material

```sh
etude stats tags --deck X                          # recall per tag, hierarchical
etude stats weak --deck X --lapses 3               # most-forgotten cards
etude card list 'deck:X rated:7:1' --order lapses  # failed in the last week
etude card list 'deck:X is:review' --order difficulty  # hardest first
```

Leeches: automatic leech handling (`leechThreshold`, default `8`, and `leechAction`: `tag` or `suspend`) tags (and optionally suspends) cards as they cross the threshold. You can also tag weak cards manually (`etude item tag --query 'deck:X prop:lapses>=4' -t leech`) and suspend or rewrite them — rewriting usually helps more: split the item, add an explanation, or change the type.

## Backlogs, warm-up & study scopes

`study next`, `study counts` and `stats` take `--deck` and `--query`. A query narrows the deck's queue (custom study): `etude study next --deck X --query 'tag:http'`. Daily limits still apply. To go past them for extra practice, use `study card <id>` with `--practice` when submitting or rating.

For returning learners or large backlogs, use non-destructive backlog spreading and warm-up queues:

```sh
etude home spread-backlog --days 7 --dry-run          # preview spreading overdue reviews (highest retrievability first)
etude home spread-backlog --days 7                    # leaves FSRS stability/difficulty/history untouched; returns undoToken
etude home undo-spread [token]                        # restore untouched cards' original due timestamps
etude study next --warmup                             # review-only warm-up queue (highest FSRS retrievability first)
etude study next --deck X --no-new --limit 25 --order retrievability
```

## Adaptive decks

Both adaptive switches are off by default. With them off a deck behaves exactly as without them.

```sh
etude deck set "Course" adaptivePace=true minutesPerDay=20
etude deck set "Course" adaptiveChallenge=true levels='[{"tag":"level::1"},{"tag":"level::2"}]'
etude stats skills "Course"                       # skills, levels, placement, today's pace
etude study next --deck "Course" --placement s1   # placement probes for session s1; null when the level is found
etude deck unset "Course" adaptivePace adaptiveChallenge levels
```

Skills are measured across the highest deck with an adaptive setting on, from the graded history: nothing is stored. Placement answers are real reviews; submit them with the same `--placement` session. A new session name redoes the placement, and only the latest counts. Don't fake them: a placement only places what the learner answered.
