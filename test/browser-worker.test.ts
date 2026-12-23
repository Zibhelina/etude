// The browser worker's entry (src/browser/worker.ts) must stay a tiny module with no static imports
// that loads the real worker with import(). If shared code ends up in the entry's chunk, other
// chunks import that chunk, and WebKit then evaluates the entry a second time: the collection
// booted twice on OPFS in the iOS app. The harness (harness.html?step=fresh) checks the live count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRetryableBoot } from "../src/browser/retryable-boot.ts";

const src = (p: string) => readFileSync(new URL(`../src/browser/${p}`, import.meta.url), "utf8");
const code = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

test("the worker entry has no static imports and loads worker-core.ts dynamically", () => {
  const entry = code(src("worker.ts"));
  assert.doesNotMatch(entry, /^\s*import[\s{*"']/m, "worker.ts must not import anything statically");
  assert.doesNotMatch(entry, /^\s*export\b/m, "worker.ts must not export anything");
  assert.match(entry, /import\(\s*["']\.\/worker-core\.ts["']\s*\)/);
});

test("nothing imports the worker entry; the page starts it as a worker", () => {
  for (const f of ["client.ts", "app-main.ts", "harness.ts", "native-shell.ts", "native-chatgpt.ts", "worker-core.ts"]) {
    const s = code(src(f));
    assert.doesNotMatch(s, /from\s+["']\.\/worker(\.ts)?["']|import\(\s*["']\.\/worker(\.ts)?["']\s*\)/, `${f} imports the worker entry`);
  }
  assert.match(code(src("client.ts")), /new Worker\(new URL\("\.\/worker\.ts", import\.meta\.url\)/);
});

test("worker-core replays the messages the entry held, in order, and counts its runs", () => {
  const core = code(src("worker-core.ts"));
  assert.match(core, /export function start\(queued: MessageEvent\[\]\)/);
  assert.match(core, /self\.onmessage = handle;\s*for \(const ev of queued\)/);
  assert.match(core, /method === "_evals"/);
  assert.match(core, /method === "_release"/);
  assert.match(core, /releaseOpfsPool/);
  assert.doesNotMatch(core, /const ready = boot\(\)/, "worker-core must not permanently cache a rejected boot() promise");
  assert.doesNotMatch(core, /^self\.onmessage =/m);
});

test("client skips cross-tab collection lock on native mobile and releases worker on pagehide", () => {
  const client = code(src("client.ts"));
  assert.match(client, /opts\.platform === "ios" \|\| opts\.platform === "android"/);
  assert.match(client, /addEventListener\("pagehide"/);
  assert.match(client, /addEventListener\("pageshow"/);
  assert.match(client, /method: "_release"/);
});

test("createRetryableBoot clears failed boot promises so subsequent requests retry and succeed", async () => {
  let attempts = 0;
  const runner = createRetryableBoot(async () => {
    attempts++;
    if (attempts === 1) throw new Error("InvalidStateError: The object is in an invalid state.");
    return { ms: 42, attempt: attempts };
  });

  // First boot fails (simulating transient WKWebView OPFS lock).
  await assert.rejects(() => runner.ensure(), /InvalidStateError/);
  assert.equal(attempts, 1);

  // Next request retries cleanly and succeeds, then memoizes the resolved value.
  const firstOk = await runner.ensure();
  assert.deepEqual(firstOk, { ms: 42, attempt: 2 });
  const cached = await runner.ensure();
  assert.strictEqual(cached, firstOk);
  assert.equal(attempts, 2);

  // Explicit reset (e.g. after _release) allows booting fresh again.
  runner.reset();
  const afterReset = await runner.ensure();
  assert.deepEqual(afterReset, { ms: 42, attempt: 3 });
  assert.equal(attempts, 3);
});
