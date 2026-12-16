// Start a disposable collection on port 4688 (or DB_PORT=4690) with ETUDE_HOME=$(mktemp -d "${TMPDIR:-/tmp}/etude-db-XXXXXXXX").
// Run this script with the same ETUDE_HOME. Set PLAYWRIGHT_FROM to the directory containing node_modules,
// CHROMIUM to the executable and DB_SHOTS to the screenshot directory. DB_BROWSER=1 also tests the static build on 4797.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { addProperty, addRows, emptyDatabase } from "../../src/core/database.ts";
import { markdownToDoc } from "../../src/core/notes-md.ts";
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
const home = process.env.ETUDE_HOME;
assert.ok(home?.startsWith(join(tmpdir(), "etude-db-")), "Use a scratch ETUDE_HOME");
const shots = process.env.DB_SHOTS ?? join(home, "shots");
mkdirSync(shots, { recursive: true });
const port = process.env.DB_PORT ?? "4688";
assert.ok(["4688", "4690"].includes(port), "Use a disposable database server");
const base = "http://127.0.0.1:" + port;
const call = async (path, body, method = body ? "POST" : "GET") => {
  const res = await fetch(base + "/api/" + path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error(path + " " + res.status + " " + (await res.text()));
  return res.json();
};
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const names = [
  "Trace the coastal path",
  "Map the soundscape",
  "Sequence the photographs",
  "Interview local guides",
  "Design the field guide",
  "Record the dawn chorus",
  "Draft the introduction",
  "Review the captions",
  "Print a proof",
  "Plan the exhibition",
  "Test the listening room",
  "Publish the collection",
];
async function seed() {
  let projects = addProperty(emptyDatabase(), { id: "hours", type: "number", name: "Hours" });
  projects = addRows(
    projects,
    ["Fieldwork", "Publication", "Exhibition"].map((title, i) => ({ id: "p" + i, props: { title, hours: [32, 24, 16][i] } }))
  );
  const project = await call("notes", { title: "Projects", kind: "database", database: projects });
  let db = emptyDatabase("tasks");
  for (const p of [
    { id: "project", type: "relation", name: "Project", databaseId: project.id, inverseId: "tasks", inverseName: "Tasks" },
    { id: "budget", type: "rollup", name: "Budget", relationId: "project", targetId: "hours", aggregation: "sum" },
    { id: "left", type: "formula", name: "Hours left", formula: 'round(prop("Estimate") * (1 - prop("Progress") / 100), 1)' },
    {
      id: "tags",
      type: "multi_select",
      name: "Tags",
      options: [
        { id: "audio", name: "Audio", color: "blue" },
        { id: "print", name: "Print", color: "gold" },
      ],
    },
    { id: "focus", type: "number", name: "Focus", format: "percent", display: "ring", max: 100, color: "teal" },
    { id: "ref", type: "url", name: "Reference" },
    { id: "uid", type: "unique_id", name: "ID", prefix: "TASK" },
    { id: "files", type: "files", name: "Files" },
    { id: "contact", type: "email", name: "Contact" },
    { id: "phone", type: "phone", name: "Phone" },
    { id: "created", type: "created_time", name: "Created" },
    { id: "updated", type: "last_edited_time", name: "Edited" },
  ])
    db = addProperty(db, p);
  const colors = ["#45796f,#95baab", "#385776,#7f9eb5", "#996247,#d9b48b", "#65657b,#a59eb6"];
  db = addRows(
    db,
    names.map((title, i) => {
      const progress = [25, 80, 55, 0, 70, 100, 45, 100, 0, 0, 60, 0][i];
      const start = [-3, -8, -1, 1, 3, -6, 0, -12, 4, 6, 7, 9][i];
      const body = [
        "Follow the headland at low tide. Mark each access point and record the distance between stops.",
        "Compare the morning recordings with the final hour of daylight. Keep one minute of room tone.",
        "Build a contact sheet for the opening spread. Alternate wide landscapes with close detail.",
      ][i % 3];
      return {
        id: "r" + i,
        icon: ["🧭", "🎧", "📷", "🎙️", "📖", "🌿", "✍️", "🔎", "🖨️", "🏛️", "🎛️", "📚"][i],
        cover: "linear-gradient(135deg," + colors[i % 4] + ")",
        doc: markdownToDoc(
          "## " +
            ["Route notes", "Sound notes", "Sequence"][i % 3] +
            "\n\n" +
            body +
            "\n\n- [ ] Confirm the final selection\n- [x] Save the first draft\n\nSee [[Projects]] for the production plan."
        ),
        props: {
          title,
          status: progress === 100 ? "done" : progress ? "doing" : "todo",
          priority: ["high", "medium", "low"][i % 3],
          due: i === 11 ? null : { start: day(start), end: day(start + (i % 4) + 2) },
          progress,
          estimate: [6, 12, 8, 4][i % 4],
          done: progress === 100,
          project: ["p" + [0, 0, 1, 0, 1, 0, 1, 1, 1, 2, 2, 2][i]],
          tags: [i % 2 ? "audio" : "print"],
          focus: Math.min(100, progress + 15),
          ref: "https://example.org/field-guide",
          notes: "",
          contact: "",
          phone: "",
          files: [],
        },
      };
    })
  );
  const compact = [
    "title",
    "status",
    "priority",
    "project",
    "progress",
    "left",
    "budget",
    "focus",
    "due",
    "done",
    "tags",
    "estimate",
    "uid",
    "ref",
  ];
  db.properties.sort(
    (a, b) => (compact.includes(a.id) ? compact.indexOf(a.id) : 99) - (compact.includes(b.id) ? compact.indexOf(b.id) : 99)
  );
  db.description = "Field recordings, photographs and print production for the coastal archive.";
  const visible = {
    table: compact.filter((k) => !["priority", "estimate"].includes(k)),
    board: ["title", "priority", "project", "progress"],
    gallery: ["title", "status", "project"],
    list: ["title", "status", "project", "priority", "progress", "due"],
    timeline: ["title", "status"],
    calendar: ["title", "status"],
  };
  for (const v of db.views) {
    v.hidden = db.properties.filter((p) => !visible[v.id].includes(p.id)).map((p) => p.id);
    if (v.id === "table")
      Object.assign(v, {
        group: { propertyId: "status" },
        calculations: { title: "count_all", progress: "average", left: "sum", budget: "max" },
        filter: { op: "and", rules: [{ propertyId: "title", operator: "is_not_empty" }] },
        sorts: [{ propertyId: "due", direction: "asc" }],
        widths: { title: 240, status: 135, project: 124, progress: 142, left: 106, budget: 96, focus: 108 },
      });
    if (v.id === "gallery") v.preview = "cover";
    if (v.id === "timeline") v.zoom = "month";
  }
  const tasks = await call("notes", { title: "Coastal archive", kind: "database", database: db });
  const page = await call("notes", {
    title: "Production notes",
    kind: "page",
    doc: markdownToDoc("## This week\n\nReview fieldwork before sending the guide to print."),
  });
  return { id: tasks.id, project: project.id, page: page.id };
}
const state = join(home, "qa.json");
// Drag tests extend the timeline range. Start each run within the visible month.
const data = await seed();
writeFileSync(state, JSON.stringify(data));
console.log(data);
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const get = () => call("notes/" + data.id);
async function run(theme, width, height, tag) {
  await call("settings", { theme, onboarding: { done: true } }, "PATCH");
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1000, deviceScaleFactor: 1, locale: "en-US" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5500);
  p.on("pageerror", (e) => {
    console.error("page", e);
    errors.push(e.message);
  });
  p.on("console", (e) => {
    if (e.type() === "error") {
      console.error(e.text(), e.location());
      errors.push(e.text());
    }
  });
  p.on("response", (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url());
  });
  await p.route("**/api/update**", (r) => r.fulfill({ json: {} }));
  const url = (id) => base + "/notes?id=" + id + (width === 390 ? "&device=phone" : "");
  const root = p.locator(".db-root:visible").first();
  const shot = async (name) => {
    await p.mouse.move(2, 2);
    await p.waitForTimeout(450);
    const info = await p.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      device: document.documentElement.dataset.device,
      overflow: document.documentElement.scrollWidth - innerWidth,
      missing: [...document.querySelectorAll(".db-ui")].some((n) => n.innerText.includes("notes.database.")),
    }));
    console.log(tag, name, info);
    await p.screenshot({ path: join(shots, tag + "-" + name + ".png") });
    assert.equal(info.overflow, 0);
    assert.equal(info.missing, false);
    assert.equal(info.theme, theme);
    if (width === 390) {
      assert.equal(info.device, "phone");
      const defects = await p.evaluate(() => {
        const scope = document.querySelector(".db-peek") ?? document.querySelector(".db-root");
        return [...scope.querySelectorAll("button, [role=button], select, input, textarea, .db-value a")]
          .filter((n) => {
            if (n.disabled || n.closest(".db-body")) return false;
            const r = n.getBoundingClientRect();
            if (!r.width || !r.height || r.left >= innerWidth || r.right <= 0) return false;
            if (n.matches(".db-name,.db-page-title") && n.scrollWidth > n.clientWidth + 1) return true;
            if (n.matches("input,select,textarea") && parseFloat(getComputedStyle(n).fontSize) < 16) return true;
            return r.width < 43.9 || r.height < 43.9;
          })
          .map((n) => [n.className, n.title, n.offsetWidth, n.offsetHeight]);
      });
      assert.deepEqual(defects, []);
    }
  };
  const tab = async (name) => {
    if (await root.locator(".db-show-views[aria-expanded=false]").isVisible()) await root.locator(".db-show-views").click();
    await root.getByRole("tab", { name, exact: true }).click();
    await p.waitForTimeout(420);
  };
  try {
    if (tag === "midnight") {
      await editing(p, url, root, ctx);
      await quickInteractions(p, url, root);
      await slashLayouts(p, url);
    }
    await p.goto(url(data.id));
    await root.waitFor();
    await tab("Table");
    await shot("table");
    const stickyCheck = await p.evaluate(() => {
      const scroller = document.querySelector(".db-table-scroll");
      if (!scroller) return null;
      const before = scroller.scrollLeft;
      scroller.scrollLeft = 360;
      const sc = scroller.getBoundingClientRect();
      const head = scroller.querySelector(".db-head > .db-sticky")?.getBoundingClientRect();
      const cell = scroller.querySelector(".db-data > .db-sticky")?.getBoundingClientRect();
      const scrolled = scroller.scrollLeft;
      scroller.scrollLeft = before;
      return { scrolled, scLeft: sc.left, headLeft: head?.left ?? null, cellLeft: cell?.left ?? null };
    });
    assert.ok(stickyCheck && stickyCheck.scrolled > 0, "table scrolls horizontally");
    assert.ok(stickyCheck.headLeft <= stickyCheck.scLeft + 1, `sticky header leaves left gap: ${JSON.stringify(stickyCheck)}`);
    assert.ok(stickyCheck.cellLeft <= stickyCheck.scLeft + 1, `sticky cell leaves left gap: ${JSON.stringify(stickyCheck)}`);
    await exercise({ p, tab, shot, root, url, width });
  } catch (e) {
    console.error((await p.locator("body").innerText()).slice(-1100));
    await p.screenshot({ path: join(home, "failed.png") });
    throw e;
  } finally {
    await ctx.close();
  }
}
try {
  if (process.env.DB_BROWSER) await browserStorage();
  await run("midnight", 1440, 900, "midnight");
  await run("snow", 1440, 900, "snow");
  await run("midnight", 820, 1024, "tablet");
  await run("midnight", 390, 844, "phone");
  assert.deepEqual(errors, []);
  console.log("No console errors or uncaught page errors");
} finally {
  await browser.close();
}

async function exercise({ p, tab, shot, root, url, width }) {
  const desktop = width === 1440;
  const wait = () => p.waitForTimeout(600);
  const saved = async () => {
    await wait();
    assert.equal(await p.locator(".db-root [role=alert]").count(), 0);
  };
  const byId = async (id) => (await get()).database.rows.find((r) => r.id === id);
  await tab("Board");
  if (desktop) {
    const destination = (await byId("r3")).props.status === "todo" ? "doing" : "todo";
    const src = root.locator("[data-card=r3]");
    const target = root.locator('[data-column="' + destination + '"] .db-tile').first();
    await src.dragTo(target);
    await saved();
    assert.equal((await byId("r3")).props.status, destination, "board persisted");
    await p.reload();
    await root.locator('[data-column="' + destination + '"] [data-card=r3]').waitFor();
  }
  await shot("board");
  if (width === 390) await touchBoard(p, root);
  await tab("Gallery");
  const preview = async (mode) => {
    await root.locator('.db-tools [title="View settings"]').click();
    await p.locator('.db-pop [role=combobox][aria-label="Preview"]').click();
    const choices = p.locator('[data-ui="choices"]');
    await choices.getByRole("option", { name: mode === "cover" ? "Cover" : "Content", exact: true }).click();
    await choices.waitFor({ state: "hidden" });
    await p.keyboard.press("Escape");
    await saved();
  };
  if (desktop) {
    await preview("cover");
    await shot("gallery");
    await preview("content");
    await shot("gallery-content");
    await preview("cover");
  } else await shot("gallery");
  await tab("List");
  await shot("list");
  await root.locator(".db-list-row").first().click();
  await p.locator(".db-peek .ProseMirror").waitFor();
  await shot("peek");
  if (desktop) {
    await p.locator(".db-peek-scroll").evaluate((n) => (n.scrollTop = n.scrollHeight));
    await shot("peek-body");
    await p.locator(".db-peek [title='Center peek']").click();
    await p.locator(".db-center").waitFor();
    await p.locator(".db-peek [title='Full page']").click();
    await p.locator(".db-full").waitFor();
    await p.locator(".db-peek [title='Side peek']").click();
  }
  await p.keyboard.press("Escape");
  await p.locator(".db-peek").waitFor({ state: "hidden" });
  await tab("Calendar");
  if (desktop) {
    await root.locator("[data-event=r6] .db-pill").first().waitFor();
    await root.getByRole("button", { name: "Open Agenda" }).waitFor();
    const old = (await byId("r6")).props.due;
    const tomorrow = (await root.locator('[data-day="' + day(1) + '"]').count()) > 0;
    const next = old.start === day(0) ? day(tomorrow ? 1 : -1) : day(0);
    await root
      .locator("[data-event=r6]")
      .first()
      .dragTo(root.locator('[data-day="' + next + '"]'), { targetPosition: { x: 14, y: 13 } });
    await saved();
    const due = (await byId("r6")).props.due;
    assert.equal(due.start, next, "calendar persisted");
    assert.equal(Date.parse(due.end) - Date.parse(due.start), Date.parse(old.end) - Date.parse(old.start));
  }
  await shot("calendar");
  await tab("Timeline");
  await shot("timeline");
  if (desktop) {
    for (const [handle, dx] of [
      ["", 24],
      [" [data-edge=right]", 24],
      [" [data-edge=left]", -24],
    ]) {
      const old = (await byId("r6")).props.due;
      const rect = await root.locator("[data-bar=r6]" + handle).boundingBox();
      const x = rect.x + rect.width / 2,
        y = rect.y + rect.height / 2;
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + dx, y, { steps: 6 });
      await p.mouse.up();
      await saved();
      const next = (await byId("r6")).props.due;
      assert.equal(
        (Date.parse(next.start) - Date.parse(old.start)) / 86400000,
        handle.includes("right") ? 0 : dx / 24,
        "timeline start " + handle
      );
      assert.equal(
        (Date.parse(next.end) - Date.parse(old.end)) / 86400000,
        handle.includes("left") ? 0 : dx / 24,
        "timeline end " + handle
      );
    }
  }
  await p.goto(url(data.page));
  const page = await call("notes/" + data.page);
  if (!JSON.stringify(page.doc).includes("databaseEmbed")) {
    const body = p.locator(".note-editor .ProseMirror:visible").first();
    await body.click();
    await p.keyboard.press("Control+End");
    await p.keyboard.press("Enter");
    await p.keyboard.type("/database", { delay: 40 });
    await p.locator(".note-slash [role=option]").first().click();
    await p.locator(".db-starter").getByText("Link to existing database").click();
    await p.locator(".db-setup").getByText("Coastal archive").first().click();
  }
  await root.waitFor();
  await tab("List");
  await p.waitForTimeout(1000);
  assert.equal((await get()).database.activeViewId, "timeline", "view settings stayed on embed");
  await p.reload();
  await p.locator(".db-inline[data-layout=list]").waitFor();
  await shot("linked");
}

async function editing(p, url, root, ctx) {
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await call("notes", { title: "Workshop", kind: "page" });
  await p.goto(url(page.id));
  const body = p.locator(".note-editor .ProseMirror:visible").first();
  await body.click();
  await p.keyboard.type("/database", { delay: 40 });
  const choices = p.locator(".note-slash [role=option]");
  await choices.filter({ hasText: "Timeline view" }).waitFor();
  assert.deepEqual((await choices.allTextContents()).map((label) => label.split(/\s*·\s*/)[0]), [
    "Database - Inline", "Database - Full page", "Table view", "Board view", "Gallery view", "List view", "Calendar view", "Timeline view",
  ]);
  await choices.first().click();
  await p.locator(".db-sample").getByRole("textbox", { name: "Database" }).fill("Studio checklist");
  await p.locator(".db-starter").getByText("Import from Notion (.zip)").click();
  await p.getByText("Drop a .zip here or choose a file", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".db-sample input").inputValue(), "Studio checklist");
  await p.locator(".db-starter").getByText("Tasks & Projects").click();
  assert.equal(await root.locator(".db-name").inputValue(), "Studio checklist");
  await p.waitForTimeout(850);
  await root.getByTitle("Open database").click();
  await p.locator(".db-page .db-grid").waitFor();
  assert.equal(await root.locator(".db-name").inputValue(), "Studio checklist");
  assert.equal(await root.locator(".db-starter").count(), 0);
  const id = new URL(p.url()).searchParams.get("id");
  const read = async () => {
    await p.waitForTimeout(450);
    return (await call("notes/" + id)).database;
  };
  const peek = p.locator(".db-peek");
  const close = async () => {
    await peek.getByTitle("Close", { exact: true }).click();
    await peek.waitFor({ state: "hidden" });
  };
  await root.locator(".db-split button").first().click();
  await peek.locator(".db-page-title").fill("Plan recording");
  const editor = peek.locator(".ProseMirror").first();
  await editor.click();
  await p.keyboard.type("Calibrate the microphones");
  await p.waitForTimeout(350);
  await peek.getByTitle("Page actions").click();
  await p.locator(".db-pop").getByText("Save as template").click();
  await close();
  let db = await read();
  assert.match(JSON.stringify(db.rows[0].doc), /Calibrate the microphones/);
  assert.equal(db.templates[0].name, "Plan recording");
  await root.getByTitle("Templates").click();
  await p.getByText("Templates for Studio checklist", { exact: true }).waitFor();
  await p.locator(".db-pop").getByText("Plan recording").click();
  await peek.locator(".db-page-title").fill("Record the mix");
  await close();
  db = await read();
  assert.match(JSON.stringify(db.rows[1].doc), /Calibrate the microphones/);
  const cell = (r, name) => root.locator(".db-data").nth(r).getByRole("gridcell", { name, exact: true });
  await cell(0, "Progress").focus();
  await p.keyboard.press("Enter");
  await p.keyboard.type("63");
  await p.keyboard.press("Tab");
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), "Estimate");
  await p.keyboard.press("ArrowLeft");
  await p.keyboard.press("Control+c");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Control+v");
  await cell(0, "Done").focus();
  await p.keyboard.press("Space");
  db = await read();
  assert.equal(db.rows[1].props.progress, 63);
  assert.equal(db.rows[0].props.done, true);
  await p.keyboard.press("Control+z");
  assert.equal((await read()).rows[0].props.done, false);
  await p.keyboard.press("Control+Shift+z");
  assert.equal((await read()).rows[0].props.done, true);
  console.log("Row editing, templates, keyboard and history passed");
  const dialog = p.locator(".db-dialog");
  const configure = async (name, type) => {
    await root.locator(".db-head").getByTitle("Add property").click();
    const picker = p.locator(".db-type-picker");
    const field = picker.getByPlaceholder("Type property name…");
    await picker.locator("input:focus").waitFor();
    assert.ok(await field.evaluate((n) => n === document.activeElement));
    assert.equal(await picker.locator(".db-types button").count(), 17);
    await field.fill(name);
    await picker.getByRole("button", { name: type, exact: true }).click();
  };
  const save = () => dialog.getByRole("button", { name: "Save", exact: true }).click();
  await configure("Remaining", "Formula");
  await dialog.locator("textarea").fill('100 - prop("Progress")');
  assert.match(await dialog.locator("output").innerText(), /37/);
  await save();
  await cell(0, "Remaining").getByText("37").waitFor();
  const pick = async (combobox, label) => {
    await combobox.click();
    await p.getByRole("option", { name: label, exact: true }).click();
  };
  await configure("Project", "Relation");
  await pick(dialog.getByRole("combobox", { name: "Database", exact: true }), "Projects");
  await dialog.getByLabel("Two-way relation").check();
  await save();
  const project = cell(0, "Project");
  await project.locator("[role=button]").click();
  await p.locator(".db-pop input").fill("Field");
  await p.locator(".db-pop").getByText("Fieldwork").click();
  await p.keyboard.press("Escape");
  db = await read();
  const relation = db.properties.find((x) => x.name === "Project");
  const reverse = (await call("notes/" + data.project)).database;
  assert.deepEqual(reverse.rows[0].props[relation.inverseId], [db.rows[0].id]);
  await configure("Hours", "Rollup");
  await pick(dialog.getByRole("combobox", { name: "Relation", exact: true }), "Project");
  await pick(dialog.getByRole("combobox", { name: "Property", exact: true }), "Hours");
  await pick(dialog.getByRole("combobox", { name: "Calculate" }), "Sum");
  await save();
  assert.equal(await cell(0, "Hours").innerText(), "32");
  await configure("Reference", "Files & media");
  const reference = cell(0, "Reference");
  await reference.locator("[role=button]").click();
  const image = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    g.fillStyle = "#47776e";
    g.fillRect(0, 0, 32, 32);
    return c.toDataURL().split(",")[1];
  });
  await p
    .locator(".db-pop input[type=file]")
    .setInputFiles({ name: "swatch.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
  await reference.locator("img").waitFor();
  await p.keyboard.press("Escape");
  db = await read();
  assert.match(db.rows[0].props[db.properties.find((x) => x.name === "Reference").id][0], /^files\/[0-9a-f]{64}\.png$/);
  assert.equal(await reference.locator("img").evaluate((n) => n.naturalWidth), 32);
  console.log("Relation picker, reciprocal update, rollup and image upload passed");
  await root.locator('input[type=file][accept*="csv"]').setInputFiles({
    name: "import.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Title,Progress,Cost\r\n"Mix, master",85,100\r\n'),
  });
  await dialog.getByText("Mix, master").waitFor();
  await dialog.getByRole("button", { name: "Import CSV" }).click();
  assert.equal((await read()).rows.length, 3);
  await root.locator(".db-tools").getByTitle("Filter", { exact: true }).click();
  const strip = root.locator(".db-filters");
  await strip.getByText("Advanced filter").click();
  const filters = p.locator(".db-pop");
  await filters.getByRole("button", { name: "Group", exact: true }).click();
  await filters.getByLabel("Value", { exact: true }).fill("master");
  await p.keyboard.press("Escape");
  assert.equal(await root.locator(".db-data").count(), 1);
  await strip.getByText("Reset", { exact: true }).click();
  assert.equal(await root.locator(".db-data").count(), 3);
  await root.getByTitle("Templates").click();
  const templates = p.locator(".db-templates");
  const firstMenu = templates.getByTitle("More actions").first();
  const actions = p.locator(".db-pop[data-state=open]");
  await firstMenu.click();
  await actions.getByRole("button", { name: "Duplicate", exact: true }).click();
  const grips = templates.locator(".db-grip[draggable=true]");
  await grips.nth(1).dragTo(grips.first());
  assert.deepEqual((await read()).templates.map((item) => item.name), ["Plan recording Copy", "Plan recording"]);
  await firstMenu.click();
  p.once("dialog", (dialog) => dialog.accept());
  await actions.getByRole("button", { name: "Delete", exact: true }).click();
  await firstMenu.click();
  await actions.getByText("Set as default", { exact: true }).click();
  await templates.locator(".db-line").first().getByText("Default", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  // The optimistic marker can appear before both template edits reach storage.
  await p.waitForFunction(async (id) => {
    const { database } = await (await fetch(`/api/notes/${id}`)).json();
    return database.templates.length === 1 && database.templates[0].isDefault;
  }, id, { polling: 150, timeout: 5000 });
  assert.deepEqual((await read()).templates.map((item) => item.isDefault), [true]);
  await root.locator(".db-heading").getByTitle("More actions").click();
  await p.locator(".db-pop").getByText("Lock database").click();
  assert.ok((await read()).locked);
  await p.reload();
  await root.waitFor();
  assert.equal(await root.locator(".db-split").count(), 0);
  await root.locator(".db-heading button[title^=Unlock]").click();
  assert.equal((await read()).locked, false);
  await p.goto(url(page.id));
  await p.locator(".db-inline .db-data").nth(2).waitFor();
  assert.equal(await cell(2, "Remaining").innerText(), "15");
  await root.locator(".db-split button").first().click();
  assert.equal(await peek.locator(".db-page-title").inputValue(), "Plan recording");
  await peek.getByText("Calibrate the microphones").waitFor();
  await close();
  console.log("New database embed, formulas, CSV preview, lock and reload passed");
}
async function quickInteractions(p, url, root) {
  const doc = emptyDatabase();
  const options = doc.properties.find((prop) => prop.id === "status").options;
  ["Request", "Drafting", "Ready"].forEach((name, i) => (options[i].name = name));
  options.push({ id: "published", name: "Published", color: "grey", group: "complete" });
  const database = addRows(doc, options.map(({ id }) => ({ id, props: { title: "Page " + id, status: id } })));
  const note = await call("notes", { kind: "database", title: "Publication queue", database });
  await p.goto(url(note.id));
  const strip = root.locator(".db-filters");
  const checklist = p.locator(".db-checklist");
  const rows = root.locator(".db-data");
  const ids = () => rows.evaluateAll((list) => list.map((n) => n.dataset.row));
  await root.locator(".db-grid").getByRole("button", { name: "New page", exact: true }).waitFor();
  const count = root.locator(".db-foot b").first();
  assert.equal(await count.innerText(), "4");
  await root.locator(".db-tools").getByTitle("Filter").click();
  await strip.getByTitle("Filter", { exact: true }).click();
  await p.locator(".db-pop").getByText("Status", { exact: true }).click();
  await checklist.getByText("Complete", { exact: true }).click();
  assert.deepEqual(await ids(), ["done", "published"]);
  await checklist.getByText("Ready", { exact: true }).click();
  assert.deepEqual(await ids(), ["published"]);
  assert.ok(await checklist.locator('[data-group="complete"] input').evaluate((el) => el.indeterminate));
  await checklist.getByText("Request", { exact: true }).click();
  assert.deepEqual(await ids(), ["todo", "published"]);
  assert.equal(await count.innerText(), "2");
  await p.keyboard.press("Escape");
  await strip.getByText("Reset", { exact: true }).click();
  assert.deepEqual(await ids(), options.map((o) => o.id));
  const first = rows.first();
  await first.getByRole("gridcell", { name: "Status" }).hover();
  await first.getByTitle("Open in side peek").press("Enter");
  const peek = p.locator(".db-peek.db-side");
  assert.equal(await peek.locator(".db-page-title").inputValue(), "Page todo");
  const editor = peek.locator(".ProseMirror").first();
  await editor.click();
  await p.keyboard.type("/", { delay: 25 });
  const slashMenu = p.locator(".note-slash-host .note-slash");
  await slashMenu.waitFor();
  const slashBox = await slashMenu.boundingBox();
  assert.ok(slashBox, "slash menu visible inside row peek");
  assert.ok(await slashMenu.evaluate((el) => el.scrollHeight > el.clientHeight), "slash menu overflows vertically");
  await p.mouse.move(slashBox.x + slashBox.width / 2, slashBox.y + slashBox.height / 2);
  await p.mouse.wheel(0, 180);
  await p.waitForTimeout(120);
  const slashScrollTop = await slashMenu.evaluate((el) => el.scrollTop);
  assert.ok(slashScrollTop > 0, `slash menu inside modal dialog must scroll with wheel/trackpad, got scrollTop=${slashScrollTop}`);
  await p.keyboard.type("heading", { delay: 25 });
  await p.locator(".note-slash-host").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".note-slash-host").waitFor({ state: "detached" });
  assert.ok(await peek.isVisible());
  await p.keyboard.press("End");
  await p.keyboard.press("Enter");
  await p.keyboard.type("/heading", { delay: 25 });
  await p.locator(".note-slash [role=option]").first().click();
  await editor.locator("h1").waitFor();
  await peek.getByText("Add property", { exact: true }).click();
  const picker = p.locator(".db-type-picker");
  await picker.getByPlaceholder("Type property name…").fill("Writer");
  await picker.getByRole("button", { name: "Text", exact: true }).click();
  await peek.getByTitle("Writer").waitFor();
  await peek.getByTitle("Close", { exact: true }).click();
  await first.hover();
  await first.getByTitle("Insert row below").click();
  await rows.nth(1).locator(".db-sticky input:focus").waitFor();
  const result = await ids();
  assert.deepEqual(result.filter((_, i) => i !== 1), options.map((o) => o.id));
  assert.ok(!options.some((o) => o.id === result[1]));
  await p.keyboard.press("Escape");
  await strip.getByTitle("Filter", { exact: true }).click();
  await p.locator(".db-pop").getByText("Status", { exact: true }).click();
  await checklist.getByText("Published", { exact: true }).click();
  await p.keyboard.press("Escape");
  assert.deepEqual(await ids(), ["published"]);
  await first.hover();
  await first.getByTitle("Insert row below").click();
  await rows.nth(1).locator(".db-sticky input:focus").waitFor();
  assert.equal(await rows.nth(1).getByRole("gridcell", { name: "Status" }).innerText(), "Published");
  console.log("Grouped status selection, quick filter reset, row peek suggestions, property and filtered insert passed");
}
async function slashLayouts(p, url) {
  const insert = async (label) => {
    const note = await call("notes", { title: "Layout test", kind: "page" });
    await p.goto(url(note.id));
    await p.locator(".note-editor .ProseMirror:visible").first().click();
    await p.keyboard.type("/database", { delay: 30 });
    await p.locator(".note-slash [role=option]").filter({ hasText: label }).click();
    return note.id;
  };
  for (const view of ["Table", "Board", "Gallery", "List", "Calendar", "Timeline"]) {
    await insert(view + " view");
    await p.locator('.db-inline[data-layout="' + view.toLowerCase() + '"]').waitFor();
    if (view === "Calendar") {
      await p.locator(".db-inline").getByRole("button", { name: "Open Agenda" }).click();
      await p.locator("[data-calendar-root]").waitFor();
    }
  }
  const parentId = await insert("Database - Full page");
  const starter = p.locator(".db-page .db-starter");
  await starter.waitFor();
  const child = await call("notes/" + new URL(p.url()).searchParams.get("id"));
  assert.equal(child.kind, "database");
  assert.equal(child.parentId, parentId);
  await starter.getByText("New empty database").click();
  await starter.waitFor({ state: "detached" });
  await p.locator(".db-page .db-data .db-sticky input:focus").waitFor();
  console.log("Six inline layouts and nested full-page database passed");
}
async function touchBoard(page, root) {
  const session = await page.context().newCDPSession(page);
  const first = root.locator(".db-column").first();
  const card = first.locator("[data-card]").first();
  const id = await card.getAttribute("data-card");
  const target = root.locator(".db-column").nth(1);
  const pos = await card.boundingBox();
  const next = await target.boundingBox();
  const send = (type, x, y) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const y = pos.y + pos.height / 2;
  const start = pos.x + pos.width / 2;
  const end = Math.min(370, next.x + 26);
  await send("touchStart", start, y);
  await page.waitForTimeout(360);
  await page.locator(".db-drag").waitFor();
  for (let j = 1; j <= 8; j++) await send("touchMove", start + ((end - start) * j) / 8, y);
  await page.waitForTimeout(80);
  await send("touchEnd");
  await page.waitForTimeout(600);
  assert.equal(
    (await get()).database.rows.find((r) => r.id === id).props.status,
    await target.getAttribute("data-column"),
    "touch board move"
  );
  await session.detach();
  console.log("Touch board move persisted");
}
// Optional second pass against src/browser/tools/serve.mjs 4797, in a clean browser profile.
async function browserStorage() {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (e) => {
    if (e.type() === "error") {
      console.error(e.text());
      errors.push(e.text());
    }
  });
  try {
    const base = "http://127.0.0.1:4797";
    await p.goto(base);
    await p.waitForFunction(() => !!window.__etudeTransport);
    const request = async (path, body, method = body ? "POST" : "GET") =>
      p.evaluate(
        async ({ path, body, method }) => {
          const r = await window.__etudeTransport("/api/" + path, {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          if (!r.ok) throw Error(await r.text());
          return r.json();
        },
        { path, body, method }
      );
    await request("settings", { onboarding: { done: true }, theme: "midnight" }, "PATCH");
    const db = await request("notes", { kind: "database", title: "Experiments", template: "habit" });
    await request("notes/" + db.id + "/database/rows", { props: { title: "First trial", score: 15, baseline: 4 } });
    await p.goto(base + "/notes?id=" + db.id);
    await p.locator(".db-grid").waitFor();
    const delta = p.getByRole("gridcell", { name: "Delta", exact: true });
    assert.equal(await delta.innerText(), "11");
    const score = p.getByRole("gridcell", { name: "Score", exact: true });
    await score.focus();
    await p.keyboard.press("Enter");
    await score.locator("input").fill("23");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(800);
    await p.reload();
    assert.equal(await delta.innerText(), "19");
    const result = await request("notes/" + db.id + "/database/query");
    assert.equal(result.values[result.rows[0].id].delta, 19);
    console.log("Browser worker stored the change in OPFS and recomputed after reload");
  } catch (e) {
    console.error((await p.locator("body").innerText()).slice(-700));
    throw e;
  } finally {
    await ctx.close();
  }
}
