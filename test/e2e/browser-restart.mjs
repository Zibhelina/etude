// Exercise the installed web app after both the browser process and the host have stopped.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { populate } from "../fuzz/collection.mjs";
import { browserPreview, waitForResult } from "./browser-preview.mjs";

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core");
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });

async function exercise(width, height, locale, preference, showAnswer) {
  const host = await browserPreview(process.env.ETUDE_BROWSER_OUT, "/app/");
  const base = host.origin + "/app";
  const profile = mkdtempSync(join(tmpdir(), "etude-restart-"));
  const language = preference ?? locale;
  const touch = width < 1000;
  const press = (loc) => touch ? loc.tap() : loc.click();
  const errors = [];
  let context, page, stopped = false;
  async function launch(offline) {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", locale, viewport: { width, height },
      isMobile: touch, hasTouch: touch, offline, reducedMotion: "reduce",
    });
    if (!offline) {
      await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === host.origin ? r.continue() : r.abort());
      if (preference) await context.addInitScript((lang) => {
        if (window === window.top) localStorage.setItem("etude.locale", lang);
      }, preference);
    }
    page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("crash", () => errors.push("renderer crash"));
    page.on("requestfailed", (req) => {
      if (req.url().startsWith(base + "/") && req.failure()?.errorText !== "net::ERR_ABORTED") errors.push(new URL(req.url()).pathname);
    });
  }
  async function snap(name) {
    if (out) await page.screenshot({ path: join(out, width + "-" + name + ".png") });
  }
  async function open(path) {
    const res = await page.goto(base + "/" + path);
    assert.ok(res?.fromServiceWorker(), path);
    // The core starts before React applies the locale. Canvas can use a regional form (ja-JP).
    await page.waitForFunction((lang) => {
      const actual = document.documentElement.lang;
      return !!window.__etudeCore && (actual === lang || actual.startsWith(lang + "-"));
    }, language);
  }
  async function ratings() {
    return page.evaluate(async () => (await (await window.__etudeCore.fetch("/api/stats")).json()).ratings);
  }
  async function checkNotebook() {
    const [formula, board] = await page.evaluate(async () => {
      const create = async (body) => {
        const result = await window.__etudeCore.fetch("/api/notes", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!result.ok) throw new Error(await result.text());
        return "notes?id=" + encodeURIComponent((await result.json()).id);
      };
      return [
        await create({ title: "Formula", doc: { type: "doc", content: [
          { type: "mathBlock", attrs: { latex: "x^2 + y^2 = z^2" } },
          { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "print(123)" }] },
        ] } }),
        await create({ kind: "canvas", title: "Offline canvas" }),
      ];
    });
    await open(formula);
    await page.locator(".katex:visible").first().waitFor();
    await page.waitForFunction(() => document.fonts.check("16px KaTeX_Main") && document.fonts.check("16px KaTeX_Math"));
    await page.getByText("print(123)", { exact: true }).first().waitFor();
    await snap("formula");
    await open(board);
    const canvas = page.locator(".excalidraw canvas.interactive").first();
    const box = await canvas.boundingBox();
    assert.ok(box);
    const x = box.x + box.width * 0.3, y = box.y + box.height * 0.4;
    await page.mouse.click(x, y);
    await page.keyboard.press("r");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 170, y + 95, { steps: 12 });
    await page.mouse.up();
    await page.mouse.dblclick(x + 65, y + 42);
    await page.locator("textarea.excalidraw-wysiwyg").waitFor();
    await page.keyboard.insertText("Ação 5");
    await page.keyboard.press("Escape");
    const saved = async () => {
      const id = new URL(location.href).searchParams.get("id");
      const res = await window.__etudeCore.fetch("/api/notes/" + encodeURIComponent(id));
      const elements = (await res.json()).scene.elements.filter((el) => !el.isDeleted);
      return elements.some((el) => el.type === "rectangle" && el.width > 150)
        && elements.some((el) => el.type === "text" && el.text === "Ação 5");
    };
    await waitForResult(page, saved, null, "canvas rectangle and text");
    await open(board);
    await canvas.waitFor();
    assert.ok(await page.evaluate(saved));
    const shapes = language === "pt-BR" ? "Formas" : "図形";
    await page.getByText(shapes, { exact: true }).first().waitFor({ state: "attached" });
    await snap("drawing");
    console.log(width, "offline formula, code and drawing reloaded");
    if (!touch) {
      // Generate a local test document. The viewer has never been opened online.
      const blank = await context.newPage();
      await blank.setContent("<h1>Etude QA Notes</h1><p>Café 123</p>");
      const buffer = await blank.pdf();
      await blank.close();
      await page.locator('input[accept=".pdf,application/pdf"]').first().setInputFiles({
        name: "Sheet.pdf", mimeType: "application/pdf", buffer,
      });
      const sheet = page.locator(".note-pdf-note");
      await sheet.getByText("Etude QA Notes", { exact: true }).first().waitFor();
      await page.reload();
      await sheet.getByText("Etude QA Notes", { exact: true }).first().waitFor();
      await snap("pdf");
      console.log(width, "offline PDF imported and reopened");
    }
  }
  try {
    await launch(false);
    const paths = await populate(page, base);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
    console.log(width, "installed", language, "browser", locale);
    await context.close();
    await host.close();
    stopped = true;

    await launch(true);
    await open(paths.note);
    await page.locator(".ProseMirror:visible").filter({ hasText: "Café 日本語 Etude" }).first().waitFor();
    const editMode = page.locator('button[data-note-mode="reading"]:visible');
    if (await editMode.count()) await press(editMode.first());
    const note = page.locator(".ProseMirror[contenteditable=true]:visible").filter({ hasText: "Café 日本語 Etude" }).first();
    await press(note.locator("p").first());
    await page.keyboard.press("Control+End");
    const suffix = " · offline " + width;
    await page.keyboard.insertText(suffix);
    const expected = "Café 日本語 Etude" + suffix;
    await waitForResult(page, async (text) => {
      const id = new URL(location.href).searchParams.get("id");
      const res = await window.__etudeCore.fetch("/api/notes/" + encodeURIComponent(id));
      return (await res.json()).doc.content[0].content[0].text === text;
    }, expected, "offline note edit");
    await snap("note");
    await open(paths.study);
    const reveal = page.locator("#study-main");
    await page.getByText(showAnswer, { exact: true }).first().waitFor();
    const card = page.frameLocator(".st-stage iframe:visible").first();
    await card.locator("body").getByText(/\d \+ 3/).first().waitFor();
    await press(reveal);
    await card.getByText(/^[3-6]$/).first().waitFor();
    await snap("answer");
    await press(page.locator(".st-rb.r4"));
    await waitForResult(page, async () => (await (await window.__etudeCore.fetch("/api/stats")).json()).ratings.easy === 1, null, "offline review rating");
    console.log(width, "offline edit and review", await ratings());
    await context.close();

    await launch(true);
    await open(paths.note);
    await page.locator(".ProseMirror:visible").getByText(expected, { exact: true }).first().waitFor();
    assert.deepEqual(await ratings(), { again: 0, hard: 0, good: 0, easy: 1 });
    await snap("reopened");
    await checkNotebook();
    assert.deepEqual(errors, []);
    console.log(width, language, "note and review survived second offline restart");
  } catch (e) {
    console.error(width, errors, (await page?.locator("body").innerText().catch(() => ""))?.slice(-160));
    await snap("failure").catch(() => {});
    throw e;
  } finally {
    await context?.close();
    if (!stopped) await host.close();
    rmSync(profile, { recursive: true, force: true });
  }
}
await exercise(1440, 900, "en-US", "pt-BR", "Mostrar resposta");
await exercise(390, 844, "pt-BR", null, "Mostrar resposta");
await exercise(820, 1180, "ja", null, "答えを表示");
