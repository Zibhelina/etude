// Random edits in a real Notes page, checked against an independent plain-text model.
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { browserPreview, waitForResult } from "../e2e/browser-preview.mjs";

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core");
const steps = Number(process.env.FUZZ_STEPS ?? 120);
const pace = Number(process.env.FUZZ_PAUSE_MS ?? 60);
assert.ok(Number.isSafeInteger(pace) && pace >= 0);
const runSeed = Number(process.env.FUZZ_SEED ?? 1);
assert.ok(Number.isSafeInteger(runSeed) && Number.isSafeInteger(steps) && steps > 0);
const out = mkdtempSync(join(tmpdir(), "etude-editor-"));
console.log("Evidence", out);
const server = await browserPreview();
let browser;
async function edit(width, height, touch) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce" });
  const page = await context.newPage();
  const log = (event) => appendFileSync(join(out, width + ".jsonl"), JSON.stringify(event) + "\n");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("crash", () => errors.push("renderer crash"));
  await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
  let seed = width ^ runSeed;
  const random = (n) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n);
  const words = ["soma", "ação", "θ", "正", "Å", "crème", "texto", "ü", "42", "あ", "x", "β", "ñ", "São", "übung", "função"];
  let model = "Etude";
  let cursor = model.length;
  log({ width, height, touch, runSeed, steps, pace, model });
  try {
    await page.goto(server.origin + "/notes");
    await page.getByText(width === 390 ? "No pages yet." : "Write your first note.", { exact: true }).first().waitFor();
    const id = await page.evaluate(async (text) => {
      const response = await window.__etudeCore.fetch("/api/notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "QA Notes", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } }),
      });
      if (!response.ok) throw new Error(await response.text());
      return (await response.json()).id;
    }, model);
    assert.ok(id);
    await page.goto(server.origin + "/notes?id=" + encodeURIComponent(id));
    await page.locator(".ProseMirror:visible").filter({ hasText: "Etude" }).first().waitFor({ timeout: 12000 });
    const editMode = page.locator('button[data-note-mode="reading"]:visible');
    if (await editMode.count()) {
      if (touch) await editMode.first().tap(); else await editMode.first().click();
    }
    const editor = page.locator(".ProseMirror[contenteditable=true]:visible").filter({ hasText: "Etude" }).first();
    await editor.waitFor({ timeout: 12000 });
    const body = page.locator(".ProseMirror:visible").first();
    const read = () => body.evaluate((el) => [...el.children].map((p) => p.textContent).join("\n"));
    const check = async () => {
      const visible = await read();
      if (visible !== model) {
        log({ model, visible });
        throw new Error("Editor diverged from the expected text");
      }
      assert.deepEqual(errors, []);
    };
    await check();
    const first = editor.locator("p").first();
    if (touch) await first.tap(); else await first.click();
    await page.waitForFunction(() => document.activeElement?.classList.contains("ProseMirror"));
    // Reproduce a browser caret move and Enter in the same task, before selectionchange.
    const split = await body.evaluate((el) => {
      el.editor.commands.setTextSelection(1);
      getSelection().collapse(el.querySelector("p").firstChild, 4);
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
      return [...el.children].map((p) => p.textContent);
    });
    assert.deepEqual(split, ["Etud", "e"]);
    await page.keyboard.press("Backspace");
    await check();
    log({ splitAtCaret: true });
    await page.keyboard.press("Control+End");
    await page.waitForFunction(() => {
      const selection = getSelection();
      return selection?.focusNode?.textContent === "Etude" && selection.focusOffset === 5;
    }, null, { timeout: 4000 });
    await check();
    for (let i = 0; i < steps; i++) {
      const choice = random(100);
      const key = choice < 14 && cursor ? "ArrowLeft"
        : choice < 23 && cursor < model.length ? "ArrowRight"
        : choice < 37 && cursor ? "Backspace"
        : choice < 46 && cursor < model.length ? "Delete"
        : choice < 50 ? "Enter"
        : choice < 53 ? "Control+Home"
        : choice < 56 ? "Control+End" : null;
      if (key) {
        await page.keyboard.press(key);
        log({ i, key });
        if (key === "ArrowLeft") cursor--;
        if (key === "ArrowRight") cursor++;
        if (key === "Control+Home") cursor = 0;
        if (key === "Control+End") cursor = model.length;
        if (key === "Backspace") { model = model.slice(0, cursor - 1) + model.slice(cursor); cursor--; }
        if (key === "Delete") model = model.slice(0, cursor) + model.slice(cursor + 1);
        if (key === "Enter") { model = model.slice(0, cursor) + "\n" + model.slice(cursor); cursor++; }
      } else {
        const text = words[random(words.length)];
        await page.keyboard.insertText(text);
        log({ i, text });
        model = model.slice(0, cursor) + text + model.slice(cursor);
        cursor += text.length;
      }
      await page.waitForTimeout(pace);
      if (steps <= 150 || i % 20 === 19) await check();
    }
    await check();
    if (process.env.CHECK_UNLOAD === "1") {
      await page.keyboard.insertText("final");
      model = model.slice(0, cursor) + "final" + model.slice(cursor);
      const unload = page.waitForEvent("dialog", { timeout: 4000 });
      await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
      const dialog = await unload;
      assert.equal(dialog.type(), "beforeunload");
      await dialog.dismiss();
      await check();
      log({ reloadCancelled: true });
    }
    await waitForResult(page, async ({ id, model }) => {
      const response = await window.__etudeCore.fetch("/api/notes/" + encodeURIComponent(id));
      const { doc } = await response.json();
      return doc.content.map((p) => (p.content ?? []).map((n) => n.text).join("")).join("\n") === model;
    }, { id, model }, "exact note contents");
    await page.getByText("Saving…", { exact: true }).first().waitFor({ state: "hidden" });
    await page.reload({ timeout: 12000 });
    await body.waitFor();
    await check();
    log({ actions: steps, issues: errors, persisted: true });
    console.log(width, steps, "keyboard edits and movements verified after reload");
  } catch (error) {
    log({ error: error.message, errors });
    console.error(width, page.url(), (await page.locator("body").innerText()).slice(0, 110));
    await page.screenshot({ path: join(out, width + "-failure.png") }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
  const results = await Promise.allSettled([edit(1440, 900, false), edit(820, 1180, true), edit(390, 844, true)]);
  for (const result of results) if (result.status === "rejected") {
    console.error(result.reason);
    process.exitCode = 1;
  }
} finally {
  await browser?.close();
  await server.close();
}
