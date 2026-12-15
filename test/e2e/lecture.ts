// Against a built app: PLAYWRIGHT_FROM=<project with playwright-core> CHROMIUM=<binary> node test/e2e/lecture.ts
// WEB overrides web/dist. No microphone, credentials, running server or existing collection needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const require = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const webDist = resolve(process.env.WEB ?? join(import.meta.dirname, "../../web/dist"));
assert.ok(existsSync(join(webDist, "index.html")), `Build the web app first or set WEB (missing ${webDist}/index.html)`);
const shots = mkdtempSync(join(tmpdir(), "lecture-shots-"));
console.log(`Lecture screenshots: ${shots}`);
const home = mkdtempSync(join(tmpdir(), "lecture-home-"));
const originalFetch = globalThis.fetch;
// The in-process server needs no upstream network, even for incidental checks at startup.
globalThis.fetch = async () => { throw new Error("Upstream fetch disabled in lecture E2E"); };
let engine: Etude | undefined;
let server: ReturnType<typeof serve> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  const e = await Etude.open(join(home, "collection.db"), { home, requireAiConsent: true });
  engine = e;
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  const initial = "First observation.";
  const { id } = e.notes.create({
    title: "Sound and motion",
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: initial }] }] },
  });
  server = serve({ fetch: createApp(e, { webDist }).fetch, hostname: "127.0.0.1", port: 0 });
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  // launch-fixture.ts doesn't expose launch args; the real browser must supply the synthetic mic.
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 1360, height: 860 }, reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  const aiRequests: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(error.message));
  type Route = { request(): { url(): string; method(): string }; abort(): Promise<void>; continue(): Promise<void> };
  await page.route("**/*", (route: Route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    const generation = /^\/api\/agent\/(stt|lecture)(\/|$)/.test(pathname)
      || (req.method() !== "GET" && /^\/api\/(agent|ai)(\/|$)/.test(pathname));
    if (generation || (origin !== base && req.method() === "POST")) {
      aiRequests.push(`${req.method()} ${pathname}`);
      return route.abort();
    }
    if (origin !== base || /^\/api\/(update|market)(\/|$)/.test(pathname)) return route.abort();
    return route.continue();
  });
  const shot = (name: string) => page.screenshot({ path: join(shots, `${name}.png`), animations: "disabled" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const editor = page.locator('[data-pane] .ProseMirror[contenteditable="true"]');
  const player = editor.locator("audio[src], video[src]");
  const checks = ["Full transcript", "Lecture notes", "Etudim visuals"].map(name => page.getByRole("checkbox", { name, exact: true }));
  async function expectOptions(...values: boolean[]) {
    assert.deepEqual(await Promise.all(checks.map(box => box.isChecked())), values);
    await button(values.some(Boolean) ? "Start transcribing" : "Start recording").waitFor();
  }
  try {
    await page.goto(`${base}/notes?id=${id}`);
    await editor.getByText(initial, { exact: true }).waitFor();
    await button("Recording options").click();
    await expectOptions(true, false, false);
    await shot("01-defaults");
    await checks[0].click();
    await expectOptions(false, false, false);
    // Each optional output alone requires transcription, but neither should force a transcript block.
    await checks[1].click();
    await expectOptions(false, true, false);
    await checks[1].click();
    await checks[2].click();
    await expectOptions(false, false, true);
    await checks[2].click();
    await expectOptions(false, false, false);
    await shot("02-audio-only");
    await page.keyboard.press("Escape");
    await checks[0].waitFor({ state: "hidden" });
    await button("Start recording").click();
    const dock = page.getByRole("group", { name: "Lecture recording" });
    const clock = dock.locator("time");
    await button("Pause recording").waitFor();
    await editor.getByText(initial, { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.insertText(" The pitch rises.");
    const during = `${initial} The pitch rises.`;
    await editor.getByText(during, { exact: true }).waitFor();
    // Use the elapsed clock rather than arbitrary sleeps to give both segments real samples.
    await clock.filter({ hasNotText: /^0:00$/ }).waitFor();
    await shot("03-recording");
    await button("Pause recording").click();
    await button("Resume recording").waitFor();
    const paused = await clock.innerText();
    await shot("04-paused");
    await button("Resume recording").click();
    await button("Pause recording").waitFor();
    await clock.filter({ hasNotText: new RegExp(`^${paused}$`) }).waitFor();
    // Stop with an edit still fresh in the editor, not just an already saved snapshot.
    await editor.getByText(during, { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.insertText(" Then it falls.");
    const expected = `${during} Then it falls.`;
    await button("Stop recording").click();
    await dock.waitFor({ state: "hidden" });
    assert.deepEqual(aiRequests, [], "audio-only recording attempted an AI request");
    await button("Play audio").waitFor();
    await editor.getByText(expected, { exact: true }).waitFor();
    const recording = () => {
      const note = e.notes.get(id);
      assert.ok(note.text.includes(expected), `Saved text: ${note.text}`);
      const videos = note.doc.content?.filter(n => n.type === "noteVideo") ?? [];
      assert.equal(videos.length, 1, "expected exactly one persisted recording");
      const src = videos[0].attrs?.src;
      assert.ok(typeof src === "string" && src.startsWith("/media/files/"), `Expected stored media, got ${src}`);
      return src;
    };
    const src = recording();
    await page.reload();
    await editor.getByText(expected, { exact: true }).waitFor();
    await button("Play audio").waitFor();
    assert.equal(recording(), src);
    assert.equal(new URL(await player.getAttribute("src"), base).pathname, src);
    // Metadata alone can succeed on a broken recording. Decode the actual persisted bytes.
    const decoded = await player.evaluate(async (el: HTMLMediaElement) => {
      const response = await fetch(el.src);
      if (!response.ok) throw new Error(`Media fetch failed: ${response.status}`);
      const bytes = await response.arrayBuffer();
      const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes);
      return { seconds: audio.duration, signal: audio.getChannelData(0).some(sample => Math.abs(sample) > 0.001) };
    });
    assert.ok(decoded.seconds > 1 && decoded.signal, `Missing synthetic audio: ${JSON.stringify(decoded)}`);
    await shot("05-reloaded");
    assert.deepEqual(aiRequests, []);
    assert.deepEqual(errors, []);
    console.log("Lecture recording passed", decoded);
  } catch (error) {
    console.error({ aiRequests, errors });
    await shot("failure").catch((err: Error) => console.error(err.message));
    throw error;
  }
} finally {
  await browser?.close();
  if (server?.listening) await new Promise<void>(done => server!.close(() => done()));
  engine?.close();
  globalThis.fetch = originalFetch;
  rmSync(home, { recursive: true, force: true });
}
