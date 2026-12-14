// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/first-review.ts
import assert from "node:assert/strict";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, e }) => {
  const text = (label: string) => page.getByText(label, { exact: true }).first();
  const post = new Set<string>();
  page.on('request', (request: any) => {
    if (request.method() === 'POST') post.add(new URL(request.url()).pathname);
  });
  await page.goto(base);
  await page.locator('.cc-inline .live-md').first().waitFor();
  await page.locator('[data-sidebar-more]').click();
  await page.locator('[data-more-action=help]').click();
  await text('Interactive tour').click();
  await text('This adds the Etude Showcase deck to Decks.').waitFor();
  await text('Cancel').click();
  for (const [route, label] of [
    ['notes', 'Write your first note.'], ['stats', 'Your progress starts with one review.'],
    ['agenda', 'Choose a time to plan a study session.'], ['?library=1&archive=1', 'Decks you archive appear here.'],
    ['browse', 'No cards yet'],
  ]) {
    await page.goto(base + route);
    await text(label).waitFor();
  }
  assert.equal(e.onboardingStatus().decks, 0);
  assert.ok(![...post].some((url) => /tutorial|showcase|import/.test(url)));
  await page.goto(base + 'start');
  for (const [field, value] of [['front', 'luna'], ['back', 'moon']]) {
    await page.locator(`.cc-inline [data-field=${field}] [contenteditable=true]`).first().click();
    await page.keyboard.insertText(value);
  }
  await text('Save & study').click();
  await page.locator('#study-main').click();
  await Promise.all([page.waitForResponse((r: any) => r.url().endsWith('/api/study/rate') && r.ok()), page.locator('.st-rb.r3').click()]);
  assert.equal(e.db.get('SELECT COUNT(*) AS n FROM cards')?.n, 1);
  assert.equal(e.db.get('SELECT COUNT(*) AS n FROM reviews')?.n, 1);
  await page.goto(base + 'start');
  await page.getByRole('button', { name: /^My cards · / }).first().waitFor();
  await text('Add cards').waitFor();
  assert.ok(![...post].some((url) => /\/api\/(agent\/warm|ai\/|agent\/chat)/.test(url)));
});
console.log('ok: empty tools leave no content, direct study records one rating');
