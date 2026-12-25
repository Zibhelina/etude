import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SIDEBAR_ROUTES, WORKSPACE_HOME_CHOICES, pushViewCommand, readViewState, viewCommandsAfter, viewDir, writeViewState, type SidebarRoute, type WorkspaceMode } from "../src/core/view-remote.ts";
import { run } from "../src/cli/run.ts";

function scratch() {
  const home = mkdtempSync(join(tmpdir(), "etude-view-"));
  return { home, db: join(home, "etude.db"), done: () => rmSync(home, { recursive: true, force: true }) };
}

async function cli(home: string, db: string, argv: string[]) {
  let out = "", err = "";
  const code = await run(["--db", db, ...argv], { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ...process.env, ETUDE_HOME: home } });
  return { code, json: out.trim() ? JSON.parse(out) : null, err };
}

test("view commands queue in order, and only fresh ones are handed out", () => {
  const s = scratch();
  try {
    const dir = viewDir(s.home, s.db);
    assert.equal(viewCommandsAfter(dir, 0).seq, 0);
    const a = pushViewCommand(dir, { action: "open", note: "n1", where: "right" });
    const b = pushViewCommand(dir, { action: "close", target: { pane: 2 } });
    assert.deepEqual([a, b], [1, 2]);
    assert.deepEqual(viewCommandsAfter(dir, 1).commands.map((c) => c.action), ["close"]);
    assert.equal(viewCommandsAfter(dir, 2).commands.length, 0);
    // Another collection in the same home has its own queue.
    assert.equal(viewCommandsAfter(viewDir(s.home, s.db + "2"), 0).seq, 0);
  } finally {
    s.done();
  }
});

test("view state says whether the app is live", () => {
  const s = scratch();
  try {
    const dir = viewDir(s.home, s.db);
    assert.equal(readViewState(dir), null);
    writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: true, front: null, tabs: [] }], applied: 3 });
    const st = readViewState(dir)!;
    assert.equal(st.live, true);
    assert.equal(st.applied, 3);
  } finally {
    s.done();
  }
});

test("etude view: show works without the app, open refuses when it isn't open", async () => {
  const s = scratch();
  try {
    const shown = await cli(s.home, s.db, ["view", "show"]);
    assert.equal(shown.code, 0);
    assert.equal(shown.json.live, false);
    await cli(s.home, s.db, ["note", "new", "Week 3"]);
    const r = await cli(s.home, s.db, ["view", "open", "Week 3", "--where", "right"]);
    assert.notEqual(r.code, 0);
    assert.match(r.err, /isn't open/);
  } finally {
    s.done();
  }
});

test("etude view open queues the command for a live app and reports what it shows after", async () => {
  const s = scratch();
  try {
    const page = (await cli(s.home, s.db, ["note", "new", "Week 3"])).json;
    const dir = viewDir(s.home, s.db);
    writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: true, front: null, tabs: [] }] });
    // The app: picks the command up and says it carried it out.
    const app = setInterval(() => {
      const r = viewCommandsAfter(dir, 0);
      if (r.commands.length) writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: false, front: null, tabs: [] }, { n: 2, focused: true, front: { id: page.id, kind: "page", title: "Week 3" }, tabs: [] }], applied: r.seq });
    }, 50);
    const r = await cli(s.home, s.db, ["view", "open", "Week 3", "--where", "right", "--beside", "1"]);
    clearInterval(app);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.done, true);
    assert.equal(r.json.view.panes[1].front.id, page.id);
    const q = viewCommandsAfter(dir, 0).commands[0];
    assert.deepEqual({ action: q.action, note: (q as { note: string }).note, where: (q as { where: string }).where, beside: (q as { beside: unknown }).beside }, { action: "open", note: page.id, where: "right", beside: { pane: 1 } });
  } finally {
    s.done();
  }
});

test("etude view queues tab, group, sidebar and panel commands in the shapes the app reads", async () => {
  const s = scratch();
  try {
    const a = (await cli(s.home, s.db, ["note", "new", "Week 1"])).json;
    const b = (await cli(s.home, s.db, ["note", "new", "Week 2"])).json;
    const dir = viewDir(s.home, s.db);
    writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: true, front: null, tabs: [] }] });
    // The app: carries out everything at once.
    const app = setInterval(() => {
      const r = viewCommandsAfter(dir, 0);
      if (r.commands.length) writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: true, front: null, tabs: [] }], applied: r.seq });
    }, 30);
    const runs: [string[], object][] = [
      [["view", "open"], { action: "open", where: "tab" }],
      [["view", "pin", "Week 1"], { action: "pin", tab: a.id, on: true }],
      [["view", "pin", "Week 1", "--off"], { action: "pin", tab: a.id, on: false }],
      [["view", "icon", "Week 1", "🧪"], { action: "icon", tab: a.id, icon: "emoji:🧪" }],
      [["view", "group", "Week 1", "Week 2", "--name", "CS 204", "--color", "blue"], { action: "group", tabs: [a.id, b.id], name: "CS 204", color: "blue" }],
      [["view", "group-edit", "CS 204", "--fold"], { action: "group-edit", group: "CS 204", collapsed: true }],
      [["view", "ungroup", "--tab", "Week 2"], { action: "ungroup", tab: b.id }],
      [["view", "move", "Week 2", "--to", "1", "--side", "bottom"], { action: "move", tab: b.id, to: { pane: 1 }, before: null, side: "bottom" }],
      [["view", "move", "chat:abc", "--to", "panel"], { action: "move", tab: "chat:abc", to: { panel: true }, before: null }],
      [["view", "resize", "2", "40%"], { action: "resize", target: { pane: 2 }, size: 0.4 }],
      [["view", "sidebar", "rail"], { action: "sidebar", mode: "rail" }],
      [["view", "pages", "hide"], { action: "pages", open: false }],
      [["view", "panel", "close"], { action: "panel", open: false }],
      [["view", "go", "stats"], { action: "go", route: "/stats" }],
    ];
    for (const [argv, want] of runs) {
      const r = await cli(s.home, s.db, argv);
      assert.equal(r.code, 0, `${argv.join(" ")}: ${r.err}`);
      const q = viewCommandsAfter(dir, 0).commands.at(-1)! as Record<string, unknown>;
      const { seq: _s, at: _a, ...got } = q;
      assert.deepEqual(got, want, argv.join(" "));
    }
    clearInterval(app);
    const bad = await cli(s.home, s.db, ["view", "group", "Week 1", "--color", "beige"]);
    assert.notEqual(bad.code, 0);
    assert.match(bad.err, /colour/);
  } finally {
    s.done();
  }
});

test("etude view shows the app's reason when it can't carry a command out", async () => {
  const s = scratch();
  try {
    await cli(s.home, s.db, ["note", "new", "Week 1"]);
    const dir = viewDir(s.home, s.db);
    writeViewState(dir, { route: "/notes", panes: [{ n: 1, focused: true, front: null, tabs: [] }] });
    const app = setInterval(() => {
      const r = viewCommandsAfter(dir, 0);
      if (r.commands.length) writeViewState(dir, { route: "/notes", panes: [], applied: r.seq, failed: { seq: r.seq, error: "only a pinned tab has an icon of its own: pin it first" } });
    }, 30);
    const r = await cli(s.home, s.db, ["view", "icon", "Week 1", "🧪"]);
    clearInterval(app);
    assert.notEqual(r.code, 0);
    assert.match(r.err, /pin it first/);
  } finally {
    s.done();
  }
});

test("view sidebar-items: reversible navigation controls reach the sidebar store", async () => {
  const prefs = await import("../web/src/lib/sidebar-prefs.ts");
  const s = scratch();
  const dir = viewDir(s.home, s.db);
  let seen = 0;
  const report = () => writeViewState(dir, {
    route: "/start", panes: [], applied: seen,
    shell: {
      sidebar: "open", pages: true, panel: false, sidebarHidden: [...prefs.getHiddenSidebarRoutes()],
      workspaceHome: prefs.getWorkspaceHome(), workspaceMode: prefs.getWorkspaceMode(),
      compactNavigation: prefs.getCompactNavigation(), showAllTools: prefs.getShowAllTools(),
    },
  });
  const items = (...args: string[]) => cli(s.home, s.db, ["view", "sidebar-items", ...args]);
  const app = setInterval(() => {
    for (const c of viewCommandsAfter(dir, seen).commands) {
      assert.equal(c.action, "sidebar-items");
      prefs.applySidebarItemsPatch(c);
      seen = c.seq;
      report();
    }
  }, 25);
  try {
    writeViewState(dir, { route: "/start", panes: [], shell: { sidebar: "open", pages: true, panel: false } });
    assert.notEqual((await items("--compact-navigation=on")).code, 0, "old shell cannot silently acknowledge a new flag");
    report();
    for (const args of [["--compact-navigation=maybe"], ["--show-all=on", "--reset"], ["--compact-navigation=off", "--show-all=off"], ["--compact-navigation=on", "--hide=home"]]) {
      assert.notEqual((await items(...args)).code, 0);
    }
    assert.equal((await items("--compact")).json.compactNavigation, false, "global compact JSON flag is still read-only");
    assert.equal(seen, 0);
    const compact = await items("--compact-navigation=on");
    assert.equal(compact.code, 0, compact.err);
    assert.equal(compact.json.compactNavigation, true);
    assert.deepEqual(compact.json.visible, ["/start", "/", "/courses", "/notes", "/agenda", "/games", "/market"]);
    const all = await items("--show-all=on");
    assert.equal(all.code, 0, all.err);
    assert.equal(all.json.showAllTools, true);
    assert.deepEqual(all.json.visible, SIDEBAR_ROUTES);
    assert.equal((await items()).json.compactNavigation, true);
    assert.deepEqual((await items("--show-all=off")).json.hidden, compact.json.hidden);
    assert.equal((await items("--compact-navigation=off")).json.compactNavigation, false);
    assert.deepEqual((await items("--only=decks,notebook")).json.visible, ["/", "/notes"]);
  } finally {
    clearInterval(app);
    prefs.syncSidebarPrefsFromStorage();
    s.done();
  }
});

test("etude view sidebar-items, workspace, home, show snapshot, and go aliases", async () => {
  assert.equal(SIDEBAR_ROUTES.length, 8);
  assert.equal(SIDEBAR_ROUTES[0], "/start");
  assert.deepEqual([...WORKSPACE_HOME_CHOICES], ["/start", "/", "/courses", "/notes", "/agents", "/agenda"]);
  const s = scratch();
  try {
    const dir = viewDir(s.home, s.db);
    let hidden: SidebarRoute[] = [];
    let mode: WorkspaceMode = "study";
    let home: SidebarRoute = "/start";
    let route = "/start";
    const flushState = (applied?: number) => {
      writeViewState(dir, {
        route,
        panes: [{ n: 1, focused: true, front: null, tabs: [] }],
        shell: { sidebar: "open", pages: true, panel: false, sidebarHidden: hidden, workspaceMode: mode, workspaceHome: home },
        ...(applied !== undefined ? { applied } : {}),
      });
    };
    flushState();
    let seen = 0;
    const presetVisible: Record<string, { visible: SidebarRoute[]; home: SidebarRoute }> = {
      study: { visible: [...SIDEBAR_ROUTES], home: "/start" },
      agents: { visible: ["/notes", "/agents"], home: "/agents" },
      calendar: { visible: ["/notes", "/agenda"], home: "/agenda" },
      flashcards: { visible: ["/", "/market"], home: "/" },
      notes: { visible: ["/notes"], home: "/notes" },
    };
    const app = setInterval(() => {
      const r = viewCommandsAfter(dir, seen);
      for (const c of r.commands) {
        if (c.action === "sidebar-items") {
          if (c.reset) {
            hidden = [];
            mode = "study";
            home = "/start";
          } else if (c.only) {
            const keep = new Set(c.only);
            hidden = SIDEBAR_ROUTES.filter((x) => !keep.has(x));
            mode = "custom";
            if (hidden.includes(home)) home = SIDEBAR_ROUTES.find((x) => !hidden.includes(x)) ?? "/";
          } else {
            const hs = new Set<SidebarRoute>(hidden);
            for (const x of c.show ?? []) hs.delete(x);
            for (const x of c.hide ?? []) hs.add(x);
            hidden = SIDEBAR_ROUTES.filter((x) => hs.has(x));
            mode = hidden.length === 0 ? "study" : "custom";
            if (hidden.includes(home)) home = SIDEBAR_ROUTES.find((x) => !hidden.includes(x)) ?? "/";
          }
        } else if (c.action === "workspace") {
          const p = presetVisible[c.preset];
          hidden = SIDEBAR_ROUTES.filter((x) => !p.visible.includes(x));
          mode = c.preset;
          home = p.home;
          if (c.go) route = p.home;
        } else if (c.action === "workspace-home") {
          home = c.home;
          if (c.go) route = c.home;
        } else if (c.action === "go") {
          route = c.route;
        }
        seen = c.seq;
        flushState(seen);
      }
    }, 25);

    try {
      // view show includes sidebarHidden, workspaceMode, workspaceHome (/start default).
      const shown = await cli(s.home, s.db, ["view", "show"]);
      assert.equal(shown.code, 0, shown.err);
      assert.deepEqual(shown.json.sidebarHidden, []);
      assert.equal(shown.json.workspaceMode, "study");
      assert.equal(shown.json.workspaceHome, "/start");
      assert.deepEqual(shown.json.shell.sidebarHidden, []);

      // Repeatable --hide and alias normalization including home/start -> /start.
      const hid = await cli(s.home, s.db, ["view", "sidebar-items", "--hide=/market", "--hide=agenda", "--hide=home"]);
      assert.equal(hid.code, 0, hid.err);
      assert.deepEqual(hid.json.hidden, ["/start", "/agenda", "/market"]);
      assert.equal(hid.json.mode, "custom");
      assert.equal(hid.json.home, "/");

      // view home rejects hidden sidebar route.
      const hiddenHome = await cli(s.home, s.db, ["view", "home", "start"]);
      assert.notEqual(hiddenHome.code, 0);
      assert.match(hiddenHome.err, /hidden/);

      // Read-only inspect without flags.
      const readItems = await cli(s.home, s.db, ["view", "sidebar-items"]);
      assert.equal(readItems.code, 0, readItems.err);
      assert.deepEqual(readItems.json.hidden, ["/start", "/agenda", "/market"]);

      // --only keeps exact routes and enforces min-1 guard.
      const onlyRes = await cli(s.home, s.db, ["view", "sidebar-items", "--only=agents,notes"]);
      assert.equal(onlyRes.code, 0, onlyRes.err);
      assert.deepEqual(onlyRes.json.visible, ["/notes", "/agents"]);

      const hideAll = await cli(s.home, s.db, ["view", "sidebar-items", "--hide=/notes", "--hide=/agents"]);
      assert.notEqual(hideAll.code, 0);
      assert.match(hideAll.err, /at least one/);

      const emptyOnly = await cli(s.home, s.db, ["view", "sidebar-items", "--only="]);
      assert.notEqual(emptyOnly.code, 0);

      // --reset restores all 8 items and /start home.
      const resetRes = await cli(s.home, s.db, ["view", "sidebar-items", "--reset"]);
      assert.equal(resetRes.code, 0, resetRes.err);
      assert.deepEqual(resetRes.json.hidden, []);
      assert.equal(resetRes.json.visible.length, 8);
      assert.equal(resetRes.json.visible[0], "/start");
      assert.equal(resetRes.json.mode, "study");
      assert.equal(resetRes.json.home, "/start");

      // view home inspect and set (with and without --go).
      const homeRead = await cli(s.home, s.db, ["view", "home"]);
      assert.equal(homeRead.code, 0, homeRead.err);
      assert.equal(homeRead.json.home, "/start");

      const homeLib = await cli(s.home, s.db, ["view", "home", "library"]);
      assert.equal(homeLib.code, 0, homeLib.err);
      assert.equal(homeLib.json.home, "/");
      assert.equal(route, "/start");

      const homeNotesGo = await cli(s.home, s.db, ["view", "home", "notes", "--go"]);
      assert.equal(homeNotesGo.code, 0, homeNotesGo.err);
      assert.equal(homeNotesGo.json.home, "/notes");
      assert.equal(route, "/notes");

      const homeStartGo = await cli(s.home, s.db, ["view", "home", "start", "--go"]);
      assert.equal(homeStartGo.code, 0, homeStartGo.err);
      assert.equal(homeStartGo.json.home, "/start");
      assert.equal(route, "/start");

      const badHome = await cli(s.home, s.db, ["view", "home", "market"]);
      assert.notEqual(badHome.code, 0);

      // view workspace switches preset and optional --go navigates to preset home.
      const ws = await cli(s.home, s.db, ["view", "workspace", "calendar", "--go"]);
      assert.equal(ws.code, 0, ws.err);
      assert.equal(ws.json.mode, "calendar");
      assert.equal(ws.json.home, "/agenda");
      assert.deepEqual(ws.json.visible, ["/notes", "/agenda"]);
      assert.equal(route, "/agenda");

      // view workspace inspect without arg.
      const wsRead = await cli(s.home, s.db, ["view", "workspace"]);
      assert.equal(wsRead.code, 0, wsRead.err);
      assert.equal(wsRead.json.mode, "calendar");
      assert.equal(wsRead.json.home, "/agenda");

      // view workspace rejects unknown preset.
      const badWs = await cli(s.home, s.db, ["view", "workspace", "gaming"]);
      assert.notEqual(badWs.code, 0);

      // view go aliases: home/start -> /start, library -> /, agents, calendar, agenda, and Flashcards subpages.
      for (const [arg, want] of [["home", "/start"], ["start", "/start"], ["library", "/"], ["decks", "/"], ["courses", "/courses"], ["games", "/games"], ["notebook", "/notes"], ["agents", "/agents"], ["calendar", "/agenda"], ["agenda", "/agenda"], ["browse", "/browse"], ["stats", "/stats"], ["types", "/types"]] as const) {
        const g = await cli(s.home, s.db, ["view", "go", arg]);
        assert.equal(g.code, 0, g.err);
        assert.equal(route, want);
      }
    } finally {
      clearInterval(app);
    }
  } finally {
    s.done();
  }
});

test("MCP notes_view exposes sidebar-items, workspace, and home in schema and executes inspect calls", () => {
  const s = scratch();
  try {
    const dir = viewDir(s.home, s.db);
    writeViewState(dir, {
      route: "/agents",
      panes: [{ n: 1, focused: true, front: null, tabs: [] }],
      shell: {
        sidebar: "open",
        pages: true,
        panel: false,
        sidebarHidden: ["/start", "/", "/courses", "/agenda", "/games", "/market"],
        workspaceMode: "agents",
        workspaceHome: "/agents",
      },
    });
    const reqs = [
      JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_view", arguments: { action: "workspace" } } }),
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "notes_view", arguments: { action: "sidebar-items" } } }),
      JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "notes_view", arguments: { action: "home" } } }),
    ].join("\n") + "\n";
    const main = join(import.meta.dirname, "..", "src", "cli", "main.ts");
    const res = spawnSync(process.execPath, [main, "mcp", "--db", s.db], {
      input: reqs,
      encoding: "utf8",
      env: { ...process.env, ETUDE_HOME: s.home },
      timeout: 30_000,
    });
    assert.equal(res.status, 0, res.stderr);
    const replies = res.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.match(replies[0].result.instructions, /sidebar-items/);
    assert.match(replies[0].result.instructions, /workspace/);
    assert.match(replies[0].result.instructions, /\/start/);
    const notesView = replies[1].result.tools.find((t: { name: string }) => t.name === "notes_view");
    assert.ok(notesView.inputSchema.properties.action.enum.includes("sidebar-items"));
    assert.ok(notesView.inputSchema.properties.action.enum.includes("workspace"));
    assert.ok(notesView.inputSchema.properties.action.enum.includes("home"));
    assert.deepEqual(notesView.inputSchema.properties.preset.enum, ["study", "agents", "calendar", "flashcards", "notes"]);
    assert.equal(replies[2].result.isError, false, replies[2].result.content[0].text);
    assert.equal(JSON.parse(replies[2].result.content[0].text).mode, "agents");
    assert.equal(replies[3].result.isError, false, replies[3].result.content[0].text);
    assert.deepEqual(JSON.parse(replies[3].result.content[0].text).visible, ["/notes", "/agents"]);
    assert.equal(replies[4].result.isError, false, replies[4].result.content[0].text);
    assert.equal(JSON.parse(replies[4].result.content[0].text).home, "/agents");
  } finally {
    s.done();
  }
});
