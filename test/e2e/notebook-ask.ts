// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/notebook-ask.ts
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { withLaunch } from "./launch-fixture.ts";

for (const width of [1440, 820, 390, 320]) {
  await withLaunch(async ({ page, base, e }) => {
    const settings = e.settings();
    const agent = { id: "fake", name: "Fixture", command: process.execPath, args: [resolve("test/fixtures/fake-acp-agent.mjs")] };
    e.updateSettings({ onboarding: { ...settings.onboarding, done: true }, ai: { ...settings.ai, assistantEnabled: true, agents: [agent] } });
    e.addAgentProfile({ id: "p-fake", name: "Fixture", brain: { kind: "external", agent: agent.id } });
    e.setDefaultAgentProfile("p-fake");
    const note = e.notes.create({ title: "Notebook round trip" });
    const text = `A draft at ${width}`;
    const url = `${base}notes?id=${note.id}${width < 600 ? "&device=phone" : ""}`;
    const prose = page.locator(".note-prose[contenteditable=true]").first();
    await page.goto(url);
    await prose.click();
    await Promise.all([
      page.waitForResponse((r: { url(): string; request(): { method(): string }; ok(): boolean }) =>
        r.url().endsWith(`/api/notes/${note.id}`) && r.request().method() === "PATCH" && r.ok()),
      page.keyboard.insertText(text),
    ]);
    await page.reload();
    await prose.getByText(text, { exact: true }).waitFor();
    assert.equal((await prose.innerText()).trim(), text);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.argv[2]) await page.screenshot({ path: join(process.argv[2], `note-${width}.png`), animations: "disabled", caret: "hide" });

    if (width === 1440 || width === 390) {
      const phone = width === 390;
      await page.goto(`${base}agents${phone ? "?device=phone" : ""}`);
      const box = page.locator("[data-agent-input][role=textbox]:visible").first();
      if (phone) {
        // The fixture holds this turn open until cancellation: the partial result must render before completion.
        await box.tap();
        await page.keyboard.insertText("wait");
        await page.getByRole("button", { name: "Send", exact: true }).tap();
        const stop = page.getByRole("button", { name: "Stop", exact: true });
        await page.locator("[data-agent-log]:visible").getByText("Working", { exact: true }).waitFor();
        await stop.tap();
        await stop.waitFor({ state: "hidden" });
      }
      await box.click();
      await page.keyboard.insertText("say This is a streamed reply.");
      if (phone) await page.getByRole("button", { name: "Send", exact: true }).tap();
      else await box.press("Enter");
      const reply = page.getByText("This is a streamed reply.", { exact: true }).first();
      await reply.waitFor();
      if (phone) {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        return;
      }
      await box.click();
      await page.keyboard.insertText("Unsent draft");
      assert.equal((await box.textContent()).trim(), "Unsent draft");
      if (process.argv[2]) await page.screenshot({ path: join(process.argv[2], "chat.png"), animations: "disabled", caret: "hide" });
      await page.locator('[data-sidebar-flyout-trigger="notes"]').click();
      await page.getByText("Notebook round trip", { exact: true }).first().click();
      await prose.getByText(text, { exact: true }).waitFor();
    }
  }, width, { realtime: true });
  const chat = width === 1440 ? ", Ask reply and return" : width === 390 ? ", Ask partial reply, stop and resend" : "";
  console.log(`ok: Notebook save and reload at ${width}${chat}`);
}
