// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/study-handoff.ts
import assert from "node:assert/strict";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, e }) => {
  for (const id of ["one", "two"]) {
    e.upsertItem({ id, deck: "Pairs", type: "basic", fields: { front: id, back: id.toUpperCase() }, tags: [] });
  }
  const rates: number[] = [], submits: number[] = [];
  page.on("request", (req: any) => {
    if (req.url().endsWith("/api/study/rate")) rates.push(req.postDataJSON().cardId);
    if (req.url().endsWith("/api/study/submit")) submits.push(req.postDataJSON().cardId);
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem("etude.study.focus", "1");
    // Deliver queued input after the API promise chain settles, before the next render task.
    const read = Response.prototype.text;
    Response.prototype.text = async function () {
      const text = await read.call(this);
      const path = new URL(this.url, location.href).pathname;
      const probe = document.body?.dataset.probe;
      if (probe && path === `/api/study/${probe}`) {
        delete document.body.dataset.probe;
        const source = document.querySelector<HTMLIFrameElement>('iframe[src*="/frame/basic"]')?.contentWindow;
        void (async () => {
          for (let i = 0; i < 12; i++) await Promise.resolve();
          if (probe === "next") document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
          else if (source) window.dispatchEvent(new MessageEvent("message", { source, data: { etude: 1, type: "submit", answer: null } }));
          document.body.dataset.fired = probe;
        })();
      }
      return text;
    };
  });
  await page.goto(base + "study?deck=Pairs&device=phone");
  const front = (text: string) => page.frameLocator('iframe[src*="/frame/basic"]').getByText(text, { exact: true }).waitFor();
  const arm = (name: string) => page.evaluate((key: string) => { document.body.dataset.probe = key; }, name);
  await front("one");
  await page.locator("#study-main").click();
  await page.locator(".st-rb.r2").waitFor();
  await arm("next");
  await page.keyboard.press("2");
  await front("two");
  assert.equal(await page.locator("body").getAttribute("data-fired"), "next");
  await arm("counts");
  await page.keyboard.press("u");
  await front("one");
  assert.equal(await page.locator("body").getAttribute("data-fired"), "counts");
  assert.deepEqual({ rates, submits }, { rates: [1], submits: [1] });
  await page.locator("#study-main").click();
  await page.locator(".st-rb.r3").click();
  await front("two");
  assert.deepEqual({ rates, submits }, { rates: [1, 1], submits: [1, 1] });
}, 390);
console.log("ok: rating and Undo ignore input from the outgoing card");
