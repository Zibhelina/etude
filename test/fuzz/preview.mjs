import assert from "node:assert/strict";
import { join } from "node:path";
import { populate } from "./collection.mjs";
import { runProfiles } from "./profiles.mjs";
import { delayWrite } from "../e2e/pending-write.mjs";

// Aim once while the preview is loading, then tap that same point when it arrives.
await runProfiles("preview", async ({ page, site, record, out, width, touch }) => {
  page.setDefaultTimeout(14000);
  const { browse } = await populate(page, site.origin);
  await page.goto(site.origin + "/" + browse);
  const row = page.locator('[data-item-row][data-id="qa-card-0"]');
  await row.waitFor();
  if (width === 390) {
    await (touch ? row.tap() : row.click());
    await page.locator(".pdr-fc-shell:visible").waitFor();
    record({ phone: true, opened: true });
    console.log(width, "phone card inspector opened");
    return;
  }
  const preview = await delayWrite(page, "POST", "/api/items/qa-card-0/preview");
  await (touch ? row.tap() : row.click());
  await preview.waiting();
  const inspector = page.locator("#browse-inspector:visible");
  const target = inspector.locator('.bu-foot button, .item-inspector [role="tab"][name="Memory"]').first();
  await target.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(420);
  const before = await target.boundingBox();
  assert.ok(before);
  const x = before.x + before.width / 2,
    y = before.y + before.height / 2;
  const shot = (name) => page.screenshot({ path: join(out, width + "-" + name + ".png") });
  await shot("waiting");
  await preview.release();
  await inspector
    .frameLocator("iframe:visible")
    .first()
    .getByText(/0 \+ 3 = \?/)
    .first()
    .waitFor();
  await page.waitForTimeout(420);
  const after = await target.boundingBox();
  assert.ok(after);
  await shot("loaded");
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.waitForTimeout(360);
  const selected = (await target.getAttribute("aria-pressed")) === "true" || (await target.getAttribute("aria-selected")) === "true";
  record({ before, after, selected });
  await shot("clicked");
  console.log(width, "Inspector action", Math.round(before.y), Math.round(after.y), "activated", selected);
  assert.ok(selected, "The preview moved the inspector action away from the initial tap target");
});
