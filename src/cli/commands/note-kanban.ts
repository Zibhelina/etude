// etude note kanban …: boards, columns and cards.
import { command, CliError, type CliValues, type Ctx, type FlagsOf } from "../registry.ts";
import { parseJson, textInput } from "../input.ts";
import { checkDoc, docFromText, type DocNode, type Note } from "../../core/notes.ts";
import { resolveNote } from "../../core/note-operations.ts";
import { blocksFromMarkdown, insertBlocks, patchDoc } from "../../core/notes-edit.ts";
import { addCard, archiveCard, editCard, editColumn, findCard, moveCard } from "../../core/kanban.ts";
import { addDays, isValidDay, localDayKey } from "../../core/calendar-time.ts";
import { mdContext, saveNote } from "./note-shared.ts";

// ---------------------------------------------------------------- kanban boards

const boardOf = (ctx: Ctx<{ board: string }>) => {
  const n = resolveNote(ctx.e, ctx.args.board);
  if (n.kind !== "kanban" || !n.board) throw new CliError(`"${n.title}" isn't a kanban board`);
  return { ...n, board: n.board };
};
const dueOf = (v: unknown): string | null | undefined => {
  if (v === undefined) return undefined;
  const s = String(v).trim().toLowerCase();
  if (s === "" || s === "none") return null;
  if (s === "today") return localDayKey(new Date());
  if (s === "tomorrow") return addDays(localDayKey(new Date()), 1);
  if (!isValidDay(s)) throw new CliError("--due is a day: YYYY-MM-DD, today, tomorrow or none");
  return s;
};
const cardFlags = [
  { name: "due", type: "string", description: "Due day: YYYY-MM-DD, today, tomorrow, or none to clear it.", placeholder: "DAY" },
  { name: "label", type: "string", multiple: true, description: "A label by name (made if the board doesn't have it; name:colour picks its colour). Repeat for more.", placeholder: "NAME" },
  { name: "cover", type: "string", description: "A colour across the top: grey, red, orange, gold, green, teal, blue, purple, pink, or none.", placeholder: "COLOUR" },
  { name: "text", type: "string", description: "The card's page as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` to-dos (they show as n/m on the card). `-` reads stdin." },
  { name: "md", type: "string", description: "The card's page as Markdown (headings, - [ ] to-dos, tables, pictures, [[links]]). `-` reads stdin.", placeholder: "MARKDOWN" },
  { name: "doc", type: "string", description: "The card's page as a document tree (ProseMirror JSON). `-` reads stdin." },
] as const;
const cardDoc = (ctx: Ctx<CliValues, Pick<FlagsOf<typeof cardFlags>, "text" | "md" | "doc">>): DocNode | undefined => {
  const text = textInput(ctx, ctx.flags.text, undefined);
  const md = textInput(ctx, ctx.flags.md, undefined);
  const raw = ctx.flags.doc === "-" ? ctx.stdin() : ctx.flags.doc;
  if ([text, md, raw].filter((x) => x !== undefined).length > 1) throw new CliError("give one of --md, --text or --doc");
  if (md !== undefined) return { type: "doc", content: md.trim() ? blocksFromMarkdown(md, mdContext(ctx)) : [{ type: "paragraph" }] };
  return raw !== undefined ? checkDoc(parseJson(raw, "--doc")) : text !== undefined ? docFromText(text) : undefined;
};
const coverOf = (v: unknown) => (v === undefined ? undefined : String(v) === "none" ? null : String(v));
/** The board in short: each column with its cards, for reading at a glance. */
function boardBrief(n: Note) {
  const b = n.board;
  if (!b) throw new CliError(`"${n.title}" isn't a kanban board`);
  const label = new Map(b.labels.map((l) => [l.id, l.name]));
  const doneOf = (doc: DocNode) => {
    let all = 0, done = 0;
    const walk = (x: DocNode) => {
      if (x.type === "taskItem") {
        all++;
        if (x.attrs?.checked) done++;
      }
      x.content?.forEach(walk);
    };
    walk(doc);
    return all ? `${done}/${all}` : undefined;
  };
  return {
    id: n.id,
    title: n.title,
    columns: b.columns.map((c) => ({
      id: c.id, name: c.name, ...(c.limit ? { limit: c.limit } : {}), ...(c.done ? { done: true } : {}),
      cards: c.cards.map((k: string) => { const x = b.cards[k]; return { id: x.id, title: x.title, ...(x.due ? { due: x.due } : {}), ...(x.labels.length ? { labels: x.labels.map((l: string) => label.get(l)) } : {}), ...(doneOf(x.doc) ? { todos: doneOf(x.doc) } : {}) }; }),
    })),
    ...(b.archived.length ? { archived: b.archived.length } : {}),
  };
}

export function registerNoteKanban() {
  command({
    name: "note kanban",
    summary: "A kanban board at a glance: each column with its cards (id, title, due day, labels, to-dos done).",
    args: [{ name: "board", description: "The board: id (or its start), exact title, or path.", required: true }],
    flags: [{ name: "full", type: "boolean", description: "The whole board: every card's page, labels, colours, archived cards." }],
    examples: ['etude note kanban "Sprint"', 'etude note kanban "Sprint" --full'],
    output: "{ id, title, columns: [{ id, name, limit?, done?, cards: [{ id, title, due?, labels?, todos? }] }], archived? } (or the note with its board, with --full)",
    run(ctx) {
      const n = boardOf(ctx);
      return ctx.flags.full ? n : boardBrief(n);
    },
  });

  command({
    name: "note kanban add",
    summary: "Add a card to a board: at the end of a column (the first by default), with a due day, labels, a cover and a page.",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "title", description: "The card's title.", required: true },
    ],
    flags: [{ name: "column", type: "string", description: "The column: its name, id or number (1 = first).", placeholder: "COLUMN" }, { name: "at", type: "number", description: "Its place in the column (0 = top). The bottom by default.", placeholder: "N" }, ...cardFlags],
    writes: true,
    dryRun: true,
    examples: ['etude note kanban add "Sprint" "Lab 2 · DNS" --column Doing --due 2026-11-08 --label "Networking:blue" --text "- [ ] traces\\n- [ ] Q1–Q9"'],
    output: "{ card, column, board } (the board in short)",
    run(ctx) {
      const n = boardOf(ctx);
      const { board, card } = addCard(n.board, ctx.flags.column, { title: ctx.args.title, due: dueOf(ctx.flags.due) ?? null, labels: ctx.flags.label, cover: coverOf(ctx.flags.cover) ?? null, doc: cardDoc(ctx), at: ctx.flags.at });
      if (ctx.dry) return { card, column: board.columns.find((c) => c.cards.includes(card.id))!.name, board: boardBrief({ ...n, board }) };
      const saved = saveNote(ctx, n, { board });
      return { card: saved.board!.cards[card.id], column: saved.board!.columns.find((c) => c.cards.includes(card.id))!.name, board: boardBrief(saved) };
    },
  });

  command({
    name: "note kanban move",
    summary: "Move a card to a column (and a place in it); an archived card comes back this way too.",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "card", description: "The card: id, or its exact title.", required: true },
      { name: "column", description: "The column: its name, id or number (1 = first).", required: true },
    ],
    flags: [{ name: "at", type: "number", description: "Its place in the column (0 = top). The bottom by default.", placeholder: "N" }],
    writes: true,
    dryRun: true,
    examples: ['etude note kanban move "Sprint" "Lab 2 · DNS" Done', 'etude note kanban move "Sprint" a1b2c3d4 2 --at 0'],
    output: "the board in short, as `note kanban` prints it",
    run(ctx) {
      const n = boardOf(ctx);
      const board = moveCard(n.board, ctx.args.card, ctx.args.column, ctx.flags.at);
      return boardBrief(saveNote(ctx, n, { board }));
    },
  });

  command({
    name: "note kanban edit",
    summary: "Change a card: its title, due day, labels, cover or page.",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "card", description: "The card: id, or its exact title.", required: true },
    ],
    flags: [
      { name: "title", type: "string", description: "New title." },
      { name: "no-labels", type: "boolean", description: "Take every label off." },
      ...cardFlags,
      { name: "old", type: "string", description: "Find-and-replace in the card's page: the text to replace, as `note kanban card` shows it (with --new).", placeholder: "TEXT" },
      { name: "new", type: "string", description: "What goes in place of --old (Markdown; empty removes it).", placeholder: "TEXT" },
      { name: "all", type: "boolean", description: "With --old: every place it appears." },
      { name: "append", type: "string", description: "Add Markdown at the end of the card's page. `-` reads stdin.", placeholder: "MARKDOWN" },
    ],
    writes: true,
    dryRun: true,
    examples: ['etude note kanban edit "Sprint" "Lab 2 · DNS" --due tomorrow --label Urgent', 'etude note kanban edit "Sprint" "Lab 2 · DNS" --old "- [ ] Q1–Q9" --new "- [x] Q1–Q9"', 'etude note kanban edit "Sprint" "Lab 2 · DNS" --append "- [ ] write-up"'],
    output: "{ card, board } (the board in short)",
    run(ctx) {
      const n = boardOf(ctx);
      const card = findCard(n.board, ctx.args.card);
      const id = card.id;
      let doc = cardDoc(ctx);
      if (ctx.flags.old !== undefined || ctx.flags.append !== undefined) {
        if (doc !== undefined) throw new CliError("--old/--append change part of the page; --md, --text and --doc replace all of it: pick one");
        const mc = mdContext(ctx);
        doc = card.doc;
        if (ctx.flags.old !== undefined) {
          if (ctx.flags.new === undefined) throw new CliError('give --new with --old ("" removes it)');
          doc = patchDoc(doc, ctx.flags.old, ctx.flags.new, { all: !!ctx.flags.all, ctx: mc }).doc;
        }
        const add = ctx.flags.append === "-" ? ctx.stdin() : ctx.flags.append;
        if (add !== undefined) doc = insertBlocks(doc, blocksFromMarkdown(add, mc)).doc;
      }
      const board = editCard(n.board, id, { title: ctx.flags.title, due: dueOf(ctx.flags.due), labels: ctx.flags["no-labels"] ? [] : ctx.flags.label?.length ? ctx.flags.label : undefined, cover: coverOf(ctx.flags.cover), doc });
      const out = saveNote(ctx, n, { board });
      return { card: out.board!.cards[id], board: boardBrief(out) };
    },
  });

  command({
    name: "note kanban card",
    summary: "One card: its column, due day, labels, cover, and its page as Markdown.",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "card", description: "The card: id, or its exact title.", required: true },
    ],
    examples: ['etude note kanban card "Sprint" "Lab 2 · DNS"'],
    output: "{ id, title, column, due, labels, cover, archived, markdown }",
    async run(ctx) {
      const { docToMarkdown } = await import("../../core/notes-md.ts");
      const n = boardOf(ctx);
      const c = findCard(n.board, ctx.args.card);
      const b = n.board!;
      const col = b.columns.find((x) => x.cards.includes(c.id));
      const label = new Map(b.labels.map((l) => [l.id, l.name]));
      return { id: c.id, title: c.title, column: col?.name ?? null, due: c.due, labels: c.labels.map((l) => label.get(l) ?? l), cover: c.cover, archived: !col, markdown: docToMarkdown(c.doc).trimEnd() };
    },
  });

  command({
    name: "note kanban archive",
    summary: "Archive a card (it keeps its page, out of every column), or with --restore bring it back to the first column.",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "card", description: "The card: id, or its exact title.", required: true },
    ],
    flags: [{ name: "restore", type: "boolean", description: "Bring an archived card back." }],
    writes: true,
    dryRun: true,
    output: "the board in short, as `note kanban` prints it",
    run(ctx) {
      const n = boardOf(ctx);
      const board = archiveCard(n.board, ctx.args.card, !ctx.flags.restore);
      return boardBrief(saveNote(ctx, n, { board }));
    },
  });

  command({
    name: "note kanban column",
    summary: "Add a column (when no column has this name) or change one: rename it, colour it, give it a limit, make its cards count as done, move it, or remove it (its cards go to the archive).",
    args: [
      { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
      { name: "column", description: "The column's name or id (a new name adds a column).", required: true },
    ],
    flags: [
      { name: "rename", type: "string", description: "New name.", placeholder: "NAME" },
      { name: "color", type: "string", description: "grey, red, orange, gold, green, teal, blue, purple or pink.", placeholder: "COLOUR" },
      { name: "limit", type: "number", description: "How many cards it should hold at most (shown, not enforced); 0 for none.", placeholder: "N" },
      { name: "done", type: "boolean", description: "Its cards count as done." },
      { name: "not-done", type: "boolean", description: "Its cards don't count as done." },
      { name: "at", type: "number", description: "Move it to this place (0 = first).", placeholder: "N" },
      { name: "remove", type: "boolean", description: "Remove the column; its cards go to the archive." },
    ],
    writes: true,
    dryRun: true,
    examples: ['etude note kanban column "Sprint" Review --at 2 --color purple', 'etude note kanban column "Sprint" Doing --limit 3', 'etude note kanban column "Sprint" Done --done'],
    output: "the board in short, as `note kanban` prints it",
    run(ctx) {
      const n = boardOf(ctx);
      if (ctx.flags.done && ctx.flags["not-done"]) throw new CliError("--done or --not-done, not both");
      const board = editColumn(n.board, ctx.args.column, { name: ctx.flags.rename, color: ctx.flags.color, limit: ctx.flags.limit === undefined ? undefined : ctx.flags.limit === 0 ? null : ctx.flags.limit, done: ctx.flags.done ? true : ctx.flags["not-done"] ? false : undefined, at: ctx.flags.at, remove: !!ctx.flags.remove });
      return boardBrief(saveNote(ctx, n, { board }));
    },
  });
}
