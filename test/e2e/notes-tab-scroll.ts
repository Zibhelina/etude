// End-to-end verification that switching Notebook tabs preserves exact scroll position without
// flashing back to top across pages, embeds, chats, screens, Markdown files, and split panes.
// Run: npm run build && PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/notes-tab-scroll.ts
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "notes-tab-scroll-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as any).port;
    s.close(() => r(p));
  });
});

function buildLongDoc(prefix: string, sections: number, portalId?: string) {
  const content: any[] = [];
  for (let i = 1; i <= sections; i++) {
    content.push({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: `${prefix} Section ${i}` }],
    });
    content.push({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: `${prefix} paragraph ${i}: Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`,
        },
      ],
    });
    if (i % 5 === 0) {
      content.push({
        type: "codeBlock",
        attrs: { language: "typescript" },
        content: [{ type: "text", text: `export function step_${i}(x: number) {\n  return x * ${i} + 1;\n}` }],
      });
    }
    if (i % 8 === 0) {
      content.push({
        type: "htmlEmbed",
        attrs: { html: `<div style="height:180px;display:flex;align-items:center;justify-content:center;font-family:sans-serif">Widget ${prefix} #${i}</div>` },
      });
    }
    if (portalId && i === 10) {
      content.push({
        type: "portal",
        attrs: { id: portalId, title: "Tall Diagram Widget", bare: true },
      });
    }
  }
  return { type: "doc", content };
}

const db = join(scratch, "etude.db");
const ids: Record<string, string> = {};
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({
    ai: { ...e.settings().ai, agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(WT, "test/fixtures/fake-acp-agent.mjs")] }] },
    onboarding: { ...e.settings().onboarding, done: true },
  });
  e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
  e.setDefaultAgentProfile("p-fake");

  const webWidget = e.notes.create({
    title: "Tall Diagram Widget",
    kind: "web",
    content: `<div style="height:360px;display:flex;align-items:center;justify-content:center;font-family:sans-serif">Tall Portal Diagram</div>`,
  });
  ids.portal = webWidget.id;

  ids.alpha = e.notes.create({ title: "Alpha Long Guide", doc: buildLongDoc("Alpha", 45, webWidget.id) }).id;
  ids.beta = e.notes.create({
    title: "Beta Short Note",
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Just one short line." }] }] },
  }).id;
  ids.gamma = e.notes.create({ title: "Gamma Long Notes", doc: buildLongDoc("Gamma", 40) }).id;

  const mdLines = Array.from({ length: 180 }, (_, i) => `Line ${i + 1}: markdown file scroll test content for verifying CodeMirror tab restoration.`).join("\n\n");
  ids.md = e.notes.create({ title: "readme-long.md", kind: "file", content: `# Long Markdown File\n\n${mdLines}` }).id;

  // Populate a deck with 50 cards so we can verify Deck ?item= and Browse ?item= never reset/jump scroll.
  for (let i = 1; i <= 50; i++) {
    e.upsertItem({
      id: `scroll-item-${i}`,
      type: "basic",
      deck: "ScrollDeck",
      fields: { front: `Scroll Question ${i}`, back: `Scroll Answer ${i}` },
    });
  }

  e.close();
}

const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], {
  cwd: WT,
  env: { ...process.env, ETUDE_HOME: scratch },
  stdio: ["ignore", "ignore", "inherit"],
});
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) {
  if (await fetch(base + "/api/agent/profiles").then((r) => r.ok, () => false)) break;
  await sleep(150);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
let page: any;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 860 }, colorScheme: "dark", locale: "en-US" });
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));

  const tab = (id: string) => page.locator(`.note-tab[data-tab="${id}"]`).first();
  const row = (id: string) => page.locator(`[role=tree] [data-note-row="${id}"]`).first();

  await page.goto(`${base}/notes?id=${ids.alpha}`);
  await page.getByText("Skip", { exact: true }).click({ timeout: 2000 }).catch(() => {});
  await page.locator("[data-pane] .ProseMirror h2").first().waitFor();

  // Dock the Notes drawer so we can open tabs from the sidebar tree like a user.
  await page.locator('[data-sidebar-flyout-trigger="notes"]').first().hover();
  await page.locator('button[aria-label="Pin Notebook sidebar"]').first().click({ timeout: 5000 });
  await row(ids.beta).waitFor({ timeout: 5000 });
  await row(ids.beta).click({ modifiers: ["Control"] });
  await tab(ids.beta).waitFor();
  await row(ids.gamma).click({ modifiers: ["Control"] });
  await tab(ids.gamma).waitFor();
  await row(ids.md).click({ modifiers: ["Control"] });
  await tab(ids.md).waitFor();
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 1" }).first().waitFor();
  await sleep(500);

  // 1. Single-pane: scroll Alpha deep down, switch to Beta (must start at top), switch back to Alpha (pixel-static, zero flash).
  const targetY = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    if (!h) throw new Error("missing Alpha Section 32");
    const y = Math.round(h.getBoundingClientRect().top + window.scrollY - 120);
    window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
    return window.scrollY;
  });
  await sleep(300);
  const beforeRectTop = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return h ? Math.round(h.getBoundingClientRect().top) : -9999;
  });
  assert.ok(targetY > 1500, `expected deep scroll on Alpha, got ${targetY}`);

  // Switch to short Beta note: must open at top (0), never inherit Alpha's deep scroll.
  await tab(ids.beta).click();
  await page.locator("[data-pane] .ProseMirror", { hasText: "Just one short line." }).waitFor();
  await sleep(150);
  assert.equal(await page.evaluate(() => window.scrollY), 0, "unseen Beta tab starts at top");

  // Record every animation frame's scrollY while switching back to Alpha to verify zero flash to top.
  await page.evaluate(() => {
    (window as any).__scrollTrace = [] as number[];
    let frames = 0;
    const tick = () => {
      (window as any).__scrollTrace.push(Math.round(window.scrollY));
      if (++frames < 20) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 32" }).first().waitFor();
  await sleep(450);

  const afterBeta = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return {
      scrollY: Math.round(window.scrollY),
      rectTop: h ? Math.round(h.getBoundingClientRect().top) : -9999,
      trace: (window as any).__scrollTrace as number[],
    };
  });
  assert.ok(Math.abs(afterBeta.rectTop - beforeRectTop) <= 4, `Alpha Section 32 shifted after Beta round-trip: before=${beforeRectTop} after=${afterBeta.rectTop} (y=${afterBeta.scrollY} vs ${targetY})`);
  assert.ok(afterBeta.scrollY > 1500, `Alpha scrollY restored: ${afterBeta.scrollY}`);
  const nonZeroTrace = afterBeta.trace.filter((y: number) => y > 0);
  assert.ok(nonZeroTrace.length > 0 && Math.min(...afterBeta.trace.slice(2)) > 1000, `Expected no flash to top after switch; trace=${JSON.stringify(afterBeta.trace)}`);

  // 2. Single-pane: Page A -> Ask Chat tab -> Page A.
  await page.locator(".note-tab-plus").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /New chat/i }).first().click();
  await page.locator(".note-chat-page:not(.is-hidden)").first().waitFor();
  await sleep(200);
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 32" }).first().waitFor();
  await sleep(400);
  const afterChatTop = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return h ? Math.round(h.getBoundingClientRect().top) : -9999;
  });
  assert.ok(Math.abs(afterChatTop - beforeRectTop) <= 4, `Alpha stayed static after Chat tab round-trip: before=${beforeRectTop} after=${afterChatTop}`);

  // 3. Single-pane: Page A -> Screen tab (Settings) -> Page A -> Settings.
  await page.locator("[data-shell-profile-button]").first().click();
  await page.locator("[data-screen='/settings']").first().waitFor();
  await sleep(300);
  await page.evaluate(() => window.scrollTo({ top: 700, behavior: "instant" as ScrollBehavior }));
  await sleep(250);
  const settingsY = await page.evaluate(() => Math.round(window.scrollY));
  assert.ok(settingsY >= 200, `Settings scrolled down (${settingsY})`);
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 32" }).first().waitFor();
  await sleep(400);
  const afterScreenTop = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return h ? Math.round(h.getBoundingClientRect().top) : -9999;
  });
  assert.ok(Math.abs(afterScreenTop - beforeRectTop) <= 4, `Alpha stayed static after Screen tab round-trip: before=${beforeRectTop} after=${afterScreenTop}`);
  await page.locator('.note-tab[data-tab^="screen:"]').first().click();
  await page.locator("[data-screen='/settings']").first().waitFor();
  await sleep(350);
  const settingsBackY = await page.evaluate(() => Math.round(window.scrollY));
  assert.ok(Math.abs(settingsBackY - settingsY) <= 10, `Settings tab restored scroll: expected=${settingsY} got=${settingsBackY}`);

  // 4. Single-pane: Markdown FileView (.cm-scroller) round-trip (verify same line at same screen y).
  await tab(ids.md).click();
  await page.locator(".note-file-editor .cm-scroller").first().waitFor();
  await sleep(350);
  const mdBefore = await page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>(".note-file-editor .cm-scroller")!;
    sc.scrollTop = 1800;
    return Math.round(sc.scrollTop);
  });
  await sleep(300);
  const mdLineBefore = await page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>(".note-file-editor .cm-scroller")!;
    const sRect = sc.getBoundingClientRect();
    const line = [...sc.querySelectorAll<HTMLElement>(".cm-line")].find((el) => el.textContent?.trim().startsWith("Line ") && el.getBoundingClientRect().top >= sRect.top + 4);
    return {
      scrollTop: Math.round(sc.scrollTop),
      text: line?.textContent?.trim().slice(0, 24) ?? "",
      relTop: line ? Math.round(line.getBoundingClientRect().top - sRect.top) : -9999,
    };
  });
  assert.ok(mdBefore > 1000 && mdLineBefore.text.startsWith("Line "), `Markdown file scrolled down (${JSON.stringify(mdLineBefore)})`);
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 32" }).first().waitFor();
  await sleep(300);
  await tab(ids.md).click();
  await page.locator(".note-file-editor .cm-scroller").first().waitFor();
  await sleep(450);
  const mdLineAfter = await page.evaluate((targetText: string) => {
    const sc = document.querySelector<HTMLElement>(".note-file-editor .cm-scroller")!;
    const sRect = sc.getBoundingClientRect();
    const line = [...sc.querySelectorAll<HTMLElement>(".cm-line")].find((el) => el.textContent?.trim().startsWith(targetText));
    return {
      scrollTop: Math.round(sc.scrollTop),
      found: Boolean(line),
      relTop: line ? Math.round(line.getBoundingClientRect().top - sRect.top) : -9999,
    };
  }, mdLineBefore.text);
  assert.ok(mdLineAfter.found && Math.abs(mdLineAfter.relTop - mdLineBefore.relTop) <= 8, `Markdown file restored exact line position: before=${JSON.stringify(mdLineBefore)} after=${JSON.stringify(mdLineAfter)}`);
  const mdScrollY = mdLineBefore.scrollTop;
  const mdBackY = mdLineAfter.scrollTop;

  // 5. User scroll immediately cancels restoration and is never overwritten.
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 32" }).first().waitFor();
  await sleep(50);
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, -600);
  await sleep(450);
  const userScrolledY = await page.evaluate(() => Math.round(window.scrollY));
  assert.ok(userScrolledY < targetY - 250, `User wheel scroll must not be snapped back: userScrolledY=${userScrolledY} targetY=${targetY}`);

  // Re-scroll Alpha back to Section 32 for split-pane test.
  const splitTargetY = await page.evaluate(() => {
    const h = [...document.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    const y = Math.round(h!.getBoundingClientRect().top + window.scrollY - 120);
    window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
    return Math.round(window.scrollY);
  });
  await sleep(250);

  // 6. Multi-pane split: Pane 1 (Alpha + Beta) and Pane 2 (Gamma) keep completely independent scroll positions.
  await tab(ids.gamma).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Split right/i }).first().click();
  await page.locator(".notes-split.is-multi .note-pane-box").nth(1).waitFor();
  await sleep(600);

  // Check Pane 1 kept Alpha's scroll across single -> multi transition, then test steady-state multi-pane tab round-trip.
  const pane1AfterSplit = await page.evaluate(() => {
    const box = document.querySelectorAll<HTMLElement>(".note-pane-box")[0];
    const h = [...box.querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return {
      scrollTop: Math.round(box.scrollTop),
      rectTop: h ? Math.round(h.getBoundingClientRect().top) : -9999,
    };
  });
  assert.ok(pane1AfterSplit.scrollTop > 1200, `Pane 1 preserved Alpha scroll on split: ${JSON.stringify(pane1AfterSplit)} (was ${splitTargetY})`);

  const pane2Target = await page.evaluate(() => {
    const box = document.querySelectorAll<HTMLElement>(".note-pane-box")[1];
    box.scrollTop = 1600;
    return Math.round(box.scrollTop);
  });
  assert.ok(pane2Target > 1200, `Pane 2 scrolled down (${pane2Target})`);
  await sleep(250);

  // Switch Pane 1 to Beta (must reset Pane 1 to 0, leave Pane 2 at 1600), then back to Alpha (must restore Pane 1, leave Pane 2 at 1600).
  await tab(ids.beta).click();
  await sleep(250);
  const duringBetaSplit = await page.evaluate(() => ({
    p1: Math.round(document.querySelectorAll<HTMLElement>(".note-pane-box")[0].scrollTop),
    p2: Math.round(document.querySelectorAll<HTMLElement>(".note-pane-box")[1].scrollTop),
  }));
  assert.equal(duringBetaSplit.p1, 0, "Pane 1 resets to 0 on unseen Beta tab");
  assert.ok(Math.abs(duringBetaSplit.p2 - pane2Target) <= 2, `Pane 2 untouched while switching Pane 1: ${duringBetaSplit.p2} vs ${pane2Target}`);

  await tab(ids.alpha).click();
  await sleep(450);
  const backAlphaSplit = await page.evaluate(() => {
    const boxes = document.querySelectorAll<HTMLElement>(".note-pane-box");
    const h = [...boxes[0].querySelectorAll<HTMLElement>(".note-prose h2")].find((x) => x.textContent?.trim() === "Alpha Section 32");
    return {
      p1: Math.round(boxes[0].scrollTop),
      p1RectTop: h ? Math.round(h.getBoundingClientRect().top) : -9999,
      p2: Math.round(boxes[1].scrollTop),
    };
  });
  assert.ok(Math.abs(backAlphaSplit.p1RectTop - pane1AfterSplit.rectTop) <= 4, `Pane 1 restored Alpha Section 32 pixel-exact: before=${JSON.stringify(pane1AfterSplit)} after=${JSON.stringify(backAlphaSplit)}`);
  assert.ok(Math.abs(backAlphaSplit.p2 - pane2Target) <= 2, `Pane 2 still untouched: ${backAlphaSplit.p2} vs ${pane2Target}`);

  // 7. Closing Alpha and reopening it from the sidebar starts fresh at top.
  await tab(ids.alpha).locator(".note-tab-x").click();
  await sleep(250);
  await row(ids.alpha).click({ modifiers: ["Control"] });
  await tab(ids.alpha).waitFor();
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 1" }).first().waitFor();
  await sleep(300);
  const reopenedTop = await page.evaluate(() => Math.round(document.querySelectorAll<HTMLElement>(".note-pane-box")[0].scrollTop));
  assert.equal(reopenedTop, 0, `Reopening closed tab starts at top, got ${reopenedTop}`);

  // 8. Closing an active scrolled Markdown FileView and reopening it starts at top (no unmount resurrection).
  await tab(ids.md).click();
  await page.locator(".note-file-editor .cm-scroller").first().waitFor();
  await sleep(300);
  await page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>(".note-file-editor .cm-scroller")!;
    sc.scrollTop = 1600;
  });
  await sleep(200);
  await tab(ids.md).locator(".note-tab-x").click();
  await sleep(250);
  await row(ids.md).click({ modifiers: ["Control"] });
  await tab(ids.md).waitFor();
  await tab(ids.md).click();
  await page.locator(".note-file-editor .cm-scroller").first().waitFor();
  await sleep(350);
  const mdReopenedTop = await page.evaluate(() => Math.round(document.querySelector<HTMLElement>(".note-file-editor .cm-scroller")!.scrollTop));
  assert.equal(mdReopenedTop, 0, `Reopening closed FileView starts at top, got ${mdReopenedTop}`);

  // 9. Moving a scrolled tab from Pane 1 to Pane 2, closing it in Pane 2, and reopening in Pane 1 starts at top.
  // Collapse back to single-pane first by closing Gamma in Pane 2.
  await tab(ids.gamma).locator(".note-tab-x").click();
  await sleep(300);
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 1" }).first().waitFor();
  await page.evaluate(() => window.scrollTo({ top: 1800, behavior: "instant" as ScrollBehavior }));
  await sleep(250);
  await tab(ids.alpha).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Split right/i }).first().click();
  await page.locator(".notes-split.is-multi .note-pane-box").nth(1).waitFor();
  await sleep(300);
  await tab(ids.alpha).locator(".note-tab-x").click();
  await sleep(300);
  await row(ids.alpha).click({ modifiers: ["Control"] });
  await tab(ids.alpha).waitFor();
  await tab(ids.alpha).click();
  await page.locator("[data-pane] .ProseMirror h2", { hasText: "Alpha Section 1" }).first().waitFor();
  await sleep(300);
  assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 0, "Cross-pane move+close clears stale scroll");

  // 10. Deck ?item= click and Browse ?item= click must never reset or jump scroll.
  await page.goto(`${base}/deck?name=ScrollDeck&tab=cards`);
  const card30 = page.getByText("Scroll Question 30", { exact: true });
  await card30.waitFor({ timeout: 5000 });
  await card30.scrollIntoViewIfNeeded();
  await sleep(250);
  const deckBefore = await page.evaluate(() => Math.round(window.scrollY));
  assert.ok(deckBefore >= 600, `Deck cards scrolled down (${deckBefore})`);
  await card30.click();
  await sleep(250);
  const deckAfter = await page.evaluate(() => Math.round(window.scrollY));
  assert.ok(Math.abs(deckAfter - deckBefore) <= 10, `Deck card click kept scroll: before=${deckBefore} after=${deckAfter}`);

  await page.goto(`${base}/browse`);
  await page.locator(".browse-tw").first().waitFor({ timeout: 5000 });
  await page.getByText("Scroll Question 10", { exact: true }).waitFor({ timeout: 5000 });
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".browse-tw")!.scrollTop = 180;
  });
  await sleep(150);
  await page.getByText("Scroll Question 10", { exact: true }).click();
  await sleep(150);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".browse-tw")!.scrollTop = 750;
  });
  await sleep(150);
  await page.getByText("Scroll Question 25", { exact: true }).click();
  await sleep(150);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".browse-tw")!.scrollTop = 320;
  });
  await sleep(150);
  await page.getByText("Scroll Question 10", { exact: true }).click();
  await sleep(200);
  const browseAfter = await page.evaluate(() => Math.round(document.querySelector<HTMLElement>(".browse-tw")!.scrollTop));
  assert.ok(Math.abs(browseAfter - 320) <= 100, `Browse item re-click did not jump to stale scroll (750): got=${browseAfter}`);

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join("; ")}`);
  console.log("PASS notes-tab-scroll", { targetY, afterBetaY: afterBeta.scrollY, mdScrollY, mdBackY, pane1AfterSplit, backAlphaSplit });
} catch (e) {
  failed = true;
  console.error(e);
  await page?.screenshot({ path: join(SHOTS, "failed.png") }).catch(() => {});
} finally {
  await browser.close();
  server.kill("SIGTERM");
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
