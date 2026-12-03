// Pseudocode code-block mode in the Notebook: numbered lines, inline KaTeX math ($...$), live single-line
// preview while editing, click-a-line to edit, Escape/Mod+Enter to render, ArrowDown/ArrowUp entry,
// switching an existing Plain text code block into Pseudocode, and /pseudocode slash creation.
// Run from a worktree:
//   npm run build && node test/e2e/notes-pseudocode.ts [<screenshot dir>]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
import { run } from "../../src/cli/run.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "pseudocode-e2e-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as any).port;
    s.close(() => r(p));
  });
});

const SAMPLE_PSEUDO = [
  "for all $u \\in V$:",
  "  $\\text{dist}(u) \\leftarrow \\infty$",
  "  $\\text{prev}(u) \\leftarrow \\text{nil}$",
  "$\\text{dist}(s) \\leftarrow 0$",
  "linearize $G$ // takes $O(|V| + |E|)$ time",
  "for each $u \\in V$, in linearized order:",
  "  for all edges $(u, v) \\in E$:",
  "    update$(u, v)$",
].join("\n");

const PLAIN_SAMPLE = "for all $v \\in V$:\n  visited$(v) \\leftarrow \\text{false}$";

const doc = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Output: For all vertices " },
        { type: "mathInline", attrs: { latex: "u" } },
        { type: "text", text: " reachable from " },
        { type: "mathInline", attrs: { latex: "s" } },
        { type: "text", text: ", " },
        { type: "mathInline", attrs: { latex: "\\text{dist}(u)" } },
        { type: "text", text: " is set to the distance from " },
        { type: "mathInline", attrs: { latex: "s" } },
        { type: "text", text: " to " },
        { type: "mathInline", attrs: { latex: "u" } },
        { type: "text", text: "." },
      ],
    },
    {
      type: "codeBlock",
      attrs: { language: "pseudocode" },
      content: [{ type: "text", text: SAMPLE_PSEUDO }],
    },
    { type: "paragraph", content: [{ type: "text", text: "After pseudocode block." }] },
    {
      type: "codeBlock",
      attrs: { language: null },
      content: [{ type: "text", text: PLAIN_SAMPLE }],
    },
    { type: "paragraph", content: [] },
  ],
};

const db = join(scratch, "etude.db");
let id = "";
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  let out = "";
  assert.equal(
    await run(
      ["note", "new", "Shortest Paths in DAGs", "--doc", JSON.stringify(doc), "--json"],
      { stdout: (x) => (out += x), stderr: (x) => process.stderr.write(x), stdin: () => "", isTTY: false, env: process.env },
      { etude: e },
    ),
    0,
  );
  const r = JSON.parse(out);
  id = r.id ?? r.note?.id;
  e.close();
}

const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], {
  cwd: WT,
  env: { ...process.env, ETUDE_HOME: scratch },
  stdio: ["ignore", "ignore", "inherit"],
});
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) {
  if (await fetch(base + "/api/settings").then((r) => r.ok, () => false)) break;
  await sleep(150);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: "dark" , locale: "en-US"});
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  page.on("console", (m: any) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

  await page.goto(`${base}/notes?id=${id}`);
  await page.getByText("Skip", { exact: true }).click({ timeout: 2000 }).catch(() => {});
  const ed = page.locator("[data-pane] .ProseMirror").first();
  await ed.waitFor();
  await sleep(300);

  // 1. Initial rendered state: pseudocode block shows 8 numbered lines and KaTeX math.
  const firstPseudo = ed.locator(".note-code.is-pseudo").first();
  await firstPseudo.waitFor();
  const rows = firstPseudo.locator(".note-pseudo-view .note-pseudo-row");
  assert.equal(await rows.count(), 8, "expected 8 numbered lines");
  const nums = await firstPseudo.locator(".note-pseudo-view .note-pseudo-ln").allTextContents();
  assert.deepEqual(nums, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  const katexCount = await firstPseudo.locator(".note-pseudo-view .note-pseudo-math .katex").count();
  assert.ok(katexCount >= 8, `expected >= 8 rendered KaTeX spans, got ${katexCount}`);
  const commentKatex = await firstPseudo.locator(".note-pseudo-view .note-pseudo-math.is-comment .katex").count();
  assert.equal(commentKatex, 1, "expected KaTeX inside // comment to render");

  // Check line-number vertical alignment against each code cell.
  const maxDrift = await firstPseudo.evaluate((el: HTMLElement) => {
    let worst = 0;
    for (const row of Array.from(el.querySelectorAll(".note-pseudo-view .note-pseudo-row"))) {
      const ln = row.querySelector(".note-pseudo-ln")!.getBoundingClientRect();
      const code = row.querySelector(".note-pseudo-code")!.getBoundingClientRect();
      worst = Math.max(worst, Math.abs(ln.top - code.top));
    }
    return worst;
  });
  assert.ok(maxDrift <= 2, `line numbers misaligned with code rows: drift=${maxDrift}px`);
  await shot("01-preview-dark");

  // 2. Click line 2 (index 1: dist(u) <- infty) -> enters edit mode with gutter + live single-line KaTeX preview.
  await rows.nth(1).click();
  await sleep(200);
  assert.equal(await firstPseudo.locator(".note-pseudo-view").count(), 0, "preview should hide while editing");
  const gutterNums = await firstPseudo.locator(".note-pseudo-gutter > div").allTextContents();
  assert.deepEqual(gutterNums, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  const activeGutter = await firstPseudo.locator(".note-pseudo-gutter > div.is-active").textContent();
  assert.equal(activeGutter, "2", "line 2 should be active in gutter");
  const livePreview = firstPseudo.locator(".note-pseudo-live");
  assert.equal(await livePreview.count(), 1, "live single-line KaTeX preview should appear for line with $...$");
  assert.ok((await livePreview.locator(".katex").count()) >= 1, "live strip should contain KaTeX");
  await shot("02-edit-live-preview-dark");

  // 3. Press Escape -> exits edit mode cleanly back to rendered view.
  await page.keyboard.press("Escape");
  await sleep(200);
  assert.equal(await firstPseudo.locator(".note-pseudo-view").count(), 1, "Escape should return to rendered pseudocode");

  // 4. ArrowUp from the paragraph right below -> enters pseudocode edit mode!
  await page.keyboard.press("ArrowUp");
  await sleep(200);
  assert.equal(await firstPseudo.locator(".note-pseudo-view").count(), 0, "ArrowUp into pseudocode should enter edit mode");
  await page.keyboard.press("Escape");
  await sleep(150);
  assert.equal(await firstPseudo.locator(".note-pseudo-view").count(), 1, "Escape again restores preview");

  // 5. Switch the Plain text code block to "pseudo" -> immediately renders as Pseudocode with KaTeX!
  const plainBlock = ed.locator(".note-code").nth(1);
  await plainBlock.locator(".note-code-lang button").click();
  const langInput = plainBlock.locator(".note-code-lang input");
  await langInput.fill("pseudo");
  await langInput.press("Enter");
  await sleep(250);
  assert.equal(await plainBlock.locator(".note-code-lang button").textContent(), "Pseudocode");
  assert.equal(await plainBlock.locator(".note-pseudo-view .note-pseudo-row").count(), 2);
  assert.ok((await plainBlock.locator(".note-pseudo-view .katex").count()) >= 2);

  // 6. Create a brand new pseudocode block via /pseudocode slash command and type into it!
  const lastP = ed.locator("> p").last();
  await lastP.click();
  await page.keyboard.type("/pseudocode");
  await sleep(150);
  await page.keyboard.press("Enter");
  await sleep(200);
  await page.keyboard.type("return $x^2 + 1$");
  await sleep(150);
  const thirdPseudo = ed.locator(".note-code.is-pseudo").nth(2);
  assert.equal(await thirdPseudo.locator(".note-pseudo-live .katex").count(), 1, "live preview renders while typing in new /pseudocode block");
  await page.keyboard.press("Escape");
  await sleep(200);
  assert.equal(await thirdPseudo.locator(".note-pseudo-view .katex").count(), 1, "rendered view shows KaTeX after Escape");
  await shot("03-all-blocks-dark");

  // 7. Light theme visual verification.
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  await sleep(200);
  await shot("04-preview-light");

  assert.deepEqual(errors, [], `unexpected console/page errors: ${errors.join("; ")}`);
  console.log("PASS: all pseudocode e2e checks succeeded!");
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  server.kill("SIGTERM");
  rmSync(scratch, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
