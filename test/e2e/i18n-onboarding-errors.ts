// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/i18n-onboarding-errors.ts
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, expected }) => {
  await page.goto(`${base}start?lang=en-XA`);
  await page.locator(".cc-inline [data-field=front] [contenteditable=true]").first().waitFor();
  await page.getByText(await expected("home.entry.sync"), { exact: false }).first().click();
  const form = page.locator("[data-account-signin]");
  await form.locator('input[type="email"]').fill("nobody@example.invalid");
  await page.route("**/api/account/signin", (r: any) => r.fulfill({ status: 401, json: { error: { message: "Session expired.", code: "unauthorized" } } }));
  await form.locator('[type="submit"]').click();
  await page.getByText(await expected("error.unauthorized"), { exact: false }).first().waitFor();
});
console.log("ok: localized sign-in error from Home");
