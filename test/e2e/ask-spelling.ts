// Run with node test/e2e/ask-spelling.ts <local Etude URL> against a built app with Ask configured.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const base = new URL(process.argv[2]);
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
try {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(error.message));
  page.on("console", (msg: any) => { if (msg.type() === "error") errors.push(msg.text()); });
  await page.context().route("**/*", (route: any) =>
    ["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.continue() : route.fulfill({ json: {} }));
  await page.addInitScript(() => {
    if (window === top) {
      localStorage.setItem("etude.agent.open", "1");
      localStorage.setItem("etude.spelling", JSON.stringify({
        enabled: true,
        mode: "custom",
        languages: ["en", "pt-BR"],
        accents: true,
        typos: true,
        ignored: [],
      }));
    }
  });
  await page.goto(new URL("/notes", base).href, { waitUntil: "networkidle" });
  const editor = page.locator(".achat-cm-stage .cm-content:visible").first();
  const pop = page.locator(".achat-spell-pop");
  const press = (key: string) => page.keyboard.press(key);
  const replace = async (text: string) => {
    assert.ok(await editor.evaluate((el: HTMLElement) => el === document.activeElement));
    await press("Control+a");
    await page.keyboard.insertText(text);
  };
  const expectChip = async (original: string, suggestion: string) => {
    await page.waitForFunction(([word, replacement]: string[]) => {
      const chip = document.querySelector(".achat-spell-pop[data-ready=true] .achat-spell-chip");
      if (!chip || getComputedStyle(chip).opacity !== "1") return false;
      const r = chip.getBoundingClientRect();
      return document.querySelector(".achat-spell-mark")?.textContent === word &&
        chip.querySelector(".achat-spell-word")?.textContent === replacement &&
        chip.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }, [original, suggestion]);
  };
  await editor.click();
  await replace("teh");
  await expectChip("teh", "the");
  for (const fullscreen of [true, false]) {
    await press("Control+Shift+e");
    await page.locator("[data-agent-composer-fs-host]").waitFor({ state: fullscreen ? "visible" : "detached" });
    await expectChip("teh", "the");
    await press("Space");
    await expectChip("teh", "the");
    await press("Tab");
    await press("a");
    assert.equal(await editor.textContent(), "the a");

    await replace("isso nao");
    await expectChip("nao", "não");
    await press("Shift+ArrowLeft");
    await pop.waitFor({ state: "detached" });
    await press("ArrowRight");
    await expectChip("nao", "não");
    await press("Tab");
    assert.equal(await editor.textContent(), "isso não");

    await replace("fix essa functon, ");
    await page.keyboard.type("please", { delay: 30 });
    await expectChip("functon", "function");
    await press("Tab");
    await page.keyboard.insertText("!");
    assert.equal(await editor.textContent(), "fix essa function, please!");
    await replace("fucionando");
    await expectChip("fucionando", "funcionando");
    await press("Escape");
    await pop.waitFor({ state: "detached" });
    assert.equal(await page.locator("[data-agent-composer-fs-host]").count(), Number(fullscreen));
    await press("Control+a");
    await press("Backspace");
    await replace("teh");
    await expectChip("teh", "the");
  }
  const longDraft = "test ".repeat(800) + "voce ";
  await replace(longDraft);
  await expectChip("voce", "você");
  await editor.evaluate((el: HTMLElement) => { el.closest(".cm-scroller")!.scrollTop = 0; });
  await pop.waitFor({ state: "hidden" });
  await press("Tab");
  assert.equal(await editor.textContent(), longDraft);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
