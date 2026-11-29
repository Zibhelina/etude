import { command, group } from "../registry.ts";

group({ name: "agenda", summary: "What's coming and what's late: exam deadlines and kanban due dates", defaultVerb: "list" });

command({
  name: "agenda list",
  summary: "Exam deadlines of active decks and due kanban cards, by day, late tasks included.",
  description:
    "An exam is a deck's `deadline` (its own, its preset's or inherited); a subdeck on the same deadline as its parent is listed once, on the parent. A task is a kanban card with a due day, outside done columns, on a board that isn't archived. Boards kept as files in folders on disk aren't included. Days are local.",
  flags: [
    { name: "past", type: "boolean", description: "Also list exams that have passed." },
    { name: "kind", type: "string", values: ["exam", "task"], description: "Only exams, or only tasks." },
  ],
  examples: ["etude agenda", "etude agenda list --kind exam --past"],
  output: "{ today, items: [{ kind: exam, date, at, title, deck, cards, unseen } | { kind: task, date, title, noteId, board, column, cardId }] }, sorted by date then title",
  run(ctx) {
    const a = ctx.e.agenda({ past: !!ctx.flags.past });
    return ctx.flags.kind ? { ...a, items: a.items.filter((i) => i.kind === ctx.flags.kind) } : a;
  },
});
