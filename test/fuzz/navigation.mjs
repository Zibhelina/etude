// Exercise the sidebar and phone dock on each screen. Stay in one disposable
// profile per width so that returning to the source exercises real history.
import assert from "node:assert/strict";
import { join } from "node:path";
import { routes } from "../e2e/browser-destinations.mjs";
import { inventory } from "./inventory.mjs";
import { runProfiles } from "./profiles.mjs";

const args = process.argv.slice(2);
const targets = args.length ? [...new Set(args)] : Object.keys(routes);
for (const name of targets) assert.ok(Object.hasOwn(routes, name), name);
const destinations = new Map([
  ["Home", "start"], ["Decks", "?library=1"], ["Notes", "notes"],
  ["Agenda", "agenda"], ["Market", "market"], ["More", "more"], ["Settings", "settings"],
]);

await runProfiles("navigation", async ({ width, phone, touch, page, site, record, errors, out }) => {
  const shell = page.locator(phone ? "[data-phone-dock]" : "[data-shell-sidebar]");
  const button = (name) => shell.getByRole("button", { name, exact: true });
  const activate = (el) => touch ? el.tap() : el.click();
  const ready = (name) => page.getByText(routes[name], { exact: true }).first().waitFor();
  const open = async (route) => {
    await page.goto(site.origin + "/" + route);
    await ready(route);
    if (!phone) await page.locator("[data-shell-sidebar][data-compact-nav]").waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  const check = async (label) => {
    if (label === "More" && !phone) {
      await page.getByRole("menuitem", { name: "Etudex", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("menu").waitFor({ state: "hidden" });
      return "open and dismiss More";
    }
    if (label === "Inbox" && !phone) {
      await page.locator("[data-notification-center]").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("[data-notification-center]").waitFor({ state: "hidden" });
      return "open and dismiss Inbox";
    }
    const target = destinations.get(label);
    assert.ok(target, label);
    const path = new URL("/" + target, site.origin).pathname;
    await page.waitForURL((url) => url.origin === site.origin && url.pathname === path);
    await ready(target);
    return path;
  };
  for (const route of targets) {
    await open(route);
    if (phone && ["study", "watch", "agents", "etudex", "ask"].includes(route)) {
      assert.equal(await shell.isVisible() && !await shell.evaluate((el) => !!el.closest("[inert]")), false);
      record({ route, absent: true });
      continue;
    }
    await shell.waitFor();
    const start = page.url();
    const items = await page.locator("body").evaluate(inventory);
    const indices = await shell.locator("[data-qa-control]").evaluateAll((els) => els.map((el) => Number(el.dataset.qaControl)));
    const actions = indices.map((i) => items[i]).filter((item) => !item.excluded);
    record({ route, items, actions });
    assert.equal(actions.length, phone ? 4 : 8, route + " shell");
    let passed = 0;
    for (const action of actions) {
      try {
        await ready(route);
        await activate(button(action.label));
        const outcome = await check(action.label);
        assert.deepEqual(errors, []);
        record({ route, action, outcome, passed: true });
        passed++;
      } catch (error) {
        record({ route, action, passed: false, reason: error.message.slice(0, 500), errors });
        await page.screenshot({ path: join(out, width + "-" + route.replace(/[^a-z]+/g, "-") + "-" + actions.indexOf(action) + ".png") });
        errors.length = 0;
        process.exitCode = 1;
        await open(route);
        continue;
      }
      if (action === actions.at(-1) || page.url() === start) continue;
      await page.goBack({ timeout: 2500 }).catch(() => {});
      if (page.url() !== start) await open(route);
    }
    console.log(width, route, passed + "/" + actions.length, "verified");
  }
});
