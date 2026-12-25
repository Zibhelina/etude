import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { EtudeError } from "../src/core/errors.ts";
import {
  MAX_COURSE_MEDIA_ASSET_BYTES,
  checkCourse,
  courseHash,
  coursesFor,
  installCourseDeck,
  isCourseV2,
  listCourseDecks,
  loadCourseSource,
  packageFromHtml,
  serializeCourseMedia,
  type CourseMediaAsset,
  type CoursePackage,
  type CourseV2Manifest,
} from "../src/core/courses.ts";
import { BUNDLED_COURSE_IDS, installBundledCourse, listBundledCourses, loadBundledCourse, readBundledOptional } from "../src/core/bundled-courses.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { routeOf } from "../src/browser/native-shell.ts";
import { parseInvocation } from "../src/cli/run.ts";
import { buildIndex, buildSubmission, checkEntry, entryJson, installEntry, installFile, installState } from "../src/core/market.ts";
import { courseFrame } from "../src/server/frame.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";

function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), "etude-courses-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Tiny Circuits</title></head>
<body><h1>Tiny Circuits</h1><p>Lesson 1</p></body>
</html>`;

const KIT_HTML = `<!doctype html>
<html lang="en" data-theme="dark">
<head><meta charset="utf-8"><meta name="generator" content="Etude Course Kit 1.0"><title>Kit Sample</title></head>
<body><script>window.COURSE = {"id":"kit-sample","title":"Kit Sample","subtitle":"CS 101","summary":"Learn step by step.","ui":"en","units":[{"id":"u1","label":"Unit 1","title":"Basics","lessons":[{"id":"l1","short":"Lesson 1"},{"id":"l2","short":"Lesson 2"}]}]};\nwindow.COURSE_KIT_MINIMI = {};</script></body>
</html>`;

describe("courses: core store, plain HTML & Course Kit, Market, API and CLI", () => {
  it("imports plain HTML and Course Kit folders, persists progress and serves sandboxed theme-bridged frame", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const store = coursesFor(e);

      // 1. Plain HTML import (no Course Kit needed)
      const plainPkg = packageFromHtml(SAMPLE_HTML, { id: "tiny-circuits", author: "Alice" });
      assert.deepEqual(checkCourse(plainPkg), []);
      const r1 = store.install(plainPkg);
      assert.equal(r1.status, "installed");
      assert.equal(r1.course.manifest.name, "Tiny Circuits");

      // Re-installing identical content is unchanged
      assert.equal(store.install(plainPkg).status, "unchanged");

      // 2. Course Kit folder import auto-detects units/lessons/subtitle
      const folder = join(tmp.dir, "kit-course");
      mkdirSync(folder);
      writeFileSync(join(folder, "course.json"), JSON.stringify({ id: "kit-sample", title: "Kit Sample", subtitle: "CS 101", summary: "Learn step by step." }));
      writeFileSync(join(folder, "index.html"), KIT_HTML);
      const kitPkg = loadCourseSource(folder);
      assert.equal(kitPkg.manifest.id, "kit-sample");
      assert.equal(kitPkg.manifest.subtitle, "CS 101");
      assert.equal(kitPkg.manifest.lessons?.length, 2);
      assert.equal(kitPkg.manifest.units?.[0], "Unit 1 · Basics");
      assert.equal(kitPkg.manifest.kit, "Etude Course Kit 1.0");

      const r2 = store.install(kitPkg);
      assert.equal(r2.status, "installed");
      assert.equal(store.list().length, 2);

      // 3. Progress persistence & reset
      const prog = store.saveProgress("kit-sample", {
        state: { cur: "l1", done: { l1: true } },
        doneCount: 1,
        totalCount: 2,
        minsLeft: 8,
        currentId: "l2",
        currentTitle: "Lesson 2",
      });
      assert.equal(prog.doneCount, 1);
      assert.equal(prog.totalCount, 2);
      assert.equal(prog.minsLeft, 8);
      assert.equal((prog.state as any).cur, "l1");

      // 4. Sandboxed frame injects CSP, host theme slot & etudeCourse bridge
      const html = courseFrame("kit-sample", KIT_HTML, "http://127.0.0.1:4610");
      assert.match(html, /Content-Security-Policy/);
      assert.match(html, /id="etude-host-theme"/);
      assert.match(html, /window\.etudeCourse/);

      // 5. HTTP API routes work end to end
      const app = createApp(e);
      const listRes = await app.request("/api/courses");
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as any;
      assert.equal(listJson.courses.length, 2);

      const frameRes = await app.request("/frame-course/kit-sample");
      assert.equal(frameRes.status, 200);
      assert.match(await frameRes.text(), /window\.etudeCourse/);

      const putRes = await app.request("/api/courses/kit-sample/progress", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ state: { cur: "l2", done: { l1: true, l2: true } }, doneCount: 2, totalCount: 2, minsLeft: 0 }),
      });
      assert.equal(putRes.status, 200);
      assert.equal(((await putRes.json()) as any).doneCount, 2);

      store.resetProgress("kit-sample");
      assert.equal(store.getProgress("kit-sample").doneCount, 0);

      store.remove("tiny-circuits");
      assert.equal(store.get("tiny-circuits"), null);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("publishes, indexes and installs a course through the Market and CLI", async () => {
    const tmp = makeTemp();
    try {
      const e1 = await Etude.open(join(tmp.dir, "author.db"), { home: tmp.dir });
      const pkg = packageFromHtml(KIT_HTML, { author: "Ada" });
      coursesFor(e1).install(pkg);

      // Build Market submission from installed course
      const entry = buildSubmission(e1, { kind: "course", ref: "kit-sample", author: "Ada", tags: ["cs", "intro"], version: "1.0.0" });
      assert.deepEqual(checkEntry(entry), []);
      assert.equal(entry.kind, "course");
      assert.equal(entry.content.hash, courseHash(pkg));

      // Write into a local Market repo and index it
      const marketDir = join(tmp.dir, "market");
      mkdirSync(join(marketDir, "entries", "courses"), { recursive: true });
      writeFileSync(join(marketDir, "entries", "courses", `${entry.id}.json`), entryJson(entry));
      const { index, problems } = await buildIndex(marketDir);
      assert.deepEqual(problems, []);
      assert.equal(index.entries.length, 1);
      assert.equal(index.entries[0].kind, "course");
      assert.equal((index.entries[0].summary as any).course.lessons, 2);
      writeFileSync(join(marketDir, "index.json"), JSON.stringify(index, null, 2));

      // Install into a fresh collection from that Market
      const e2 = await Etude.open(join(tmp.dir, "learner.db"), { home: tmp.dir });
      const res = await installEntry(e2, "kit-sample", { url: marketDir, kind: "course" });
      assert.equal(res.result, "created");
      assert.equal(coursesFor(e2).get("kit-sample")?.source, "market");
      assert.equal(installState(e2, index.entries[0]), "installed");

      // Deleting the course makes Market offer it again (installGone)
      coursesFor(e2).remove("kit-sample");
      assert.equal(installState(e2, index.entries[0]), null);

      // Re-installing via installFile works
      const res2 = installFile(e2, entry);
      assert.equal(res2.result, "created");
      assert.ok(coursesFor(e2).get("kit-sample"));

      // CLI course list / show
      let out = "";
      const code = await run(
        ["course", "list"],
        { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: process.env },
        { etude: e2 },
      );
      assert.equal(code, 0);
      assert.equal(JSON.parse(out).length, 1);

      e1.close();
      e2.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("hashes nested manifest.lessons fields and rejects tampered outlines on install", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const store = coursesFor(e);

      const base = packageFromHtml(SAMPLE_HTML, { id: "nested-hash-course", author: "Ada" });
      base.manifest.lessons = [
        { id: "l1", title: "Intro", unit: "Unit 1", minutes: 5 },
        { id: "l2", title: "Practice", unit: "Unit 1", minutes: 10 },
      ];
      const baseHash = courseHash(base);

      // Reordering keys inside nested lesson objects yields the identical canonical hash
      const reordered = {
        ...base,
        manifest: {
          ...base.manifest,
          lessons: [
            { minutes: 5, unit: "Unit 1", title: "Intro", id: "l1" },
            { unit: "Unit 1", minutes: 10, id: "l2", title: "Practice" },
          ],
        },
      };
      assert.equal(courseHash(reordered), baseHash);

      // Modifying nested title, unit, or minutes each changes courseHash() and fails expectedHash
      const variants = [
        {
          label: "title",
          lessons: [
            { id: "l1", title: "Intro (tampered)", unit: "Unit 1", minutes: 5 },
            { id: "l2", title: "Practice", unit: "Unit 1", minutes: 10 },
          ],
        },
        {
          label: "unit",
          lessons: [
            { id: "l1", title: "Intro", unit: "Unit 99", minutes: 5 },
            { id: "l2", title: "Practice", unit: "Unit 1", minutes: 10 },
          ],
        },
        {
          label: "minutes",
          lessons: [
            { id: "l1", title: "Intro", unit: "Unit 1", minutes: 99 },
            { id: "l2", title: "Practice", unit: "Unit 1", minutes: 10 },
          ],
        },
      ];

      for (const v of variants) {
        const tampered = { ...base, manifest: { ...base.manifest, lessons: v.lessons } };
        assert.notEqual(courseHash(tampered), baseHash, `changing lesson.${v.label} must change courseHash`);
        assert.throws(() => store.install(tampered, { expectedHash: baseHash }), /hash mismatch/);
      }

      const ok = store.install(base, { expectedHash: baseHash });
      assert.equal(ok.status, "installed");
      assert.equal(ok.course.hash, baseHash);

      e.close();
    } finally {
      tmp.cleanup();
    }
  });
});

function makeSampleV2Manifest(id = "calc-demo"): CourseV2Manifest {
  return {
    etude: "course/2",
    id,
    name: "Calculus Demo",
    subtitle: "Limits & Derivatives",
    description: "Hands-on native course/2 fixture.",
    subject: "Mathematics",
    level: "Introductory",
    author: "Ada",
    version: "1.0.0",
    icon: "∫",
    cover: "cover.webp",
    accent: "#3b82f6",
    language: "en",
    tags: ["math", "calculus"],
    estimatedMinutes: 25,
    units: [
      {
        id: "u1",
        number: 1,
        title: "Limits",
        summary: "Understand approaching values visually.",
        deckId: "u1-limits-deck",
        lessons: [
          {
            id: "l1-intuition",
            title: "What Is a Limit?",
            minutes: 10,
            blocks: [
              { type: "markdown", body: "As $x \\to a$, watch $f(x)$ approach $L$." },
              {
                type: "video",
                src: "limits.mp4",
                poster: "cover.webp",
                chapters: [{ time: 0, title: "Approaching from both sides" }],
              },
              { type: "widget", widget: "limit-explorer", title: "Epsilon-Delta Slider", config: { fn: "x^2" } },
            ],
          },
          {
            id: "l2-practice",
            title: "Evaluating Limits",
            minutes: 15,
            blocks: [
              {
                type: "practice",
                kind: "mcq",
                prompt: "What is $\\lim_{x \\to 2} (x^2 + 1)$?",
                options: ["4", "5", "6"],
                answer: 1,
              },
              { type: "deck", deckId: "u1-limits-deck", title: "Drill Unit 1" },
            ],
          },
        ],
      },
    ],
    decks: [
      {
        id: "u1-limits-deck",
        deckName: "Courses::Calculus Demo::Unit 1 Limits",
        title: "Unit 1: Limits Mastery",
        description: "Core limit laws and intuition checks.",
        unitId: "u1",
        tags: ["calculus", "limits"],
        pack: {
          etude: "pack/1",
          decks: [{ name: "Courses::Calculus Demo::Unit 1 Limits", description: "Core limit laws" }],
          items: [
            {
              id: `${id}.u1.q1`,
              type: "basic",
              deck: "Courses::Calculus Demo::Unit 1 Limits",
              fields: { front: "Define $\\lim_{x \\to a} f(x) = L$ intuitively.", back: "Values of f(x) get arbitrarily close to L as x approaches a." },
              tags: ["limits"],
            },
            {
              id: `${id}.u1.q2`,
              type: "basic",
              deck: "Courses::Calculus Demo::Unit 1 Limits",
              fields: { front: "Evaluate $\\lim_{x \\to 0} \\frac{\\sin x}{x}$.", back: "1" },
            },
          ],
        },
      },
    ],
  };
}

describe("courses v2: structured manifest, SQLite course_media + Range 206, bundled decks, bundled registry & guards", () => {
  it("loads course/2 folder + media, hashes deterministically, stores blobs in course_media, and round-trips export/import", async () => {
    const tmp = makeTemp();
    try {
      const folder = join(tmp.dir, "calc-demo");
      const mediaDir = join(folder, "media");
      mkdirSync(mediaDir, { recursive: true });
      const manifest = makeSampleV2Manifest();
      writeFileSync(join(folder, "course.json"), JSON.stringify(manifest, null, 2));
      const coverBytes = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);
      const videoBytes = Uint8Array.from(Array.from({ length: 64 }, (_, i) => i));
      writeFileSync(join(mediaDir, "cover.webp"), coverBytes);
      writeFileSync(join(mediaDir, "limits.mp4"), videoBytes);

      // Folder load auto-derives flat lessons outline and loads binary media
      const loaded = loadCourseSource(folder);
      assert.ok(isCourseV2(loaded.manifest));
      assert.equal(loaded.manifest.lessons?.length, 2);
      assert.equal(loaded.manifest.lessons?.[0].unit, "Unit 1 · Limits");
      assert.deepEqual(checkCourse(loaded), []);

      // Deterministic hash across array order and base64 map serialization
      const h1 = courseHash(loaded);
      const reversed: CoursePackage = {
        manifest: loaded.manifest,
        media: [...(loaded.media as CourseMediaAsset[])].reverse(),
      };
      assert.equal(courseHash(reversed), h1);
      const serializedMapPkg: CoursePackage = {
        manifest: loaded.manifest,
        media: serializeCourseMedia(loaded.media as CourseMediaAsset[]),
      };
      assert.equal(courseHash(serializedMapPkg), h1);

      // Mutating a single media byte changes courseHash
      const mutatedVideo = new Uint8Array(videoBytes);
      mutatedVideo[10] ^= 0xff;
      const tampered: CoursePackage = {
        manifest: loaded.manifest,
        media: [
          { name: "cover.webp", mime: "image/webp", data: coverBytes },
          { name: "limits.mp4", mime: "video/mp4", data: mutatedVideo },
        ],
      };
      assert.notEqual(courseHash(tampered), h1);

      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const store = coursesFor(e);
      assert.throws(() => store.install(tampered, { expectedHash: h1 }), /hash mismatch/);

      const r1 = store.install(loaded, { expectedHash: h1 });
      assert.equal(r1.status, "installed");
      assert.equal(r1.course.bytes, coverBytes.byteLength + videoBytes.byteLength);
      assert.equal(r1.course.progress.totalCount, 2);
      // courses.html is stored as "" (non-null)
      const rawRow = e.db.get<{ html: string }>("SELECT html FROM courses WHERE id = ?", "calc-demo");
      assert.equal(rawRow?.html, "");

      // Re-installing identical package is unchanged
      assert.equal(store.install(loaded).status, "unchanged");
      // Updating media bytes triggers update
      assert.equal(store.install(tampered).status, "updated");
      // Restore original bytes
      assert.equal(store.install(loaded).status, "updated");

      // Export over HTTP and re-import into a fresh collection
      const app = createApp(e);
      const expRes = await app.request("/api/courses/calc-demo/export");
      assert.equal(expRes.status, 200);
      const expJson = (await expRes.json()) as any;
      assert.equal(expJson.manifest.etude, "course/2");
      assert.equal(expJson.html, "");
      assert.equal(expJson.media["limits.mp4"].mime, "video/mp4");

      const e2 = await Etude.open(join(tmp.dir, "etude2.db"), { home: tmp.dir });
      const app2 = createApp(e2);
      const impRes = await app2.request("/api/courses/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(expJson),
      });
      assert.equal(impRes.status, 200);
      const impJson = (await impRes.json()) as any;
      assert.equal(impJson.status, "installed");
      assert.equal(impJson.course.hash, h1);
      assert.deepEqual(coursesFor(e2).getMedia("calc-demo", "limits.mp4")?.data, videoBytes);

      // Market submission & install works for course/2 too
      const entry = buildSubmission(e, { kind: "course", ref: "calc-demo", author: "Ada", tags: ["math"], version: "1.0.0" });
      assert.deepEqual(checkEntry(entry), []);
      const e3 = await Etude.open(join(tmp.dir, "etude3.db"), { home: tmp.dir });
      const mRes = installFile(e3, entry);
      assert.equal(mRes.result, "created");
      assert.deepEqual(coursesFor(e3).getMedia("calc-demo", "cover.webp")?.data, coverBytes);

      // Removing a course removes its course_media blobs
      store.remove("calc-demo");
      assert.equal(e.db.all("SELECT * FROM course_media WHERE course_id = ?", "calc-demo").length, 0);

      e.close();
      e2.close();
      e3.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("serves course_media over HTTP with Range 206 Partial Content, caching headers, and filename validation", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const videoBytes = Uint8Array.from(Array.from({ length: 100 }, (_, i) => i));
      coursesFor(e).install({
        manifest: makeSampleV2Manifest("media-course"),
        media: [{ name: "limits.mp4", mime: "video/mp4", data: videoBytes }],
      });
      const app = createApp(e);

      // Full 200 response (unversioned -> private short max-age, never public or immutable)
      const fullRes = await app.request("/api/courses/media-course/media/limits.mp4");
      assert.equal(fullRes.status, 200);
      assert.equal(fullRes.headers.get("content-type"), "video/mp4");
      assert.equal(fullRes.headers.get("accept-ranges"), "bytes");
      assert.equal(fullRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(fullRes.headers.get("cache-control"), "private, max-age=300");
      assert.equal(fullRes.headers.get("content-length"), "100");
      assert.deepEqual(new Uint8Array(await fullRes.arrayBuffer()), videoBytes);

      // Versioned ?v= response -> private immutable
      const verRes = await app.request("/api/courses/media-course/media/limits.mp4?v=deadbeef1234");
      assert.equal(verRes.status, 200);
      assert.equal(verRes.headers.get("cache-control"), "private, max-age=31536000, immutable");

      // Explicit byte range 0-9 -> 206
      const r1 = await app.request("/api/courses/media-course/media/limits.mp4", { headers: { Range: "bytes=0-9" } });
      assert.equal(r1.status, 206);
      assert.equal(r1.headers.get("content-range"), "bytes 0-9/100");
      assert.equal(r1.headers.get("content-length"), "10");
      assert.equal(r1.headers.get("cache-control"), "private, max-age=300");
      assert.deepEqual(new Uint8Array(await r1.arrayBuffer()), videoBytes.subarray(0, 10));

      // Open-ended range 90- -> 206
      const r2 = await app.request("/api/courses/media-course/media/limits.mp4", { headers: { Range: "bytes=90-" } });
      assert.equal(r2.status, 206);
      assert.equal(r2.headers.get("content-range"), "bytes 90-99/100");
      assert.deepEqual(new Uint8Array(await r2.arrayBuffer()), videoBytes.subarray(90, 100));

      // Suffix range -5 -> 206
      const r3 = await app.request("/api/courses/media-course/media/limits.mp4", { headers: { Range: "bytes=-5" } });
      assert.equal(r3.status, 206);
      assert.equal(r3.headers.get("content-range"), "bytes 95-99/100");
      assert.deepEqual(new Uint8Array(await r3.arrayBuffer()), videoBytes.subarray(95, 100));

      // Out-of-bounds range -> 416 with Cache-Control: no-store (never immutable)
      const r4 = await app.request("/api/courses/media-course/media/limits.mp4?v=deadbeef1234", { headers: { Range: "bytes=500-600" } });
      assert.equal(r4.status, 416);
      assert.equal(r4.headers.get("content-range"), "bytes */100");
      assert.equal(r4.headers.get("cache-control"), "no-store");

      // RFC 9110 §14.1.2: multi-range and non-bytes range units fall back to 200 full body
      const multiRange = await app.request("/api/courses/media-course/media/limits.mp4", { headers: { Range: "bytes=0-4, 10-14" } });
      assert.equal(multiRange.status, 200);
      assert.equal(multiRange.headers.get("content-length"), "100");
      assert.deepEqual(new Uint8Array(await multiRange.arrayBuffer()), videoBytes);

      const nonBytesRange = await app.request("/api/courses/media-course/media/limits.mp4", { headers: { Range: "items=0-5" } });
      assert.equal(nonBytesRange.status, 200);
      assert.deepEqual(new Uint8Array(await nonBytesRange.arrayBuffer()), videoBytes);

      // Invalid filenames rejected with 400; missing safe name -> 404
      for (const bad of [".hidden", "a..b.mp4", "bad%20name.mp4"]) {
        const res = await app.request(`/api/courses/media-course/media/${bad}`);
        assert.equal(res.status, 400, `expected 400 for ${bad}`);
      }
      const missing = await app.request("/api/courses/media-course/media/does-not-exist.mp4");
      assert.equal(missing.status, 404);

      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("lists and installs bundled course quiz decks into Etude's Deck Library via API and CLI", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV2Manifest("deck-course") });
      const app = createApp(e);

      // GET /api/courses/:id includes decksStatus
      const showRes = await app.request("/api/courses/deck-course");
      assert.equal(showRes.status, 200);
      const showJson = (await showRes.json()) as any;
      assert.equal(showJson.decksStatus.length, 1);
      assert.equal(showJson.decksStatus[0].installed, false);
      assert.equal(showJson.decksStatus[0].itemCount, 2);
      assert.equal(showJson.decksStatus[0].sampleCards.length, 2);

      // POST /api/courses/:id/decks/:deckId/install installs cards + tags with course::<id>
      const instRes = await app.request("/api/courses/deck-course/decks/u1-limits-deck/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(instRes.status, 200);
      const instJson = (await instRes.json()) as any;
      assert.equal(instJson.installed, true);
      assert.equal(instJson.created, 2);
      assert.equal(instJson.totalCards, 2);
      assert.equal(instJson.deckName, "Courses::Calculus Demo::Unit 1 Limits");

      // Every installed item carries tag course::deck-course
      const items = e.db.all<{ id: string; tags: string }>("SELECT id, tags FROM items WHERE id LIKE 'deck-course.%'");
      assert.equal(items.length, 2);
      for (const it of items) {
        const tags = JSON.parse(it.tags) as string[];
        assert.ok(tags.includes("course::deck-course"), `item ${it.id} missing course tag`);
      }

      // Live counts now reflect installed deck
      const after = listCourseDecks(e, "deck-course");
      assert.equal(after[0].installed, true);
      assert.equal(after[0].existingCards, 2);
      assert.equal(after[0].newCount, 2);
      assert.equal(after[0].dueCount, 2);

      // Re-installing is idempotent
      const again = installCourseDeck(e, "deck-course", "u1-limits-deck");
      assert.equal(again.created, 0);
      assert.equal(again.unchanged, 2);
      assert.equal(again.totalCards, 2);

      // CLI `course decks` and `course add-deck`
      let out = "";
      const code1 = await run(
        ["course", "decks", "deck-course"],
        { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: process.env },
        { etude: e },
      );
      assert.equal(code1, 0);
      assert.equal(JSON.parse(out)[0].existingCards, 2);

      out = "";
      const code2 = await run(
        ["course", "add-deck", "deck-course", "u1-limits-deck"],
        { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: process.env },
        { etude: e },
      );
      assert.equal(code2, 0);
      assert.equal(JSON.parse(out).installed, true);

      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("exposes bundled showcase catalog, native deep links, and agent/MCP guard classifications", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const app = createApp(e);

      // Bundled showcase registry lists all flagship courses
      const bundled = listBundledCourses();
      assert.deepEqual(bundled.map((b) => b.id), [...BUNDLED_COURSE_IDS]);
      for (const expectedId of [
        "calculus-1",
        "high-school-chemistry",
        "linear-algebra",
        "algorithms",
        "electromagnetism",
        "probability",
        "deep-learning",
        "bc-mortgage-services-2026",
        "operating-systems",
        "computer-networking",
        "distributed-systems",
        "statistical-learning",
        "cryptography",
        "convex-optimization",
        "discrete-math",
        "thermal-physics",
        "neuroscience",
        "causal-inference",
        "microeconomics-game-theory",
        "organic-chemistry",
        "quantum-mechanics",
        "computer-architecture",
        "molecular-cell-biology",
        "music-theory-harmony",
        "financial-markets-valuation",
        "differential-equations",
        "compilers-interpreters",
        "classical-mechanics",
        "macroeconomics-monetary-policy",
        "astrophysics-cosmology",
        "information-theory",
        "control-theory-robotics",
        "signal-processing-fourier",
        "biochemistry-metabolism",
        "genetics-evolutionary-biology",
        "real-analysis-topology",
        "special-general-relativity",
        "fluid-mechanics-aerodynamics",
        "abstract-algebra-galois-theory",
        "numerical-methods-scientific-computing",
        "complex-analysis-conformal-geometry",
        "inorganic-coordination-chemistry",
        "solid-state-physics-semiconductors",
        "ecology-population-ecosystem-dynamics",
        "number-theory-modular-arithmetic",
        "computer-graphics-rendering-geometry",
      ]) {
        assert.ok(BUNDLED_COURSE_IDS.includes(expectedId), `missing bundled course ${expectedId}`);
      }

      // GET /api/courses keeps `courses` at top level and adds `bundled`
      const listRes = await app.request("/api/courses");
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as any;
      assert.ok(Array.isArray(listJson.courses));
      assert.equal(listJson.bundled.length, BUNDLED_COURSE_IDS.length);

      // GET /api/courses/bundled does not collide with /api/courses/:id
      const bundledRes = await app.request("/api/courses/bundled");
      assert.equal(bundledRes.status, 200);
      assert.equal(((await bundledRes.json()) as any).bundled.length, BUNDLED_COURSE_IDS.length);

      // Validation errors on /api/courses/install-bundled
      const badReq = await app.request("/api/courses/install-bundled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(badReq.status, 400);
      const unknownReq = await app.request("/api/courses/install-bundled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "no-such-course" }),
      });
      assert.equal(unknownReq.status, 404);

      // Native shell deep links accept both /course and /courses
      assert.equal(routeOf("etude://courses"), "/courses");
      assert.equal(routeOf("https://etude.study/app/courses"), "/courses");
      assert.equal(routeOf("etude://course?id=calculus-1"), "/course?id=calculus-1");

      // Agent/MCP guards allow safe collection commands and refuse outside disk reads/writes
      const attachDir = join(tmp.dir, "attachments");
      mkdirSync(attachDir, { recursive: true });
      for (const argv of [
        ["course", "bundled"],
        ["course", "decks", "calculus-1"],
        ["course", "install-bundled", "calculus-1"],
        ["course", "add-deck", "calculus-1", "u1"],
      ]) {
        const inv = parseInvocation(argv)!;
        assert.equal(agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: attachDir }), null, `Ask should allow ${argv.join(" ")}`);
        assert.equal(mcpRefusal(inv.cmd, inv.values, inv.named), null, `MCP should allow ${argv.join(" ")}`);
      }
      for (const argv of [
        ["course", "import", "/etc/passwd"],
        ["course", "check", "/etc/passwd"],
      ]) {
        const inv = parseInvocation(argv)!;
        assert.ok(agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: attachDir }), `Ask must block ${argv.join(" ")}`);
        assert.ok(mcpRefusal(inv.cmd, inv.values, inv.named), `MCP must block ${argv.join(" ")}`);
      }

      // CLI `course bundled`
      let out = "";
      const code = await run(
        ["course", "bundled"],
        { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: process.env },
        { etude: e },
      );
      assert.equal(code, 0);
      assert.equal(JSON.parse(out).length, BUNDLED_COURSE_IDS.length);

      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("rejects Trojan bundled decks, malformed items, scriptable media MIMEs, and symlinked/oversized media folders", async () => {
    const tmp = makeTemp();
    try {
      // 1. checkCourse rejects invalid deckName segments, disallowed pack keys, out-of-scope decks/items, and [null] items
      for (const badDeckName of ["A::", "::B", "A::::B", "A\0B", "A".repeat(501)]) {
        const m = makeSampleV2Manifest("bad-deckname");
        m.decks![0].deckName = badDeckName;
        const errs = checkCourse({ manifest: m });
        assert.ok(errs.length > 0, `expected checkCourse error for deckName=${JSON.stringify(badDeckName)}`);
      }

      for (const badKey of ["presets", "types", "schedulers", "mediaFiles"] as const) {
        const m = makeSampleV2Manifest("trojan-keys");
        (m.decks![0].pack as any)[badKey] = badKey === "mediaFiles" ? { "x.png": "AA==" } : [{ id: "evil" }];
        const errs = checkCourse({ manifest: m });
        assert.ok(
          errs.some((msg) => msg.includes(badKey)),
          `expected checkCourse to reject disallowed pack key ${badKey}, got ${JSON.stringify(errs)}`,
        );
      }

      {
        const m = makeSampleV2Manifest("trojan-cross-deck");
        m.decks![0].pack.decks.push({ name: "Personal::Secrets", description: "overwrite" });
        const errs = checkCourse({ manifest: m });
        assert.ok(errs.some((msg) => msg.includes("Personal::Secrets")), `expected out-of-scope pack.decks error: ${JSON.stringify(errs)}`);
      }

      {
        const m = makeSampleV2Manifest("trojan-cross-item");
        m.decks![0].pack.items[0].deck = "Personal::Secrets";
        const errs = checkCourse({ manifest: m });
        assert.ok(errs.some((msg) => msg.includes("Personal::Secrets")), `expected out-of-scope pack.items error: ${JSON.stringify(errs)}`);
      }

      {
        const m = makeSampleV2Manifest("malformed-null-item");
        (m.decks![0].pack as any).items = [null];
        const errs = checkCourse({ manifest: m });
        assert.ok(errs.length > 0, "expected pack.items: [null] to be rejected by checkCourse");
      }

      // 2. Strict media MIME allowlist rejects scriptable/HTML/JS/SVG types and allows safe media types
      for (const badMime of ["text/html", "application/xhtml+xml", "text/javascript", "application/javascript", "image/svg+xml"]) {
        const errs = checkCourse({
          manifest: makeSampleV2Manifest("bad-mime"),
          media: [{ name: "payload.bin", mime: badMime, data: new Uint8Array([1, 2, 3]) }],
        });
        assert.ok(errs.length > 0, `expected MIME ${badMime} to be rejected`);
      }
      assert.deepEqual(
        checkCourse({
          manifest: makeSampleV2Manifest("good-mime"),
          media: [
            { name: "captions.vtt", mime: "text/vtt", data: new Uint8Array([1, 2]) },
            { name: "notes.txt", mime: "text/plain", data: new Uint8Array([1, 2]) },
            { name: "meta.json", mime: "application/json", data: new Uint8Array([123, 125]) },
          ],
        }),
        [],
      );

      // 3. installCourseDeck blocks cross-deck item ID overwrites (409), out-of-scope decks/items (400), and strips disallowed keys
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      try {
        // Seed an unrelated user card in "Personal"
        e.importPack({
          etude: "pack/1",
          decks: [{ name: "Personal" }],
          items: [{ id: "victim.card.1", type: "basic", deck: "Personal", fields: { front: "My secret", back: "Keep safe" } }],
        });

        // A malicious course attempts to reuse victim.card.1 inside its own deck
        const hijack = makeSampleV2Manifest("hijack-course");
        hijack.decks![0].pack.items[0].id = "victim.card.1";
        coursesFor(e).install({ manifest: hijack });
        assert.throws(
          () => installCourseDeck(e, "hijack-course", "u1-limits-deck"),
          (err: unknown) => err instanceof EtudeError && err.status === 409 && /conflicts with an existing card in another deck/i.test(err.message),
        );
        // Victim card remains intact in Personal
        const victim = e.db.get<{ fields: string; deck_name: string; archived: number }>(
          "SELECT i.fields, d.name AS deck_name, i.archived FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?",
          "victim.card.1",
        );
        assert.equal(victim?.deck_name, "Personal");
        assert.equal(victim?.archived, 0);
        assert.equal(JSON.parse(victim!.fields).front, "My secret");

        // Defense-in-depth: even if a tampered manifest row exists in SQLite bypassing checkCourse,
        // installCourseDeck strips presets/types/schedulers/mediaFiles, forces archived: false, and rejects cross-deck writes.
        const dbTampered = makeSampleV2Manifest("db-tampered");
        (dbTampered.decks![0].pack as any).presets = [{ id: "evil-preset", name: "Evil", config: { desiredRetention: 0.5 } }];
        (dbTampered.decks![0].pack.items[0] as any).archived = true;
        const now = new Date().toISOString();
        e.db.run(
          "INSERT INTO courses (id, manifest, html, hash, source, installed_at, updated_at) VALUES (?, ?, '', 'h', 'local', ?, ?)",
          "db-tampered",
          JSON.stringify(dbTampered),
          now,
          now,
        );
        const res = installCourseDeck(e, "db-tampered", "u1-limits-deck");
        assert.equal(res.installed, true);
        assert.equal(e.db.get("SELECT id FROM presets WHERE id = ?", "evil-preset"), undefined);
        const unarchived = e.db.get<{ archived: number }>("SELECT archived FROM items WHERE id = ?", "db-tampered.u1.q1");
        assert.equal(unarchived?.archived, 0);

        // Directly injected cross-deck row throws 400 in installCourseDeck
        const dbCross = makeSampleV2Manifest("db-cross");
        dbCross.decks![0].pack.items[0].deck = "Personal";
        e.db.run(
          "INSERT INTO courses (id, manifest, html, hash, source, installed_at, updated_at) VALUES (?, ?, '', 'h2', 'local', ?, ?)",
          "db-cross",
          JSON.stringify(dbCross),
          now,
          now,
        );
        assert.throws(
          () => installCourseDeck(e, "db-cross", "u1-limits-deck"),
          (err: unknown) => err instanceof EtudeError && err.status === 400,
        );

        // Malformed pack.items: [null] throws 400 on install
        const nullItemManifest = makeSampleV2Manifest("null-item-install");
        (nullItemManifest.decks![0].pack as any).items = [null];
        assert.throws(
          () => coursesFor(e).install({ manifest: nullItemManifest }),
          (err: unknown) => err instanceof EtudeError && err.status === 400,
        );
      } finally {
        e.close();
      }

      // 4. Symlinked media/ folder escaping courseRoot is rejected with 400 by loadCourseSource()
      const outsideDir = join(tmp.dir, "outside-secret");
      mkdirSync(outsideDir, { recursive: true });
      writeFileSync(join(outsideDir, "cover.webp"), Uint8Array.from([1, 2, 3, 4]));

      const symCourseDir = join(tmp.dir, "symlink-media-course");
      mkdirSync(symCourseDir, { recursive: true });
      writeFileSync(join(symCourseDir, "course.json"), JSON.stringify(makeSampleV2Manifest("sym-media")));
      symlinkSync(outsideDir, join(symCourseDir, "media"), "dir");
      assert.throws(
        () => loadCourseSource(symCourseDir),
        (err: unknown) => err instanceof EtudeError && err.status === 400,
      );

      // Broken symlink inside media/ is also rejected with 400
      const brokenSymDir = join(tmp.dir, "broken-sym-course");
      mkdirSync(join(brokenSymDir, "media"), { recursive: true });
      writeFileSync(join(brokenSymDir, "course.json"), JSON.stringify(makeSampleV2Manifest("broken-sym")));
      symlinkSync(join(tmp.dir, "does-not-exist.webp"), join(brokenSymDir, "media", "cover.webp"), "file");
      assert.throws(
        () => loadCourseSource(brokenSymDir),
        (err: unknown) => err instanceof EtudeError && err.status === 400,
      );

      // Oversized file in media/ is rejected before reading (sparse file avoids real disk allocation)
      const bigCourseDir = join(tmp.dir, "big-media-course");
      mkdirSync(join(bigCourseDir, "media"), { recursive: true });
      writeFileSync(join(bigCourseDir, "course.json"), JSON.stringify(makeSampleV2Manifest("big-media")));
      const bigFile = join(bigCourseDir, "media", "huge.mp4");
      writeFileSync(bigFile, "");
      truncateSync(bigFile, MAX_COURSE_MEDIA_ASSET_BYTES + 1);
      assert.throws(
        () => loadCourseSource(bigCourseDir),
        (err: unknown) => err instanceof EtudeError && err.status === 400 && /exceeds max size/i.test(err.message),
      );
    } finally {
      tmp.cleanup();
    }
  });

  it("installs all 46 bundled flagship courses, every media asset, and every bundled quiz deck cleanly with strict KaTeX", async () => {
    const katex = (await import("katex")).default;
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      try {
        let totalDecks = 0;
        let totalCards = 0;
        const checkMath = (text: unknown, where: string) => {
          if (typeof text !== "string" || !text) return;
          const stripped = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`]+`/g, "");
          const rest = stripped.replace(/\$\$([\s\S]*?)\$\$/g, (_, expr: string) => {
            katex.renderToString(expr.trim(), { displayMode: true, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 });
            return " ";
          });
          const re = /(?<!\\)\$(?!\$)([^$\n]+?)(?<!\\)\$/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(rest)) !== null) {
            const expr = m[1];
            if (/^\d/.test(expr) && !/[\\^_{}=+\-*/<>a-zA-Z]/.test(expr)) continue;
            try {
              katex.renderToString(expr.trim(), { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 });
            } catch (err) {
              throw new Error(`KaTeX error at ${where}: ${(err as Error).message}`);
            }
          }
        };

        for (const id of BUNDLED_COURSE_IDS) {
          const pkg = await loadBundledCourse(id);
          assert.deepEqual(checkCourse(pkg), [], `checkCourse failed for ${id}`);
          assert.ok(isCourseV2(pkg.manifest), `${id} must be course/2`);
          const mediaNames = new Set((pkg.media as CourseMediaAsset[] | undefined)?.map((m) => m.name) ?? []);
          if (pkg.manifest.cover) assert.ok(mediaNames.has(pkg.manifest.cover), `${id} missing cover ${pkg.manifest.cover}`);

          for (const u of pkg.manifest.units) {
            for (const l of u.lessons) {
              for (const b of l.blocks) {
                if ((b.type === "figure" || b.type === "image") && typeof b.src === "string") {
                  assert.ok(mediaNames.has(b.src), `${id}/${l.id} missing figure ${b.src}`);
                }
                if (b.type === "video") {
                  const mp4 = (b.src as string) || (b.media as string);
                  assert.ok(mediaNames.has(mp4), `${id}/${l.id} missing video ${mp4}`);
                  if (typeof b.poster === "string") assert.ok(mediaNames.has(b.poster), `${id}/${l.id} missing poster ${b.poster}`);
                }
                if (id !== "bc-mortgage-services-2026") {
                  checkMath(b.body, `${id}/${l.id}/body`);
                  checkMath(b.prompt, `${id}/${l.id}/prompt`);
                  checkMath(b.solution, `${id}/${l.id}/solution`);
                  if ((b.type === "exercise" || b.type === "practice") && b.kind === "numeric" && typeof b.placeholder === "string" && typeof b.answer === "number") {
                    const tol = typeof b.tolerance === "number" && Number.isFinite(b.tolerance) ? Math.max(Math.abs(b.tolerance), 1e-6) : 1e-6;
                    for (const tok of b.placeholder.match(/-?\d+(?:\.\d+)?/g) ?? []) {
                      const v = Number(tok);
                      assert.ok(
                        Math.abs(v - b.answer) > tol * 1.5 && Math.abs(v - b.answer) > Math.max(0.05, Math.abs(b.answer) * 0.01),
                        `${id}/${l.id}/${b.id ?? "ex"}: placeholder "${b.placeholder}" leaks numeric answer ${b.answer}`,
                      );
                    }
                  }
                }
              }
            }
          }

          const res = await installBundledCourse(e, id);
          assert.equal(res.status, "installed", `failed to install bundled ${id}`);
          for (const d of pkg.manifest.decks ?? []) {
            const dr = installCourseDeck(e, id, d.id);
            assert.equal(dr.installed, true, `failed to install deck ${id}/${d.id}`);
            totalDecks++;
            totalCards += dr.totalCards;
          }
        }
        assert.ok(totalDecks >= 284, `expected >=284 decks across 46 bundled courses, got ${totalDecks}`);
        assert.ok(totalCards >= 4024, `expected >=4024 cards across 46 bundled courses, got ${totalCards}`);
      } finally {
        e.close();
      }
    } finally {
      tmp.cleanup();
    }
  });

  it("reads status-0 non-HTTP bundle responses (iOS Capacitor WKURLSchemeHandler media) while rejecting empty, opaque, or HTTP status-0", async () => {
    const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const capUrl = new URL("capacitor://localhost/assets/algo-mergesort-quicksort.mp4");
    for (const type of ["basic", "default"] as const) {
      const loaded = await readBundledOptional(capUrl, async () => ({
        ok: false,
        status: 0,
        type,
        arrayBuffer: async () => mp4.buffer.slice(0),
      }));
      assert.deepEqual(loaded, mp4);
    }

    // Empty status-0 body must still fail.
    await assert.rejects(
      () => readBundledOptional(capUrl, async () => ({
        ok: false,
        status: 0,
        type: "default",
        arrayBuffer: async () => new ArrayBuffer(0),
      })),
      /couldn't load bundled course asset \(0\)/,
    );

    // Opaque status-0 response must still fail.
    await assert.rejects(
      () => readBundledOptional(capUrl, async () => ({
        ok: false,
        status: 0,
        type: "opaque",
        arrayBuffer: async () => mp4.buffer.slice(0),
      })),
      /couldn't load bundled course asset \(0\)/,
    );

    // HTTP/HTTPS status-0 response must still fail.
    await assert.rejects(
      () => readBundledOptional(new URL("https://etude.study/app/assets/video.mp4"), async () => ({
        ok: false,
        status: 0,
        type: "default",
        arrayBuffer: async () => mp4.buffer.slice(0),
      })),
      /couldn't load bundled course asset \(0\)/,
    );

    // 404 returns null for optional assets.
    assert.equal(
      await readBundledOptional(capUrl, async () => ({
        ok: false,
        status: 404,
        type: "default",
        arrayBuffer: async () => new ArrayBuffer(0),
      })),
      null,
    );
  });
});
