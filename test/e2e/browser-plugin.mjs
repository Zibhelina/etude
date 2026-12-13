// Exercise the bundled plugin through its own tabs and navigation bridge.
import assert from "node:assert/strict";
import { join } from "node:path";

export async function checkFrameSize(page, selector) {
  const frame = await page.locator(selector).boundingBox();
  const nav = page.locator("[data-phone-dock]");
  const dock = await nav.isVisible() ? await nav.boundingBox() : null;
  if (dock) assert.equal(await nav.evaluate((el) => getComputedStyle(el, "::before").content), "none");
  const bottom = dock?.y ?? page.viewportSize().height;
  assert.ok(frame && frame.height > bottom * 0.75, selector + " uses the available height");
  assert.ok(frame.y + frame.height <= bottom + 1, selector + " ends above the navigation bar");
}

export async function checkPlugin(page, base, touch, out, offline = false) {
  const activate = (el) => touch ? el.tap() : el.click();
  const res = await page.goto(base + "plugin/interface-studio/studio");
  if (offline) assert.ok(res?.fromServiceWorker());
  const studio = page.frameLocator('[data-plugin-screen="interface-studio:studio"] iframe');
  for (const name of ["Layout", "Colors", "CSS", "Export", "Presets"]) {
    await activate(studio.getByRole("tab", { name, exact: true }));
    await studio.getByRole("tab", { name, selected: true, exact: true }).waitFor();
  }
  await checkFrameSize(page, "[data-plugin-screen] iframe");
  if (out) await page.screenshot({ path: join(out, page.viewportSize().width + "-studio.png") });
  await activate(studio.locator("#open-dash"));
  const dashboard = page.frameLocator('[data-plugin-screen="interface-studio:dashboard"] iframe');
  const browse = dashboard.getByRole("button", { name: "Browse", exact: true });
  await browse.waitFor();
  await checkFrameSize(page, "[data-plugin-screen] iframe");
  if (out) await page.screenshot({ path: join(out, page.viewportSize().width + "-dashboard.png") });
  await activate(browse);
  await page.waitForURL(base + "browse");
  await page.getByText("No cards yet", { exact: true }).first().waitFor();
  console.log(page.viewportSize().width, "Interface Studio, Dashboard and Browse passed");
}

// The bundled timer registers commands during startup, including after a settings change.
export async function checkTimerSettings(page, base) {
  await page.goto(base + "settings#plugins");
  const timer = page.getByText("Pomodoro", { exact: true }).first();
  await timer.locator("xpath=../../..").getByRole("button", { name: "Install", exact: true }).click();
  const commands = page.getByRole("switch", { name: "ui.commands for Pomodoro" });
  await commands.click();
  await page.getByRole("switch", { name: "ui.commands for Pomodoro", checked: false }).waitFor();
  await page.reload();
  await page.getByRole("switch", { name: "ui.commands for Pomodoro", checked: false }).waitFor();
  await page.getByRole("switch", { name: "Enable Pomodoro", checked: true }).waitFor();
  await page.waitForTimeout(450);
  assert.equal(await page.getByText(/^Paused: asks for new permissions/).count(), 0);
  await commands.click();
  await page.getByRole("switch", { name: "ui.commands for Pomodoro", checked: true }).waitFor();
  console.log(page.viewportSize().width, "Pomodoro command preference persisted and restored");
}
