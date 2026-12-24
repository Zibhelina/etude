// Import an HTML course with the file picker, finish a lesson and reopen it from the library.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { checkFrameSize, checkPlugin, checkTimerSettings } from "./browser-plugin.mjs";
import { browserPreview, waitForResult } from "./browser-preview.mjs";
import { checkReloadGuard, delayWrite } from "./pending-write.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>QA Circuits</title></head>
<body><h1>Circuits</h1><button>Finish lesson</button><button id="next">Next chapter</button><p>Lesson one</p><script>
const statusText = document.querySelector("p");
etudeCourse.onState(state => {
  if (state.lesson === 2) statusText.textContent = "Lesson two";
  if (state.lesson === 3) statusText.textContent = "Lesson three";
});
document.getElementById("next").addEventListener("click", () => {
  etudeCourse.saveState({lesson: 3}, {doneCount: 2, totalCount: 2});
  statusText.textContent = "Lesson three";
});
document.querySelector("button").addEventListener("click", () => {
  etudeCourse.saveState({lesson: 2}, {doneCount: 1, totalCount: 2});
  statusText.textContent = "Lesson two";
});
</script></body></html>`;
const server = await browserPreview();
async function run(width, height, touch) {
  const context = await launcher.launchPersistentContext("", {
    executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
    viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce",
  });
  const page = context.pages()[0] ?? await context.newPage();
  const errors = [];
  try {
    page.setDefaultTimeout(15000);
    await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
    page.on("pageerror", (e) => errors.push(e.message));
    const activate = (locator) => touch ? locator.tap() : locator.click();
    await page.goto(server.origin + "/courses");
    await page.getByText("Structured courses, built for deep mastery", { exact: true }).waitFor();
    const pick = page.getByRole("button", { name: /^Import course$/ }).first();
    await pick.waitFor();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(pick)]);
    await chooser.setFiles({ name: "qa-circuits.html", mimeType: "text/html", buffer: Buffer.from(html) });
    const course = page.locator("[data-course-card]").getByText("QA Circuits", { exact: true });
    await activate(course);
    await page.waitForURL(/\/course\?id=/);
    const frame = page.frameLocator("[data-course-page] iframe");
    await frame.getByText("Lesson one").waitFor();
    const write = await delayWrite(page, "PUT", "/api/courses/qa-circuits/progress");
    await activate(frame.getByRole("button", { name: "Finish lesson" }));
    await frame.getByText("Lesson two").waitFor();
    await checkReloadGuard(page, true, "pending lesson save");
    await write.waiting();
    await activate(frame.getByRole("button", { name: "Next chapter" }));
    await frame.getByText("Lesson three").waitFor();
    await checkReloadGuard(page, true, "newer lesson save");
    await activate(page.locator("[data-course-page] header button").first());
    await course.waitFor();
    await checkReloadGuard(page, true, "lesson still saving in library");
    console.log(engine, width, "pending progress protected after leaving reader");
    await activate(course);
    await page.waitForURL(/\/course\?id=/);
    await page.waitForTimeout(350);
    assert.equal(await page.locator("[data-course-page] iframe").count(), 0, "Avoid showing an older lesson while saving");
    await write.release();
    await waitForResult(page, async () => {
      const res = await window.__etudeCore.fetch("/api/courses");
      const { courses } = await res.json();
      const progress = courses[0]?.progress;
      return progress?.state.lesson === 3 && progress.doneCount === 2 && progress.totalCount === 2;
    }, null, "saved lesson progress");
    await frame.getByText("Lesson three").waitFor();
    console.log(engine, width, "rapid return opened lesson three");
    await checkReloadGuard(page, false, "progress saved");
    await activate(page.locator("[data-course-page] header button").first());
    await course.waitFor();
    await page.reload();
    await activate(course);
    await frame.getByText("Lesson three").waitFor();
    console.log(engine, width, "lesson three survived delayed lesson two and reload");
    await checkFrameSize(page, "[data-course-page] iframe");
    if (out) await page.screenshot({ path: join(out, width + "-resumed.png") });
    await checkPlugin(page, server.origin + "/", touch, out);
    if (!touch) await checkTimerSettings(page, server.origin + "/");
    assert.deepEqual(errors, []);
    console.log(engine, width, "HTML import, lesson, exit, reload and resume passed");
  } catch (error) {
    console.error(engine, width, page.url(), errors, (await page.locator("body").innerText()).slice(0, 400));
    if (out) await page.screenshot({ path: join(out, width + "-failure.png") });
    throw error;
  } finally {
    await context.close();
  }
}
try {
  await run(1440, 900, false);
  if (engine !== "firefox") {
    await run(390, 844, true);
    await run(820, 1180, true);
  }
} finally {
  await server.close();
}
