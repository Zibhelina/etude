---
name: etude
description: Use when a user wants to create, edit, organize, schedule or study flashcards in Etude (a spaced-repetition app with programmable card types and AI grading), quiz them in chat from their decks, check their progress, author packs and card types, or find, read, write and edit their notes (pages, files, canvases, kanban boards) in Etude's Notebook. Drives everything through the `etude` CLI, which prints JSON.
---

# Etude

Etude is a spaced-repetition app, like Anki, with card types written in HTML/CSS/JS, scripted or AI grading, and an FSRS scheduler. Everything the web app does is a command: `etude <group> <verb> [args] [flags]`. Output is JSON on stdout; errors are `{"error","code"}` on stderr with a non-zero exit.

## Find the CLI and the database

```sh
etude version || node ~/path/to/etude/src/cli/main.ts version   # from a checkout; Node 24+ runs .ts directly
etude db path            # which database, and why (--db, $ETUDE_DB, $ETUDE_HOME/etude.db, ~/.etude/etude.db)
etude commands           # machine-readable catalog of every command, flag and output shape
etude <group> --help     # verbs in a group; `etude <group> <verb> --help` for flags and examples
```

The CLI opens the SQLite database directly. The server doesn't need to run, and it's safe to use while it does. If the user has more than one collection, ask which one, then pass `--db PATH` on every call. For experiments, use a scratch home: `ETUDE_HOME=$(mktemp -d) etude ...`.

Read `docs/cli.md` in the repo for the full reference and recipes. Don't guess flags: check `--help` first.

## Mental model

- **Item**: one piece of content with a `type`, `fields`, a deck, tags, `source` and `notes`. Ids are stable strings (`net.w1.dtrans-1`); choose readable ones.
- **Card**: each item has one card per face of its type (usually just `main`). Cards carry the FSRS state (new, learning, review, relearning), due date, stability and difficulty. A deck can use another scheduler (`etude scheduler list`): on one without ratings (`drill`), submit and then `study rate <card> next`, or use `study answer`. Card commands take numeric `cardId`s or item ids.
- **Deck**: a tree named with `::` (`"Networks::Week 1"`). Settings resolve as collection defaults (`etude settings` / `etude preset defaults`) → parent decks → the deck's preset → the deck's own overrides. `etude deck show <deck>` reports each value and where it comes from.
- **Preset**: named settings shared by several decks (retention, steps, daily limits, Easy Days, load balance, an exam `deadline`).
- **Tag**: hierarchical with `::`. `tag:a::b` matches `a::b` and everything below it. Tags and decks can carry AI grading instructions.
- **Type**: fields schema, template, an optional `prepare` script, and a grader (`self`, `script`, `ai`, `hybrid`). **Private fields** (answers, references) stay hidden from the learner until they submit. All 12 built-ins: `basic`, `typed`, `cloze`, `mcq`, `match`, `order`, `numeric`, `math`, `code`, `free`, `draw`, `occlusion`. Run `etude type show <id> --fields-only` for field names.
- **Generated items**: a `generator` field (sandboxed JS with a seeded `rng`) makes new numbers on every review. The `seed` picks the variant.
- **Grading**: script graders return a score, and the preset's `autoRate` thresholds turn it into a suggested rating. AI graders use a decision model for the verdict and a language model for feedback. Instructions are read most specific first: the item's rubric, its tags (deepest first), the deck and its parents, then the type.
- **Search** (used by `--query`, `item list`, `card list`): `deck:"X"`, `tag:a::b`, `type:numeric`, `id:pre.*`, `is:new|due|review|suspended|buried|archived|leftover` (leftover: cards on faces their type no longer makes), `prop:lapses>=3`, `rated:7:1`, free words (any field, ignoring case), `field:word` (one field by name, e.g. `front:router`; `field:` alone finds it empty), `-neg`, `OR`, parentheses. With free words, results come best match first (title equal to or starting with the word).

## Core workflows

**Look around**

```sh
etude deck list --format table
etude stats overview --deck "Networks"
etude item list 'deck:"Networks" tag:delay'
etude item show <item-id>              # fields, cards, reviews, attempts
```

**Add content.** For one or two cards, use `item add`. For anything bigger, write a pack (see [references/authoring.md](references/authoring.md)).

```sh
etude item add --deck Spanish --front "el perro" --back "the dog" -t vocab::animals
etude item add --type typed --deck Chem --id chem.au --prompt "Symbol for gold?" --set answers='["Au"]'
etude item add --type free --deck Bio --prompt "Explain osmosis." --reference-file ref.md
etude item add --type mcq --deck Quiz --fields-file q.json           # or --fields '{...}', or - for stdin
etude item preview <id> --with-key                                    # check what the learner sees and the key
```

Every field is also a flag (`--prompt`, `--answer`, `--reference-file`, `--prompt -` reads stdin). `--set k=v` parses JSON values. `item add --id X` is an upsert, so running it again is safe.

**Edit and organize**

```sh
etude item edit <id> --set answer=1.2 --unset extra --add-tag review
etude item move --query 'tag:hard' --to "Physics::Hard"
etude item tag <id>... -t exam::core            # ids, --query, or ids on stdin with -
etude item archive --query 'tag:outdated'       # archive is the normal way to remove
etude tag rename old::name new::name
etude deck rename "Inbox::Networking" "Networks::Transport"
```

**Settings and deadlines.** These recipes live in [references/scheduling.md](references/scheduling.md).

```sh
etude preset create exam --name "Exam" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92
etude deck preset "Networks" exam --reschedule
etude deck set "Networks" newPerDay=40           # this deck only; --to-preset writes to its preset
etude deck unset "Networks" newPerDay            # back to inherited
etude deck set "German" newPerFace.t1=5          # at most 5 new t1 cards a day (see `etude deck faces "German"`)
etude card due --query 'tag:http is:due' --in 1d # push to tomorrow without faking a review
etude card suspend --query 'deck:"Networks" prop:lapses>=4'
etude card prune --type vocab --dry-run          # cards on faces the type no longer makes (after removing a face)
etude deck set "Course" adaptivePace=true adaptiveChallenge=true   # optional: pace and challenge follow the learner (`stats skills`)
```

**Themes.** `etude theme list`, then `etude theme set paper`. Make one with `etude theme create sea --from midnight --var highlight="oklch(0.7 0.12 210)" --use`, and change it later with `theme edit` (variables, scheme, `--css-file`). `theme export`/`import` move themes between collections.

**Home & Backlog.** Inspect today's Morning Desk snapshot, spread overdue reviews non-destructively (leaving FSRS stability/history intact), or launch a warm-up queue:

```sh
etude home summary                                    # state, due/overdue/warmup counts, Jump Back In, 7-day upcoming
etude home spread-backlog --days 7 --dry-run          # preview spreading overdue reviews (highest retrievability first)
etude home spread-backlog --days 7                    # returns undoToken; undo with `etude home undo-spread [token]`
etude study next --warmup                             # review-only warm-up queue (highest retrievability first)
etude study next --deck "Networks" --no-new --limit 25
```

**Calendar & Agenda.** Manage local SQLite calendars, recurring RRULE events, `.ics` exports, and the unified exam/task agenda:

```sh
etude calendar list
etude calendar events --start 2026-10-01 --end 2026-10-31 --forecast
etude calendar add "Midterm review" --start 2026-10-20T14:00:00-07:00 --end 2026-10-20T15:30:00-07:00 --deck "Networks"
etude calendar update <event-id> --title "Final review" --scope this --occurrence <key>
etude calendar remove <event-id> --yes
etude calendar export --calendar Study                # RFC 5545 .ics text
etude agenda list                                     # deck exam deadlines + open Kanban due dates
```

**View remote.** Inspect or control the open desktop/web app window (tabs, panes, sidebar items, workspace presets, default startup home):

```sh
etude view show
etude view open "Algorithms/Week 1" --where right     # open beside the focused pane
etude view go home                                    # home/start (/start), library (/), notes, agents, calendar, agenda, stats...
etude view workspace study --go                       # presets: study, agents, calendar, flashcards, notes
etude view sidebar-items --hide /market               # customize the 10 desktop sidebar items (--show/--hide/--only/--reset)
etude view home start --go                            # set default startup screen: start, library, notes, agents, agenda
```

**Local folders, Courses, Plugins, Etudim, Skills & Ask.**

```sh
etude folder list                                     # open disk folders; use `fs:` ids or paths in `folder` and `note` commands
etude folder read "Vault/Journal/Monday.md" --lines
etude course list                                     # interactive HTML / Course Kit packages (`course import|show|export|delete`)
etude plugin list                                     # read-only plugin inspection (`plugin show <id>`, `plugin validate-ui`)
etude etudim guide --section specs --raw              # Etudim visual engine docs (`etudim validate`, `etudim render --note "..."`)
etude skill list                                      # bundled skills (`etude`, `etude-tutor`); `skill show <name>`, `skill install` (user-only)
etude agent search "linear algebra"                   # search Ask chats; also `agent edit`, `agent btw`, `agent cwd`, `agent tasks`
```

When authoring ```` ```widget ```` blocks in Ask replies, call the `etudim` or `widget_ui` MCP tool (or `etude etudim guide` / `etude_help("widget")`) for declarative JSON specs (`tree`, `graph`, `plane`, `trace`, `plot`, `surface3d`, `equation`, `manim`) and the frameless `.ew-*` HTML kit, and validate specs before sending (`etudim(action="validate")` or `etude etudim validate`). To save reusable interactive scenes into the Notebook, use `etudim(action="render", save_note={title, parent?})` or `etude etudim render --note "..."`. For first-principles tutoring, load the optional `etude-tutor` skill (`etude skill show etude-tutor --raw` or the `etude-tutor` MCP prompt/resource).

## Notes (the Notebook)

Notes are pages, folders, code files, web files, kanban boards, canvases and PDFs in a tree of their own. Any note can be named by its id, the first 8 characters of it, its title, its path (`Fall 2026/Algorithms/Week 1`), or a local-folder `fs:` id or path inside an open folder.

- Find: `etude note tree`, `etude note search <words>`. Read: `etude note read <note>` (a page as Markdown; `--blocks` numbers its blocks).
- Change a page with the smallest edit: `etude note patch <page> --old "…" --new "…"` (find-and-replace on its Markdown; only the blocks it touches are rewritten) and `etude note append <page> --md "…" [--under "Heading" | --top | --at N]`. For columns, toggles, portals, colours and other things Markdown can't say, `etude note block <page> <n>` prints a block as JSON and `--set`, `--to`, `--delete` change it.
- Files and web files take the same `patch` and `append` on their exact text. Canvases: `etude note canvas add|edit|delete`. Boards: `etude note kanban` to see one, `kanban card` to read a card, `kanban add|move|edit|archive|column` to work it (`edit --old/--new` changes part of a card's page).
- Don't rewrite a user's page whole (`note edit --md`): it drops what Markdown can't say. Archive instead of deleting.

Details, Markdown and the JSON shape of every block: [references/notes.md](references/notes.md). For agents that speak MCP, `etude mcp` serves the same as tools ([docs/mcp.md](../docs/mcp.md)).

## Quizzing a user in chat

Use this when the user wants to practise with you instead of in the app. Every rating you record is a real review that changes their schedule.

1. `etude study next --deck "<deck>"` (or `--query`). Keep `card.cardId` and `card.seed`. If `card` is `null`, nothing is due: say so. For extra practice, pick cards with `etude card list '<search>'`, show one with `etude study card <cardId>`, and pass `--practice` when you submit and rate.
2. Show the question from `card.view` only (render markdown and `$math$`). `card.answerFormat` says how to encode the answer. **Never reveal private fields or the key before the user answers.** Don't call `item show` or `item preview --with-key` on a card you're about to ask. For `basic` (self-graded), show the front and wait.
3. Submit exactly what the user said, verbatim, even when it's wrong or partial: `etude study submit <cardId> --seed <seed> --answer "<their words>"` (on adaptive decks the card also has `asOf`: add `--as-of <asOf>`, and `--placement <session>` with the card's `placement` for a placement probe) (or `--answer-file`, or `-` for stdin). For structured types, encode per `answerFormat` (e.g. mcq `["o1"]`, match `{"l0":"r2"}`). A plain string is fine for a one-blank cloze or a one-part numeric. Anything that doesn't start with `[`, `{` or `"` is submitted exactly as typed. Don't correct, complete or improve the answer before submitting.
4. If `retry` is present, the grader asked for another try: show `retry.hint` and ask for another answer with the same card and seed. Nothing was recorded; don't reveal the answer, request feedback or rate it. Otherwise show the result: the `grade.verdict` and `score`, the `key` (the correct answer and explanation), and feedback if present. For AI-graded cards, `etude study feedback <attemptId>` writes feedback on request.
5. Rate: `etude study rate <cardId> <again|hard|good|easy> --attempt <attemptId>`. Use `suggested.name` unless the user picks a rating. For self-graded cards, ask the user how well they recalled it; don't decide for them. `study answer` combines submit and rate (`--rate auto`).
6. If something went wrong (a mis-typed answer, the wrong card), `etude study undo` reverts the last rating and discards its graded answer. To drop an answer before rating it, bury the card (`etude card bury <cardId>`): the answer is discarded and the card comes back tomorrow.
7. Repeat with `study next`. Before asking each card, tell the user how many are left (`counts`).

Never invent a grade, rate a card the user didn't answer, or rate on their behalf without their say on a self-graded card. Use `--practice` when they want to try a card again without moving its schedule.

## Authoring packs and types

- Packs are JSON (`etude: "pack/1"`) with presets, decks, types and items. Start from `etude pack new file.json --deck X --prefix x`, which has one working item of every built-in type.
- Always `etude pack check file.json` (it runs generators over many seeds), then `etude pack import file.json --dry-run`, then import. Re-importing updates by id and keeps review history, so **never change an id** of an item someone has studied. Changing it creates a new card and orphans the history.
- Custom types: `etude type new <id> -o dir`, edit, `etude type validate dir`, `etude type preview --from dir --fields '...'`, `etude type test-grade --from dir ... --answer ...`, `etude type import dir`. Details in [references/types.md](references/types.md). Folders on the Types page (`etude type folder create Networks::DNS`, `etude type move <id> <folder>`, `etude type folder list`) only organize; they never change a type.
- Check generated items with `etude item variants <id> -n 20`. Look at the keys: wrong arithmetic in a generator teaches the wrong thing on every review.

## Rules

- **Back up before bulk changes**: `etude db backup` before mass edits, deletes, imports that touch existing items, reschedules or `db restore`. Report the backup path.
- **Preview first**: most writes take `--dry-run`. Use it on anything driven by `--query`, and check the count before running for real.
- **Archive over delete.** Deletes need `--yes`. Only delete what the user explicitly asked to delete.
- **Report what was actually written**: quote counts and ids from the JSON output, not what you meant to do. If a command failed, show the error `code`.
- **Don't fake reviews.** To move cards, use `card due`, `card bury` or `card reset`, never `study rate`. Only record ratings for answers the user actually gave.
- **Don't print API keys.** `settings get` shows only whether each key's environment variable is set. Keys belong in the environment or `$ETUDE_HOME/.env`; the user saves one with `etude settings key set NAME` (value on stdin). Never pass a key as an argument.
- Exit codes: 2 usage, 3 not found, 4 validation, 5 conflict, 6 AI/network, 1 internal. On a 2, read `--help` and retry. On a 5, inspect state before forcing anything.

## References

- [references/authoring.md](references/authoring.md): pack format, built-in type fields, generators, building a deck from notes.
- [references/scheduling.md](references/scheduling.md): settings keys, presets vs overrides, deadlines, due dates, leeches, rescheduling.
- [references/types.md](references/types.md): writing custom card types (points to `docs/types.md`).
- [references/notes.md](references/notes.md): the Notebook: finding notes, small edits to pages, block JSON, files, canvases, organizing, and shared folders (view-only notes refuse writes).
- `docs/cli.md`: every command, flag and output shape, plus recipes. `docs/packs.md` and `docs/types.md` hold the formats.
