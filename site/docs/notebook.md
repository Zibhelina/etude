---
title: Notebook & Rich Blocks
description: Complete guide to Etude's local-first Notebook — all 7 note kinds, rich slash-menu blocks, tri-state to-dos, interactive image resize & alignment, direct side-by-side columns, KaTeX math, runnable Python and JS, Excalidraw canvases, Kanban boards, wikilinks, and split panes.
section: Notebook & Files
order: 10
schema: article
last-updated: 2026-12-12
---

Etude's **Notebook** sits right beside your decks in the same offline collection, combining a Notion-style visual block editor with local-first storage, Excalidraw whiteboards, Kanban boards, PDF reading, live embedded flashcards, and full CLI/MCP automation. Every fresh collection includes a guided Notebook tutorial folder (re-addable anytime with `etude note tutorial`).

## The 7 note kinds

Every item in the Notebook tree is one of seven kinds (`kind` in CLI/API):

| Kind | What it is |
| --- | --- |
| `page` | A rich block document stored as structured ProseMirror JSON (never raw HTML), with optional icon, cover image, page width, font family, and text size. |
| `folder` | A tree container for organizing child notes (has no body of its own). |
| `canvas` | An Excalidraw whiteboard stored in Excalidraw v2 JSON (rectangles, ellipses, diamonds, text, bound arrows, lines, images, frames). |
| `pdf` | A PDF document stored in collection media and viewed with chapter outlines and page thumbnails. |
| `file` | A plain code or text file (`.py`, `.ts`, `.tex`, `.json`, `.md`, …) stored verbatim with syntax highlighting and optional Vim keybindings. |
| `web` | A self-contained HTML/CSS/JS file rendered live inside a sandboxed frame with one-click switching to its source code. |
| `kanban` | A column-based task board with draggable cards, color labels, due dates (synced into [Agenda](courses-and-agenda#agenda)), covers, WIP column limits, full rich-page card sheets, and Obsidian Kanban Markdown export. |

## Rich blocks and `/` slash commands

Type `/` at the start of a line (or after a space) inside any `page` to open the block menu, or use Markdown shortcuts directly:

### Text, layout, and structure
- **Headings 1–3** (`/h1`, `/h2`, `/h3` or `#`, `##`, `###`) and **plain paragraphs** (`/text`) with alignment, colors (`gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`), highlights, fonts (`sans`, `serif`, `mono`), and sizes.
- **Lists & tri-state to-dos:** Bulleted (`/bullet`, `-`), numbered (`/number`, `1.`), and interactive **tri-state to-do checklists** (`/todo`, `- [ ]` open, `- [/]` partial / in-progress, `- [x]` done).
- **Callouts** (`/callout` or `> [!note]`, `tip`, `warning`, `danger`, `question`) and **Blockquotes** (`/quote`, `>`).
- **Toggles & Toggle Headings** (`/toggle`, `/toggleh1`–`/toggleh3`, or `# >`, `## >`, `### >`) for collapsible notes and self-test sections.
- **Multi-column layouts & side-by-side drag:** Insert columns with `/columns2` or `/columns3` (2–4 columns via block JSON), or **drag any block directly beside another block** to create side-by-side columns automatically. Also includes **Tables** (`/table`) and **Dividers** (`/divider`, `---`).

### Math, code, and algorithms
- **KaTeX math:** Inline equations (`/inlinemath` or `$x^2$`) and display equations (`/math` or `$$...$$`), rendered live as you type.
- **Syntax-highlighted Code blocks** (`/code`, ```` ``` ````) across ~140 languages.
- **Runnable Python & JavaScript** (`/run`): Execute Python (via bundled **Pyodide** WebAssembly; packages like `numpy` and `matplotlib` download on first import with hash verification and cache in `ETUDE_HOME`) or JavaScript right inside the page.
- **Pseudocode blocks** (`/pseudocode`, ```` ```pseudo ````): Numbered algorithm listings with inline KaTeX math rendered cleanly per line.

### Visuals, media, embeds, and live Portals
- **Interactive images:** Insert images via `/image` or paste/drag (automatically copied into collection `media/`), **resize directly** with side or corner drag handles, snap to **25% / 50% / 75% / 100%** width presets, **double-click** a handle to reset width, switch **image alignment** (`left`, `center`, `right`), and **click to open a full-screen preview lightbox**. Standard Markdown width syntax (`![alt|320](src)` and `![[img.png|320]]`) round-trips cleanly across Markdown import, export, `notes_patch`, and local `.md` files.
- **Video & PDF embeds:** **Video embeds** (`/video` for local files, YouTube, or Vimeo) and **Embedded PDFs** (`/pdf`).
- **Excalidraw Canvas embeds** (`/canvas`) and **Kanban board embeds** (`/kanban`).
- **Live Portals** (`/portal` or `etude note portal <target> <page>`): Embed a live interactive window onto any `web` file, `canvas`, or `kanban` board inside a page, with full-screen zoom (narrow widgets automatically show a scaled preview with ▶ unless `<meta name="etude-min-width" content="0">` is set).
- **Sandboxed HTML blocks** (`/html`): Self-contained HTML/CSS/JS widgets living inside a single page.

### Inline flashcards right inside your notes
- **Create card** (`/create-card`): Author a flashcard directly inside a Notebook page and review it in place — it is a real Etude item scheduled in your chosen deck.
- **Study cards** (`/cards`): Embed a live interactive study queue from any deck or [search query](search) right inside a lecture page.

## Wikilinks, backlinks, and graph view

Type `[[` anywhere in a page to search and insert a live link to another note (or create a new page on the spot):

- Page links store the target's stable note ID alongside its written title (`[[Page title]]`, or with a custom display label via `label` in rich pages and `[[Page|alias]]` / `[[Page#heading]]` in Markdown files), so links follow renames automatically and unresolved links light up as soon as a page with that title is created.
- Click a link to open it; `Alt`-click or `Shift`-click places the text cursor on the link to edit without navigating.
- Inspect incoming links with **Backlinks** (`etude note backlinks <note>`) and explore how your pages connect in the interactive **Graph view** (`etude note graph`).

## Tabs, split panes, pinning, and zoom

Notebook acts as a full multi-pane workspace:

- Open notes, Ask chats, and app screens (Home, Library, Browse, Stats, Calendar/Agenda, Market, Settings, Study, Courses) as **tabs** and organize them into colored **tab groups**.
- **Split up to four panes** side by side, resize panes freely, keep **per-pane scroll positions preserved** as you switch tabs or panes, and zoom individual panes independently alongside global app zoom.
- **Pin** frequently used pages to the Notebook start page (`etude note pin <note>`) and jump straight back into recently opened notes (`etude note recent`).

## Automating Notebook via CLI and MCP

Every Notebook action is exposed through `etude note` and the [`etude mcp`](mcp) server (`notes_tree`, `notes_read`, `notes_patch`, `notes_append`, `notes_block`, `notes_canvas`, `notes_kanban`, `notes_organize`, `notes_view`). Notes can be addressed by full ID, 8-character ID prefix, exact title, or folder path (`Fall 2026/Algorithms/Week 1`):

```sh
# Inspect the tree and read a page as Markdown or numbered blocks
etude note tree
etude note read "Fall 2026/Algorithms/Week 1"
etude note read "Week 1" --blocks

# Surgical edits preserve non-Markdown blocks (columns, toggles, portals, cards)
# Supports tri-state to-dos (- [/] partial) and Markdown image widths (![alt|320](src))
etude note patch "Week 1" --old "- [ ] Read chapter 3" --new "- [/] Read chapter 3"
etude note append "Week 1" --under "Summary" --md "- Key invariant: $I(k)$ holds at every step."
etude note block "Week 1" 4 --set '{"type":"callout","attrs":{"kind":"tip"},"content":[{"type":"paragraph","content":[{"type":"text","text":"Verify base case first."}]}]}'

# Create and manipulate canvases (single ops or atomic batch with local aliases) and Kanban boards
etude note new "Study Map" --canvas
etude note canvas add "Study Map" rectangle --x 0 --y 0 --text "Encode" --background blue
etude note canvas batch "Study Map" --ops '[{"action":"add","type":"ellipse","as":"a","x":0,"y":120,"text":"A"},{"action":"add","type":"ellipse","as":"b","x":220,"y":120,"text":"B"},{"action":"add","type":"arrow","from":"a","to":"b"}]'
etude note new "Sprint" --kanban --columns "Backlog,Doing,Done"
etude note kanban add "Sprint" "Problem Set 2" --column "Backlog" --due tomorrow --label "Algorithms:blue"
```

> [!TIP]
> The desktop app can stay open while scripts or MCP agents edit notes: open pages receive updates live and merge them with what you are typing. For large automated edits, run `etude db backup` first.

Want to edit plain Markdown folders straight on disk instead of inside `etude.db`? Continue to [Local Folders & Plain Files](local-folders).
