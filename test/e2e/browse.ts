// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/browse.ts
import assert from "node:assert/strict";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, e }) => {
  for (let i = 0; i < 150; i++) {
    e.createItem({ id: `card-${i}`, deck: "Words", type: "basic", fields: { front: `What does word ${i} mean?`, back: "Answer" } });
  }
  await page.goto(base + "study?deck=Words");
  await page.getByRole("button", { name: "Edit card", exact: true }).click();
  await page.locator(".browse-resize").waitFor();
  const table = page.locator(".browse-tw table");
  const checkWidth = async () => {
    const entry = await table.locator(".browse-entry").first().boundingBox();
    const list = await table.boundingBox();
    const box = await table.locator(".browse-tr .browse-box-col").first().boundingBox();
    const available = list.width - (box?.width ?? 0);
    assert.ok(Math.abs(entry.width - available) < 1, `Card width ${entry.width} vs available width ${available}`);
  };
  await table.locator("tbody > tr[aria-hidden]:last-child").waitFor();
  await checkWidth();
  await page.locator(".browse-tw").evaluate((el: HTMLElement) => { el.scrollTop = el.scrollHeight / 2; });
  await table.locator("tbody > tr[aria-hidden]:first-child").waitFor();
  await checkWidth();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await table.locator(".browse-tr .browse-box-col").first().waitFor();
  await checkWidth();
}, 1160);
