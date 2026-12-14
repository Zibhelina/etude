// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/direct-entry.ts
import assert from "node:assert/strict";
import { join } from "node:path";
import { withLaunch } from "./launch-fixture.ts";

for (const width of [390, 820, 1440]) {
  await withLaunch(async ({ page, base, e }) => {
    const phone = width === 390;
    const front = page.locator('.cc-inline [data-field=front] [contenteditable=true]').first();
    const more = page.locator(phone ? '[data-dock-tab=more]' : '[data-sidebar-more]');
    const paths = page.locator('.home-entry-paths button');
    await page.goto(base);
    await front.waitFor();
    await more.waitFor();
    assert.equal(page.url(), `${base}start`);
    assert.equal(await page.locator('[data-ob-col], [data-agent-launcher], [data-ai-consent]').count(), 0);
    assert.equal(await paths.count(), 3);
    assert.equal(await front.evaluate((el: HTMLElement) => el.contains(document.activeElement)), false);
    await page.evaluate(() => document.fonts.ready);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `home-${width}.png`) });
    if (phone) {
      const dock = page.locator('[data-phone-dock]');
      assert.deepEqual(await dock.locator('[data-dock-tab]').allTextContents(), ['Home', 'Decks', 'Notes', 'More']);
      const last = await paths.last().boundingBox();
      assert.ok(last.y + last.height <= (await dock.boundingBox()).y);
    } else {
      await more.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menu').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-sidebar-more'));
      await more.evaluate((el: HTMLElement) => el.blur());
      await page.keyboard.press('r');
      await page.waitForFunction(() => document.activeElement?.closest('[data-field=front]'));
    }
    await front.click();
    await page.keyboard.insertText('draft');
    await page.keyboard.press('n');
    if (phone) await page.locator('[data-phone-dock]').waitFor({ state: 'hidden' });
    const picker = page.waitForEvent('filechooser');
    await page.locator('.home-entry-import').click();
    await (await picker).setFiles({ name: 'example.apkg', mimeType: 'application/octet-stream', buffer: Buffer.from('fixture') });
    await page.getByText('example.apkg').waitFor();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('.home-entry-sync').click();
    await page.locator('[data-account-signin] input[type=email]').waitFor();
    await page.goBack();
    await front.waitFor();
    assert.match(await front.innerText(), /draftn/);
    assert.equal(e.onboardingStatus().decks, 0);
    assert.equal(e.settings().ai.assistantEnabled, false);
    await page.locator('.cc-inline [data-field=back] [contenteditable=true]').first().click();
    await page.keyboard.insertText('answer');
    await page.getByRole('button', { name: 'Add & next', exact: true }).click();
    await page.locator('.cc-dialog').waitFor();
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await page.locator('.cc-receipt').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('button', { name: /^My cards · / }).first().waitFor();
    assert.ok(await page.locator('.cc-receipt').isVisible());
  }, width);
  console.log(`ok: direct entry and preserved draft at ${width}`);
}

await withLaunch(async ({ page, base, e }) => {
  e.ensureDeck('Reading');
  const state = {
    'etude.workspace.home': '/agenda', 'etude.sidebar.hidden': '["/market"]',
    'etude.sidebar.layout': JSON.stringify([{type:'label', id:'topic', text:'Library'}, {type:'route', route:'/agenda'}, {type:'spacer', id:'gap'}]),
  };
  await page.addInitScript((prefs: Record<string, string>) => {
    if (window !== window.top || sessionStorage.getItem('initialized')) return;
    for (const [key, value] of Object.entries(prefs)) localStorage.setItem(key, value);
    sessionStorage.setItem('initialized', '1');
  }, state);
  await page.goto(base);
  await page.waitForURL(`${base}agenda`);
  await page.locator('[data-nav-route="/agenda"]').waitFor();
  assert.deepEqual(await page.evaluate((keys: string[]) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])), Object.keys(state)), state);
  assert.equal(await page.locator('[data-nav-route="/market"]').count(), 0);
  for (const path of ['?library=1', '#anchor', 'settings#sync', 'start']) {
    await page.goto(base + path);
    await page.locator('main').waitFor();
    assert.equal(page.url(), base + path);
  }
  await page.getByText('Add a card to Reading').waitFor();
});
console.log('ok: upgrade preserves navigation and explicit URLs');

await withLaunch(async ({ page, base, e }) => {
  // An existing collection has no pending defaults and no compact sidebar preference.
  e.db.claimNavigationDefaults();
  await page.goto(base + '?library=1');
  const dock = page.locator('[data-phone-dock]');
  await dock.waitFor();
  assert.deepEqual(await dock.locator('[data-dock-tab]').allTextContents(), ['Home', 'Decks', 'Notes', 'More']);
  await dock.locator('[data-dock-tab=notes]').click();
  await page.waitForURL(/\/notes(?:\?|$)/);
  await dock.locator('[data-dock-tab=notes][aria-current=page]').waitFor();
  await dock.locator('[data-dock-tab=more]').click();
  await page.locator('[data-more-action=settings]').waitFor();
  for (const action of ['/agenda', '/market', '/agents']) {
    assert.ok(await page.locator(`[data-more-action="${action}"]`).isVisible());
  }
  assert.equal(await page.locator('[data-more-action=customize]').count(), 0);
  await page.locator('[data-more-action=settings]').click();
  await page.locator('[data-settings-mode=phone] input[type=search]').fill('Customize navigation');
  assert.equal(await page.getByText('Customize navigation', { exact: true }).count(), 0);
  await page.goto(base + 'settings#appearance');
  await page.locator('[data-settings-mode=phone] [data-group=appearance]').waitFor();
  assert.equal(await page.locator('#compact-navigation, #show-all-tools').count(), 0);
}, 390);
console.log('ok: existing phone installs reach Notes independently of desktop navigation');
