// The agenda's iCalendar export. The zone is set before any date is made.
process.env.TZ = "America/Vancouver";

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgendaItem } from "../src/core/agenda.ts";
import { Etude } from "../src/core/engine.ts";
import { agendaToIcs, foldLine, icsText } from "../src/core/ics.ts";
import { addCard, emptyBoard } from "../src/core/kanban.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";

const at = (y: number, mo: number, d: number, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi);

async function setup(t: TestContext, path = ":memory:") {
  t.mock.timers.enable({ apis: ["Date"], now: at(2026, 12, 1).getTime() });
  const e = await Etude.open(path);
  t.after(() => e.close());
  return e;
}

const card = (e: Etude, id: string, deck: string) => e.upsertItem({ id, type: "basic", deck, fields: { front: id, back: id } });
const deadline = (e: Etude, deck: string, d: Date) => e.updateDeck(deck, { config: { deadline: d.toISOString() } });
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const values = (ics: string, name: string) => unfold(ics).split("\r\n").filter((l) => l.startsWith(name + ":") || l.startsWith(name + ";")).map((l) => l.slice(l.indexOf(":") + 1));

// What a local time reads as in UTC, whatever this system's zone data says.
const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

const task = (date: string, title = "Write", cardId = "c1"): AgendaItem => ({ kind: "task", date, title, noteId: "n1", board: "Plan", column: "To do", cardId });
const format = (items: AgendaItem[]) => agendaToIcs(items, { now: new Date("2026-12-01T17:00:00.500Z"), deckId: (d) => d });

test("text is escaped and control characters are dropped", () => {
  assert.equal(icsText("a\\b;c,d\r\ne\rf\ng\u0000h\u0007i\tj"), "a\\\\b\\;c\\,d\\ne\\nf\\nghi\tj");
});

test("lines fold at 75 octets without splitting a character", () => {
  assert.equal(foldLine("a".repeat(75)), "a".repeat(75));
  assert.equal(foldLine("a".repeat(76)), `${"a".repeat(75)}\r\n a`);
  const line = `SUMMARY:${"é€🎓a".repeat(60)}`;
  const lines = foldLine(line).split("\r\n");
  assert.ok(lines.length > 2);
  for (const [i, l] of lines.entries()) {
    assert.ok(Buffer.byteLength(l) <= 75, l);
    assert.ok(l.isWellFormed(), l);
    assert.equal(l.startsWith(" "), i > 0);
  }
  assert.equal(unfold(lines.join("\r\n")), line);
});

test("the calendar's shape, and all-day tasks across the end of a month and a year", () => {
  assert.equal(
    format([task("2026-12-31")]),
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Etude//Agenda//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT", "UID:task-n1/c1@etude.study", "DTSTAMP:20261201T170000Z", "DTSTART;VALUE=DATE:20261231", "DTEND;VALUE=DATE:20270101", "SUMMARY:Write", "DESCRIPTION:Plan · To do", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"),
  );
  const ics = format([task("2026-11-30"), task("2028-02-28")]);
  assert.deepEqual(values(ics, "DTEND"), ["20261201", "20280229"]);
});

test("UIDs are safe ASCII and don't collide", () => {
  const uids = values(format([task("2026-12-02", "A", "a b"), task("2026-12-02", "B", "a_20_b"), task("2026-12-02", "C", "é\r\n")]), "UID");
  assert.equal(new Set(uids).size, 3);
  for (const u of uids) assert.match(u, /^[A-Za-z0-9._/-]+@etude\.study$/);
});

test("an exam lasts an hour from its deadline, and UIDs survive a new date or title", async (t) => {
  const e = await setup(t);
  card(e, "a", "Net::Routing");
  deadline(e, "Net::Routing", at(2026, 12, 5, 23, 30));
  let b = addCard(emptyBoard(), undefined, { title: "Write", due: "2026-12-02" }).board;
  const note = e.notes.create({ kind: "kanban", title: "Plan", board: b });
  const first = e.agendaIcs();
  assert.deepEqual(values(first, "SUMMARY"), ["Write", "Exam: Routing"]);
  assert.deepEqual(values(first, "DESCRIPTION"), ["Plan · To do", "Net::Routing"]);
  assert.deepEqual(values(first, "DTSTART"), ["20261202", utc(at(2026, 12, 5, 23, 30))]);
  assert.deepEqual(values(first, "DTEND"), ["20261203", utc(at(2026, 12, 6, 0, 30))]);
  assert.deepEqual(values(first, "DTSTAMP"), [utc(at(2026, 12, 1)), utc(at(2026, 12, 1))]);

  e.updateDeck("Net::Routing", { name: "Net::Switching" });
  deadline(e, "Net::Switching", at(2026, 12, 9));
  const id = b.columns[0].cards[0];
  b = { ...b, cards: { ...b.cards, [id]: { ...b.cards[id], title: "Rewrite", due: "2026-12-03" } } };
  e.db.run("UPDATE notes SET scene = ?, title = 'Later plan' WHERE id = ?", JSON.stringify(b), note.id);
  const second = e.agendaIcs();
  assert.deepEqual(values(second, "SUMMARY"), ["Rewrite", "Exam: Switching"]);
  assert.deepEqual(values(second, "UID"), values(first, "UID"));
});

test("API and CLI export", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "etude-ics-"));
  const e = await setup(t, join(home, "etude.db"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  card(e, "a", "Past");
  deadline(e, "Past", at(2026, 11, 1));
  card(e, "b", "Next");
  deadline(e, "Next", at(2026, 12, 5));
  e.notes.create({ kind: "kanban", title: "Plan", board: addCard(emptyBoard(), undefined, { title: "Late", due: "2026-11-20" }).board });

  const app = createApp(e);
  const res = await app.request("/api/agenda.ics");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/calendar; charset=utf-8");
  assert.equal(res.headers.get("content-disposition"), 'attachment; filename="etude-agenda.ics"');
  const body = await res.text();
  assert.deepEqual(values(body, "SUMMARY"), ["Late", "Exam: Next"]);
  const get = async (path: string) => values(await (await app.request(path)).text(), "SUMMARY");
  assert.deepEqual(await get("/api/agenda.ics?past=1"), ["Exam: Past", "Late", "Exam: Next"]);
  assert.deepEqual(await get("/api/agenda.ics?past=1&kind=exam"), ["Exam: Past", "Exam: Next"]);
  assert.deepEqual(await get("/api/agenda.ics?kind=task"), ["Late"]);
  assert.equal((await app.request("/api/agenda.ics?kind=lecture")).status, 400);
  assert.equal((await createApp(e, { token: "s3cret" }).request("/api/agenda.ics")).status, 401);

  const cli = async (args: string[]) => {
    let out = "", err = "";
    const code = await run(args, { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } });
    return { code, out, err };
  };
  const printed = await cli(["agenda", "export"]);
  assert.equal(printed.code, 0, printed.err);
  assert.equal(printed.out, body);
  const file = join(home, "agenda.ics");
  const written = await cli(["agenda", "export", "--past", "--kind", "exam", "-o", file]);
  assert.equal(written.code, 0, written.err);
  assert.deepEqual(JSON.parse(written.out), { file });
  assert.deepEqual(values(readFileSync(file, "utf8"), "SUMMARY"), ["Exam: Past", "Exam: Next"]);
  assert.equal((await cli(["agenda", "export", "--kind", "lecture"])).code, 2);
});
