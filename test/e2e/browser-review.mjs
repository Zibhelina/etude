// Create and review a card through the UI, then close the browser and reopen the same OPFS profile.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { browserPreview, waitForResult } from "./browser-preview.mjs";

const require = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"));
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = require("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await browserPreview();
async function review(width, height, touch) {
  const profile = mkdtempSync(join(tmpdir(), "etude-profile-"));
  const errors = [];
  const question = "Quanto é 7 + 5?";
  try {
    for (const reopen of [false, true]) {
      const context = await launcher.launchPersistentContext(profile, {
        executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
        viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce",
      });
      const page = context.pages()[0] ?? await context.newPage();
      try {
        page.setDefaultTimeout(15000);
        await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
        page.on("pageerror", (err) => errors.push(err.message));
        const activate = (locator) => touch ? locator.tap() : locator.click();
        await page.goto(server.origin + (reopen ? "/browse" : "/"));
        if (!reopen) {
          await page.waitForURL(server.origin + "/start");
          console.log(engine, width, "fresh launch opened Start");
          if (width === 390) {
            await page.goto(server.origin + "/?library=1");
            await activate(page.getByRole("button", { name: "Make a flashcard", exact: true }).first());
            await page.locator('[data-field="front"] textarea').fill(question);
            await page.locator('[data-field="back"] textarea').fill("Doze");
            await activate(page.getByRole("button", { name: "Save", exact: true }).first());
            await page.getByText("1 card added to My cards", { exact: true }).waitFor();
            await page.evaluate(() => {
              const fetch = window.__etudeTransport;
              const gate = new Promise((resolve) => { window.releaseFrame = resolve; });
              window.__etudeTransport = async (url, init) => {
                if (String(url).startsWith("/frame/")) await gate;
                return fetch(url, init);
              };
              history.pushState(null, "", "/study?deck=My+cards");
              window.dispatchEvent(new PopStateEvent("popstate"));
            });
          } else {
            for (const [field, value] of [["front", question], ["back", "Doze"]]) {
              await activate(page.locator(`.cc-inline [data-field=${field}] [contenteditable=true]`).first());
              await page.keyboard.insertText(value);
            }
            // Hold the offline frame so even a slow startup gets a deterministic first click.
            await page.evaluate(() => {
              const fetch = window.__etudeTransport;
              const gate = new Promise((resolve) => { window.releaseFrame = resolve; });
              window.__etudeTransport = async (url, init) => {
                if (String(url).startsWith("/frame/")) await gate;
                return fetch(url, init);
              };
            });
            await activate(page.getByText("Save & study", { exact: true }).first());
          }
          const reveal = page.locator("#study-main");
          await reveal.waitFor();
          assert.ok(await reveal.isDisabled(), "Show answer must wait for the question to load");
          await page.evaluate(() => window.releaseFrame());
          const frame = page.frameLocator(".st-stage iframe:visible").first();
          await frame.getByText(question, { exact: true }).first().waitFor();
          await activate(reveal);
          await frame.getByText("Doze", { exact: true }).waitFor();
          await activate(page.locator(".st-rb.r4"));
          if (width === 390) await page.getByText("All done for now", { exact: true }).waitFor();
          else await page.locator(".st-batch-end time").waitFor();
        } else {
          await page.getByText(question, { exact: false }).first().waitFor();
        }
        const ratings = await page.evaluate(async () => {
          const response = await window.__etudeCore.fetch("/api/stats");
          if (!response.ok) throw new Error("Stats returned " + response.status);
          return (await response.json()).ratings;
        });
        assert.deepEqual(ratings, { again: 0, hard: 0, good: 0, easy: 1 });
        console.log(engine, width, reopen ? "after restart" : "after review", ratings);
        if (out) await page.screenshot({ path: join(out, width + (reopen ? "-reopened.png" : "-reviewed.png")) });
        if (reopen) {
          // A populated gallery loads an offline card preview. Back must leave the gallery in one step.
          if (width === 390) {
            await page.goto(server.origin + "/more");
            const types = page.locator('[data-more-page] [data-more-action="/types"]');
            await activate(types);
            await page.waitForURL(server.origin + "/types");
            await page.frameLocator("iframe:visible").first().getByText(question, { exact: false }).first().waitFor();
            await page.goBack();
            await types.waitFor({ timeout: 3500 });
          } else {
            await page.goto(server.origin + "/?library=1");
            const types = page.locator('[data-flashcards-subpages] [data-flashcards-subpage="/types"]');
            await activate(types);
            await page.waitForURL(server.origin + "/types");
            await page.frameLocator("iframe:visible").first().getByText(question, { exact: false }).first().waitFor();
            await page.goBack();
            await types.waitFor({ timeout: 3500 });
          }
          console.log(engine, width, "Decks → populated gallery → Back");
          for (const [route, expected] of [
            ["deck?name=My+cards", "Overview"],
            ["home?deck=My+cards", "Study queue"],
            ["types/basic", "Try it"],
          ]) {
            await page.goto(server.origin + "/" + route);
            await page.getByText(route === "types/basic" ? "Basic" : "My cards", { exact: true }).first().waitFor();
            await page.getByText(expected, { exact: true }).first().waitFor();
            console.log(engine, width, route, expected);
            if (out) await page.screenshot({ path: join(out, width + "-" + route.split(/[/?]/)[0] + ".png") });
          }
          const ok = await page.evaluate(async () => {
            const card = { id: "qa-embed", deck: "QA & Notes", type: "basic", fields: { front: "2 + 3", back: "Five" }, createOnly: true };
            const response = await window.__etudeCore.fetch("/api/items", {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card),
            });
            return response.ok || await response.text();
          });
          assert.equal(ok, true);
          const route = "/embed?deck=QA+%26+Notes&n=1";
          await page.goto(server.origin + route);
          await page.frameLocator("iframe:visible").first().getByText("2 + 3", { exact: true }).first().waitFor();
          const transparent = "rgba(0, 0, 0, 0)";
          const background = (el) => getComputedStyle(el).backgroundColor;
          assert.notEqual(await page.locator("body").evaluate(background), transparent, "Direct links need a background");
          if (out) await page.screenshot({ path: join(out, width + "-direct.png") });

          // A note supplies a card surface. An external host supplies its own background.
          await page.route(server.origin + "/qa-host*", (hostRoute) => hostRoute.fulfill({
            contentType: "text/html",
            body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#181818">
              <iframe style="border:0;width:100%;height:95vh" src="${route}${hostRoute.request().url().endsWith("note") ? "&host=note" : ""}"></iframe>`,
          }));
          const widget = page.frameLocator("iframe").first();
          const embedded = widget.frameLocator("iframe:visible").first();
          for (const host of ["note", "external"]) {
            await page.goto(server.origin + "/qa-host?" + host);
            await embedded.getByText("2 + 3", { exact: true }).first().waitFor();
            const bg = await widget.locator("body").evaluate(background);
            assert.equal(bg === transparent, host === "external", host + " background");
            if (out) await page.screenshot({ path: join(out, width + "-" + host + ".png") });
          }
          const promptText = embedded.getByText("2 + 3", { exact: true }).first();
          for (const mode of ["light", "dark"]) {
            const text = mode === "light" ? "#111111" : "#eeeeee";
            await page.evaluate(({ mode, text }) => {
              document.body.style.background = mode === "light" ? "#fff" : "#181818";
              document.documentElement.style.colorScheme = mode;
              const target = document.querySelector("iframe");
              target.style.colorScheme = mode;
              target.contentWindow.postMessage({ lotus: 1, type: "theme", theme: { mode, colors: { text, textMuted: text } } }, location.origin);
            }, { mode, text });
            const card = await (await promptText.elementHandle()).ownerFrame();
            await waitForResult(card, (color) => getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim() === color, text, "open card to match the " + mode + " host");
            if (out) await page.screenshot({ path: join(out, width + "-" + mode + ".png") });
            console.log(engine, width, "open card followed host theme", mode);
          }
          await activate(widget.getByRole("button", { name: "Show answer" }));
          await embedded.getByText("Five", { exact: true }).first().waitFor();
          await activate(widget.getByRole("button", { name: /^Good/ }));
          await widget.getByText("Done: 1 card", { exact: true }).waitFor();
          console.log(engine, width, "embedded review complete");
          if (out) await page.screenshot({ path: join(out, width + "-embed.png") });
        }
      } catch (error) {
        console.error(engine, width, page.url(), errors, (await page.locator("body").innerText()).slice(-320));
        if (out) await page.screenshot({ path: join(out, width + "-error.png") });
        throw error;
      } finally {
        await context.close();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
try {
  await review(1440, 900, false);
  if (engine !== "firefox") {
    await review(390, 844, true);
    await review(820, 1180, true);
  }
} finally {
  await server.close();
}
