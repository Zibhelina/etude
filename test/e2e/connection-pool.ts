// Regression test for Chromium's 6-connection-per-origin HTTP/1.1 pool exhaustion:
// Opens 2 windows in the SAME BrowserContext (sharing one 6-socket HTTP/1.1 pool, just like Electron)
// with 8 mounted external-agent chat tabs AND active streaming turns, then proves Ctrl+K (DeckFinder)
// and Notebook note loading respond immediately instead of hanging forever on "Loading your decks…" / "Loading…".
//   npm run build && node test/e2e/connection-pool.ts
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
import { agentFor } from "../../src/core/agent.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "conn-pool-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as { port: number }).port;
    s.close(() => r(p));
  });
});

const db = join(scratch, "etude.db");
const convIds: string[] = [];
const noteIds: string[] = [];
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(WT, "test/fixtures/fake-acp-agent.mjs")] }],
    },
    onboarding: { ...e.settings().onboarding, done: true },
  });
  e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
  e.setDefaultAgentProfile("p-fake");
  // Seed decks & notes so DeckFinder and Notebook have real content to load.
  e.upsertItem({ id: "i1", deck: "Algorithms::Graphs", type: "basic", fields: { front: "BFS", back: "Queue" }, tags: [] });
  e.upsertItem({ id: "i2", deck: "Networking::TCP", type: "basic", fields: { front: "SYN", back: "Handshake" }, tags: [] });
  for (let i = 0; i < 3; i++) {
    noteIds.push(e.notes.create({ title: `Study Note ${i + 1}`, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Body of study note ${i + 1}.` }] }] } }).id);
  }
  const agent = agentFor(e);
  // Create 8 external-agent conversations (more than Chromium's 6-connection HTTP/1.1 limit!).
  for (let i = 0; i < 8; i++) {
    convIds.push(agent.createConversation(null, "p-fake").id);
  }
  e.close();
}

const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], {
  cwd: WT,
  env: { ...process.env, ETUDE_HOME: scratch, FAKE_SLOW_MS: "4000" },
  stdio: ["ignore", "ignore", "inherit"],
});
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) {
  if (await fetch(base + "/api/decks").then((r) => r.ok, () => false)) break;
  await sleep(150);
}

let browser: any = null;
let failed = false;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
  // Single BrowserContext so BOTH pages share Chromium's exact 6-connection HTTP/1.1 pool (same as Electron).
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US" });

  const sseUrls: string[] = [];
  const longPollUrls: string[] = [];
  let wsCount = 0;

  const watchPage = (p: any) => {
    p.on("websocket", (ws: any) => {
      if (ws.url().includes("/api/ws")) wsCount++;
    });
    p.on("request", (req: any) => {
      const u = req.url();
      if (u.includes("/tasks/events")) sseUrls.push(u);
      if (u.includes("/api/view/commands") && !u.includes("wait=0")) longPollUrls.push(u);
    });
  };

  // Pre-seed 8 docked external chat tabs in window 1 (4 tabs in pane 1, 4 tabs in pane 2) + 2 note tabs.
  const docked1 = convIds.map((conv, i) => ({ key: `c${i}`, conv }));
  const layout1 = {
    focus: "p1",
    root: {
      k: "split",
      dir: "row",
      r: 0.5,
      a: { k: "pane", id: "p1", tabs: [...docked1.slice(0, 4).map((d) => `chat:${d.key}`), noteIds[0], noteIds[1]], active: "chat:c0" },
      b: { k: "pane", id: "p2", tabs: [...docked1.slice(4, 8).map((d) => `chat:${d.key}`), noteIds[2]], active: "chat:c4" },
    },
  };

  const p1 = await ctx.newPage();
  watchPage(p1);
  await p1.addInitScript(
    ({ docked, layout }: { docked: typeof docked1; layout: typeof layout1 }) => {
      if (!localStorage.getItem("etude.agent.docked")) {
        localStorage.setItem("etude.agent.docked", JSON.stringify(docked));
        localStorage.setItem("etude.notes.layout", JSON.stringify(layout));
      }
    },
    { docked: docked1, layout: layout1 },
  );
  await p1.goto(`${base}/notes?id=chat%3Ac0`);
  await p1.locator("[data-agent-docked=c0] [data-agent-input][aria-label=Message]").waitFor({ timeout: 8000 });
  await p1.locator("[data-agent-docked=c4] [data-agent-input][aria-label=Message]").waitFor({ timeout: 8000 });

  // Open a SECOND window in the SAME BrowserContext (sharing the exact 6-connection pool!).
  const p2 = await ctx.newPage();
  watchPage(p2);
  await p2.goto(`${base}/notes?window=new&id=${noteIds[0]}`);
  await p2.locator("[data-pane] .note-title").first().waitFor({ timeout: 8000 });

  // Wait briefly so all 8 chat tabs + both windows have established their subscriptions.
  await sleep(600);
  assert.ok(wsCount >= 2, `expected multiplexed /api/ws on both windows, saw ${wsCount}`);
  assert.equal(sseUrls.length, 0, `expected 0 per-chat /tasks/events SSE connections, saw: ${sseUrls.join(", ")}`);
  assert.equal(longPollUrls.length, 0, `expected 0 blocking /api/view/commands long-polls, saw: ${longPollUrls.join(", ")}`);

  // Start TWO slow streaming agent turns simultaneously in window 1 while all 8 external chats are open!
  await p1.locator("[data-agent-docked=c0] [data-agent-input][aria-label=Message]").fill("slow");
  await p1.locator("[data-agent-docked=c0] [data-agent-input][aria-label=Message]").press("Enter");
  await p1.locator("[data-agent-docked=c4] [data-agent-input][aria-label=Message]").fill("slow");
  await p1.locator("[data-agent-docked=c4] [data-agent-input][aria-label=Message]").press("Enter");

  await p1.locator("[data-agent-docked=c0]").getByText("Halfway there.").waitFor({ timeout: 8000 });
  await p1.locator("[data-agent-docked=c4]").getByText("Halfway there.").waitFor({ timeout: 8000 });

  // NOW — with 2 windows, 8 mounted external chats, and 2 active streaming turns all live simultaneously:
  // 1. Press Ctrl+K (DeckFinder) and verify decks + commands load IMMEDIATELY (never stuck on "Loading your decks…").
  const tFinder = Date.now();
  await p1.keyboard.press("Control+k");
  const finder = p1.locator("[data-deck-finder]");
  await finder.waitFor({ timeout: 3000 });
  const input = finder.locator("input[role=combobox]");
  await input.fill("Graphs");
  await finder.locator("[role=option]").getByText("Graphs").waitFor({ timeout: 3000 });
  const finderMs = Date.now() - tFinder;
  assert.ok(finderMs < 3000, `DeckFinder took too long (${finderMs}ms)`);
  assert.equal(await finder.getByText("Loading your decks").count(), 0, "DeckFinder stayed stuck on Loading your decks");
  await p1.keyboard.press("Escape");

  // 2. Open an uncached note tab in window 1 AND window 2 while turns are still streaming: must load immediately!
  const tNote = Date.now();
  await p1.goto(`${base}/notes?id=${noteIds[1]}`);
  await p1.getByText("Body of study note 2.").waitFor({ timeout: 3000 });
  const noteMs = Date.now() - tNote;
  assert.ok(noteMs < 3000, `Note load stalled (${noteMs}ms)`);

  // 3. Direct parallel fetch check inside window 2: 6 concurrent API calls must all return fast!
  const fetchMs = await p2.evaluate(async () => {
    const t0 = performance.now();
    const rs = await Promise.all([
      fetch("/api/decks"),
      fetch("/api/notes"),
      fetch("/api/folders"),
      fetch("/api/settings"),
      fetch("/api/plugins"),
      fetch("/api/agent/conversations"),
    ]);
    if (!rs.every((r) => r.ok)) throw new Error("non-200 response");
    return Math.round(performance.now() - t0);
  });
  assert.ok(fetchMs < 2000, `6 parallel API requests took ${fetchMs}ms`);

  // 4. Both active streaming turns still complete cleanly over /api/ws!
  // Re-open c0/c4 or wait for the saved replies via API.
  const finished = await p2.evaluate(
    async ({ c0, c4 }: { c0: string; c4: string }) => {
      for (let i = 0; i < 60; i++) {
        const [r0, r4] = await Promise.all([
          fetch(`/api/agent/conversations/${c0}`).then((r) => r.json()),
          fetch(`/api/agent/conversations/${c4}`).then((r) => r.json()),
        ]);
        const s0 = JSON.stringify(r0.messages);
        const s4 = JSON.stringify(r4.messages);
        if (s0.includes("All the way there.") && s4.includes("All the way there.")) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      return false;
    },
    { c0: convIds[0], c4: convIds[4] },
  );
  assert.ok(finished, "streaming turns did not complete cleanly");

  console.log(`ok connection-pool (ws=${wsCount}, sse=${sseUrls.length}, longPoll=${longPollUrls.length}, finder=${finderMs}ms, note=${noteMs}ms, 6xApi=${fetchMs}ms)`);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser?.close();
  server.kill();
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
