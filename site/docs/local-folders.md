---
title: Local Folders & Plain Files
description: Open existing folders and Obsidian vaults straight from disk in Etude Notebook without copying, edit .md and .etude files safely, and sync folders across devices.
section: Notebook & Files
order: 11
schema: article
last-updated: 2026-12-08
---

Etude can open any folder on your computer directly inside the Notebook sidebar without copying or importing files into SQLite. Every file stays in its native format on disk — `.md` remains plain Markdown, `.py` stays Python, `.pdf` stays PDF, and rich Etude pages save beside them as `.etude` JSON files — so you can open the same folder in Obsidian, VS Code, or Git at the same time.

> [!NOTE]
> Direct disk folders are available in the **desktop app** and **`etude serve`**. The browser WebAssembly edition and phone PWAs do not have local filesystem mounts (though they continue syncing the rest of your collection normally).

## Opening a folder

- **In the app:** Right-click **Notebook** in the sidebar → **Open a folder from this computer…** (or **Import → Open a folder where it is, without importing…** on the start page).
- **From the CLI:**

```sh
etude folder open ~/Notes
etude folder open ~/vault --name Vault --trash .trash
etude folder list
etude folder close Vault   # detaches from Notebook; files stay untouched on disk
```

Folders load lazily when unfolded, so mounting a large directory costs nothing until you expand it. Dotfiles and dotfolders stay hidden by default; toggle them per folder from the folder menu or with `etude folder edit Vault --hidden show`.

## How each file format opens

Etude preserves every file's existing format and chooses the matching editor:

| File type | How it opens in Etude |
| --- | --- |
| `.md`, `.markdown` | Live-preview Markdown editor (inline rendering with raw markup revealed under your cursor, plus **Source mode**). |
| `.etude` | Native Etude JSON file opened in its full editor (`page`, `canvas`, or `kanban`), created via **New page / canvas / kanban** inside the folder. Unrecognized or newer-schema `.etude` files fall back to read-only text with an explanation. |
| `.html`, `.htm` | Sandboxed live web file with one-click access to its HTML/CSS/JS source. |
| Code & text (`.py`, `.ts`, `.tex`, `.json`, `.txt`, …) | Syntax-highlighted file editor with optional Vim bindings. |
| `.pdf` | Built-in PDF reader with outlines and thumbnails. |
| Images, audio, video | Native inline media viewer (streamed with HTTP range support). |
| Other files | Metadata view (name, size, path); small unknown-extension text files open as text. |

### Obsidian vault compatibility

The Markdown editor natively supports common Obsidian conventions on top of standard Markdown:

- `[[wikilinks]]` and `[[wikilinks|custom label]]` (resolved Obsidian-style: sibling path, folder-root path, or nearest file of that name anywhere in the folder)
- `![[image.png]]` and `![](image.png)` rendered inline
- `==highlights==`, `%%comments%%`, `#tags`, interactive `- [ ]` checkboxes, `> [!note]` callouts, formatted tables, `$inline$`/`$$block$$` KaTeX math, and YAML frontmatter between `---` lines.

Images pasted into a `.etude` page or canvas inside a folder are stored in the collection's `media/` folder; a canvas embedded via `/canvas` from a file-backed page is created as a `.etude` file beside that page.

## Moving notes between your collection and disk

Drag notes directly between your collection tree and any mounted disk folder, or run the verified CLI commands:

```sh
# Move (or copy with --keep) collection notes out to disk as real files
etude folder take "Journal" Notes --dry-run
etude folder take "Journal" Notes --yes

# Bring files from a disk folder into the SQLite collection
etude folder bring "Notes/Plan.etude" --dry-run
etude folder bring "Notes/Plan.etude" --into "Courses"
```

- **`take` (collection → disk):** Pages, canvases, and Kanban boards become `Name.etude`; web files become `.html`; file notes and PDFs keep their native files; folders become directories. Etude verifies every written file by reading it back, rewrites internal links to point at the new files, preserves pins and timestamps, and moves the old collection copies to **Archive** (not deleted). Shared-space notes stay in the collection.
- **`bring` (disk → collection):** `.etude` files restore as native pages/canvases/boards, Markdown/text becomes file notes, `.html` becomes web notes, and `.pdf` becomes PDF notes. Binary media files (images, audio, video) have no standalone note kind and are refused before anything changes; moved originals go to the folder's trash.

## Safe saving, external edits, trash, and custom ordering

- **Atomic writes:** Opening a file never modifies it. Saves write to a temporary sibling file and atomically rename into place, preserving Windows CRLF line endings and UTF-8 BOMs.
- **External edit merging:** Changes made by Obsidian, Git, or another editor appear automatically. If an external program edits a file while you are typing, Etude merges both sets of changes line by line (keeping both versions on conflicting lines so work is never silently overwritten).
- **Safety limits:** Non-UTF-8 files and text files larger than **5 MiB** open read-only.
- **Trash instead of permanent deletion:** Removing a file moves it into the folder's trash directory (`.trash` by default, configurable with `--trash`) with toast **Undo** or `etude folder restore`.
- **Custom manual ordering:** Disk directories are normally sorted by name (folders first). Dragging items into a custom order saves that order inside your local Etude collection without writing hidden metadata files into your disk folder; reset anytime via **Sort by name** or `etude folder sort <folder>`.
- **Fast search:** Start-page search and `etude folder search <words>` search mounted folders (using `ripgrep` when installed, or walking the directory otherwise), skipping `node_modules`, `__pycache__`, and trash.

## Syncing local folders across devices

You have two equally supported ways to sync mounted folders:

1. **External file sync (free, zero Etude account):** Sync the folder with **Syncthing**, **Git**, **Dropbox**, **iCloud Drive**, or a network share. Etude picks up incoming file changes automatically.
2. **Encrypted Etude Sync for local folders:** With [Etude Sync](sync) enabled, right-click any mounted folder (or subfolder) → **Sync to your other devices…** to mark this computer as the folder's **home**, then link it to any path on another desktop computer via **Open a folder → Synced from your other devices**.
   - Files travel encrypted with your vault key (counting toward Sync storage; replaced or deleted versions are cleaned out on the next sync).
   - Renames and moves propagate without re-uploading bytes; removals move files to trash rather than permanently deleting them.
   - Simultaneous edits keep the home device's filename and save the competing version beside it as `name (conflict YYYY-MM-DD HHMMSS).md`.
   - Bulk-deletion safety pauses sync if more than 20 files and over half the folder disappear at once until you confirm (**Go ahead** / `etude folder sync go`).
   - Skips dotfiles (unless shown), trash, `node_modules`, `.git`, symlinks outside the folder, empty directories, and files over **100 MiB**.

```sh
etude folder sync on Notes/Journal --dry-run
etude folder sync on Notes/Journal
etude folder sync list
etude folder sync link Journal ~/Journal
etude folder sync go Journal
etude folder sync off Journal            # add --everywhere to stop on all devices
etude sync now
```

## CLI and MCP access (`fs:` IDs)

Every file in a mounted folder can be addressed by `FolderName/path/inside`, its absolute path on disk, or its stable `fs:…` ID (returned by `etude folder ls` or `etude folder where`):

```sh
etude folder ls Vault/Journal
etude folder read Vault/Journal/Monday.md --lines
etude folder patch Vault/Journal/Monday.md --old "draft" --new "final"
etude folder new Vault/Journal Tuesday.md --content "# Tuesday"
etude folder new Vault/Journal "Reading list" --md "- [ ] Dune"   # no extension → Reading list.etude
etude folder rename Vault/Journal/Tuesday.md Wednesday
etude folder move Vault/Journal/Wednesday.md Vault/Archive
etude folder search "eigenvector"
etude folder where ~/vault/Journal/Monday.md
```

In-app **Ask Etude** can read, search, and edit files inside folders you have explicitly opened (subject to your chat permission mode), but it cannot mount/unmount folders or change which folders sync. External MCP clients (`etude mcp`) can work with `fs:` IDs through `etude_run` and Notebook tools.

## Current limitations

- **No multi-user sharing on disk folders:** Local folders sync only across your own devices via Etude Sync (or external tools like Syncthing/Git); collaborative shared Notebook spaces currently apply to collection-stored notes.
- **No automatic `.md` ↔ `.etude` conversion:** Markdown files remain Markdown and `.etude` files remain rich block documents — each stays in its native format.
- **Desktop / server only:** Local disk mounts are unavailable in the serverless web app and phone PWAs.
