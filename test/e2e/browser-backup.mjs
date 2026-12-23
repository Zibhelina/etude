// Download a collection backup, restore it into another profile and restart the browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";
import { browserPreview, waitForResult } from "./browser-preview.mjs";
import { populate } from "../fuzz/collection.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) await mkdir(out, { recursive: true });
const count = Number(process.env.QA_CARDS ?? 2501);
const images = Number(process.env.QA_IMAGES ?? 64);
assert.ok(Number.isSafeInteger(images) && images > 0 && Number.isSafeInteger(count) && count >= images);
const server = await browserPreview();
const deck = "QA Mídia";
async function exercise(width, height, touch) {
  const root = await mkdtemp(join(tmpdir(), "etude-backup-"));
  const errors = [];
  const activate = (target) => touch ? target.tap() : target.click();
  const snap = async (page, label) => {
    if (out) await page.screenshot({ path: join(out, width + "-" + label + ".png") });
  };
  async function visit(profile, action) {
    const context = await launcher.launchPersistentContext(join(root, profile), {
      executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
      viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce",
    });
    const page = context.pages()[0] ?? await context.newPage();
    try {
      await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
      page.setDefaultTimeout(20000);
      page.on("pageerror", (e) => errors.push(e.message));
      return await action(page);
    } catch (e) {
      await snap(page, "failure");
      throw e;
    } finally {
      await context.close();
    }
  }
  const button = (el, name) => el.getByRole("button", { name: typeof name === "string" ? new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : name });
  const api = (page, url) => page.evaluate(async (path) => {
    const res = await window.__etudeCore.fetch(path);
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }, url);
  const settings = async (page) => {
    await page.goto(server.origin + "/settings#data");
    await button(page, "Download backup").waitFor();
  };
  try {
    const { note, urls } = await visit("source", async (page) => {
      const paths = await populate(page, server.origin);
      await page.goto(server.origin + "/" + paths.study);
      const card = page.frameLocator(".st-stage iframe:visible").first();
      await card.getByText(/\d \+ 3/).first().waitFor();
      await activate(page.locator("#study-main"));
      await card.getByText(/^[3-6]$/).first().waitFor();
      await activate(page.locator(".st-rb.r4"));
      await waitForResult(page, async () => (await (await window.__etudeCore.fetch("/api/stats")).json()).ratings.easy === 1, null, "review rating");
      const urls = await page.evaluate(async ({ count, images, deck }) => {
        const core = window.__etudeCore;
        const settings = await core.fetch("/api/settings", {
          method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dayStartHour: 6 }),
        });
        if (!settings.ok) throw new Error(await settings.text());
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 144;
        const ctx = canvas.getContext("2d");
        const urls = [];
        for (let i = 0; i < images; i++) {
          ctx.fillStyle = "hsl(" + (i * 137 % 360) + ", 44%, 30%)";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = "white";
          ctx.font = "28px sans-serif";
          ctx.fillText("Etude · " + i, 32, 81);
          const png = await new Promise((done) => canvas.toBlob(done));
          const res = await core.fetch("/api/media?name=qa.png", {
            method: "POST", headers: { "content-type": "application/octet-stream" }, body: await png.arrayBuffer(),
          });
          if (!res.ok) throw new Error(await res.text());
          urls.push((await res.json()).url);
        }
        const items = Array.from({ length: count }, (_, i) => ({
          id: "media-" + i, deck, type: "basic",
          fields: { front: "Cartão " + i + "\n\n![Etude](" + urls[i % images] + ")", back: "日本語 " + i },
        }));
        const res = await core.fetch("/api/import", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ etude: "pack/1", items }),
        });
        if (!res.ok) throw new Error(await res.text());
        return urls;
      }, { deck, count, images });
      return { urls, note: new URL(server.origin + "/" + paths.note).searchParams.get("id") };
    });
    assert.equal(new Set(urls).size, images);
    const backup = await visit("source", async (page) => {
      await settings(page);
      const [download] = await Promise.all([page.waitForEvent("download"), activate(button(page, "Download backup"))]);
      const buffer = await readFile(await download.path());
      const files = unzipSync(buffer);
      for (const url of urls) {
        const bytes = files[url.slice(1)];
        assert.ok(bytes, url);
        assert.equal("/media/files/" + createHash("sha256").update(bytes).digest("hex") + ".png", url);
      }
      console.log(engine, width, "downloaded", buffer.length, "bytes and verified", images, "images");
      return { name: download.suggestedFilename(), mimeType: "application/zip", buffer };
    });
    await visit("destination", async (page) => {
      await settings(page);
      const sentinel = await page.evaluate(async () => {
        const res = await window.__etudeCore.fetch("/api/items", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: "before", type: "basic", deck: "Old", fields: { front: "Keep", back: "Me" } }),
        });
        return res.ok;
      });
      assert.ok(sentinel);
      const dialog = page.getByRole("alertdialog");
      async function choose(file) {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(button(page, "Restore"))]);
        await chooser.setFiles(file);
        await dialog.waitFor();
      }
      await choose(backup);
      await snap(page, "confirm");
      await activate(button(dialog, "Cancel"));
      await dialog.waitFor({ state: "hidden" });
      assert.equal((await api(page, "/api/items/before")).fields.front, "Keep");
      await choose({ ...backup, buffer: backup.buffer.subarray(0, 128) });
      await activate(button(dialog, "Replace and restore"));
      await page.getByText(/isn't an Etude backup/i).first().waitFor();
      await snap(page, "rejected");
      assert.equal((await api(page, "/api/items/before")).fields.front, "Keep");
      console.log(engine, width, "cancel and truncated zip kept original card");
      await choose(backup);
      await Promise.all([page.waitForEvent("load"), activate(button(dialog, "Replace and restore"))]);
      await button(page, "Download backup").waitFor();
      assert.equal((await api(page, "/api/items/media-0")).fields.back, "日本語 0");
    });
    await visit("destination", async (page) => {
      await page.goto(server.origin + "/browse?item=media-" + (count - 1));
      const img = width === 390
        ? page.locator(".pdr-fc-q img").first()
        : page.frameLocator("iframe:visible").first().locator("img").first();
      await img.waitFor({ state: "attached" });
      await img.evaluate((el) => el.decode());
      assert.equal(await img.evaluate((el) => el.naturalWidth), 256);
      await snap(page, "reopened");
      const pack = await api(page, "/api/export");
      assert.equal(pack.items.length, count + 5);
      const items = new Map(pack.items.map((item) => [item.id, item]));
      assert.ok(!items.has("before"));
      for (let i = 0; i < count; i++) {
        const item = items.get("media-" + i);
        assert.equal(item.deck, deck);
        assert.equal(item.fields.front, "Cartão " + i + "\n\n![Etude](" + urls[i % images] + ")");
        assert.equal(item.fields.back, "日本語 " + i);
      }
      assert.equal(Object.keys(pack.mediaFiles).length, images);
      for (const [name, data] of Object.entries(pack.mediaFiles)) {
        assert.equal(createHash("sha256").update(data, "base64").digest("hex") + ".png", name);
      }
      const saved = await api(page, "/api/notes/" + note);
      assert.equal(saved.title, "QA Study notes");
      assert.equal(saved.doc.content[0].content[0].text, "Café 日本語 Etude");
      assert.deepEqual((await api(page, "/api/stats")).ratings, { again: 0, hard: 0, good: 0, easy: 1 });
      assert.equal((await api(page, "/api/settings")).dayStartHour, 6);
      console.log(engine, width, "after restart", count, "cards,", images, "images, note, setting and review verified");
    });
    assert.deepEqual(errors, []);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}
try {
  await exercise(1440, 900, false);
  if (engine !== "firefox") {
    await exercise(390, 844, true);
    await exercise(820, 1180, true);
  }
} finally {
  await server.close();
}
