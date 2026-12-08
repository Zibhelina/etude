---
title: Built-in & Interactive Card Types
description: Complete reference for all 12 built-in card types in Etude, procedural item generators, and the 20 interactive showcase card types.
section: Study & Cards
order: 6
schema: article
last-updated: 2026-12-08
---

Every card type in Etude is a small HTML/CSS/JavaScript web program with declared fields, an optional server-side `prepare.js`, and a grader (`self`, `script`, `ai`, or `hybrid`). Etude ships **12 built-in card types** that cover recall, exact math, runnable code, drawings, and image occlusion, plus **20 interactive showcase types** demonstrating music, chess, maps, algorithms, and arcade drills.

## Overview of the 12 built-in card types

| ID | Display Name | Grader | Best for |
| --- | --- | --- | --- |
| `basic` | Basic | `self` | Classic front/back flashcards and quick definitions. |
| `typed` | Typed answer | `script` | Short exact, loose, or regex-checked typed recall. |
| `cloze` | Cloze | `script` | Fill-in-the-blank sentences with hints and alternatives. |
| `mcq` | Multiple choice | `script` | Single- or multi-select quizzes with shuffled choices and per-option explanations. |
| `match` | Match | `script` | Pairing left-hand prompts with shuffled right-hand partners. |
| `order` | Order | `script` | Dragging or reordering steps into the right sequence with partial credit. |
| `numeric` | Numeric | `script` | Single- or multi-part numerical calculations with units and relative tolerance. |
| `math` | Math answer | `script` | Live-typeset LaTeX/plain math graded by algebraic equivalence. |
| `code` | Code | `hybrid` | Writing code in ~140 languages; JS runs sandboxed tests, other languages use AI. |
| `free` | Free answer | `ai` | Open-ended explanations and derivations graded against a reference and rubric. |
| `draw` | Drawing | `ai` (vision) | Handwritten kanji, graphs, circuits, or diagrams graded by a vision model (or self-rated). |
| `occlusion` | Image occlusion | `script` | Covering regions of an image; labeled boxes are typed-graded, unlabeled boxes are self-graded. |

> [!NOTE]
> Fields marked **Private** never enter the card's sandboxed iframe before an answer is submitted. All `markdown` fields support GitHub Flavored Markdown, syntax-highlighted fenced code, tables, media, and KaTeX math (`$inline$` and `$$display$$`).

## Built-in card types reference

### `basic` — Basic

Front and back. Reveal the back, then rate how well you recalled it (`self` grader).

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `front` | `markdown` | Yes | No | Question side. |
| `back` | `markdown` | Yes | Yes | Answer side. |
| `extra` | `markdown` | No | Yes | Additional context shown under the answer. |

### `typed` — Typed answer

Type a short answer checked by `script` against a list of accepted strings.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Question prompt. |
| `answers` | `list` | Yes | Yes | Accepted answers (any one counts). |
| `match` | `text` | No | No | `"loose"` (default: case-insensitive, trimmed, collapsed spaces, ignores trailing punctuation), `"exact"`, or `"regex"`. |
| `placeholder` | `text` | No | No | Optional input hint. |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

### `cloze` — Cloze

Fill-in-the-blank sentences checked blank by blank (`script` grader). Score equals the fraction of blanks answered correctly using loose matching.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `text` | `markdown` | Yes | No | Markdown containing inline blanks. |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

**Cloze syntax:**
- `{{answer}}` — single blank.
- `{{80|eighty}}` — pipe-separated accepted alternatives.
- `{{answer::hint}}` — inline placeholder hint shown inside the blank (for example, `HTTP runs over port {{80|eighty::well-known TCP port}}.`).

### `mcq` — Multiple choice

Pick one or every correct option (`script` grader). Correctness flags stay private on the server; each option can include a `"why"` note shown after grading.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Question prompt. |
| `options` | `json` | Yes | Yes | Array of `{"text": "md", "correct": true, "why": "md"}` (`choices` editor). |
| `multiple` | `boolean` | No | No | Select-all-that-apply; defaults to `true` when more than one option is marked `correct`. |
| `shuffle` | `boolean` | No | No | Default `true`. |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

### `match` — Match

Connect each left-side entry with its partner on the shuffled right side (`script` grader).

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Instructions or context. |
| `pairs` | `json` | Yes | Yes | Array of `["left md", "right md"]` pairs (`pairs` editor). |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

### `order` — Order

Drag or keyboard-reorder blocks into the correct sequence (`script` grader). Partial credit equals the longest correctly ordered subsequence divided by the total number of steps; only the exact sequence earns full credit.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Question prompt. |
| `steps` | `list` | Yes | Yes | Steps listed in the correct order (shown shuffled to the learner). |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

### `numeric` — Numeric

Compute one number or several parts (`script` grader). Inputs accept decimals (`1.5` or `1,5`), scientific notation (`3e-3`), fractions (`1/8`), and simple arithmetic. Trailing units typed beside the number (like `ms` or `%`) are stripped automatically before comparing within relative tolerance.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Calculation prompt. |
| `answer` | `number` | No | Yes | Expected value for single-part items. |
| `unit` | `text` | No | No | Unit label shown beside the input. |
| `tolerance` | `number` | No | No | Relative tolerance; default `0.01` (1%). |
| `parts` | `json` | No | No | Multi-part array: `[{"label": "md", "answer": 1.2, "unit": "ms", "tolerance": 0.01}]` (`parts` editor). Replaces `answer`/`unit`. |
| `explanation` | `markdown` | No | Yes | Worked solution shown after answering. |

### `math` — Math answer

Type LaTeX or plain math notation and watch it render live (`script` grader). Grading checks **algebraic equivalence** by evaluating both sides across random sample points — so `x(x+1)`, `x^2+x`, and `x + x^2` all match, `\frac{1}{2}` matches `1/2`, `\sin^2 x + \cos^2 x` matches `1`, equivalent equations (`y = 3x - 1` vs `6x - 2y = 2`) match, and lists like `\{2, -1\}` compare as sets with partial credit.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Math prompt. |
| `answers` | `list` | Yes | Yes | Accepted expressions in LaTeX or plain notation (any one suffices). |
| `form` | `text` | No | No | `"any"` (default: any equivalent form), `"exact"` (rounded decimals get half credit), or `"same"` (same factored/simplified form up to term/factor order). |
| `ordered` | `boolean` | No | No | Default `false` (sets); set `true` to compare lists in order. |
| `placeholder` | `text` | No | No | Optional input placeholder. |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

### `code` — Code

Write code in a real CodeMirror editor with syntax highlighting for roughly 140 languages (`hybrid` grader).

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Problem statement. |
| `language` | `text` | No | No | Default `"python"`. Accepts any language name or extension (`js`, `python`, `c++`, `rust`, `sql`, `haskell`, …). |
| `starter` | `code` | No | No | Initial code pre-filled in the editor (highlighted using `language`). |
| `reference` | `code` | No | Yes | Reference solution revealed after grading. |
| `tests` | `json` | No | Yes | JavaScript only: `[["expression", expected], …]`. Runs inside QuickJS with your code in scope. |
| `rubric` | `markdown` | No | Yes | Criteria for AI grading when sandboxed tests are not used. |
| `explanation` | `markdown` | No | Yes | Shown after answering. |

**Hybrid grading behavior:** When `language` is JavaScript (`js`, `javascript`, `node`, `mjs`, `ecmascript`) and `tests` is non-empty, `grade.js` executes every `[expr, expected]` assertion in QuickJS and scores `passed / total` completely offline. For all other languages (or JS items without `tests`), `grade.js` returns `{ defer: true }` and hands grading to the AI grader against `reference` and `rubric`.

### `free` — Free answer

Answer in your own words (`ai` grader). A decision model judges understanding against `reference` and `rubric` (ignoring wording and length), and a language model writes concise feedback.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Question or proof prompt. |
| `reference` | `markdown` | Yes | Yes | Model answer. |
| `rubric` | `markdown` | No | Yes | Required concepts, acceptable variations, and common errors. |
| `input` | `text` | No | No | `"long"` (default: Markdown editor with live KaTeX math), `"text"` (single line), `"code"` (code editor), or `"plain"` (bare textarea). |
| `language` | `text` | No | No | Language name/extension when `input` is `"code"`. |
| `explanation` | `markdown` | No | Yes | Additional explanation shown after grading. |

### `draw` — Drawing

Sketch a character, diagram, circuit, graph, or equation with mouse, stylus, or finger (`ai` grader with `"vision": true`, or self-rated if AI is disabled).

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `prompt` | `markdown` | Yes | No | Drawing prompt. |
| `reference` | `markdown` | Yes | Yes | Description (or reference image) of what the drawing must show. |
| `rubric` | `markdown` | No | Yes | Structural and labeling criteria for the vision model. |
| `background` | `text` | No | No | `"grid"` (default), `"blank"`, or `"lines"`. |

### `occlusion` — Image occlusion

Cover parts of an image and recall each masked region (`script` grader; multi-face via `facesWhen`). Every box (or set of boxes sharing a `group`) automatically produces its own scheduled card.

| Field | Kind | Required | Private | Default / Notes |
| --- | --- | --- | --- | --- |
| `image` | `text` | Yes | No | Media URL of the base image (e.g. `/media/files/...`). |
| `boxes` | `json` | Yes | Yes | Array of `{ id, x, y, w, h, label, group }` in normalized `0..1` coordinates (`occlusion` editor). Labels support `|` alternatives (`"Aorta|aortic arch"`). |
| `mode` | `text` | No | No | `"hide-all"` (default: cover all boxes and highlight the target) or `"hide-one"` (cover only the target box). |
| `header` | `markdown` | No | No | Text shown above the image. |
| `extra` | `markdown` | No | Yes | Notes revealed after answering. |

**Labeled vs. unlabeled boxes:** Labeled boxes are graded by `grade.js` ignoring case, accents, and punctuation, with Damerau-Levenshtein typo tolerance (0 typos for <=4 chars, 1 for <=8 chars, 2 for longer) — while rejecting any answer that matches another box on the same image. Unlabeled boxes (such as freshly imported Anki occlusion cards) switch to reveal-and-self-grade until you add labels.

## Procedural item generators

Any item of any type can include a `fields.generator` JavaScript body that runs in QuickJS with a seeded `rng` (and `learner` on adaptive decks) to return fresh field overrides on every review:

```json
{
  "id": "net.dtrans-gen",
  "type": "numeric",
  "deck": "Networks::Delay",
  "fields": {
    "prompt": "A 1,500-byte packet on a 10 Mbps link. Transmission delay in ms?",
    "answer": 1.2,
    "unit": "ms",
    "generator": "const L = rng.pick([1000, 1500, 2000]); const R = rng.pick([10, 100]); const ms = (L * 8) / (R * 1e6) * 1e3; return { prompt: `A ${L}-byte packet on a ${R} Mbps link. Transmission delay in ms?`, answer: ms };"
  }
}
```

Available helpers on `rng`: `rng.int(min, max)` (inclusive), `rng.float(min, max, decimals)`, `rng.pick(array)`, `rng.shuffle(array)`, `rng.bool(p)`, and `rng.next()`. Etude stores the seed with each attempt so every generated variant can be reproduced verbatim. Always keep sensible static `fields` alongside `generator` so Browse previews and search stay readable.

## The 20 interactive showcase card types

Import the bundled showcase pack (`etude pack import examples/showcase.pack.json`) to try all 12 built-in types plus these **20 interactive script-graded showcase types**:

| ID | Name | What it practices |
| --- | --- | --- |
| `balance` | Balance the equation | Step stoichiometric coefficients with a live atom tally; checks smallest whole-number ratios. |
| `bits` | Flip the bits | Toggle 4–12 binary switches for unsigned or two's-complement targets (fresh target every review). |
| `bug-hunt` | Find the bug | Tap the buggy line(s) in a short code listing; reveals the fix and explanation after grading. |
| `chess` | Mate in one | Tap or drag the checkmating move on a real board against engine-verified UCI answers. |
| `chord` | Build the chord | Play generated chords (`maj`, `min`, `dim`, `aug`, `maj7`, `7`, `m7`, `m7b5`, `dim7`, `sus4`) on a two-octave keyboard; graded by pitch classes (any voicing/inversion counts). |
| `color` | Make this color | Match a target hex color using HSL sliders; graded by perceptual distance in OKLab. |
| `country-map` | Country on a map | Four faces (`name`, `locate`, `capital`, `capital-of`) on a zoomable Natural Earth world map. |
| `estimate` | Estimate it | Linear or logarithmic Fermi estimation slider with full- and partial-credit bands. |
| `flippy` | Flippy Bit | Hex/binary/octal/decimal arcade drill (`scheduler: "drill"`, `perDay: 0`) tracking kills, seconds/invader, and clean flips. |
| `graph-walk` | Visit the nodes | Tap nodes of a generated graph in BFS or DFS traversal order; animates the true walk afterwards. |
| `interval` | Name the interval | Ear training: listen to ascending, descending, or harmonic intervals and identify them. |
| `morse` | Morse code | Tap out characters, digits, and prosigns in dots and dashes; correct code blinks back afterwards. |
| `plot` | Mark the points | Tap roots, vertices, or intersections onto a coordinate grid with snap and optional curve reveal. |
| `regex` | Write the regex | Live-highlighted visible test strings plus hidden match/reject cases checked at grading time. |
| `sprint` | Beat the clock | Timed mental arithmetic sprint (`sums`, `times`, `percent`, or `mixed`) that auto-submits at 0 s. |
| `staff` | Read the note | Identify generated treble/bass staff notes (with ledger lines and accidentals) on keyboard or letter keys. |
| `timeline` | Place it in time | Drag historical events between fixed anchors; graded by order and year tolerance. |
| `typing` | Type fast | Monkeytype-style word-count, timed, or passage typing test (`scheduler: "drill"`) charting WPM, accuracy, raw, and consistency. |
| `unit-circle` | Unit circle | Drag or tap angles in radians, degrees, or mixed (including negative and >360° angles) with partial credit one step off. |
| `work` | Work it out | Solve on a built-in scratchpad, then enter a math-equivalence final answer saved beside your scratch work. |

## Build your own card type

Every built-in and showcase type is editable directly from **Card types** in the app or via `etude type export <id> -o <dir>/`. See [Custom Card Types](custom-card-types) for the full folder structure, `prepare.js` / `grade.js` API, shared assets, and runtime hooks.
