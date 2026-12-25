// Exercise the sidebar and phone drawer on each screen. Stay in one disposable
// profile per width so that returning to the source exercises real history.
import assert from "node:assert/strict";
import { join } from "node:path";
import { routes, routeText } from "../e2e/browser-destinations.mjs";
import { inventory } from "./inventory.mjs";
import { runProfiles } from "./profiles.mjs";

const args = process.argv.slice(2);
const targets = args.length ? [...new Set(args)] : Object.keys(routes);
for (const name of targets) assert.ok(Object.hasOwn(routes, name), name);
const destinations = new Map([
  ["Home", "start"], ["Today", "start"], ["Decks", "?library=1"], ["Courses", "courses"], ["Notes", "notes"], ["Notebook", "notes"],
  ["Agenda", "agenda"], ["Games", "games"], ["Etudex", "agents"], ["Market", "market"], ["More", "more"], ["Settings", "settings"],
]);

await runProfiles("navigation", async ({ width, phone, touch, page, site, record, errors, out }) => {
  const shell = page.locator(phone ? "nav[data-phone-drawer]" : "[data-shell-sidebar]");
  const button = (name) => shell.getByRole("button", { name, exact: true });
  const activate = (el) => touch ? el.tap() : el.click();
  const ready = (name) => page.getByText(routeText(name, phone), { exact: true }).first().waitFor();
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
    if (phone && ["study", "watch"].includes(route)) {
      assert.equal(await page.locator("[data-phone-menu-button]:visible").count(), 0);
      record({ route, absent: true });
      continue;
    }
    if (phone) {
      const start = page.url();
      const drawerNavs = ["home", "flashcards", "notebook", "agenda", "agent", "market"];
      const navToRoute = { home: "start", flashcards: "?library=1", notebook: "notes", agenda: "calendar", agent: "ask", market: "market" };
      let passed = 0;
      for (const id of drawerNavs) {
        try {
          await ready(route);
          const menuBtn = page.locator("[data-phone-menu-button]:visible").first();
          await menuBtn.waitFor();
          await activate(menuBtn);
          await shell.waitFor();
          const row = shell.locator(`[data-drawer-nav="${id}"]`);
          await row.waitFor();
          await activate(row);
          const target = navToRoute[id];
          const path = new URL("/" + target, site.origin).pathname;
          await page.waitForURL((url) => url.origin === site.origin && url.pathname === path);
          await ready(target);
          assert.deepEqual(errors, []);
          record({ route, action: id, outcome: path, passed: true });
          passed++;
        } catch (error) {
          record({ route, action: id, passed: false, reason: error.message.slice(0, 500), errors });
          await page.screenshot({ path: join(out, width + "-" + route.replace(/[^a-z]+/g, "-") + "-" + id + ".png") });
          errors.length = 0;
          process.exitCode = 1;
          await open(route);
          continue;
        }
        if (id === drawerNavs.at(-1) || page.url() === start) continue;
        await page.goBack({ timeout: 2500 }).catch(() => {});
        if (page.url() !== start) await open(route);
      }
      console.log(width, route, passed + "/" + drawerNavs.length, "verified");
      continue;
    }
    await shell.waitFor();
    const start = page.url();
    const items = await page.locator("body").evaluate(inventory);
    const indices = await shell.locator("[data-qa-control]").evaluateAll((els) => els.map((el) => Number(el.dataset.qaControl)));
    const actions = indices.map((i) => items[i]).filter((item) => !item.excluded);
    record({ route, items, actions });
    assert.equal(actions.length, phone ? 4 : 10, route + " shell");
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
