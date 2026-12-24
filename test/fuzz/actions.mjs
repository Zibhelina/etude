// Inventory and activate the initial controls on each destination in disposable browser profiles.
// Every attempt starts with a fresh page and collection. No external requests or file uploads.
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { routes, routeText } from "../e2e/browser-destinations.mjs";
import { browserPreview } from "../e2e/browser-preview.mjs";
import { inventory } from "./inventory.mjs";
import { populate } from "./collection.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
if (!["chromium", "webkit", "firefox"].includes(engine)) throw new Error("Unknown BROWSER_ENGINE");
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const selected = process.argv.slice(2);
const labels = process.env.ACTION_LABELS?.split("|");
const plan = process.env.ACTION_PLAN ? JSON.parse(readFileSync(process.env.ACTION_PLAN, "utf8")) : null;
const offset = Number(process.env.ACTION_OFFSET ?? 0);
const limit = Number(process.env.ACTION_LIMIT ?? Number.MAX_SAFE_INTEGER);
if (![offset, limit].every((v) => Number.isSafeInteger(v) && v >= 0)) throw new Error("Use nonnegative action bounds");
const concurrency = Number(process.env.ACTION_CONCURRENCY ?? (engine === "webkit" ? 3 : Math.max(3, Math.min(4, availableParallelism()))));
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error("ACTION_CONCURRENCY must be a positive integer");
let activeSlots = 0;
const slotQueue = [];
async function withSlot(fn) {
  if (activeSlots >= concurrency) {
    await new Promise((resolveSlot) => slotQueue.push(resolveSlot));
  } else {
    activeSlots++;
  }
  try {
    return await fn();
  } finally {
    const next = slotQueue.shift();
    if (next) next();
    else activeSlots--;
  }
}
const targets = selected.length ? [...new Set(selected)] : Object.keys(routes);
const populated = {
  "filled/library": "QA & Notes",
  "filled/deck": "Overview",
  "filled/home": "Study queue",
  "filled/browse": "数学",
  "filled/note": "Café 日本語 Etude",
  "filled/board": "Add column",
  "filled/database": "Link to existing database",
  "filled/type": "Try it",
  "filled/study": "Show answer",
  "filled/embed": "Show answer",
  "filled/watch": "Show an answer",
};
const panels = {
  "agenda/event": ["agenda", "New event", ".cal-dialog"],
  "agenda/calendar": ["agenda", "New calendar", ".cal-dialog"],
  "agenda/subscribe": ["agenda", "Subscribe via URL", ".cal-dialog"],
  "notes/options": ["note", "Page options", "[role=menu]"],
  "kanban/options": ["board", "Board options", "[role=menu]"],
  "kanban/column": ["board", "Column options", ".kb-pop[role=dialog]"],
  "browse/filter": ["browse", "Filter", "[role=menu]"],
  "card/edit": ["browse", "Edit", ".item-inspector"],
  "card/memory": ["browse", "Memory", ".item-inspector"],
  "card/history": ["browse", "History", ".item-inspector"],
  "card/more": ["browse", "More", "[role=menu]"],
  "card/select": ["browse", "Select", ".browse-page"],
  "card/bulk": ["browse", "Select", ".browse-bulk"],
  "card/bulk-menu": ["browse", "Select", "[role=menu]"],
  "card/move": ["browse", "Select", "[role=dialog]"],
  "card/tags": ["browse", "Select", "[role=dialog]"],
  "deck/manage": ["deck", "Manage", "[role=tabpanel]"],
  "deck/cards": ["deck", "Cards", "[role=tabpanel]"],
  "deck/options": ["deck", "Options", "[role=tabpanel]"],
};
for (const name of targets) {
  if (![routes, panels, populated].some((list) => Object.hasOwn(list, name))) throw new Error("Unknown destination " + name);
}
const out = mkdtempSync(join(tmpdir(), "etude-actions-"));
console.log("Evidence", out);
const server = await browserPreview();
const { origin } = server;
let browser;

async function visit(profile, route, action) {
  const options = { ...profile, locale: "en-US", reducedMotion: "reduce", acceptDownloads: false, serviceWorkers: "block" };
  // WebKit private contexts can lack the storage required by the SQLite worker.
  const context = browser ? await browser.newContext(options) : await launcher.launchPersistentContext("", options);
  const errors = [];
  let clicked = false;
  let chooser = false;
  let pressed = false;
  try {
    const page = context.pages()[0] ?? await context.newPage();
    await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    context.on("page", (popup) => void popup.close().catch(() => {}));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("crash", () => errors.push("renderer crash"));
    page.on("filechooser", () => { chooser = true; });
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
    page.on("response", (res) => {
      if (res.status() >= 400 && res.url().startsWith(origin + "/")) errors.push(res.status() + " " + res.url());
    });
    await page.exposeFunction("recordActivation", (type) => {
      if (type === "click") clicked = true;
      if (type === "pointerdown") pressed = true;
    });
    let root = page.locator("body");
    if (populated[route]) {
      const paths = await populate(page, origin);
      const path = route.slice("filled/".length);
      await page.goto(origin + "/" + paths[path]);
      await page.getByText(populated[route], { exact: true }).first().waitFor({ timeout: 20000 });
      if (["study", "watch", "embed"].includes(path)) {
        await page.frameLocator("iframe:visible").first().getByText(/\d \+ 3 = \?/).first().waitFor();
      }
    } else if (panels[route]) {
      const [path, label, panel] = panels[route];
      const paths = path === "agenda" ? { agenda: "agenda?view=agenda" } : await populate(page, origin);
      await page.goto(origin + "/" + paths[path]);
      const activate = (el) => profile.hasTouch ? el.tap({ timeout: 12000 }) : el.click({ timeout: 12000 });
      if (path === "agenda" && label !== "New event") {
        await page.locator(".cal-shell").waitFor();
        const show = page.getByRole("button", { name: "Show calendar sidebar" });
        if (await show.isVisible()) await activate(show);
        await activate(page.getByRole("button", { name: "Add calendar", exact: true }));
        await activate(page.getByRole("menuitem", { name: label, exact: true }));
      } else if (route.startsWith("card/") && label !== "Select") {
        await activate(page.locator('[data-item-row][data-id="qa-card-0"]'));
        const editor = page.locator(".item-inspector");
        await editor.locator("[contenteditable=true]").first().waitFor({ timeout: 8000 });
        await activate(editor.getByRole(label === "More" ? "button" : "tab", { name: label, exact: true }));
        if (label !== "More") await editor.getByRole("tab", { name: label, selected: true }).waitFor();
      } else {
        const trigger = page.getByRole(path === "deck" ? "tab" : "button", { name: label, exact: true }).first();
        await activate(trigger);
        if (label === "Select" && route !== "card/select") {
          await activate(page.locator('[data-item-row][data-id="qa-card-0"]'));
          const bulk = page.locator(".browse-bulk");
          await bulk.waitFor();
          if (route !== "card/bulk") {
            const name = route === "card/move" ? "Move" : route === "card/tags" ? "Tags" : "More actions";
            await activate(bulk.getByRole("button", { name, exact: true }));
          }
        }
      }
      root = page.locator(panel + ":visible").first();
      await root.waitFor({ timeout: 8000 });
      if (path === "deck") await page.getByRole("tab", { name: label, selected: true }).waitFor({ timeout: 5000 });
    } else {
      await page.goto(origin + "/" + route);
      await page.getByText(routeText(route, profile.viewport.width === 390), { exact: true }).first().waitFor({ timeout: 20000 });
    }
    // First launch switches the sidebar to compact mode after the storage worker starts.
    if (profile.viewport.width !== 390) {
      await page.waitForFunction(() => localStorage.getItem("etude.sidebar.compactNavigation") === "compact", null, { timeout: 20000 });
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(280);
    const items = await root.evaluate(inventory);
    if (!items.length) throw new Error("Empty inventory " + route);
    if (!action) {
      if (errors.length) throw new Error(errors.join("\n"));
      return items;
    }
    const idx = items.findIndex((i) => i.key === action.key && !i.excluded);
    if (idx < 0) return { clicked, errors, reason: "control changed" };
    const control = page.locator('[data-qa-control="' + idx + '"]');
    if (route === "settings" && profile.viewport.width === 1440) {
      // Scrolling can replace the large placeholders above the target with real sections.
      await control.scrollIntoViewIfNeeded();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    }
    // Some menus open on pointerdown and consume the following click. Verify the change on the trigger.
    const before = await control.evaluate((el) => {
      for (const type of ["pointerdown", "click"]) {
        window.addEventListener(type, (event) => {
          if (event.isTrusted && event.composedPath().includes(el)) void window.recordActivation(type);
        }, { capture: true, once: true });
      }
      return el.getAttribute("aria-expanded");
    });
    if (profile.hasTouch) await control.tap({ timeout: 2000 });
    else await control.click({ timeout: 2000 });
    await page.waitForTimeout(230);
    if (await page.locator("#root > [role=alert] h1").count()) errors.push("root error boundary");
    const expanded = pressed && before === "false" && await control.evaluateAll((els) => els.some((el) => el.getAttribute("aria-expanded") === "true"));
    // A compact search field can expand on focus and move before WebKit dispatches click.
    const focused = pressed && !clicked && await control.evaluateAll((els) =>
      els.some((el) => el.matches('input[type="search"]:focus')));
    return { clicked, expanded, focused, errors, chooser, after: new URL(page.url()).pathname };
  } catch (error) {
    if (!action) throw error;
    return { clicked, errors, reason: error.message.slice(0, 700) };
  } finally {
    await context.close();
  }
}

async function sweep(width, height) {
  const profile = { viewport: { width, height }, isMobile: width < 1000, hasTouch: width < 1000 };
  const record = (event) => appendFileSync(join(out, width + ".jsonl"), JSON.stringify({ engine, ...event }) + "\n");
  for (const route of targets) {
    const items = await withSlot(() => visit(profile, route));
    const available = items.filter((i) => !i.excluded);
    const pending = plan?.[engine + "-" + width]?.pending;
    if (plan && !Array.isArray(pending)) throw new Error("Missing action plan for " + engine + "-" + width);
    const keys = pending && new Set(pending.filter(([name]) => name === route).map(([, key]) => key));
    const planned = keys ? available.filter((i) => keys.has(i.key)) : available;
    if (keys && keys.size !== planned.length) throw new Error("Inventory changed for " + route + " at " + width);
    const matching = labels ? planned.filter((i) => labels.includes(i.label)) : planned;
    const actions = matching.slice(offset, offset + limit);
    record({ route, items, labels, planned: keys && [...keys], offset, limit: process.env.ACTION_LIMIT ? limit : undefined });
    let passed = 0;
    let failure;
    await Promise.allSettled(actions.map(async (action) => {
      try {
        const result = await withSlot(() => failure ? null : visit(profile, route, action));
        if (!result) return;
        record({ route, action, ...result });
        if ((result.clicked || result.expanded || result.focused) && !result.errors.length && !result.reason) passed++;
        else process.exitCode = 1;
      } catch (error) {
        failure ??= error;
      }
    }));
    if (failure) throw failure;
    console.log(width, route, passed + "/" + actions.length, "activated", available.length, "available", items.length - available.length, "excluded");
  }
}
try {
  if (engine !== "webkit") browser = await launcher.launch(engine === "chromium" ? { executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" } : {});
  const sizes = engine === "firefox" ? [[1440, 900]] : [[1440, 900], [390, 844], [820, 1180]];
  const profiles = sizes.filter(([width]) => !process.env.ACTION_WIDTH || width === Number(process.env.ACTION_WIDTH));
  if (!profiles.length) throw new Error("Choose ACTION_WIDTH from " + sizes.map(([w]) => w).join(", "));
  for (const result of await Promise.allSettled(profiles.map(([w, h]) => sweep(w, h)))) {
    if (result.status === "rejected") {
      console.error(result.reason);
      process.exitCode = 1;
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
