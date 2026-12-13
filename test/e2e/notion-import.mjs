// Start a throwaway server on 4689 with ETUDE_HOME=$(mktemp -d "${TMPDIR:-/tmp}/etude-notion.XXXXXXXX").
// Set PLAYWRIGHT_FROM to the directory containing node_modules. Pass "browser" for dist-browser on 4797.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { strToU8, zipSync } from "fflate";
import { notionFixture } from "../notion-fixture.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
const home = process.env.ETUDE_HOME;
assert.ok(home?.startsWith(join(tmpdir(), "etude-notion.")) || home?.startsWith(join(tmpdir(), "etude-db-")), "Use a throwaway ETUDE_HOME");
const shots = process.env.NOTION_SHOTS ?? join(home, "shots");
mkdirSync(shots, { recursive: true });
const local = process.argv.includes("browser");
const port = process.env.DB_PORT ?? "4689";
assert.ok(["4689", "4690"].includes(port), "Use a disposable database server");
const url = "http://127.0.0.1:" + (local ? 4797 : port);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", headless: true });
const errors = [];
async function run(theme, phone = false) {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 960 }, hasTouch: phone });
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  await page.route("**/api/update**", (route) => route.fulfill({ json: {} }));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const api = async (path, body) => page.evaluate(async ({ path, body }) => {
    const request = window.__etudeTransport ?? fetch;
    const r = await request("/api/" + path, body ? { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
    if (!r.ok) throw Error(await r.text());
    return r.json();
  }, { path, body });
  const settle = async () => {
    await page.mouse.move(1, 1);
    await page.waitForTimeout(510);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
  };
  const shot = async (name) => {
    await settle();
    if (!local && !phone) await page.screenshot({ path: join(shots, "notion-import-" + name + ".png") });
  };
  try {
    await page.goto(url);
    if (local) await page.waitForFunction(() => !!window.__etudeTransport);
    await api("settings", { theme, "onboarding.done": true });
    await page.goto(url + "/notes" + (phone ? "?device=phone" : ""));
    await page.getByRole("button", { name: /^Import( notes)?$/ }).first().click();
    await page.getByRole("menuitem", { name: "Import from Notion (.zip)" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/Drop a .zip/).waitFor();
    const before = (await api("notes")).length;
    await dialog.locator('input[type="file"]').setInputFiles({ name: "Atlas Studio.zip", mimeType: "application/zip", buffer: Buffer.from(notionFixture()) });
    await dialog.getByText("Rows with content").waitFor();
    assert.deepEqual(await dialog.locator("dd").allTextContents(), ["2", "3", "13", "13", "2", "2", "2", "1"]);
    assert.equal((await api("notes")).length, before);
    await shot(theme === "snow" ? "preview-snow" : "preview");
    assert.equal(await dialog.evaluate((n) => n.scrollWidth - n.clientWidth), 0);
    assert.ok((await dialog.boundingBox()).width <= 510);
    if (phone || theme === "snow") return;
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForURL((u) => /^[a-f0-9-]{36}$/.test(u.searchParams.get("id") ?? ""));
    await page.getByText("Projects", { exact: true }).first().waitFor();
    const root = new URL(page.url()).searchParams.get("id");
    const list = await api("notes");
    assert.equal(list.length, before + 8);
    const note = (name) => list.find((n) => n.parentId === root && n.title === name);
    const projects = note("Projects");
    assert.ok(projects);
    const go = async (n) => page.goto(url + "/notes?id=" + n.id);
    await page.getByText("Projects", { exact: true }).first().click();
    const title = page.locator(".db-grid .db-value").filter({ hasText: "Dusk atlas" }).first();
    await title.waitFor();
    await page.getByRole("link", { name: "Proof the cover", exact: true }).first().waitFor();
    await page.locator("[data-sonner-toast]").first().waitFor({ state: "hidden" });
    await shot("result");
    await title.hover();
    await title.locator("..").getByTitle("Open in side peek").click();
    const peek = page.locator(".db-peek");
    await peek.locator(".note-callout").getByText(/Keep the last light/).waitFor();
    assert.equal(await peek.locator(".note-callout-icon").innerText(), "🌄");
    await peek.getByText("Print settings").waitFor();
    await peek.locator(".ProseMirror img").first().evaluate((img) => img.decode());
    assert.equal(await peek.locator(".ProseMirror img").first().evaluate((img) => img.naturalWidth), 900);
    await shot("peek");
    await peek.getByRole("link", { name: "Proof the cover", exact: true }).click();
    await page.waitForURL((u) => u.searchParams.get("id") === note("Tasks").id && !!u.searchParams.get("row"));
    await peek.getByText(/Review the latest proof/).waitFor();
    assert.equal(await peek.locator(".db-page-title").inputValue(), "Proof the cover");
    await go(note("Overview"));
    await page.locator(".db-embed .db-grid").getByText("Dusk atlas").first().waitFor();
    await page.locator(".note-link").filter({ hasText: "field notes" }).first().click();
    await page.waitForURL((u) => u.searchParams.get("id") === note("Field notes").id);
    await page.reload();
    assert.equal((await api("notes/" + projects.id)).database.rows.length, 6);
    await go(projects);
    await page.locator(".db-root").getByRole("button", { name: "More actions", exact: true }).first().click();
    await page.getByRole("button", { name: "Import from Notion (.zip)" }).click();
    const extra = zipSync({
      "Schedule.md": strToU8("# Schedule\n\n[Proof](proof.txt)\n\n[Absent](absent.md)"),
      "proof.txt": strToU8("Print deadline"),
    });
    await dialog.getByText(/Drop a .zip/).evaluate((zone, bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], "Schedule.zip", { type: "application/zip" }));
      zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    }, [...extra]);
    await dialog.locator("summary").click();
    await dialog.getByText(/Missing link.*absent.md/).waitFor();
    await dialog.getByRole("combobox").selectOption(note("Reference").id);
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await page.locator(".ProseMirror").getByText("Proof", { exact: true }).first().waitFor();
    const added = (await api("notes")).find((n) => n.title === "Schedule" && n.parentId === note("Reference").id);
    assert.ok(added);
    await page.waitForURL((u) => u.searchParams.get("id") === added.id);
    const download = page.waitForEvent("download");
    await page.locator(".ProseMirror").getByText("Proof", { exact: true }).first().click();
    const data = await (await download).createReadStream();
    let text = "";
    for await (const chunk of data) text += chunk;
    assert.equal(text, "Print deadline");
    console.log("Verified root, table, rich row, image, relation, embed, internal link, reload, drop, warning, destination and download", { local });
  } catch (e) {
    console.error(page.url(), (await page.locator("body").innerText()).slice(-1100), errors);
    await page.screenshot({ path: join(home, "failure.png") });
    throw e;
  } finally {
    await context.close();
  }
}
try {
  if (!local) {
    await run("snow");
    await run("midnight", true);
  }
  await run("midnight");
  assert.deepEqual(errors, []);
  console.log("Zero console or page errors.");
} finally {
  await browser.close();
}
