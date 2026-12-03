// The agenda: exam deadlines and kanban due days, by local day. The zone is set before any date is made.
process.env.TZ = "America/Vancouver";

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { addCard, archiveCard, emptyBoard, type KanbanBoard } from "../src/core/kanban.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import { agendaDay, groupAgenda } from "../web/src/lib/agenda.ts";

const at = (y: number, mo: number, d: number, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi);

async function setup(t: TestContext, clock = at(2026, 12, 1), path = ":memory:") {
  t.mock.timers.enable({ apis: ["Date"], now: clock.getTime() });
  const e = await Etude.open(path);
  t.after(() => e.close());
  return e;
}

const card = (e: Etude, id: string, deck: string) => e.upsertItem({ id, type: "basic", deck, fields: { front: id, back: id } });
const deadline = (e: Etude, deck: string, d: Date) => e.updateDeck(deck, { config: { deadline: d.toISOString() } });
const exams = (e: Etude, past = false) => e.agenda({ past }).items.flatMap((i) => (i.kind === "exam" ? [i] : []));
const titles = (e: Etude) => e.agenda().items.map((i) => i.title);

function board(...cards: [column: number, title: string, due: string | null][]): KanbanBoard {
  let b = emptyBoard();
  for (const [column, title, due] of cards) b = addCard(b, b.columns[column].id, { title, due }).board;
  return b;
}

test("an inherited deadline shows once, on the parent, with the subtree's cards", async (t) => {
  const e = await setup(t);
  card(e, "a", "Net::A");
  card(e, "b", "Net::A::Deep");
  card(e, "c", "Net");
  deadline(e, "Net", at(2026, 12, 10, 14));
  assert.deepEqual(exams(e), [{ kind: "exam", date: "2026-12-10", at: at(2026, 12, 10, 14).toISOString(), title: "Net", deck: "Net", cards: 3, unseen: 3 }]);
  // Set again on a subdeck, it's still the same exam.
  deadline(e, "Net::A", at(2026, 12, 10, 14));
  assert.deepEqual(exams(e).map((x) => x.deck), ["Net"]);
});

test("a subdeck with a different deadline shows too, and so does its own subdeck's return to the first", async (t) => {
  const e = await setup(t);
  card(e, "a", "Net::A::Deep");
  deadline(e, "Net", at(2026, 12, 10));
  deadline(e, "Net::A", at(2026, 12, 5));
  deadline(e, "Net::A::Deep", at(2026, 12, 10));
  assert.deepEqual(exams(e).map((x) => [x.deck, x.date]), [["Net::A", "2026-12-05"], ["Net::A::Deep", "2026-12-10"], ["Net", "2026-12-10"]]);
});

test("which decks have an exam: cards or an own deadline, a valid date, not archived, any scheduler", async (t) => {
  const e = await setup(t);
  e.savePreset({ id: "exam", name: "Exam", config: { deadline: at(2026, 12, 8).toISOString() } });
  e.ensureDeck("Empty::Child");
  e.ensureDeck("Preset");
  e.updateDeck("Preset", { presetId: "exam" });
  assert.deepEqual(exams(e).map((x) => [x.deck, x.cards]), [["Preset", 0]]);
  deadline(e, "Empty", at(2026, 12, 9));
  assert.deepEqual(exams(e).map((x) => x.deck), ["Preset", "Empty"]);
  card(e, "d", "Drill");
  e.updateDeck("Drill", { config: { scheduler: "drill", deadline: at(2026, 12, 12).toISOString() } });
  card(e, "bad", "Bad");
  e.db.run("UPDATE decks SET config = ? WHERE name = 'Bad'", JSON.stringify({ deadline: "someday" }));
  card(e, "old", "Old::Sub");
  deadline(e, "Old", at(2026, 12, 11));
  e.setDeckArchived("Old", true, { subdecks: true });
  assert.deepEqual(exams(e).map((x) => x.deck), ["Preset", "Empty", "Drill"]);
  // An active subdeck of an archived deck stands on its own.
  e.setDeckArchived("Old::Sub", false);
  assert.deepEqual(exams(e).map((x) => x.deck), ["Preset", "Empty", "Old::Sub", "Drill"]);
});

test("past exams only when asked", async (t) => {
  const e = await setup(t, at(2026, 12, 1, 12));
  for (const [deck, when] of [["Yesterday", at(2026, 11, 30)], ["Now", at(2026, 12, 1, 12)], ["Tonight", at(2026, 12, 1, 18)]] as const) {
    card(e, deck, deck);
    deadline(e, deck, when);
  }
  assert.deepEqual(exams(e).map((x) => x.deck), ["Tonight"]);
  assert.deepEqual(exams(e, true).map((x) => x.deck), ["Yesterday", "Now", "Tonight"]);
});

test("tasks: open columns only, late ones included, archived cards and boards left out", async (t) => {
  const e = await setup(t);
  let b = board([0, "Late", "2026-11-01"], [1, "Doing", "2026-12-03"], [2, "Done", "2026-12-02"], [0, "Undated", null], [0, "Archived", "2026-12-02"]);
  b = archiveCard(b, "Archived");
  const note = e.notes.create({ kind: "kanban", title: "Plan", board: b });
  const items = e.agenda().items;
  assert.deepEqual(items[0], { kind: "task", date: "2026-11-01", title: "Late", noteId: note.id, board: "Plan", column: "To do", cardId: b.columns[0].cards[0] });
  assert.deepEqual(items.map((i) => i.title), ["Late", "Doing"]);

  const own = e.notes.create({ kind: "kanban", title: "Gone", board: board([0, "On an archived board", "2026-12-02"]) });
  e.notes.setArchived(own.id, true);
  const folder = e.notes.create({ kind: "folder", title: "Old" });
  const inner = e.notes.create({ kind: "folder", title: "Inner", parentId: folder.id });
  e.notes.create({ kind: "kanban", title: "Deep", parentId: inner.id, board: board([0, "Under an archived folder", "2026-12-02"]) });
  // Only the ancestor is marked, as a note moved under it by Sync would be.
  e.db.run("UPDATE notes SET archived = 1 WHERE id = ?", folder.id);
  assert.deepEqual(titles(e), ["Late", "Doing"]);
});

test("a board that can't be read, or a date that isn't a day, doesn't break the agenda", async (t) => {
  const e = await setup(t);
  e.notes.create({ kind: "kanban", title: "Good", board: board([0, "Fine", "2026-12-02"], [0, "No such day", "2026-02-30"]) });
  for (const scene of ["{nope", "null", "[]", JSON.stringify({ columns: [null, { cards: "x" }, { cards: ["missing", "constructor", 7] }], cards: {} })]) {
    const n = e.notes.create({ kind: "kanban", title: "Broken" });
    e.db.run("UPDATE notes SET scene = ? WHERE id = ?", scene, n.id);
  }
  assert.deepEqual(titles(e), ["Fine"]);
});

test("days are local around midnight, and items go by day then title", async (t) => {
  // 23:30 on 1 December in Vancouver is already 2 December in UTC.
  const e = await setup(t, at(2026, 12, 1, 23, 30));
  card(e, "a", "Zoology");
  deadline(e, "Zoology", at(2026, 12, 1, 23, 45));
  card(e, "b", "Algebra");
  deadline(e, "Algebra", at(2026, 12, 2, 0, 15));
  e.notes.create({ kind: "kanban", title: "Plan", board: board([0, "Botany", "2026-12-01"], [0, "Zebra", "2026-11-30"]) });
  const a = e.agenda();
  assert.equal(a.today, "2026-12-01");
  assert.deepEqual(a.items.map((i) => [i.date, i.title]), [["2026-11-30", "Zebra"], ["2026-12-01", "Botany"], ["2026-12-01", "Zoology"], ["2026-12-02", "Algebra"]]);
});

test("the page's groups", () => {
  const now = at(2026, 12, 1, 12).getTime();
  const task = (date: string) => ({ kind: "task" as const, date });
  const exam = (when: Date, date: string) => ({ kind: "exam" as const, date, at: when.toISOString() });
  const items = [
    exam(at(2026, 11, 20), "2026-11-20"),
    task("2026-11-30"),
    exam(at(2026, 12, 1, 8), "2026-12-01"),
    task("2026-12-01"),
    exam(at(2026, 12, 1, 18), "2026-12-01"),
    task("2026-12-02"),
    task("2026-12-08"),
    task("2026-12-09"),
  ];
  const shape = (past: boolean) => groupAgenda(items, "2026-12-01", now, past).map((g) => [g.title, g.items.map((i) => items.indexOf(i))]);
  const upcoming = [["Overdue", [1]], ["Today", [3, 4]], ["Next 7 days", [5, 6]], ["Later", [7]]];
  assert.deepEqual(shape(false), upcoming);
  assert.deepEqual(shape(true), [...upcoming, ["Past", [0, 2]]]);
  assert.deepEqual(groupAgenda([], "2026-12-01", now, true), []);
  assert.equal(agendaDay("2026-12-03", "2026-12-01"), "Thu 3 Dec");
  assert.equal(agendaDay("2027-01-04", "2026-12-01"), "Mon 4 Jan 2027");
  for (const locale of ["pt-BR", "ja", "zh-CN"]) {
    assert.equal(agendaDay("2026-12-03", "2026-12-01", locale), new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(new Date(2026, 11, 3)));
    assert.equal(agendaDay("2027-01-04", "2026-12-01", locale), new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(2027, 0, 4)));
  }
});

test("API and CLI", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "etude-agenda-"));
  const e = await setup(t, at(2026, 12, 1), join(home, "etude.db"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  card(e, "a", "Past");
  deadline(e, "Past", at(2026, 11, 1));
  card(e, "b", "Next");
  deadline(e, "Next", at(2026, 12, 5));
  e.notes.create({ kind: "kanban", title: "Plan", board: board([0, "Write", "2026-12-02"]) });

  const app = createApp(e);
  const get = async (path: string) => (await app.request(path)).json() as Promise<ReturnType<Etude["agenda"]>>;
  const api = await get("/api/agenda");
  assert.equal(api.today, "2026-12-01");
  assert.deepEqual(api.items.map((i) => i.title), ["Write", "Next"]);
  assert.deepEqual((await get("/api/agenda?past=1")).items.map((i) => i.title), ["Past", "Write", "Next"]);

  const cli = async (args: string[]) => {
    let out = "", err = "";
    const code = await run(args, { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } });
    return { code, json: out ? JSON.parse(out) : null, err };
  };
  const all = await cli(["agenda"]);
  assert.equal(all.code, 0, all.err);
  assert.deepEqual(all.json, api);
  assert.deepEqual(Object.keys(all.json.items[0]), ["kind", "date", "title", "noteId", "board", "column", "cardId"]);
  assert.deepEqual(Object.keys(all.json.items[1]), ["kind", "date", "at", "title", "deck", "cards", "unseen"]);
  assert.deepEqual((await cli(["agenda", "list", "--past", "--kind", "exam"])).json.items.map((i: any) => i.title), ["Past", "Next"]);
  assert.deepEqual((await cli(["agenda", "list", "--kind", "task"])).json.items.map((i: any) => i.title), ["Write"]);
  assert.equal((await cli(["agenda", "list", "--kind", "lecture"])).code, 2);
});
