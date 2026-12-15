import { test } from "node:test";
import assert from "node:assert/strict";
import "../src/cli/registry.ts";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { viewDir, writeViewState } from "../src/core/view-remote.ts";
import { CHEATSHEET_COMMANDS, cheatSheet } from "../src/core/agent-cheatsheet.ts";

const CLI = join(import.meta.dirname, "..", "src", "cli", "main.ts");

function runMcp(home: string, db: string, flags: string[], messages: object[]) {
  const res = spawnSync(process.execPath, [CLI, "--db", db, "mcp", ...flags], {
    input: messages.map((m) => JSON.stringify(m)).join("\n") + "\n",
    encoding: "utf8",
    env: { ...process.env, ETUDE_HOME: home },
    timeout: 30_000,
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("MCP tool counts across full (22), --core (17), and --read-only (12) profiles and initialize instructions", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-mcp-profiles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, "etude.db");
  const e = await Etude.open(db, { home: dir });
  e.close();

  const full = runMcp(dir, db, [], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  ]);
  const fullTools = full[1].result.tools.map((x: { name: string }) => x.name);
  assert.equal(fullTools.length, 22, `expected 22 full MCP tools, got ${fullTools.length}: ${fullTools.join(", ")}`);
  assert.ok(fullTools.includes("notify"));
  assert.ok(fullTools.includes("home_summary"));
  assert.ok(fullTools.includes("widget_ui"));
  assert.ok(fullTools.includes("etudim"));
  assert.ok(fullTools.includes("notes_view"));
  assert.ok(fullTools.includes("notes_database"));
  assert.ok(fullTools.includes("calendar_read"));
  assert.ok(fullTools.includes("calendar_write"));
  assert.match(full[0].result.instructions, /home_summary/);
  assert.match(full[0].result.instructions, /surface3d/);
  assert.match(full[0].result.instructions, /export_ics/);
  assert.match(full[0].result.instructions, /timezone/);
  assert.match(full[0].result.instructions, /\/start/);

  const core = runMcp(dir, db, ["--core"], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  ]);
  const coreTools = core[1].result.tools.map((x: { name: string }) => x.name);
  assert.equal(coreTools.length, 17, `expected 17 --core MCP tools, got ${coreTools.length}: ${coreTools.join(", ")}`);
  assert.ok(coreTools.includes("notify"));
  assert.ok(coreTools.includes("home_summary"));
  assert.ok(coreTools.includes("widget_ui"));
  assert.ok(coreTools.includes("etudim"));
  assert.ok(!coreTools.includes("notes_view"));
  assert.match(core[0].result.instructions, /home_summary/);
  assert.match(core[0].result.instructions, /surface3d/);
  assert.match(core[0].result.instructions, /export_ics/);
  assert.match(core[0].result.instructions, /timezone/);
  assert.match(core[0].result.instructions, /\/start/);

  const ro = runMcp(dir, db, ["--read-only"], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  ]);
  const roTools = ro[1].result.tools.map((x: { name: string }) => x.name);
  assert.equal(roTools.length, 12, `expected 12 --read-only MCP tools, got ${roTools.length}: ${roTools.join(", ")}`);
  assert.ok(roTools.includes("notify"));
  assert.ok(roTools.includes("home_summary"));
  assert.ok(roTools.includes("etudim"));
  assert.ok(roTools.includes("calendar_read"));
  assert.ok(!roTools.includes("calendar_write"));
  assert.ok(!roTools.includes("notes_create"));
  assert.ok(roTools.includes("notes_database"));
});

test("MCP stdio: home_summary, calendar_read (export_ics, calendars, include_cancelled), calendar_write (timezone, default, order), notes_view (home), widget_ui, and --read-only guards", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-mcp-controls-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, "etude.db");
  const e = await Etude.open(db, { home: dir });
  e.upsertItem({ id: "mc.1", type: "basic", deck: "Algorithms", fields: { front: "O(n log n)", back: "Merge sort" } });
  e.close();

  const vdir = viewDir(dir, db);
  writeViewState(vdir, {
    route: "/start",
    panes: [{ n: 1, focused: true, front: null, tabs: [] }],
    shell: { sidebar: "open", pages: true, panel: false, sidebarHidden: [], workspaceMode: "study", workspaceHome: "/start" },
  });

  const rw = runMcp(dir, db, [], [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "home_summary", arguments: {} } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_view", arguments: { action: "home" } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calendar_write", arguments: { action: "create_calendar", name: "Term", color: "#5a9e9e", default: true } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "calendar_write", arguments: { action: "edit_calendar", calendar: "Term", order: 3 } } },
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "calendar_write",
        arguments: {
          action: "add_event",
          calendar: "Term",
          title: "Lecture",
          start: "2026-12-08T17:00:00Z",
          end: "2026-12-08T18:00:00Z",
          timezone: "America/Vancouver",
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "calendar_write",
        arguments: {
          action: "add_event",
          calendar: "Term",
          title: "Cancelled Office Hours",
          start: "2026-12-09T17:00:00Z",
          end: "2026-12-09T18:00:00Z",
          status: "cancelled",
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "calendar_read",
        arguments: { action: "events", start: "2026-12-01", end: "2026-12-31", calendars: ["Term"], include_cancelled: false },
      },
    },
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: {
        name: "calendar_read",
        arguments: { action: "events", start: "2026-12-01", end: "2026-12-31", calendars: ["Term"], include_cancelled: true },
      },
    },
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "calendar_read", arguments: { action: "export_ics", calendars: ["Term"] } },
    },
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "widget_ui", arguments: { validate: { kind: "equation", title: "Euler", steps: [{ latex: "e^{i\\pi}+1=0" }] } } },
    },
  ]);

  assert.equal(rw[0].result.isError, false, rw[0].result.content[0].text);
  const home = JSON.parse(rw[0].result.content[0].text);
  assert.equal(home.state, "early");
  assert.equal(home.today.dueNew, 1);

  assert.equal(rw[1].result.isError, false, rw[1].result.content[0].text);
  assert.equal(JSON.parse(rw[1].result.content[0].text).home, "/start");

  assert.equal(rw[2].result.isError, false, rw[2].result.content[0].text);
  assert.equal(JSON.parse(rw[2].result.content[0].text).isDefault, true);

  assert.equal(rw[3].result.isError, false, rw[3].result.content[0].text);
  assert.equal(JSON.parse(rw[3].result.content[0].text).sortOrder, 3);

  assert.equal(rw[4].result.isError, false, rw[4].result.content[0].text);
  const lecture = JSON.parse(rw[4].result.content[0].text);
  assert.equal(lecture.timezone, "America/Vancouver");

  assert.equal(rw[5].result.isError, false, rw[5].result.content[0].text);

  assert.equal(rw[6].result.isError, false, rw[6].result.content[0].text);
  assert.equal(JSON.parse(rw[6].result.content[0].text).events.length, 1);

  assert.equal(rw[7].result.isError, false, rw[7].result.content[0].text);
  assert.equal(JSON.parse(rw[7].result.content[0].text).events.length, 2);

  assert.equal(rw[8].result.isError, false, rw[8].result.content[0].text);
  assert.match(rw[8].result.content[0].text, /BEGIN:VCALENDAR/);
  assert.match(rw[8].result.content[0].text, /SUMMARY:Lecture/);

  assert.equal(rw[9].result.isError, false, rw[9].result.content[0].text);
  assert.deepEqual(JSON.parse(rw[9].result.content[0].text), { ok: true, kind: "equation" });

  // Clear timezone with empty string on update_event.
  const clearTz = runMcp(dir, db, [], [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calendar_write", arguments: { action: "update_event", id: lecture.id, timezone: "" } } },
  ]);
  assert.equal(clearTz[0].result.isError, false, clearTz[0].result.content[0].text);
  assert.equal(JSON.parse(clearTz[0].result.content[0].text).timezone, "");

  // Read-only server: allows home_summary, calendar_read(export_ics), dry-run spread-backlog; blocks real spread-backlog and agent search.
  const ro = runMcp(dir, db, ["--read-only"], [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "home_summary", arguments: {} } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "calendar_read", arguments: { action: "export_ics", calendar: "Term" } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["home", "spread-backlog", "--dry-run"] } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["home", "spread-backlog"] } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["agent", "search", "test"] } } },
  ]);
  assert.equal(ro[0].result.isError, false, ro[0].result.content[0].text);
  assert.equal(ro[1].result.isError, false, ro[1].result.content[0].text);
  assert.match(ro[1].result.content[0].text, /BEGIN:VCALENDAR/);
  assert.equal(ro[2].result.isError, false, ro[2].result.content[0].text);
  assert.equal(JSON.parse(ro[2].result.content[0].text).dryRun, true);
  assert.equal(ro[3].result.isError, true, "home spread-backlog without --dry-run must be refused under --read-only");
  assert.equal(ro[4].result.isError, true, "agent search must stay denied over MCP");

  // Cheatsheet includes all newly added high-frequency commands and renders cleanly.
  const e2 = await Etude.open(db, { home: dir });
  try {
    for (const cmdName of [
      "home summary",
      "home spread-backlog",
      "home undo-spread",
      "study counts",
      "study next",
      "deck set",
      "preset set",
      "settings get",
      "settings set",
      "agenda list",
      "view show",
      "view open",
      "view go",
      "view workspace",
      "view sidebar-items",
      "view home",
      "note tree",
      "note read",
      "note patch",
      "note append",
    ]) {
      assert.ok(CHEATSHEET_COMMANDS.includes(cmdName), `CHEATSHEET_COMMANDS missing ${cmdName}`);
    }
    const sheet = await cheatSheet(e2);
    assert.match(sheet, /home summary/);
    assert.match(sheet, /view home/);
    assert.match(sheet, /study next/);
  } finally {
    e2.close();
  }
});
