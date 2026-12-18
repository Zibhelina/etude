# Notebook databases

A database is a Notebook note. Each row is a page with its own icon, cover and rich document. Click a title to rename it, or hover a row and choose **Open** to edit its page in side peek, center peek or full page. Nine views share the same rows: **Table**, **Board**, **Gallery**, **List**, **Calendar**, **Timeline**, **Chart**, **Form** and **Feed**. A linked view embedded inside another page can keep its own filters, sorts, groupings, conditional colors and visible properties.

## Start with a database

Choose **Database** in the Notebook or type `/database` in a page. Pick **Database - Inline** to create or link a database in place, **Database - Full page** to create a child note, or any of the nine view layouts (`table`, `board`, `gallery`, `list`, `calendar`, `timeline`, `chart`, `form`, `feed`) to start directly in that layout.

You can switch between inline and full-page layouts at any time: open the view menu on an inline database and choose **Turn into full page**, or click the action on a full-page database link to **Turn into inline**.

The five starter schemas are `blank`, `tasks`, `study`, `reading` and `habit`. Use the arrow beside **New** to create row templates and choose a default template with starting properties and a page body. Use **Filter** to narrow a view by property — including status group filters (`group_is`, `group_is_not`) and dynamic rolling windows (`is_relative_to_today`) — or **Advanced filter** to combine rules in nested `and`/`or` groups. Dated rows appear in Agenda while active, outside the complete status group, and when **Show in Agenda** is enabled on the date property.

The [CLI reference](cli.md) covers every `note db` command. These commands create a database, add a row, query it, run a view export and back it up as JSON:

```sh
etude note db create Tasks --template tasks
etude note db row-add Tasks --title "Draft outline" --props '{"estimate":3,"priority":"high"}' --md "Review [[Plan]]"
etude note db query Tasks --filter '{"propertyId":"estimate","operator":">","value":1}'
etude note db schema Tasks
etude note db export Tasks --as csv --view table
etude note db export Tasks --as json -o tasks.json
```

`note db show` includes row ids, archived pages, views and templates. `note db schema` returns properties, views, `activeViewId`, templates, `locked`, `description`, and any configured `people`, `subitems`, `dependencies`, `automations`, `pageLayout` and `deletedProperties`. Edits merge supplied cells into the row. Use `--data '{"archived":true}'` on `row-edit` to archive a row. Permanent removals (`*-rm` and `prop-purge`) require `--yes`. Use `--dry-run` to preview a write.

## Views

All nine layouts operate on the same underlying rows and support view-level filters, sorts, property visibility, load limits and conditional colors:

- **Table** — spreadsheet grid with frozen columns (**Freeze up to column**), vertical borders, cell wrapping, column-footer calculations, inline row insertion and nested sub-item trees.
- **Board** — cards grouped into columns (with optional horizontal sub-groups), tinted column backgrounds, collapsible hidden groups and drag-and-drop moves.
- **Gallery** — visual card grid with cover, content or file previews, configurable card size and image fit.
- **List** — compact single-line rows with trailing property chips.
- **Calendar** — month or week grid driven by any date, created-time or last-edited-time property, with Monday/Sunday week start and optional weekend hiding.
- **Timeline** — horizontal Gantt chart with eight zoom scales (`hours`, `day`, `week`, `bi_week`, `month`, `quarter`, `year`, `5_years`), optional table sidebar, bar resize/drag, sub-item expansion and interactive dependency arrows.
- **Chart** — vertical column, horizontal bar, line (with smooth/cumulative/area options), donut and single-number KPI views with stacking (`stacked`, `percent`, `side_by_side`), reference lines, category toggling, click-to-drill-down and SVG/PNG export.
- **Form** — builder and fill/preview modes on the source database, supporting custom titles/descriptions/covers, required validation, long answers, dropdowns, conditional **Show when** rules, anonymous responses, closed state and custom confirmation messages.
- **Feed** — editorial stream with an optional inline Markdown composer, author line, cover images and expandable body excerpts.

## Properties and aggregations

Databases support **23 property types**:

- **Core & text:** `title`, `text`, `number` (number, integer, percent, currency, progress bar/ring with min/max bounds), `select`, `multi_select`, `status` (grouped into `todo`, `in_progress`, `complete`, displayed as status pill or checkbox), `checkbox`, `date` (ranges, time, time zone, reminder presets, Agenda toggle), `url`, `email`, `phone`, `files`.
- **People & audit:** `person` (backed by the database's local `people` directory, with optional 1-person limit and `@me` shortcut), `created_by`, `last_edited_by`, `created_time`, `last_edited_time`, `unique_id`.
- **Workflow & computation:** `button` (multi-step local action trigger per row), `verification` (page verification badge with expiry presets, owner property and reverify flow), `relation`, `rollup`, `formula`.

Table footers, group headers, rollups and charts support **25 aggregations**: `none`, `show_original`, `show_unique`, `count_all`, `count_values`, `count_unique`, `count_empty`, `count_not_empty`, `percent_empty`, `percent_not_empty`, `sum`, `average`, `median`, `min`, `max`, `range`, `checked`, `unchecked`, `percent_checked`, `percent_unchecked`, `earliest_date`, `latest_date`, `date_range`, `count_per_group` and `percent_per_group`.

## Relations, rollups and Formula 2.0

Use a `relation` property to link rows to another database or to the same database (`databaseId: "self"`). Turn on two-way linking (`inverseName`) to keep a synchronized reverse property on the target database, limit links to a single page, or show selected target properties inline on link chips. A `rollup` summarizes a property across linked rows using any aggregation.

Formula properties run **Formula 2.0**, with autocomplete, live sample-row preview and a built-in function catalog:

- **Dot-chaining and list literals:** chain methods directly on values and lists (`prop("Tags").unique().join(", ")`, `[1, 4, 9].filter(current > 3).sum()`).
- **Local bindings:** `let(x, expr, body)` and `lets(a, e1, b, e2, body)` avoid repeated sub-expressions.
- **List lambdas:** `map`, `filter`, `find`, `findIndex`, `some`, `every` and `sort` evaluate an expression per item with `current` and `index`.
- **2-hop relation traversal:** follow linked pages and their properties directly (`prop("Tasks").filter(current.prop("Status") == "Complete").count()`, or `prop("Project").prop("Owner").map(name(current))`).
- **Rich styling and links:** `style(value, "b", "green", "blue_background")`, `unstyle(...)` and `link(label, url)` render formatted text and safe `http(s)`, `mailto` or relative links in cells.
- **People helpers:** `name(value)` and `email(value)` extract display names and addresses from `person`, `created_by` and `last_edited_by` values.

## Sub-items and dependencies

- **Sub-items** add paired `Parent item` / `Sub-item` self-relation properties with automatic cycle prevention. Views can display sub-items as a nested tree or a flattened list, and filters can target `parents_and_subitems`, `parents_only` or `subitems_only`. Duplicating or deleting parent rows can cascade through their descendants.
- **Dependencies** add paired `Blocking` / `Blocked by` self-relation properties with cycle prevention. On **Timeline**, toggle dependency arrows and drag bar handles to connect or remove links. When a blocking row's dates move, dependent rows follow one of three shift modes: `shift_overlapping`, `shift_maintain_gap` or `no_shift`, with an optional **Avoid weekends** toggle that skips Saturdays and Sundays.

```sh
etude note db subitems-enable Projects
etude note db dependencies-enable Projects --shift-mode shift_overlapping --avoid-weekends
```

## Conditional colors, buttons and local automations

- **Conditional colors** highlight an entire row or a specific column cell in a view whenever a filter rule matches, or automatically tint cells using select/status option colors.
- **Button properties** run an ordered list of local action steps on the current row: `edit_row` (`set`, `add`, `remove`), `add_row` (in this or another database, with an optional template), `verify_row`, `archive_row`, `confirm` (confirmation prompt), `open_page` (`this`, `created`, or a safe URL/path) and `notify`. Values support dynamic tokens `@today`, `@now` and `@me`. Trigger buttons from the UI, CLI (`etude note db button-run`), HTTP API or MCP.
- **Local automations** run those same action steps automatically whenever a `page_added` or `property_edited` trigger fires, optionally scoped to a single view and guarded against recursive loops.

```sh
etude note db automation-add Tasks --name "Stamp completed" \
  --data '{"triggers":[{"type":"property_edited","propertyId":"status","operator":"group_is","value":"complete"}],"actions":[{"type":"notify","message":"Task completed"}]}'
etude note db button-run Tasks r1 --prop action --confirm
etude note db verify-row Tasks r1 --prop verified --state verified --days 90
```

## Page layout customization and deleted property recovery

- **Page layout customization** (**Customize page** in view settings or **Customize layout** in a row's page menu) controls how row pages render: toggle property icons and full-width pages, choose how sub-items (`section`, `property`, `off`) and backlinks (`always`, `hover`, `off`) appear, pin up to 15 properties to the top bar, set per-property visibility (`always`, `hide_when_empty`, `always_hide`) and organize properties into custom collapsible sections.
- **Deleted property recovery:** removing a non-title property moves its definition into `deletedProperties` instead of discarding the schema immediately. Open **Properties → Deleted properties** in view settings (or run `etude note db prop-restore <db> <propId>`) to restore it, or permanently remove it with **Permanently delete** (`etude note db prop-purge <db> <propId> --yes`).

## Import from Notion

In Notion, open **··· → Export**. Choose **Markdown & CSV**, turn on **Include subpages** and choose **Everything** for files and images. Export related databases together so Etude can reconnect their rows. Leave the ZIP intact, including any nested export parts.

In the Notebook, choose **Import → Import from Notion (.zip)** or open **···** on a database. Drop the ZIP or choose it from disk. Check the counts and expand any warnings, choose a destination folder, then select **Import**. A single page or database opens directly. Several top-level items open in a new **Notion** folder. Every import creates new notes, even if you've imported the same archive before.

To preview from the command line and then import under an existing folder:

```sh
etude note import-notion workspace.zip --dry-run --json
etude note import-notion workspace.zip --parent "Research" --json
```

The preview leaves notes and media untouched. The import returns `rootId`, `createdIds`, `stats` and `warnings`. The [MCP guide](mcp.md) describes importing inline bytes. The HTTP endpoint `POST /api/notes/import/notion` accepts a multipart `file` field or raw `application/zip` or `application/octet-stream` bytes. Pass `preview=1` or `dryRun=1` for the summary alone, `parentId` for a destination folder and `rootTitle` to name the imported root.

### What comes across

- Pages keep their hierarchy. A page and its matching subfolder become one page with children. Etude uses standalone folders where there is no parent page and creates PDF notes for PDF files.
- Each database uses the full `_all.csv` when available. Etude infers property types from headers and values, including dates, checkboxes, numbers, choices, file references, people (`person`, `created_by`, `last_edited_by`), `verification` badges and `button` columns. Notion's Markdown & CSV export omits button action definitions, formula expressions, rollup definitions and saved view layouts; Etude imports exported values, flags button columns with a clear warning, and supplies its own views.
- Matching Markdown pages become row bodies. A row's nested notes sit under its database and link from the row. Ambiguous matches remain separate pages. Links between imported pages point to the new notes. A database CSV link on its own line becomes a linked view.
- A relation column links to rows when all its targets resolve to one database, and matching reverse links become two-way relations. Paired `Parent item` / `Sub-item` and `Blocking` / `Blocked by` self-relations automatically activate Sub-items and Dependencies. Mixed or unresolved relations remain text. If a files column has both available and missing files, an extra text column preserves the original references. Attachments are read from the archive while external links stay online.

The ZIP can be up to 128 MiB, with up to two nested ZIP levels, 20,000 entries, 100 MiB per entry and 512 MiB total expanded data across all parts. Each database must fit Etude's limits of 50,000 rows and 16 MiB, and each page body must fit 5 MiB. Split larger exports by top-level page when possible.

## Exchange data and HTTP API

- **CSV export** exports active rows, or pass `--view <viewId>` (`?view=<viewId>`) to export only the filtered, sorted rows and visible columns of a specific saved view. CSV is flat and does not preserve relations, formulas or views.
- **Markdown export** includes active rows and their page bodies.
- **Lossless JSON export & import** preserves the entire `DatabaseDoc` — properties, options, formulas, rollups, relations, views, charts, forms, feeds, templates, people, sub-items, dependencies, conditional colors, automations, page layout, deleted properties, archived rows and rich row pages. Import with `etude note db import-json <db> --json-file backup.json --mode replace` (or `--mode merge`), or create a new database directly from JSON with `etude note db create "Restored" --data-file backup.json`.

In an [open folder](folders.md), the database lives in a `.etude` file and attachments use the collection media store.

The HTTP API returns a note with a `database` field. Use `POST /api/notes` with `{"kind":"database","title":"Tasks","template":"tasks"}` (or pass a `database` JSON object/string) to create one. `GET /api/notes?kind=database` lists database notes and files from open folders. URL-encode the entire note id, including slashes in local `fs:` ids.

| Request under `/api/notes/:id` | Effect |
| --- | --- |
| `PATCH` | Save a complete `database`. Include `base` with the latest note's `updated` timestamp to detect concurrent edits (409 on conflict). |
| `PATCH /database` | Update database-level settings (`description`, `activeViewId`, `locked`, `people`, `pageLayout`, `subitems`, `dependencies`, `automations`). |
| `GET` or `POST /database/query` | Pass `viewId`, `filter`, `sorts`, `search`, `group` or `calculations`. Returns rows, computed values, errors, groups and totals. |
| `POST /database/rows`, `/properties`, `/views`, `/templates`, `/automations` | Add a row (with `props`, optional rich `doc`, optional `templateId` or `null` for blank), property, view, template or automation. |
| `PATCH` or `DELETE` on any of those five resources followed by `/:itemId` | Edit or remove one item by id. Removing a property soft-deletes it into `deletedProperties`. |
| `POST /database/properties/:key/restore` | Restore a soft-deleted property from `deletedProperties`. |
| `DELETE /database/deleted-properties/:key` | Permanently purge a soft-deleted property. |
| `POST /database/buttons/:propId/run` | Execute a button property's action steps (`rowId`, optional `confirmed`, `actor`). |
| `POST /database/rows/:rowId/verify` | Set verification state (`propId`, `state: "verified"\|"unverified"`, optional `days`, `end`, `verifiedBy`). |
| `POST /database/subitems/enable` or `/disable` | Enable (`parent`, `child` names optional) or disable sub-items. |
| `POST /database/dependencies/enable` or `/disable` | Enable (`blocking`, `blockedBy`, `shiftMode`, `avoidWeekends`) or disable dependencies. |
| `POST /database/import-csv` | Append rows from `csv` text with an optional per-column `types` array. |
| `POST /database/import-json` | Import a full `DatabaseDoc` JSON (`database`, optional `mode: "replace"\|"merge"`). |
| `GET /database/export?format=csv&view=<viewId>` (or `/export?format=...`) | Export as `csv` (default; optional `view` scopes to a saved view), `md` or `json`. Local files also accept `native` on `/export`. |

The [MCP server](mcp.md) accepts `notes_create` with `kind` set to `database`. For `notes_database`, set `database` to the title or id, `action` to the final word of any `note db` command (including `prop-restore`, `prop-purge`, `automation-add`/`edit`/`rm`, `import-json`, `button-run`, `verify-row`, `subitems-enable`/`disable` and `dependencies-enable`/`disable`), `id` when targeting an item, and `data` for the payload or query. Permanent removals (`*-rm`, `prop-purge`) require `confirm: true` (and `confirm: true` also confirms button steps that include a confirmation prompt). A `--read-only` server permits `show`, `schema`, `row-show`, `query` and `export`.
