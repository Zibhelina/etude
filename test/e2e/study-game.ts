// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/study-game.ts
import assert from "node:assert/strict";
import { loadTypeDir } from "../../src/core/types.ts";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, e }) => {
  const type = loadTypeDir("examples/showcase/types/typing");
  e.saveType({ ...type, fitScreen: true, template: {
    html: '<button id="toggle">Expand</button><input type="search">',
    css: "",
    js: `etude.setReady(false);
      const button = document.getElementById('toggle');
      button.onclick = () => etude.setFullscreen(!etude.screen.fullscreen);
      etude.onScreen(s => { button.textContent = s.fullscreen ? 'Shrink' : 'Expand'; });`,
  } });
  e.upsertItem({ id: "exercise", type: type.id, deck: "Practice", fields: {} });
  await page.addInitScript(() => {
    if (window === top) localStorage.setItem("etude.study.fitScreen", "0");
  });
  for (const device of ["desktop", "phone"]) {
    await page.setViewportSize({ width: device === "phone" ? 390 : 1440, height: 844 });
    await page.goto(`${base}study?deck=Practice&device=${device}`);
    const card = page.frameLocator(".st-frame iframe");
    await card.locator("input").waitFor();
    await page.locator(".st-slot").waitFor({ state: "detached" });
    assert.equal(await page.locator(".st-top").count(), 1);
    const frame = page.locator(".st-frame iframe");
    const width = (await frame.boundingBox()).width;
    assert.ok(width > (device === "phone" ? 340 : 1000));
    assert.equal(await frame.getAttribute("sandbox"), "allow-scripts");
    await card.getByText("Expand").click();
    await card.getByText("Shrink").waitFor();
    assert.ok(await frame.evaluate((el: Element) => document.fullscreenElement === el));
    await card.getByText("Shrink").click();
    await card.getByText("Expand").waitFor();
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
    assert.equal((await frame.boundingBox()).width, width);
  }
});
