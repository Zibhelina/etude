import { command, group } from "../registry.ts";

group({ name: "agenda", summary: "What's coming and what's late: exam deadlines and dated tasks", defaultVerb: "list" });

command({
  name: "agenda list",
  summary: "Exam deadlines of active decks and dates on open kanban cards and database rows, by day, late tasks included.",
  description:
    "An exam is a deck's `deadline` (its own, its preset's or inherited); a subdeck on the same deadline as its parent is listed once, on the parent. A task is an open kanban card with a due day or a dated database row outside completed statuses. Archived notes and rows are omitted. Boards and databases kept as files in folders on disk aren't included. Days are local.",
  flags: [
    { name: "past", type: "boolean", description: "Also list exams that have passed." },
    { name: "kind", type: "string", values: ["exam", "task"], description: "Only exams, or only tasks." },
  ],
  examples: ["etude agenda", "etude agenda list --kind exam --past"],
  output: "{ today, items: [{ kind: exam, date, at, title, deck, cards, unseen } | { kind: task, date, title, noteId, board, column, cardId, propertyId?, end? }] }, sorted by date then title",
  run(ctx) {
    const a = ctx.e.agenda({ past: !!ctx.flags.past });
    return ctx.flags.kind ? { ...a, items: a.items.filter((i) => i.kind === ctx.flags.kind) } : a;
  },
});

command({
  name: "agenda export",
  summary: "The agenda as an iCalendar (.ics) file, to import into a calendar app.",
  description:
    "Lists what `agenda list` lists. An exam is a one-hour event starting at the deadline; a task is an all-day event on its due day. The export is one-way: each event keeps its UID when its date or title changes, but nothing is read back from the calendar.",
  flags: [
    { name: "past", type: "boolean", description: "Also include exams that have passed." },
    { name: "kind", type: "string", values: ["exam", "task"], description: "Only exams, or only tasks." },
    { name: "output", short: "o", type: "string", description: "Write to this file instead of stdout.", placeholder: "PATH" },
  ],
  writes: true,
  examples: ["etude agenda export -o agenda.ics", "etude agenda export --kind exam --past"],
  output: "the .ics text (or { file } with -o)",
  async run(ctx) {
    const out = ctx.e.agendaIcs({ past: !!ctx.flags.past, kind: ctx.flags.kind });
    if (ctx.flags.output) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(ctx.flags.output, out);
      return { file: ctx.flags.output };
    }
    return out;
  },
});
