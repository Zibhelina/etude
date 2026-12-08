---
title: Search & Query Syntax
description: Complete reference for Etude's unified search language across Browse, filtered study sessions, card/item bulk commands, and the CLI.
section: Study & Cards
order: 8
schema: article
last-updated: 2026-12-08
---

Etude uses one unified query language everywhere: the **Browse** screen, filtered study sessions, embedded `/cards` Notebook blocks, `etude search`, `etude card list`, `etude item list`, and bulk actions (`--query`). Queries compile directly to SQLite over your cards, items, decks, tags, and review history.

## Operators at a glance

| Operator | Syntax | Behavior |
| --- | --- | --- |
| **Deck** | `deck:"Networks"` · `deck:net*` | Matches the deck and all subdecks below it (case-insensitive). Supports `*` wildcards. |
| **Tag** | `tag:net::w1` · `tag:exam::*` | Matches the tag and every nested subtag below it. Supports `*` wildcards. |
| **Card type** | `type:numeric` | Exact match on the item's card type ID. |
| **Item ID** | `id:net.w1.*` | Matches item ID with optional `*` wildcards. |
| **Source** | `source:ch1` | Substring match on the item's `source` field (supports `*` wildcards). |
| **Face** | `face:c1` · `face:reverse` | Exact match on the card's face name. |
| **Card state** | `is:<state>` | Matches card lifecycle or queue status (see all 9 states below). |
| **Scheduling property** | `prop:<metric><op><num>` | Numeric comparison on scheduling metrics (see all 6 metrics & 6 operators below). |
| **Recent reviews** | `rated:<days>[:<rating>]` | Cards reviewed within the last `N` days, optionally filtered to rating `1`–`4`. |
| **Specific field** | `<fieldName>:<value>` · `<fieldName>:` | Searches one field by name (case-insensitive); an empty value (`explanation:`) finds items where that field is empty. |
| **Free text** | `word` · `"exact phrase"` | Case- and Unicode-folded substring match across all item field values and item IDs (HTML tags and media file references are stripped). |

## `is:` states

All 9 card states supported by `is:` (note that `is:learn` is accepted as a shorthand alias for `is:learning`):

| Filter | Matches |
| --- | --- |
| `is:new` | Unstudied cards (`state = 0`). |
| `is:learning` (`is:learn`) | Cards in learning or relearning steps (`state IN (1, 3)`). |
| `is:review` | Graduated review cards (`state = 2`). |
| `is:relearning` | Lapsed cards currently in relearning steps (`state = 3`). |
| `is:due` | Cards due in today's study queue (review cards due before the start of the next study day, plus learning/relearning cards due right now). |
| `is:suspended` | Suspended cards (`suspended = 1`). |
| `is:buried` | Cards currently buried (`buried_until > now`). |
| `is:archived` | Cards belonging to archived items (`archived = 1`). |
| `is:leftover` | Cards on faces their card type no longer produces (e.g. after editing `faces` or `facesWhen`). Clean these up with **Settings → Clean up** or `etude card prune`. |

> [!IMPORTANT]
> **Archived items are excluded automatically.** Unless your query explicitly mentions `is:archived` (even negated or inside an `OR` branch), Etude automatically appends `archived = 0` so archived items never clutter search results or filtered study.

## `prop:` numeric comparisons

Compare any of **6 metrics** using any of **6 operators** (`=`, `!=`, `<`, `<=`, `>`, `>=`) against an integer or decimal (including negative numbers for overdue `prop:due`):

| Metric | Meaning | Example |
| --- | --- | --- |
| `reps` | Total review count. | `prop:reps=0` · `prop:reps>=10` |
| `lapses` | Number of times the card lapsed (**Again** in review). | `prop:lapses>=3` |
| `stability` | FSRS memory stability (in days). | `prop:stability<5` |
| `difficulty` | FSRS card difficulty (`1`–`10`). | `prop:difficulty>7.5` |
| `state` | Numeric card state (`0` new, `1` learning, `2` review, `3` relearning). | `prop:state=2` |
| `due` | Days from now (excludes new cards; negative = overdue). Note that `prop:due=0` behaves as `<= 0` days from now. | `prop:due<=1` · `prop:due<-3` |

## `rated:` review history filter

- `rated:1` — cards reviewed at least once in the last 24 hours.
- `rated:7:1` — cards rated **1 (Again)** at least once in the last 7 days.
- `rated:30:4` — cards rated **4 (Easy)** in the last 30 days.

Rating numbers follow FSRS conventions: `1` = Again, `2` = Hard, `3` = Good, `4` = Easy.

## Field-specific searches (`<fieldName>:<value>`)

Any field name declared by any card type in your collection works as a search key (matched case-insensitively):

- `front:router` — cards whose `front` field contains `router`.
- `prompt:"packet switching"` — cards whose `prompt` field contains the phrase `packet switching`.
- `explanation:` — cards whose `explanation` field is empty (useful for finding items missing worked solutions).

If a key is neither a built-in operator nor a known field name in your collection, Etude reports a query error instead of silently returning zero results.

## Boolean logic, negation, and quoting

- **Implicit `AND`:** Space-separated terms all must match (`deck:Networks is:due -is:suspended`).
- **`OR` (case-insensitive):** `OR` / `or` has lower precedence than implicit `AND` (`tag:midterm OR tag:final`).
- **Grouping with parentheses:** `(type:numeric OR type:math) deck:"Physics"` — negate an entire group with `-(...)` (for example, `-(is:suspended OR is:buried)`).
- **Negation (`-`):** Prefix any term or group with `-` (`-tag:leech`, `-is:new`, `-front:draft`).
- **Quoting (`"`):** Quote values containing spaces or parentheses (`deck:"Computer Networks"`, `"base case"`, `prompt:"big O"`).

## Free-text search and relevance ranking

Bare words and quoted phrases search the item's normalized plain-text index (all field values folded to lowercase NFC Unicode with HTML tags, `[sound:...]` markers, and bare media paths removed) as well as the item ID.

When your query includes non-negated free-text terms and uses the default `relevance` sort order, Etude ranks each word from best to worst:

1. Item title equals the word exactly (`score 0`).
2. Item title starts with the word (`score 1`).
3. A word inside the item title starts with the search term (`score 2`).
4. Item title contains the term anywhere (`score 3`).
5. Term appears only in another field (`score 4`).

Ties among title matches go to the shorter title (closer match). Without free-text terms, `relevance` falls back to creation order (`added`).

## Using search from the CLI

`etude search` (an alias of `etude card list`) accepts any query and supports sorting with `--order` and `--reverse`:

```sh
# Find due cards in a deck tree
etude search 'deck:"Networks" is:due'

# Find leeches sorted by most lapses first
etude search 'deck:"Networks" prop:lapses>=3 -is:suspended' --order lapses

# Find cards you missed in the last week
etude search 'rated:7:1' --order difficulty --limit 25

# Find numeric cards missing an explanation
etude search 'type:numeric explanation:'

# Use a query directly for filtered study or bulk actions
etude study next --deck "Networks" --query 'tag:net::delay is:due'
etude card suspend --query 'deck:"Networks" prop:lapses>=5' --dry-run
```

Valid `--order` values on `etude search` / `etude card list`: `relevance` (default), `added`, `due`, `deck`, `lapses`, `difficulty`, `updated`, `title`, `type`, `interval`, and `recall`.
