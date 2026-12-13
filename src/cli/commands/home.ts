import { buildHomeSummary, recordHomeVisit, spreadBacklog, undoSpreadBacklog } from "../../core/home.ts";
import { command, group } from "../registry.ts";

group({
  name: "home",
  summary: "Morning Desk daily snapshot, non-destructive backlog spreading, and recent-item visits",
  defaultVerb: "summary",
});

command({
  name: "home summary",
  summary: "Morning Desk daily snapshot: learner state, today's due/overdue/warm-up counts and decks, Jump Back In recent items, upcoming 7-day exams/events/tasks, and progress.",
  examples: ["etude home", "etude home summary"],
  output: "{ state, generatedAt, greetingName, today, progress, jumpBackIn, upcoming, discovery }",
  run: (ctx) => buildHomeSummary(ctx.e),
});

command({
  name: "home spread-backlog",
  summary: "Spread due/overdue review cards non-destructively across N days (highest retrievability first, leaving FSRS stability/difficulty/reps/lapses untouched).",
  flags: [
    { name: "days", type: "number", default: 7, description: "Number of days to spread the backlog across (integer from 2 to 30)." },
  ],
  writes: true,
  dryRun: "self",
  examples: ["etude home spread-backlog", "etude home spread-backlog --days 10", "etude home spread-backlog --days 7 --dry-run"],
  output: "{ spread, days, undoToken, previous } (with --dry-run: { dryRun: true, spread, days, undoToken: null, previous })",
  run(ctx) {
    const res = spreadBacklog(ctx.e, { days: ctx.flags.days, dryRun: ctx.dry });
    if (ctx.dry) return { dryRun: true, spread: res.count, days: res.days, undoToken: null, previous: res.previous };
    return { spread: res.count, days: res.days, undoToken: res.token || null, previous: res.previous };
  },
});

command({
  name: "home undo-spread",
  summary: "Undo a backlog spread, restoring each untouched card's original due timestamp.",
  args: [
    { name: "token", description: "Undo token from `home spread-backlog`. When omitted, undoes the most recent spread." },
  ],
  writes: true,
  examples: ["etude home undo-spread", "etude home undo-spread <token>"],
  output: "{ restored }",
  run: (ctx) => undoSpreadBacklog(ctx.e, { token: ctx.args.token ? String(ctx.args.token) : undefined }),
});

command({
  name: "home visit",
  summary: "Record a visit to a deck, course, page, canvas, PDF, or chat for Home's Jump Back In list (passive visits under 10s are ignored unless --mutated).",
  args: [
    { name: "kind", required: true, description: "Item kind: deck, course, page, database, canvas, pdf, or chat." },
    { name: "id", required: true, description: "Item identifier (note id, deck id/name, course id, or chat id)." },
  ],
  flags: [
    { name: "dwell-ms", type: "number", description: "Continuous dwell time in milliseconds (passive visits under 10000 ms are ignored unless --mutated)." },
    { name: "mutated", type: "boolean", description: "Count as an active edit or study mutation regardless of dwell time." },
  ],
  writes: true,
  examples: ["etude home visit page abc12345 --dwell-ms 15000", 'etude home visit deck "Linear Algebra" --mutated'],
  output: "{ recorded }",
  run: (ctx) =>
    recordHomeVisit(ctx.e, {
      kind: String(ctx.args.kind),
      id: String(ctx.args.id),
      dwellMs: ctx.flags["dwell-ms"],
      mutated: !!ctx.flags.mutated,
    }),
});
