# The etude command line

Everything the web app can do is also a command. The CLI is built for scripts and agents first: every command prints JSON, takes its input from flags, files or stdin, and describes itself (`etude --help`, `etude <group> --help`, `etude <group> <verb> --help`, `etude commands`).

```sh
etude <group> <verb> [args] [flags]
etude deck list
etude item add --deck Spanish --front "el perro" --back "the dog"
etude study next --deck Spanish
```

Run it as `etude` (after `npm link` or through `bin/etude.js`) or straight from a checkout with `node src/cli/main.ts`. Node 26 runs the TypeScript directly; there is no build step for the CLI.

## Conventions

**Output.** Success prints one JSON value on stdout: an object or an array, with stable keys listed under "Output" for each command below. JSON is indented when stdout is a terminal and one line otherwise; `--pretty` and `--compact` force either. List commands also accept `--format table` for people. A few commands print plain text on purpose: `--ids` (one id per line), `type frame` (HTML), and scaffolds written to stdout.

**Errors.** Failures print `{"error": "...", "code": "..."}` on stderr (sometimes with `details`) and exit non-zero. The exit code tells the kind of failure:

| Exit | `code` | When |
| --- | --- | --- |
| 2 | `usage` | Unknown command or flag, a missing argument, a destructive command without `--yes` |
| 3 | `not_found` | No such deck, item, card, type, preset or attempt |
| 4 | `validation` | Bad fields or settings, a search that doesn't parse, a pack or type that fails its check |
| 5 | `conflict` | The id is taken, the preset or type is still in use, the attempt was already rated |
| 6 | `external` | An AI provider or the network failed |
| 1 | `internal` | Anything else (a bug); set `ETUDE_DEBUG=1` to get the stack |

**Input that survives shells.** Long or awkward values never have to go through quoting:

- Text fields: `--front "..."`, `--front-file q.md`, or `--front -` to read stdin. This works for every field of every card type (`--prompt`, `--reference-file`, `--answer`, ...), because `item add` and `item edit` accept any field name as a flag.
- Whole field objects: `--fields '{"prompt": "...", "answer": 4}'` or `--fields-file f.json` (or `-`).
- `--set key=value` parses the value as JSON when it can (`--set answer=0.1`, `--set tags='["a","b"]'`, `--set shuffle=false`) and keeps it as text otherwise. `--unset key` removes a field.
- Settings take `key=value` pairs the same way: `etude deck set "Networks" desiredRetention=0.92 learningSteps="1m 10m"`.
- Bulk commands take ids as arguments, from `--query "<search>"`, or one per line on stdin with `-`: `etude card list "prop:lapses>=4" --ids | etude card suspend -`.
- Only one input per command can read stdin.

**Safe writes.**

- Commands that change something are marked *writes* in the reference. Most of them accept `--dry-run`, which runs the change inside a transaction, prints the result with `"dryRun": true`, and rolls it back.
- `item add` with `--id` and `pack import` are upserts by id: running them again updates in place (`"result": "unchanged"` when nothing differs) and keeps review history.
- Archiving is the normal way to remove things (`item archive`, `deck archive`). Real deletes (`item delete`, `deck delete`, `preset delete`, `type delete`, `type reset`, `db restore`) refuse to run without `--yes`.
- `etude db backup` takes a consistent copy of the database. Do it before any bulk change.

**Ids.** Items have string ids you choose (`net.w1.dtrans-1`; lowercase, dots and dashes) or that are generated from the deck and content. Each item has one card per face, and cards have numeric ids (`cardId`). Commands that work on cards also accept an item id and expand it to that item's cards (`--face` picks one). Decks are named by their full path with `::` (`"Networks::Week 1"`); presets and card types by a lowercase slug.

**Search language.** `--query`, `item list`, `card list` and `search` all take the same searches as the app's Browse page:

```text
deck:"Networks"       the deck and everything below it      (deck:net* wildcards)
tag:net::w1           the tag and every tag below it        (tag:exam::* wildcards)
type:numeric  id:net.w1.*  source:ch1
is:new is:learning is:review is:relearning is:due is:suspended is:buried is:archived
prop:lapses>=2  prop:reps=0  prop:stability<3  prop:difficulty>7  prop:due<=1 (days from now)
rated:1  rated:7:1     reviewed in the last N days (optionally with that rating)
word  "a phrase"       text anywhere in the item's fields
-term  a OR b  (grouping)   terms are ANDed by default
```

Archived items only show up when the search mentions `is:archived`.

## Which database

The CLI opens the SQLite database itself. It does not need the server, and it is safe to use while `etude serve` (or the systemd service) is running: the database is in WAL mode, so each write is atomic and the app sees it on its next request.

The database is chosen in this order:

1. `--db PATH`
2. `$ETUDE_DB`
3. `$ETUDE_HOME/etude.db`
4. `~/.etude/etude.db`

Media files live in a `media/` folder next to the database. `$ETUDE_HOME/.env` is loaded if it exists, which is where AI provider keys go (settings only store the name of the environment variable, never the key). `etude db path` shows which database a command would use and why.

## Error reports and usage counts

The `etude` command and agents send nothing: no error reports, no usage counts, whatever Settings → Privacy says. Agents run headless, so this is off by default for them. Only the app sends (the desktop app's own engine, the web edition, the iPhone and Android apps): anonymous error reports unless **Send error reports** is turned off, and anonymous daily feature counts only when **Share usage stats** is turned on. Both go to Etude's server (sync.etude.study), never to your own Sync server, and never carry card or deck text, answers, emails, file names or the account.

- A plain `etude serve` sends nothing either; `ETUDE_TELEMETRY=1 etude serve` makes it behave like the app's engine.
- `ETUDE_TELEMETRY=0` turns both off everywhere, the desktop app included.
- `etude settings set privacy.errorReports=false` and `privacy.usageStats=true|false` change the same switches as Settings → Privacy.

## Recipes

### Build a deck from notes

```sh
etude db backup
etude deck create "Biology::Cells" --description-file cells-overview.md
etude item add --deck "Biology::Cells" --id bio.cells.mito --front "What does the mitochondrion do?" --back "Makes ATP by cellular respiration." -t bio::cells
etude item add --deck "Biology::Cells" --type cloze --text "The {{nucleus}} holds the cell's DNA." -t bio::cells
etude item add --deck "Biology::Cells" --type free --prompt "Explain osmosis." --reference-file osmosis.md
etude item list deck:"Biology::Cells"
```

For more than a handful of items, write a pack instead (next recipe) so the whole deck is one reviewable file.

### Write and import a pack

```sh
etude pack new bio.pack.json --deck Biology --prefix bio   # one example item of every built-in type
$EDITOR bio.pack.json
etude pack check bio.pack.json                              # fields, ids, generators over many seeds
etude pack import bio.pack.json --dry-run
etude pack import bio.pack.json
```

Importing again after editing updates items in place. See [packs.md](packs.md) for the format.

### Add a generated numeric card

A `generator` field holds JavaScript that runs in a sandbox with a seeded `rng` and returns field values, so every review can show new numbers.

```sh
etude item add --type numeric --deck "Networks::Delay" --id net.dtrans-gen --unit ms \
  --prompt "A packet on a link. Transmission delay in ms?" --answer 1 \
  --generator 'const L = rng.pick([500,1000,1500]); const R = rng.pick([1,10,100]);
const ms = Number((L*8/(R*1e6)*1e3).toPrecision(6));
return { prompt: `A ${L}-byte packet on a ${R} Mbps link. Transmission delay in ms?`, answer: ms };'
etude item variants net.dtrans-gen -n 10      # check the outputs and keys
```

### Write a custom card type

```sh
etude type new vocab -o my-types/vocab         # a working type: prompt, a private answer, a script grader
$EDITOR my-types/vocab/type.json my-types/vocab/template.html my-types/vocab/grade.js
etude type validate my-types/vocab
etude type preview --from my-types/vocab --fields '{"prompt": "saudade", "answer": "longing"}'
etude type test-grade --from my-types/vocab --fields '{"prompt": "saudade", "answer": "longing"}' --answer longing
etude type import my-types/vocab
```

[types.md](types.md) explains the type format: fields (private ones are hidden until the answer is submitted), the template, `prepare` and graders.

### Quiz someone in a chat

```sh
etude study next --deck "Networks"         # card.view is what to show; card.answerFormat says how to answer
# ask the question from card.view, wait for the person's answer
etude study submit 42 --seed 1234 --answer "their answer, verbatim"
# show grade, key and feedback; then record the review with the suggested rating, or the one they pick
etude study rate 42 good --attempt 118
```

`study answer` does submit and rate in one step (`--rate auto` uses the suggested rating). Use `--practice` to grade without moving the card's schedule.

### Set an exam deadline

```sh
etude preset create exam --name "Exam cram" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92 newPerDay=50
etude deck preset "Networks" exam --reschedule
etude deck show "Networks"                 # resolved settings, and where each one comes from
etude stats forecast --deck "Networks"
```

`deck set` overrides one deck only; `deck set ... --to-preset` writes into its preset instead; `deck unset` resets a value to inherited.

### Push some cards to tomorrow

```sh
etude card due --query 'deck:"Networks" tag:http is:due' --in 1d --dry-run
etude card due --query 'deck:"Networks" tag:http is:due' --in 1d
etude card bury 42 43                      # or just hide them until the next study day
```

`card due` moves the due date without faking a review. `--date 2026-10-22`, `--in 3d` and `--now` all work.

### Find weak cards and suspend leeches

```sh
etude stats tags --deck "Networks"                        # recall per tag
etude stats weak --deck "Networks" --lapses 3             # cards forgotten 3+ times
etude card list 'deck:"Networks" prop:lapses>=4' --ids | etude card suspend -
etude item tag --query 'deck:"Networks" prop:lapses>=4' -t leech
```

### Back up and export

```sh
etude db backup                                  # ~/.etude/backups/etude-<time>.db
etude db check
etude pack export --deck "Networks" -o net.pack.json
etude pack export -o everything.pack.json
```

A pack carries content, decks, presets, tags and custom types; review history stays in the database. Use `db backup` to keep history too.

<!-- Everything below is generated by scripts/gen-cli-docs.ts from the command registry. Edit src/cli/commands/*.ts, not this. -->

## Command reference

### Global flags

These work on every command, before or after the command words.

| Flag | Type | Description |
| --- | --- | --- |
| `--db <PATH>` | string | Database file. Defaults to $ETUDE_DB, then $ETUDE_HOME/etude.db, then ~/.etude/etude.db. |
| `--json` | boolean | Use JSON output (also the default). |
| `--pretty` | boolean | Indent JSON output (the default when stdout is a terminal). |
| `--compact` | boolean | One-line JSON output (the default when stdout is not a terminal). |
| `--format <json\|table>` | string | Output format. `table` renders lists for humans. Default `"json"`. |
| `-h, --help` | boolean | Show help for the command. |

### Exit codes

| Exit | `code` | Meaning |
| --- | --- | --- |
| 0 | `ok` | Success. |
| 1 | `internal` | Unexpected failure (a bug, or the database is unreadable). |
| 2 | `usage` | Bad arguments, unknown command, or a destructive command without --yes. |
| 3 | `not_found` | A deck, item, card, type, preset or attempt doesn't exist. |
| 4 | `validation` | Input was rejected (fields, settings, search syntax, a failing pack or type check). |
| 5 | `conflict` | The operation clashes with existing state (id taken, preset or type in use, already rated). |
| 6 | `external` | An AI provider or the network failed. |
| 7 | `sync_required` | Etude Sync isn't active on the signed-in account (no subscription, or the payment failed). Local data is untouched. |

### Command tree

- **telemetry**: Inspect telemetry permissions and classify traffic on this device (`etude telemetry` alone runs `status`)
  - [`telemetry status`](#telemetry-status) Show the effective traffic class, its source, the saved mode and the privacy switches.
  - [`telemetry reset-id`](#telemetry-reset-id) Rotate the anonymous install ID and deck hash salt and drop queued usage events.
  - [`telemetry internal`](#telemetry-internal) Mark this device's traffic as internal (on) or production (off).
- **speech**: Discover speech models, transcribe audio and read text aloud (`etude speech` alone runs `models`)
  - [`speech models`](#speech-models) List transcription and speech models, voices and key availability.
  - [`speech transcribe`](#speech-transcribe) Transcribe a base64 audio clip. Use - to read base64 from stdin.
  - [`speech speak`](#speech-speak) Read text aloud and return base64 audio.
- **deck**: Decks: the tree, settings inheritance, presets, description and grading instructions (`etude deck` alone runs `list`)
  - [`deck list`](#deck-list) The deck tree with due counts.
  - [`deck faces`](#deck-faces) The faces of the cards in a deck and its subdecks, with the types that make each and how many are new: what `newPerFace` can limit.
  - [`deck show`](#deck-show) A deck with its effective settings and where each one comes from.
  - [`deck create`](#deck-create) Create a deck (and any missing parents).
  - [`deck rename`](#deck-rename) Rename or move a deck, with its subdecks. Merges into an existing deck of the same name.
  - [`deck move`](#deck-move) Move a deck, with its subdecks, under another deck or out to the top level. Keeps its name.
  - [`deck reorder`](#deck-reorder) Set the order of sibling decks in the deck list.
  - [`deck archive`](#deck-archive) Hide a deck from the deck list and study. Cards and history are kept.
  - [`deck unarchive`](#deck-unarchive) Bring an archived deck back.
  - [`deck archived`](#deck-archived) The archive: each archived deck with how much of it is still remembered.
  - [`deck icon`](#deck-icon) Get or set the picture a deck shows in the Library.
  - [`deck skin`](#deck-skin) Get or set a deck’s cover bundle on its page and Home, independently of its Library icon.
  - [`deck delete`](#deck-delete) Delete a deck and its subdecks. Use --items to also delete their items, cards and review history.
  - [`deck description`](#deck-description) Get or set a deck's markdown description.
  - [`deck instructions`](#deck-instructions) Get or set a deck's AI grading instructions (they apply to its subdecks too).
  - [`deck set`](#deck-set) Override settings on this deck (they win over its preset and parents).
  - [`deck unset`](#deck-unset) Remove this deck's own overrides so the values are inherited again.
  - [`deck optimize`](#deck-optimize) Fit the FSRS weights this deck uses to the history of every deck sharing them (Anki's Optimize).
  - [`deck preset`](#deck-preset) Attach a preset to a deck, or detach it with `none`.
  - [`deck home`](#deck-home) Show or set a deck's recursive Deck Home (queue, catalog, a card type's home, or custom HTML/CSS/JS).
- **preset**: Presets: named settings shared by several decks (`etude preset` alone runs `list`)
  - [`preset list`](#preset-list) Every preset with the decks that use it.
  - [`preset show`](#preset-show) A preset: its own values, the full settings it produces on a top-level deck, and its decks.
  - [`preset create`](#preset-create) Create a preset from key=value pairs, or copy a deck's effective settings with --from-deck.
  - [`preset set`](#preset-set) Change settings in a preset. Every deck using it is affected.
  - [`preset unset`](#preset-unset) Remove keys from a preset so they fall back to the defaults (or the deck's parents).
  - [`preset rename`](#preset-rename) Change a preset's display name (the id stays).
  - [`preset delete`](#preset-delete) Delete a preset no deck uses (archived decks count).
  - [`preset decks`](#preset-decks) Decks that use a preset.
  - [`preset optimize`](#preset-optimize) Fit the preset's FSRS weights to the review history of the decks using it (Anki's Optimize).
  - [`preset defaults`](#preset-defaults) The default for every scheduling setting (including the collection's default daily limits; what applies when no deck or preset sets it).
- **item**: Items: the content (fields, tags, source) behind one or more cards (`etude item` alone runs `list`)
  - [`item list`](#item-list) Items matching a search (one row per item, not per card).
  - [`item show`](#item-show) An item with its fields, cards, scheduling, reviews and attempts.
  - [`item ai-edit`](#item-ai-edit) Ask the configured language model to propose changes to a card's content. Nothing is saved.
  - [`item add`](#item-add) Add an item. Re-running with the same --id and content is a no-op.
  - [`item edit`](#item-edit) Change an item's fields, deck, tags, source, notes or type. Scheduling is kept.
  - [`item move`](#item-move) Move items to another deck.
  - [`item tag`](#item-tag) Add tags to items.
  - [`item untag`](#item-untag) Remove tags from items.
  - [`item archive`](#item-archive) Archive items: hidden from study and search, history kept. The safe way to remove content.
  - [`item unarchive`](#item-unarchive) Restore archived items.
  - [`item delete`](#item-delete) Permanently delete items with their cards and review history. Prefer `item archive`.
  - [`item duplicate`](#item-duplicate) Copy an item's content (not its scheduling) under a new id.
  - [`item preview`](#item-preview) What a card of this item shows (view), for a seed. The answer key only with --with-key.
  - [`item variants`](#item-variants) Sample a generated item's outputs over several seeds (with keys), to check a generator.
- **occlusion**: Image occlusion: cover parts of an image, one card per box or group
  - [`occlusion add`](#occlusion-add) Make an image occlusion item from an image file and boxes.
- **card**: Cards: per-card scheduling (suspend, bury, reset, due dates, intervals)
  - [`card show`](#card-show) A card's scheduling: state, due, stability, difficulty, recall probability now, and what each rating would do.
  - [`card list`](#card-list) Cards matching a search (one row per card), with scheduling.
  - [`card intervals`](#card-intervals) When the card would next be due for each rating (again, hard, good, easy), right now.
  - [`card suspend`](#card-suspend) Suspend cards: they never come up until unsuspended.
  - [`card unsuspend`](#card-unsuspend) Unsuspend cards.
  - [`card unbury`](#card-unbury) Unbury cards so they can come up today.
  - [`card reset`](#card-reset) Forget cards: back to new, as if never studied. Review history is kept (and `card reschedule` would rebuild from it).
  - [`card prune`](#card-prune) Delete leftover cards: cards on faces their type no longer makes, after a face was removed or `facesWhen` changed.
  - [`card bury`](#card-bury) Hide cards until the next study day, or until a date. An answer given but not rated yet is discarded.
  - [`card due`](#card-due) Set when cards are next due, without recording a review.
  - [`card reschedule`](#card-reschedule) Rebuild cards' scheduling from their review history with the current settings (after changing retention, steps, weights or a deadline).
- **tag**: Tags: hierarchical labels (a::b), with grading instructions and descriptions (`etude tag` alone runs `list`)
  - [`tag list`](#tag-list) Tags in use, with item counts, instructions and descriptions.
  - [`tag show`](#tag-show) A tag's instructions, description, item count and subtags.
  - [`tag rename`](#tag-rename) Rename a tag on every item, with every tag below it (a::b → c::b).
  - [`tag instructions`](#tag-instructions) Get or set a tag's AI grading instructions (apply to every item with the tag or a tag below it).
  - [`tag description`](#tag-description) Get or set a tag's description.
  - [`tag items`](#tag-items) Items with a tag (or a tag below it).
- **note**: Notes (beta): pages you write in, in a tree of their own (`etude note` alone runs `list`)
  - [`note list`](#note-list) Every page, in tree order (parents before their pages).
  - [`note show`](#note-show) A page (its title, plain text and document tree) or a canvas (its title, text and Excalidraw scene).
  - [`note new`](#note-new) Make a page, or with --folder a folder that only holds pages, with --file a code or text file (main.py, notes.tex) opened in a plain editor, or with --web a web file (HTML, CSS and JavaScript) you can open through a portal in any page.
  - [`note edit`](#note-edit) Change a note's title, icon, look (cover, width, font, text size) or whole body, or turn a page into a folder and back. For part of a page use note patch or note append.
  - [`note tree`](#note-tree) The notes as an indented tree, one per line: title, a mark for its kind (folders end in /) and the start of its id. Any id start, title or path works wherever a command takes a note.
  - [`note read`](#note-read) A note to read: a line with its path, kind, id and last change, then a page as Markdown, a file's or web file's text, a kanban board, a canvas's elements, a PDF's place in the media, or what's in a folder.
  - [`note lecture`](#note-lecture) Send a transcript on stdin to the configured AI model and return editable lecture blocks for note append --json.
  - [`note append`](#note-append) Add to a page or file without touching what's there: Markdown (or block JSON) to a page, text to a file or web file. At the end, at the top, under a heading or before a block or line.
  - [`note patch`](#note-patch) Replace a piece of a page or file, like find-and-replace: on a page's Markdown (what `note read` shows), only the blocks it touches change; on a file or web file, the exact text.
  - [`note block`](#note-block) One top-level block of a page as JSON (the editor's own node: columns, toggles, portals, colours and all), or change it: replace it with JSON or Markdown, move it, or delete it.
  - [`note canvas`](#note-canvas) Every element on a canvas, back to front: id, type, box (x, y, width, height), its words (or its label), what an arrow connects, colours.
  - [`note canvas add`](#note-canvas-add) Draw on a canvas: a rectangle, ellipse, diamond, text, arrow, line, picture or frame. Shapes take a label with --text; arrows connect two elements with --from and --to.
  - [`note canvas edit`](#note-canvas-edit) Change an element: its words, colours, size, place (--x/--y, or --dx/--dy to nudge), ends (arrows), or bring it to the front or send it to the back. A shape's label and the arrows tied to it follow.
  - [`note canvas delete`](#note-canvas-delete) Remove elements from a canvas, with their labels; arrows that pointed at them stay, let go.
  - [`note canvas batch`](#note-canvas-batch) Apply a JSON list of add, edit and delete operations to a canvas in one save (`as` on add sets a local alias usable in from/to/element).
  - [`note portal`](#note-portal) Open a portal in a page: a window onto a web file (live), a canvas, a kanban board or a database, at the end of the page or at --at. Edits to the note show through every portal to it.
  - [`note move`](#note-move) Put a page inside another page, or at the top level with --top.
  - [`note archive`](#note-archive) Archive a page and the pages inside it. Nothing is deleted.
  - [`note unarchive`](#note-unarchive) Bring an archived page back, with the pages inside it.
  - [`note delete`](#note-delete) Delete a page for good, with every page inside it.
  - [`note search`](#note-search) Pages whose title or text has every word, title matches first.
  - [`note import`](#note-import) Import markdown files or a whole folder (an Obsidian vault) as pages, PDFs as PDF notes, code and text files (.py, .tex, …) as files, and .excalidraw drawings as canvases.
  - [`note import-notion`](#note-import-notion) Import a Notion Markdown & CSV ZIP into the Notebook.
  - [`note tutorial`](#note-tutorial) Add the Notes tutorial: a folder of pages that shows what Notes can do, each with a short Try it yourself, and the deck Notes::Notes showcase with its cards.
  - [`note export`](#note-export) A page as Markdown (with [[links]]) or as a standalone HTML file; a canvas as a .excalidraw file; a kanban board as Markdown Obsidian's Kanban plugin opens; a file as its own text.
  - [`note pin`](#note-pin) Pin a page to the start page (a New tab in Notes). Pins show in the order they were made.
  - [`note unpin`](#note-unpin) Take a page off the start page.
  - [`note pinned`](#note-pinned) The pages pinned to the start page, in pin order (archived ones left out).
  - [`note recent`](#note-recent) What the app opened last, newest first: the start page's Jump back in (folders left out).
  - [`note graph`](#note-graph) Every page as a point and every [[link]] between pages as a line (what the graph view draws).
  - [`note backlinks`](#note-backlinks) The pages that link to a page.
  - [`note kanban`](#note-kanban) A kanban board at a glance: each column with its cards (id, title, due day, labels, to-dos done).
  - [`note kanban add`](#note-kanban-add) Add a card to a board: at the end of a column (the first by default), with a due day, labels, a cover and a page.
  - [`note kanban move`](#note-kanban-move) Move a card to a column (and a place in it); an archived card comes back this way too.
  - [`note kanban edit`](#note-kanban-edit) Change a card: its title, due day, labels, cover or page.
  - [`note kanban card`](#note-kanban-card) One card: its column, due day, labels, cover, and its page as Markdown.
  - [`note kanban archive`](#note-kanban-archive) Archive a card (it keeps its page, out of every column), or with --restore bring it back to the first column.
  - [`note kanban column`](#note-kanban-column) Add a column (when no column has this name) or change one: rename it, colour it, give it a limit, make its cards count as done, move it, or remove it (its cards go to the archive).
  - [`note db create`](#note-db-create) Create a database from a starter or a complete version 1 JSON document.
  - [`note db show`](#note-db-show) Read a complete database, including archived rows and their pages.
  - [`note db schema`](#note-db-schema) Read the column definitions, saved views and row templates.
  - [`note db row-show`](#note-db-row-show) Read one row, including its rich page.
  - [`note db query`](#note-db-query) Search and evaluate rows, computed values, groups and calculations.
  - [`note db edit`](#note-db-edit) Change the description, activeViewId, locked, people, pageLayout, subitems, dependencies or automations setting.
  - [`note db row-add`](#note-db-row-add) Add a row and its page. Use templateId in --data, null for blank.
  - [`note db row-edit`](#note-db-row-edit) Change a row. Merge props by property name or id, set archived to archive or restore.
  - [`note db row-rm`](#note-db-row-rm) Permanently remove the row and page.
  - [`note db prop-add`](#note-db-prop-add) Add a property. Set options, formats, formulas and relation targets in --data.
  - [`note db prop-edit`](#note-db-prop-edit) Rename or reconfigure a property.
  - [`note db prop-rm`](#note-db-prop-rm) Remove a non-title property and move its definition to deletedProperties.
  - [`note db prop-restore`](#note-db-prop-restore) Restore a soft-deleted property from deletedProperties.
  - [`note db prop-purge`](#note-db-prop-purge) Permanently remove a soft-deleted property from deletedProperties.
  - [`note db view-add`](#note-db-view-add) Add and activate a view.
  - [`note db view-edit`](#note-db-view-edit) Change a view, including its filters, ordering, grouping or layout.
  - [`note db view-rm`](#note-db-view-rm) Remove one view, keeping its rows.
  - [`note db template-add`](#note-db-template-add) Save a reusable row page, optionally the default.
  - [`note db template-edit`](#note-db-template-edit) Edit a row template.
  - [`note db template-rm`](#note-db-template-rm) Remove a template. Existing rows are unchanged.
  - [`note db automation-add`](#note-db-automation-add) Add a local automation rule.
  - [`note db automation-edit`](#note-db-automation-edit) Edit a local automation rule.
  - [`note db automation-rm`](#note-db-automation-rm) Remove a local automation rule.
  - [`note db import-csv`](#note-db-import-csv) Append CSV data, matching header names and inferring new properties.
  - [`note db import-json`](#note-db-import-json) Import a full-fidelity DatabaseDoc JSON (replace or merge), preserving views, templates, relations, subitems, dependencies, automations and row pages.
  - [`note db button-run`](#note-db-button-run) Run a button property's configured actions on a row.
  - [`note db verify-row`](#note-db-verify-row) Mark a row verified or unverified on a verification property.
  - [`note db subitems-enable`](#note-db-subitems-enable) Enable sub-items (Parent item / Sub-item self-relations).
  - [`note db subitems-disable`](#note-db-subitems-disable) Disable sub-items while keeping existing links.
  - [`note db dependencies-enable`](#note-db-dependencies-enable) Enable dependencies (Blocking / Blocked by self-relations).
  - [`note db dependencies-disable`](#note-db-dependencies-disable) Disable dependencies while keeping existing links.
  - [`note db export`](#note-db-export) Export active rows as CSV or Markdown, or the entire database as JSON.
- **folder**: Folders on this computer, open in the Notebook: read and changed where they are, nothing copied. Each file keeps its format: Markdown and text as text, a page as a .etude file (`etude folder` alone runs `list`)
  - [`folder list`](#folder-list) The folders open in the Notebook.
  - [`folder open`](#folder-open) Open a folder on this computer in the Notebook. Its files stay where they are; Markdown opens in a live editor, .etude pages in the page editor, code and text in the file editor, PDFs and pictures as themselves.
  - [`folder edit`](#folder-edit) Change what the Notebook calls an open folder, where its removed files go, or whether dot-names show.
  - [`folder close`](#folder-close) Take a folder out of the Notebook. The folder and everything in it stay on disk.
  - [`folder ls`](#folder-ls) What's right inside a folder: folders first, then files by name.
  - [`folder read`](#folder-read) A file's text exactly as it is on disk, after a line with its place, id and last change. A page (.etude) reads as Markdown, the way `note read` shows one.
  - [`folder write`](#folder-write) Replace a file's text on disk. Line ends and a byte-order mark stay as the file had them. A page (.etude) takes its body as Markdown (--md), which drops what Markdown can't say (columns, portals): for a small change use `folder patch`.
  - [`folder patch`](#folder-patch) Find-and-replace in a file's text on disk, or in a page's (.etude) Markdown, touching only the blocks it changes. The text to find must be there exactly once unless --all.
  - [`folder new`](#folder-new) A new page, canvas, kanban board, database, web file, file or folder inside a folder on this computer. A name with an extension (notes.md, main.py) makes that file; a name without one makes an Etude page (Name.etude). --kind canvas, kanban or database makes that kind of .etude file, --kind web an .html file.
  - [`folder rename`](#folder-rename) Give a file or folder a new name where it is. A Markdown file or a page keeps its extension when the new name leaves it out.
  - [`folder move`](#folder-move) Move a file or folder into another folder on this computer, keeping its name. With --index it goes at that place among what's there, which also works in the folder it's already in: that puts a folder's files in an order of your own (a disk has none, so Etude keeps it for this computer; `folder sort` goes back to names).
  - [`folder sort`](#folder-sort) Put what's in a folder back in the order of its names (folders first), dropping the order it was given by hand.
  - [`folder trash`](#folder-trash) Move a file or folder to its folder's trash (.trash unless changed). Nothing is deleted.
  - [`folder restore`](#folder-restore) Put something back from a folder's trash where it was.
  - [`folder search`](#folder-search) Files in the open folders by name, then Markdown and text files by the words in them.
  - [`folder where`](#folder-where) The id the Notebook uses for a path on disk (for `etude view open`), or null when no open folder holds it.
  - [`folder take`](#folder-take) Move a note of the collection, with what's under it, into a folder on this computer as files: a page, a canvas, a kanban board and a database each become Name.etude, a web file Name.html, a file note the file it names, a PDF note its PDF, a folder a directory (a note with notes under it gets a directory of its name and sits inside; a folder goes into a directory of its name that's already there). Every file is read back before anything changes in the collection; then links to what moved follow it, and the notes that moved are archived (they come back from the Archive).
  - [`folder bring`](#folder-bring) Move files of a folder on this computer into the collection as notes, the other way of `folder take`: a .etude file becomes the page, canvas or board it holds, a Markdown or text file a file note, an .html file a web file, a PDF a PDF note, a directory a folder note with what's in it. Images, sound, video and other binary files have no note kind: a move that holds one is refused before anything changes. The notes are made and read back first; then links to the files follow them and the files go to their folder's trash.
  - [`folder sync list`](#folder-sync-list) The folders Sync carries to your other devices: the ones with a place on this computer (`here`), and the ones other devices carry that aren't on this computer yet (`elsewhere`).
  - [`folder sync on`](#folder-sync-on) Start carrying a folder of this computer to your other devices through Sync. Every file in it travels as it is (not dot-names, the trash, or files over 100 MB). This computer becomes the folder's home: when one file changes in two places, its version keeps the name. --dry-run says how much would travel.
  - [`folder sync link`](#folder-sync-link) Give a folder another device carries a place on this computer. The directory is made when it isn't there and opened in the Notebook; the files come on the sync that follows. Files already in it stay: one that differs from the vault's is kept beside it as a (conflict …) copy.
  - [`folder sync off`](#folder-sync-off) Stop carrying a folder on this computer. Its files stay on disk as they are, here and on the other devices. --everywhere ends it for every device and takes it out of the vault's list.
  - [`folder sync go`](#folder-sync-go) Let through the removals Sync is holding back for a folder (a lot of its files went missing here at once, so the other devices kept theirs). They go on the sync that follows.
- **view**: What the open app shows, and changing it like a person would: tabs, panes, groups, sidebar, Ask panel (`etude view` alone runs `show`)
  - [`view show`](#view-show) What the open app shows: the screen, its Notebook panes (numbered from 1) with their tabs, groups, pins and sizes, the sidebar visibility and workspace preset, Notes' pages and the Ask panel.
  - [`view open`](#view-open) Open a note in the app (or, with no note, a New tab): in a pane of its own beside another (right, left, top, bottom), as a new tab, or in place of the front page. An open tab moves there.
  - [`view close`](#view-close) Close a tab in the app, or with --pane every tab in that pane.
  - [`view close-others`](#view-close-others) Close every other tab in that tab's pane. Pinned tabs stay, like in a browser.
  - [`view focus`](#view-focus) Bring a tab to the front in its pane, or focus a pane.
  - [`view pin`](#view-pin) Pin a tab (small, at the start of its strip, kept by Close other tabs), or unpin it with --off.
  - [`view icon`](#view-icon) A pinned tab's own icon (an emoji, or a page icon like emoji:🧪, art:…, media:…), or the page's own again with --clear.
  - [`view move`](#view-move) Move a tab: into a pane's tabs (before another tab, or at the end), with --side to that side of a pane as a pane of its own, or an Ask chat with --to panel back to the side panel.
  - [`view group`](#view-group) Put tabs in a tab group: a new one (with --name and --color), or an existing one with --into. The tabs must be in one pane.
  - [`view group-edit`](#view-group-edit) Rename, recolour, fold or unfold a tab group.
  - [`view ungroup`](#view-ungroup) Dissolve a tab group (its tabs stay open), or with --tab take one tab out of its group.
  - [`view group-close`](#view-group-close) Close a tab group and every tab in it.
  - [`view group-move`](#view-group-move) Move a whole tab group: along its strip (before a tab) or into another pane's tabs.
  - [`view resize`](#view-resize) How much of its split a pane takes: 0.5 is half, 0.7 makes it bigger than the pane beside it.
  - [`view zoom`](#view-zoom) A pane's own zoom, like Ctrl/⌘ + and − in it: a step in or out, reset to 100%, or a size like 125%. The rest of the window stays as it is.
  - [`view sidebar`](#view-sidebar) The app's sidebar: open wide, folded to its icons (rail), or hidden (none).
  - [`view pages`](#view-pages) Show or hide Notes' page tree under the Notes row in the sidebar.
  - [`view panel`](#view-panel) Open or close the Ask side panel.
  - [`view sidebar-items`](#view-sidebar-items) Inspect or change which desktop sidebar items are visible on the open window (at least one item always stays visible).
  - [`view workspace`](#view-workspace) Show the current workspace focus preset, or switch to study, agents (Etudex), calendar, flashcards, or notes.
  - [`view home`](#view-home) Inspect or set the default startup home route (home/start -> /start, decks/library -> /, notes -> /notes, etudex/agents -> /agents, agenda/calendar -> /agenda).
  - [`view go`](#view-go) Go to another screen of the app: home (/start), decks/library (/), notes, etudex (/agents), calendar, agenda, study (with ?deck=…), browse, stats, types, market, settings, or any path.
- **terminal**: Manage shell sessions on the local Etude server (`etude terminal` alone runs `list`)
  - [`terminal list`](#terminal-list) List local terminals, including exited tabs.
  - [`terminal new`](#terminal-new) Start a shell on the local Etude server. Open Terminal in Etudex to use it.
  - [`terminal close`](#terminal-close) Stop a shell and remove its tab and scrollback.
- **type**: Card types: fields, template (HTML/CSS/JS), prepare script and grader (`etude type` alone runs `list`)
  - [`type list`](#type-list) Card types with their grader, item count and whether they are shipped, edited or custom.
  - [`type decks`](#type-decks) Where a type is used: each deck holding its items (archived ones left out), with item and card counts, most cards first.
  - [`type show`](#type-show) A type's full definition: fields (with kinds, private flags, defaults), template, prepare and grader code, plus its asset files (name, size, hash).
  - [`type export`](#type-export) Write a type as editable files (type.json, template.html, style.css, card.js, prepare.js, grade.js, assets/), or print it as JSON (assets as base64).
  - [`type import`](#type-import) Create or update a type from a directory, a JSON file, or JSON on stdin (`-`). Saving an edited built-in makes it yours.
  - [`type validate`](#type-validate) Check a type definition without saving it. Exits 4 when it has problems.
  - [`type preview`](#type-preview) Run a type on sample fields and show what the card gets (view) and what grading uses (key).
  - [`type test-grade`](#type-test-grade) Run a type's grader on an answer without saving anything.
  - [`type reset`](#type-reset) Restore an edited built-in type to the shipped version.
  - [`type delete`](#type-delete) Delete a custom type. Items using it (archived ones count) stop it, unless --items deletes them too.
  - [`type prefs`](#type-prefs) Show, set or reset what a type's cards saved for themselves (`etude.setPref`).
  - [`type move`](#type-move) Put a type in a folder of the Types page (created if needed); `--root` takes it out of every folder.
  - [`type folder list`](#type-folder-list) Folders of the Types page with the types directly inside each one.
  - [`type folder create`](#type-folder-create) Create a folder (and its parents) in the Types page.
  - [`type folder rename`](#type-folder-rename) Rename or move a folder with every folder and type inside it.
  - [`type folder delete`](#type-folder-delete) Delete a folder and the folders inside it. Types are kept and move up to the parent folder.
  - [`type copy`](#type-copy) Copy a type (built-in or custom) under a new id, as a starting point.
  - [`type new`](#type-new) Scaffold a minimal working type directory to edit and then `etude type import`.
  - [`type frame`](#type-frame) The HTML document a card of this type renders in (what the app loads into its sandboxed iframe).
- **scheduler**: Schedulers: who decides when a card comes back (FSRS, a drill, Leitner boxes, or your own script) (`etude scheduler` alone runs `list`)
  - [`scheduler list`](#scheduler-list) Every scheduler: FSRS (built in) and the script ones, with whether they ask for ratings, their options and how many decks use them.
  - [`scheduler show`](#scheduler-show) A script scheduler's definition, including its schedule.js.
  - [`scheduler export`](#scheduler-export) Write a script scheduler as editable files (scheduler.json + schedule.js), or print it as JSON.
  - [`scheduler import`](#scheduler-import) Create or update a scheduler from a directory (scheduler.json + schedule.js), a JSON file, or `-`.
  - [`scheduler validate`](#scheduler-validate) Check a scheduler definition without saving it. Exits 4 when it has problems.
  - [`scheduler reset`](#scheduler-reset) Restore an edited built-in scheduler to the shipped version.
  - [`scheduler delete`](#scheduler-delete) Delete a custom scheduler no deck or preset uses.
- **study**: Studying: the queue, presenting a card, submitting answers, ratings, undo
  - [`study counts`](#study-counts) Today's queue for a scope: new, learning, review, done today, next due.
  - [`study next`](#study-next) The next card to study in a scope, with its view and how to answer it. Private fields are never included.
  - [`study card`](#study-card) Present a specific card (any time, due or not). A seed reproduces a variant; a new seed gives a new one.
  - [`study submit`](#study-submit) Grade an answer and store the attempt, or return the hint when the grader asks for another try. Doesn't schedule: follow a grade with `study rate`.
  - [`study feedback`](#study-feedback) AI feedback for an attempt (written once, then cached).
  - [`study rate`](#study-rate) Record a rating and reschedule the card. Pass --attempt to link the graded attempt.
  - [`study answer`](#study-answer) Submit and rate in one step: grades the answer, then applies the suggested rating (or the one you give).
  - [`study undo`](#study-undo) Undo the most recent review made on this device (any card): the card returns exactly to its previous state, and the graded answer is discarded.
  - [`study watch`](#study-watch) Watch mode: the cards of a scope in order, one per item, each with an example answer and its grade. Records nothing.
- **home**: Morning Desk daily snapshot, non-destructive backlog spreading, and recent-item visits (`etude home` alone runs `summary`)
  - [`home summary`](#home-summary) Morning Desk daily snapshot: learner state, today's due/overdue/warm-up counts and decks, Jump Back In recent items, upcoming 7-day exams/events/tasks, and progress.
  - [`home spread-backlog`](#home-spread-backlog) Spread due/overdue review cards non-destructively across N days (highest retrievability first, leaving FSRS stability/difficulty/reps/lapses untouched).
  - [`home undo-spread`](#home-undo-spread) Undo a backlog spread, restoring each untouched card's original due timestamp.
  - [`home visit`](#home-visit) Record a visit to a deck, course, page, canvas, PDF, or chat for Home's Jump Back In list (passive visits under 10s are ignored unless --mutated).
- **stats**: Statistics: overview, forecast, recall per tag, adaptive skills, concepts (`etude stats` alone runs `overview`)
  - [`stats overview`](#stats-overview) Everything the Stats page shows for a scope: card states, retention, recall, daily activity, forecast, ratings, verdicts, streak, deadline.
  - [`stats forecast`](#stats-forecast) Cards due per day for the next 30 days (overdue counts on today).
  - [`stats skills`](#stats-skills) On an adaptive deck: estimated skills, levels, placement and today's adaptive pace.
  - [`stats concepts`](#stats-concepts) Concepts in a deck from `concept::` and `needs::` tags: what each needs, how many of its cards are mastered, and whether it's locked.
  - [`stats tags`](#stats-tags) Predicted recall per tag (with parent tags), weakest first.
  - [`stats weak`](#stats-weak) Cards most likely forgotten or most often lapsed: candidates for rewording, splitting or suspending.
- **agenda**: What's coming and what's late: exam deadlines and dated tasks (`etude agenda` alone runs `list`)
  - [`agenda list`](#agenda-list) Exam deadlines of active decks and dates on open kanban cards and database rows, by day, late tasks included.
  - [`agenda export`](#agenda-export) The agenda as an iCalendar (.ics) file, to import into a calendar app.
- **calendar**: Local-first calendars, recurring events, and .ics import/export/subscriptions (`etude calendar` alone runs `list`)
  - [`calendar list`](#calendar-list) List all calendars (seeds a default Personal calendar on first access).
  - [`calendar create`](#calendar-create) Create a new local calendar.
  - [`calendar edit`](#calendar-edit) Update a calendar's name, color, description, visibility, or default status.
  - [`calendar delete`](#calendar-delete) Delete a calendar and all of its events (the last local calendar cannot be deleted).
  - [`calendar events`](#calendar-events) List expanded event occurrences in a date or timestamp range.
  - [`calendar get`](#calendar-get) Read a single raw calendar event by ID (master or recurring override).
  - [`calendar add`](#calendar-add) Create a new calendar event.
  - [`calendar update`](#calendar-update) Edit an event, or one/following occurrences of a recurring series.
  - [`calendar remove`](#calendar-remove) Delete an event, or one/following occurrences of a recurring series.
  - [`calendar import`](#calendar-import) Import an RFC 5545 .ics file (idempotent upsert by UID and RECURRENCE-ID).
  - [`calendar export`](#calendar-export) Export one, several, or all calendars as an RFC 5545 .ics file.
  - [`calendar subscribe`](#calendar-subscribe) Subscribe to an external .ics or webcal:// feed URL (SSRF-checked).
  - [`calendar sync`](#calendar-sync) Refresh one subscribed .ics calendar or all subscriptions.
- **notify**: Send and manage local inbox notifications (`etude notify` alone runs `list`)
  - [`notify send`](#notify-send) Send a notification to windows connected to this collection.
  - [`notify list`](#notify-list) List recent notifications, newest first, and the total unread count.
  - [`notify read`](#notify-read) Mark a notification or the whole inbox as read.
  - [`notify dismiss`](#notify-dismiss) Dismiss a notification.
  - [`notify clear`](#notify-clear) Dismiss all notifications.
- **activity**: Your own activity in the app (time and typing per page, file, chat and screen), for Stats. Off unless you turn it on (`etude activity` alone runs `status`)
  - [`activity status`](#activity-status) Whether Activity is on, how long it's kept, and how much is recorded.
  - [`activity on`](#activity-on) Start recording your activity on this device.
  - [`activity off`](#activity-off) Stop recording. What was recorded stays unless --delete.
  - [`activity keep`](#activity-keep) How many days of activity to keep: 30, 90, 365, or forever.
  - [`activity show`](#activity-show) What Stats shows: time and typing per day, per kind and hour, and the pages, files and chats you spent the most time in.
  - [`activity clear`](#activity-clear) Delete everything Activity recorded. Recording goes on if it's on.
- **settings**: App settings: AI providers and models, day start, learn-ahead, default daily limits, ChatGPT sign-in (`etude settings` alone runs `get`)
  - [`settings get`](#settings-get) Current settings, or one dotted key. Key values are never printed: only whether each key's env var is set.
  - [`settings set`](#settings-set) Change settings with dotted key=value pairs (JSON values when they parse).
  - [`settings unset`](#settings-unset) Reset dotted keys to their defaults.
  - [`settings avatar get`](#settings-avatar-get) Your picture, and the characters you can pick from.
  - [`settings avatar set`](#settings-avatar-set) Pick your picture: a character, an emoji on a colour, a photo, or your initial.
  - [`settings banner get`](#settings-banner-get) Your banner (the cover behind your picture) and the colours and patterns it can be. null matches your picture.
  - [`settings banner set`](#settings-banner-set) Set your banner: a preset, an image of your own, or match (follow your picture).
  - [`settings test-ai`](#settings-test-ai) Grade a fixed sample answer with the configured providers, to check keys and models. Costs a fraction of a cent.
  - [`settings onboarding`](#settings-onboarding) Read legacy setup status for older clients.
  - [`settings consent list`](#settings-consent-list) Who AI grading and Ask send to with the current settings, and whether you agreed to each. Only the iPhone app asks.
  - [`settings consent agree`](#settings-consent-agree) Agree to send to an AI provider: cards and answers for grading, messages for Ask. Only the iPhone app asks for it.
  - [`settings consent withdraw`](#settings-consent-withdraw) Take back your OK for an AI provider: in the iPhone app nothing more goes to it until you agree again.
  - [`settings key set`](#settings-key-set) Save one API key to $ETUDE_HOME/.env (owner-only), read from stdin so it never appears in the shell history.
  - [`settings key unset`](#settings-key-unset) Remove one API key from $ETUDE_HOME/.env.
  - [`settings chatgpt login`](#settings-chatgpt-login) Sign in with ChatGPT, so grading uses the user's ChatGPT Plus or Pro plan instead of an API key.
  - [`settings chatgpt status`](#settings-chatgpt-status) Whether this install is signed in with ChatGPT, for which account, and whether plan usage is granted.
  - [`settings chatgpt logout`](#settings-chatgpt-logout) End the ChatGPT session and delete the saved tokens. The app registration is kept for a later sign-in.
  - [`settings chatgpt models`](#settings-chatgpt-models) The models the signed-in ChatGPT account offers for plan usage (slug and display name).
  - [`settings chatgpt import`](#settings-chatgpt-import) Adopt a chatgpt.json signed in on another machine (the self-hosted-VM path). This host gets its own host id.
- **sync**: Encrypted offline collection sync over a folder or etude-cloud (`etude sync` alone runs `status`)
  - [`sync status`](#sync-status) Show connection, lock and pending change status.
  - [`sync setup`](#sync-setup) Connect this collection to a shared folder or Sync server.
  - [`sync signin`](#sync-signin) Email a one-time 6-digit sign-in code (valid 15 minutes).
  - [`sync verify`](#sync-verify) Redeem the 6-digit code from the sign-in email.
  - [`sync second-factor`](#sync-second-factor) Finish a Sync sign-in with two-step sign-in on: the authenticator code, or a recovery code.
  - [`sync unlock`](#sync-unlock) Unlock the vault, or create one (with a Sync password: returns its recovery key once).
  - [`sync protect`](#sync-protect) Add a Sync password: the vault becomes end-to-end and the server forgets its key.
  - [`sync password`](#sync-password) Change the Sync password.
  - [`sync unprotect`](#sync-unprotect) Remove the Sync password: the server keeps the vault key, so it's no longer end-to-end.
  - [`sync now`](#sync-now) Push pending encrypted changes and merge remote changes.
  - [`sync off`](#sync-off) Sign out and remove this device's saved Sync key; keep local content.
- **share**: Share Notebook folders and pages with other Etude accounts, end-to-end encrypted (`etude share` alone runs `list`)
  - [`share list`](#share-list) Shared spaces on this device and invites waiting for you.
  - [`share create`](#share-create) Share a folder or page: everything under it syncs with the people you invite.
  - [`share invite`](#share-invite) Invite someone by email to view or edit a shared space.
  - [`share members`](#share-members) The people in a shared space and their roles.
  - [`share role`](#share-role) Change someone's role (owner only).
  - [`share remove`](#share-remove) Remove someone from a shared space (owner only); the key is replaced so they can't read what comes next.
  - [`share accept`](#share-accept) Accept an invite: the shared folder appears in your Notes and syncs.
  - [`share decline`](#share-decline) Decline an invite.
  - [`share leave`](#share-leave) Leave a shared space; its notes stay here as your own. Also drops a removed copy's link.
  - [`share stop`](#share-stop) Stop sharing (owner): the space is deleted from the server for everyone; your notes stay here.
  - [`share sync`](#share-sync) Sync every shared space now: pull what others changed, send what changed here.
  - [`share who`](#share-who) Who's in your shared spaces right now, and on which page.
  - [`share activity`](#share-activity) How active each person in a shared space is: last seen, last edit, edits this week and month, and a 14-day strip.
- **account**: Etude account: sign-in, devices, Sync subscription, purchased decks and selling on the paid Market (`etude account` alone runs `status`)
  - [`account status`](#account-status) Server, sign-in state, account, Sync plan and storage.
  - [`account server`](#account-server) Show or change the Etude server this install uses (default https://sync.etude.study, or $ETUDE_CLOUD_URL).
  - [`account signin`](#account-signin) Email a one-time 6-digit sign-in code (valid 15 minutes).
  - [`account verify`](#account-verify) Redeem the 6-digit code from the sign-in email. When already signed in, it re-confirms this device.
  - [`account second-factor`](#account-second-factor) Finish an email sign-in with two-step sign-in on: the code from the authenticator app, or a recovery code.
  - [`account two-factor`](#account-two-factor) Two-step sign-in: whether it's on, the authenticator, and recovery codes left.
  - [`account authenticator`](#account-authenticator) Start adding an authenticator app: a new key, its otpauth:// link and a QR code. Confirm with `account authenticator-confirm`.
  - [`account authenticator-confirm`](#account-authenticator-confirm) Confirm the authenticator being added with a code it shows. It replaces the one in use.
  - [`account authenticator-remove`](#account-authenticator-remove) Remove the authenticator app. Not while two-step sign-in is on (turn it off first).
  - [`account two-factor-on`](#account-two-factor-on) Turn on two-step sign-in: email sign-ins then also ask for the authenticator code. Returns 10 recovery codes, once.
  - [`account two-factor-off`](#account-two-factor-off) Turn off two-step sign-in. Removes the authenticator and the recovery codes.
  - [`account recovery-codes`](#account-recovery-codes) Make 10 new recovery codes, shown once. The old ones stop working.
  - [`account signout`](#account-signout) Sign this device out of the account. Local data stays.
  - [`account name`](#account-name) The name people see beside your Market comments.
  - [`account devices`](#account-devices) Devices signed in to the account.
  - [`account revoke`](#account-revoke) Sign a device out. Another device needs a sign-in on this one within 10 minutes.
  - [`account passkeys`](#account-passkeys) Passkeys on the account (add them in Settings → Account; the browser holds them).
  - [`account email`](#account-email) Start an email change: a link goes to the new address. Needs a recent sign-in.
  - [`account email-confirm`](#account-email-confirm) Confirm an email change with the code from the link.
  - [`account export`](#account-export) Download everything the server holds about the account (JSON).
  - [`account delete`](#account-delete) Delete the account on the server: devices, passkeys, the Sync vault, purchases. Orders stay anonymized for tax. Local data stays.
  - [`account subscribe`](#account-subscribe) A checkout link for Etude Sync (Basic, Plus or Max; monthly or yearly). Open it in a browser.
  - [`account credits`](#account-credits) Show your Etude AI credit balance, or create a checkout link to buy a prepaid credit pack (10k or 50k credits).
  - [`account billing`](#account-billing) A link to manage the Sync subscription (cancel, card, invoices).
  - [`account market`](#account-market) Paid decks on the server's Market, with price and whether you own them.
  - [`account buy`](#account-buy) A checkout link for a paid deck. Open it in a browser. A creator's deck is sold only to buyers with a billing address in the server's countries (`marketRules.buyerCountries` in `account status`, Canada and the US by default); a payment from anywhere else is refunded and gives no deck.
  - [`account library`](#account-library) Decks you bought, with the latest approved version and whether it's installed here (with Sync, not when its items were deleted: install it again). Decks that were refunded or disputed are listed apart and leave this collection: their items, cards, history, card types and media.
  - [`account install`](#account-install) Install or update a purchased deck in this collection.
  - [`account creator`](#account-creator) Your seller profile on the paid Market, or null.
  - [`account sell`](#account-sell) Start selling (or set up again): creates your own Stripe account, the one you sell through, and returns the Stripe onboarding link.
  - [`account listings`](#account-listings) Your listings with status, versions and review notes.
  - [`account list-deck`](#account-list-deck) Put a deck from this collection up for sale: draft listing, cover, version 1.0.0. Submit it for review afterwards.
  - [`account update-listing`](#account-update-listing) Upload the deck again as the next version. Buyers get it after review.
  - [`account edit-listing`](#account-edit-listing) Change a listing's Market page: name, description, tags, price, cover. On a deck that has been on sale, the change waits for the Etude team's review and buyers keep the approved page.
  - [`account withdraw-changes`](#account-withdraw-changes) Withdraw a listing's page change that is waiting for review.
  - [`account submit`](#account-submit) Send a listing for review.
  - [`account hide`](#account-hide) Take a listing off sale. Buyers keep it.
  - [`account sales`](#account-sales) Your sales and earnings (after Etude's 20% fee).
  - [`account review`](#account-review) Admins: listings waiting for review (new decks, versions and page changes). Review page changes on the server's /account/admin/review screen.
  - [`account approve`](#account-approve) Admins: approve a listing's pending versions; it goes live.
  - [`account reject`](#account-reject) Admins: turn down a listing's pending versions with a reason.
  - [`account apple-product`](#account-apple-product) Admins: sell a deck Etude sells itself in the iPhone app too, as this App Store non-consumable product.
- **theme**: Themes: pick the app's colors, or make your own with CSS variables and extra CSS (`etude theme` alone runs `list`)
  - [`theme list`](#theme-list) Every theme, built-in first, with which one is selected.
  - [`theme show`](#theme-show) A theme's variables and extra CSS. Without an id, the selected theme.
  - [`theme set`](#theme-set) Use a theme in the app (every device; open pages pick it up on their next load).
  - [`theme create`](#theme-create) Make a custom theme from an existing one, changing variables and adding CSS.
  - [`theme edit`](#theme-edit) Change a custom theme: name, scheme, variables or extra CSS.
  - [`theme delete`](#theme-delete) Delete a custom theme. If it was selected, the app goes back to System (Snow or Night, following the device).
  - [`theme export`](#theme-export) Write a theme as JSON to share or back up.
  - [`theme import`](#theme-import) Add a theme from a JSON file made by `theme export` (or the app's Export).
- **pack**: Packs: JSON files with decks, presets, tags, types and items (import, export, check, scaffold)
  - [`pack import`](#pack-import) Add or update everything in one or more packs. Idempotent: items match by id and keep their scheduling.
  - [`pack export`](#pack-export) Write a pack of the items in a scope, with their decks, presets, tag instructions and custom types. Scheduling is not included.
  - [`pack check`](#pack-check) Validate pack files without a database: structure per type, ids, and every generator over many seeds. Exits 4 on errors.
  - [`pack new`](#pack-new) Write a starter pack with one valid item of each built-in type, to edit.
- **anki**: Anki: bring an .apkg or .colpkg collection in (types, decks, items, cards, media, history)
  - [`anki import`](#anki-import) Import an Anki package: card types, presets, decks, items, cards, media and review history.
  - [`anki cloze`](#anki-cloze) Rewrite Anki cloze markers in the built-in cloze syntax: `{{c1::answer::hint}}` becomes `{{answer::hint}}`.
- **media**: Media copied into the collection's own folder
  - [`media path`](#media-path) Show the collection's media folder.
  - [`media prune`](#media-prune) Delete media files nothing in the collection names any more.
  - [`media add`](#media-add) Copy an image, audio or video file into the collection's media folder.
- **market**: Market: browse, install and publish shared themes, decks, courses, card types and plugins (`etude market` alone runs `list`)
  - [`market list`](#market-list) Entries in the market, most downloaded first, with whether each is installed here. Entries by authors you hid are left out.
  - [`market coming-soon`](#market-coming-soon) Decks the catalog lists as coming soon: names, descriptions and previews, nothing to install yet.
  - [`market show`](#market-show) One entry: its details from the index and what it contains.
  - [`market install`](#market-install) Add an entry to your collection. Installing again updates it; decks keep your scheduling.
  - [`market installed`](#market-installed) What you installed from the market, with what each put in your collection.
  - [`market forget`](#market-forget) Stop tracking an installed entry. What it added stays in your collection; delete that with `theme delete`, `deck delete` or `type delete`.
  - [`market hide-author`](#market-hide-author) Hide everything from one author: their entries leave every Market list, in the app and in `market list`. Synced with your settings.
  - [`market show-author`](#market-show-author) Show an author's entries in the Market again.
  - [`market hidden-authors`](#market-hidden-authors) The Market authors you hid, oldest first.
  - [`market publish`](#market-publish) Share a theme, deck or card type: opens a pull request on the market repository with your GitHub account.
  - [`market check`](#market-check) Validate market entry files without a database. Exits 4 on problems.
  - [`market index`](#market-index) For the market repository: check every file under entries/ (each deck and type is dry-run imported) and write index.json.
  - [`market stats`](#market-stats) Likes, dislikes, downloads and comment counts: one entry (with your vote when signed in), or every entry that has any.
  - [`market vote`](#market-vote) Like or dislike an entry, or take your vote back. One vote per account.
  - [`market comments`](#market-comments) Comments on an entry, newest first, 20 at a time. Signed in, people you blocked are left out.
  - [`market comment`](#market-comment) Post a comment on an entry (up to 2000 characters). It shows under your account's display name right away.
  - [`market comment-edit`](#market-comment-edit) Change one of your comments.
  - [`market comment-delete`](#market-comment-delete) Delete one of your comments.
  - [`market report`](#market-report) Report a comment to the Etude team. Three reports from different people hide it until the team decides.
  - [`market block`](#market-block) Stop seeing someone's comments (by the author id a comment shows). Only you stop seeing them.
  - [`market unblock`](#market-unblock) See someone's comments again.
  - [`market blocks`](#market-blocks) People whose comments you blocked.
- **course**: Courses: interactive courses (course/2 native or course/1 HTML) in your Library (`etude course` alone runs `list`)
  - [`course list`](#course-list) Installed courses and their progress.
  - [`course bundled`](#course-bundled) List bundled showcase courses available to install.
  - [`course install-bundled`](#course-install-bundled) Install one or all bundled showcase courses into your Library.
  - [`course show`](#course-show) Details, outline and progress of one installed course.
  - [`course decks`](#course-decks) List bundled quiz decks for an installed course and their live study counts.
  - [`course add-deck`](#course-add-deck) Install a course's bundled quiz deck into your Decks library.
  - [`course check`](#course-check) Validate a course folder, .html file, or course/1 or course/2 JSON package.
  - [`course import`](#course-import) Import a course from a folder (course/2 course.json + media/ or course/1 course.json + index.html), standalone .html, or .json package.
  - [`course export`](#course-export) Export an installed course as a course/1 or course/2 JSON package.
  - [`course reset`](#course-reset) Reset saved progress for an installed course.
  - [`course remove`](#course-remove) Remove an installed course and its progress from your Library.
- **plugin**: Plugins: sandboxed extensions for Desktop and Web (install, check, permissions, scaffold) (`etude plugin` alone runs `list`)
  - [`plugin list`](#plugin-list) Installed plugins and bundled free plugins ready to install.
  - [`plugin show`](#plugin-show) Details, granted permissions, declared styles/layout/screens, and hash of one installed plugin.
  - [`plugin validate-ui`](#plugin-validate-ui) Validate and sanitize plugin CSS and/or declarative layout JSON without touching disk.
  - [`plugin check`](#plugin-check) Validate a plugin folder or JSON package (manifest, permissions, static safety checks, SHA-256).
  - [`plugin new`](#plugin-new) Create a starter plugin folder with plugin.json, main.js and a floating view.
  - [`plugin install`](#plugin-install) Install a plugin from a folder, JSON package, or bundled free plugin id (user-only).
  - [`plugin enable`](#plugin-enable) Enable an installed plugin (user-only).
  - [`plugin disable`](#plugin-disable) Disable an installed plugin without deleting its data (user-only).
  - [`plugin permissions`](#plugin-permissions) Grant or revoke permissions for an installed plugin (user-only).
  - [`plugin uninstall`](#plugin-uninstall) Uninstall a plugin and remove its collection storage (user-only).
- **agent**: The in-app assistant: ask it to change your collection, list and manage its conversations (`etude agent` alone runs `list`)
  - [`agent readiness`](#agent-readiness) Check whether the assistant can answer without contacting a provider or starting an external agent.
  - [`agent ask`](#agent-ask) Send a message to the assistant and wait for its reply. It can run Etude commands on the collection.
  - [`agent edit`](#agent-edit) Rewrite one of your messages and send it again: the conversation goes back to just before it, and the assistant answers the new words.
  - [`agent btw`](#agent-btw) Ask something on the side of a conversation: a new side chat that knows the conversation as it is now (even mid-reply) answers, and the conversation itself isn't touched.
  - [`agent list`](#agent-list) Conversations with the assistant, newest first.
  - [`agent search`](#agent-search) Search assistant conversations by title or message text, newest first.
  - [`agent tasks`](#agent-tasks) List active on-disk background tasks (such as Hermes tasks) for one conversation or across all conversations; live Claude Code and ACP-pool tasks are tracked by the running app/server (`/api/agent/tasks`).
  - [`agent show`](#agent-show) One conversation with all its messages, the commands run and their output.
  - [`agent cwd`](#agent-cwd) Set or clear the working folder for a conversation with an external agent.
  - [`agent rename`](#agent-rename) Give a conversation your own title. Automatic titles stop for it.
  - [`agent delete`](#agent-delete) Delete a conversation and its attachments, and its session in the agent's own history when the agent keeps one (Hermes). Changes it made to the collection stay.
  - [`agent undo`](#agent-undo) Put the collection back as it was before one of the assistant's replies (default: its latest reply that changed something). Changes made after it are undone too.
  - [`agent models`](#agent-models) Models the assistant can use, from every configured provider (ChatGPT plan, OpenRouter tool-capable models, a custom endpoint).
- **agents**: Who you talk to in Ask: agent profiles with a name, a picture, a body, a personality and a brain (`etude agents` alone runs `list`)
  - [`agents list`](#agents-list) Your agent profiles, Minimi first, with the default one marked.
  - [`agents show`](#agents-show) One agent profile.
  - [`agents add`](#agents-add) Add someone to talk to in Ask: a name, pictures, a personality and a brain.
  - [`agents edit`](#agents-edit) Change an agent profile: its name, pictures, clips, banner, personality or brain. Minimi too.
  - [`agents duplicate`](#agents-duplicate) Copy an agent profile under a new name.
  - [`agents remove`](#agents-remove) Remove an agent profile. Minimi can't be removed. Its chats stay and continue with Minimi.
  - [`agents permission`](#agents-permission) How much Ask asks before it acts: before every change, only before what could do harm, or never.
  - [`agents default`](#agents-default) Make a profile the default: new chats start with it and its body sits in the corner.
- **etudim**: Etudim visual engine (Manim-TS WebGL2 + declarative widgets): guide, validate specs, render HTML or save to Notebook (`etude etudim` alone runs `guide`)
  - [`etudim guide`](#etudim-guide) Print the Etudim visual engine reference (declarative JSON specs, Manim-TS scenes, tokens, components, examples).
  - [`etudim validate`](#etudim-validate) Validate a declarative Etudim widget JSON spec and report its kind and runtime engine (manim or base).
  - [`etudim render`](#etudim-render) Render a declarative Etudim spec or custom scene script to compact etude-hosted HTML, standalone HTML, a file, or a Notebook web note.
- **skill**: Bundled Etude skills (etude, etude-tutor): list, read, and install into agent skill directories (`etude skill` alone runs `list`)
  - [`skill list`](#skill-list) List bundled skills shipped with Etude.
  - [`skill show`](#skill-show) Print a bundled skill's contents (JSON or `--raw` Markdown).
  - [`skill install`](#skill-install) Install a bundled skill into an agent's skills directory (user-only; blocked for Ask Etude and MCP).
- **db**: The database file: path, backups, integrity, schema version
  - [`db path`](#db-path) Which database and media directory the CLI uses, and how it was chosen.
  - [`db backup`](#db-backup) Copy the database consistently (SQLite online backup; safe while the server runs).
  - [`db check`](#db-check) Run SQLite's integrity and foreign-key checks. Exits 4 when something is wrong.
  - [`db info`](#db-info) Schema version, SQLite version, journal mode, sizes and row counts.
  - [`db restore`](#db-restore) Replace the database with a backup. The current file is backed up first. Stop the server before restoring.
- **feedback**: Feedback: tell the Etude team about a wrong or mistranslated card in a Market deck, an app bug, or an idea
  - [`feedback send`](#feedback-send) Send a report to the Etude team (sync.etude.study). With --card, a card from a Market deck sends its deck, version and fields; cards from your own decks send nothing of theirs.
- **top level**
  - [`mcp`](#mcp) Serve the collection to an AI agent over the Model Context Protocol (stdio): tools for Home, notes, calendars, read-only plugin info, widget_ui, and etudim, plus etude_help, etude_run, prompts, and skill resources.
  - [`serve`](#serve) Run the web app and HTTP API.
  - [`update`](#update) Update this copy of Etude from its GitHub repo: fetch, fast-forward, install dependencies, rebuild the web app.
  - [`search`](#search) Find cards with the search language (one row per card). Same as `etude card list`.
  - [`commands`](#commands) The catalog of every command: args, flags with types and defaults, examples, whether it writes. JSON for agents.
  - [`version`](#version) Print the Etude version.

## telemetry

Inspect telemetry permissions and classify traffic on this device.

### etude telemetry status

<a id="telemetry-status"></a>

Show the effective traffic class, its source, the saved mode and the privacy switches.

An explicit override takes precedence over ETUDE_TRAFFIC or ETUDE_TELEMETRY_MODE, then automated tests, then the device mode. The default is production. The CLI never starts telemetry.

```
etude telemetry status
```

*read-only*

Output: { traffic, source, persisted, allowed, errorReports, usageStats }

```sh
etude telemetry
etude telemetry status
```

### etude telemetry reset-id

<a id="telemetry-reset-id"></a>

Rotate the anonymous install ID and deck hash salt and drop queued usage events.

When usage stats are disabled, no ID is created. A dry run reports whether a reset would take place without touching the queue.

```
etude telemetry reset-id [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ok, reset, installId?, reason? } or { dryRun, ok, wouldReset, reason? }

```sh
etude telemetry reset-id
etude telemetry reset-id --dry-run
```

### etude telemetry internal

<a id="telemetry-internal"></a>

Mark this device's traffic as internal (on) or production (off).

The mode stays in $ETUDE_HOME/telemetry-mode.json. It does not sync or change privacy switches. A dry run previews the resulting mode without writing it.

```
etude telemetry internal <state> [flags]
```

*writes · `--dry-run` · no database*

| Argument | Description |
| --- | --- |
| `state` | on or off |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { traffic, source, persisted, dryRun }

```sh
etude telemetry internal on
etude telemetry internal off --dry-run
etude telemetry internal off
```

## speech

Discover speech models, transcribe audio and read text aloud.

### etude speech models

<a id="speech-models"></a>

List transcription and speech models, voices and key availability.

```
etude speech models
```

*read-only*

Output: { stt: { hasKey, keys, models }, tts: { hasKey, models } }

```sh
etude speech models
```

### etude speech transcribe

<a id="speech-transcribe"></a>

Transcribe a base64 audio clip. Use - to read base64 from stdin.

```
etude speech transcribe <data> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `data` | Base64 audio or - for stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--model <VALUE>` | string | Model ID from `speech models`. |
| `--audio-format <wav\|mp3\|m4a\|webm\|ogg\|aac\|flac>` | string | Audio format (default wav). |
| `--local-url <VALUE>` | string | Loopback HTTP endpoint for local/custom. |
| `--local-model <VALUE>` | string | Model name for local/custom. |

Output: { text, model? }

```sh
etude speech transcribe - --audio-format wav --model local/voxtype
```

### etude speech speak

<a id="speech-speak"></a>

Read text aloud and return base64 audio.

```
etude speech speak <text> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `text` | Text to speak or - for stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--model <VALUE>` | string | Model ID from `speech models`. |
| `--voice <VALUE>` | string | Voice supported by the selected model. |

Output: { audio: base64, contentType }

```sh
etude speech speak "Welcome back" --voice sarah
```

## deck

Decks: the tree, settings inheritance, presets, description and grading instructions.

### etude deck list

<a id="deck-list"></a>

The deck tree with due counts.

Each row has the deck's name, depth, card totals and today's queue (new, learning, review). Archived decks are hidden unless --archived.

```
etude deck list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--archived` | boolean | Include archived decks. |

Output: array of decks: { name, depth, presetId, cards, unseen, new, learning, review, doneToday, nextDue, deadline, archived }

```sh
etude deck list
etude deck list --format table
```

### etude deck faces

<a id="deck-faces"></a>

The faces of the cards in a deck and its subdecks, with the types that make each and how many are new: what `newPerFace` can limit.

```
etude deck faces <deck>
```

*read-only*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

Output: array of { face, types: [{ id, name }], cards, new }

```sh
etude deck faces "German"
etude deck set "German" newPerFace.t1=5
```

### etude deck show

<a id="deck-show"></a>

A deck with its effective settings and where each one comes from.

`resolved` is what applies to the deck's cards. `config` is the deck's own overrides, `inherited` what applies without them (parents and preset), `presetBase` what applies without the preset. `sources` names, per setting, the layer it comes from: default, parent-preset, parent, preset or deck. `typeSchedulers` lists the card types here that pick their own scheduler: their cards use it while `sources.scheduler` is default.

```
etude deck show <deck>
```

*read-only*

| Argument | Description |
| --- | --- |
| `deck` | Deck name; `::` separates levels. |

```sh
etude deck show "Networks::Week 1"
```

### etude deck create

<a id="deck-create"></a>

Create a deck (and any missing parents).

```
etude deck create <deck> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Full deck path, e.g. `Course::Unit 1`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--create-only` | boolean | Reject an existing deck or an archived parent instead of merging. |
| `--preset <VALUE>` | string | Use this preset. |
| `--description <VALUE>` | string | Markdown description (`-` reads stdin). |
| `--description-file <PATH>` | string | Read the description from a file (`-` for stdin). |
| `--instructions <VALUE>` | string | AI grading instructions for every card in the deck (`-` reads stdin). |
| `--instructions-file <PATH>` | string | Read the instructions from a file. |
| `--set <KEY=VALUE> (repeatable)` | string | Own setting override, key=value (see `deck set`). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { created: bool, deck } with the deck as `deck show` returns it

```sh
etude deck create "Physics::Waves" --preset exam --instructions "Units must be right."
```

### etude deck rename

<a id="deck-rename"></a>

Rename or move a deck, with its subdecks. Merges into an existing deck of the same name.

```
etude deck rename <from> <to> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `from` | Current deck name. |
| `to` | New full path. `A::B` → `C::B` moves it under C. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to, decks: [{ from, to }] }

```sh
etude deck rename "Physics::Waves" "Physics::Oscillations and waves"
etude deck rename "Inbox::Networking" "Networks::Transport"
```

### etude deck move

<a id="deck-move"></a>

Move a deck, with its subdecks, under another deck or out to the top level. Keeps its name.

The deck keeps its own name and goes under `parent`, or becomes a deck of its own with `--top`. `--index` puts it at that place among its new siblings (0 is first); without it, it goes last. Refuses when the new parent already has a deck of that name. To move and rename at once, use `deck rename` with a full path.

```
etude deck move <deck> [parent] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck to move. |
| `parent` (optional) | New parent deck. Leave out with --top. |

| Flag | Type | Description |
| --- | --- | --- |
| `--top` | boolean | Make it a top-level deck. |
| `--index <N>` | number | Place among the new siblings, 0 first. Default: last. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the moved deck, as `deck show` returns it (without counts)

```sh
etude deck move "Inbox::Networking" "Networks"
etude deck move "Networks::Week 1" --top
etude deck move "Chess" "Games" --index 0
```

### etude deck reorder

<a id="deck-reorder"></a>

Set the order of sibling decks in the deck list.

Give two or more decks under the same parent (or all top level) in the order you want. Siblings you leave out keep their order after the listed ones. Subdecks move with their deck. Without an order, decks sort by name.

```
etude deck reorder <decks...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `decks...` | Full deck names, in the new order. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { parent, order: [full names of every sibling, in the new order] }

```sh
etude deck reorder "Morse code" "Networks"
etude deck reorder "Networks::Week 2" "Networks::Week 1"
```

### etude deck archive

<a id="deck-archive"></a>

Hide a deck from the deck list and study. Cards and history are kept.

```
etude deck archive <deck> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--subdecks` | boolean | Also archive every deck below it. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { decks: [names changed], archived }

```sh
etude deck archive "Old course" --subdecks
```

### etude deck unarchive

<a id="deck-unarchive"></a>

Bring an archived deck back.

```
etude deck unarchive <deck> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--subdecks` | boolean | Also unarchive every deck below it. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { decks: [names changed], archived }

```sh
etude deck unarchive "Old course" --subdecks
```

### etude deck archived

<a id="deck-archived"></a>

The archive: each archived deck with how much of it is still remembered.

One entry per archived deck whose parent isn't archived, subdecks folded in. `recall` is FSRS's predicted recall right now, averaged over the studied cards (null when none were studied or they use a script scheduler). `due` is how many cards would be due if it came back today. `curve` is predicted recall from the last review to a few weeks ahead, as { days, recall } with days relative to now (negative in the past).

```
etude deck archived
```

*read-only*

Output: array of { name, icon, cards, studied, recall, lastReview, due, subdecks: [{ name, cards }], curve: [{ days, recall }] }

```sh
etude deck archived
etude deck unarchive "Old course" --subdecks
```

### etude deck icon

<a id="deck-icon"></a>

Get or set the picture a deck shows in the Library.

`default` shows the count rings (new, learning, due), `none` shows no picture at all, `art:<id>` picks one of the built-in illustrations (the ids are listed in the app's Change icon picker, e.g. art:world, art:chess, art:piano), `emoji:<emoji>` uses one emoji, and `media:files/<file>` uses an image already in the collection's media (store one with `etude media add`).

```
etude deck icon <deck> [icon] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `icon` (optional) | default, none, art:<id>, emoji:<emoji> or media:files/<file>. Omit to print the current one. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, icon, changed? }

```sh
etude deck icon "Geography" art:world
etude deck icon "Japanese" "emoji:🗾"
etude deck icon "Geography" none
etude deck icon "Geography" default
```

### etude deck skin

<a id="deck-skin"></a>

Get or set a deck’s cover bundle on its page and Home, independently of its Library icon.

```
etude deck skin <deck> [skin] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `skin` (optional) | skin:<id>, media:files/<image> (from media add), or default to remove. Omit to read. |

| Flag | Type | Description |
| --- | --- | --- |
| `--card <VALUE>` | string | Custom 3:4 portrait card cover (skin:<id> or media:files/<image>). |
| `--square <VALUE>` | string | Custom 1:1 square cover (skin:<id> or media:files/<image>). |
| `--banner <VALUE>` | string | Custom wide banner cover for Poster view (skin:<id> or media:files/<image>). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, skin, skinBundle?, changed? }

```sh
etude deck skin "Science" skin:physics
etude deck skin "Science" --card media:files/<hash>.webp --banner media:files/<hash>.webp
etude deck skin "Science" default
```

### etude deck delete

<a id="deck-delete"></a>

Delete a deck and its subdecks. Use --items to also delete their items, cards and review history.

```
etude deck delete <deck> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--items` | boolean | Permanently delete all items, cards and history in this deck and its subdecks, including archived content. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted: [names] }

```sh
etude deck delete "Scratch" --yes
etude deck delete "Old course" --items --yes
```

### etude deck description

<a id="deck-description"></a>

Get or set a deck's markdown description.

```
etude deck description <deck> [text] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `text` (optional) | New text; `-` reads stdin. Omit to print the current value. |

| Flag | Type | Description |
| --- | --- | --- |
| `--file <PATH>` | string | Read the new text from a file. |
| `--clear` | boolean | Set it to empty. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, description }

```sh
etude deck description "Networks"
etude deck description "Networks" --file notes.md
```

### etude deck instructions

<a id="deck-instructions"></a>

Get or set a deck's AI grading instructions (they apply to its subdecks too).

The AI grader reads instructions from most to least specific: the item's rubric, its tags (deepest first), the deck and each parent deck, then the card type.

```
etude deck instructions <deck> [text] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `text` (optional) | New text; `-` reads stdin. Omit to print the current value. |

| Flag | Type | Description |
| --- | --- | --- |
| `--file <PATH>` | string | Read the new text from a file. |
| `--clear` | boolean | Set it to empty. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, instructions }

```sh
etude deck instructions "Networks"
etude deck instructions "Networks" --file notes.md
```

### etude deck set

<a id="deck-set"></a>

Override settings on this deck (they win over its preset and parents).

Values are JSON when they parse, text otherwise. Steps accept "1m 10m" or '["1m","10m"]'. Dates accept anything Date can read. Keys: desiredRetention, learningSteps, relearningSteps, maximumInterval, enableFuzz, enableShortTerm, newPerDay, newPerFace, reviewsPerDay, newOrder, reviewOrder, newMix, newCardsIgnoreReviewLimit, todayLimits, leechThreshold, leechAction, maxAnswerSeconds, audioAutoplay, optimizeIgnoreBefore, easyDays, enableLoadBalance, deadline, deadlineMargin, autoRate, autoApply, burySiblings, buryReviewSiblings, mode, scheduler, schedulerOptions, adaptiveChallenge, adaptivePace, targetSuccess, minutesPerDay, newPerDayMin, newPerDayMax, levels, levelAdvanceAt, levelMix, quickChecksPerDay, prerequisites, masteryStreak, masteryShare, conceptsInProgress, implicitReviews, weights; also autoRate.good and autoRate.hard, and newPerFace.<face>=N for a face's own new-card limit (null drops an inherited one; see `etude deck faces`).

```
etude deck set <deck> <pairs...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `pairs...` | key=value pairs. |

| Flag | Type | Description |
| --- | --- | --- |
| `--to-preset` | boolean | Write the values into the deck's preset instead (every deck using it changes) and drop this deck's own overrides of those keys, like “Save to preset” in the app. |
| `--today` | boolean | Set temporary daily limits for today's study day only (newPerDay and/or reviewsPerDay; never inherited by subdecks). |
| `--reschedule` | boolean | Replay the deck's review history with the new settings afterwards (what the app offers after changing retention, steps or a deadline). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, config (own overrides), changed: { key: { from, to } } (effective values), rescheduled? }

```sh
etude deck set "Networks" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92 --reschedule
etude deck set "Spanish" newPerDay=30 learningSteps="1m 10m 1h"
etude deck set "Spanish" --today newPerDay=40 reviewsPerDay=300
etude deck set "Networks" newPerDay=40 --to-preset
etude deck set "Typing" scheduler=drill schedulerOptions.perDay=3
etude deck set "German" newPerFace.t1=5 newPerFace.t3=2
```

### etude deck unset

<a id="deck-unset"></a>

Remove this deck's own overrides so the values are inherited again.

```
etude deck unset <deck> [keys...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `keys...` (optional) | Setting names. Omit with --all or --today. |

| Flag | Type | Description |
| --- | --- | --- |
| `--all` | boolean | Remove every override. |
| `--today` | boolean | Clear temporary today-only daily limits (todayLimits). |
| `--reschedule` | boolean | Replay the deck's review history with the new settings afterwards (what the app offers after changing retention, steps or a deadline). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, removed, config, changed }

```sh
etude deck unset "Networks" deadline
etude deck unset "Spanish" --today
etude deck unset "Networks" --all
```

### etude deck optimize

<a id="deck-optimize"></a>

Fit the FSRS weights this deck uses to the history of every deck sharing them (Anki's Optimize).

The weights belong to the deck's preset, or to the deck itself when it overrides them, and --apply saves them there. Trains FSRS-6 on the review history (practice reviews don't count) of every deck that shares these weights, with fsrs-rs, the optimizer Anki uses, and compares how well the current and the new weights predict that history: log loss and RMSE, lower is better. Nothing changes without --apply, and --apply only saves weights that fit better (lower RMSE). Needs at least 400 reviews and the optional package @open-spaced-repetition/binding, which `npm install` adds on supported platforms.

```
etude deck optimize <deck> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--apply` | boolean | Save the new weights where the current ones come from, if they fit the history better. |
| `--reschedule` | boolean | With --apply: replay every card's history in those decks with the new weights. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { source: { kind: preset|deck, id|name }, decks, cards, reviews, items, current, weights, before: { logLoss, rmse }, after: { logLoss, rmse }, better, applied, rescheduled? }

```sh
etude deck optimize "Networks"
etude deck optimize "Networks" --apply --reschedule
```

### etude deck preset

<a id="deck-preset"></a>

Attach a preset to a deck, or detach it with `none`.

```
etude deck preset <deck> <preset> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |
| `preset` | Preset id, or `none`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--clear-overrides` | boolean | Also drop the deck's own overrides so the preset fully applies. |
| `--reschedule` | boolean | Replay the deck's review history with the new settings afterwards (what the app offers after changing retention, steps or a deadline). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, presetId, changed }

```sh
etude deck preset "Networks" exam
etude deck preset "Networks" none
```

### etude deck home

<a id="deck-home"></a>

Show or set a deck's recursive Deck Home (queue, catalog, a card type's home, or custom HTML/CSS/JS).

Each deck or subdeck chooses its own home (never inherited from parent decks). Without flags, prints the deck's resolved home, direct subdecks and cards.

```
etude deck home <deck> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--mode <VALUE>` | string | Built-in mode: "queue" (default) or "catalog". |
| `--type <VALUE>` | string | Use this card type's custom home view. |
| `--html <VALUE>` | string | Custom home HTML (`-` reads stdin). |
| `--html-file <PATH>` | string | Read custom home HTML from a file. |
| `--css-file <PATH>` | string | Read custom home CSS from a file. |
| `--js-file <PATH>` | string | Read custom home JS from a file. |
| `--clear` | boolean | Remove the deck's own home override (falls back to its card type or queue). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { deck, subdecks, cards, stats }

```sh
etude deck home "Piano Hero"
etude deck home "Piano Hero" --mode catalog
etude deck home "Piano Hero::Rock" --type piano-hero
```

## preset

Presets: named settings shared by several decks.

### etude preset list

<a id="preset-list"></a>

Every preset with the decks that use it.

```
etude preset list
```

*read-only*

Output: array of { id, name, config, decks: [names] }

### etude preset show

<a id="preset-show"></a>

A preset: its own values, the full settings it produces on a top-level deck, and its decks.

```
etude preset show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |

Output: { id, name, config, resolved, decks: [{ deck, archived }] }

### etude preset create

<a id="preset-create"></a>

Create a preset from key=value pairs, or copy a deck's effective settings with --from-deck.

With --from-deck the preset captures every setting the deck uses now (what the app's “New preset from these settings” does). Add --apply to attach it to that deck and move the deck's own overrides into it.

```
etude preset create <id> [pairs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Lowercase slug (a-z, 0-9, -). |
| `pairs...` (optional) | key=value settings. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Display name. Defaults to the id. |
| `--from-deck <DECK>` | string | Start from this deck's effective settings. |
| `--apply` | boolean | With --from-deck: use the new preset on that deck and clear its own overrides. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { preset, applied? }

```sh
etude preset create exam --name "Exam cram" desiredRetention=0.92 deadline=2026-10-23T16:30-07:00 newPerDay=50
etude preset create net --from-deck "Networks" --apply
```

### etude preset set

<a id="preset-set"></a>

Change settings in a preset. Every deck using it is affected.

Keys: desiredRetention, learningSteps, relearningSteps, maximumInterval, enableFuzz, enableShortTerm, newPerDay, newPerFace, reviewsPerDay, newOrder, reviewOrder, newMix, newCardsIgnoreReviewLimit, todayLimits, leechThreshold, leechAction, maxAnswerSeconds, audioAutoplay, optimizeIgnoreBefore, easyDays, enableLoadBalance, deadline, deadlineMargin, autoRate, autoApply, burySiblings, buryReviewSiblings, mode, scheduler, schedulerOptions, adaptiveChallenge, adaptivePace, targetSuccess, minutesPerDay, newPerDayMin, newPerDayMax, levels, levelAdvanceAt, levelMix, quickChecksPerDay, prerequisites, masteryStreak, masteryShare, conceptsInProgress, implicitReviews, weights; also autoRate.good / autoRate.hard. Use `--name` to rename.

```
etude preset set <id> [pairs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |
| `pairs...` (optional) | key=value pairs. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | New display name. |
| `--reschedule` | boolean | Replay review history for every deck using the preset. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { preset, decks, rescheduled? }

```sh
etude preset set exam desiredRetention=0.95
etude preset set exam --name "Final exam"
```

### etude preset unset

<a id="preset-unset"></a>

Remove keys from a preset so they fall back to the defaults (or the deck's parents).

```
etude preset unset <id> <keys...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |
| `keys...` | Setting names. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { preset, removed }

```sh
etude preset unset exam deadline
```

### etude preset rename

<a id="preset-rename"></a>

Change a preset's display name (the id stays).

```
etude preset rename <id> <name> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |
| `name` | New display name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

```sh
etude preset rename exam "Midterm cram"
```

### etude preset delete

<a id="preset-delete"></a>

Delete a preset no deck uses (archived decks count).

```
etude preset delete <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted: id }

```sh
etude preset delete old-exam --yes
```

### etude preset decks

<a id="preset-decks"></a>

Decks that use a preset.

```
etude preset decks <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |

Output: array of { deck, archived }

### etude preset optimize

<a id="preset-optimize"></a>

Fit the preset's FSRS weights to the review history of the decks using it (Anki's Optimize).

Trains FSRS-6 on the review history (practice reviews don't count) of every deck that shares these weights, with fsrs-rs, the optimizer Anki uses, and compares how well the current and the new weights predict that history: log loss and RMSE, lower is better. Nothing changes without --apply, and --apply only saves weights that fit better (lower RMSE). Needs at least 400 reviews and the optional package @open-spaced-repetition/binding, which `npm install` adds on supported platforms.

```
etude preset optimize <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Preset id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--apply` | boolean | Save the new weights where the current ones come from, if they fit the history better. |
| `--reschedule` | boolean | With --apply: replay every card's history in those decks with the new weights. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { source: { kind: preset|deck, id|name }, decks, cards, reviews, items, current, weights, before: { logLoss, rmse }, after: { logLoss, rmse }, better, applied, rescheduled? }

```sh
etude preset optimize exam
etude preset optimize exam --apply --reschedule
```

### etude preset defaults

<a id="preset-defaults"></a>

The default for every scheduling setting (including the collection's default daily limits; what applies when no deck or preset sets it).

```
etude preset defaults
```

*read-only*

Output: the default settings object

## item

Items: the content (fields, tags, source) behind one or more cards.

### etude item list

<a id="item-list"></a>

Items matching a search (one row per item, not per card).

```
etude item list [query...] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query...` (optional) | Search (see `Search language`); several words are joined. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--order <relevance\|added\|deck\|updated\|created\|due\|lapses\|id>` | string | Sort order (relevance: with free text, items whose title is or starts with a word first, otherwise the order added; due: soonest due card first, new cards last). Default `"relevance"`. |
| `--limit <N>` | number | Maximum rows to return. Default `100`. |
| `--offset <N>` | number | Rows to skip (for paging). Default `0`. |
| `--ids` | boolean | Print only item ids, one per line (handy for piping into bulk commands). |

Output: { total, rows: [{ id, type, deck, tags, title, source, cards, suspended, archived, generated, updated }] }

```sh
etude item list deck:"Networks" tag:delay
etude item list type:numeric --ids | etude item tag - -t numeric
```

### etude item show

<a id="item-show"></a>

An item with its fields, cards, scheduling, reviews and attempts.

```
etude item show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Item id. |

Output: { id, type, deck, fields, tags, source, notes, archived, created, updated, cards: [...], reviews: [...], attempts: [...] }

### etude item ai-edit

<a id="item-ai-edit"></a>

Ask the configured language model to propose changes to a card's content. Nothing is saved.

Uses the language model configured for feedback. Pass --fields or --fields-file to work from an unsaved draft. Review the returned fields, then use `item edit --replace-fields --fields` to save them.

```
etude item ai-edit <id> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Item id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--instruction <TEXT>` | string | Describe the change (`-` reads stdin). |
| `--instruction-file <PATH>` | string | Read the requested change from a file. |
| `--fields <JSON>` | string | Fields as a JSON object (`-` reads stdin). |
| `--fields-file <PATH>` | string | Read the fields JSON object from a file (`-` for stdin). |

Output: { itemId, fields, changed: [fieldNames], model, ms, cost? }

```sh
etude item ai-edit net.router --instruction "Make the answer shorter and add an example"
etude item ai-edit sp.perro --instruction-file change.txt --fields-file draft.json
```

### etude item add

<a id="item-add"></a>

Add an item. Re-running with the same --id and content is a no-op.

Fields come from --fields JSON, --fields-file, --set field=value, --set-file field=path, or a flag per field (`--front "..."`, `--back-file a.md`, `--answer 0.1`). Values are parsed by the field's kind: number fields need numbers, list fields take JSON arrays (or one string), json fields take JSON. Without --id an id is made from the deck and the first text field. If --id already exists with different content the command fails unless --upsert.

```
etude item add [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--type <VALUE>` | string | Card type id (see `etude type list`). Default `"basic"`. |
| `--deck <NAME>` | string | Deck path (created if missing). |
| `--id <VALUE>` | string | Stable item id, e.g. course.unit.topic-1. Generated when omitted. |
| `--fields <JSON>` | string | Fields as a JSON object (`-` reads stdin). |
| `--fields-file <PATH>` | string | Read the fields JSON object from a file (`-` for stdin). |
| `--set <KEY=VALUE> (repeatable)` | string | field=value; the value is parsed as the field's kind (numbers, lists, JSON). Prefix with `fields.` if a field shares a name with deck, tags, source or notes. |
| `--set-file <KEY=PATH> (repeatable)` | string | field=path: read a field's text from a file (`-` for stdin). |
| `-t, --tag <VALUE> (repeatable)` | string | A tag (repeatable; commas also split). `::` makes a hierarchy: course::week1. |
| `--source <VALUE>` | string | Where the content comes from (shown after answering). |
| `--notes <VALUE>` | string | Private notes (`-` reads stdin). |
| `--notes-file <PATH>` | string | Read notes from a file. |
| `--upsert` | boolean | Update the item when the id exists with different content. |
| `--expected-deck <VALUE>` | string | With --create-only, require this deck id or `new` to avoid a name conflict. Returns deckId too. |
| `--create-only` | boolean | Create atomically and return the card ids. Reuse --id to retry without overwriting. Incompatible with --upsert. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Any other `--<field> VALUE` or `--<field>-file PATH` sets that field of the item (see `etude type show <type>` for field names).

Output: { result: created|updated|unchanged, item: { id, type, deck, tags, title, cards: [{ cardId, face, state, due }] } }; with --create-only: { itemId, deck, cardIds: number[], created: boolean }

```sh
etude item add --deck "Spanish" --front "el perro" --back "the dog" -t vocab
etude item add --type numeric --deck "Networks::Delay" --id net.dtrans-1 --prompt "1500 B on 10 Mbps: $d_{trans}$ in ms?" --answer 1.2 --unit ms
etude item add --type mcq --deck Quiz --fields-file q.json
cat prompt.md | etude item add --type free --deck Essays --prompt - --reference-file ref.md
```

### etude item edit

<a id="item-edit"></a>

Change an item's fields, deck, tags, source, notes or type. Scheduling is kept.

Field values merge into the existing ones; --unset removes a field; --replace-fields starts from an empty set. --tag replaces all tags; --add-tag / --remove-tag adjust them. A `--<field> VALUE` flag works like --set.

```
etude item edit <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Item id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--fields <JSON>` | string | Fields as a JSON object (`-` reads stdin). |
| `--fields-file <PATH>` | string | Read the fields JSON object from a file (`-` for stdin). |
| `--set <KEY=VALUE> (repeatable)` | string | field=value; the value is parsed as the field's kind (numbers, lists, JSON). Prefix with `fields.` if a field shares a name with deck, tags, source or notes. |
| `--set-file <KEY=PATH> (repeatable)` | string | field=path: read a field's text from a file (`-` for stdin). |
| `--unset <VALUE> (repeatable)` | string | Remove a field (back to its default). |
| `--replace-fields` | boolean | Discard existing fields first. |
| `--deck <VALUE>` | string | Move to this deck. |
| `--type <VALUE>` | string | Change the card type (fields must fit the new type). |
| `-t, --tag <VALUE> (repeatable)` | string | A tag (repeatable; commas also split). `::` makes a hierarchy: course::week1. |
| `--add-tag <VALUE> (repeatable)` | string | Add a tag. |
| `--remove-tag <VALUE> (repeatable)` | string | Remove a tag. |
| `--source <VALUE>` | string | New source. |
| `--notes <VALUE>` | string | New notes (`-` reads stdin). |
| `--notes-file <PATH>` | string | Read notes from a file. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Any other `--<field> VALUE` or `--<field>-file PATH` sets that field of the item (see `etude type show <type>` for field names).

Output: { result, changed: [keys], item }

```sh
etude item edit net.dtrans-1 --set answer=1.2 --set unit=ms
etude item edit sp.perro --back-file back.md --add-tag review
etude item edit q1 --set tags='["a","b"]' --unset extra
```

### etude item move

<a id="item-move"></a>

Move items to another deck.

```
etude item move [ids...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--to <DECK>` | string | Destination deck (created if missing). |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, ids, deck }

```sh
etude item move q1 q2 --to "Networks::Review"
etude item move --query "tag:hard" --to "Hard ones"
```

### etude item tag

<a id="item-tag"></a>

Add tags to items.

```
etude item tag [ids...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `-t, --tag <VALUE> (repeatable)` | string | Tag to add (repeatable; commas split). |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, ids, tags }

```sh
etude item tag q1 q2 -t exam::core
etude item tag --query "deck:Physics prop:lapses>=3" -t leech
```

### etude item untag

<a id="item-untag"></a>

Remove tags from items.

```
etude item untag [ids...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `-t, --tag <VALUE> (repeatable)` | string | Tag to remove (repeatable; commas split). |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, ids, tags }

```sh
etude item untag q1 q2 -t exam::core
etude item untag --query "deck:Physics prop:lapses>=3" -t leech
```

### etude item archive

<a id="item-archive"></a>

Archive items: hidden from study and search, history kept. The safe way to remove content.

```
etude item archive [ids...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, ids }

```sh
etude item archive --query "tag:outdated"
```

### etude item unarchive

<a id="item-unarchive"></a>

Restore archived items.

```
etude item unarchive [ids...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, ids }

```sh
etude item unarchive q1
```

### etude item delete

<a id="item-delete"></a>

Permanently delete items with their cards and review history. Prefer `item archive`.

```
etude item delete [ids...] [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `ids...` (optional) | Item ids; `-` reads ids from stdin, one per line. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--archived` | boolean | With --query: match archived items too. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { count, ids }

```sh
etude item delete scratch.1 --yes
etude item delete --query "deck:Scratch" --archived --dry-run
```

### etude item duplicate

<a id="item-duplicate"></a>

Copy an item's content (not its scheduling) under a new id.

```
etude item duplicate <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Item to copy. |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <VALUE>` | string | Id for the copy. Default: <id>-2, -3, ... Also `--new-id`. |
| `--to <DECK>` | string | Put the copy in this deck. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, from, item }

```sh
etude item duplicate net.dtrans-1
etude item duplicate q1 --id q1-reverse --to Other
```

### etude item preview

<a id="item-preview"></a>

What a card of this item shows (view), for a seed. The answer key only with --with-key.

Doesn't record anything. For generated items each seed is a different variant; the same seed always gives the same one.

```
etude item preview <id> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Item id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--seed <N>` | number | Variant seed. Default `1`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--with-key` | boolean | Include the private answer key and the generated fields. Don't show these to a learner before they answer. |

Output: { itemId, face, seed, view, key?, fields? }

```sh
etude item preview net.dtrans-1 --seed 7
etude item preview q1 --with-key
```

### etude item variants

<a id="item-variants"></a>

Sample a generated item's outputs over several seeds (with keys), to check a generator.

```
etude item variants <id> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Item id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-n, --count <N>` | number | How many variants. Default `5`. |
| `--seed <N>` | number | First seed. Default `1`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |

Output: { itemId, generated, distinct, variants: [{ seed, view, key }] }

```sh
etude item variants net.dtrans-1 -n 10
```

## occlusion

Image occlusion: cover parts of an image, one card per box or group.

### etude occlusion add

<a id="occlusion-add"></a>

Make an image occlusion item from an image file and boxes.

Copies the image into the collection's media (or reuses a `/media/...` URL) and creates an `occlusion` item. Each `--box` is `x,y,w,h=Label`: fractions of the image from 0 to 1, or pixels with --px. `x,y,w,h@group=Label` puts boxes in a group, asked together as one card; a label takes alternatives (`Aorta|aortic arch`); a box without a label is shown and self-graded. --boxes reads the same as JSON (`[{ x, y, w, h, label, group, id }]`). Without --id the id comes from the deck and the image's content, so running the same command twice is a no-op. To change an existing item later use `etude item edit <id> --set boxes='[...]'` or --upsert here.

```
etude occlusion add <image> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `image` | Image file (path or file:// URL), or a /media/... URL already in the collection. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Deck path (created if missing). |
| `--box <SPEC> (repeatable)` | string | One box, `x,y,w,h=Label` or `x,y,w,h@group=Label` (repeatable). |
| `--boxes <JSON\|PATH>` | string | Boxes as a JSON array, or a path to a JSON file (`-` reads stdin). |
| `--px` | boolean | Box coordinates are pixels of the image; they're converted to fractions using its size. |
| `--mode <hide-all\|hide-one>` | string | hide-all: every box covered, one asked. hide-one: only the asked box covered. Default `"hide-all"`. |
| `--header <VALUE>` | string | Markdown shown above the image. |
| `--extra <VALUE>` | string | Markdown shown after answering. |
| `--id <VALUE>` | string | Item id. Generated from the deck and image when omitted. |
| `-t, --tag <VALUE> (repeatable)` | string | A tag (repeatable; commas also split). |
| `--source <VALUE>` | string | Where the image comes from (shown after answering). |
| `--upsert` | boolean | Update the item when the id exists with different content. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { result: created|updated|unchanged, id, image, media: { file, bytes, created } | null, boxes: [...], cards: [{ face, label }], selfGraded: [faces], dryRun }

```sh
etude occlusion add heart.png --deck Anatomy::Heart --box "0.12,0.30,0.10,0.05=Aorta|aortic arch" --box "0.55,0.28,0.12,0.06=Pulmonary trunk"
etude occlusion add plate.jpg --deck Anatomy --px --box "120,340,90,40@atria=Right atrium" --box "410,330,90,40@atria=Left atrium"
etude occlusion add slide.png --deck Bio --boxes boxes.json --mode hide-one --dry-run
```

## card

Cards: per-card scheduling (suspend, bury, reset, due dates, intervals).

### etude card show

<a id="card-show"></a>

A card's scheduling: state, due, stability, difficulty, recall probability now, and what each rating would do.

```
etude card show <ref> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `ref` | Card id, or an item id with a single card (or --face). |

| Flag | Type | Description |
| --- | --- | --- |
| `--face <VALUE>` | string | With item ids: only the card for this face. |

Output: { cardId, itemId, face, deck, state, stateName, due, stability, difficulty, reps, lapses, lastReview, suspended, buriedUntil, retrievability, intervals, deadline }

```sh
etude card show 42
etude card show net.dtrans-1
```

### etude card list

<a id="card-list"></a>

Cards matching a search (one row per card), with scheduling.

```
etude card list [query...] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query...` (optional) | Search; words are joined. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--order <relevance\|added\|due\|deck\|lapses\|difficulty\|updated\|title\|type\|interval\|recall>` | string | Sort order. relevance: with free text, items whose title is or starts with a word come first; otherwise the order added. Default `"relevance"`. |
| `--reverse` | boolean | Reverse the sort order (new cards stay last in due, interval and recall order). |
| `--limit <N>` | number | Maximum rows. Default `100`. |
| `--offset <N>` | number | Rows to skip. Default `0`. |
| `--ids` | boolean | Print only card ids, one per line. |

Output: { total, rows: [{ cardId, itemId, face, type, deck, tags, title, state, stateName, due, reps, lapses, stability, difficulty, interval, updated, suspended, archived, generated, retrievability }] }

```sh
etude card list is:due --order due
etude card list "prop:lapses>=3" --ids | etude card suspend -
```

### etude card intervals

<a id="card-intervals"></a>

When the card would next be due for each rating (again, hard, good, easy), right now.

```
etude card intervals <ref> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `ref` | Card id, or an item id with a single card. |

| Flag | Type | Description |
| --- | --- | --- |
| `--face <VALUE>` | string | With item ids: only the card for this face. |

Output: { cardId, state, intervals: { again: { rating, due, in }, hard, good, easy } }

```sh
etude card intervals 42
```

### etude card suspend

<a id="card-suspend"></a>

Suspend cards: they never come up until unsuspended.

```
etude card suspend [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--note` | boolean | Suspend every card of the selected cards' items. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, cards: [{ cardId, itemId, face, state, due, suspended, buriedUntil }] }

```sh
etude card suspend 42 43
etude card suspend 42 --note
etude card suspend --query "deck:Physics prop:lapses>=4"
```

### etude card unsuspend

<a id="card-unsuspend"></a>

Unsuspend cards.

```
etude card unsuspend [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--note` | boolean | Unsuspend every card of the selected cards' items. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, cards: [{ cardId, itemId, face, state, due, suspended, buriedUntil }] }

```sh
etude card unsuspend 42 43
etude card unsuspend 42 --note
etude card unsuspend --query "deck:Physics prop:lapses>=4"
```

### etude card unbury

<a id="card-unbury"></a>

Unbury cards so they can come up today.

```
etude card unbury [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, cards: [{ cardId, itemId, face, state, due, suspended, buriedUntil }] }

```sh
etude card unbury 42 43
etude card unbury --query "deck:Physics prop:lapses>=4"
```

### etude card reset

<a id="card-reset"></a>

Forget cards: back to new, as if never studied. Review history is kept (and `card reschedule` would rebuild from it).

```
etude card reset [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, cards: [{ cardId, itemId, face, state, due, suspended, buriedUntil }] }

```sh
etude card reset 42 43
etude card reset --query "deck:Physics prop:lapses>=4"
```

### etude card prune

<a id="card-prune"></a>

Delete leftover cards: cards on faces their type no longer makes, after a face was removed or `facesWhen` changed.

Saving a type never deletes cards, so their history isn't lost by accident; this does, with their review history. An item keeps every card when its type's `facesWhen` fails for it or when it would be left without one; archived items are left alone. See the cards first with `etude card list is:leftover` (add type: and face: to narrow it), or preview with --dry-run.

```
etude card prune [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `--type <ID>` | string | Only this type's leftover cards. |
| `--face <FACE>` | string | Only leftover cards on this face. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { cards, reviewed, reviews, faces: [{ type, typeName, face, cards, reviews }] }

```sh
etude card list is:leftover type:de-vocab
etude card prune --type de-vocab --face t2 --dry-run
etude card prune --type de-vocab --yes
```

### etude card bury

<a id="card-bury"></a>

Hide cards until the next study day, or until a date. An answer given but not rated yet is discarded.

```
etude card bury [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--date <DATE>` | string | A date (2026-10-22 means the start of that study day) or ISO date-time; also `today`, `tomorrow`. |
| `--in <DURATION>` | string | A duration from now: 30m, 12h, 3d, 2w. |
| `--note` | boolean | Bury every card of the selected cards' items. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, until, cards }

```sh
etude card bury 42
etude card bury 42 --note
etude card bury --query tag:hard --in 3d
```

### etude card due

<a id="card-due"></a>

Set when cards are next due, without recording a review.

Review and learning cards keep their stability and difficulty; only the date moves, so the next review is scored as if it happened at the new time. New cards stay new and won't be introduced before the date. `--now` makes cards due immediately. A deck deadline is not applied here: you set the date explicitly.

```
etude card due [refs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `refs...` (optional) | Card ids, or item ids (all of an item's cards; narrow with --face). `-` reads them from stdin. Or use --query / --deck. |

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--date <DATE>` | string | A date (2026-10-22 means the start of that study day) or ISO date-time; also `today`, `tomorrow`. |
| `--in <DURATION>` | string | A duration from now: 30m, 12h, 3d, 2w. |
| `--now` | boolean | Right now. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { count, due, cards }

```sh
etude card due 42 --date 2026-10-22
etude card due --query "deck:\"Networks\" is:due" --in 1d
etude card due 42 --now
```

### etude card reschedule

<a id="card-reschedule"></a>

Rebuild cards' scheduling from their review history with the current settings (after changing retention, steps, weights or a deadline).

```
etude card reschedule [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { rescheduled: number }

```sh
etude card reschedule --deck "Networks"
```

## tag

Tags: hierarchical labels (a::b), with grading instructions and descriptions.

### etude tag list

<a id="tag-list"></a>

Tags in use, with item counts, instructions and descriptions.

```
etude tag list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--prefix <VALUE>` | string | Only this tag and the tags below it. |

Output: array of { tag, items, instructions, description }

### etude tag show

<a id="tag-show"></a>

A tag's instructions, description, item count and subtags.

```
etude tag show <tag>
```

*read-only*

| Argument | Description |
| --- | --- |
| `tag` | Tag. |

Output: { tag, items, instructions, description, subtags }

### etude tag rename

<a id="tag-rename"></a>

Rename a tag on every item, with every tag below it (a::b → c::b).

```
etude tag rename <from> <to> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `from` | Current tag. |
| `to` | New tag. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to, tags: [{ from, to }] }

```sh
etude tag rename delay net::delay
```

### etude tag instructions

<a id="tag-instructions"></a>

Get or set a tag's AI grading instructions (apply to every item with the tag or a tag below it).

```
etude tag instructions <tag> [text] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `tag` | Tag. |
| `text` (optional) | New text; `-` reads stdin. Omit to print the current value. |

| Flag | Type | Description |
| --- | --- | --- |
| `--file <PATH>` | string | Read the text from a file. |
| `--clear` | boolean | Set it to empty. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { tag, instructions }

```sh
etude tag instructions net::delay "Accept ms or s when the conversion is right."
```

### etude tag description

<a id="tag-description"></a>

Get or set a tag's description.

```
etude tag description <tag> [text] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `tag` | Tag. |
| `text` (optional) | New text; `-` reads stdin. Omit to print the current value. |

| Flag | Type | Description |
| --- | --- | --- |
| `--file <PATH>` | string | Read the text from a file. |
| `--clear` | boolean | Set it to empty. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { tag, description }

```sh
etude tag description net::delay
```

### etude tag items

<a id="tag-items"></a>

Items with a tag (or a tag below it).

```
etude tag items <tag> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `tag` | Tag. |

| Flag | Type | Description |
| --- | --- | --- |
| `--limit <N>` | number | Maximum rows to return. Default `100`. |
| `--offset <N>` | number | Rows to skip (for paging). Default `0`. |
| `--ids` | boolean | Print only item ids. |

Output: same as `item list`

## note

Notes (beta): pages you write in, in a tree of their own.

### etude note list

<a id="note-list"></a>

Every page, in tree order (parents before their pages).

```
etude note list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--archived` | boolean | The archived pages instead. |

Output: array of { id, kind, parentId, title, icon, look, position, archived, created, updated, children, empty, pinned, opened }

### etude note show

<a id="note-show"></a>

A page (its title, plain text and document tree) or a canvas (its title, text and Excalidraw scene).

```
etude note show <note> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--text` | boolean | Print only the plain text. |

Output: { id, kind, parentId, title, icon, look, …, text, doc, scene } (or the text with --text)

### etude note new

<a id="note-new"></a>

Make a page, or with --folder a folder that only holds pages, with --file a code or text file (main.py, notes.tex) opened in a plain editor, or with --web a web file (HTML, CSS and JavaScript) you can open through a portal in any page.

```
etude note new <title> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `title` | Its title. |

| Flag | Type | Description |
| --- | --- | --- |
| `--parent <VALUE>` | string | Put it inside this page or folder (id, title or path). |
| `--folder` | boolean | Make a folder: it holds pages and has no body of its own. |
| `--icon <VALUE>` | string | One emoji. |
| `--canvas` | boolean | Make a canvas (a whiteboard you draw on) instead of a page. |
| `--pdf <PATH>` | string | Make a PDF note from this file: it opens as the document itself. The file goes into the collection's media. |
| `--scene <JSON>` | string | A canvas's drawing as Excalidraw JSON ({ elements, appState, files }, or a whole .excalidraw file). `-` reads stdin. |
| `--scene-file <PATH>` | string | Read the canvas's drawing from a .excalidraw file. |
| `--file` | boolean | Make a file: plain text kept exactly as written, highlighted by the extension in its title (main.py, report.tex). |
| `--web` | boolean | Make a web file: your own HTML, CSS and JavaScript, run sandboxed. It opens on its own, and live inside any page through a portal (`--content` is its HTML). |
| `--database` | boolean | Make a database. Use note db create to choose a starter. |
| `--kanban` | boolean | Make a kanban board (columns of cards, like Trello). It opens on its own, and live inside any page through a portal. Starts with To do · Doing · Done unless --columns says otherwise. |
| `--columns <LIST>` | string | A new board's columns, comma separated ("Backlog,This week,Done"); "week" for Mon to Weekend, "none" for no columns. |
| `--content <TEXT>` | string | A file's text exactly as written, or a web file's HTML. `-` reads stdin. |
| `--content-file <PATH>` | string | Read a file's text (or a web file's HTML) from this file on disk. |
| `--md <MARKDOWN>` | string | Body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts, [[links]]. `-` reads stdin. |
| `--md-file <PATH>` | string | Read the Markdown body from a file. |
| `--text <VALUE>` | string | Body as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` tasks. `-` reads stdin. |
| `--text-file <PATH>` | string | Read the plain-text body from a file. |
| `--doc <VALUE>` | string | Body as a document tree (ProseMirror JSON, as `note show` prints it). `-` reads stdin. |
| `--doc-file <PATH>` | string | Read the document tree from a file. |
| `--cover <VALUE>` | string | Cover across the top: a preset (sky, teal, plum, mustard, brick, moss, rose, night, dawn, sea, paper, ink), a picture file on disk (copied into the media), image:files/<sha>.<ext>[:y], or none. |
| `--width <VALUE>` | string | Page width: normal, wide or full. |
| `--font <VALUE>` | string | Page font: sans, serif or mono. |
| `--size <VALUE>` | string | Text size: small, normal or large. |
| `--list-icon <VALUE>` | string | Show the page's icon in the sidebar list: show or hide. Hidden by default, so the list shows names only, like Obsidian. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the new page, as `note show` prints it

```sh
etude note new "Algorithms" --icon 📘
etude note new "Week 1" --parent "Fall 2026/Algorithms" --md "# Greedy\n\n- exchange argument\n- [ ] problem set 1"
etude note new "Term timeline" --web --content-file timeline.html
etude note new "Fall 2026" --folder
etude note new main.py --file --content-file ./main.py
```

### etude note edit

<a id="note-edit"></a>

Change a note's title, icon, look (cover, width, font, text size) or whole body, or turn a page into a folder and back. For part of a page use note patch or note append.

```
etude note edit <note> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--title <VALUE>` | string | New title. |
| `--kind <VALUE>` | string | page or folder. Only an empty page can become a folder. |
| `--icon <VALUE>` | string | One emoji; empty to remove. |
| `--scene <JSON>` | string | A canvas's new drawing as Excalidraw JSON. `-` reads stdin. |
| `--scene-file <PATH>` | string | Read a canvas's new drawing from a .excalidraw file. |
| `--content <TEXT>` | string | A file's text exactly as written, or a web file's HTML. `-` reads stdin. |
| `--content-file <PATH>` | string | Read a file's text (or a web file's HTML) from this file on disk. |
| `--md <MARKDOWN>` | string | Body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts, [[links]]. `-` reads stdin. |
| `--md-file <PATH>` | string | Read the Markdown body from a file. |
| `--text <VALUE>` | string | Body as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` tasks. `-` reads stdin. |
| `--text-file <PATH>` | string | Read the plain-text body from a file. |
| `--doc <VALUE>` | string | Body as a document tree (ProseMirror JSON, as `note show` prints it). `-` reads stdin. |
| `--doc-file <PATH>` | string | Read the document tree from a file. |
| `--cover <VALUE>` | string | Cover across the top: a preset (sky, teal, plum, mustard, brick, moss, rose, night, dawn, sea, paper, ink), a picture file on disk (copied into the media), image:files/<sha>.<ext>[:y], or none. |
| `--width <VALUE>` | string | Page width: normal, wide or full. |
| `--font <VALUE>` | string | Page font: sans, serif or mono. |
| `--size <VALUE>` | string | Text size: small, normal or large. |
| `--list-icon <VALUE>` | string | Show the page's icon in the sidebar list: show or hide. Hidden by default, so the list shows names only, like Obsidian. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the page after the change

```sh
etude note edit main.py --content-file ./main.py
etude note edit "Week 1" --title "Week 1 · Greedy"
etude note edit "Week 1" --md-file week1.md
etude note edit "Week 1" --cover dawn --font serif --width wide
```

### etude note tree

<a id="note-tree"></a>

The notes as an indented tree, one per line: title, a mark for its kind (folders end in /) and the start of its id. Any id start, title or path works wherever a command takes a note.

```
etude note tree [note] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `note` (optional) | Only this folder or page and what's inside it: id, title or path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--depth <N>` | number | Show at most this many levels. |
| `--paths` | boolean | A list of { path, id, kind } instead, with each note's full path (Folder/Page). |

Output: the tree as text (or array of { path, id, kind, updated } with --paths)

```sh
etude note tree
etude note tree Main --depth 2
etude note tree --paths
```

### etude note read

<a id="note-read"></a>

A note to read: a line with its path, kind, id and last change, then a page as Markdown, a file's or web file's text, a kanban board, a canvas's elements, a PDF's place in the media, or what's in a folder.

```
etude note read <note> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--blocks` | boolean | A page's top-level blocks numbered, each as Markdown, marked * when Markdown can't hold it whole (what `note block`, `note append --at` and `note patch` work with). |
| `--lines` | boolean | A file's or web file's text with line numbers (for `note append --at`). |

Output: text

```sh
etude note read "Journal/2026-11-08"
etude note read 31259d4a --blocks
etude note read main.py --lines
```

### etude note lecture

<a id="note-lecture"></a>

Send a transcript on stdin to the configured AI model and return editable lecture blocks for note append --json.

```
etude note lecture [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--visuals` | boolean | Include an Etudim diagram where useful. |
| `--visuals-only` | boolean | Request a diagram without written notes. |

Output: { blocks, warnings }

```sh
etude note lecture --visuals < transcript.txt
```

### etude note append

<a id="note-append"></a>

Add to a page or file without touching what's there: Markdown (or block JSON) to a page, text to a file or web file. At the end, at the top, under a heading or before a block or line.

Pictures in the Markdown (`![a cat](~/Pictures/cat.png)`) are copied into the collection's media; [[Title]] links to the note of that title. For a block Markdown can't say (columns, a portal, coloured text), give its JSON with --json (`note block` prints real ones to copy).

```
etude note append <note> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | The page or file: id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--md <MARKDOWN>` | string | What to add, as Markdown (a page) or plain text (a file). `-` reads stdin. |
| `--md-file <PATH>` | string | Read what to add from a file. |
| `--json <JSON>` | string | Pages: blocks to add as JSON (one node, a list of them or a doc). `-` reads stdin. |
| `--under <HEADING>` | string | Pages: at the end of the section under this heading (before the next heading of its level or higher). Exact text, any case, or the start of it. |
| `--at <N>` | number | Pages: before top-level block N (0 = the very top; `note read --blocks` numbers them). Files: before line N (1 = the first; `note read --lines`). |
| `--top` | boolean | At the very top. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, title, path, at, added, markdown } for a page (markdown: the blocks added); { id, title, path, line } for a file

```sh
etude note append "Journal/2026-11-08" --md "- [ ] Lab 2 · Q7"
etude note append Journal --under "TODO" --md-file todo.md
etude note append Journal --top --md "> [!note] read me first"
etude note append main.py --md "print('done')"
etude note append Journal --json '{"type":"callout","attrs":{"kind":"tip"},"content":[{"type":"paragraph","content":[{"type":"text","text":"hi"}]}]}'
```

### etude note patch

<a id="note-patch"></a>

Replace a piece of a page or file, like find-and-replace: on a page's Markdown (what `note read` shows), only the blocks it touches change; on a file or web file, the exact text.

`--old` must appear exactly once unless `--all`. On a page it can span several blocks (a heading and the list under it). Ticking a to-do is `--old "- [ ] Lab 2" --new "- [x] Lab 2"`; an empty `--new` removes the text. A block Markdown can't hold whole (a portal, columns, coloured text, a toggle) isn't rewritten: when the text sits inside one run of its text, it's swapped in place and the formatting stays; otherwise the change is refused unless `--force` (or change that block with `note block`).

```
etude note patch <note> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | The page or file: id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--old <TEXT>` | string | The text to replace, as it reads in the page's Markdown or the file. |
| `--old-file <PATH>` | string | Read the text to replace from a file. |
| `--new <TEXT>` | string | What goes in its place (Markdown on a page). Empty to remove. `-` reads stdin. |
| `--new-file <PATH>` | string | Read what goes in its place from a file. |
| `--all` | boolean | Replace every place it appears. |
| `--force` | boolean | Pages: rewrite blocks Markdown can't hold whole, losing what Markdown can't say. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: page: { id, title, path, replaced, blocks, mode: markdown|text|mixed, notice?, markdown } (markdown: the blocks after the change; notice: when a block changed kind); file: { id, title, path, replaced, lines }

```sh
etude note patch Journal --old "- [ ] Networking - Lab 2" --new "- [x] Networking - Lab 2"
etude note patch "Main/Ideas" --old "teh" --new "the" --all
etude note patch main.py --old "range(10)" --new "range(n)"
```

### etude note block

<a id="note-block"></a>

One top-level block of a page as JSON (the editor's own node: columns, toggles, portals, colours and all), or change it: replace it with JSON or Markdown, move it, or delete it.

Blocks are numbered from 0 as `note read --blocks` shows them. Without a change it prints the block, which is the way to see how a column layout, a callout, a coloured run or an embed is written before making one. `--to N` moves it (with `--count` the blocks after it too) to sit before block N of the page as it is now.

```
etude note block <note> <n> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | The page: id (or its start), exact title, or path (Folder/Page). |
| `n` | The block's number (0 = first). |

| Flag | Type | Description |
| --- | --- | --- |
| `--set <JSON>` | string | Replace it with this JSON (one node, or a list to put several in its place). `-` reads stdin. |
| `--md <MARKDOWN>` | string | Replace it with this Markdown. `-` reads stdin. |
| `--to <N>` | number | Move it before block N (the page's length moves it to the end). |
| `--delete` | boolean | Delete it. |
| `--count <K>` | number | With --to or --delete: this many blocks from N. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the block's JSON; after a change { id, title, path, blocks: [{ n, type, markdown }] } (the page's blocks around it)

```sh
etude note block Journal 3
etude note block Journal 3 --to 0
etude note block Journal 5 --delete --count 2
etude note block Journal 2 --set -  < block.json
```

### etude note canvas

<a id="note-canvas"></a>

Every element on a canvas, back to front: id, type, box (x, y, width, height), its words (or its label), what an arrow connects, colours.

```
etude note canvas <canvas>
```

*read-only*

| Argument | Description |
| --- | --- |
| `canvas` | The canvas: id (or its start), exact title, or path. |

Output: array of { id, type, x, y, width, height, text?, from?, to?, color?, background?, frame?, link? }

```sh
etude note canvas "Study loop · canvas"
```

### etude note canvas add

<a id="note-canvas-add"></a>

Draw on a canvas: a rectangle, ellipse, diamond, text, arrow, line, picture or frame. Shapes take a label with --text; arrows connect two elements with --from and --to.

```
etude note canvas add <canvas> <type> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `canvas` | The canvas: id (or its start), exact title, or path. |
| `type` | rectangle, ellipse, diamond, text, arrow, line, image or frame. |

| Flag | Type | Description |
| --- | --- | --- |
| `--x <N>` | number | Left edge (canvas units; the canvas grows to fit). |
| `--y <N>` | number | Top edge. |
| `--width <N>` | number | Width. |
| `--height <N>` | number | Height. |
| `--text <VALUE>` | string | A text element's words, or the label inside a shape or on an arrow (a frame's name). `-` reads stdin. |
| `--color <VALUE>` | string | Line and text colour: #rrggbb or black, gray, red, pink, grape, violet, indigo, blue, cyan, teal, green, lime, yellow, orange. |
| `--background <VALUE>` | string | Fill: #rrggbb, transparent, or a name (the toolbar's light shade of it). |
| `--fill <VALUE>` | string | solid, hachure, cross-hatch or zigzag. |
| `--stroke-width <N>` | number | Line width (1 thin, 2, 4 bold). |
| `--stroke-style <VALUE>` | string | solid, dashed or dotted. |
| `--roughness <N>` | number | 0 clean lines, 1 hand-drawn, 2 sketchy. |
| `--opacity <N>` | number | 0 to 100. |
| `--font-size <N>` | number | Text size (20 by default). |
| `--font <VALUE>` | string | hand, normal or code. |
| `--align <VALUE>` | string | left, center or right. |
| `--from <ID>` | string | Arrows and lines: start at this element (it follows when the element moves). |
| `--to <ID>` | string | Arrows and lines: end at this element. |
| `--points <JSON>` | string | Arrows and lines: the points it runs through, relative to x,y, as JSON ([[0,0],[120,40],[200,0]]). |
| `--head <VALUE>` | string | Arrows: arrow, triangle, dot, bar, or none. |
| `--link <VALUE>` | string | A link it opens (a URL). |
| `--frame <ID>` | string | Put it inside this frame (id); empty to take it out. |
| `--file <PATH>` | string | A picture (image): this file, copied into the collection's media. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, label?, element } (element: the new one, as `note canvas list` shows it)

```sh
etude note canvas add Board rectangle --x 0 --y 0 --text "Encode" --background blue
etude note canvas add Board arrow --from k3Fh2 --to Qp81a --text "retrieve"
etude note canvas add Board text --x 0 --y -60 --text "The study loop" --font-size 28
etude note canvas add Board image --file diagram.png --x 300 --y 0
```

### etude note canvas edit

<a id="note-canvas-edit"></a>

Change an element: its words, colours, size, place (--x/--y, or --dx/--dy to nudge), ends (arrows), or bring it to the front or send it to the back. A shape's label and the arrows tied to it follow.

```
etude note canvas edit <canvas> <element> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `canvas` | The canvas: id (or its start), exact title, or path. |
| `element` | The element's id (or its first 4+ characters), from `note canvas list`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--x <N>` | number | Left edge (canvas units; the canvas grows to fit). |
| `--y <N>` | number | Top edge. |
| `--width <N>` | number | Width. |
| `--height <N>` | number | Height. |
| `--text <VALUE>` | string | A text element's words, or the label inside a shape or on an arrow (a frame's name). `-` reads stdin. |
| `--color <VALUE>` | string | Line and text colour: #rrggbb or black, gray, red, pink, grape, violet, indigo, blue, cyan, teal, green, lime, yellow, orange. |
| `--background <VALUE>` | string | Fill: #rrggbb, transparent, or a name (the toolbar's light shade of it). |
| `--fill <VALUE>` | string | solid, hachure, cross-hatch or zigzag. |
| `--stroke-width <N>` | number | Line width (1 thin, 2, 4 bold). |
| `--stroke-style <VALUE>` | string | solid, dashed or dotted. |
| `--roughness <N>` | number | 0 clean lines, 1 hand-drawn, 2 sketchy. |
| `--opacity <N>` | number | 0 to 100. |
| `--font-size <N>` | number | Text size (20 by default). |
| `--font <VALUE>` | string | hand, normal or code. |
| `--align <VALUE>` | string | left, center or right. |
| `--from <ID>` | string | Arrows and lines: start at this element (it follows when the element moves). |
| `--to <ID>` | string | Arrows and lines: end at this element. |
| `--points <JSON>` | string | Arrows and lines: the points it runs through, relative to x,y, as JSON ([[0,0],[120,40],[200,0]]). |
| `--head <VALUE>` | string | Arrows: arrow, triangle, dot, bar, or none. |
| `--link <VALUE>` | string | A link it opens (a URL). |
| `--frame <ID>` | string | Put it inside this frame (id); empty to take it out. |
| `--dx <N>` | number | Move it right by this much (negative: left). |
| `--dy <N>` | number | Move it down by this much. |
| `--front` | boolean | Bring it in front of everything. |
| `--back` | boolean | Send it behind everything. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, element }

```sh
etude note canvas edit Board k3Fh2 --text "Encode (week 1)"
etude note canvas edit Board k3Fh2 --dx 120 --background green
etude note canvas edit Board Qp81a --front
```

### etude note canvas delete

<a id="note-canvas-delete"></a>

Remove elements from a canvas, with their labels; arrows that pointed at them stay, let go.

```
etude note canvas delete <canvas> <elements...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `canvas` | The canvas: id (or its start), exact title, or path. |
| `elements...` | Element ids (or their first 4+ characters). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { removed: [ids] }

```sh
etude note canvas delete Board k3Fh2 Qp81a
```

### etude note canvas batch

<a id="note-canvas-batch"></a>

Apply a JSON list of add, edit and delete operations to a canvas in one save (`as` on add sets a local alias usable in from/to/element).

```
etude note canvas batch <canvas> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `canvas` | The canvas: id (or its start), exact title, or path (collection or fs:). |

| Flag | Type | Description |
| --- | --- | --- |
| `--ops <JSON>` | string | JSON array of { action: 'add' \| 'edit' \| 'delete', ... }. `-` reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { results, elements }

```sh
etude note canvas batch Board --ops '[{"action":"add","type":"ellipse","as":"a","x":0,"y":0,"text":"A"},{"action":"add","type":"ellipse","as":"b","x":200,"y":0,"text":"B"},{"action":"add","type":"line","from":"a","to":"b"}]'
```

### etude note portal

<a id="note-portal"></a>

Open a portal in a page: a window onto a web file (live), a canvas, a kanban board or a database, at the end of the page or at --at. Edits to the note show through every portal to it.

```
etude note portal <note> <page> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | The web file, canvas, kanban board or database: id (or its start), exact title, or path. |
| `page` | The page the portal goes in: id (or its start), exact title, or path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--at <N>` | string | Put the portal before the page's top-level block number N (0 = at the very top). The end by default. |
| `--height <PX>` | string | The portal's height in px (80 to 4000). A web file sizes itself to its content by default. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the page after the change, as `note show` prints it

```sh
etude note portal "Term timeline" "Journal"
etude note portal "Term timeline" "Journal" --at 0
```

### etude note move

<a id="note-move"></a>

Put a page inside another page, or at the top level with --top.

```
etude note move <note> [parent] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | The note to move: id (or its start), exact title, or path. |
| `parent` (optional) | The folder or page it goes into (id, title or path). Leave out with --top. |

| Flag | Type | Description |
| --- | --- | --- |
| `--top` | boolean | Make it a top-level page. |
| `--index <N>` | number | Place among its new siblings, 0 first. Default: last. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the moved page

### etude note archive

<a id="note-archive"></a>

Archive a page and the pages inside it. Nothing is deleted.

```
etude note archive <note> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ids, archived }

### etude note unarchive

<a id="note-unarchive"></a>

Bring an archived page back, with the pages inside it.

```
etude note unarchive <note> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ids, archived }

### etude note delete

<a id="note-delete"></a>

Delete a page for good, with every page inside it.

```
etude note delete <note> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { ids }

### etude note search

<a id="note-search"></a>

Pages whose title or text has every word, title matches first.

```
etude note search <query...> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query...` | Words to look for. |

| Flag | Type | Description |
| --- | --- | --- |
| `--limit <N>` | number | At most this many. Default `20`. |

Output: array of { id, title, …, snippet }

### etude note import

<a id="note-import"></a>

Import markdown files or a whole folder (an Obsidian vault) as pages, PDFs as PDF notes, code and text files (.py, .tex, …) as files, and .excalidraw drawings as canvases.

Each markdown file becomes a page and each folder a page holding its files, so a vault keeps its shape. [[Links]] (with |alias and #heading), relative .md links and ![[image]] embeds are understood; images found in the folder are stored in the collection's media. A folder note (Folder/Folder.md) becomes the folder's own page. Hidden folders (.obsidian, .trash) are skipped. A .excalidraw file given on its own becomes a canvas, with its pictures stored in the media. Each PDF (on its own or in a folder) becomes a PDF note that opens as the document. Code, LaTeX and other text files (.py, .tex, .js, .json, …) become files: kept exactly as written and opened in a plain editor.

```
etude note import <paths...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `paths...` | Markdown files or folders. |

| Flag | Type | Description |
| --- | --- | --- |
| `--parent <VALUE>` | string | Put the imported pages inside this page (id or exact title). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { pages, folders, files, links, unresolved, pdfs, root, ids, media, canvases }

```sh
etude note import ~/vault
etude note import week1.md week2.md --parent "Algorithms"
etude note import board.excalidraw
```

### etude note import-notion

<a id="note-import-notion"></a>

Import a Notion Markdown & CSV ZIP into the Notebook.

In Notion, export as Markdown & CSV with subpages and all files included. Etude rebuilds pages, databases, row bodies, relations and media. Use --dry-run to preview the contents and warnings without adding notes or files.

```
etude note import-notion <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | The exported .zip file, or - for base64-encoded ZIP bytes on stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--parent <VALUE>` | string | Destination in the collection (note id, title or path). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { rootId, createdIds, stats, warnings } (with dryRun: true for a preview)

```sh
etude note import-notion workspace.zip --dry-run --json
etude note import-notion workspace.zip --parent "Research"
```

### etude note tutorial

<a id="note-tutorial"></a>

Add the Notes tutorial: a folder of pages that shows what Notes can do, each with a short Try it yourself, and the deck Notes::Notes showcase with its cards.

Adds the examples on request or returns the existing tutorial's folder and start page. Opening Notes never imports examples.

```
etude note tutorial [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--if-new` | boolean | Legacy automatic request; does nothing. Omit this flag to add examples. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { added, reason?: seen|exists, root, start, notes, items }

```sh
etude note tutorial
etude note tutorial --if-new
```

### etude note export

<a id="note-export"></a>

A page as Markdown (with [[links]]) or as a standalone HTML file; a canvas as a .excalidraw file; a kanban board as Markdown Obsidian's Kanban plugin opens; a file as its own text.

```
etude note export <note> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

| Flag | Type | Description |
| --- | --- | --- |
| `--format <md\|html>` | string | md or html (a canvas is always .excalidraw). Default `"md"`. |
| `-o, --output <PATH>` | string | Write to this file instead of stdout. |

Output: the page's text (or { file } with -o)

### etude note pin

<a id="note-pin"></a>

Pin a page to the start page (a New tab in Notes). Pins show in the order they were made.

```
etude note pin <note>
```

*writes*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

Output: { id, title, …, pinned }

```sh
etude note pin "Graphics"
```

### etude note unpin

<a id="note-unpin"></a>

Take a page off the start page.

```
etude note unpin <note>
```

*writes*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

Output: { id, title, …, pinned: null }

### etude note pinned

<a id="note-pinned"></a>

The pages pinned to the start page, in pin order (archived ones left out).

```
etude note pinned
```

*read-only*

Output: array of { id, title, …, pinned }

### etude note recent

<a id="note-recent"></a>

What the app opened last, newest first: the start page's Jump back in (folders left out).

```
etude note recent [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--limit <N>` | number | At most this many. Default `10`. |

Output: array of { id, title, …, opened }

### etude note graph

<a id="note-graph"></a>

Every page as a point and every [[link]] between pages as a line (what the graph view draws).

```
etude note graph
```

*read-only*

Output: { nodes: [{ id, kind, title, icon, parentId, links, created, tags }], links: [{ from, to, kind: link|parent }] }

### etude note backlinks

<a id="note-backlinks"></a>

The pages that link to a page.

```
etude note backlinks <note>
```

*read-only*

| Argument | Description |
| --- | --- |
| `note` | Id (or its start), exact title, or path (Folder/Page). |

Output: array of { id, title, …, snippet }

### etude note kanban

<a id="note-kanban"></a>

A kanban board at a glance: each column with its cards (id, title, due day, labels, to-dos done).

```
etude note kanban <board> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--full` | boolean | The whole board: every card's page, labels, colours, archived cards. |

Output: { id, title, columns: [{ id, name, limit?, done?, cards: [{ id, title, due?, labels?, todos? }] }], archived? } (or the note with its board, with --full)

```sh
etude note kanban "Sprint"
etude note kanban "Sprint" --full
```

### etude note kanban add

<a id="note-kanban-add"></a>

Add a card to a board: at the end of a column (the first by default), with a due day, labels, a cover and a page.

```
etude note kanban add <board> <title> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `title` | The card's title. |

| Flag | Type | Description |
| --- | --- | --- |
| `--column <COLUMN>` | string | The column: its name, id or number (1 = first). |
| `--at <N>` | number | Its place in the column (0 = top). The bottom by default. |
| `--due <DAY>` | string | Due day: YYYY-MM-DD, today, tomorrow, or none to clear it. |
| `--label <NAME> (repeatable)` | string | A label by name (made if the board doesn't have it; name:colour picks its colour). Repeat for more. |
| `--cover <COLOUR>` | string | A colour across the top: grey, red, orange, gold, green, teal, blue, purple, pink, or none. |
| `--text <VALUE>` | string | The card's page as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` to-dos (they show as n/m on the card). `-` reads stdin. |
| `--md <MARKDOWN>` | string | The card's page as Markdown (headings, - [ ] to-dos, tables, pictures, [[links]]). `-` reads stdin. |
| `--doc <VALUE>` | string | The card's page as a document tree (ProseMirror JSON). `-` reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { card, column, board } (the board in short)

```sh
etude note kanban add "Sprint" "Lab 2 · DNS" --column Doing --due 2026-11-08 --label "Networking:blue" --text "- [ ] traces\n- [ ] Q1–Q9"
```

### etude note kanban move

<a id="note-kanban-move"></a>

Move a card to a column (and a place in it); an archived card comes back this way too.

```
etude note kanban move <board> <card> <column> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `card` | The card: id, or its exact title. |
| `column` | The column: its name, id or number (1 = first). |

| Flag | Type | Description |
| --- | --- | --- |
| `--at <N>` | number | Its place in the column (0 = top). The bottom by default. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the board in short, as `note kanban` prints it

```sh
etude note kanban move "Sprint" "Lab 2 · DNS" Done
etude note kanban move "Sprint" a1b2c3d4 2 --at 0
```

### etude note kanban edit

<a id="note-kanban-edit"></a>

Change a card: its title, due day, labels, cover or page.

```
etude note kanban edit <board> <card> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `card` | The card: id, or its exact title. |

| Flag | Type | Description |
| --- | --- | --- |
| `--title <VALUE>` | string | New title. |
| `--no-labels` | boolean | Take every label off. |
| `--due <DAY>` | string | Due day: YYYY-MM-DD, today, tomorrow, or none to clear it. |
| `--label <NAME> (repeatable)` | string | A label by name (made if the board doesn't have it; name:colour picks its colour). Repeat for more. |
| `--cover <COLOUR>` | string | A colour across the top: grey, red, orange, gold, green, teal, blue, purple, pink, or none. |
| `--text <VALUE>` | string | The card's page as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` to-dos (they show as n/m on the card). `-` reads stdin. |
| `--md <MARKDOWN>` | string | The card's page as Markdown (headings, - [ ] to-dos, tables, pictures, [[links]]). `-` reads stdin. |
| `--doc <VALUE>` | string | The card's page as a document tree (ProseMirror JSON). `-` reads stdin. |
| `--old <TEXT>` | string | Find-and-replace in the card's page: the text to replace, as `note kanban card` shows it (with --new). |
| `--new <TEXT>` | string | What goes in place of --old (Markdown; empty removes it). |
| `--all` | boolean | With --old: every place it appears. |
| `--append <MARKDOWN>` | string | Add Markdown at the end of the card's page. `-` reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { card, board } (the board in short)

```sh
etude note kanban edit "Sprint" "Lab 2 · DNS" --due tomorrow --label Urgent
etude note kanban edit "Sprint" "Lab 2 · DNS" --old "- [ ] Q1–Q9" --new "- [x] Q1–Q9"
etude note kanban edit "Sprint" "Lab 2 · DNS" --append "- [ ] write-up"
```

### etude note kanban card

<a id="note-kanban-card"></a>

One card: its column, due day, labels, cover, and its page as Markdown.

```
etude note kanban card <board> <card>
```

*read-only*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `card` | The card: id, or its exact title. |

Output: { id, title, column, due, labels, cover, archived, markdown }

```sh
etude note kanban card "Sprint" "Lab 2 · DNS"
```

### etude note kanban archive

<a id="note-kanban-archive"></a>

Archive a card (it keeps its page, out of every column), or with --restore bring it back to the first column.

```
etude note kanban archive <board> <card> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `card` | The card: id, or its exact title. |

| Flag | Type | Description |
| --- | --- | --- |
| `--restore` | boolean | Bring an archived card back. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the board in short, as `note kanban` prints it

### etude note kanban column

<a id="note-kanban-column"></a>

Add a column (when no column has this name) or change one: rename it, colour it, give it a limit, make its cards count as done, move it, or remove it (its cards go to the archive).

```
etude note kanban column <board> <column> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `board` | The board: id (or its start), exact title, or path. |
| `column` | The column's name or id (a new name adds a column). |

| Flag | Type | Description |
| --- | --- | --- |
| `--rename <NAME>` | string | New name. |
| `--color <COLOUR>` | string | grey, red, orange, gold, green, teal, blue, purple or pink. |
| `--limit <N>` | number | How many cards it should hold at most (shown, not enforced); 0 for none. |
| `--done` | boolean | Its cards count as done. |
| `--not-done` | boolean | Its cards don't count as done. |
| `--at <N>` | number | Move it to this place (0 = first). |
| `--remove` | boolean | Remove the column; its cards go to the archive. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the board in short, as `note kanban` prints it

```sh
etude note kanban column "Sprint" Review --at 2 --color purple
etude note kanban column "Sprint" Doing --limit 3
etude note kanban column "Sprint" Done --done
```

### etude note db create

<a id="note-db-create"></a>

Create a database from a starter or a complete version 1 JSON document.

```
etude note db create <title> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `title` | New database title. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--parent <VALUE>` | string | Parent note or open folder. |
| `--icon <VALUE>` | string | Note icon. |
| `--template <blank\|tasks\|study\|reading\|habit>` | string | Starter schema and views. Defaults to blank. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db create "Projects" --template tasks
etude note db create "Library" --parent Reading --data -
```

### etude note db show

<a id="note-db-show"></a>

Read a complete database, including archived rows and their pages.

```
etude note db show <database>
```

*read-only*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

Output: DatabaseDoc version 1

```sh
etude note db show "Projects"
```

### etude note db schema

<a id="note-db-schema"></a>

Read the column definitions, saved views and row templates.

```
etude note db schema <database>
```

*read-only*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

Output: { properties, views, activeViewId, templates, locked, description, people?, subitems?, dependencies?, automations?, pageLayout?, deletedProperties? }

```sh
etude note db schema "Projects"
```

### etude note db row-show

<a id="note-db-row-show"></a>

Read one row, including its rich page.

```
etude note db row-show <database> <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

Output: { id, icon, cover, props, doc, archived, created, updated, order, uniqueId }

```sh
etude note db row-show "Projects" r1
```

### etude note db query

<a id="note-db-query"></a>

Search and evaluate rows, computed values, groups and calculations.

Pass view overrides as --data JSON. Use group, subgroup and calculations for per-group totals. Relation and rollup values use the current linked notes.

```
etude note db query <database> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--view <VALUE>` | string | Saved view id. Defaults to the active view. |
| `--all` | boolean | Ignore saved view filters and ordering. |
| `--search <VALUE>` | string | Find text in any property or the row page. |
| `--archived` | boolean | Only archived rows. |
| `--filter <VALUE>` | string | JSON rule {propertyId,operator,value} or nested group {op,rules}. |
| `--sorts <VALUE>` | string | JSON list of {propertyId,direction}. |

Output: { rows, values, errors, groups, calculations }

```sh
etude note db query Projects --view table --search draft
etude note db query Projects --filter '{"propertyId":"estimate","operator":">","value":3}'
```

### etude note db edit

<a id="note-db-edit"></a>

Change the description, activeViewId, locked, people, pageLayout, subitems, dependencies or automations setting.

```
etude note db edit <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db edit Projects --data '{"description":"This quarter"}'
```

### etude note db row-add

<a id="note-db-row-add"></a>

Add a row and its page. Use templateId in --data, null for blank.

```
etude note db row-add <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--props <VALUE>` | string | JSON cells by property id or name. |
| `--md <VALUE>` | string | Page as Markdown. A dash reads stdin. |
| `--title <VALUE>` | string | Row title. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db row-add Projects --title "First draft" --props '{"estimate":2}' --md "Check [[Outline]]"
```

### etude note db row-edit

<a id="note-db-row-edit"></a>

Change a row. Merge props by property name or id, set archived to archive or restore.

```
etude note db row-edit <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--props <VALUE>` | string | JSON cells by property id or name. |
| `--md <VALUE>` | string | Page as Markdown. A dash reads stdin. |
| `--title <VALUE>` | string | Row title. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db row-edit Projects r1 --props '{"estimate":4}'
```

### etude note db row-rm

<a id="note-db-row-rm"></a>

Permanently remove the row and page.

```
etude note db row-rm <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db row-rm Projects r1 --yes
```

### etude note db prop-add

<a id="note-db-prop-add"></a>

Add a property. Set options, formats, formulas and relation targets in --data.

```
etude note db prop-add <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--type <title\|text\|number\|select\|multi_select\|status\|checkbox\|date\|url\|email\|phone\|files\|relation\|rollup\|formula\|created_time\|last_edited_time\|unique_id\|person\|created_by\|last_edited_by\|button\|verification>` | string | Property type. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db prop-add Projects --name Budget --type number
```

### etude note db prop-edit

<a id="note-db-prop-edit"></a>

Rename or reconfigure a property.

```
etude note db prop-edit <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--type <title\|text\|number\|select\|multi_select\|status\|checkbox\|date\|url\|email\|phone\|files\|relation\|rollup\|formula\|created_time\|last_edited_time\|unique_id\|person\|created_by\|last_edited_by\|button\|verification>` | string | Property type. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db prop-edit Projects estimate --name Hours
```

### etude note db prop-rm

<a id="note-db-prop-rm"></a>

Remove a non-title property and move its definition to deletedProperties.

```
etude note db prop-rm <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db prop-rm Projects estimate --yes
```

### etude note db prop-restore

<a id="note-db-prop-restore"></a>

Restore a soft-deleted property from deletedProperties.

```
etude note db prop-restore <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db prop-restore Projects estimate
```

### etude note db prop-purge

<a id="note-db-prop-purge"></a>

Permanently remove a soft-deleted property from deletedProperties.

```
etude note db prop-purge <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db prop-purge Projects estimate --yes
```

### etude note db view-add

<a id="note-db-view-add"></a>

Add and activate a view.

```
etude note db view-add <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--layout <table\|board\|gallery\|list\|calendar\|timeline\|chart\|form\|feed>` | string | View layout. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db view-add Projects --name Schedule --layout calendar
```

### etude note db view-edit

<a id="note-db-view-edit"></a>

Change a view, including its filters, ordering, grouping or layout.

```
etude note db view-edit <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--layout <table\|board\|gallery\|list\|calendar\|timeline\|chart\|form\|feed>` | string | View layout. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db view-edit Projects table --data '{"calculations":{"estimate":"sum"}}'
```

### etude note db view-rm

<a id="note-db-view-rm"></a>

Remove one view, keeping its rows.

```
etude note db view-rm <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db view-rm Projects gallery --yes
```

### etude note db template-add

<a id="note-db-template-add"></a>

Save a reusable row page, optionally the default.

```
etude note db template-add <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--props <VALUE>` | string | JSON cells by property id or name. |
| `--md <VALUE>` | string | Page as Markdown. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db template-add Projects --name Review --data '{"isDefault":true}' --md "## Checklist"
```

### etude note db template-edit

<a id="note-db-template-edit"></a>

Edit a row template.

```
etude note db template-edit <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--props <VALUE>` | string | JSON cells by property id or name. |
| `--md <VALUE>` | string | Page as Markdown. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db template-edit Projects review --name Checklist
```

### etude note db template-rm

<a id="note-db-template-rm"></a>

Remove a template. Existing rows are unchanged.

```
etude note db template-rm <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db template-rm Projects review --yes
```

### etude note db automation-add

<a id="note-db-automation-add"></a>

Add a local automation rule.

```
etude note db automation-add <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db automation-add Projects --name "Auto-tag" --data '{"triggers":[{"type":"page_added"}],"actions":[{"type":"notify","message":"Added"}]}'
```

### etude note db automation-edit

<a id="note-db-automation-edit"></a>

Edit a local automation rule.

```
etude note db automation-edit <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--name <VALUE>` | string | Display name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db automation-edit Projects a1 --data '{"enabled":false}'
```

### etude note db automation-rm

<a id="note-db-automation-rm"></a>

Remove a local automation rule.

```
etude note db automation-rm <database> <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db automation-rm Projects a1 --yes
```

### etude note db import-csv

<a id="note-db-import-csv"></a>

Append CSV data, matching header names and inferring new properties.

```
etude note db import-csv <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--csv <VALUE>` | string | CSV text, or a dash for stdin. |
| `--csv-file <VALUE>` | string | CSV file to import. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db import-csv Projects --csv -
```

### etude note db import-json

<a id="note-db-import-json"></a>

Import a full-fidelity DatabaseDoc JSON (replace or merge), preserving views, templates, relations, subitems, dependencies, automations and row pages.

```
etude note db import-json <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--json <VALUE>` | string | DatabaseDoc JSON text, or a dash for stdin. |
| `--json-file <VALUE>` | string | JSON file to import. |
| `--mode <replace\|merge>` | string | replace (default) or merge. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db import-json Projects --json -
```

### etude note db button-run

<a id="note-db-button-run"></a>

Run a button property's configured actions on a row.

```
etude note db button-run <database> [id] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` (optional) | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--prop <VALUE>` | string | Button property id or name. |
| `--confirm` | boolean | Confirm a button that has a confirmation step. |
| `--actor <VALUE>` | string | Person id or name for @me and audit metadata. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { note, result }

```sh
etude note db button-run Projects r1 --prop action
```

### etude note db verify-row

<a id="note-db-verify-row"></a>

Mark a row verified or unverified on a verification property.

```
etude note db verify-row <database> <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |
| `id` | Row, property, view or template id from note db show. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--prop <VALUE>` | string | Verification property id. |
| `--state <verified\|unverified>` | string | Verification state. |
| `--days <N>` | number | Days until verification expires. |
| `--end <VALUE>` | string | Explicit ISO expiration date. |
| `--by <VALUE>` | string | Verifier person id or name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db verify-row Projects r1 --prop verified --state verified --days 90
```

### etude note db subitems-enable

<a id="note-db-subitems-enable"></a>

Enable sub-items (Parent item / Sub-item self-relations).

```
etude note db subitems-enable <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--parent <VALUE>` | string | Parent relation property name. |
| `--child <VALUE>` | string | Child relation property name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db subitems-enable Projects
```

### etude note db subitems-disable

<a id="note-db-subitems-disable"></a>

Disable sub-items while keeping existing links.

```
etude note db subitems-disable <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db subitems-disable Projects
```

### etude note db dependencies-enable

<a id="note-db-dependencies-enable"></a>

Enable dependencies (Blocking / Blocked by self-relations).

```
etude note db dependencies-enable <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--blocking <VALUE>` | string | Blocking relation property name. |
| `--blocked-by <VALUE>` | string | Blocked-by relation property name. |
| `--shift-mode <shift_overlapping\|shift_maintain_gap\|no_shift>` | string | Date auto-shift mode. |
| `--avoid-weekends` | boolean | Skip weekends when shifting dependent dates. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db dependencies-enable Projects --shift-mode shift_overlapping
```

### etude note db dependencies-disable

<a id="note-db-dependencies-disable"></a>

Disable dependencies while keeping existing links.

```
etude note db dependencies-disable <database> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--data <JSON>` | string | JSON object. A dash reads stdin. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the saved note, including database with properties, rows, views, templates and nextUniqueId

```sh
etude note db dependencies-disable Projects
```

### etude note db export

<a id="note-db-export"></a>

Export active rows as CSV or Markdown, or the entire database as JSON.

```
etude note db export <database> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `database` | Database note id, title, path or open folder file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--as <csv\|json\|md>` | string | Export format. Default `"csv"`. |
| `--view <VALUE>` | string | Export only rows and visible columns from this saved view id (CSV). |
| `-o, --output <VALUE>` | string | Write to a file instead of stdout. |

Output: CSV, Markdown or JSON text, or { file } with -o

```sh
etude note db export Projects -o projects.csv
etude note db export Projects --as md
etude note db export Projects --view table
```

## folder

Folders on this computer, open in the Notebook: read and changed where they are, nothing copied. Each file keeps its format: Markdown and text as text, a page as a .etude file.

### etude folder list

<a id="folder-list"></a>

The folders open in the Notebook.

```
etude folder list
```

*read-only*

Output: array of { id, name, path, trash, hidden, created, missing, elsewhere }

### etude folder open

<a id="folder-open"></a>

Open a folder on this computer in the Notebook. Its files stay where they are; Markdown opens in a live editor, .etude pages in the page editor, code and text in the file editor, PDFs and pictures as themselves.

```
etude folder open <path> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `path` | The folder's path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | What the Notebook calls it (default: the folder's own name). |
| `--trash <DIR>` | string | Where removed files go, inside the folder (default: .trash). |
| `--hidden` | boolean | Show names that start with a dot. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, path, trash, hidden, created, missing, elsewhere }

```sh
etude folder open ~/Notes
etude folder open ~/vault --name Vault --trash trash
```

### etude folder edit

<a id="folder-edit"></a>

Change what the Notebook calls an open folder, where its removed files go, or whether dot-names show.

```
etude folder edit <folder> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `folder` | The folder's name or id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | A new name in the Notebook (the folder on disk keeps its own). |
| `--trash <DIR>` | string | Where removed files go, inside the folder. |
| `--hidden <show\|hide>` | string | Show names that start with a dot: show or hide. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, path, trash, hidden, created, missing, elsewhere }

### etude folder close

<a id="folder-close"></a>

Take a folder out of the Notebook. The folder and everything in it stay on disk.

```
etude folder close <folder> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `folder` | The folder's name or id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, path, … } (the folder that was closed)

### etude folder ls

<a id="folder-ls"></a>

What's right inside a folder: folders first, then files by name.

```
etude folder ls [file]
```

*read-only*

| Argument | Description |
| --- | --- |
| `file` (optional) | A folder: "Folder name/path/inside", its path on disk, or its fs: id. Without it, the open folders. |

Output: array of { id, kind, type, name, path, size, updated, children? }

```sh
etude folder ls
etude folder ls Notes/Journal
```

### etude folder read

<a id="folder-read"></a>

A file's text exactly as it is on disk, after a line with its place, id and last change. A page (.etude) reads as Markdown, the way `note read` shows one.

```
etude folder read <file> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--lines` | boolean | With line numbers. |

Output: text

```sh
etude folder read Notes/Journal/Monday.md
```

### etude folder write

<a id="folder-write"></a>

Replace a file's text on disk. Line ends and a byte-order mark stay as the file had them. A page (.etude) takes its body as Markdown (--md), which drops what Markdown can't say (columns, portals): for a small change use `folder patch`.

```
etude folder write <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--content <TEXT>` | string | The text. `-` reads stdin. |
| `--content-file <PATH>` | string | Read the text from this file. |
| `--md <MARKDOWN>` | string | A page's body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts. `-` reads stdin. |
| `--md-file <PATH>` | string | Read the page's Markdown body from a file. |
| `--base <STAMP>` | string | The `updated` you read: the write is refused if the file changed on disk since. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, path, updated, bytes }

### etude folder patch

<a id="folder-patch"></a>

Find-and-replace in a file's text on disk, or in a page's (.etude) Markdown, touching only the blocks it changes. The text to find must be there exactly once unless --all.

```
etude folder patch <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--old <TEXT>` | string | The text to find, exactly as it is in the file. |
| `--new <TEXT>` | string | What replaces it. |
| `--all` | boolean | Replace every place it appears. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, path, replaced, lines, updated } (a page: blocks, the top-level blocks rewritten, instead of lines)

### etude folder new

<a id="folder-new"></a>

A new page, canvas, kanban board, database, web file, file or folder inside a folder on this computer. A name with an extension (notes.md, main.py) makes that file; a name without one makes an Etude page (Name.etude). --kind canvas, kanban or database makes that kind of .etude file, --kind web an .html file.

```
etude folder new <file> [name] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | The folder it goes in: "Folder name/path/inside", its path on disk, or its fs: id. |
| `name` (optional) | Its name. Without one: Untitled.etude, or New folder. |

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <page\|canvas\|kanban\|database\|web\|file\|folder>` | string | page, canvas, kanban or database (each a .etude file), web (an .html file), file (any name) or folder. Left out: by the name, as above. |
| `--content <TEXT>` | string | A file's text. `-` reads stdin. |
| `--content-file <PATH>` | string | Read a file's text from this file. |
| `--md <MARKDOWN>` | string | A page's body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts. `-` reads stdin. |
| `--md-file <PATH>` | string | Read the page's Markdown body from a file. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, kind, type, name, path, size, updated }

```sh
etude folder new Notes/Journal "Tuesday"
etude folder new Notes/Journal Tuesday.md --content "# Tuesday"
etude folder new Notes "Reading list" --md "- [ ] Chapter 1"
etude folder new Notes Drafts --kind folder
```

### etude folder rename

<a id="folder-rename"></a>

Give a file or folder a new name where it is. A Markdown file or a page keeps its extension when the new name leaves it out.

```
etude folder rename <file> <name> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |
| `name` | The new name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, kind, type, name, path, size, updated }

### etude folder move

<a id="folder-move"></a>

Move a file or folder into another folder on this computer, keeping its name. With --index it goes at that place among what's there, which also works in the folder it's already in: that puts a folder's files in an order of your own (a disk has none, so Etude keeps it for this computer; `folder sort` goes back to names).

```
etude folder move <file> <to> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |
| `to` | The folder it goes into (same ways to name it). |

| Flag | Type | Description |
| --- | --- | --- |
| `--index <N>` | number | Its place among what's in the folder, 0 first. Left out: where its name puts it, or the end in a folder with an order of its own. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, kind, type, name, path, size, updated }

```sh
etude folder move Notes/draft.md Notes/Archive
etude folder move Notes/Journal Notes --index 0
```

### etude folder sort

<a id="folder-sort"></a>

Put what's in a folder back in the order of its names (folders first), dropping the order it was given by hand.

```
etude folder sort <file>
```

*writes*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |

Output: { id, name, arranged }

```sh
etude folder sort Notes/Journal
```

### etude folder trash

<a id="folder-trash"></a>

Move a file or folder to its folder's trash (.trash unless changed). Nothing is deleted.

```
etude folder trash <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | A file or folder: "Folder name/path/inside", its path on disk, or its fs: id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ids, archived, trashed } (trashed: where it went, inside the open folder)

### etude folder restore

<a id="folder-restore"></a>

Put something back from a folder's trash where it was.

```
etude folder restore <file> <trashed> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | Where it goes back to: "Folder name/path/inside". |
| `trashed` | Where it is now, as `folder trash` printed it (.trash/name). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, kind, type, name, path, size, updated }

### etude folder search

<a id="folder-search"></a>

Files in the open folders by name, then Markdown and text files by the words in them.

```
etude folder search <query> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query` | Words in the name, or text in the file. |

| Flag | Type | Description |
| --- | --- | --- |
| `--limit <N>` | number | At most this many (default 20). Default `20`. |

Output: array of { id, kind, type, name, path, size, updated, folder, snippet }

### etude folder where

<a id="folder-where"></a>

The id the Notebook uses for a path on disk (for `etude view open`), or null when no open folder holds it.

```
etude folder where <path>
```

*read-only*

| Argument | Description |
| --- | --- |
| `path` | A path on this computer. |

Output: { id } (null when the path isn't in an open folder)

### etude folder take

<a id="folder-take"></a>

Move a note of the collection, with what's under it, into a folder on this computer as files: a page, a canvas, a kanban board and a database each become Name.etude, a web file Name.html, a file note the file it names, a PDF note its PDF, a folder a directory (a note with notes under it gets a directory of its name and sits inside; a folder goes into a directory of its name that's already there). Every file is read back before anything changes in the collection; then links to what moved follow it, and the notes that moved are archived (they come back from the Archive).

```
etude folder take <note> <file> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `note` | The note: its id, title or path in the Notebook. |
| `file` | The folder it goes into: "Folder name/path/inside", a path on disk inside an open folder, or an fs: id. Made when it isn't there. |

| Flag | Type | Description |
| --- | --- | --- |
| `--keep` | boolean | Copy only: the notes stay in the collection as they are. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { from, to, moved: [{ id, kind, title, path, file }], links, relinked: { files, notes }, archived }

```sh
etude folder take "Journal" Notes/Journal --dry-run
etude folder take "Journal" Notes --yes
etude folder take "Reading list" ~/Notes --keep --yes
```

### etude folder bring

<a id="folder-bring"></a>

Move files of a folder on this computer into the collection as notes, the other way of `folder take`: a .etude file becomes the page, canvas or board it holds, a Markdown or text file a file note, an .html file a web file, a PDF a PDF note, a directory a folder note with what's in it. Images, sound, video and other binary files have no note kind: a move that holds one is refused before anything changes. The notes are made and read back first; then links to the files follow them and the files go to their folder's trash.

```
etude folder bring <file...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file...` | The file or directory: "Folder name/path/inside" or an fs: id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--into <VALUE>` | string | The note it goes under (id, title or path in the Notebook). Left out: the top level. |
| `--index <N>` | number | Its place among the notes there (left out: the end). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to, moved: [{ file, id, kind, title, path }], links, relinked: { files, notes }, trashed: [{ file, trashed }] }

```sh
etude folder bring "Notes/Plan.etude" --into "Courses"
etude folder bring "Notes/Plan.etude" --dry-run
```

### etude folder sync list

<a id="folder-sync-list"></a>

The folders Sync carries to your other devices: the ones with a place on this computer (`here`), and the ones other devices carry that aren't on this computer yet (`elsewhere`).

```
etude folder sync list
```

*read-only*

Output: { configured, here: [{ syncId, name, id, path, isHome, files, bytes, missing, paused, last }], elsewhere: [{ syncId, name, files, bytes, home }] }

```sh
etude folder sync list
```

### etude folder sync on

<a id="folder-sync-on"></a>

Start carrying a folder of this computer to your other devices through Sync. Every file in it travels as it is (not dot-names, the trash, or files over 100 MB). This computer becomes the folder's home: when one file changes in two places, its version keeps the name. --dry-run says how much would travel.

```
etude folder sync on <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | The folder: "Folder name/path/inside", its path on disk, or its fs: id. An open folder itself, or one inside it. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <NAME>` | string | What the other devices call it. Left out: the folder's own name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { syncId, name, id, path, isHome } (--dry-run: { dryRun, id, path, files, bytes, tooBig })

```sh
etude folder sync on Notes --dry-run
etude folder sync on Notes/Journal
etude sync now
```

### etude folder sync link

<a id="folder-sync-link"></a>

Give a folder another device carries a place on this computer. The directory is made when it isn't there and opened in the Notebook; the files come on the sync that follows. Files already in it stay: one that differs from the vault's is kept beside it as a (conflict …) copy.

```
etude folder sync link <folder> <dest>
```

*writes*

| Argument | Description |
| --- | --- |
| `folder` | The synced folder: its name or its syncId (etude folder sync list). |
| `dest` | Where it goes on this computer. |

Output: { syncId, name, id, path, isHome }

```sh
etude folder sync link Notes ~/Notes
etude sync now
```

### etude folder sync off

<a id="folder-sync-off"></a>

Stop carrying a folder on this computer. Its files stay on disk as they are, here and on the other devices. --everywhere ends it for every device and takes it out of the vault's list.

```
etude folder sync off <folder> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `folder` | The synced folder: its name, its syncId, or where it is on this computer. |

| Flag | Type | Description |
| --- | --- | --- |
| `--everywhere` | boolean | End it for every device, not only this computer. |

Output: { syncId, name, everywhere, path }

```sh
etude folder sync off Notes
etude folder sync off Notes --everywhere
```

### etude folder sync go

<a id="folder-sync-go"></a>

Let through the removals Sync is holding back for a folder (a lot of its files went missing here at once, so the other devices kept theirs). They go on the sync that follows.

```
etude folder sync go <folder>
```

*writes*

| Argument | Description |
| --- | --- |
| `folder` | The synced folder: its name, its syncId, or where it is on this computer. |

Output: { syncId, name, paused }

```sh
etude folder sync go Notes
etude sync now
```

## view

What the open app shows, and changing it like a person would: tabs, panes, groups, sidebar, Ask panel.

### etude view show

<a id="view-show"></a>

What the open app shows: the screen, its Notebook panes (numbered from 1) with their tabs, groups, pins and sizes, the sidebar visibility and workspace preset, Notes' pages and the Ask panel.

```
etude view show
```

*read-only*

Output: { live, at, route, sidebarHidden, workspaceMode, workspaceHome, shell: { sidebar, pages, panel, sidebarHidden, workspaceMode, workspaceHome }, panes: [{ n, focused, box, front, tabs: [{ id, kind, title, pinned?, icon?, group? }], groups: [{ id, name, color, collapsed, tabs }] }] }

```sh
etude view
etude view show
```

### etude view open

<a id="view-open"></a>

Open a note in the app (or, with no note, a New tab): in a pane of its own beside another (right, left, top, bottom), as a new tab, or in place of the front page. An open tab moves there.

```
etude view open [note] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `note` (optional) | Id (or its start), exact title, or path. Leave out for a New tab. |

| Flag | Type | Description |
| --- | --- | --- |
| `--where <tab\|replace\|right\|left\|top\|bottom>` | string | right, left, top or bottom: a pane of its own on that side; tab: a new tab; replace: in place of the page in front. Default `"tab"`. |
| `--beside <PANE>` | string | The pane it goes beside or into: its number (as `view show` counts), a tab open there, or chat for the pane with an Ask chat. The focused pane by default. |
| `--before <TAB>` | string | As a tab: the tab it goes in front of, or end for the end of the strip. Next to the page in front when left out. |

Output: { done, view } with what the app shows after

```sh
etude view open
etude view open --before end
etude view open "Week 3" --before "Week 1"
etude view open "Cleópatra VII" --where right
etude view open "Week 3" --where bottom --beside 2
etude view open lecture.pdf --where right --beside chat
```

### etude view close

<a id="view-close"></a>

Close a tab in the app, or with --pane every tab in that pane.

```
etude view close [tab] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` (optional) | A tab: a note (id or its start, title, path), or a chat:… / new:… tab as `view show` lists it. |

| Flag | Type | Description |
| --- | --- | --- |
| `--pane <N>` | string | Close this whole pane instead (its number, or chat). |

Output: { done, view }

```sh
etude view close "Cleópatra VII"
etude view close --pane 2
```

### etude view close-others

<a id="view-close-others"></a>

Close every other tab in that tab's pane. Pinned tabs stay, like in a browser.

```
etude view close-others <tab>
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` | A tab: a note (id or its start, title, path), or a chat:… / new:… tab as `view show` lists it. |

Output: { done, view }

```sh
etude view close-others "Week 3"
```

### etude view focus

<a id="view-focus"></a>

Bring a tab to the front in its pane, or focus a pane.

```
etude view focus <tab>
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` | An open tab, a pane number, or chat. |

Output: { done, view }

```sh
etude view focus "Week 3"
etude view focus 2
```

### etude view pin

<a id="view-pin"></a>

Pin a tab (small, at the start of its strip, kept by Close other tabs), or unpin it with --off.

```
etude view pin <tab> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` | A tab: a note (id or its start, title, path), or a chat:… / new:… tab as `view show` lists it. |

| Flag | Type | Description |
| --- | --- | --- |
| `--off` | boolean | Unpin it. |

Output: { done, view }

```sh
etude view pin "Scratchpad"
etude view pin "Scratchpad" --off
```

### etude view icon

<a id="view-icon"></a>

A pinned tab's own icon (an emoji, or a page icon like emoji:🧪, art:…, media:…), or the page's own again with --clear.

```
etude view icon <tab> [icon] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` | A tab: a note (id or its start, title, path), or a chat:… / new:… tab as `view show` lists it. |
| `icon` (optional) | The icon. An emoji alone is taken as emoji:… |

| Flag | Type | Description |
| --- | --- | --- |
| `--clear` | boolean | Go back to the page's own icon. |

Output: { done, view }

```sh
etude view icon "Scratchpad" 🧰
etude view icon "Scratchpad" --clear
```

### etude view move

<a id="view-move"></a>

Move a tab: into a pane's tabs (before another tab, or at the end), with --side to that side of a pane as a pane of its own, or an Ask chat with --to panel back to the side panel.

```
etude view move <tab> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `tab` | A tab: a note (id or its start, title, path), or a chat:… / new:… tab as `view show` lists it. |

| Flag | Type | Description |
| --- | --- | --- |
| `--to <PANE>` | string | The pane: its number, a tab open there, chat, or panel (an Ask chat back to the side panel). Its own pane by default (to reorder). |
| `--before <TAB>` | string | The tab it goes in front of. At the end when left out. |
| `--side <right\|left\|top\|bottom>` | string | A pane of its own on that side of --to. |

Output: { done, view }

```sh
etude view move "Week 3" --to 2
etude view move "Week 3" --before "Week 1"
etude view move "Week 3" --to chat --side bottom
```

### etude view group

<a id="view-group"></a>

Put tabs in a tab group: a new one (with --name and --color), or an existing one with --into. The tabs must be in one pane.

```
etude view group <tabs...> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `tabs...` | The tabs. |

| Flag | Type | Description |
| --- | --- | --- |
| `--into <GROUP>` | string | An existing group (id or name). |
| `--name <VALUE>` | string | A new group's name. |
| `--color <VALUE>` | string | A new group's colour: gray, blue, red, yellow, green, pink, purple, orange, or #rrggbb. |

Output: { done, view } (the new group's id is in view.panes[].groups)

```sh
etude view group "Week 1" "Week 2" --name "Graphics" --color blue
etude view group "Week 3" --into "Graphics"
```

### etude view group-edit

<a id="view-group-edit"></a>

Rename, recolour, fold or unfold a tab group.

```
etude view group-edit <group> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `group` | The group: its id or its name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Its new name (empty for none). |
| `--color <VALUE>` | string | Its colour: gray, blue, red, yellow, green, pink, purple, orange, or #rrggbb. |
| `--fold` | boolean | Fold it into its label. |
| `--unfold` | boolean | Show its tabs again. |

Output: { done, view }

```sh
etude view group-edit "Graphics" --color red
etude view group-edit "Graphics" --fold
etude view group-edit g1 --name "Midterm"
```

### etude view ungroup

<a id="view-ungroup"></a>

Dissolve a tab group (its tabs stay open), or with --tab take one tab out of its group.

```
etude view ungroup [group] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `group` (optional) | The group: its id or its name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--tab <TAB>` | string | Take just this tab out of its group. |

Output: { done, view }

```sh
etude view ungroup "Graphics"
etude view ungroup --tab "Week 3"
```

### etude view group-close

<a id="view-group-close"></a>

Close a tab group and every tab in it.

```
etude view group-close <group>
```

*writes*

| Argument | Description |
| --- | --- |
| `group` | The group: its id or its name. |

Output: { done, view }

```sh
etude view group-close "Graphics"
```

### etude view group-move

<a id="view-group-move"></a>

Move a whole tab group: along its strip (before a tab) or into another pane's tabs.

```
etude view group-move <group> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `group` | The group: its id or its name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--to <PANE>` | string | The pane: its number, a tab open there, or chat. Its own pane by default. |
| `--before <TAB>` | string | The tab it goes in front of. At the end when left out. |

Output: { done, view }

```sh
etude view group-move "Graphics" --to 2
etude view group-move "Graphics" --before "Week 1"
```

### etude view resize

<a id="view-resize"></a>

How much of its split a pane takes: 0.5 is half, 0.7 makes it bigger than the pane beside it.

```
etude view resize <pane> <size>
```

*writes*

| Argument | Description |
| --- | --- |
| `pane` | A pane number, a tab open there, or chat. |
| `size` | Its share, 0.05 to 0.95 (or a percentage like 70%). |

Output: { done, view }

```sh
etude view resize 2 0.3
etude view resize chat 40%
```

### etude view zoom

<a id="view-zoom"></a>

A pane's own zoom, like Ctrl/⌘ + and − in it: a step in or out, reset to 100%, or a size like 125%. The rest of the window stays as it is.

```
etude view zoom <pane> <zoom>
```

*writes*

| Argument | Description |
| --- | --- |
| `pane` | A pane number, a tab open there, or chat. |
| `zoom` | in, out, reset, or a size: 1.25 or 125% (50% to 300%). |

Output: { done, view }

```sh
etude view zoom 2 in
etude view zoom 1 150%
etude view zoom chat reset
```

### etude view sidebar

<a id="view-sidebar"></a>

The app's sidebar: open wide, folded to its icons (rail), or hidden (none).

```
etude view sidebar <mode>
```

*writes*

| Argument | Description |
| --- | --- |
| `mode` | open, rail or none. |

Output: { done, view }

```sh
etude view sidebar rail
etude view sidebar none
etude view sidebar open
```

### etude view pages

<a id="view-pages"></a>

Show or hide Notes' page tree under the Notes row in the sidebar.

```
etude view pages <state>
```

*writes*

| Argument | Description |
| --- | --- |
| `state` | show or hide. |

Output: { done, view }

```sh
etude view pages hide
etude view pages show
```

### etude view panel

<a id="view-panel"></a>

Open or close the Ask side panel.

```
etude view panel <state>
```

*writes*

| Argument | Description |
| --- | --- |
| `state` | open or close. |

Output: { done, view }

```sh
etude view panel close
etude view panel open
```

### etude view sidebar-items

<a id="view-sidebar-items"></a>

Inspect or change which desktop sidebar items are visible on the open window (at least one item always stays visible).

```
etude view sidebar-items [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--show <ROUTE> (repeatable)` | string | Show this sidebar route or screen name (repeatable; e.g. /start, /agents, calendar, notes). |
| `--hide <ROUTE> (repeatable)` | string | Hide this sidebar route or screen name (repeatable; e.g. /start, /market, agenda). |
| `--only <ROUTES>` | string | Comma-separated sidebar routes or names to keep visible; hides all others. |
| `--compact-navigation <on\|off>` | string | Opt into compact navigation or return to the classic shell. Use alone. |
| `--show-all <on\|off>` | string | Temporarily show every sidebar tool or restore previous visibility. Editing the expanded layout keeps it. Use alone. |
| `--reset` | boolean | Show all 6 sidebar items and reset workspace mode to study. |

Output: { visible, hidden, mode, home, compactNavigation?, showAllTools? } (plus { done, note? } when updated)

```sh
etude view sidebar-items
etude view sidebar-items --hide=/market --hide=/agenda
etude view sidebar-items --show=/agenda --hide=/market
etude view sidebar-items --only=/agents,/notes
etude view sidebar-items --compact-navigation=on
etude view sidebar-items --show-all=on
etude view sidebar-items --show-all=off
etude view sidebar-items --reset
```

### etude view workspace

<a id="view-workspace"></a>

Show the current workspace focus preset, or switch to study, agents (Etudex), calendar, flashcards, or notes.

```
etude view workspace [preset] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `preset` (optional) | Workspace preset: study, agents (Etudex), calendar, flashcards, or notes. Leave out to inspect the current workspace. |

| Flag | Type | Description |
| --- | --- | --- |
| `--go` | boolean | Also navigate the open window to that preset's default home route. |

Output: { mode, home, visible, hidden } (plus { done, note? } when updated)

```sh
etude view workspace
etude view workspace agents
etude view workspace calendar --go
etude view workspace study
```

### etude view home

<a id="view-home"></a>

Inspect or set the default startup home route (home/start -> /start, decks/library -> /, notes -> /notes, etudex/agents -> /agents, agenda/calendar -> /agenda).

```
etude view home [route] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `route` (optional) | Startup home: home (/start), decks/library (/), notes (/notes), etudex/agents (/agents), or agenda (/agenda). Leave out to inspect the current startup home. |

| Flag | Type | Description |
| --- | --- | --- |
| `--go` | boolean | Also navigate the open window to that home route right now. |

Output: { home, mode, visible, hidden } (plus { done, note? } when updated)

```sh
etude view home
etude view home start
etude view home library --go
etude view home notes
etude view home agenda
```

### etude view go

<a id="view-go"></a>

Go to another screen of the app: home (/start), decks/library (/), notes, etudex (/agents), calendar, agenda, study (with ?deck=…), browse, stats, types, market, settings, or any path.

```
etude view go <route>
```

*writes*

| Argument | Description |
| --- | --- |
| `route` | A screen name (home, start, library, notes, etudex, …) or a path like /study?deck=Networking. |

Output: { done, view }

```sh
etude view go home
etude view go start
etude view go library
etude view go stats
etude view go agents
etude view go calendar
etude view go notes
etude view go "/browse?q=tag:week3"
```

## terminal

Manage shell sessions on the local Etude server.

### etude terminal list

<a id="terminal-list"></a>

List local terminals, including exited tabs.

```
etude terminal list [flags]
```

*read-only · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--port <N>` | number | Loopback server port. Defaults to $ETUDE_PORT or 4610. |

Output: { sessions: [{ id, title, cwd, shell, cols, rows, alive, created, code? }] }

```sh
etude terminal list
```

### etude terminal new

<a id="terminal-new"></a>

Start a shell on the local Etude server. Open Terminal in Etudex to use it.

For a server started with a token, set ETUDE_TOKEN. Only the user can manage terminals.

```
etude terminal new [flags]
```

*writes · `--dry-run` · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--port <N>` | number | Loopback server port. Defaults to $ETUDE_PORT or 4610. |
| `--cwd <VALUE>` | string | Absolute working directory. Defaults to your home directory. |
| `--title <VALUE>` | string | Tab title. |
| `--cols <N>` | number | Columns, 10 to 500. |
| `--rows <N>` | number | Rows, 4 to 200. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { session } or { dryRun, cwd, shell, title, cols, rows }

```sh
etude terminal new --title Build --cols 100 --rows 30
```

### etude terminal close

<a id="terminal-close"></a>

Stop a shell and remove its tab and scrollback.

```
etude terminal close <id> [flags]
```

*writes · `--dry-run` · needs `--yes` · no database*

| Argument | Description |
| --- | --- |
| `id` | Session ID from terminal list. |

| Flag | Type | Description |
| --- | --- | --- |
| `--port <N>` | number | Loopback server port. Defaults to $ETUDE_PORT or 4610. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { ok: true } or { dryRun, session }

```sh
etude terminal close <id> --dry-run
etude terminal close <id> --yes
```

## type

Card types: fields, template (HTML/CSS/JS), prepare script and grader.

### etude type list

<a id="type-list"></a>

Card types with their grader, item count and whether they are shipped, edited or custom.

```
etude type list
```

*read-only*

Output: array of { id, name, description, builtin, shipped, edited, updated, items, archived, grader, folder, assetFiles, faces, scheduler, showVerdict }

### etude type decks

<a id="type-decks"></a>

Where a type is used: each deck holding its items (archived ones left out), with item and card counts, most cards first.

```
etude type decks <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Type id. |

Output: array of { deck, items, cards }

```sh
etude type decks country-map
```

### etude type show

<a id="type-show"></a>

A type's full definition: fields (with kinds, private flags, defaults), template, prepare and grader code, plus its asset files (name, size, hash).

```
etude type show <id> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Type id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--fields-only` | boolean | Only the field list (what an item of this type takes). |

Output: the definition plus assetFiles: [{ name, size, hash }] (never the bytes; `type export` writes those)

```sh
etude type show numeric --fields-only
```

### etude type export

<a id="type-export"></a>

Write a type as editable files (type.json, template.html, style.css, card.js, prepare.js, grade.js, assets/), or print it as JSON (assets as base64).

```
etude type export <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Type id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <DIR>` | string | Directory to write. Default: ./<id>. |
| `--json` | boolean | Print the definition as one JSON object instead of writing files. |

Output: { written: dir, files } or the definition with --json

```sh
etude type export numeric -o my-numeric
etude type export numeric --json > numeric.json
```

### etude type import

<a id="type-import"></a>

Create or update a type from a directory, a JSON file, or JSON on stdin (`-`). Saving an edited built-in makes it yours.

The type is validated first (fields, grader, script syntax, assets). Items of the type get cards for any new faces. Unchanged definitions are a no-op. A directory's `assets/` folder (or a JSON `assets` object) replaces the type's asset files; a source without assets keeps the stored ones.

```
etude type import <source> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `source` | Type directory, type.json / JSON file, or `-`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <VALUE>` | string | Save under this id instead of the one in the source. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { result: created|updated|unchanged, type: { id, name, fields, grader }, assets: { files, bytes, created, updated, unchanged, removed } | null, leftover: { cards, reviews } | null }

```sh
etude type import ./vocab
etude type import vocab.json --dry-run
etude type export basic --json | jq '.id="basic2"' | etude type import -
```

### etude type validate

<a id="type-validate"></a>

Check a type definition without saving it. Exits 4 when it has problems.

```
etude type validate <source>
```

*read-only*

| Argument | Description |
| --- | --- |
| `source` | Type directory, JSON file, `-`, or a stored type id. |

Output: { id, ok, errors }

### etude type preview

<a id="type-preview"></a>

Run a type on sample fields and show what the card gets (view) and what grading uses (key).

Works on stored types or, with --from, on an unsaved directory. Placeholder values fill fields you don't give. Nothing is stored.

```
etude type preview [id] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` (optional) | Type id (ignored with --from). |

| Flag | Type | Description |
| --- | --- | --- |
| `--fields <JSON>` | string | Sample fields as JSON (`-` reads stdin). |
| `--fields-file <PATH>` | string | Read sample fields from a file. |
| `--item <VALUE>` | string | Use an existing item's fields as the sample. |
| `--seed <N>` | number | Seed for prepare scripts and generators. Default `1`. |
| `--face <VALUE>` | string | Face to render (types with several faces). |
| `--from <DIR\|FILE>` | string | Use an unsaved type from a directory or JSON file instead of the stored one. |

Output: { errors, view, key, seed }

```sh
etude type preview numeric --fields '{"prompt":"2+2?","answer":4}'
etude type preview --from ./unit-circle --item showcase.unit-circle.mixed
```

### etude type test-grade

<a id="type-test-grade"></a>

Run a type's grader on an answer without saving anything.

Script and hybrid graders run locally on sample fields (or --item's fields). Use --ai with --item to test a hybrid grader's AI fallback, including asking for another try. AI graders always need --item. Provider calls store no attempt and save no hint. Answers are JSON when they parse (`["1.2"]`, `{"l0":"r0"}`), text otherwise.

```
etude type test-grade [id] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` (optional) | Type id (ignored with --from). |

| Flag | Type | Description |
| --- | --- | --- |
| `--fields <JSON>` | string | Sample fields as JSON (`-` reads stdin). |
| `--fields-file <PATH>` | string | Read sample fields from a file. |
| `--item <VALUE>` | string | Use an existing item's fields as the sample. |
| `--seed <N>` | number | Seed for prepare scripts and generators. Default `1`. |
| `--face <VALUE>` | string | Face to render (types with several faces). |
| `--from <DIR\|FILE>` | string | Use an unsaved type from a directory or JSON file instead of the stored one. |
| `--ai` | boolean | Allow a hybrid grader's AI fallback. Requires --item and a stored type (no --from). |
| `--answer <VALUE>` | string | The answer (`-` reads stdin). |
| `--answer-file <PATH>` | string | Read the answer from a file. |

Output: { grade: { score, verdict, details, feedback }, key }

```sh
etude type test-grade typed --fields '{"prompt":"Capital of France?","answers":["Paris"]}' --answer paris
etude type test-grade --item showcase.math.factor --answer "(x-2)(x-3)"
```

### etude type reset

<a id="type-reset"></a>

Restore an edited built-in type to the shipped version.

```
etude type reset <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Built-in type id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude type reset numeric --yes
```

### etude type delete

<a id="type-delete"></a>

Delete a custom type. Items using it (archived ones count) stop it, unless --items deletes them too.

With --items, every item of the type goes with it, archived ones included, with their cards and review history. Preview with --dry-run.

```
etude type delete <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Type id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--items` | boolean | Also delete the items using the type, with their cards and history. |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted, items, cards, reviews }

```sh
etude type delete my-old-type --yes
etude type delete anki-basic-2 --items --dry-run
```

### etude type prefs

<a id="type-prefs"></a>

Show, set or reset what a type's cards saved for themselves (`etude.setPref`).

Card preferences are a few small settings a card type keeps for all its cards, such as a game's chosen character or a sound switch. They live in the collection's settings and sync with it. A value is read as JSON when it parses (`sound=false`, `level=3`) and as text otherwise (`hero=elder`); `key=` with nothing after it removes the key.

```
etude type prefs <id> [pairs...] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Type id. |
| `pairs...` (optional) | key=value preferences to set. |

| Flag | Type | Description |
| --- | --- | --- |
| `--reset` | boolean | Forget every preference of the type. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { type, prefs }

```sh
etude type prefs hanzi-pixel
etude type prefs hanzi-pixel hero=4-stern-elder sound=false
etude type prefs hanzi-pixel --reset
```

### etude type move

<a id="type-move"></a>

Put a type in a folder of the Types page (created if needed); `--root` takes it out of every folder.

Folders only organize the Types page. Moving never changes the type's definition, so a built-in stays unedited.

```
etude type move <id> [folder] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Type id. |
| `folder` (optional) | Folder path, `::` between levels (e.g. `Networks::DNS`). |

| Flag | Type | Description |
| --- | --- | --- |
| `--root` | boolean | Take the type out of every folder. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, folder }

```sh
etude type move dns-trace Networks::DNS
etude type move dns-trace --root
```

### etude type folder list

<a id="type-folder-list"></a>

Folders of the Types page with the types directly inside each one.

```
etude type folder list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--tree` | boolean | Also list types that aren't in any folder, under the folder "". |

Output: array of { folder, depth, types: [ids] }

### etude type folder create

<a id="type-folder-create"></a>

Create a folder (and its parents) in the Types page.

```
etude type folder create <path> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `path` | Folder path, `::` between levels. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { path }

```sh
etude type folder create Networks::DNS
```

### etude type folder rename

<a id="type-folder-rename"></a>

Rename or move a folder with every folder and type inside it.

```
etude type folder rename <from> <to> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `from` | Current folder path. |
| `to` | New folder path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to, folders, types }

```sh
etude type folder rename Networks Courses::Networks
```

### etude type folder delete

<a id="type-folder-delete"></a>

Delete a folder and the folders inside it. Types are kept and move up to the parent folder.

```
etude type folder delete <path> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `path` | Folder path. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted, folders, moved: [type ids] }

```sh
etude type folder delete Networks::Old --yes
```

### etude type copy

<a id="type-copy"></a>

Copy a type (built-in or custom) under a new id, as a starting point.

```
etude type copy <id> <new-id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Type to copy. |
| `new-id` | Id for the copy. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Display name for the copy. |
| `--dry-run` | boolean | Show what would change without writing anything. |

```sh
etude type copy numeric numeric-units --name "Numeric with units"
```

### etude type new

<a id="type-new"></a>

Scaffold a minimal working type directory to edit and then `etude type import`.

```
etude type new <id> [flags]
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `id` | New type id (lowercase slug). |

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <DIR>` | string | Directory to create. Default: ./<id>. |
| `--name <VALUE>` | string | Display name. |
| `--grader <script\|self\|ai>` | string | Starting grader. Default `"script"`. |
| `--force` | boolean | Write into a non-empty directory. |

Output: { written: dir, files, next }

```sh
etude type new vocab -o types/vocab && $EDITOR types/vocab/template.html && etude type import types/vocab
```

### etude type frame

<a id="type-frame"></a>

The HTML document a card of this type renders in (what the app loads into its sandboxed iframe).

Runtime and KaTeX assets load from --base, so open the file while `etude serve` runs. Useful to debug a template outside the app.

```
etude type frame [id] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` (optional) | Type id (ignored with --from). |

| Flag | Type | Description |
| --- | --- | --- |
| `--from <DIR\|FILE>` | string | Use an unsaved type from a directory or JSON file. |
| `--base <VALUE>` | string | Server URL the frame loads its runtime from. Default `"http://127.0.0.1:4610/"`. |
| `-o, --out <FILE>` | string | Write the HTML to a file instead of stdout. |

Output: the HTML, or { written } with --out

```sh
etude type frame numeric -o numeric.html
```

## scheduler

Schedulers: who decides when a card comes back (FSRS, a drill, Leitner boxes, or your own script).

### etude scheduler list

<a id="scheduler-list"></a>

Every scheduler: FSRS (built in) and the script ones, with whether they ask for ratings, their options and how many decks use them.

```
etude scheduler list
```

*read-only*

Output: array of { id, name, description, ratings, options, builtin, shipped, edited, script, updated, decks }

### etude scheduler show

<a id="scheduler-show"></a>

A script scheduler's definition, including its schedule.js.

```
etude scheduler show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Scheduler id. |

```sh
etude scheduler show drill
```

### etude scheduler export

<a id="scheduler-export"></a>

Write a script scheduler as editable files (scheduler.json + schedule.js), or print it as JSON.

```
etude scheduler export <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Scheduler id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <DIR>` | string | Directory to write. Default: ./<id>. |
| `--json` | boolean | Print the definition as one JSON object instead of writing files. |

Output: { written: dir, files } or the definition with --json

```sh
etude scheduler export drill -o my-drill
etude scheduler export leitner --json
```

### etude scheduler import

<a id="scheduler-import"></a>

Create or update a scheduler from a directory (scheduler.json + schedule.js), a JSON file, or `-`.

schedule.js is the body of `function (card, attempt, options, ctx)` and returns `{ due, state }`. `card.state` is what it returned last time; `attempt` has the rating (when the scheduler asks for ratings), the grader's score and its `details`; `ctx.day[n]` is the start of the study day n days from today. See docs/schedulers.md.

```
etude scheduler import <source> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `source` | Directory, JSON file, or `-`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <VALUE>` | string | Save under this id instead of the one in the source. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { result: created|updated|unchanged, scheduler: { id, name, ratings } }

```sh
etude scheduler import ./every-monday
etude scheduler export drill --json | jq '.id="drill2"' | etude scheduler import -
```

### etude scheduler validate

<a id="scheduler-validate"></a>

Check a scheduler definition without saving it. Exits 4 when it has problems.

```
etude scheduler validate <source>
```

*read-only*

| Argument | Description |
| --- | --- |
| `source` | Directory, JSON file, or `-`. |

Output: { id, ok, errors }

### etude scheduler reset

<a id="scheduler-reset"></a>

Restore an edited built-in scheduler to the shipped version.

```
etude scheduler reset <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Built-in scheduler id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude scheduler reset drill --yes
```

### etude scheduler delete

<a id="scheduler-delete"></a>

Delete a custom scheduler no deck or preset uses.

```
etude scheduler delete <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Scheduler id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude scheduler delete every-monday --yes
```

## study

Studying: the queue, presenting a card, submitting answers, ratings, undo.

### etude study counts

<a id="study-counts"></a>

Today's queue for a scope: new, learning, review, done today, next due.

```
etude study counts [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--card-ids <ID,ID,...>` | string | Only these comma-separated card ids from the eligible queue, after daily limits (at most 1000). |
| `--ahead` | boolean | Study ahead: nothing has to be due. Every card in the scope, soonest due first, no daily limits; ratings are real reviews. |
| `--warmup` | boolean | Review-only warm-up queue ordered by highest FSRS retrievability first (skips new cards). |
| `--no-new` | boolean | Skip new cards and return only learning and review cards. |
| `--limit <N>` | number | Cap the number of review cards in the queue. |
| `--order <retrievability>` | string | Override review ordering (`retrievability` puts highest FSRS retrievability first). |

Output: { new, learning, learningSoon, review, doneToday, nextDue }

```sh
etude study counts --deck "Networks"
etude study counts --deck "Networks" --ahead
etude study counts --warmup --limit 15
```

### etude study next

<a id="study-next"></a>

The next card to study in a scope, with its view and how to answer it. Private fields are never included.

Use `view` to present the card (render its markdown for the learner). Keep `cardId` and `seed`: submit with them so the answer is graded against exactly this variant. On adaptive decks also keep `asOf` and pass it as `--as-of`. Respects daily limits and the preset's ordering; `--exclude` skips the card just answered. With `--ahead`, nothing has to be due: every card in the scope comes up, soonest due first. With `--warmup`, new cards are skipped and due reviews are ordered by highest FSRS retrievability first (combine with `--limit 15` for a quick warm-up). With `--no-new`, only learning and review cards come up. With `--placement` (adaptive decks), only placement probes come up, and `card` is null once the level is found.

```
etude study next [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--card-ids <ID,ID,...>` | string | Only these comma-separated card ids from the eligible queue, after daily limits (at most 1000). |
| `--ahead` | boolean | Study ahead: nothing has to be due. Every card in the scope, soonest due first, no daily limits; ratings are real reviews. |
| `--warmup` | boolean | Review-only warm-up queue ordered by highest FSRS retrievability first (skips new cards). |
| `--no-new` | boolean | Skip new cards and return only learning and review cards. |
| `--limit <N>` | number | Cap the number of review cards in the queue. |
| `--order <retrievability>` | string | Override review ordering (`retrievability` puts highest FSRS retrievability first). |
| `--placement <SESSION>` | string | Placement on an adaptive deck: only probes that find the learner's level. The value names the session (any text, e.g. today's date): use the same one for every probe and when submitting; a new name starts a fresh placement, and the latest placement is the one that counts. |
| `--exclude <N>` | number | Card id to avoid repeating right away. |

Output: { card: { cardId, itemId, face, seed, type, deck, tags, state, title, grader, view, answerFormat, intervals, asOf?, placement?: session, quickCheck? } | null, counts }

```sh
etude study next --deck "Networks"
etude study next --query "tag:delay is:due"
etude study next --deck "Networks" --ahead
etude study next --warmup --limit 15
etude study next --deck "Course" --placement 2026-10-27
```

### etude study card

<a id="study-card"></a>

Present a specific card (any time, due or not). A seed reproduces a variant; a new seed gives a new one.

```
etude study card <ref> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `ref` | Card id, or an item id with a single card. |

| Flag | Type | Description |
| --- | --- | --- |
| `--seed <N>` | number | Variant seed. Random when omitted. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |

Output: { cardId, itemId, face, seed, view, answerFormat, ... }

```sh
etude study card 42 --seed 7
```

### etude study submit

<a id="study-submit"></a>

Grade an answer and store the attempt, or return the hint when the grader asks for another try. Doesn't schedule: follow a grade with `study rate`.

```
etude study submit <ref> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `ref` | Card id (or item id with one card). |

| Flag | Type | Description |
| --- | --- | --- |
| `--seed <N>` | number | The seed from `study next`/`study card`. Required, so the grade matches what was shown. |
| `--no-ai` | boolean | Use only local graders and skip AI feedback. If a model would be needed, save the answer for self-review. |
| `-a, --answer <VALUE>` | string | The learner's answer, verbatim (`-` reads stdin). Parsed as JSON when it starts with `[`, `{` or `"` (`["1.2"]` for numeric parts, `["o0"]` for mcq); anything else is kept as typed. --text forces text. |
| `--answer-file <PATH>` | string | Read the answer from a file (`-` for stdin). |
| `--text` | boolean | Treat the answer as plain text even if it looks like JSON. |
| `--practice` | boolean | Practice only: the review is logged but the card's schedule doesn't move (like “another variant” in the app). |
| `--feedback` | boolean | Also write AI feedback now (when the grade has none). |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--as-of <ISO>` | string | The card's `asOf` from `study next`/`study card` (adaptive decks), so the grade matches the variant shown. |
| `--placement <SESSION>` | string | Placement on an adaptive deck: only probes that find the learner's level. The value names the session (any text, e.g. today's date): use the same one for every probe and when submitting; a new name starts a fresh placement, and the latest placement is the one that counts. |

Output: { attemptId: number | null, cardId, grade, suggested, key, wantsFeedback, retry: { hint, view } | null, feedback? }; retry means the grader asked for another try: nothing was stored and there is no key; show retry.hint and ask again with the same card and seed

```sh
etude study submit 42 --seed 7 --answer '["1.2 ms"]'
etude study submit 43 --seed 3 --answer-file answer.md
```

### etude study feedback

<a id="study-feedback"></a>

AI feedback for an attempt (written once, then cached).

```
etude study feedback <attempt>
```

*writes*

| Argument | Description |
| --- | --- |
| `attempt` | Attempt id from `study submit`. |

Output: { feedback, model?, cached? }

### etude study rate

<a id="study-rate"></a>

Record a rating and reschedule the card. Pass --attempt to link the graded attempt.

```
etude study rate <ref> <rating> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ref` | Card id (or item id with one card). |
| `rating` | 1-4 or again, hard, good, easy. On a scheduler without ratings (a drill) use `next`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--attempt <N>` | number | Attempt id from `study submit`. |
| `--duration <N>` | number | Milliseconds the learner spent (for stats). |
| `--practice` | boolean | Practice only: the review is logged but the card's schedule doesn't move (like “another variant” in the app). |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { reviewId, cardId, rating, due, in, state }

```sh
etude study rate 42 good --attempt 118
etude study rate 42 1
```

### etude study answer

<a id="study-answer"></a>

Submit and rate in one step: grades the answer, then applies the suggested rating (or the one you give).

`--rate auto` (default) uses the grader's suggestion. When there is none (self-graded cards or a grading error), ask the learner and run `study rate`; the attempt is still stored. When the grader asks for another try, nothing is stored or rated, even with an explicit --rate: show retry.hint and ask again with the same card and seed.

```
etude study answer <ref> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `ref` | Card id (or item id with one card). |

| Flag | Type | Description |
| --- | --- | --- |
| `--seed <N>` | number | The seed the card was shown with. |
| `--no-ai` | boolean | Use only local graders and skip AI feedback. If a model would be needed, save the answer for self-review. |
| `-a, --answer <VALUE>` | string | The learner's answer, verbatim (`-` reads stdin). Parsed as JSON when it starts with `[`, `{` or `"` (`["1.2"]` for numeric parts, `["o0"]` for mcq); anything else is kept as typed. --text forces text. |
| `--answer-file <PATH>` | string | Read the answer from a file (`-` for stdin). |
| `--text` | boolean | Treat the answer as plain text even if it looks like JSON. |
| `--rate <VALUE>` | string | auto, 1-4, or again/hard/good/easy. Default `"auto"`. |
| `--practice` | boolean | Practice only: the review is logged but the card's schedule doesn't move (like “another variant” in the app). |
| `--duration <N>` | number | Milliseconds spent. |
| `--face <VALUE>` | string | With item ids: only the card for this face. |
| `--as-of <ISO>` | string | The card's `asOf` from `study next`/`study card` (adaptive decks), so the grade matches the variant shown. |
| `--placement <SESSION>` | string | Placement on an adaptive deck: only probes that find the learner's level. The value names the session (any text, e.g. today's date): use the same one for every probe and when submitting; a new name starts a fresh placement, and the latest placement is the one that counts. |

Output: { attemptId: number | null, grade, key, retry: { hint, view } | null, rated: { reviewId, rating, due, in } | null, needsRating? }

```sh
etude study answer 42 --seed 7 --answer '["1.2"]'
etude study answer 50 --seed 1 --answer "" --rate good
```

### etude study undo

<a id="study-undo"></a>

Undo the most recent review made on this device (any card): the card returns exactly to its previous state, and the graded answer is discarded.

In a synced collection, reviews that came from your other devices are left alone, even when they arrived after this device's last one.

```
etude study undo [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--expected-review <N>` | number | Only undo if this is still the latest review id on this device. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { undone: { cardId, itemId } | null }

### etude study watch

<a id="study-watch"></a>

Watch mode: the cards of a scope in order, one per item, each with an example answer and its grade. Records nothing.

What the app's Watch button shows, for decks in watch mode (a tour) or any scope. Each card carries `demo.answer` (the item's own `fields.demo`, or what its type's `demo.js` makes) and `demo.grade`: a recorded grade when the item ships one, otherwise the script grader's verdict on that answer. AI-graded cards without a recorded grade come back ungraded instead of calling a model.

```
etude study watch [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--limit <N>` | number | At most this many cards. |

Output: { cards: [{ cardId, itemId, type, deck, title, seed, view, demo: { answer, grade } }] }

```sh
etude study watch --deck "Etude Showcase"
etude study watch --query "type:chess"
```

## home

Morning Desk daily snapshot, non-destructive backlog spreading, and recent-item visits.

### etude home summary

<a id="home-summary"></a>

Morning Desk daily snapshot: learner state, today's due/overdue/warm-up counts and decks, Jump Back In recent items, upcoming 7-day exams/events/tasks, and progress.

```
etude home summary
```

*read-only*

Output: { state, generatedAt, greetingName, today, progress, jumpBackIn, upcoming, discovery }

```sh
etude home
etude home summary
```

### etude home spread-backlog

<a id="home-spread-backlog"></a>

Spread due/overdue review cards non-destructively across N days (highest retrievability first, leaving FSRS stability/difficulty/reps/lapses untouched).

```
etude home spread-backlog [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--days <N>` | number | Number of days to spread the backlog across (integer from 2 to 30). Default `7`. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { spread, days, undoToken, previous } (with --dry-run: { dryRun: true, spread, days, undoToken: null, previous })

```sh
etude home spread-backlog
etude home spread-backlog --days 10
etude home spread-backlog --days 7 --dry-run
```

### etude home undo-spread

<a id="home-undo-spread"></a>

Undo a backlog spread, restoring each untouched card's original due timestamp.

```
etude home undo-spread [token]
```

*writes*

| Argument | Description |
| --- | --- |
| `token` (optional) | Undo token from `home spread-backlog`. When omitted, undoes the most recent spread. |

Output: { restored }

```sh
etude home undo-spread
etude home undo-spread <token>
```

### etude home visit

<a id="home-visit"></a>

Record a visit to a deck, course, page, canvas, PDF, or chat for Home's Jump Back In list (passive visits under 10s are ignored unless --mutated).

```
etude home visit <kind> <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `kind` | Item kind: deck, course, page, database, canvas, pdf, or chat. |
| `id` | Item identifier (note id, deck id/name, course id, or chat id). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dwell-ms <N>` | number | Continuous dwell time in milliseconds (passive visits under 10000 ms are ignored unless --mutated). |
| `--mutated` | boolean | Count as an active edit or study mutation regardless of dwell time. |

Output: { recorded }

```sh
etude home visit page abc12345 --dwell-ms 15000
etude home visit deck "Linear Algebra" --mutated
```

## stats

Statistics: overview, forecast, recall per tag, adaptive skills, concepts.

### etude stats overview

<a id="stats-overview"></a>

Everything the Stats page shows for a scope: card states, retention, recall, daily activity, forecast, ratings, verdicts, streak, deadline.

```
etude stats overview [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--days <N>` | number | Activity window in days (heatmap, ratings, verdicts). Default `30`. |

Output: the engine's stats object (cards, retention, trueRetention, recall, days, forecast, overdue, tags, tagTree, decks: each deck's own cards by state with recall and due, today, ratings, verdicts, streak, window, deadline, schedulers: one row per scheduler with cards, due, pass rate and state groups, practice)

```sh
etude stats --deck "Networks"
etude stats overview --days 90
```

### etude stats forecast

<a id="stats-forecast"></a>

Cards due per day for the next 30 days (overdue counts on today).

```
etude stats forecast [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |

Output: { overdue, forecast: [{ day, due }], deadline }

### etude stats skills

<a id="stats-skills"></a>

On an adaptive deck: estimated skills, levels, placement and today's adaptive pace.

Skills come from the card types' faces (and `skill::` tags), measured across the highest deck with an adaptive setting on. `typical` is the predicted chance of getting a middling card right. Everything is computed from the graded history, so nothing here is stored. A deck that isn't adaptive reports `adaptive: false`.

```
etude stats skills <deck>
```

*read-only*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

Output: { deck, adaptive, root?, settings?, skills?: [{ skill, answers, success, ability, typical, level: { index, tag, progress, checkPassed, done, nextOpen } | null, placement: { probes, done, frontier, revised, checks: { done, passed } } | null }], known?: { items, assumed }, pace?: { value, base, youngRetention, minutesPerDay, reason } | null }

```sh
etude stats skills "Course"
```

### etude stats concepts

<a id="stats-concepts"></a>

Concepts in a deck from `concept::` and `needs::` tags: what each needs, how many of its cards are mastered, and whether it's locked.

Each item's `concept::<path>` tags say what it teaches and `needs::<path>` tags what it requires; a need is met by its concept and every concept below it. A concept is mastered when `masteryShare` of its cards are in review with their last `masteryStreak` answers passed. Rows come needs first (by depth). `cycles` lists concepts that need each other (treated as met among themselves); `danglingNeeds` lists needs no active card teaches (treated as met). With `prerequisites` off on the deck nothing is gated, but the map is still reported.

```
etude stats concepts <deck>
```

*read-only*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

Output: { deck, prerequisites, concepts: [{ concept, depth, needs, cards, mastered, inProgress, state: mastered|in-progress|unlocked|locked, missing }], cycles: string[][], danglingNeeds: string[] }

```sh
etude stats concepts "Algorithms"
```

### etude stats tags

<a id="stats-tags"></a>

Predicted recall per tag (with parent tags), weakest first.

```
etude stats tags [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--min-cards <N>` | number | Skip tags with fewer seen cards. Default `1`. |

Output: array of { tag, depth, cards, seen, recall }

```sh
etude stats tags --deck "Networks"
```

### etude stats weak

<a id="stats-weak"></a>

Cards most likely forgotten or most often lapsed: candidates for rewording, splitting or suspending.

Sorted by lapses, then by recall probability now. Leeches are cards with at least --lapses lapses.

```
etude stats weak [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--lapses <N>` | number | Minimum lapses to count as weak. Default `2`. |
| `--limit <N>` | number | Rows. Default `20`. |

Output: { total, rows: [card rows as in `card list`] }

```sh
etude stats weak --deck "Networks" --lapses 3
```

## agenda

What's coming and what's late: exam deadlines and dated tasks.

### etude agenda list

<a id="agenda-list"></a>

Exam deadlines of active decks and dates on open kanban cards and database rows, by day, late tasks included.

An exam is a deck's `deadline` (its own, its preset's or inherited); a subdeck on the same deadline as its parent is listed once, on the parent. A task is an open kanban card with a due day or a dated database row outside completed statuses. Archived notes and rows are omitted. Boards and databases kept as files in folders on disk aren't included. Days are local.

```
etude agenda list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--past` | boolean | Also list exams that have passed. |
| `--kind <exam\|task>` | string | Only exams, or only tasks. |

Output: { today, items: [{ kind: exam, date, at, title, deck, cards, unseen } | { kind: task, date, title, noteId, board, column, cardId, propertyId?, end? }] }, sorted by date then title

```sh
etude agenda
etude agenda list --kind exam --past
```

### etude agenda export

<a id="agenda-export"></a>

The agenda as an iCalendar (.ics) file, to import into a calendar app.

Lists what `agenda list` lists. An exam is a one-hour event starting at the deadline; a task is an all-day event on its due day. The export is one-way: each event keeps its UID when its date or title changes, but nothing is read back from the calendar.

```
etude agenda export [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--past` | boolean | Also include exams that have passed. |
| `--kind <exam\|task>` | string | Only exams, or only tasks. |
| `-o, --output <PATH>` | string | Write to this file instead of stdout. |

Output: the .ics text (or { file } with -o)

```sh
etude agenda export -o agenda.ics
etude agenda export --kind exam --past
```

## calendar

Local-first calendars, recurring events, and .ics import/export/subscriptions.

### etude calendar list

<a id="calendar-list"></a>

List all calendars (seeds a default Personal calendar on first access).

```
etude calendar list
```

*read-only*

Output: [{ id, name, color, description, visible, source, sourceUrl, lastSyncedAt, syncError, isDefault, sortOrder, createdAt, updatedAt }]

```sh
etude calendar
etude calendar list
```

### etude calendar create

<a id="calendar-create"></a>

Create a new local calendar.

```
etude calendar create <name> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `name` | Display name of the calendar. |

| Flag | Type | Description |
| --- | --- | --- |
| `--color <HEX>` | string | Hex color (#rrggbb). |
| `--description <VALUE>` | string | Optional calendar description. |
| `--hidden` | boolean | Create the calendar hidden initially. |
| `--default` | boolean | Make this the default calendar. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the created calendar object

```sh
etude calendar create "Classes" --color "#6ca389"
etude calendar create "Work" --default
```

### etude calendar edit

<a id="calendar-edit"></a>

Update a calendar's name, color, description, visibility, or default status.

```
etude calendar edit <calendar> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `calendar` | Calendar ID or unique name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | New display name. |
| `--color <HEX>` | string | New hex color (#rrggbb). |
| `--description <VALUE>` | string | New description. |
| `--visible` | boolean | Show this calendar. |
| `--hidden` | boolean | Hide this calendar. |
| `--default` | boolean | Make this the default local calendar. |
| `--order <N>` | number | Sort order integer. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the updated calendar object

```sh
etude calendar edit Classes --color "#c49a5a"
etude calendar edit Work --hidden
```

### etude calendar delete

<a id="calendar-delete"></a>

Delete a calendar and all of its events (the last local calendar cannot be deleted).

```
etude calendar delete <calendar> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `calendar` | Calendar ID or unique name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { ok: true, id, deletedEvents }

```sh
etude calendar delete Work --yes
```

### etude calendar events

<a id="calendar-events"></a>

List expanded event occurrences in a date or timestamp range.

Defaults to the 30-day window starting today. All-day events use inclusive `startAt` and exclusive `endAt` (`YYYY-MM-DD`). Timed events use UTC ISO-8601 timestamps.

```
etude calendar events [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--start <DATE>` | string | Range start (YYYY-MM-DD or ISO-8601). Defaults to today. |
| `--end <DATE>` | string | Range end (YYYY-MM-DD or ISO-8601). Defaults to 30 days after start. |
| `-c, --calendar <VALUE> (repeatable)` | string | Limit to one or more calendar IDs or names. |
| `-q, --query <VALUE>` | string | Filter by substring in title, description, location, URL, or linked deck. |
| `--include-cancelled` | boolean | Include cancelled events. |
| `--forecast` | boolean | Include daily FSRS due-card counts for the window. |

Output: { events: [occurrence], forecast?: { 'YYYY-MM-DD': number } }

```sh
etude calendar events --start 2026-12-01 --end 2026-12-31
etude calendar events --calendar Classes --query "lecture" --forecast
```

### etude calendar get

<a id="calendar-get"></a>

Read a single raw calendar event by ID (master or recurring override).

```
etude calendar get <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Event ID. |

Output: the event object

```sh
etude calendar get <id>
```

### etude calendar add

<a id="calendar-add"></a>

Create a new calendar event.

```
etude calendar add <title> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `title` | Event title. |

| Flag | Type | Description |
| --- | --- | --- |
| `-c, --calendar <VALUE>` | string | Target calendar ID or name (defaults to default calendar). |
| `--start <WHEN>` | string | Start timestamp (ISO-8601) or date (YYYY-MM-DD for all-day). |
| `--end <WHEN>` | string | End timestamp (ISO-8601) or exclusive date (YYYY-MM-DD). |
| `--all-day` | boolean | Mark as an all-day event. |
| `--timezone <VALUE>` | string | IANA timezone for recurring timed events (e.g. America/Vancouver). |
| `--rrule <VALUE>` | string | RFC 5545 recurrence rule (e.g. FREQ=WEEKLY;BYDAY=MO,WE,FR). |
| `--location <VALUE>` | string | Event location. |
| `--url <VALUE>` | string | Related link (http, https, or mailto). |
| `--description <VALUE>` | string | Event notes/description. |
| `--status <confirmed\|tentative\|cancelled>` | string | Event status. |
| `--color <HEX>` | string | Optional event color override (#rrggbb). |
| `--reminder <VALUE> (repeatable)` | string | Reminder minutes before start (repeatable or comma-separated). |
| `--note <VALUE>` | string | Linked Etude note ID. |
| `--deck <VALUE>` | string | Linked Etude deck name. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the created event object

```sh
etude calendar add "Linear Algebra" --start 2026-12-08T17:00:00Z --end 2026-12-08T18:15:00Z --rrule "FREQ=WEEKLY;BYDAY=TU,TH"
etude calendar add "Reading Week" --all-day --start 2026-12-14 --end 2026-12-19
```

### etude calendar update

<a id="calendar-update"></a>

Edit an event, or one/following occurrences of a recurring series.

```
etude calendar update <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Event ID (master or override). |

| Flag | Type | Description |
| --- | --- | --- |
| `--scope <this\|following\|all>` | string | Recurring edit scope. Default `"all"`. |
| `--occurrence <VALUE>` | string | Original occurrence key (required for --scope this or following). |
| `-c, --calendar <VALUE>` | string | Move to another calendar ID or name. |
| `--title <VALUE>` | string | New title. |
| `--start <VALUE>` | string | New start timestamp or date. |
| `--end <VALUE>` | string | New end timestamp or exclusive date. |
| `--all-day` | boolean | Convert to all-day. |
| `--timed` | boolean | Convert to timed. |
| `--timezone <VALUE>` | string | New IANA timezone. |
| `--rrule <VALUE>` | string | New RRULE (empty string clears recurrence). |
| `--location <VALUE>` | string | New location. |
| `--url <VALUE>` | string | New URL (empty clears). |
| `--description <VALUE>` | string | New description. |
| `--status <confirmed\|tentative\|cancelled>` | string | New status. |
| `--color <VALUE>` | string | New hex color override (empty clears). |
| `--reminder <VALUE> (repeatable)` | string | Replace reminders (minutes before start; pass empty to clear). |
| `--note <VALUE>` | string | Linked note ID (empty clears). |
| `--deck <VALUE>` | string | Linked deck name (empty clears). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: the updated (or newly created override/split) event object

```sh
etude calendar update <id> --title "Review Session" --scope this --occurrence 2026-12-10T17:00:00.000Z
etude calendar update <id> --location "Room 204" --scope following --occurrence 2026-12-15T17:00:00.000Z
```

### etude calendar remove

<a id="calendar-remove"></a>

Delete an event, or one/following occurrences of a recurring series.

```
etude calendar remove <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Event ID. |

| Flag | Type | Description |
| --- | --- | --- |
| `--scope <this\|following\|all>` | string | Recurring deletion scope. Default `"all"`. |
| `--occurrence <VALUE>` | string | Original occurrence key (required for --scope this or following). |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { ok: true, deleted, scope }

```sh
etude calendar remove <id> --yes
etude calendar remove <id> --scope this --occurrence 2026-12-10 --yes
```

### etude calendar import

<a id="calendar-import"></a>

Import an RFC 5545 .ics file (idempotent upsert by UID and RECURRENCE-ID).

```
etude calendar import <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | Path to the .ics file, or `-` to read from stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `-c, --calendar <VALUE>` | string | Existing calendar ID or name to import into. |
| `--name <VALUE>` | string | Create a new calendar with this name for the import. |
| `--color <HEX>` | string | Hex color (#rrggbb) when creating a new calendar. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { calendar, created, updated, skipped }

```sh
etude calendar import schedule.ics --name "Term"
cat export.ics | etude calendar import - --calendar Personal
```

### etude calendar export

<a id="calendar-export"></a>

Export one, several, or all calendars as an RFC 5545 .ics file.

```
etude calendar export [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `-c, --calendar <VALUE> (repeatable)` | string | Export only one or more calendar IDs or names (default: all calendars). |
| `-o, --output <PATH>` | string | Write to this file instead of stdout. |

Output: the .ics text (or { file } with -o)

```sh
etude calendar export -o calendar.ics
etude calendar export --calendar Personal
```

### etude calendar subscribe

<a id="calendar-subscribe"></a>

Subscribe to an external .ics or webcal:// feed URL (SSRF-checked).

```
etude calendar subscribe <url> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `url` | Feed URL (https://, http://, or webcal://). |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Display name (defaults to feed title or hostname). |
| `--color <HEX>` | string | Hex color (#rrggbb). |
| `--description <VALUE>` | string | Optional description. |
| `--no-sync` | boolean | Create the subscription without fetching immediately. |

Output: { calendar, created, updated, skipped }

```sh
etude calendar subscribe "https://example.org/holidays.ics" --name "Holidays"
```

### etude calendar sync

<a id="calendar-sync"></a>

Refresh one subscribed .ics calendar or all subscriptions.

```
etude calendar sync [calendar] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `calendar` (optional) | Subscribed calendar ID or name (omit with --all). |

| Flag | Type | Description |
| --- | --- | --- |
| `--all` | boolean | Sync every subscribed .ics calendar. |

Output: { calendar, created, updated, skipped } (or { results: [...] } with --all)

```sh
etude calendar sync Holidays
etude calendar sync --all
```

## notify

Send and manage local inbox notifications.

### etude notify send

<a id="notify-send"></a>

Send a notification to windows connected to this collection.

Targets open in order of preference: chat, note, internal route. The local inbox keeps up to 200 items, evicting dismissed and read items first. Sync does not carry notifications.

```
etude notify send [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--title <VALUE>` | string | Required title, up to 160 characters. |
| `--body <VALUE>` | string | Message, up to 600 characters. |
| `--chat <VALUE>` | string | Conversation ID to open. |
| `--note <VALUE>` | string | Note ID to open. |
| `--route <VALUE>` | string | Internal app path. |
| `--kind <info\|done\|warn\|error>` | string | Notification kind. Default `"info"`. |
| `--silent` | boolean | Suppress the notification sound. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { notification, unread }

```sh
etude notify send --title "Review ready" --kind done --route /study
```

### etude notify list

<a id="notify-list"></a>

List recent notifications, newest first, and the total unread count.

```
etude notify list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--unread` | boolean | Show only unread notifications. |
| `--limit <N>` | number | Number of results, 1 to 200. Default `50`. |

Output: { notifications, unread }

```sh
etude notify list --unread --limit 10
```

### etude notify read

<a id="notify-read"></a>

Mark a notification or the whole inbox as read.

```
etude notify read [id] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` (optional) | Notification ID, unless using --all. |

| Flag | Type | Description |
| --- | --- | --- |
| `--all` | boolean | Mark all as read. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ok: true, unread }

```sh
etude notify read --all
```

### etude notify dismiss

<a id="notify-dismiss"></a>

Dismiss a notification.

```
etude notify dismiss <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Notification ID. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ok: true, unread }

```sh
etude notify dismiss <id>
```

### etude notify clear

<a id="notify-clear"></a>

Dismiss all notifications.

```
etude notify clear [flags]
```

*writes · `--dry-run`*

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { ok: true, unread }

```sh
etude notify clear
```

## activity

Your own activity in the app (time and typing per page, file, chat and screen), for Stats. Off unless you turn it on.

### etude activity status

<a id="activity-status"></a>

Whether Activity is on, how long it's kept, and how much is recorded.

Activity is off unless you turn it on. While on, the app's window counts how long you're active in each page, file, PDF, canvas, board, web page, Ask chat and screen (it stops after 2 minutes without input, or when the window is in the background), and how many characters you type, paste and delete there, and how many words you start. It keeps only those counts, per hour and per note id or screen; never the text, the keys or what you pasted. It stays in this collection on this device: Sync doesn't carry it, shared folders and the Sync server never see it, and it isn't part of Etude's telemetry. Backups of the collection include it.

```
etude activity status
```

*read-only*

Output: { on, keepDays, rows, since }

### etude activity on

<a id="activity-on"></a>

Start recording your activity on this device.

Activity is off unless you turn it on. While on, the app's window counts how long you're active in each page, file, PDF, canvas, board, web page, Ask chat and screen (it stops after 2 minutes without input, or when the window is in the background), and how many characters you type, paste and delete there, and how many words you start. It keeps only those counts, per hour and per note id or screen; never the text, the keys or what you pasted. It stays in this collection on this device: Sync doesn't carry it, shared folders and the Sync server never see it, and it isn't part of Etude's telemetry. Backups of the collection include it.

```
etude activity on
```

*writes*

Output: { on, keepDays, rows, since }

### etude activity off

<a id="activity-off"></a>

Stop recording. What was recorded stays unless --delete.

```
etude activity off [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--delete` | boolean | Also delete everything recorded. |

Output: { on, keepDays, rows, since }

### etude activity keep

<a id="activity-keep"></a>

How many days of activity to keep: 30, 90, 365, or forever.

```
etude activity keep <days>
```

*writes*

| Argument | Description |
| --- | --- |
| `days` | 30, 90, 365, or forever. |

Output: { on, keepDays, rows, since }

```sh
etude activity keep 90
etude activity keep forever
```

### etude activity show

<a id="activity-show"></a>

What Stats shows: time and typing per day, per kind and hour, and the pages, files and chats you spent the most time in.

```
etude activity show [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--days <N>` | number | Days to cover, today included (1 to 366). Default `30`. |
| `--top <N>` | number | How many pages, files and chats to list. Default `25`. |

Output: { on, keepDays, today, days: [{ day, ms, typed, words, pasted }], totals: { ms, typed, pasted, deleted, words }, kinds: [{ kind, ms, typed, words }], screens: [{ screen, ms }], hours: [{ hour, ms, typed }], top: [{ kind, ref, title, path?, missing?, ms, typed, words, pasted, last }] }

```sh
etude activity show --days 7
```

### etude activity clear

<a id="activity-clear"></a>

Delete everything Activity recorded. Recording goes on if it's on.

```
etude activity clear [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted }

## settings

App settings: AI providers and models, day start, learn-ahead, default daily limits, ChatGPT sign-in.

### etude settings get

<a id="settings-get"></a>

Current settings, or one dotted key. Key values are never printed: only whether each key's env var is set.

```
etude settings get [key] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `key` (optional) | Dotted key, e.g. ai.feedback.model. |

| Flag | Type | Description |
| --- | --- | --- |
| `--defaults` | boolean | Show the built-in defaults instead. |

```sh
etude settings
etude settings get ai.feedback.model
```

### etude settings set

<a id="settings-set"></a>

Change settings with dotted key=value pairs (JSON values when they parse).

Examples of keys: dayStartHour, learnAheadMinutes, newPerDay (default new cards per day for decks without their own limit; whole number, 0 or more), reviewsPerDay (default maximum reviews per day for decks without their own limit; whole number, 0 or more), desiredRetention (default FSRS target retention, 0.5–1), learningSteps (default learning steps, e.g. "1m 10m" or '["1m","10m"]'), relearningSteps (default relearning steps, e.g. "10m"), newOrder (added|added-desc|random|deck), reviewOrder (due|retrievability|retrievability-desc|random), newMix (mix|first|last), burySiblings (true|false), buryReviewSiblings (true|false), newCardsIgnoreReviewLimit (true|false), leechThreshold (whole number, 0 disables), leechAction (tag|suspend), maxAnswerSeconds (whole number, 0 uncapped), audioAutoplay (true|false), showButtonIntervals (true|false), showRemainingCount (true|false), showCardTimer (true|false), spaceAnswersCard (true|false), audioInterruptOnAnswer (true|false), minimalReviewChrome (true|false), reduceMotion (system|on|off), ai.assistantEnabled, ai.gradingEnabled and ai.floatingAsk (independent true|false switches; off on new collections, changing them preserves providers), ai.autoFeedback (ai-graded|wrong-or-partial|always|never), ai.language, ai.decision (null disables the decision model), ai.decision.model, ai.feedback.model, ai.feedback.url, ai.feedback.apiKeyEnv, ai.vision, onboarding.level (simple|standard|tinker), onboarding.done, fun (true shows Minimi, the mascot; false keeps the plain ε), minimi (Minimi's personality in your words, the same text as his profile's in `etude agents`; empty keeps his usual one), agentProfiles and agentProfile (who you talk to in Ask and the default one; easier with `etude agents`), minimiFace (the face he wears: deadpan, wink, proud, smug, hi, wand, close, curious, reading, sleepy, shocked or thinking), accent (the app's accent over any theme: green, teal, blue, violet, pink, red, orange, amber, graphite, a #rrggbb color, or null for the theme's own), avatar (your picture: {kind:"char",id}, {kind:"emoji",e,bg}, {kind:"photo",media}, or null for your initial; see `etude settings avatar`), banner (the cover behind your picture: a preset id like sky or night, image:files/<sha>.<ext>[:y], or null to match your picture; see `etude settings banner`), name (your name in the app, up to 40 characters; empty uses the account's), vim (true turns on Vim keys in Notes' file editor), sounds (false silences the pop when you tick a to-do and the chime when a list is done), holiday (auto puts Minimi in his Christmas outfit with the extras from Nov 15 to Jan 6; on or off forces it), holidayDecor (none, few for a garland and a holly sprig on today's session, or cozy for a warm glow too), holidaySnow (true lets a few slow flakes fall outside the study screen), ai.agents (the external agents Ask Etude can use over ACP: a JSON list of { id, name, command, args, env?, cwd? }; only you can set it, never the assistant or `etude mcp`). API keys themselves live in the environment or $ETUDE_HOME/.env (see `etude settings key set`), never in settings.

```
etude settings set <pairs...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `pairs...` | key=value pairs. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { changed: { key: { from, to } }, settings }

```sh
etude settings set dayStartHour=4
etude settings set ai.assistantEnabled=true ai.floatingAsk=true ai.gradingEnabled=false
etude settings set newPerDay=30 reviewsPerDay=250 desiredRetention=0.88
etude settings set showCardTimer=true minimalReviewChrome=true reduceMotion=on
etude settings set leechThreshold=6 leechAction=suspend maxAnswerSeconds=90
etude settings set ai.feedback.model=deepseek/deepseek-v4.1-flash-1017
etude settings set ai.decision=null
etude settings set accent=blue
etude settings set banner=night
etude settings set 'ai.agents=[{"id":"mine","name":"Mine","command":"my-agent","args":["--acp"]}]'
```

### etude settings unset

<a id="settings-unset"></a>

Reset dotted keys to their defaults.

```
etude settings unset <keys...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `keys...` | Dotted keys. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

```sh
etude settings unset ai.feedback.model dayStartHour
```

### etude settings avatar get

<a id="settings-avatar-get"></a>

Your picture, and the characters you can pick from.

The picture shows next to your name in the sidebar and Settings. null means the first letter of your name.

```
etude settings avatar get
```

*read-only*

Output: { avatar, characters: [{ id, name }] }

```sh
etude settings avatar get
```

### etude settings avatar set

<a id="settings-avatar-set"></a>

Pick your picture: a character, an emoji on a colour, a photo, or your initial.

The value is a character id (see `etude settings avatar get`), `emoji:<emoji>` (with --bg, default #3d5fb8), `photo:<file>` (a local image, copied into the collection's media so Sync carries it; the app crops photos to a 256 px circle, the CLI keeps the file as it is) or `initial`.

```
etude settings avatar set <value> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `value` | fox, emoji:🦊, photo:~/me.webp or initial. |

| Flag | Type | Description |
| --- | --- | --- |
| `--bg <COLOR>` | string | The emoji's background, #rrggbb. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to }

```sh
etude settings avatar set fox
etude settings avatar set emoji:🦊 --bg '#24726e'
etude settings avatar set photo:./me.webp
etude settings avatar set initial
```

### etude settings banner get

<a id="settings-banner-get"></a>

Your banner (the cover behind your picture) and the colours and patterns it can be. null matches your picture.

```
etude settings banner get
```

*read-only*

Output: { banner, presets: [{ id, bg, pattern }] }

```sh
etude settings banner get
```

### etude settings banner set

<a id="settings-banner-set"></a>

Set your banner: a preset, an image of your own, or match (follow your picture).

The value is a preset id (see `etude settings banner get`), `image:<file>` (a local image, copied into the collection's media so Sync carries it; --y sets where it sits, 0 top to 100 bottom, default 50) or `match`. The app downscales uploaded images to 1600 px wide; the CLI keeps the file as it is.

```
etude settings banner set <value> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `value` | Preset id, image:<file> or match. |

| Flag | Type | Description |
| --- | --- | --- |
| `--y <VALUE>` | string | For an image: vertical position, 0 (top) to 100 (bottom). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { from, to }

```sh
etude settings banner set night
etude settings banner set image:./cover.jpg --y 30
etude settings banner set match
```

### etude settings test-ai

<a id="settings-test-ai"></a>

Grade a fixed sample answer with the configured providers, to check keys and models. Costs a fraction of a cent.

```
etude settings test-ai
```

*read-only*

Output: { verdict?, verdictError?, feedback?, feedbackError? }

### etude settings onboarding

<a id="settings-onboarding"></a>

Read legacy setup status for older clients.

The current app opens the workspace directly. For compatibility, show reports whether legacy setup would appear (not done and no decks); reading this status with existing decks marks it done. The stored level is simple, standard or tinker. These fields never grant consent or select a workspace layout.

```
etude settings onboarding
```

*read-only*

Output: { done, level, show, decks }

```sh
etude settings onboarding
etude settings set onboarding.level=tinker
etude settings set onboarding.done=false
```

### etude settings consent list

<a id="settings-consent-list"></a>

Who AI grading and Ask send to with the current settings, and whether you agreed to each. Only the iPhone app asks.

The consent is only asked for in the iPhone app: there, nothing goes to a provider until the person agrees to it, once per provider and for everything Etude sends it: grading, feedback, the AI test and AI card edits (cards and answers), and Ask (messages, and what the assistant reads in Etude). Everywhere else, the CLI included, grading and Ask send as before whatever this says (`required` is false), and these commands only edit the setting. `for` says what uses each provider (grading, assistant: Ask's default profile), and `ready` whether it can send now (its key is set, or ChatGPT is signed in). The iPhone app asks during first-run setup, and once at launch for a provider that's ready but not agreed to. A model on this machine (127.0.0.1, localhost) never needs an OK. The agreements stay on this device; Sync doesn't carry them.

```
etude settings consent list
```

*read-only*

Output: { required, providers: [{ id, name, for: (grading|assistant)[], ready, agreed: date|null }], agreed: { [provider]: date } }

```sh
etude settings consent list
```

### etude settings consent agree

<a id="settings-consent-agree"></a>

Agree to send to an AI provider: cards and answers for grading, messages for Ask. Only the iPhone app asks for it.

It matters where the iPhone app opens this collection; elsewhere grading and Ask don't wait for it. Only you can give it: Ask Etude and `etude mcp` are refused.

```
etude settings consent agree <provider>
```

*writes*

| Argument | Description |
| --- | --- |
| `provider` | chatgpt, or the provider's host: openrouter.ai, api.openai.com… |

Output: { required, providers: [{ id, name, for, ready, agreed }], agreed }

```sh
etude settings consent agree openrouter.ai
etude settings consent agree chatgpt
```

### etude settings consent withdraw

<a id="settings-consent-withdraw"></a>

Take back your OK for an AI provider: in the iPhone app nothing more goes to it until you agree again.

```
etude settings consent withdraw <provider>
```

*writes*

| Argument | Description |
| --- | --- |
| `provider` | chatgpt, or the provider's host: openrouter.ai, api.openai.com… |

Output: { required, providers: [{ id, name, for, ready, agreed }], agreed }

```sh
etude settings consent withdraw openrouter.ai
```

### etude settings key set

<a id="settings-key-set"></a>

Save one API key to $ETUDE_HOME/.env (owner-only), read from stdin so it never appears in the shell history.

The name is the environment variable the settings point at (ai.feedback.apiKeyEnv, ai.decision.apiKeyEnv), e.g. OPENROUTER_API_KEY or OPENAI_API_KEY. Other lines in the file are kept. A running server picks the key up when it is set through Settings; one started earlier needs a restart to see a key set here.

```
etude settings key set <name>
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `name` | Variable name: capital letters, digits and _, at most 64. |

Output: { name, set: true, path }

```sh
printf %s "$KEY" | etude settings key set OPENROUTER_API_KEY
etude settings key set OPENAI_API_KEY < key.txt
```

### etude settings key unset

<a id="settings-key-unset"></a>

Remove one API key from $ETUDE_HOME/.env.

```
etude settings key unset <name>
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `name` | Variable name. |

Output: { name, set: false, path }

```sh
etude settings key unset OPENAI_API_KEY
```

### etude settings chatgpt login

<a id="settings-chatgpt-login"></a>

Sign in with ChatGPT, so grading uses the user's ChatGPT Plus or Pro plan instead of an API key.

Opens OpenAI's sign-in page in the system browser and waits for the loopback callback on 127.0.0.1. The browser must run on this machine: a 127.0.0.1 callback never reaches a server on another host. Tokens are saved to $ETUDE_HOME/chatgpt.json with owner-only permissions.

```
etude settings chatgpt login [flags]
```

*writes · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--no-open` | boolean | Don't launch a browser; the URL is printed instead. |
| `--timeout <N>` | number | Seconds to wait for the callback. Default 600. |

Output: { signedIn, email, plan, clientId, hostId, credentialsPath, opened }

```sh
etude settings chatgpt login
etude settings chatgpt login --no-open
```

### etude settings chatgpt status

<a id="settings-chatgpt-status"></a>

Whether this install is signed in with ChatGPT, for which account, and whether plan usage is granted.

```
etude settings chatgpt status
```

*read-only · no database*

Output: { signedIn, email, plan, planType, expiresAt, needsReauth, usageUrl, credentialsPath, hostId }

```sh
etude settings chatgpt status
```

### etude settings chatgpt logout

<a id="settings-chatgpt-logout"></a>

End the ChatGPT session and delete the saved tokens. The app registration is kept for a later sign-in.

```
etude settings chatgpt logout
```

*writes · no database*

Output: { signedIn: false, revoked, warning?, email, clientId, hostId, credentialsPath }

```sh
etude settings chatgpt logout
```

### etude settings chatgpt models

<a id="settings-chatgpt-models"></a>

The models the signed-in ChatGPT account offers for plan usage (slug and display name).

```
etude settings chatgpt models
```

*read-only · no database*

Output: { models: [{ slug, displayName }] }

```sh
etude settings chatgpt models
```

### etude settings chatgpt import

<a id="settings-chatgpt-import"></a>

Adopt a chatgpt.json signed in on another machine (the self-hosted-VM path). This host gets its own host id.

```
etude settings chatgpt import <file>
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `file` | The credential file copied from the other machine. |

Output: { signedIn, email, hostId, credentialsPath, plan }

```sh
scp laptop:~/.etude/chatgpt.json /tmp/ && etude settings chatgpt import /tmp/chatgpt.json
```

## sync

Encrypted offline collection sync over a folder or etude-cloud.

### etude sync status

<a id="sync-status"></a>

Show connection, lock and pending change status.

`bound` means the collection has opened a vault or has sync history and must keep the same destination. `mode` is how the vault key is kept: "password" (end-to-end, a Sync password or recovery key opens it) or "server" (the server keeps it, no password; not end-to-end), null before the vault exists. `passwordOptional`: the Sync server can keep vault keys, so Sync can start without a password. `busy`, `error` and `progress` describe the collection's sync: events, card type assets and the rebuild of what changed. Media files follow it in the background and report under `media`: `active` while that runs, its own `progress` and `error`, and `received`, the files from other devices written since the process started. `progress` gives the step (snapshot on a first sync from the vault's snapshot, download, types for card type files, check, upload, apply), bytes `done` (files for check), the `total` when known and the `rate` in bytes per second. `rejectedNotesCount` counts notes waiting for a correction on the source device. `rejectedNotes` lists up to 20 affected IDs and reasons.

```
etude sync status
```

*read-only*

Output: { configured, rejectedNotesCount, rejectedNotes: [{ id, reason }], bound, kind, signedIn, unlocked, hasKeys, mode, passwordOptional, lastSync, pending, received, busy, error, progress, media: { active, progress, error, received } }

### etude sync setup

<a id="sync-setup"></a>

Connect this collection to a shared folder or Sync server.

```
etude sync setup [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--folder <VALUE>` | string | Shared folder path. |
| `--server <VALUE>` | string | HTTPS etude-cloud URL (HTTP on localhost). |

Output: Sync status

```sh
etude sync setup --folder ~/Sync/Etude
etude sync setup --server https://sync.etude.study
```

### etude sync signin

<a id="sync-signin"></a>

Email a one-time 6-digit sign-in code (valid 15 minutes).

```
etude sync signin [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--email <VALUE>` | string | Account email. |

Output: Sync status

### etude sync verify

<a id="sync-verify"></a>

Redeem the 6-digit code from the sign-in email.

The code goes with the address from `sync signin`. Spaces are fine (`482 913`); a long token from the email's link works too. It works once, for 15 minutes, and allows 5 wrong tries. When already signed in, confirms the same device again and keeps its saved Sync key.

```
etude sync verify <code>
```

*writes*

| Argument | Description |
| --- | --- |
| `code` | The 6-digit code from the email (or the link's token). |

Output: Sync status, with secondStep: { methods } when two-step sign-in is on (finish with `sync second-factor`)

### etude sync second-factor

<a id="sync-second-factor"></a>

Finish a Sync sign-in with two-step sign-in on: the authenticator code, or a recovery code.

When `sync verify` answers `secondStep`, run this within 10 minutes. The 6-digit code goes as the argument; a recovery code goes on stdin with --recovery. 5 wrong codes, then sign in by email again.

```
etude sync second-factor [code] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `code` (optional) | The 6-digit code the authenticator app shows for Etude. |

| Flag | Type | Description |
| --- | --- | --- |
| `--recovery` | boolean | Read a recovery code from stdin instead. |

Output: Sync status

```sh
etude sync second-factor 123456
etude sync second-factor --recovery < recovery-code
```

### etude sync unlock

<a id="sync-unlock"></a>

Unlock the vault, or create one (with a Sync password: returns its recovery key once).

With no stdin, a vault whose key the server keeps opens without a password, and a new vault on a server that can keep keys starts without one (`mode` "server": not end-to-end). Otherwise read the Sync password from stdin to keep it out of shell history; a new vault with a password is end-to-end and returns its recovery key once. With --recovery, stdin carries the recovery key. The password is never saved. Cloud vaults need a sign-in within the last 10 minutes: if asked to sign in again, run `sync signin` and `sync verify`, then retry. An unlocked device keeps syncing without signing in again.

```
etude sync unlock [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--recovery` | boolean | Read a recovery key from stdin. |

Output: { status, recoveryKey? }

```sh
etude sync unlock
etude sync unlock < password-file
etude sync unlock --recovery < recovery-file
```

### etude sync protect

<a id="sync-protect"></a>

Add a Sync password: the vault becomes end-to-end and the server forgets its key.

For a vault whose key the server keeps. Reads the new Sync password (8 or more characters) from stdin, wraps the vault key with it and a new recovery key, and drops the server's copy in the same write. Returns the recovery key once: it's the only way in without the password. Needs a sign-in within the last 10 minutes.

```
etude sync protect
```

*writes*

Output: { status, recoveryKey }

```sh
etude sync protect < password-file
```

### etude sync password

<a id="sync-password"></a>

Change the Sync password.

Reads two lines from stdin: the current Sync password (with --recovery, the recovery key instead) and the new one, 8 or more characters. The vault key is wrapped again with the new password; the recovery key, the other devices and what's already synced stay as they are, and nothing is encrypted again. Devices that are already unlocked keep syncing; new devices need the new password. On a Sync server, needs a sign-in within the last 10 minutes.

```
etude sync password [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--recovery` | boolean | The first line is the recovery key instead of the current password. |

Output: { status }

```sh
etude sync password < current-and-new
etude sync password --recovery < recovery-key-and-new
```

### etude sync unprotect

<a id="sync-unprotect"></a>

Remove the Sync password: the server keeps the vault key, so it's no longer end-to-end.

New devices then sync after signing in, with no password, and whoever runs the server can read the collection. The Sync password and recovery key stop working. Needs this device unlocked and a sign-in within the last 10 minutes.

```
etude sync unprotect [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { status }

```sh
etude sync unprotect --yes
```

### etude sync now

<a id="sync-now"></a>

Push pending encrypted changes and merge remote changes.

Syncs the collection, then the media files, and exits when both are done. A media failure exits with its error after the collection is already in step; the next sync tries the files again. On a Sync server, exits 7 (`sync_required`) when Sync isn't active on the account; nothing local changes.

```
etude sync now
```

*writes*

Output: Sync status

### etude sync off

<a id="sync-off"></a>

Sign out and remove this device's saved Sync key; keep local content.

```
etude sync off
```

*writes*

Output: Sync status

## share

Share Notebook folders and pages with other Etude accounts, end-to-end encrypted.

### etude share list

<a id="share-list"></a>

Shared spaces on this device and invites waiting for you.

Reads the server's list first when signed in (new invites, roles, removed access), without syncing notes. A space whose access was removed stays here as a read-only copy (`status` "removed") until you leave it.

```
etude share list
```

*read-only*

Output: { signedIn, email, server, waiting, received, spaces: [{ id, rootId, name, role, status, owner, lastSync, error, pending }], invites: [{ spaceId, memberId, role, owner, name, created }] }

### etude share create

<a id="share-create"></a>

Share a folder or page: everything under it syncs with the people you invite.

Needs Etude Sync on your account (the people you invite don't). Shared folders don't nest. Makes this account's sharing identity on first use; nothing to save or type.

```
etude share create <note>
```

*writes*

| Argument | Description |
| --- | --- |
| `note` | The folder or page (id or path). |

Output: { space }

```sh
etude share create 'Algorithms'
```

### etude share invite

<a id="share-invite"></a>

Invite someone by email to view or edit a shared space.

They get an email and see the invite at the top of Notes once they sign in with that address. Owners and editors can invite.

```
etude share invite <space> <email> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |
| `email` | Their email address. |

| Flag | Type | Description |
| --- | --- | --- |
| `--role <VALUE>` | string | edit (default) or view. |

Output: { member: { id, email, role, status, hasKey } }

```sh
etude share invite 'Algorithms' alex@example.com --role view
```

### etude share members

<a id="share-members"></a>

The people in a shared space and their roles.

```
etude share members <space>
```

*read-only*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |

Output: { members: [{ id, email, name, role, status, hasKey }] }

### etude share role

<a id="share-role"></a>

Change someone's role (owner only).

```
etude share role <space> <email> <role>
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |
| `email` | Their email address (or member id). |
| `role` | edit or view. |

Output: { member }

### etude share remove

<a id="share-remove"></a>

Remove someone from a shared space (owner only); the key is replaced so they can't read what comes next.

```
etude share remove <space> <email>
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |
| `email` | Their email address (or member id). |

Output: { ok, removed }

### etude share accept

<a id="share-accept"></a>

Accept an invite: the shared folder appears in your Notes and syncs.

```
etude share accept <space> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | The invite's space id (spc_…), from `share list`. |

| Flag | Type | Description |
| --- | --- | --- |
| `--parent <VALUE>` | string | Put it inside this folder (id or path) instead of at the top. |

Output: { space, rootId }

### etude share decline

<a id="share-decline"></a>

Decline an invite.

```
etude share decline <space>
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | The invite's space id (spc_…). |

Output: { ok }

### etude share leave

<a id="share-leave"></a>

Leave a shared space; its notes stay here as your own. Also drops a removed copy's link.

```
etude share leave <space>
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |

Output: { ok, rootId }

### etude share stop

<a id="share-stop"></a>

Stop sharing (owner): the space is deleted from the server for everyone; your notes stay here.

```
etude share stop <space>
```

*writes*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |

Output: { ok, rootId }

### etude share sync

<a id="share-sync"></a>

Sync every shared space now: pull what others changed, send what changed here.

```
etude share sync
```

*writes*

Output: share list's status

### etude share who

<a id="share-who"></a>

Who's in your shared spaces right now, and on which page.

Other people's devices that said they were here in the last 40 seconds (your own device is left out). With a note, only its space, and `here` marks the people on that very note; with a space id, that space; with nothing, every space. What page they're on travels encrypted; the server only knows they're in the space.

```
etude share who [ref]
```

*read-only*

| Argument | Description |
| --- | --- |
| `ref` (optional) | A note (id or path) or a space id (spc_…). |

Output: { people: [{ space, email, name, color, note, title, kind, sel, block, typing, at, here }] }

```sh
etude share who
etude share who 'Algorithms/Week 1'
```

### etude share activity

<a id="share-activity"></a>

How active each person in a shared space is: last seen, last edit, edits this week and month, and a 14-day strip.

Counted by the server from when and by whom changes were sent (it can't read them). An edit is one change sent; typing a paragraph is a few. `days` are UTC days, oldest first, each with edits per account id.

```
etude share activity <space>
```

*read-only*

| Argument | Description |
| --- | --- |
| `space` | Shared space id (spc_…), or a note in it (id or path). |

Output: { members: [{ memberId, accountId, email, name, color, lastSeen, lastEdit, edits7d, edits30d, editsTotal }], days: [{ day, edits }] }

```sh
etude share activity 'Algorithms'
```

## account

Etude account: sign-in, devices, Sync subscription, purchased decks and selling on the paid Market.

### etude account status

<a id="account-status"></a>

Server, sign-in state, account, Sync plan and storage.

```
etude account status
```

*read-only*

Output: { server, offering, signedIn, email, me, billing, vault }

### etude account server

<a id="account-server"></a>

Show or change the Etude server this install uses (default https://sync.etude.study, or $ETUDE_CLOUD_URL).

```
etude account server [url]
```

*writes*

| Argument | Description |
| --- | --- |
| `url` (optional) | Server address. Empty string goes back to the default. |

Output: { server }

```sh
etude account server
etude account server http://localhost:4870
```

### etude account signin

<a id="account-signin"></a>

Email a one-time 6-digit sign-in code (valid 15 minutes).

```
etude account signin <email>
```

*writes*

| Argument | Description |
| --- | --- |
| `email` | Account email. |

Output: { ok, server, email }

### etude account verify

<a id="account-verify"></a>

Redeem the 6-digit code from the sign-in email. When already signed in, it re-confirms this device.

The code goes with the address from the last `account signin` (or --email). Spaces are fine (`482 913`). A long token from the email's link works too. A code allows 5 wrong tries, then ask for a new one.

```
etude account verify <code> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `code` | The 6-digit code from the email (or the link's token). |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Name for this device. |
| `--email <VALUE>` | string | The address the code was sent to, if not the last `account signin`. |

Output: { reauth, email, secondStep? } (secondStep: { methods }: two-step sign-in is on; finish with `account second-factor`)

```sh
etude account signin you@example.com
etude account verify "482 913"
```

### etude account second-factor

<a id="account-second-factor"></a>

Finish an email sign-in with two-step sign-in on: the code from the authenticator app, or a recovery code.

When `account verify` answers `secondStep`, run this within 10 minutes. The 6-digit code goes as the argument; a recovery code goes on stdin with --recovery (it works once, and stdin keeps it out of shell history). 5 wrong codes, then sign in by email again.

```
etude account second-factor [code] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `code` (optional) | The 6-digit code the authenticator app shows for Etude. |

| Flag | Type | Description |
| --- | --- | --- |
| `--recovery` | boolean | Read a recovery code from stdin instead. |

Output: { reauth, email }

```sh
etude account verify "482 913"
etude account second-factor 123456
etude account second-factor --recovery < recovery-code
```

### etude account two-factor

<a id="account-two-factor"></a>

Two-step sign-in: whether it's on, the authenticator, and recovery codes left.

```
etude account two-factor
```

*read-only*

Output: { enabled, since, authenticator, authenticatorAdded, recoveryCodesLeft, passkeys }

### etude account authenticator

<a id="account-authenticator"></a>

Start adding an authenticator app: a new key, its otpauth:// link and a QR code. Confirm with `account authenticator-confirm`.

Needs a sign-in on this device within 10 minutes. Add the key (or the link, or the QR code saved with --qr) to the app, then confirm with the code it shows within 30 minutes. An authenticator already in use keeps working until the new one is confirmed.

```
etude account authenticator [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--qr <FILE>` | string | Also write the QR code to this SVG file. |

Output: { secret, uri, qrSvg, expiresIn } (with --qr: { secret, uri, expiresIn, written })

```sh
etude account authenticator --qr etude-qr.svg
etude account authenticator-confirm 123456
etude account two-factor-on
```

### etude account authenticator-confirm

<a id="account-authenticator-confirm"></a>

Confirm the authenticator being added with a code it shows. It replaces the one in use.

```
etude account authenticator-confirm <code>
```

*writes*

| Argument | Description |
| --- | --- |
| `code` | The 6-digit code from the app. |

Output: two-factor status

### etude account authenticator-remove

<a id="account-authenticator-remove"></a>

Remove the authenticator app. Not while two-step sign-in is on (turn it off first).

```
etude account authenticator-remove [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: two-factor status

### etude account two-factor-on

<a id="account-two-factor-on"></a>

Turn on two-step sign-in: email sign-ins then also ask for the authenticator code. Returns 10 recovery codes, once.

Needs a confirmed authenticator (`account authenticator`) and a sign-in on this device within 10 minutes. Save the recovery codes somewhere safe: each one signs in once if the authenticator is lost. Passkeys still sign in on their own. The account's address gets a notice.

```
etude account two-factor-on
```

*writes*

Output: { enabled, …, recoveryCodes }

### etude account two-factor-off

<a id="account-two-factor-off"></a>

Turn off two-step sign-in. Removes the authenticator and the recovery codes.

Needs a sign-in on this device within 10 minutes. The account's address gets a notice.

```
etude account two-factor-off [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { enabled, …, recoveryCodes: null }

### etude account recovery-codes

<a id="account-recovery-codes"></a>

Make 10 new recovery codes, shown once. The old ones stop working.

Needs two-step sign-in on and a sign-in on this device within 10 minutes.

```
etude account recovery-codes [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { enabled, …, recoveryCodes }

### etude account signout

<a id="account-signout"></a>

Sign this device out of the account. Local data stays.

```
etude account signout
```

*writes*

Output: { signedIn }

### etude account name

<a id="account-name"></a>

The name people see beside your Market comments.

Without a name, comments show "Etude learner". Up to 80 characters; an empty string clears it. The email is never shown.

```
etude account name <name>
```

*writes*

| Argument | Description |
| --- | --- |
| `name` | Display name. |

Output: { id, email, displayName, … }

```sh
etude account name "Ana"
```

### etude account devices

<a id="account-devices"></a>

Devices signed in to the account.

```
etude account devices
```

*read-only*

Output: { devices: [{ id, name, via, created, lastSeen, current }] }

### etude account revoke

<a id="account-revoke"></a>

Sign a device out. Another device needs a sign-in on this one within 10 minutes.

```
etude account revoke <device>
```

*writes*

| Argument | Description |
| --- | --- |
| `device` | Device id. |

Output: { ok }

### etude account passkeys

<a id="account-passkeys"></a>

Passkeys on the account (add them in Settings → Account; the browser holds them).

```
etude account passkeys
```

*read-only*

Output: { passkeys }

### etude account email

<a id="account-email"></a>

Start an email change: a link goes to the new address. Needs a recent sign-in.

```
etude account email <email>
```

*writes*

| Argument | Description |
| --- | --- |
| `email` | New address. |

Output: { ok, expiresIn }

### etude account email-confirm

<a id="account-email-confirm"></a>

Confirm an email change with the code from the link.

```
etude account email-confirm <code>
```

*writes*

| Argument | Description |
| --- | --- |
| `code` | Code from the link. |

Output: { ok, email }

### etude account export

<a id="account-export"></a>

Download everything the server holds about the account (JSON).

```
etude account export [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <FILE>` | string | Write it to this file instead of stdout. |

Output: the export, or { written }

### etude account delete

<a id="account-delete"></a>

Delete the account on the server: devices, passkeys, the Sync vault, purchases. Orders stay anonymized for tax. Local data stays.

Needs a sign-in on this device within the last 10 minutes (`account signin` + `account verify`), the account's email as --confirm, and --yes.

```
etude account delete [flags]
```

*writes · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `--confirm <VALUE>` | string | The account's email address. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { ok, deleted }

### etude account subscribe

<a id="account-subscribe"></a>

A checkout link for Etude Sync (Basic, Plus or Max; monthly or yearly). Open it in a browser.

```
etude account subscribe [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--tier <VALUE>` | string | Plan tier: basic (2 GB, 5k credits/mo), plus (20 GB, 20k credits/mo) or max (100 GB, 60k credits/mo). Default: basic. |
| `--yearly` | boolean | The yearly plan instead of monthly. |

Output: { url, id, plan, tier }

### etude account credits

<a id="account-credits"></a>

Show your Etude AI credit balance, or create a checkout link to buy a prepaid credit pack (10k or 50k credits).

```
etude account credits [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--buy <VALUE>` | string | Buy a prepaid credit pack: 10k (US$5) or 50k (US$20). |

Output: AI credit status, or { url, id, pack, credits }

### etude account billing

<a id="account-billing"></a>

A link to manage the Sync subscription (cancel, card, invoices).

```
etude account billing
```

*read-only*

Output: { url }

### etude account market

<a id="account-market"></a>

Paid decks on the server's Market, with price and whether you own them.

```
etude account market
```

*read-only*

Output: { entries: [{ id, name, price, currency, listing, owned, installed }] }

### etude account buy

<a id="account-buy"></a>

A checkout link for a paid deck. Open it in a browser. A creator's deck is sold only to buyers with a billing address in the server's countries (`marketRules.buyerCountries` in `account status`, Canada and the US by default); a payment from anywhere else is refunded and gives no deck.

```
etude account buy <listing>
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

Output: { url, id, price, fee, currency }

### etude account library

<a id="account-library"></a>

Decks you bought, with the latest approved version and whether it's installed here (with Sync, not when its items were deleted: install it again). Decks that were refunded or disputed are listed apart and leave this collection: their items, cards, history, card types and media.

```
etude account library
```

*writes*

Output: { library: [{ listing, slug, name, version, installed: installed|update|null }], revoked: [{ listing, slug, name, reason, at }], changes: { removed: [name], unlocked: [name] } }

### etude account install

<a id="account-install"></a>

Install or update a purchased deck in this collection.

```
etude account install <listing> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

| Flag | Type | Description |
| --- | --- | --- |
| `--immediate-access` | boolean | Needed for the first download of a deck sold by Etude: you want it delivered now and understand that, once it's delivered, you can no longer cancel the purchase where the law allows that (as in the EU and the UK). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { entry, result, ids, report, remap? }

### etude account creator

<a id="account-creator"></a>

Your seller profile on the paid Market, or null.

```
etude account creator
```

*read-only*

Output: { country, displayName, stripeAccount, chargesEnabled, payoutsEnabled, detailsSubmitted, setupRequired } | null (setupRequired: set up again with `account sell`)

### etude account sell

<a id="account-sell"></a>

Start selling (or set up again): creates your own Stripe account, the one you sell through, and returns the Stripe onboarding link.

```
etude account sell [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--country <VALUE>` | string | Two-letter country where you live or your business is registered (US, CA, GB, EEA, CH). |
| `--name <VALUE>` | string | Name shown as the author. |

Output: { creator, url }

### etude account listings

<a id="account-listings"></a>

Your listings with status, versions and review notes.

```
etude account listings
```

*read-only*

Output: { listings }

### etude account list-deck

<a id="account-list-deck"></a>

Put a deck from this collection up for sale: draft listing, cover, version 1.0.0. Submit it for review afterwards.

```
etude account list-deck <deck> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--price <VALUE>` | string | Price in US dollars (at least 5). |
| `--name <VALUE>` | string | Listing name (default: the deck's). |
| `--description <VALUE>` | string | What buyers get. |
| `--tag <VALUE> (repeatable)` | string | Tag (repeatable). |
| `--cover <FILE>` | string | Cover image (.webp, .png or .jpg, ≤ 600 KB). |

Output: the listing

```sh
etude account list-deck "Pharmacology" --price 12 --cover cover.webp --description "…"
```

### etude account update-listing

<a id="account-update-listing"></a>

Upload the deck again as the next version. Buyers get it after review.

```
etude account update-listing <listing> <deck> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |
| `deck` | Deck name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--changelog <VALUE>` | string | What changed. |

Output: the listing

### etude account edit-listing

<a id="account-edit-listing"></a>

Change a listing's Market page: name, description, tags, price, cover. On a deck that has been on sale, the change waits for the Etude team's review and buyers keep the approved page.

```
etude account edit-listing <listing> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | New name. |
| `--description <VALUE>` | string | New description. |
| `--tag <VALUE> (repeatable)` | string | Tag (repeatable; replaces the tags). |
| `--price <VALUE>` | string | New price in US dollars (at least 5). |
| `--cover <FILE>` | string | New cover image (.webp, .png or .jpg, ≤ 600 KB). |

Output: the listing (top-level fields are the approved page; `revision` holds the change waiting for review)

```sh
etude account edit-listing pharmacology-101 --price 15 --description "…"
```

### etude account withdraw-changes

<a id="account-withdraw-changes"></a>

Withdraw a listing's page change that is waiting for review.

```
etude account withdraw-changes <listing>
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

Output: the listing

### etude account submit

<a id="account-submit"></a>

Send a listing for review.

```
etude account submit <listing>
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

Output: the listing

### etude account hide

<a id="account-hide"></a>

Take a listing off sale. Buyers keep it.

```
etude account hide <listing>
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id (lst_…) or slug. |

Output: the listing

### etude account sales

<a id="account-sales"></a>

Your sales and earnings (after Etude's 20% fee).

```
etude account sales
```

*read-only*

Output: { sales, totals: { count, gross, earnings } }

### etude account review

<a id="account-review"></a>

Admins: listings waiting for review (new decks, versions and page changes). Review page changes on the server's /account/admin/review screen.

```
etude account review
```

*read-only*

Output: { queue }

### etude account approve

<a id="account-approve"></a>

Admins: approve a listing's pending versions; it goes live.

```
etude account approve <listing> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--notes <VALUE>` | string | Note to the creator. |

Output: the listing

### etude account reject

<a id="account-reject"></a>

Admins: turn down a listing's pending versions with a reason.

```
etude account reject <listing> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--notes <VALUE>` | string | Why (sent to the creator). |

Output: the listing

### etude account apple-product

<a id="account-apple-product"></a>

Admins: sell a deck Etude sells itself in the iPhone app too, as this App Store non-consumable product.

Create the non-consumable in App Store Connect first; the App Store sets its price. Only decks Etude sells itself qualify, and each product id goes to one deck. `none` stops selling the deck in the iPhone app. Like approve, it needs a recent sign-in.

```
etude account apple-product <listing> <product>
```

*writes*

| Argument | Description |
| --- | --- |
| `listing` | Listing id. |
| `product` | App Store product id, or none. |

Output: { listing, appleProductId }

```sh
etude account apple-product lst_… study.etude.deck.pharmacology
etude account apple-product lst_… none
```

## theme

Themes: pick the app's colors, or make your own with CSS variables and extra CSS.

### etude theme list

<a id="theme-list"></a>

Every theme, built-in first, with which one is selected.

```
etude theme list
```

*read-only*

Output: array of { id, name, scheme, builtin, selected, accent, background, css (length of extra CSS) }

### etude theme show

<a id="theme-show"></a>

A theme's variables and extra CSS. Without an id, the selected theme.

```
etude theme show [id] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` (optional) | Theme id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--css` | boolean | Print the compiled stylesheet as text instead of JSON. |

Output: { id, name, scheme, vars, css?, base?, builtin, selected }, or CSS text with --css

```sh
etude theme show
etude theme show paper
etude theme show my-theme --css
```

### etude theme set

<a id="theme-set"></a>

Use a theme in the app (every device; open pages pick it up on their next load).

```
etude theme set <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Theme id (see `etude theme list`). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { selected, theme: { id, name, scheme } }

```sh
etude theme set system
etude theme set night
etude theme set paper
```

### etude theme create

<a id="theme-create"></a>

Make a custom theme from an existing one, changing variables and adding CSS.

Starts from --from (default: the selected theme) and applies --var pairs and --css on top. Variables: --background, --card, --popover, --muted, --secondary, --accent, --foreground, --card-foreground, --popover-foreground, --muted-foreground, --secondary-foreground, --accent-foreground, --border, --input, --ring, --destructive, --highlight, --card-highlight, --success, --warning, --danger, --again, --hard, --good, --easy, --new, --learn, --review, --chart-1, --chart-2, --chart-3, --chart-4, --chart-5, --sidebar, --sidebar-foreground, --sidebar-accent, --sidebar-accent-foreground, --sidebar-border, --sidebar-primary, --sidebar-primary-foreground, --sidebar-ring, --radius, --font-sans, --font-mono. Any other --name is accepted too and can be used from the extra CSS.

```
etude theme create [id] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` (optional) | Lowercase slug for the new theme. Omit to derive one from --name. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Display name. Defaults to the id. |
| `--from <THEME>` | string | Theme to copy. Default: the selected theme. |
| `--var <NAME=VALUE> (repeatable)` | string | Set a CSS variable, name=value (e.g. highlight=oklch(0.7 0.15 200)). The leading -- is optional. |
| `--css <CSS>` | string | Extra CSS rules for the app (`-` reads stdin). Remote @import and url() are removed. |
| `--css-file <PATH>` | string | Read the extra CSS from a file. |
| `--scheme <dark\|light>` | string | Light or dark (sets the browser's color-scheme for form controls and scrollbars). |
| `--use` | boolean | Also select the new theme. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { theme, removed (CSS that was stripped), selected }

```sh
etude theme create ocean --name "Ocean" --from midnight --var highlight="oklch(0.75 0.12 210)" --use
etude theme create big-cards --css-file big.css
```

### etude theme edit

<a id="theme-edit"></a>

Change a custom theme: name, scheme, variables or extra CSS.

```
etude theme edit <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Custom theme id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | New display name. |
| `--var <NAME=VALUE> (repeatable)` | string | Set a CSS variable, name=value (e.g. highlight=oklch(0.7 0.15 200)). The leading -- is optional. |
| `--css <CSS>` | string | Extra CSS rules for the app (`-` reads stdin). Remote @import and url() are removed. |
| `--css-file <PATH>` | string | Read the extra CSS from a file. |
| `--scheme <dark\|light>` | string | Light or dark (sets the browser's color-scheme for form controls and scrollbars). |
| `--unset-var <NAME> (repeatable)` | string | Reset a variable to the value of the theme it was made from. |
| `--rename <ID>` | string | Change the id (keeps it selected if it was). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { theme, removed, changed: [variable names and fields] }

```sh
etude theme edit ocean --var radius=0.5rem --var "--good=oklch(0.8 0.15 160)"
etude theme edit ocean --css-file ocean.css
etude theme edit ocean --rename deep-ocean
```

### etude theme delete

<a id="theme-delete"></a>

Delete a custom theme. If it was selected, the app goes back to System (Snow or Night, following the device).

```
etude theme delete <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Custom theme id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted, selected }

```sh
etude theme delete ocean --yes
```

### etude theme export

<a id="theme-export"></a>

Write a theme as JSON to share or back up.

```
etude theme export [id] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` (optional) | Theme id. Default: the selected theme. |

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <FILE>` | string | Write to this file instead of stdout. |
| `--force` | boolean | Overwrite an existing --out file. |

Output: { etudeTheme: 1, id, name, scheme, vars, css? }, or { written, id } with --out

```sh
etude theme export ocean -o ocean.theme.json
etude theme export > current.theme.json
```

### etude theme import

<a id="theme-import"></a>

Add a theme from a JSON file made by `theme export` (or the app's Export).

A theme whose id is taken gets a new id unless --replace is given. Missing variables are filled from Midnight or Daylight, matching the scheme. Remote @import and url() in its CSS are removed.

```
etude theme import <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | Theme file (`-` for stdin). |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <VALUE>` | string | Store it under this id. |
| `--replace` | boolean | Overwrite a custom theme with the same id. |
| `--use` | boolean | Also select it. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { theme, removed, created, selected }

```sh
etude theme import ocean.theme.json --use
cat t.json | etude theme import -
```

## pack

Packs: JSON files with decks, presets, tags, types and items (import, export, check, scaffold).

### etude pack import

<a id="pack-import"></a>

Add or update everything in one or more packs. Idempotent: items match by id and keep their scheduling.

Each pack runs in one transaction: if any item fails, nothing from that pack is written. With --dry-run the import runs and is rolled back, so the report shows exactly what would be created, updated or left unchanged. Run `etude pack check` first for generator and field checks across many seeds.

```
etude pack import <files...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `files...` | Pack files; `-` reads one pack from stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: array of { file, presets, decks, types: { created, updated, unchanged }, items: { created, updated, unchanged }, tags, errors }; with --dry-run, { dryRun: true, reports: [that array] }

```sh
etude pack import course.pack.json --dry-run
etude pack import course.pack.json
```

### etude pack export

<a id="pack-export"></a>

Write a pack of the items in a scope, with their decks, presets, tag instructions and custom types. Scheduling is not included.

```
etude pack export [flags]
```

*writes*

| Flag | Type | Description |
| --- | --- | --- |
| `--deck <NAME>` | string | Limit to this deck and its subdecks. |
| `--query <SEARCH>` | string | Limit to cards matching a search (see `Search language`). Also `--q`. |
| `--name <VALUE>` | string | Pack name. |
| `-o, --out <FILE>` | string | Write to this file instead of stdout. |
| `--force` | boolean | Overwrite an existing --out file. |

Output: the pack, or { written, items, decks, types } with --out

```sh
etude pack export --deck "Networks" -o net.pack.json
etude pack export > everything.pack.json
```

### etude pack check

<a id="pack-check"></a>

Validate pack files without a database: structure per type, ids, and every generator over many seeds. Exits 4 on errors.

Custom types defined in the pack are validated too. Items of types that exist only in your collection are accepted with --known-types (or --with-db).

```
etude pack check <files...> [flags]
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `files...` | Pack files (`-` for stdin). |

| Flag | Type | Description |
| --- | --- | --- |
| `--seeds <N>` | number | Seeds to run each generator with. Default `200`. |
| `--known-types <VALUE> (repeatable)` | string | Type ids that exist outside the pack. |
| `--with-db` | boolean | Also accept every type in the collection. |

Output: { ok, files: [{ file, ok, items, generated, types, errors, warnings }] }

```sh
etude pack check course.pack.json
etude pack check *.pack.json --seeds 1000
```

### etude pack new

<a id="pack-new"></a>

Write a starter pack with one valid item of each built-in type, to edit.

```
etude pack new [file] [flags]
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `file` (optional) | Output file (default: stdout). |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <VALUE>` | string | Pack name. Default `"My pack"`. |
| `--deck <VALUE>` | string | Top deck. Default `"My pack"`. |
| `--prefix <VALUE>` | string | Item id and tag prefix. Default `"mypack"`. |
| `--force` | boolean | Overwrite the file. |

```sh
etude pack new physics.pack.json --deck "Physics" --prefix phys
```

## anki

Anki: bring an .apkg or .colpkg collection in (types, decks, items, cards, media, history).

### etude anki import

<a id="anki-import"></a>

Import an Anki package: card types, presets, decks, items, cards, media and review history.

Item ids come from the note guid, so importing the same package again updates its items instead of duplicating them: progress made in Etude is kept and reviews aren't imported twice. Each notetype becomes a card type (`anki-<name>`), each deck config a preset, and `::` in deck and tag names keeps its hierarchy. Imported cards keep Anki's due dates and FSRS memory state. With --dry-run the report says what would change and nothing is written. Filtered decks are skipped and their cards land in their home deck.

```
etude anki import <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | An .apkg or .colpkg exported by Anki (legacy or current format). |

| Flag | Type | Description |
| --- | --- | --- |
| `--no-scheduling` | boolean | Content only: every card starts new, with no review history or due dates. |
| `--deck-prefix <DECK>` | string | Nest every imported deck under this one. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { format, dryRun, scheduling, types: { created, updated, unchanged }, presets: { created, updated, unchanged }, decks, items: { created, updated, unchanged }, cards, reviews, read: { notes, cards, reviews }, media: { files, bytes }, skipped: [{ what, name, reason }] }

```sh
etude anki import spanish.apkg --dry-run
etude anki import spanish.apkg
etude anki import backlog.colpkg --deck-prefix "Anki"
```

### etude anki cloze

<a id="anki-cloze"></a>

Rewrite Anki cloze markers in the built-in cloze syntax: `{{c1::answer::hint}}` becomes `{{answer::hint}}`.

For moving an imported Anki cloze note to the built-in `cloze` type. Every hint is kept, including one that repeats the answer: such a hint is often the form to change (a word to decline or conjugate), and without it the blank can't be answered. All of a note's clozes (`c1`, `c2`, …) become blanks of the one card the built-in type makes; a marker nested in an answer becomes its text. Only the markers change: convert any HTML in the field yourself.

```
etude anki cloze <text> [flags]
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `text` | Text with Anki cloze markers; `-` reads stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--slash-alternatives` | boolean | Accept each word of an answer like `in/into`, or the whole: `{{in\|into\|in/into}}`. |

Output: { text, blanks }

```sh
etude anki cloze 'The {{c1::nucleus}} holds the {{c2::DNA::molecule}}.'
etude item show anki-1a2b | jq -r .fields.Text | etude anki cloze - --slash-alternatives
```

## media

Media copied into the collection's own folder.

### etude media path

<a id="media-path"></a>

Show the collection's media folder.

```
etude media path
```

*read-only*

Output: { path }

```sh
etude media path
```

### etude media prune

<a id="media-prune"></a>

Delete media files nothing in the collection names any more.

A file counts as used when any field, template, deck or tag text, setting, past attempt or conversation mentions its name, or a page, Markdown or web file in a folder the Notebook opens on this computer does (its trash included). While one of those folders isn't there (a drive not plugged in), nothing is pruned. Hidden files, files without an extension, names starting with `_` (Anki's mark for files a template loads itself) and files changed in the last hour are kept. On a synced collection the files also go from your other devices at their next sync, unless one of them still uses a file: then it comes back here. Deleted files can't be restored from database backups; preview with --dry-run.

```
etude media prune [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { count, bytes, files: [{ path, bytes }], dryRun }

```sh
etude media prune --dry-run
etude media prune --yes
```

### etude media add

<a id="media-add"></a>

Copy an image, audio or video file into the collection's media folder.

The original stays intact. Identical files share a copy. Files may be up to 100 MiB. Insert the returned URL into a card field; the card then works even if the original is moved or deleted.

```
etude media add <file> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `file` | Local path or file:// URL. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { name, file, path, url, mime, kind, bytes, created, dryRun }

```sh
etude media add ~/Pictures/diagram.png
etude media add ./pronunciation.mp3 --dry-run
```

## market

Market: browse, install and publish shared themes, decks, courses, card types and plugins.

### etude market list

<a id="market-list"></a>

Entries in the market, most downloaded first, with whether each is installed here. Entries by authors you hid are left out.

```
etude market list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <theme\|deck\|type\|plugin\|course>` | string | theme, deck, type, plugin or course. |
| `--query <WORDS>` | string | Only entries whose name, description, author or tags contain these words. Also `--q`. |
| `--refresh` | boolean | Skip the one-minute cache of the index. |
| `--all` | boolean | Include entries by authors you hid (`market hide-author`). |
| `--sort <popular\|liked\|new\|name>` | string | popular (most downloads, the default), liked (most likes), new (latest update) or name (A to Z). Counts come from the Etude server and only exist for the default market; without them the index order stays. |
| `--url <URL>` | string | Read the market from this URL or folder instead of the configured one (`settings set market.url=…`). |

Output: array of { id, kind, name, description, author, tags, version, updated, bytes, downloads, likes, installed: installed|update|null } (downloads and likes are null when the counts couldn't be read)

```sh
etude market list
etude market list --kind deck --sort new
etude market list -q "japanese"
```

### etude market coming-soon

<a id="market-coming-soon"></a>

Decks the catalog lists as coming soon: names, descriptions and previews, nothing to install yet.

Read from the catalog's coming-soon.json. A catalog without the file has none. Entries that don't pass the checks are left out and listed in `problems`.

```
etude market coming-soon [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--refresh` | boolean | Skip the one-minute cache. |
| `--url <URL>` | string | Read the market from this URL or folder instead of the configured one (`settings set market.url=…`). |

Output: { entries: [{ id, kind: deck, name, tagline, description, tags, facts, parts, cover, media }], problems: string[] }

```sh
etude market coming-soon
etude market coming-soon --url ./my-market
```

### etude market show

<a id="market-show"></a>

One entry: its details from the index and what it contains.

```
etude market show <id> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Entry id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <theme\|deck\|type\|plugin\|course>` | string | theme, deck, type, plugin or course. |
| `--url <URL>` | string | Read the market from this URL or folder instead of the configured one (`settings set market.url=…`). |
| `--content` | boolean | Download the entry and print the whole file. |

Output: { id, kind, name, …, summary, installed } or the entry file with --content

```sh
etude market show dusk-rose
etude market show morse-code --content
```

### etude market install

<a id="market-install"></a>

Add an entry to your collection. Installing again updates it; decks keep your scheduling.

A theme becomes a custom theme (it gets a new id if yours already uses the published one). A deck or card type is imported as a pack: items match by id, so reinstalling updates content and keeps review history. With Sync, an item whose id was deleted (you deleted the deck, here or on another device) comes back under a fresh id, `<id>.r1` or the next free one: `remap` lists them, and the install record keeps them so updates follow. With --file, installs a local entry file instead of one from the market.

```
etude market install [id] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` (optional) | Entry id (omit with --file). |

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <theme\|deck\|type\|plugin\|course>` | string | theme, deck, type, plugin or course. |
| `--url <URL>` | string | Read the market from this URL or folder instead of the configured one (`settings set market.url=…`). |
| `--file <FILE>` | string | Install this entry file (`-` for stdin). |
| `--use` | boolean | Themes: also select it. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { entry, result: created|updated|unchanged, ids, dryRun, report, remap?: { packId: id } }

```sh
etude market install dusk-rose --use
etude market install morse-code --dry-run
etude market install --file my-deck.json
```

### etude market installed

<a id="market-installed"></a>

What you installed from the market, with what each put in your collection.

```
etude market installed
```

*read-only*

Output: array of { id, kind, name, version, updated, at, ids, remap? }

### etude market forget

<a id="market-forget"></a>

Stop tracking an installed entry. What it added stays in your collection; delete that with `theme delete`, `deck delete` or `type delete`.

```
etude market forget <id>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Entry id. |

Output: { forgot: id }

### etude market hide-author

<a id="market-hide-author"></a>

Hide everything from one author: their entries leave every Market list, in the app and in `market list`. Synced with your settings.

Installed entries stay installed and keep showing under Yours. `market show-author` undoes it; Settings → Privacy lists who you hid.

```
etude market hide-author <author...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `author...` | The author's name, as their entries show it (any case). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { author, hidden: true, hiddenAuthors: string[] }

```sh
etude market hide-author "Jane Doe"
```

### etude market show-author

<a id="market-show-author"></a>

Show an author's entries in the Market again.

```
etude market show-author <author...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `author...` | The author's name, as their entries show it (any case). |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { author, hidden: false, hiddenAuthors: string[] }

```sh
etude market show-author "Jane Doe"
```

### etude market hidden-authors

<a id="market-hidden-authors"></a>

The Market authors you hid, oldest first.

```
etude market hidden-authors
```

*read-only*

Output: { hiddenAuthors: [{ author, since }] }

### etude market publish

<a id="market-publish"></a>

Share a theme, deck or card type: opens a pull request on the market repository with your GitHub account.

Needs the GitHub CLI signed in (`gh auth login`). Etude forks the market repository if you can't push to it, adds the entry file on a new branch and opens a pull request; it shows up for everyone once it's merged. Decks are shared without your review history. With -o the entry file is written and nothing is sent. --dry-run builds and checks the file and prints where it would go.

```
etude market publish <ref> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `ref` | Theme id, deck name, or type id in your collection. |

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <theme\|deck\|type\|plugin\|course>` | string | theme, deck, type, plugin or course. |
| `--id <SLUG>` | string | Entry id in the market (default: from the name). |
| `--name <TEXT>` | string | Name shown in the market (default: the theme's, deck's or type's). |
| `--description <TEXT>` | string | A few lines on what it is and who it's for. |
| `--author <NAME>` | string | How you want to be credited. Default: your GitHub login. |
| `--tag <TAG> (repeatable)` | string | A tag (repeatable). |
| `--version <TEXT>` | string | Version label; bump it when you publish an update. |
| `--examples <N>` | number | Card types: how many of your items of the type go along as examples. Default `3`. |
| `-o, --out <FILE>` | string | Write the entry file here instead of publishing. |
| `--force` | boolean | Overwrite an existing --out file. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { url, number, branch, repo, fork, path, updated } or { written } with --out, or { dryRun, path, bytes, entry, manualUrl }

```sh
etude market publish my-theme --kind theme --tag dark
etude market publish "Japanese::Kana" --kind deck --description "All 92 kana, both ways"
etude market publish morse --kind type -o morse.json
```

### etude market check

<a id="market-check"></a>

Validate market entry files without a database. Exits 4 on problems.

```
etude market check <files...>
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `files...` | Entry files. |

Output: { ok, files: [{ file, ok, errors }] }

```sh
etude market check entries/themes/*.json
```

### etude market index

<a id="market-index"></a>

For the market repository: check every file under entries/ (each deck and type is dry-run imported) and write index.json.

```
etude market index <dir> [flags]
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `dir` | The market repository checkout. |

| Flag | Type | Description |
| --- | --- | --- |
| `--repo <OWNER/NAME>` | string | owner/name recorded in the index. |
| `--check` | boolean | Only check; don't write index.json. |

Output: { ok, entries, problems: [{ path, errors }], written? }

```sh
etude market index .
etude market index . --check
```

### etude market stats

<a id="market-stats"></a>

Likes, dislikes, downloads and comment counts: one entry (with your vote when signed in), or every entry that has any.

```
etude market stats [key]
```

*read-only*

| Argument | Description |
| --- | --- |
| `key` (optional) | The entry: deck/<id>, theme/<id>, type/<id> or paid/<listing id>. |

Output: { key, likes, dislikes, downloads, comments, myVote? } or { entries: { [key]: { likes, dislikes, downloads, comments } } }

```sh
etude market stats
etude market stats deck/countries-of-the-world
```

### etude market vote

<a id="market-vote"></a>

Like or dislike an entry, or take your vote back. One vote per account.

```
etude market vote <key> <vote>
```

*writes*

| Argument | Description |
| --- | --- |
| `key` | The entry: deck/<id>, theme/<id>, type/<id> or paid/<listing id>. |
| `vote` | like, dislike or none. |

Output: { key, likes, dislikes, downloads, comments, myVote }

```sh
etude market vote deck/periodic-table like
etude market vote theme/nord none
```

### etude market comments

<a id="market-comments"></a>

Comments on an entry, newest first, 20 at a time. Signed in, people you blocked are left out.

```
etude market comments <key> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `key` | The entry: deck/<id>, theme/<id>, type/<id> or paid/<listing id>. |

| Flag | Type | Description |
| --- | --- | --- |
| `--before <COMMENT-ID>` | string | The page after this one: the previous answer's `next`. |

Output: { key, comments: [{ id, key, body, author: { id, name }, mine, created, edited }], next }

```sh
etude market comments deck/countries-of-the-world
```

### etude market comment

<a id="market-comment"></a>

Post a comment on an entry (up to 2000 characters). It shows under your account's display name right away.

```
etude market comment <key> <text...>
```

*writes*

| Argument | Description |
| --- | --- |
| `key` | The entry: deck/<id>, theme/<id>, type/<id> or paid/<listing id>. |
| `text...` | The comment. |

Output: { comment }

```sh
etude market comment deck/periodic-table "The lanthanide cards are great"
```

### etude market comment-edit

<a id="market-comment-edit"></a>

Change one of your comments.

```
etude market comment-edit <id> <text...>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Comment id (cmt_…). |
| `text...` | The new text. |

Output: { comment }

### etude market comment-delete

<a id="market-comment-delete"></a>

Delete one of your comments.

```
etude market comment-delete <id>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Comment id (cmt_…). |

Output: { ok, deleted }

### etude market report

<a id="market-report"></a>

Report a comment to the Etude team. Three reports from different people hide it until the team decides.

```
etude market report <id> [reason...]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Comment id (cmt_…). |
| `reason...` (optional) | What's wrong with it. |

Output: { ok, counted, hidden }

```sh
etude market report cmt_abc "spam"
```

### etude market block

<a id="market-block"></a>

Stop seeing someone's comments (by the author id a comment shows). Only you stop seeing them.

```
etude market block <author>
```

*writes*

| Argument | Description |
| --- | --- |
| `author` | Author id (au_…). |

Output: { ok, blocked }

### etude market unblock

<a id="market-unblock"></a>

See someone's comments again.

```
etude market unblock <author>
```

*writes*

| Argument | Description |
| --- | --- |
| `author` | Author id (au_…). |

Output: { ok, unblocked }

### etude market blocks

<a id="market-blocks"></a>

People whose comments you blocked.

```
etude market blocks
```

*read-only*

Output: { blocks: [{ authorId, name, created }] }

## course

Courses: interactive courses (course/2 native or course/1 HTML) in your Library.

### etude course list

<a id="course-list"></a>

Installed courses and their progress.

```
etude course list
```

*read-only*

Output: array of installed courses with manifest metadata and progress

```sh
etude course list
```

### etude course bundled

<a id="course-bundled"></a>

List bundled showcase courses available to install.

```
etude course bundled
```

*read-only*

Output: array of bundled showcase courses with install status

```sh
etude course bundled
```

### etude course install-bundled

<a id="course-install-bundled"></a>

Install one or all bundled showcase courses into your Library.

```
etude course install-bundled [id] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` (optional) | Bundled course id (omit with --all to install every bundled course). |

| Flag | Type | Description |
| --- | --- | --- |
| `--all` | boolean | Install all bundled showcase courses. |

Output: { installed: [...] }

```sh
etude course install-bundled calculus-1
etude course install-bundled --all
```

### etude course show

<a id="course-show"></a>

Details, outline and progress of one installed course.

```
etude course show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Course id. |

Output: installed course metadata, progress, and bundled deck status

```sh
etude course show calculus-1
```

### etude course decks

<a id="course-decks"></a>

List bundled quiz decks for an installed course and their live study counts.

```
etude course decks <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Course id. |

Output: array of bundled course decks with installed/due counts

```sh
etude course decks calculus-1
```

### etude course add-deck

<a id="course-add-deck"></a>

Install a course's bundled quiz deck into your Decks library.

```
etude course add-deck <id> <deck>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Course id. |
| `deck` | Bundled deck id. |

Output: { deckName, installed, created, updated, unchanged, totalCards }

```sh
etude course add-deck calculus-1 unit-1-limits
```

### etude course check

<a id="course-check"></a>

Validate a course folder, .html file, or course/1 or course/2 JSON package.

```
etude course check <source>
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `source` | Course folder, .html file, or .json package. |

Output: { ok, format, id, name, version, lessons, media, hash, errors }

```sh
etude course check ./my-course
etude course check ./my-course.html
```

### etude course import

<a id="course-import"></a>

Import a course from a folder (course/2 course.json + media/ or course/1 course.json + index.html), standalone .html, or .json package.

```
etude course import <source> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `source` | Course folder, .html file, or .json package. |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <SLUG>` | string | Override the course slug id. |
| `--name <VALUE>` | string | Override the course title. |
| `--subtitle <VALUE>` | string | Override the course subtitle. |
| `--description <VALUE>` | string | Override the course description. |
| `--author <VALUE>` | string | Override the author name. |
| `--version <VALUE>` | string | Override the version. |
| `--icon <VALUE>` | string | Emoji icon shown in Library. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { course, status: installed|updated|unchanged }

```sh
etude course import ./my-course
etude course import ./intro.html --name 'Intro to DSP'
```

### etude course export

<a id="course-export"></a>

Export an installed course as a course/1 or course/2 JSON package.

```
etude course export <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Course id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-o, --out <FILE>` | string | Write the package to this file instead of stdout. |
| `--force` | boolean | Overwrite an existing --out file. |

Output: { manifest, html, media? } or { written, id, bytes } with --out

```sh
etude course export intro-networking -o intro-networking.course.json
```

### etude course reset

<a id="course-reset"></a>

Reset saved progress for an installed course.

```
etude course reset <id> [flags]
```

*writes · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Course id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude course reset intro-networking --yes
```

### etude course remove

<a id="course-remove"></a>

Remove an installed course and its progress from your Library.

```
etude course remove <id> [flags]
```

*writes · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Course id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude course remove intro-networking --yes
```

## plugin

Plugins: sandboxed extensions for Desktop and Web (install, check, permissions, scaffold).

### etude plugin list

<a id="plugin-list"></a>

Installed plugins and bundled free plugins ready to install.

```
etude plugin list
```

*read-only*

Output: { installed: [...], bundled: [...] }

```sh
etude plugin list
```

### etude plugin show

<a id="plugin-show"></a>

Details, granted permissions, declared styles/layout/screens, and hash of one installed plugin.

```
etude plugin show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Plugin id. |

Output: installed plugin metadata including manifest, permissions, styles, layout, and screens

```sh
etude plugin show pomodoro
etude plugin show interface-studio
```

### etude plugin validate-ui

<a id="plugin-validate-ui"></a>

Validate and sanitize plugin CSS and/or declarative layout JSON without touching disk.

Pass inline values or '-' to read from stdin (no filesystem paths are read). Useful for verifying `ui.style` stylesheets and `ui.layout` JSON against Etude's sanitizer before packaging a plugin.

```
etude plugin validate-ui [flags]
```

*read-only · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--css <CSS\|->` | string | CSS text to sanitize, or '-' to read from stdin. |
| `--layout <JSON\|->` | string | Layout JSON object string to validate, or '-' to read from stdin. |

Output: { ok, sanitized, warnings }

```sh
echo '.lib-row { border: 1px solid var(--border); }' | etude plugin validate-ui --css=-
echo '{"sidebarPosition":"right","density":"compact"}' | etude plugin validate-ui --layout=-
```

### etude plugin check

<a id="plugin-check"></a>

Validate a plugin folder or JSON package (manifest, permissions, static safety checks, SHA-256).

```
etude plugin check <path>
```

*read-only*

| Argument | Description |
| --- | --- |
| `path` | Plugin directory, JSON package, or bundled plugin id. |

Output: { ok, id, version, hash, permissions, errors }

```sh
etude plugin check ./examples/plugins/pomodoro
```

### etude plugin new

<a id="plugin-new"></a>

Create a starter plugin folder with plugin.json, main.js and a floating view.

```
etude plugin new <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Lowercase slug id for the plugin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dir <DIR>` | string | Target directory (default: ./<id>). |
| `--name <VALUE>` | string | Display name. |
| `--author <VALUE>` | string | Author name. |

Output: { dir, files }

```sh
etude plugin new my-timer --dir ./my-timer
```

### etude plugin install

<a id="plugin-install"></a>

Install a plugin from a folder, JSON package, or bundled free plugin id (user-only).

```
etude plugin install <source> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `source` | Folder path, JSON file, or bundled id (e.g. pomodoro). |

| Flag | Type | Description |
| --- | --- | --- |
| `--enable` | boolean | Grant declared permissions and enable immediately. |
| `--hash <SHA256>` | string | Expected SHA-256 hash to verify before installing. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { plugin, status, pausedForPermissions }

```sh
etude plugin install pomodoro --enable
etude plugin install ./my-plugin --enable
```

### etude plugin enable

<a id="plugin-enable"></a>

Enable an installed plugin (user-only).

```
etude plugin enable <id>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Plugin id. |

```sh
etude plugin enable pomodoro
```

### etude plugin disable

<a id="plugin-disable"></a>

Disable an installed plugin without deleting its data (user-only).

```
etude plugin disable <id>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Plugin id. |

```sh
etude plugin disable pomodoro
```

### etude plugin permissions

<a id="plugin-permissions"></a>

Grant or revoke permissions for an installed plugin (user-only).

```
etude plugin permissions <id> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Plugin id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--grant <VALUE> (repeatable)` | string | Permission to grant. |
| `--revoke <VALUE> (repeatable)` | string | Permission to revoke. |

```sh
etude plugin permissions pomodoro --revoke notify
```

### etude plugin uninstall

<a id="plugin-uninstall"></a>

Uninstall a plugin and remove its collection storage (user-only).

```
etude plugin uninstall <id> [flags]
```

*writes · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Plugin id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

```sh
etude plugin uninstall pomodoro --yes
```

## agent

The in-app assistant: ask it to change your collection, list and manage its conversations.

### etude agent readiness

<a id="agent-readiness"></a>

Check whether the assistant can answer without contacting a provider or starting an external agent.

```
etude agent readiness [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `-c, --conversation <ID>` | string | Use this conversation's profile and model. |
| `-p, --profile <ID>` | string | Profile for a new chat (default: the default profile). |
| `-m, --model <REF>` | string | Model ref to check instead of the selected model. |
| `--harness <ID>` | string | Harness id for an external profile. |

Output: { status: off | unconfigured | ready | unavailable | error, reason? }

```sh
etude agent readiness
etude agent readiness --profile tutor
```

### etude agent ask

<a id="agent-ask"></a>

Send a message to the assistant and wait for its reply. It can run Etude commands on the collection.

Starts a new conversation unless --conversation is given. Destructive commands the assistant wants to run are denied unless --yes is given. The collection is snapshotted before the reply's first write, so `etude agent undo` can put it back. Progress (each command it runs) goes to stderr.

```
etude agent ask <message...> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `message...` | What to ask. |

| Flag | Type | Description |
| --- | --- | --- |
| `-c, --conversation <ID>` | string | Continue this conversation. |
| `-p, --profile <ID>` | string | Who to talk to, a profile id from `etude agents` (default: the default profile). Only for a new conversation. |
| `-m, --model <REF>` | string | Model ref for a profile whose brain is a model: chatgpt:<model>, openrouter:<model> or custom:<model>. Default: the conversation's, then the profile's, then the last used, then the agent setting, then the feedback model. |
| `--attach <FILE> (repeatable)` | string | Attach a file (image, PDF, text, .apkg). Repeat for several. |
| `--cwd <DIR>` | string | For an external agent: working folder on this computer for this chat (a full path or ~/…, or `none` to use the agent's default). |
| `-y, --yes` | boolean | Allow destructive commands without asking. |

Output: { conversation, profile, cwd?, reply, commands: [{ command, status, exit }], changed, canUndo, model, ms, error? }

```sh
etude agent ask "make a deck from these notes" --attach notes.md
etude agent ask -c 1a2b3c4d "now move it under Languages"
etude agent ask --profile tutor --cwd ~/Projects/my-app "inspect this repo"
etude agent ask --model openrouter:deepseek/deepseek-v4.1-flash-1017 "switch to the Nord theme"
```

### etude agent edit

<a id="agent-edit"></a>

Rewrite one of your messages and send it again: the conversation goes back to just before it, and the assistant answers the new words.

The message and everything after it are removed from the conversation (an external agent starts a new session that gets the earlier messages as text). The message's attachments go again unless --attach is given. Changes the assistant made to the collection stay; use `etude agent undo` first to put them back.

```
etude agent edit <id> <message> <text...> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |
| `message` | The user message to edit (see `agent show`). |
| `text...` | The new words. |

| Flag | Type | Description |
| --- | --- | --- |
| `-m, --model <REF>` | string | Model ref for a profile whose brain is a model (see `agent ask`). |
| `--attach <FILE> (repeatable)` | string | Attach these files instead of the message's own. Repeat for several. |
| `-y, --yes` | boolean | Allow destructive commands without asking. |

Output: { conversation, profile, cwd?, reply, commands: [{ command, status, exit }], changed, canUndo, model, ms, error? }

```sh
etude agent edit 1a2b3c4d 42 "make it 20 cards, not 10"
```

### etude agent btw

<a id="agent-btw"></a>

Ask something on the side of a conversation: a new side chat that knows the conversation as it is now (even mid-reply) answers, and the conversation itself isn't touched.

The side chat is a conversation of its own, with the same profile, model and working folder; continue it with `etude agent ask -c <id>`. Destructive commands are denied unless --yes is given.

```
etude agent btw <id> <question...> [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | The main conversation. |
| `question...` | What to ask. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Allow destructive commands without asking. |

Output: { conversation, from, reply, model, ms, error? }

```sh
etude agent btw 1a2b3c4d "what are you doing right now?"
```

### etude agent list

<a id="agent-list"></a>

Conversations with the assistant, newest first.

```
etude agent list
```

*read-only*

Output: array of { id, title, model, profile, cwd?, created, updated }

### etude agent search

<a id="agent-search"></a>

Search assistant conversations by title or message text, newest first.

```
etude agent search <query...> [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query...` | Words to look for. |

| Flag | Type | Description |
| --- | --- | --- |
| `--limit <N>` | number | At most this many results. Default `40`. |

Output: array of { id, snippet, role }

```sh
etude agent search "linear algebra"
etude agent search eigenvalues --limit 10
```

### etude agent tasks

<a id="agent-tasks"></a>

List active on-disk background tasks (such as Hermes tasks) for one conversation or across all conversations; live Claude Code and ACP-pool tasks are tracked by the running app/server (`/api/agent/tasks`).

```
etude agent tasks [id]
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` (optional) | Conversation id (omit to inspect every conversation with active background tasks). |

Output: { conversation, tasks } (with id) or { conversations, tasks: { [id]: [...] } } (without id)

```sh
etude agent tasks
etude agent tasks 1a2b3c4d
```

### etude agent show

<a id="agent-show"></a>

One conversation with all its messages, the commands run and their output.

```
etude agent show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |

Output: { id, title, model, profile, cwd?, created, updated, messages: [{ id, role, content, created, snapshot, undone, canUndo }] }

### etude agent cwd

<a id="agent-cwd"></a>

Set or clear the working folder for a conversation with an external agent.

```
etude agent cwd <id> <dir>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |
| `dir` | Folder path on this computer (a full path or ~/…), or `none` to reset to the agent's default. |

Output: { id, title, model, profile, cwd?, created, updated }

```sh
etude agent cwd 1a2b3c4d ~/Projects/my-app
etude agent cwd 1a2b3c4d none
```

### etude agent rename

<a id="agent-rename"></a>

Give a conversation your own title. Automatic titles stop for it.

```
etude agent rename <id> <title>
```

*writes*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |
| `title` | New title. |

Output: { id, title, autoTitle, model, created, updated }

### etude agent delete

<a id="agent-delete"></a>

Delete a conversation and its attachments, and its session in the agent's own history when the agent keeps one (Hermes). Changes it made to the collection stay.

```
etude agent delete <id> [flags]
```

*writes · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { deleted, agentSession?: { id, deleted, error? } }

### etude agent undo

<a id="agent-undo"></a>

Put the collection back as it was before one of the assistant's replies (default: its latest reply that changed something). Changes made after it are undone too.

```
etude agent undo <id> [flags]
```

*writes · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Conversation id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--message <ID>` | number | The assistant message to undo (see `agent show`). |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { restored, undone: [message ids] }

### etude agent models

<a id="agent-models"></a>

Models the assistant can use, from every configured provider (ChatGPT plan, OpenRouter tool-capable models, a custom endpoint).

```
etude agent models [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--search <TEXT>` | string | Only models whose ref or name contains this. |

Output: { configured, default, groups: [{ provider, label, models: [{ ref, name, vision }], error? }] }

## agents

Who you talk to in Ask: agent profiles with a name, a picture, a body, a personality and a brain.

### etude agents list

<a id="agents-list"></a>

Your agent profiles, Minimi first, with the default one marked.

An external agent's profile is `available: false` on a device where that agent isn't set up (the agents list itself never syncs).

```
etude agents list [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--local` | boolean | Include local CLI and ACP adapter availability, without starting them. |

Output: { default, profiles: [{ id, name, avatar, body, clips: { read, lookUp, look, lookDown } | null, banner, personality, tutor?, brain: { kind: model, model, effort? } | { kind: external, agent, via?, hermes?, harnesses?: [{ agent, name }] }, default, available, note?, agentName?, setup?: { command, args, env?, cwd?, via } }], local?: [{ id, ready, baseInstalled, needs? }] }

```sh
etude agents
etude agents list --local
```

### etude agents show

<a id="agents-show"></a>

One agent profile.

```
etude agents show <id>
```

*read-only*

| Argument | Description |
| --- | --- |
| `id` | Profile id (minimi, tutor…). |

Output: { id, name, avatar, body, clips: { read, lookUp, look, lookDown } | null, banner, personality, tutor?, brain: { kind: model, model, effort? } | { kind: external, agent, via?, hermes?, harnesses?: [{ agent, name }] }, default, available, note?, agentName?, setup?: { command, args, env?, cwd?, via } }

### etude agents add

<a id="agents-add"></a>

Add someone to talk to in Ask: a name, pictures, a personality and a brain.

The id comes from the name unless --id is given. Brains: --hermes <profile> (Hermes on this computer; the command it runs stays on this device and never syncs), --provider chatgpt|openrouter|custom --model <m> [--effort <e>], or --external <agent id>. Without any, the default assistant model.

```
etude agents add <name> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `name` | What the chat calls it, up to 40 characters. |

| Flag | Type | Description |
| --- | --- | --- |
| `--id <ID>` | string | Its id (lowercase letters, digits, dashes). |
| `--avatar <FILE>` | string | The round picture in the chat. A local image (copied into the collection's media, so Sync carries it), `minimi` for Minimi's own art, or `none`. |
| `--body <FILE>` | string | The figure in the corner, a transparent PNG (shown at Minimi's size). A local image (copied into the collection's media, so Sync carries it), `minimi` for Minimi's own art, or `none`. Without one the corner shows the avatar in a round button. |
| `--clips <DIR>` | string | Animate the body like Minimi's Christmas clips: a folder with read-loop, look-up, look-loop and look-down, each as -248.webm and -533.webm (or one .webm), VP9 with alpha, at most 4 MB each. The body picture shows until they play and where they can't (Safari, reduced motion). `none` removes them. |
| `--banner <FILE>` | string | What a new chat with it shows before the first message, in place of the greeting and ideas: a local image (copied into the collection's media, so Sync carries it), or `none` for the usual start. |
| `--personality <TEXT>` | string | Who it is, in your words. For an external agent these go to it as your notes with each message. |
| `--personality-file <FILE>` | string | Read the personality from a file (- for stdin). |
| `--tutor` | boolean | Enable Etude's built-in `etude-tutor` tutoring skill and visual-first Etudim guidance on this profile (off by default). |
| `--no-tutor` | boolean | Disable Etude's built-in `etude-tutor` skill on this profile. |
| `--model <REF>` | string | Brain: a chat model Etude runs with its own tools (chatgpt:<model>, openrouter:<model>, custom:<model>, or just the model with --provider), or `default` for the default assistant model. |
| `--provider <PROVIDER>` | string | Brain: which provider --model is from: chatgpt, openrouter or custom. |
| `--effort <EFFORT>` | string | How long a model brain thinks before acting: default, minimal, low, medium or high. |
| `--hermes <PROFILE>` | string | Brain: Hermes with one of its profiles, run on this computer as `hermes -p <profile> acp`. Personality and memory come from Hermes. |
| `--external <AGENT>` | string | Brain: an existing entry in this computer's ai.agents, by id (advanced; --hermes sets one up for you). |
| `--cwd <DIR>` | string | For an external agent: its working folder on this computer (a full path or ~/…, or `none` to use your home folder). |
| `--harness <NAME=AGENT> (repeatable)` | string | For an external brain: a harness it can also run in, as Name=agent (an entry in ai.agents), picked per chat in the message box. Repeat for several, list its own agent too to name it (Hermes=tutor), or `none` to keep only its own agent. |
| `--default` | boolean | Make it the default for new chats and the corner. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, avatar, body, clips: { read, lookUp, look, lookDown } | null, banner, personality, tutor?, brain: { kind: model, model, effort? } | { kind: external, agent, via?, hermes?, harnesses?: [{ agent, name }] }, default, available, note?, agentName?, setup?: { command, args, env?, cwd?, via } }

```sh
etude agents add Tutor --avatar ~/tutor.png --body ~/tutor-body.png --clips ~/tutor-clips --hermes tutor --personality-file notes.md --default
etude agents add Coach --provider openrouter --model deepseek/deepseek-v4.1-flash-1017 --effort low --personality "A patient tutor."
```

### etude agents edit

<a id="agents-edit"></a>

Change an agent profile: its name, pictures, clips, banner, personality or brain. Minimi too.

A new --body that isn't a picture (none, minimi) takes the clips away too; clips need a body picture.

```
etude agents edit <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Profile id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <NAME>` | string | A new name. |
| `--avatar <FILE>` | string | The round picture in the chat. A local image (copied into the collection's media, so Sync carries it), `minimi` for Minimi's own art, or `none`. |
| `--body <FILE>` | string | The figure in the corner, a transparent PNG (shown at Minimi's size). A local image (copied into the collection's media, so Sync carries it), `minimi` for Minimi's own art, or `none`. Without one the corner shows the avatar in a round button. |
| `--clips <DIR>` | string | Animate the body like Minimi's Christmas clips: a folder with read-loop, look-up, look-loop and look-down, each as -248.webm and -533.webm (or one .webm), VP9 with alpha, at most 4 MB each. The body picture shows until they play and where they can't (Safari, reduced motion). `none` removes them. |
| `--banner <FILE>` | string | What a new chat with it shows before the first message, in place of the greeting and ideas: a local image (copied into the collection's media, so Sync carries it), or `none` for the usual start. |
| `--personality <TEXT>` | string | Who it is, in your words. For an external agent these go to it as your notes with each message. |
| `--personality-file <FILE>` | string | Read the personality from a file (- for stdin). |
| `--tutor` | boolean | Enable Etude's built-in `etude-tutor` tutoring skill and visual-first Etudim guidance on this profile (off by default). |
| `--no-tutor` | boolean | Disable Etude's built-in `etude-tutor` skill on this profile. |
| `--model <REF>` | string | Brain: a chat model Etude runs with its own tools (chatgpt:<model>, openrouter:<model>, custom:<model>, or just the model with --provider), or `default` for the default assistant model. |
| `--provider <PROVIDER>` | string | Brain: which provider --model is from: chatgpt, openrouter or custom. |
| `--effort <EFFORT>` | string | How long a model brain thinks before acting: default, minimal, low, medium or high. |
| `--hermes <PROFILE>` | string | Brain: Hermes with one of its profiles, run on this computer as `hermes -p <profile> acp`. Personality and memory come from Hermes. |
| `--external <AGENT>` | string | Brain: an existing entry in this computer's ai.agents, by id (advanced; --hermes sets one up for you). |
| `--cwd <DIR>` | string | For an external agent: its working folder on this computer (a full path or ~/…, or `none` to use your home folder). |
| `--harness <NAME=AGENT> (repeatable)` | string | For an external brain: a harness it can also run in, as Name=agent (an entry in ai.agents), picked per chat in the message box. Repeat for several, list its own agent too to name it (Hermes=tutor), or `none` to keep only its own agent. |
| `--connect <PRESET>` | string | Enable the assistant and connect a detected local agent (antigravity, claude, codex, gemini, hermes). Use alone. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, avatar, body, clips: { read, lookUp, look, lookDown } | null, banner, personality, tutor?, brain: { kind: model, model, effort? } | { kind: external, agent, via?, hermes?, harnesses?: [{ agent, name }] }, default, available, note?, agentName?, setup?: { command, args, env?, cwd?, via } }

```sh
etude agents edit tutor --connect gemini
etude agents edit minimi --personality "Speaks only in haiku."
etude agents edit tutor --avatar ~/tutor-v2.png
etude agents edit tutor --clips ~/tutor-clips
etude agents edit tutor --clips none
etude agents edit tutor --banner ~/tutor-banner.png
etude agents edit coach --model default
etude agents edit tutor --provider openrouter --model deepseek/deepseek-v4.1-flash-1017
etude agents edit tutor --hermes tutor
etude agents edit minimi --effort medium
etude agents edit tutor --harness Hermes=tutor --harness Antigravity=tutor-agy
```

### etude agents duplicate

<a id="agents-duplicate"></a>

Copy an agent profile under a new name.

```
etude agents duplicate <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Profile id to copy. |

| Flag | Type | Description |
| --- | --- | --- |
| `--name <NAME>` | string | The copy's name (default: "<name> copy"). |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, name, avatar, body, clips: { read, lookUp, look, lookDown } | null, banner, personality, tutor?, brain: { kind: model, model, effort? } | { kind: external, agent, via?, hermes?, harnesses?: [{ agent, name }] }, default, available, note?, agentName?, setup?: { command, args, env?, cwd?, via } }

### etude agents remove

<a id="agents-remove"></a>

Remove an agent profile. Minimi can't be removed. Its chats stay and continue with Minimi.

```
etude agents remove <id> [flags]
```

*writes · `--dry-run` · needs `--yes`*

| Argument | Description |
| --- | --- |
| `id` | Profile id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { removed, default }

### etude agents permission

<a id="agents-permission"></a>

How much Ask asks before it acts: before every change, only before what could do harm, or never.

`ask`: every change waits for a yes. `dangerous` (the default): only deletes, resets and, for an external agent, commands, deletes and edits to sensitive files. `allow`: nothing is asked. It covers every chat on this collection. An external agent (Hermes, Claude Code) only asks about what it treats as needing a yes itself; Etude answers those for you under `dangerous` and `allow`. Without a level, prints the current one.

```
etude agents permission [level]
```

*writes*

| Argument | Description |
| --- | --- |
| `level` (optional) | ask, dangerous or allow. |

Output: { permission }

```sh
etude agents permission
etude agents permission ask
etude agents permission allow
```

### etude agents default

<a id="agents-default"></a>

Make a profile the default: new chats start with it and its body sits in the corner.

```
etude agents default <id> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `id` | Profile id. |

| Flag | Type | Description |
| --- | --- | --- |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { default }

```sh
etude agents default tutor
etude agents default minimi
```

## etudim

Etudim visual engine (Manim-TS WebGL2 + declarative widgets): guide, validate specs, render HTML or save to Notebook.

### etude etudim guide

<a id="etudim-guide"></a>

Print the Etudim visual engine reference (declarative JSON specs, Manim-TS scenes, tokens, components, examples).

```
etude etudim guide [flags]
```

*read-only · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--section <all\|specs\|tokens\|components\|examples\|scene>` | string | Which section of the guide to print. Default `"all"`. |
| `--raw` | boolean | Print raw Markdown instead of JSON. |

Output: { section, guide } (or raw Markdown with --raw)

```sh
etude etudim guide
etude etudim guide --section specs --raw
etude etudim guide --section scene --raw
```

### etude etudim validate

<a id="etudim-validate"></a>

Validate a declarative Etudim widget JSON spec and report its kind and runtime engine (manim or base).

```
etude etudim validate <source>
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `source` | Path to a JSON spec file, inline JSON string, or `-` for stdin. |

Output: { ok, kind, engine, errors }

```sh
etude etudim validate '{"kind":"tree","title":"BST","root":{"label":"8"}}'
etude etudim validate scene.json
cat scene.json | etude etudim validate -
```

### etude etudim render

<a id="etudim-render"></a>

Render a declarative Etudim spec or custom scene script to compact etude-hosted HTML, standalone HTML, a file, or a Notebook web note.

Pass a declarative JSON spec (file path, inline JSON, or `-`), `--script` / `--script-file` for custom interactive scenes, or both. By default emits compact `etude-hosted` HTML; use `--mode standalone` for an offline single-file HTML artifact. Save directly to the collection with `--note <title> [--parent <note>]`, or write to disk with `--out <file>`.

```
etude etudim render [source] [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `source` (optional) | Optional JSON spec file path, inline JSON string, or `-` for stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--script <JS_OR_FILE>` | string | Custom scene JS code, path to a JS file, or `-` for stdin. |
| `--script-file <PATH>` | string | Read custom scene JS code from a file (`-` for stdin). |
| `--title <TITLE>` | string | HTML document title. |
| `--mode <etude-hosted\|standalone>` | string | Output mode: compact etude-hosted (default) or self-contained standalone HTML. Default `"etude-hosted"`. |
| `--engine <auto\|manim\|base>` | string | Runtime engine: auto (default), manim, or base. Default `"auto"`. |
| `-o, --out <FILE>` | string | Write rendered HTML to this file on disk (not permitted over MCP or Ask Etude). |
| `--note <TITLE>` | string | Save rendered HTML directly as a Notebook web file (`kind: web`) with this title. |
| `--parent <NOTE>` | string | When using `--note`, put the web file inside this folder or page (id, title, or path). |
| `--raw` | boolean | When returning HTML directly (no `--out` or `--note`), print raw HTML instead of JSON. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { html, mode, engine, kind, title, bytes } (or { out, ... } / { note, ... })

```sh
etude etudim render '{"kind":"equation","title":"Euler","steps":[{"latex":"e^{i\\pi}+1=0"}]}' --note "Euler Identity"
etude etudim render scene.json --mode standalone --out scene.html
etude etudim render --script "root.innerHTML = '<div class=ew-frame>Hello</div>'" --engine base --raw
```

## skill

Bundled Etude skills (etude, etude-tutor): list, read, and install into agent skill directories.

### etude skill list

<a id="skill-list"></a>

List bundled skills shipped with Etude.

```
etude skill list
```

*read-only · no database*

Output: { skills: [{ name, description, path, hasReferences }] }

```sh
etude skill
etude skill list
```

### etude skill show

<a id="skill-show"></a>

Print a bundled skill's contents (JSON or `--raw` Markdown).

```
etude skill show <name> [flags]
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `name` | Bundled skill name (e.g. etude, etude-tutor). |

| Flag | Type | Description |
| --- | --- | --- |
| `--raw` | boolean | Print raw SKILL.md Markdown instead of JSON. |

Output: { name, description, path, hasReferences, content } (or raw Markdown with --raw)

```sh
etude skill show etude-tutor
etude skill show etude-tutor --raw
etude skill show etude --raw
```

### etude skill install

<a id="skill-install"></a>

Install a bundled skill into an agent's skills directory (user-only; blocked for Ask Etude and MCP).

Copies SKILL.md (and references/ when present) into the target agent's skills folder for a built-in preset (`claude`, `codex`, `hermes`, `antigravity`, `agents`) or any custom directory path.

```
etude skill install <name> [flags]
```

*writes · no database*

| Argument | Description |
| --- | --- |
| `name` | Bundled skill name to install (e.g. etude-tutor, etude). |

| Flag | Type | Description |
| --- | --- | --- |
| `--target <TARGET>` | string | Target agent (`claude`, `codex`, `hermes`, `antigravity`, `agents`) or a custom directory path. Default `"agents"`. |
| `--force` | boolean | Overwrite an existing installed skill in the target folder. |

Output: { installed, name, target, dir, files }

```sh
etude skill install etude-tutor --target claude
etude skill install etude-tutor --target codex
etude skill install etude --target ~/.my-agent/skills --force
```

## db

The database file: path, backups, integrity, schema version.

### etude db path

<a id="db-path"></a>

Which database and media directory the CLI uses, and how it was chosen.

```
etude db path
```

*read-only · no database*

Output: { db, exists, bytes, mediaDir, source: flag|ETUDE_DB|ETUDE_HOME|default, home }

### etude db backup

<a id="db-backup"></a>

Copy the database consistently (SQLite online backup; safe while the server runs).

Default destination: <db dir>/backups/etude-<timestamp>.db. Files under media/ are not copied; back up the media folder too to keep pasted media, imports and drawings.

```
etude db backup [dest] [flags]
```

*writes*

| Argument | Description |
| --- | --- |
| `dest` (optional) | Destination file or directory. |

| Flag | Type | Description |
| --- | --- | --- |
| `--force` | boolean | Overwrite an existing file. |

Output: { backup, bytes, pages }

```sh
etude db backup
etude db backup ~/backups/etude-before-cleanup.db
```

### etude db check

<a id="db-check"></a>

Run SQLite's integrity and foreign-key checks. Exits 4 when something is wrong.

```
etude db check
```

*read-only*

Output: { ok, integrity: [...], foreignKeys: [...], counts }

### etude db info

<a id="db-info"></a>

Schema version, SQLite version, journal mode, sizes and row counts.

```
etude db info
```

*read-only*

Output: { path, schemaVersion, sqlite, journalMode, bytes, counts }

### etude db restore

<a id="db-restore"></a>

Replace the database with a backup. The current file is backed up first. Stop the server before restoring.

```
etude db restore <backup> [flags]
```

*writes · needs `--yes` · no database*

| Argument | Description |
| --- | --- |
| `backup` | Backup file. |

| Flag | Type | Description |
| --- | --- | --- |
| `-y, --yes` | boolean | Confirm a destructive operation. |

Output: { restored, previous }

```sh
etude db restore ~/.etude/backups/etude-20261020-190000.db --yes
```

## feedback

Feedback: tell the Etude team about a wrong or mistranslated card in a Market deck, an app bug, or an idea.

### etude feedback send

<a id="feedback-send"></a>

Send a report to the Etude team (sync.etude.study). With --card, a card from a Market deck sends its deck, version and fields; cards from your own decks send nothing of theirs.

Nothing is sent with --dry-run: it prints the report as it would go. The reply address is optional and used only to answer this report.

```
etude feedback send <message...> [flags]
```

*writes · `--dry-run`*

| Argument | Description |
| --- | --- |
| `message...` | What is wrong or what you'd like (3 to 2000 characters). `-` reads it from stdin. |

| Flag | Type | Description |
| --- | --- | --- |
| `--kind <content\|translation\|bug\|idea>` | string | content: wrong card content; translation: a wrong translation; bug: something in the app; idea: a suggestion. Default `"bug"`. |
| `--card <ID>` | number | The card the report is about (from a Market deck). |
| `--side <front\|back>` | string | Which side of the card was showing. |
| `--contact <EMAIL>` | string | An email address to answer you at. |
| `--dry-run` | boolean | Show what would change without writing anything. |

Output: { id, sent: { kind, message, contact?, version, platform, os, locale?, screen?, card?: { deckId, deckVersion, deck, item, type, side?, fields } } } (with --dry-run: { dryRun: true, sent })

```sh
etude feedback send --kind translation --card 812 "谢谢 means thank you, not thanks a lot"
etude feedback send --kind bug "Study freezes after an undo on iPad" --contact ana@example.com
etude feedback send --dry-run --kind content --card 812 'The audio says a different word'
```

## Top-level commands

### etude mcp

<a id="mcp"></a>

Serve the collection to an AI agent over the Model Context Protocol (stdio): tools for Home, notes, calendars, read-only plugin info, widget_ui, and etudim, plus etude_help, etude_run, prompts, and skill resources.

Add it to an agent's MCP servers as the command `etude mcp --db <collection>` (or with ETUDE_DB set). Each CLI step opens and closes the collection, so the app can stay open: a page open in it takes the change live. Also exposes the optional `etude-tutor` MCP prompt and Markdown resources (`etude://skills/etude-tutor`, `etude://skills/etude`, `etude://etudim/guide`). With --read-only, tools that write are left out, `etudim` refuses `save_note`, and etude_run refuses commands that write. With --slim (or ETUDE_MCP_PROFILE=slim), list only etude_help and etude_run. Run one argv or a batch of up to 8 steps; stops on failure without rollback. With --core (or ETUDE_MCP_PROFILE=core), everyday note tools, home_summary, calendar_read/calendar_write, plugins_info, widget_ui, etudim, and etude_help/etude_run are listed upfront while block, kanban, organize and view (incl. view sidebar-items, view workspace, and view home) stay reachable via etude_help + etude_run (or direct tool call). serve, update, agent, db restore, external calendar feed fetches, mutating plugin commands, `skill install`, disk writes via `etudim render --out`, key or sign-in commands and changes to agent profiles (`etude agents add`, `edit`…) aren't available.

```
etude mcp [flags]
```

*read-only · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--read-only` | boolean | Only tools that read. |
| `--core` | boolean | List everyday note, home_summary, calendar, plugin-info, widget_ui, and etudim tools plus etude_help and etude_run. |
| `--slim` | boolean | List only etude_help and etude_run; does not change permissions. |

Output: JSON-RPC messages on stdout until stdin closes

```sh
etude mcp --db ~/Etude/etude.db
claude mcp add etude -- etude mcp --db ~/Etude/etude.db
```

### etude serve

<a id="serve"></a>

Run the web app and HTTP API.

The CLI doesn't need the server: every command opens the database directly, and SQLite's WAL mode lets both run at once.

```
etude serve [flags]
```

*read-only*

| Flag | Type | Description |
| --- | --- | --- |
| `--port <N>` | number | Port. Default $ETUDE_PORT or 4610. |
| `--host <VALUE>` | string | Interface. Default $ETUDE_HOST or 127.0.0.1. Anything beyond localhost needs --token. |
| `--token <VALUE>` | string | Require this bearer token on the API. Default $ETUDE_TOKEN. |
| `--allow-host <NAME> (repeatable)` | string | Also answer requests for this hostname (repeatable; $ETUDE_ALLOW_HOSTS, comma-separated). localhost, 127.x and *.ts.net are always allowed; other names are refused to stop DNS rebinding, on localhost even with --token. |
| `--web <DIR>` | string | Serve another web build directory. |
| `--dev` | boolean | API only (Vite serves the web app). |

```sh
etude serve
etude serve --host 0.0.0.0 --token $(openssl rand -hex 16)
```

### etude update

<a id="update"></a>

Update this copy of Etude from its GitHub repo: fetch, fast-forward, install dependencies, rebuild the web app.

Only works in a git checkout. Local changes are kept: they're set aside and put back on the new code (the ones the update already has just go); if they clash with it, or an untracked file is in the way of one it adds, nothing changes. A running server keeps the old code until it restarts; the Update button in the app restarts it for you. Package installs (npm, the Mac app) get the latest release's version and a link instead.

```
etude update [flags]
```

*writes · no database*

| Flag | Type | Description |
| --- | --- | --- |
| `--check` | boolean | Only check for new commits; change nothing. |

Output: --check: { kind: git|package, version, commit, behind, incoming: [{ sha, date, subject }], dirty, kept, clash, blocked? } · otherwise { result: updated|current, from, to, commits, steps }

```sh
etude update --check
etude update
```

### etude search

<a id="search"></a>

Find cards with the search language (one row per card). Same as `etude card list`.

```
etude search [query...] [flags]
```

*read-only*

| Argument | Description |
| --- | --- |
| `query...` (optional) | Search; words are joined. |

| Flag | Type | Description |
| --- | --- | --- |
| `--order <relevance\|added\|due\|deck\|lapses\|difficulty\|updated\|title\|type\|interval\|recall>` | string | Sort order. relevance: with free text, items whose title is or starts with a word come first; otherwise the order added. Default `"relevance"`. |
| `--reverse` | boolean | Reverse the sort order (new cards stay last in due, interval and recall order). |
| `--limit <N>` | number | Maximum rows to return. Default `50`. |
| `--offset <N>` | number | Rows to skip (for paging). Default `0`. |

Output: { total, rows: [...] }

```sh
etude search deck:"Networks" is:due
etude search "tag:delay prop:lapses>=2" --order lapses
etude search front:router
```

### etude commands

<a id="commands"></a>

The catalog of every command: args, flags with types and defaults, examples, whether it writes. JSON for agents.

```
etude commands [filter] [flags]
```

*read-only · no database*

| Argument | Description |
| --- | --- |
| `filter` (optional) | Only commands whose name starts with this (e.g. `card`). |

| Flag | Type | Description |
| --- | --- | --- |
| `--names` | boolean | Only the command names, one per line. |

Output: { etude: "cli/1", version, usage, globalFlags, exitCodes, groups, commands: [{ name, summary, args, flags, examples, writes, dryRun, confirm }] }

```sh
etude commands
etude commands study
etude commands --names
```

### etude version

<a id="version"></a>

Print the Etude version.

```
etude version
```

*read-only · no database*

## Other spellings

Kept so older scripts keep working. Each takes the same arguments and flags as its target.

| Command | Same as |
| --- | --- |
| `etude item search` | [`etude item list`](#item-list) |
| `etude show` | [`etude item show`](#item-show) |
| `etude reschedule` | [`etude card reschedule`](#card-reschedule) |
| `etude type create` | [`etude type import`](#type-import) |
| `etude type update` | [`etude type import`](#type-import) |
| `etude types` | [`etude type list`](#type-list) |
| `etude type-export` | [`etude type export`](#type-export) |
| `etude type-import` | [`etude type import`](#type-import) |
| `etude next` | [`etude study next`](#study-next) |
| `etude stats show` | [`etude stats overview`](#stats-overview) |
| `etude import` | [`etude pack import`](#pack-import) |
| `etude export` | [`etude pack export`](#pack-export) |
| `etude decks` | [`etude deck list`](#deck-list) |
