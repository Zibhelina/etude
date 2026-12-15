---
title: Building Custom Card Types
description: Author interactive, programmable Etude card types with HTML, CSS, JavaScript, sandboxed QuickJS prepare and grade scripts, reusable assets, adaptive decks, procedural generators, and image occlusion.
section: Build & Extend
order: 18
schema: howto
last-updated: 2026-12-08
---

Every card type in Etude—including all 12 built-in types—is an editable package of **fields**, a **template** (`template.html`, `style.css`, `card.js`), an optional **`prepare.js`** script, a **grader** (`self`, `script`, `ai`, or `hybrid`), optional **AI instructions**, and optional **assets**. Card UIs run in an opaque-origin `<iframe sandbox="allow-scripts">` while `prepare.js`, `grade.js`, `demo.js`, and item `generator` scripts run server-side inside a deterministic QuickJS WebAssembly sandbox.

## Directory layout

Export any built-in type (`etude type export basic -o my-type`) or scaffold a fresh one (`etude type new my-type -o ./my-type`) to inspect the standard folder layout:

```text
my-type/
  type.json       # metadata, faces, fields, grader kind, scheduler, metrics
  template.html   # card markup (with <template data-on="result"> for the reveal/back)
  style.css       # scoped CSS using Etude theme variables
  card.js         # body of async function (etude) running inside the iframe
  prepare.js      # optional: body of function (fields, face, rng, learner)
  grade.js        # optional: body of function (answer, view, key, fields)
  demo.js         # optional: example answer generator for watch mode
  assets/         # optional: shared files (JSON, meshes, images, audio; max 20 MiB/file, 40 MiB/type)
```

Separate files always take precedence over inline keys inside `type.json`. Etude uses a **single `template.html`** rather than separate front/back files: place reveal-only markup inside `<template data-on="result">...</template>` or toggle visibility with `.only-answer` and `.only-result`.

## Manifest schema (`type.json`)

Key properties accepted by `type.json` and `PUT /api/types/:id`:

- **`id`:** Lowercase slug (`^[a-z0-9][a-z0-9-]{0,63}$`). Stable once items reference it.
- **`name`** (required) & **`description`:** Shown in the Types library and card creator.
- **`faces`** & **`facesWhen`:** Optional array of face names (`["forward", "reverse"]`; default `["main"]`). Each face schedules as an independent card per item. Optional `facesWhen` (`function (fields)`) dynamically returns which faces an item generates (used by `cloze` and `occlusion`).
- **`leadFaces`:** Subset of `faces` (e.g. a lesson card) that must graduate out of `new` before sibling faces appear in study.
- **`titleField`:** Field name used as the label in Browse, Search, and Stats (defaults to the first non-private markdown/text field without a `default`).
- **`scheduler` & `schedulerOptions`:** Default [scheduler](custom-schedulers) for cards of this type (e.g. `"drill"` for typing games) whenever the deck/preset does not override it.
- **`fitScreen`:** Boolean (`false` by default). Opens the card in full-screen focus mode and reports available height via `etude.screen`.
- **`grader`:** `{ "kind": "self" | "script" | "ai" | "hybrid", "code"?, "vision"?, "instructions"? }`. Set `showVerdict: false` on the type to hide the standard Correct/Incorrect banner when the card renders its own result screen.
- **`metrics`:** Array of `{ key, label, unit?, better?, digits? }` mapping numeric keys in `grade.details` to Stats charts.
- **`instructions`:** Default guidance read by the [AI grader](ai-grading).

### Field kinds and structured editors

Each entry in `fields[]` has `{ name, kind, label?, description?, required?, private?, default?, editor?, language? }`:

| `kind` | Purpose |
| --- | --- |
| `markdown` | GitHub-flavored Markdown with KaTeX math and highlighted code; uses the live Markdown editor in the item form. |
| `text` | Single-line plain text. |
| `number` | Numeric value. |
| `boolean` | True/false toggle. |
| `list` | Array of strings/items. |
| `json` | Arbitrary JSON structure (often paired with a structured `editor`). |
| `code` | Source code editor; set `language: "python"` or `"field:<name>"` to follow another field. |
| `html` | Raw HTML source (used for Anki imports). |

Structured `editor` options for `json` fields:
- `choices` — `[{ text, correct, why }]` (multiple choice)
- `pairs` — `[[left, right]]` (matching pairs)
- `parts` — `[{ label, answer, unit, tolerance }]` (multi-part numeric)
- `occlusion` — `[{ id, x, y, w, h, label, group }]` drawn over the sibling `image` field

> [!IMPORTANT]
> Fields marked `"private": true` are withheld from the card frame until after an answer is submitted—**unless** you write a custom `prepare.js`, in which case whatever you return in `view` is sent to the iframe immediately. Never leak answers into `view`.

## Template syntax (`template.html`)

Before `card.js` runs, the runtime expands `template.html` against `view` (dotted paths like `{{part.label}}` are supported):

| Syntax | Output |
| --- | --- |
| `{{field}}` | HTML-escaped value |
| `{{md:field}}` | Block-level GitHub Markdown + KaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) + syntax-highlighted code |
| `{{mdi:field}}` | Inline Markdown + KaTeX (no outer `<p>`) |
| `{{#field}}...{{/field}}` | Rendered only when `field` is truthy and non-empty |
| `<template data-on="result">...</template>` | Omitted during answering; expanded with `{ ...view, ...key, grade }` once graded |

The frame `<body>` carries `data-mode="answer"` or `data-mode="result"` (plus `data-preview="1"` in Browse/editor previews), powering the built-in `.only-answer` and `.only-result` utility classes.

## Client runtime API (`card.js`)

`card.js` executes as the body of `async function (etude)` inside the sandboxed frame. A minimal `std.normalize(s)` helper is also in scope.

| Member | Description |
| --- | --- |
| `etude.view`, `etude.mode`, `etude.answer`, `etude.result`, `etude.root` | Prepared `view` object, current mode (`"answer" \| "result" \| "preview"`), prior answer if re-shown, `{ grade, key, answer }` once graded, and `#card` DOM container. |
| `etude.getAnswer(fn)` | Registers the callback that returns any JSON-serializable answer when the learner clicks **Check** / **Submit**. |
| `etude.submit(value?)` | Submits immediately using `value` or the registered `getAnswer()` callback. |
| `etude.setReady(bool)` | Enables or disables the app's Submit button (enabled by default). |
| `etude.onResult(fn)` | Subscribes to `{ grade, key, answer }` after grading (fires immediately if already graded). |
| `etude.md(s)`, `etude.mdInline(s)`, `etude.tex(src, display?)` | Render Markdown+KaTeX or raw LaTeX to HTML. |
| `etude.math` | Full math parser/equivalence module (`parse`, `toLatex`, `evaluate`, `equivalent`, `check`), identical to server-side `std.math`. |
| `await etude.codeEditor(el, opts)` / `await etude.markdownEditor(el, opts)` | Mounts lazy-loaded CodeMirror code editor (~140 languages) or Obsidian-style live-preview Markdown/LaTeX editor. Returns `{ value(), set(v), focus(), setReadOnly(b), destroy() }`. Also `await etude.highlight(code, lang)` and `await etude.languageName(id)`. |
| `etude.escape(s)`, `etude.html\`...\``, `etude.$(sel)`, `etude.$$(sel)` | Escaping and DOM query helpers scoped to the card. |
| `etude.asset(name)`, `etude.assets` | Returns the content-hashed URL (`type-assets/<type>/<name>?h=<sha256>`) for `fetch()` or `<img src>`, and lists bundled asset names. |
| `etude.play(url)` | Plays audio reliably across Chromium/WebView frames via Web Audio fallback; returns `{ stop(), finished }`. Prefer over `new Audio()`. |
| `etude.prefs`, `etude.setPref(key, value)` | Persistent per-type preferences (up to 4 KB JSON, synced with collection settings; inspected via `etude type prefs`). |
| `etude.progress`, `etude.onProgress(fn)`, `etude.record(run, opts?)` | Read and update scheduler-computed per-card progress (`cards.sched_state`) for multi-run games without leaving the card. |
| `etude.screen`, `etude.onScreen(fn)`, `etude.leaveFocus()` | Available height (`{ height }`, also `--etude-screen-height`) during focus/`fitScreen` mode and exit trigger. |
| `etude.midi` | Non-sysex Web MIDI bridge (`inputs`, `connect()`, `disconnect()`, `onState`, `onMessage`) for music/piano cards. |
| `etude.locale`, `etude.t(key, fallback?, params?)`, `etude.morph` | Active locale/i18n helper, and `etude.morph = false` to disable automatic answer-to-result DOM morph animations (`data-morph="atom\|unit\|skip"`). |

### Theme variables and ready-made styles

The host automatically injects the active light/dark theme into every frame. Always derive colors from CSS variables rather than hard-coding hex values:

`--background`, `--foreground`, `--card`, `--card-foreground`, `--muted`, `--muted-foreground`, `--secondary`, `--border`, `--input`, `--primary`, `--primary-foreground`, `--accent`, `--destructive`, `--success`, `--warning`, `--danger`, `--highlight`, `--again`, `--hard`, `--good`, `--easy`, `--new`, `--learn`, `--review`, `--radius`, `--font-sans`, `--font-mono`.

`runtime/card.css` provides ready-made classes: `.prose`, `.e-label`, `.e-muted`, `.e-section-title`, `.e-row`, `.e-stack`, `.e-input`, `.e-textarea`, `.e-unit`, `.e-option` (with `.e-key` and `aria-pressed="true"`), `.e-btn` (`.primary`), `.is-correct`, `.is-wrong`, `.is-missed`, `.e-why`, `.e-reveal`, `.e-answer`, and `.e-editor`.

## QuickJS sandbox: `prepare.js` & `grade.js`

Server-side scripts run in QuickJS WebAssembly with **no filesystem, network, timers, or host globals**, **64 MB RAM**, **256 KiB stack**, and strict timeouts (**500 ms** for `prepare.js`, `demo.js`, and item `generator`; **1,000 ms** for `grade.js`).

### `prepare.js`

Body of `function (fields, face, rng, learner)` returning `{ view, key, grader?, retry?, variant?, reason? }`:
- `rng` is deterministically seeded from `(reviewSeed, itemId, face)` with methods: `rng.int(min, max)`, `rng.float(min, max, decimals)`, `rng.pick(arr)`, `rng.shuffle(arr)`, `rng.bool(p)`, `rng.next()`, `rng.seed`.
- Returning `grader: "self"` downgrades a single card instance to self-rated (used by `occlusion` for unlabeled boxes).
- Returning `retry: { when?, conceal?, format?, hintField? }` enables "Another try" hints before grading.

### `grade.js`

Body of `function (answer, view, key, fields)` returning `{ score, details?, feedback?, defer?, retry? }`:
- `score`: number clamped to `0..1` (or `null` for ungraded / `hybrid` fallback to AI).
- `defer: true`: in a `hybrid` grader, hands off to the AI grader.
- `retry: "hint text"`: returns a non-penalizing retry hint (up to 600 chars) instead of recording an attempt.

Both scripts receive `std`:
- `std.normalize(s)` — NFKC, lowercase, collapsed whitespace, trailing punctuation stripped
- `std.looseEqual(a, b)` — normalized equality
- `std.parseNumber(s)` — parses decimals, comma decimals, scientific notation, fractions, and basic arithmetic
- `std.within(value, target, tolerance = 0.01)` — relative tolerance check
- `std.lis(seq)` — longest increasing subsequence length
- `std.round(x, digits = 3)` — significant-digit rounding
- `std.math` — `check(answer, accepted, opts)`, `parse`, `evaluate`, `toLatex`, `equivalent` (loaded on demand when referenced)

## Watch mode (`demo.js`), adaptive decks, generators & occlusion

- **Watch mode (`demo.js`):** Decks with `mode: "watch"` run as guided tours. Add `demo.js` (body of `function (view, key, fields, rng)`) returning a valid example answer in `getAnswer()` format—or ship per-item `fields.demo` and `fields.demoGrade` for AI-graded cards.
- **Adaptive decks (`learner`):** When a deck enables `adaptiveChallenge: true`, `prepare.js` and item generators receive a `learner` object (`{ asOf, goal: "teach"|"measure"|"practice", target, skill, ability, success, answers, level, card, placement, quickCheck }`); otherwise `learner` is `null`. Types can declare `skills` (face → skill map), `passAt` (passing threshold for partial-credit scores), and `variants: { field: "sentences" }` to annotate variant entries with `_known`, `_seen`, `_difficulty`, `_offset`, and `_p`.
- **Procedural item generators:** Any item can define `fields.generator` (body of `function (rng, learner)`) returning field overrides before `prepare.js` runs, generating fresh variants every review while remaining reproducible via the stored seed.
- **Image occlusion (`occlusion`):** Uses `editor: "occlusion"` on a `boxes` JSON field (`[{ id, x, y, w, h, label, group }]` in `0..1` normalized coordinates) paired with `image`, `mode` (`hide-all` | `hide-one`), and `facesWhen` generating one card per box or group. Create via UI or `etude occlusion add diagram.png --deck Anatomy --box "0.1,0.2,0.15,0.08=Aorta|aortic arch"`.

## Worked example: minimal custom type

Create a two-way vocabulary card type in `./vocab/`:

**`vocab/type.json`**

```json
{
  "id": "vocab-two-way",
  "name": "Vocabulary (two-way)",
  "description": "Practice a word in both directions with loose matching.",
  "faces": ["forward", "reverse"],
  "fields": [
    { "name": "term", "kind": "text", "required": true },
    { "name": "meaning", "kind": "text", "required": true },
    { "name": "alternatives", "kind": "list", "private": true },
    { "name": "example", "kind": "markdown", "private": true }
  ],
  "grader": { "kind": "script" }
}
```

**`vocab/prepare.js`**

```js
const fwd = face === "forward";
return {
  view: {
    cue: fwd ? fields.term : fields.meaning,
    direction: fwd ? "What does it mean?" : "What is the word?"
  },
  key: {
    answers: fwd ? [fields.meaning, ...(fields.alternatives ?? [])] : [fields.term],
    shown: fwd ? fields.meaning : fields.term,
    example: fields.example ?? ""
  }
};
```

**`vocab/template.html`**

```html
<div class="e-label">{{direction}}</div>
<div class="cue">{{cue}}</div>
<input class="e-input" id="a" autocomplete="off" spellcheck="false" placeholder="Type your answer" autofocus>
<template data-on="result">
  <div class="e-reveal">
    <div class="e-answer">{{shown}}</div>
    {{#example}}<div class="prose e-muted">{{md:example}}</div>{{/example}}
  </div>
</template>
```

**`vocab/style.css`**

```css
.cue { font-size: 1.9rem; font-weight: 600; margin: -0.25rem 0 0.5rem; }
```

**`vocab/card.js`**

```js
const input = etude.$("#a");
etude.getAnswer(() => input.value);
etude.setReady(false);
input.addEventListener("input", () => etude.setReady(input.value.trim().length > 0));
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); etude.submit(); }
});
etude.onResult(({ grade }) => {
  input.disabled = true;
  input.classList.add(grade.score >= 1 ? "is-correct" : "is-wrong");
});
```

**`vocab/grade.js`**

```js
return {
  score: key.answers.some((a) => std.looseEqual(answer, a)) ? 1 : 0
};
```

## CLI workflow (`etude type`)

```bash
# Scaffold, validate, preview, and test-grade before importing
etude type new my-quiz -o ./my-quiz
etude type validate ./vocab
etude type preview --from ./vocab --fields '{"term":"gato","meaning":"cat"}' --face forward
etude type test-grade --from ./vocab --fields '{"term":"gato","meaning":"cat"}' --face forward --answer "Cat!"

# Import into your collection (idempotent; --dry-run checks without saving)
etude type import ./vocab --dry-run
etude type import ./vocab

# Export an existing type (as directory or single JSON with base64 assets)
etude type export numeric -o ./my-numeric
etude type export numeric --json > numeric.json

# Manage type preferences, folders, and resets
etude type prefs vocab-two-way
etude type reset basic --yes
etude type delete vocab-two-way --yes
```

## Related docs

- [JSON Packs Format](packs) — bundling custom types and assets inside shareable packs
- [Custom Schedulers (schedule.js)](custom-schedulers) — pairing custom card types with `drill`, `leitner`, or custom schedulers
- [Etude Market & Publishing](market) — sharing card types with live previews
- [Security, Privacy & Data Flow](security) — card iframe CSP and QuickJS sandbox guarantees
