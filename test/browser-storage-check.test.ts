// The web app checks for OPFS before starting: a Firefox private window (or blocked site data) gets an
// explanation instead of "SecurityError: Security error when calling GetDirectory" on every screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storageProblem } from "../src/browser/storage-check.ts";

const securityError = () => Object.assign(new Error("Security error when calling GetDirectory"), { name: "SecurityError" });

test("storageProblem: storage that opens is fine", async () => {
  assert.equal(await storageProblem({ getDirectory: async () => ({}) }), null);
});

test("storageProblem: a SecurityError (private window, site data blocked) is 'blocked'", async () => {
  assert.equal(await storageProblem({ getDirectory: async () => { throw securityError(); } }), "blocked");
});

test("storageProblem: WebKit storage unavailable after retry, or a transient failure", async () => {
  for (const recovers of [true, false]) {
    let calls = 0;
    const problem = await storageProblem({ getDirectory: async () => {
      calls++;
      if (recovers && calls === 2) return {};
      throw new DOMException("Could not open directory", "UnknownError");
    } });
    assert.equal(problem, recovers ? null : "unavailable");
    assert.equal(calls, 2);
  }
});

test("storageProblem: no OPFS at all is 'unsupported'", async () => {
  assert.equal(await storageProblem(undefined), "unsupported");
  assert.equal(await storageProblem({}), "unsupported");
});

test("storageProblem: other failures are left for the app to show", async () => {
  assert.equal(await storageProblem({ getDirectory: async () => { throw new TypeError("boom"); } }), null);
});

test("the app checks storage before it starts the core", () => {
  const main = readFileSync(new URL("../src/browser/app-main.ts", import.meta.url), "utf8");
  const check = main.indexOf("await storageProblem()");
  assert.ok(check > 0, "app-main.ts calls storageProblem");
  assert.ok(check < main.indexOf("startCore("), "before startCore");
  assert.ok(check < main.indexOf('import("../../web/src/main.tsx")'), "before the app loads");
});
