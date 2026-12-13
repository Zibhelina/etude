# Notebook databases

A database is a Notebook note. Each row has a page with its own icon, cover and rich document. Click a title to rename it. Hover a row and choose **Open** to edit its page in side peek. Table, board, gallery, list, calendar and timeline views share those rows. A linked view in a page can have its own filters, sorts and visible columns.

## Start with a task list

Choose **Database** in the Notebook or type `/database` in a page. Pick **Database - Inline** to create or link a database in place, **Database - Full page** to create a child note, or a view to start on that layout. On a blank full page, linking adds a relation to the chosen database. The five starter schemas are `blank`, `tasks`, `study`, `reading` and `habit`. Use the arrow beside **New** to set a default row template with starting properties and a page body. Use **Filter** to narrow a view by property, or **Advanced filter** to combine rules in nested groups. Dated rows appear in Agenda while active and outside the complete status group.

The [CLI reference](cli.md) covers every `note db` command. These commands create a list, add one page and find it again.

```sh
etude note db create Tasks --template tasks
etude note db row-add Tasks --title "Draft outline" --props '{"estimate":3,"priority":"high"}' --md "Review [[Plan]]"
etude note db query Tasks --filter '{"propertyId":"estimate","operator":">","value":1}'
etude note db schema Tasks
etude note db export Tasks --as md
```

`note db show` includes the row ids, archived pages, views and templates. Edits merge supplied cells into the row. Use `--data '{"archived":true}'` on `row-edit` to archive a row. Permanent removal needs `--yes`. Use `--dry-run` to preview a change.

## Relate two databases

Use a relation property to choose one or more rows from another database or from the same database. Turn on two-way linking to give each target row a matching list. Changing either side updates both notes. A rollup can then sum the estimates on all tasks for a project.

For scripts, pass the other database's note id as `databaseId` or use `self`. Set `inverseName` to create a reciprocal property. Read its id from `inverseId` after saving. The cell contains an array of linked row ids. A rollup uses `relationId` for the local relation property, `targetId` for the other database's property and `aggregation` for the calculation. Both ends of a two-way link need to be writable and in the same sharing space.

## Import from Notion

In Notion, open **··· → Export**. Choose **Markdown & CSV**, turn on **Include subpages** and choose **Everything** for files and images. Export related databases together so Etude can reconnect their rows. Leave the ZIP intact, including any nested export parts.

In the Notebook, choose **Import → Import from Notion (.zip)** or open **···** on a database. Drop the ZIP or choose it from disk. Check the counts and expand any warnings, choose a destination folder, then select **Import**. A single page or database opens directly. Several top-level items open in a new **Notion** folder. Every import creates new notes, even if you’ve imported the same archive before.

To preview from the command line and then import under an existing folder, run

```sh
etude note import-notion workspace.zip --dry-run --json
etude note import-notion workspace.zip --parent "Research" --json
```

The preview leaves notes and media untouched. The import returns `rootId`, `createdIds`, `stats` and `warnings`. The [MCP guide](mcp.md) describes importing inline bytes. The HTTP endpoint `POST /api/notes/import/notion` accepts a multipart `file` field or raw `application/zip` or `application/octet-stream` bytes. Pass `preview=1` or `dryRun=1` for the summary alone. Use `parentId` for a collection destination and `rootTitle` to name the imported root. Options can go in the query string or the multipart form.

### What comes across

- Pages keep their hierarchy. A page and its matching subfolder become one page with children. Etude uses standalone folders where there is no parent page and creates PDF notes for PDF files.
- Each database uses the full `_all.csv` when available. Etude infers property types from the headers and values, including dates, checkboxes, numbers, choices and file references. CSV does not describe the original views, formulas or rollup definitions. Etude imports their exported values and supplies its own database views.
- Matching Markdown pages become row bodies. A row’s nested notes sit under its database and link from the row. Ambiguous matches remain separate pages. Links between imported pages point to the new notes. A database CSV link on its own line becomes a linked view.
- A relation column links to rows when all its targets resolve to one database. Matching reverse links become two-way relations. Etude keeps mixed or unresolved relations as text. If a files column has both available and missing files, an extra text column preserves the original references. The importer reads attachments from the archive and leaves external links online.

The ZIP can be up to 128 MiB, with up to two nested ZIP levels, 20,000 entries, 100 MiB per entry and 512 MiB total expanded data across all parts. Each database must fit Etude’s limits of 50,000 rows and 16 MiB, and each page body must fit 5 MiB. Split larger exports by top-level page when possible.

## Exchange data

CSV export contains active rows. Markdown includes row pages. JSON preserves the complete document, including archived rows, templates and layouts. Files point to collection media. In an [open folder](folders.md), the database lives in a `.etude` file and attachments still use the collection media store.

The HTTP API returns a note with a `database` field. Use `POST /api/notes` with `{"kind":"database","title":"Tasks","template":"tasks"}` to create one. `GET /api/notes?kind=database` lists database notes and files from open folders. URL-encode the entire note id, including any slashes in a local file id.

| Request under `/api/notes/:id` | Effect |
| --- | --- |
| `PATCH` | Save a complete `database`. Include `base` with the latest note's `updated` to detect concurrent edits. A stale save returns 409. |
| `GET` or `POST /database/query` | Pass `viewId`, `filter`, `sorts`, `search`, `group` or `calculations`. The response includes raw rows, computed values, errors, groups and totals. |
| `POST /database/rows` | Add a page using `props`, an optional rich `doc`, and an optional `templateId`. Use `null` to bypass the default template. |
| `POST /database/properties`, `/database/views`, `/database/templates` | Add the supplied property, view or template. |
| `PATCH` or `DELETE` on any of those four resources followed by `/:itemId` | Edit or remove one item by id. |
| `POST /database/import-csv` | Supply `csv` text and optionally a `types` array with one entry per column. |
| `GET /export?format=csv` | Choose `csv` (default), `md` or `json`. Local files also accept `native`. |

The [MCP server](mcp.md) accepts `notes_create` with `kind` set to `database`. For `notes_database`, set `database` to the title or id, `action` to the final word of a `note db` command, `id` to the item id when needed and `data` to the query or change. Removals require `confirm` set to `true`. A read-only server permits `show`, `schema`, `row-show`, `query` and text export.
