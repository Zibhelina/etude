import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { buildHomeSummary } from "../src/core/home.ts";

const web = (path: string) => readFileSync(new URL(`../web/src/${path}`, import.meta.url), "utf8");

test("Notebook: a chat is not a note; even an unopened, unpinned folder ends the first-page state", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  agentFor(e).createConversation("custom:test");
  assert.deepEqual(e.notes.list(), []);
  const folder = e.notes.create({ kind: "folder", title: "Drafts" });
  assert.deepEqual(e.notes.list().map((n) => n.id), [folder.id]);
  assert.deepEqual(e.notes.pinnedList(), []);
  assert.deepEqual(e.notes.recent(), []);
  const page = e.notes.create({ title: "", parentId: null });
  assert.equal(page.kind, "page");
  assert.equal(page.title, "");
  assert.equal(buildHomeSummary(e).progress.totalCards, 0);
});

test("Notebook: both entry points wait for the complete list; examples require the consent dialog", () => {
  const notes = web("pages/notes.tsx");
  const pane = web("pages/notes/note-pane.tsx");
  const start = web("components/note-start.tsx");
  assert.match(pane, /ctx\.startList\?\.length === 0 \? \(\s*<FirstNote/);
  assert.match(notes, /showTree && startList\?\.length === 0 && <FirstNote/);
  assert.match(pane, /<NoteStart\s+key=\{noteId\}\s+list=\{ctx\.startList\}/);
  const first = start.slice(start.indexOf("export function FirstNote"), start.indexOf("export function NoteStart("));
  assert.match(first, /notes\.menu\.newPage/);
  assert.match(first, /<StartMenus actions=\{actions\} first/);
  assert.doesNotMatch(first, /ns-search|ns-drop|ns-shelf|newChat|notesTutorial/);
  for (const action of ["canvas", "file", "folder", "pdf", "board", "tutorial", "importMd", "importVault"]) {
    assert.ok(start.includes(`onSelect={actions.${action}}`), action);
  }
  assert.match(notes, /addTutorial: \(\) => setTutorialAsk\(true\)/);
  assert.match(notes, /<AlertDialogAction onClick=\{\(\) => void addTutorial\(\)\}/);
});

test("Calendar: empty dates do not imply an unused calendar, including hidden events outside the forecast", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const [calendar] = e.calendar.listCalendars();
  assert.equal(buildHomeSummary(e).hasCalendarEvents, false);
  e.calendar.createEvent({ calendarId: calendar.id, title: "Practice", startAt: "2033-06-02", allDay: true });
  assert.deepEqual(e.calendar.listEvents({ start: "2033-01-01", end: "2033-01-08" }), []);
  assert.equal(buildHomeSummary(e).hasCalendarEvents, true);
  e.calendar.updateCalendar(calendar.id, { visible: false });
  assert.equal(buildHomeSummary(e).hasCalendarEvents, true);
});

test("Calendar: helper augments the grid, list has its own empty state, and all imports share one picker", () => {
  const calendar = ["index.tsx", "use-calendar-data.ts", "calendar-toolbar.tsx", "phone-header.tsx"].map((f) => web(`pages/calendar/${f}`)).join("\n");
  assert.match(calendar, /hasCalendarEvents === false/);
  assert.match(calendar, /showHint && \([\s\S]*?calendar\.firstHint[\s\S]*?!isPhone && \([\s\S]*?onClick=\{chooseIcs\}/);
  assert.match(calendar, /isPhone && \(\s*<DropdownMenu>[\s\S]*?onSelect=\{chooseIcs\}/);
  assert.match(calendar, /onImportFile=\{chooseIcs\}/);
  assert.equal((calendar.match(/accept="\.ics,text\/calendar"/g) ?? []).length, 1);
  assert.match(calendar, /onClick=\{handleNewEvent\}[\s\S]*?<span>\{t\("calendar\.newEvent"\)\}<\/span>/);
  assert.match(web("pages/calendar/agenda-view.tsx"), /groups\.length === 0 \? \(\s*loaded && [\s\S]*?calendar\.emptyAgenda/);
});
