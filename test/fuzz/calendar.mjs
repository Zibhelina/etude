// Check the rendered dates, including days spilling into adjacent months.
import assert from "node:assert/strict";
import { join } from "node:path";
import { inventory } from "./inventory.mjs";
import { runProfiles } from "./profiles.mjs";

await runProfiles("date-controls", async ({ page, width, touch, record, site, errors, out }) => {
  const press = (target) => touch ? target.tap() : target.click();
  const tab = (label) => page.getByRole("tab", { name: label, exact: true });
  const rail = page.locator(".cal-rail");
  const today = page.locator(".cal-nav-today");
  const dateButton = (day) => rail.locator('.cal-mini-day[data-day="' + day + '"]');
  const columns = page.locator(".cal-day-col[data-day]");
  const dates = () => columns.evaluateAll((els) => els.map((el) => el.dataset.day));
  const waitDate = async (day) => {
    await page.locator('.cal-day-col[data-day="' + day + '"]').waitFor();
    if (await rail.getAttribute("data-open") === "true") {
      await rail.locator('.cal-mini-day[data-day="' + day + '"][aria-pressed=true]').waitFor();
    }
  };
  for (const route of ["agenda", "calendar"]) {
    await page.goto(site.origin + "/" + route);
    if (width === 390) {
      await page.getByText("Dial", { exact: true }).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await press(page.getByRole("button", { name: "New event", exact: true }).first());
      const dialog = page.locator(".cal-dialog");
      await dialog.waitFor();
      if (route === "agenda") {
        await dialog.getByPlaceholder(/^Event title/).fill("Phone agenda event");
        const todayKey = await page.evaluate(() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        });
        await dialog.getByLabel("Start date").fill(todayKey);
        await dialog.getByLabel("Start time").fill("09:00");
        await dialog.getByLabel("End date").fill(todayKey);
        await dialog.getByLabel("End time").fill("10:00");
        await press(dialog.getByRole("button", { name: "Save", exact: true }));
        await dialog.waitFor({ state: "hidden" });
        await page.reload();
        await page.getByText("Phone agenda event", { exact: true }).first().waitFor();
      } else {
        await press(dialog.getByRole("button", { name: "Cancel", exact: true }));
        await dialog.waitFor({ state: "hidden" });
      }
      assert.deepEqual(errors, []);
      console.log(width, route, "phone agenda controls and event save verified");
      continue;
    }
    await columns.first().waitFor();
    if (width !== 390) await page.locator("[data-shell-sidebar][data-compact-nav]").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const view = await page.locator(".cal-view-tab[aria-selected=true]").getAttribute("aria-label");
    const initial = await dates();
    const items = await page.locator("body").evaluate(inventory);
    record({ route, items, view, initial });
    let count = 0;
    const snap = (label) => page.screenshot({ path: join(out, width + "-" + route + "-" + label + ".png") });
    const verify = async (control, check) => {
      // The picker and day headers can remount after a month or view change.
      const [kind, label] = await control.evaluate((el) => [
        el.getAttribute("role") || el.tagName, el.getAttribute("aria-label") || el.title || el.innerText.trim(),
      ]);
      const matches = items.filter((item) => !item.excluded && item.kind === kind && item.label === label);
      assert.equal(matches.length, 1, label);
      const action = matches[0];
      try {
        await press(control);
        const outcome = await check();
        assert.deepEqual(errors, []);
        record({ route, action, outcome, passed: true });
        count++;
      } catch (e) {
        await snap("failure");
        record({ route, action, passed: false, reason: e.message.slice(0, 500), errors });
        throw e;
      }
    };
    const railDays = await rail.locator(".cal-mini-day[data-qa-control]").evaluateAll((els) =>
      els.map((el) => ({ day: el.dataset.day, outside: el.dataset.outside === "true" })));
    for (const { day, outside } of railDays) {
      const target = dateButton(day);
      await verify(target, async () => {
        await waitDate(day);
        return day;
      });
      if (outside) await press(today);
    }
    const reset = async () => {
      await press(tab(view));
      await press(today);
      await page.waitForFunction((expected) => JSON.stringify(Array.from(document.querySelectorAll(".cal-day-col[data-day]"),
        (el) => el.dataset.day)) === JSON.stringify(expected), initial);
    };
    await reset();
    await snap("week");
    for (const day of initial) {
      const target = page.locator('.cal-day-num[title="Open ' + day + '"]');
      await verify(target, async () => {
        await waitDate(day);
        assert.deepEqual(await dates(), [day]);
        return day;
      });
      await reset();
    }
    const shift = async (button, direction) => {
      const previous = (await dates())[0];
      await verify(page.getByRole("button", { name: button, exact: true }), async () => {
        await page.waitForFunction((old) => {
          const day = document.querySelector(".cal-day-col[data-day]")?.dataset.day;
          return day && day !== old;
        }, previous);
        const first = (await dates())[0];
        assert.ok(direction > 0 ? first > previous : first < previous);
        return first;
      });
    };
    await shift("Previous period", -1);
    await verify(today, async () => {
      await page.locator('.cal-day-col[data-day="' + initial[0] + '"]').waitFor();
      assert.deepEqual(await dates(), initial);
      return initial[0];
    });
    await shift("Next period", 1);
    await reset();
    for (const [label, selector] of [["Day", ".cal-day-col"], ["Week", ".cal-day-col"], ["Month", ".cal-month-wrap, .cal-month-compact"], ["Year", ".cal-year-grid"], ["Agenda", ".cal-agenda-scroll"]]) {
      await verify(tab(label), async () => {
        await page.getByRole("tab", { name: label, exact: true, selected: true }).waitFor();
        await page.locator(selector).first().waitFor();
        if (label === "Day") assert.equal((await dates()).length, 1);
        if (label === "Week") assert.ok((await dates()).length > 1);
        return label;
      });
    }
    await reset();
    console.log(width, route, count, "calendar controls verified");
  }

  const shot = (name) => page.screenshot({ path: join(out, width + "-" + name + ".png") });
  const dialog = page.locator(".cal-dialog");
  if (width === 390) return;
  if (width === 1440) {
    const toggle = page.locator(".cal-weekends-btn");
    await press(toggle);
    const saturday = rail.locator('.cal-mini-day[aria-label^="Saturday"]').nth(1);
    const target = await saturday.getAttribute("data-day");
    await press(saturday);
    await shot("weekend");
    await waitDate(target);
    assert.deepEqual(await dates(), [target]);
    await press(tab("Week"));
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal((await dates()).length, 5);
    await press(toggle);
    console.log(width, "hidden Saturday opened in Day view", target, "weekday preference retained");
  }

  const advance = async () => {
    await press(tab("Day"));
    await press(today);
    for (let i = 0; i < 3; i++) await press(page.getByRole("button", { name: "Next period", exact: true }));
    return (await dates())[0];
  };
  const selected = await advance();
  for (const key of ["c", "n", "button"]) {
    if (key === "button") await press(page.locator(".cal-new-btn"));
    else await page.keyboard.press(key);
    await dialog.waitFor();
    const start = await dialog.getByLabel("Start date").inputValue();
    const end = await dialog.getByLabel("End date").inputValue();
    await shot(key);
    assert.equal(start, selected, key);
    assert.equal(end, selected, key);
    if (key === "button") {
      await dialog.getByPlaceholder(/^Event title/).fill("Selected date test");
      await press(dialog.getByRole("button", { name: "Save", exact: true }));
    } else {
      await press(dialog.getByRole("button", { name: "Cancel", exact: true }));
    }
    await dialog.waitFor({ state: "hidden" });
  }
  await page.reload();
  assert.equal(await advance(), selected);
  await page.locator('.cal-day-col[data-day="' + selected + '"]').getByText("Selected date test", { exact: true }).waitFor();
  await shot("saved");
  console.log(width, "button, C and N match selected date, event visible after reload", selected);
});
