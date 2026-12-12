// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/i18n-onboarding.ts
import assert from "node:assert/strict";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, expected }) => {
  await page.goto(`${base}start?lang=en-XA`);
  await page.locator(".cc-inline [data-field=front] [contenteditable=true]").first().waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("etude:onboarding")));
  assert.equal(await page.locator("[data-ob-col], [data-ob-foot]").count(), 0);
  for (const key of ["home.entry.first", "home.entry.intro", "home.entry.write", "home.entry.free", "compose.study"]) {
    const label = await expected(key);
    assert.match(label, /^\[/, key);
    await page.getByText(label, { exact: true }).first().waitFor();
  }
});
console.log("ok: localized first-card entry without setup");
