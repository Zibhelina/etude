// Edit a daily series through the agenda in a disposable web collection.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { browserPreview } from "./browser-preview.mjs";

const require = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"));
const engine = process.env.BROWSER_ENGINE ?? "chromium";
const launcher = require("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await browserPreview();
async function check(width, height) {
  const touch = width !== 1440;
  const context = await launcher.launchPersistentContext("", {
    executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
    viewport: { width, height },
    isMobile: touch,
    hasTouch: touch,
    locale: "en-US",
    timezoneId: width === 820 ? "Asia/Tokyo" : "America/Sao_Paulo",
    reducedMotion: "reduce",
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:/, (r) => (new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort()));
  const activate = (el) => (touch ? el.tap() : el.click());
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.locator(".cal-dialog");
  const title = dialog.getByPlaceholder(/^Event title/);
  const rows = page.locator(".cal-agenda-row");
  const series = "QA Café 日本語";
  const changed = "QA Changed";
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, width + "-" + name + ".png") });
  };
  const slowSave = async (path, action, fail = false) => {
    await page.evaluate(
      ({ path, fail }) => {
        const send = window.__etudeTransport;
        window.finishSave = null;
        window.__etudeTransport = async (url, init) => {
          if (init?.method === "POST" && String(url) === path) {
            window.__etudeTransport = send;
            await new Promise((resolve) => {
              window.finishSave = resolve;
            });
            if (fail) throw new Error("QA save refused");
          }
          return send(url, init);
        };
      },
      { path, fail }
    );
    await activate(button(action));
    await page.waitForFunction(() => !!window.finishSave);
    await page.keyboard.press("Escape");
    await shot(action.split(" ")[0] + "-pending");
    assert.equal(await dialog.isVisible(), true, "Escape must not close the busy editor");
    assert.ok(await dialog.locator("form").evaluate((el) => el.inert), "Prevent edits during a pending save");
    await page.evaluate(() => window.finishSave());
    if (fail) {
      await dialog.getByRole("alert").filter({ hasText: "QA save refused" }).waitFor();
    } else {
      await dialog.waitFor({ state: "hidden" });
      console.log(engine, width, path, "saved after delayed response");
    }
  };
  const rejectDelete = async (path) => {
    await page.evaluate((path) => {
      const send = window.__etudeTransport;
      window.__etudeTransport = async (url, init) => {
        if (init?.method === "DELETE" && String(url).startsWith(path)) {
          window.__etudeTransport = send;
          throw new Error("QA deletion refused");
        }
        return send(url, init);
      };
    }, path);
  };
  const openRail = async () => {
    const rail = button("Show calendar sidebar");
    await page.locator(".cal-shell").waitFor();
    if (await rail.isVisible()) await activate(rail);
    await button("Add calendar").waitFor();
  };
  const item = (name) => page.getByRole("menuitem", { name, exact: true });
  const manage = async () => {
    await openRail();
    await activate(button("Add calendar"));
    await activate(item("New calendar"));
    await dialog.getByLabel("Name", { exact: true }).fill("QA Classes");
    await slowSave("/api/calendars", "Create");
    const options = (name) => button("Options for " + name);
    const edit = async (name, action) => {
      const trigger = options(name);
      if (!touch) await trigger.hover();
      await activate(trigger);
      await activate(item(action));
    };
    await edit("QA Classes", "Edit calendar");
    const renamed = "QA Calendar 日本語";
    await dialog.getByLabel("Name", { exact: true }).fill(renamed);
    await activate(button("Save"));
    await options(renamed).waitFor();
    await page.reload();
    await openRail();
    await options(renamed).waitFor();
    await shot("calendar-renamed");
    await edit(renamed, "Delete");
    await rejectDelete("/api/calendars/");
    await activate(button("Delete"));
    await page.getByText("QA deletion refused", { exact: true }).first().waitFor();
    await shot("calendar-delete-refused");
    await dialog.getByRole("alert").filter({ hasText: "QA deletion refused" }).waitFor();
    await activate(button("Delete"));
    await dialog.waitFor({ state: "hidden" });
    await options(renamed).waitFor({ state: "hidden" });
    await page.reload();
    await openRail();
    await options("Personal").waitFor();
    assert.equal(await options(renamed).count(), 0);
    console.log(engine, width, "created, renamed, rejected deletion and retried calendar after reload");
    // Reject before creating a subscription. No request goes to the feed.
    await activate(button("Add calendar"));
    await activate(item("Subscribe via URL"));
    const url = "https://example.invalid/qa.ics";
    await dialog.getByLabel("Feed URL").fill(url);
    await dialog.getByLabel("Name (optional)").fill("QA Feed");
    await slowSave("/api/calendars", "Subscribe & sync", true);
    assert.equal(await dialog.getByLabel("Feed URL").inputValue(), url);
    assert.equal(await dialog.getByLabel("Name (optional)").inputValue(), "QA Feed");
    await shot("feed-refused");
    await activate(button("Cancel"));
    await dialog.waitFor({ state: "hidden" });
    console.log(engine, width, "subscription draft retained after rejection");
  };
  try {
    await page.goto(server.origin + "/agenda?view=agenda");
    await activate(button("New event").first());
    await title.fill(series);
    const dates = await page.evaluate(() =>
      Array.from({ length: 8 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i + 1);
        return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
      })
    );
    await activate(page.locator("#cal-ev-allday"));
    await dialog.getByLabel("Start date").fill(dates[0]);
    await dialog.getByLabel("End date").fill(dates[0]);
    await activate(dialog.getByText("Does not repeat", { exact: true }).first());
    await activate(page.getByRole("option", { name: "Daily", exact: true }));
    const moreOptions = dialog.getByRole("button", { name: "More options", exact: true });
    if (await moreOptions.isVisible()) await activate(moreOptions);
    await dialog.getByPlaceholder("Location", { exact: true }).fill("Sala 北");
    await dialog.getByPlaceholder("Notes or agenda…").fill("Etude QA");
    await shot("create");
    await slowSave("/api/calendar/events", "Save");
    const verify = async (expected, name) => {
      const events = await page.evaluate(
        async ([start, end]) => {
          const res = await window.__etudeCore.fetch("/api/calendar/events?start=" + start + "&end=" + end);
          if (!res.ok) throw new Error(await res.text());
          return (await res.json()).events.map((e) => [e.startAt, e.endAt, e.title, e.location, e.description]);
        },
        [dates[0], dates[6]]
      );
      console.log(engine, width, name, events.map((e) => e[0] + " " + e[2]).join(", "));
      assert.deepEqual(
        events,
        expected.map(([i, label]) => [dates[i], dates[i + 1], label, "Sala 北", "Etude QA"])
      );
      await shot(name);
    };
    if (width === 390) {
      await verify(
        Array.from({ length: 6 }, (_, i) => [i, series]),
        "daily"
      );
      const tomorrowNum = String(Number(dates[0].split("-")[2]));
      const selectTomorrow = async () => {
        const todayMonth = await page.evaluate(() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        });
        const nextMonth = dates[0].slice(0, 7) !== todayMonth;
        const weekCell = page.locator(".cal-p-date-cell.is-current-week").filter({ has: page.locator("b", { hasText: new RegExp(`^${tomorrowNum}$`) }) }).first();
        if (!nextMonth && (await weekCell.count()) && (await weekCell.isVisible())) {
          await activate(weekCell);
          return;
        }
        const monthToggle = page.locator(".cal-p-month-toggle");
        if ((await monthToggle.getAttribute("aria-expanded")) !== "true") {
          await activate(monthToggle);
        }
        if (nextMonth) {
          await activate(page.locator(".cal-p-month-step").last());
        }
        const monthCell = page.locator(".cal-p-date-cell:not(.is-outside)").filter({ has: page.locator("b", { hasText: new RegExp(`^${tomorrowNum}$`) }) }).first();
        await activate(monthCell);
      };
      await selectTomorrow();
      await page.getByText(series, { exact: true }).first().waitFor();
      await activate(page.getByText(series, { exact: true }).first());
      await activate(button("Edit"));
      await title.fill(changed);
      await activate(button("Save"));
      await activate(button("This event"));
      await page.getByText(changed, { exact: true }).first().waitFor();
      await verify(
        Array.from({ length: 6 }, (_, i) => [i, i === 0 ? changed : series]),
        "one"
      );
      await page.reload();
      await selectTomorrow();
      await page.getByText(changed, { exact: true }).first().waitFor();
      await activate(page.getByText(changed, { exact: true }).first());
      await activate(button("Delete"));
      await activate(button("All events"));
      await page.getByText(changed, { exact: true }).first().waitFor({ state: "hidden" });
      await verify([], "empty");
      assert.deepEqual(errors, []);
      return;
    }
    await rows.filter({ hasText: series }).nth(5).waitFor();
    await verify(
      Array.from({ length: 6 }, (_, i) => [i, series]),
      "daily"
    );
    await activate(rows.filter({ hasText: series }).nth(1));
    await activate(button("Edit event"));
    await title.fill(changed);
    await activate(button("Save"));
    await activate(button("This event"));
    await rows.filter({ hasText: changed }).first().waitFor();
    await verify(
      Array.from({ length: 6 }, (_, i) => [i, i === 1 ? changed : series]),
      "one"
    );
    await activate(rows.filter({ hasText: series }).nth(2));
    await activate(button("Delete event"));
    await activate(button("This and following"));
    await rows.filter({ hasText: series }).nth(2).waitFor({ state: "hidden" });
    await page.reload();
    await rows.filter({ hasText: changed }).first().waitFor();
    await verify(
      [
        [0, series],
        [1, changed],
        [2, series],
      ],
      "restart"
    );
    await activate(rows.filter({ hasText: series }).first());
    await activate(button("Edit event"));
    const draft = "QA draft before failed delete";
    await title.fill(draft);
    // A rejected mutation must leave the editor open with the draft intact.
    await rejectDelete("/api/calendar/events/");
    await activate(button("Delete"));
    await activate(button("All events"));
    await dialog.getByRole("alert").filter({ hasText: "QA deletion refused" }).waitFor();
    await shot("delete-refused");
    assert.equal(await title.isVisible(), true, "Keep the draft after a rejected delete");
    assert.equal(await title.inputValue(), draft);
    await activate(button("Delete"));
    await activate(button("All events"));
    await rows.first().waitFor({ state: "hidden" });
    await verify([], "empty");
    await manage();
    assert.deepEqual(errors, []);
  } catch (err) {
    console.error(engine, width, page.url(), errors, (await page.locator("body").innerText()).slice(-405));
    await shot("error");
    throw err;
  } finally {
    await context.close();
  }
}
try {
  await check(1440, 900);
  if (engine !== "firefox") {
    await check(390, 844);
    await check(820, 1180);
  }
} finally {
  await server.close();
}
