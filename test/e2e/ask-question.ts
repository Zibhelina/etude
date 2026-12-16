// Answer and skip agent questions, including shortcuts scoped to the active chat. Run after npm run build.
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "../../src/server/app.ts";
import { attachRealtimeWs } from "../../src/server/realtime.ts";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const root = resolve(import.meta.dirname, "../..");
await using cleanup = new AsyncDisposableStack();
const scratch = mkdtempSync(join(tmpdir(), "ask-question-"));
cleanup.defer(() => rmSync(scratch, { recursive: true, force: true }));
const shots = process.env.SHOTS ?? mkdtempSync(join(tmpdir(), "ask-question-shots-"));
if (!process.env.SHOTS) cleanup.defer(() => rmSync(shots, { recursive: true, force: true }));
mkdirSync(shots, { recursive: true });
const e = await Etude.open(join(scratch, "etude.db"), { home: scratch });
cleanup.defer(() => e.close());
e.updateSettings({
  theme: "system",
  ai: { ...e.settings().ai, assistantEnabled: true, agents: [{ id: "fake", name: "Test agent", command: process.execPath, args: [join(root, "test/fixtures/fake-acp-agent.mjs")] }] },
  onboarding: { ...e.settings().onboarding, done: true },
});
e.addAgentProfile({ id: "p-fake", name: "Test agent", brain: { kind: "external", agent: "fake" } });
e.setDefaultAgentProfile("p-fake");
const server = serve({ fetch: createApp(e, { webDist: join(root, "web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
if (!server.listening) await once(server, "listening");
cleanup.use(server);
cleanup.defer(attachRealtimeWs(server, e));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
cleanup.defer(() => browser.close());

for (const colorScheme of ["dark", "light"] as const) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, locale: "en-US" });
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));
  await page.route("**/api/update**", (route: { fulfill(opts: { json: object }): Promise<void> }) => route.fulfill({ json: {} }));
  const answered = (choice: string) => page.getByText(new RegExp(`elicited:.*${choice}`));

  // Etudex: the chat is the page.
  await page.goto(base + "/agents");
  let box = page.locator("[data-agent-input][aria-label=Message]").last();
  let card = page.locator("[data-agent-question]").last();
  const ask = async (message = "elicit") => {
    await box.fill(message);
    await box.press("Enter");
    await card.waitFor();
  };

  // The first message opens a new chat and focus lands on the page, which this chat owns.
  await ask();
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("dark")), colorScheme === "dark");
  await page.keyboard.press("1");
  await answered("basic \\(Recommended\\)").waitFor();
  await card.waitFor({ state: "detached" });

  // Sent from an empty composer, the card takes focus and a number answers it.
  await ask();
  assert.equal(await card.evaluate((el: HTMLElement) => el.contains(document.activeElement)), true, "card takes focus from the empty composer");
  await page.screenshot({ path: join(shots, `etudex-pending-${colorScheme}.png`) });

  // Digits typed in the composer stay there.
  await box.fill("draft ");
  await box.focus();
  await page.keyboard.press("2");
  assert.equal(await card.count(), 1, "digits typed in the composer don't answer");
  await box.fill("");

  // Focus on the app outside the chat keeps its own keys.
  const outside = page.locator("a[href], button").evaluateAll((els: HTMLElement[]) => {
    const el = els.find((x) => !x.closest("[data-agent-tab], [data-minimi-chat]") && x.checkVisibility());
    el?.setAttribute("data-test-outside", "");
    return !!el;
  });
  assert.ok(await outside, "an app control outside the chat");
  await page.locator("[data-test-outside]").focus();
  await page.keyboard.press("2");
  await page.waitForTimeout(300);
  assert.equal(await card.count(), 1, "question still pending after a key outside the chat");

  await card.focus();
  await page.keyboard.press("2");
  await answered("cloze").waitFor();
  await card.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), true, "focus goes back to the composer once answered");
  await page.screenshot({ path: join(shots, `etudex-answered-${colorScheme}.png`) });

  // Free text replaces the preset choice, and typing a digit does not trigger a shortcut.
  await ask();
  const submit = card.locator("[data-question-submit]");
  const other = card.getByRole("textbox");
  await card.locator("[data-question-other]").click();
  assert.ok(await submit.isDisabled());
  await other.fill("Style ");
  await other.press("2");
  await other.press("Enter");
  await page.getByText('elicited:{"action":"accept","content":{"question_0_custom":"Style 2"}}').waitFor();

  // Back and Next preserve both selected topics and free text. Pace is required.
  await ask("elicit-multi");
  await card.locator("[data-question-option=verbs]").click();
  await card.locator("[data-question-option=idioms]").click();
  await card.locator("[data-question-other]").click();
  await other.fill("pronunciation");
  await other.press("Enter");
  assert.ok(await submit.isDisabled());
  await card.locator("[data-question-option=steady]").click();
  await card.getByRole("button", { name: "Back" }).click();
  assert.equal(await card.locator("[data-question-option][aria-pressed=true]").count(), 2);
  assert.equal(await other.inputValue(), "pronunciation");
  await page.screenshot({ path: join(shots, `etudex-multi-${colorScheme}.png`) });
  await card.getByRole("button", { name: "Next" }).click();
  await submit.click();
  const content = { topics: ["verbs", "idioms"], topics_other: "pronunciation", pace: "steady" };
  const reply = await page.getByText(/^elicited-multi:/).innerText();
  assert.deepEqual(JSON.parse(reply.slice("elicited-multi:".length)), { action: "accept", content });

  await ask();
  await card.locator("[data-question-skip]").click();
  await page.getByText('elicited:{"action":"decline"}').waitFor();
  await card.waitFor({ state: "detached" });

  // Side panel beside another page: with nothing focused the page keeps its keys.
  await page.evaluate(() => localStorage.setItem("etude.agent.open", "1"));
  await page.goto(base + "/notes");
  const panel = page.locator("[data-agent-panel]");
  await panel.waitFor();
  box = panel.locator("[data-agent-input][aria-label=Message]").last();
  card = panel.locator("[data-agent-question]").last();
  await ask();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("1");
  await page.waitForTimeout(300);
  assert.equal(await card.count(), 1, "side panel question ignores keys while nothing in it is focused");
  await page.screenshot({ path: join(shots, `panel-pending-${colorScheme}.png`) });
  await card.click({ position: { x: 8, y: 8 } });
  await page.keyboard.press("1");
  await panel.getByText(/elicited:.*basic/).waitFor();
  assert.deepEqual(errors, []);
  await page.close();
}
console.log(`ask-question ok · ${shots}`);
