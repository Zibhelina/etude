import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === "./transport") return { shortCircuit: true, url: new URL("../web/src/lib/transport.ts", import.meta.url).href };
    return next(id, context);
  },
});
const source = "../web/src/lib/sync.ts";
const { autoSync, syncStatus, STATUS_EVENT } = await import(source);
hooks.deregister();

test("auto-sync shares boot, wake and pending checks only until the full pull settles", async (t) => {
  const window = new EventTarget();
  const requests: string[] = [];
  let events = 0;
  window.addEventListener(STATUS_EVENT, () => events++);
  Object.assign(globalThis, { window, __etudeTransport: async (path: string, init: RequestInit) => {
    assert.equal(path, "/api/sync/auto");
    requests.push(String(init.body));
    return Response.json({ received: requests.length });
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); Reflect.deleteProperty(globalThis, "__etudeTransport"); });
  const results = await Promise.all([autoSync(), autoSync(), autoSync({ pendingOnly: true })]);
  assert.deepEqual(requests, ["{}"]);
  assert.equal(events, 1);
  assert.ok(results.every((result) => result.received === 1));
  assert.equal((await syncStatus()).received, 1);
  assert.equal((await autoSync()).received, 2);
});

test("a pending-only check never swallows a full pull, and failed pulls can retry", async (t) => {
  const requests: string[] = [];
  Object.assign(globalThis, { window: new EventTarget(), __etudeTransport: async (_path: string, init: RequestInit) => {
    requests.push(String(init.body));
    if (requests.length === 2) throw new Error("offline");
    return Response.json({ received: requests.length });
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); Reflect.deleteProperty(globalThis, "__etudeTransport"); });
  const [, pull] = await Promise.all([autoSync({ pendingOnly: true }), autoSync()]);
  assert.equal(pull, null);
  assert.equal((await autoSync()).received, 3);
  assert.deepEqual(requests, ['{"pendingOnly":true}', "{}", "{}"]);
});
