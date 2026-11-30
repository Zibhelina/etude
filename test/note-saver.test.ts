import { test } from "node:test";
import assert from "node:assert/strict";
import { NoteSaver, isRetryableSaveError, type SaveRequestOptions, type SaveState } from "../web/src/lib/note-saver.ts";

type FakeNote = { id: string; updated: string; title?: string; doc?: string; content?: string };
type FakePatch = { title?: string; doc?: string; content?: string };

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function httpError(status: number, message = `HTTP ${status}`) {
  return Object.assign(new Error(message), { status });
}

test("isRetryableSaveError: retries network, 5xx, 408, 409, 429; stops on other 4xx", () => {
  assert.equal(isRetryableSaveError(new Error("network down")), true);
  assert.equal(isRetryableSaveError(httpError(500)), true);
  assert.equal(isRetryableSaveError(httpError(503)), true);
  assert.equal(isRetryableSaveError(httpError(408)), true);
  assert.equal(isRetryableSaveError(httpError(409)), true);
  assert.equal(isRetryableSaveError(httpError(429)), true);
  assert.equal(isRetryableSaveError(httpError(400)), false);
  assert.equal(isRetryableSaveError(httpError(403)), false);
  assert.equal(isRetryableSaveError(httpError(404)), false);
  assert.equal(isRetryableSaveError(httpError(422)), false);
});

test("debounces and coalesces rapid edits into a single save", async () => {
  const calls: { id: string; patch: FakePatch & { base?: string } }[] = [];
  const states: SaveState[] = [];
  const saved: FakeNote[] = [];
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    save: async (id, patch) => {
      calls.push({ id, patch });
      return { id, updated: "u2", ...patch };
    },
    onSaved: (n) => saved.push(n),
    onStateChange: (s) => states.push(s),
  });
  saver.setTarget("p1");

  saver.queue({ title: "A" });
  saver.queue({ doc: "hello" });
  saver.queue({ title: "AB" });
  assert.equal(saver.state, "saving");
  assert.equal(saver.busy(), true);
  assert.equal(saver.has("p1"), true);
  assert.equal(calls.length, 0);

  await wait(55);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { id: "p1", patch: { title: "AB", doc: "hello" } });
  assert.equal(saved.length, 1);
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
  assert.equal(saver.has("p1"), false);
  assert.deepEqual(states, ["saving", "saved"]);
});

test("coalesces edits queued while a save is already in-flight without overlapping writes", async () => {
  const first = deferred<FakeNote>();
  const calls: { id: string; patch: FakePatch }[] = [];
  let inFlightNow = 0;
  let maxConcurrent = 0;

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 20,
    save: async (id, patch) => {
      inFlightNow++;
      maxConcurrent = Math.max(maxConcurrent, inFlightNow);
      calls.push({ id, patch });
      try {
        if (calls.length === 1) return await first.promise;
        return { id, updated: `u${calls.length}`, ...patch };
      } finally {
        inFlightNow--;
      }
    },
  });
  saver.setTarget("p1");

  saver.queue({ doc: "v1" });
  const fl = saver.flush();
  assert.equal(calls.length, 1);

  // Two edits arrive while the first write is still in flight.
  saver.queue({ doc: "v2" });
  saver.queue({ title: "Renamed" });
  assert.equal(calls.length, 1);

  first.resolve({ id: "p1", updated: "u1", doc: "v1" });
  await fl;
  // Second batch is still debounced, so state remains "saving".
  assert.equal(saver.state, "saving");
  assert.equal(saver.busy(), true);

  await wait(45);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { id: "p1", patch: { doc: "v2", title: "Renamed" } });
  assert.equal(maxConcurrent, 1);
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

test("handover on page switch flushes previous page while new page stays independent", async () => {
  const calls: { id: string; patch: FakePatch }[] = [];
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 40,
    save: async (id, patch) => {
      calls.push({ id, patch });
      return { id, updated: "u1", ...patch };
    },
  });
  saver.setTarget("p1");
  saver.queue({ doc: "page-1-body" });
  assert.equal(calls.length, 0);

  // Switching to p2 hands off p1 immediately and flushes it.
  saver.setTarget("p2");
  saver.queue({ doc: "page-2-body" });
  await wait(10);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { id: "p1", patch: { doc: "page-1-body" } });
  assert.equal(saver.has("p1"), false);
  assert.equal(saver.has("p2"), true);

  await wait(60);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { id: "p2", patch: { doc: "page-2-body" } });
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

test("409 conflict absorbs newer queued edits before calling conflict hook", async () => {
  const firstAttempt = deferred<FakeNote>();
  const savedCalls: { note: FakeNote; sent: FakePatch }[] = [];
  const seenPatches: FakePatch[] = [];
  let baseSent: string | undefined;

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    save: async (_id, patch) => {
      baseSent = patch.base;
      return await firstAttempt.promise;
    },
    getHooks: () => ({
      base: () => "2026-01-01T00:00:00Z",
      conflict: async (target, patch) => {
        seenPatches.push({ ...patch });
        return { id: target, updated: "2026-01-01T00:01:00Z", ...patch };
      },
    }),
    onSaved: (note, sent) => savedCalls.push({ note, sent: { ...sent } }),
  });
  saver.setTarget("p1");

  saver.queue({ doc: "draft-1" });
  const fl = saver.flush();
  // User edits again while the first request is in flight and about to return 409.
  saver.queue({ title: "New title", doc: "draft-2" });

  firstAttempt.reject(httpError(409, "conflict"));
  await fl;

  assert.equal(baseSent, "2026-01-01T00:00:00Z");
  assert.equal(seenPatches.length, 1);
  assert.deepEqual(seenPatches[0], { doc: "draft-2", title: "New title" });
  assert.equal(savedCalls.length, 1);
  assert.equal(savedCalls[0].note.updated, "2026-01-01T00:01:00Z");
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

test("background-page transient failure retries automatically via timer and succeeds", async () => {
  let attempts = 0;
  const errors: string[] = [];
  const saved: FakeNote[] = [];

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 20,
    retryMs: 20,
    maxRetries: 3,
    save: async (id, patch) => {
      attempts++;
      if (attempts < 3) throw httpError(503, "temporarily unavailable");
      return { id, updated: "u-ok", ...patch };
    },
    onSaved: (n) => saved.push(n),
    onError: (_e, target) => errors.push(target),
  });

  saver.setTarget("p1");
  saver.queue({ doc: "important" });
  // Switch away so p1 becomes a background handover save.
  saver.setTarget("p2");

  // First attempt fails immediately, schedules timer; saver stays busy while retrying.
  await wait(5);
  assert.equal(attempts, 1);
  assert.equal(saver.state, "saving");
  assert.equal(saver.busy(), true);
  assert.equal(saver.has("p1"), true);

  // Retries run automatically via timer: attempt 2 at ~20ms, attempt 3 at ~40ms more.
  await wait(120);
  assert.equal(attempts, 3);
  assert.equal(errors.length, 2);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, "p1");
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
  assert.equal(saver.has("p1"), false);
});

test("background-page transient failure settles to idle after max retries (never stuck in saving)", async () => {
  let attempts = 0;
  const states: SaveState[] = [];
  const errors: unknown[] = [];

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 15,
    retryMs: 15,
    maxRetries: 3,
    save: async () => {
      attempts++;
      throw new Error("offline");
    },
    onError: (e) => errors.push(e),
    onStateChange: (s) => states.push(s),
  });

  saver.setTarget("p1");
  saver.queue({ doc: "offline-edit" });
  saver.setTarget("p2");

  await wait(120);
  assert.equal(attempts, 3);
  assert.equal(errors.length, 3);
  // Must settle to "saved" (idle) with busy() === false so holdReload is never wedged.
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
  assert.equal(saver.has("p1"), false);
  assert.equal(states.at(-1), "saved");
});

test("non-retryable 4xx on background page drops immediately without retrying", async () => {
  let attempts = 0;
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 15,
    retryMs: 15,
    save: async () => {
      attempts++;
      throw httpError(403, "read only");
    },
  });

  saver.setTarget("p1");
  saver.queue({ doc: "blocked" });
  saver.setTarget("p2");

  await wait(60);
  assert.equal(attempts, 1);
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

test("active-page failure enters error state and preserves unsaved fields for subsequent edits", async () => {
  let fail = true;
  const sent: FakePatch[] = [];
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 15,
    save: async (id, patch) => {
      sent.push({ ...patch });
      if (fail) throw httpError(500, "boom");
      return { id, updated: "u2", ...patch };
    },
  });

  saver.setTarget("p1");
  saver.queue({ title: "Kept Title", doc: "v1" });
  await saver.flush();
  assert.equal(saver.state, "error");
  assert.equal(saver.busy(), true);

  fail = false;
  saver.queue({ doc: "v2" });
  await saver.flush();
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
  assert.deepEqual(sent[1], { title: "Kept Title", doc: "v2" });
});

test("dispose suppresses post-unmount state updates while completing final keepalive flush", async () => {
  const gate = deferred<FakeNote>();
  const states: SaveState[] = [];
  const reqOpts: (SaveRequestOptions | undefined)[] = [];

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 500,
    retryMs: 15,
    save: async (_id, _patch, opts) => {
      reqOpts.push(opts);
      return await gate.promise;
    },
    onStateChange: (s) => states.push(s),
  });

  saver.setTarget("p1");
  saver.queue({ doc: "closing-tab-edit" });
  assert.deepEqual(states, ["saving"]);

  const done = saver.dispose();
  assert.equal(reqOpts.length, 1);
  assert.deepEqual(reqOpts[0], { keepalive: true });

  // Further queue calls after dispose are ignored.
  saver.queue({ doc: "ignored" });

  gate.resolve({ id: "p1", updated: "u-final", doc: "closing-tab-edit" });
  await done;

  // No state updates fired after dispose().
  assert.deepEqual(states, ["saving"]);
});

test("full keepalive flush requested during an active handover retry also drains pending edits", async () => {
  const retryGate = deferred<FakeNote>();
  const calls: { id: string; patch: FakePatch; opts?: SaveRequestOptions }[] = [];
  let p1Attempts = 0;

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 200,
    retryMs: 20,
    save: async (id, patch, opts) => {
      calls.push({ id, patch: { ...patch }, opts });
      if (id === "p1") {
        p1Attempts++;
        if (p1Attempts === 1) throw httpError(503, "first fail");
        return await retryGate.promise;
      }
      return { id, updated: "u2", ...patch };
    },
  });

  saver.setTarget("p1");
  saver.queue({ doc: "bg-doc" });
  saver.setTarget("p2");
  await wait(5);
  assert.equal(p1Attempts, 1);

  // Queue an edit on p2, then wait for p1's handoverOnly retry timer to start.
  saver.queue({ doc: "active-doc" });
  await wait(30);
  assert.equal(p1Attempts, 2);

  // Page hides mid-retry: flush({ keepalive: true }) must upgrade the active loop to also flush p2.
  const fl = saver.flush({ keepalive: true });
  retryGate.resolve({ id: "p1", updated: "u1", doc: "bg-doc" });
  await fl;

  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2], { id: "p2", patch: { doc: "active-doc" }, opts: { keepalive: true } });
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

test("dispose cancels pending retry timer so no retries fire after unmount", async () => {
  let attempts = 0;
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 15,
    retryMs: 25,
    maxRetries: 3,
    save: async () => {
      attempts++;
      throw httpError(503, "down");
    },
  });

  saver.setTarget("p1");
  saver.queue({ doc: "bg" });
  saver.setTarget("p2");
  await wait(5);
  assert.equal(attempts, 1);

  // Dispose flushes once with keepalive (attempt 2) and must NOT schedule attempt 3.
  await saver.dispose();
  assert.equal(attempts, 2);

  await wait(80);
  assert.equal(attempts, 2);
});

test("fileConflict hook handles local file 409 and repending updates queued patches", async () => {
  let fileBaseSent: string | undefined;
  const seenContent: string[] = [];
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    save: async (id, patch) => {
      fileBaseSent = patch.base;
      if (patch.content === "v1") throw httpError(409, "disk changed");
      return { id, updated: "t2", ...patch };
    },
    getHooks: () => ({
      fileBase: () => "t1",
      fileConflict: async (target, patch) => {
        seenContent.push(String(patch.content));
        return { id: target, updated: "t2", content: "merged" };
      },
    }),
  });

  saver.setTarget("fs:a/file.md");
  saver.queue({ content: "v1" });
  saver.repending({ title: "file.md" }, "fs:a/file.md");
  await saver.flush();

  assert.equal(fileBaseSent, "t1");
  assert.deepEqual(seenContent, ["v1"]);
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

