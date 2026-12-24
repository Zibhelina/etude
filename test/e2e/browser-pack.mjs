// Export a subtree through Manage and import the actual downloaded bytes into a second, empty collection.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { browserPreview } from "./browser-preview.mjs";
import { populate } from "../fuzz/collection.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) await mkdir(out, { recursive: true });
const server = await browserPreview();
async function transfer(width, height, touch) {
  const errors = [];
  const activate = (el) => touch ? el.tap() : el.click();
  async function visit(fn) {
    const context = await launcher.launchPersistentContext("", {
      executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
      viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce",
    });
    try {
      await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(15000);
      page.on("pageerror", (e) => errors.push(e.message));
      return await fn(page);
    } finally {
      await context.close();
    }
  }
  let urls;
  const file = await visit(async (page) => {
    const { deck } = await populate(page, server.origin);
    urls = await page.evaluate(async () => {
      const core = window.__etudeCore;
      const canvas = document.createElement("canvas");
      canvas.width = 200;
      canvas.height = 120;
      const ctx = canvas.getContext("2d");
      const urls = [];
      for (const color of ["#298b75", "#ca7049"]) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 200, 120);
        ctx.fillStyle = "white";
        ctx.font = "32px sans-serif";
        ctx.fillText("3 + 3 = ?", 24, 70);
        const png = await new Promise((done) => canvas.toBlob(done));
        const res = await core.fetch("/api/media?name=qa.png", {
          method: "POST", headers: { "content-type": "application/octet-stream" }, body: await png.arrayBuffer(),
        });
        if (!res.ok) throw new Error(await res.text());
        urls.push((await res.json()).url);
      }
      for (const i of [3, 4]) {
        const body = { id: "qa-card-" + i, deck: i === 3 ? "QA & Notes::Revisão" : "数学", type: "basic",
          fields: { front: i + " + 3 = ?\n\n![Card](" + urls[i - 3] + ")", back: String(i + 3) } };
        const res = await core.fetch("/api/items/" + body.id, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(await res.text());
      }
      return urls;
    });
    await page.goto(server.origin + "/" + deck);
    await activate(page.getByRole("tab", { name: "Manage" }));
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      activate(page.getByRole("link", { name: /^(Download|Export as a pack)$/ })),
    ]);
    const name = download.suggestedFilename();
    assert.ok(name.endsWith(".pack.json"), name);
    const buffer = await readFile(await download.path());
    return { name, buffer, mimeType: "application/json" };
  });
  const pack = JSON.parse(file.buffer.toString("utf8"));
  assert.equal(pack.etude, "pack/1");
  assert.deepEqual(Object.keys(pack.mediaFiles), [urls[0].split("/").pop()]);
  assert.ok(!file.buffer.includes(urls[1]));
  assert.deepEqual(pack.items.map((i) => i.id).sort(), ["qa-card-0", "qa-card-1", "qa-card-2", "qa-card-3"]);
  await visit(async (page) => {
    await page.goto(server.origin + "/?library=1");
    const pick = page.getByRole("button", { name: /^Import( file| from Anki)?$/ }).first();
    await pick.waitFor();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(pick)]);
    await chooser.setFiles(file);
    await page.getByText("QA & Notes", { exact: true }).first().waitFor();
    await page.goto(server.origin + "/browse");
    await page.getByText("3 + 3", { exact: false }).first().waitFor();
    for (let i = 0; i < 4; i++) {
      const item = await page.evaluate(async (id) => (await window.__etudeCore.fetch("/api/items/" + id)).json(), "qa-card-" + i);
      assert.equal(item.deck, i === 3 ? "QA & Notes::Revisão" : "QA & Notes");
      assert.equal(item.fields.front, i + " + 3 = ?" + (i === 3 ? "\n\n![Card](" + urls[0] + ")" : ""));
      assert.equal(item.fields.back, String(i + 3));
      assert.equal(item.cards.length, 1);
    }
    await page.reload();
    await page.getByText("3 + 3", { exact: false }).first().waitFor();
    const media = await page.evaluate(async (url) => {
      const res = await window.__etudeCore.fetch(url);
      if (!res.ok) return { status: res.status };
      const bytes = await res.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
      return { status: res.status, hash, length: bytes.byteLength };
    }, urls[0]);
    console.log(engine, width, "restored image", media);
    assert.equal(media.status, 200);
    assert.equal("/media/files/" + media.hash + ".png", urls[0]);
    const row = page.locator('[data-item-row][data-id="qa-card-3"]');
    assert.equal(await row.locator(".browse-title").innerText(), "3 + 3 =? Card");
    const subnav = page.locator("[data-flashcards-subnav] [data-flashcards-subpage]:visible");
    if (width === 390) assert.equal(await subnav.count(), 4);
    await activate(row);
    const img = width === 390
      ? page.locator("#browse-inspector .pdr-fc-q img:visible").first()
      : page.frameLocator("iframe:visible").first().locator("img").first();
    await img.waitFor({ state: "attached" });
    await img.evaluate((el) => el.decode());
    assert.deepEqual(await img.evaluate((el) => [el.naturalWidth, el.naturalHeight]), [200, 120]);
    if (out) await page.screenshot({ path: resolve(out, width + "-media.png") });
    if (width === 390) {
      assert.equal(await subnav.count(), 0);
      await activate(page.locator("#browse-inspector").locator('[data-phone-back], button:has-text("Back to list")').first());
      await subnav.first().waitFor();
      assert.equal(await subnav.count(), 4);
    }
  });
  assert.deepEqual(errors, []);
  console.log(engine, width, "exported and restored four cards including Revisão in a new profile");
}
try {
  await transfer(1440, 900, false);
  if (engine !== "firefox") {
    await transfer(390, 844, true);
    await transfer(820, 1180, true);
  }
} finally {
  await server.close();
}
