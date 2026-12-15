import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import { transformSync } from "rolldown/experimental";
import { Etude } from "../src/core/engine.ts";

const source = readFileSync(new URL("../web/src/editor/database/index.tsx", import.meta.url), "utf8");
const hook = transformSync("related.tsx", source.slice(source.indexOf("function useRelated"), source.indexOf("function isBlank")), { lang: "tsx" }).code;
const target = { id: "target", updated: "1", archived: false, database: { properties: [] } };

// Run the real effect with an explicit poll clock and independently controlled responses.
function relations(t: TestContext, id = target.id, services?: object) {
  const owner = { id: "owner", database: { properties: [{ type: "relation", databaseId: id }] } };
  const events = new EventTarget();
  const loaded = Promise.withResolvers<void>();
  let state: unknown;
  let cleanup: (() => void) | undefined;
  let poll!: () => Promise<void>;
  const api = {
    note: async () => target,
    noteStamp: async () => ({ updated: "2", archived: false }),
    notesTreeStamp: async () => ({ stamp: "tree" }),
    notes: async () => [target],
  };
  const bindings = {
    api: services ?? api, document: { hidden: false }, window: events, DATABASE_CHANGED: "changed",
    isFsId: () => false,
    setInterval: (fn: typeof poll) => { poll = fn; return 1; }, clearInterval: () => {},
    useState: () => [state, (value: unknown) => { state = value; loaded.resolve(); }],
    useEffect: (start: () => () => void) => { cleanup ??= start(); },
    useMemo: (make: () => unknown) => make(),
  };
  const related = Function(...Object.keys(bindings), hook + "\nreturn useRelated")(...Object.values(bindings));
  const read = () => related(owner)[id];
  const change = (patch: object) => events.dispatchEvent(new CustomEvent("changed", { detail: { note: { ...target, ...patch } } }));
  t.after(() => cleanup?.());
  return { api, read, change, loaded: loaded.promise, poll: () => poll() };
}

for (const patch of [{ archived: true }, { database: undefined }]) {
  test(`a stale relation GET cannot restore ${patch.archived ? "an archived" : "a removed"} target`, async t => {
    const { api, read, change, loaded, poll } = relations(t);
    read();
    await loaded;
    assert.equal(read(), target.database);
    const started = Promise.withResolvers<void>();
    const stale = Promise.withResolvers<typeof target>();
    api.note = () => { started.resolve(); return stale.promise; };
    const refresh = poll();
    await started.promise;
    change(patch);
    assert.equal(read(), undefined);
    stale.resolve(target);
    await refresh;
    assert.equal(read(), undefined);
  });
}

test("a relation event supersedes the initial GET and a late failed stamp", async t => {
  const { api, read, change, poll } = relations(t);
  const first = Promise.withResolvers<typeof target>();
  const startedGet = Promise.withResolvers<void>();
  api.note = () => { startedGet.resolve(); return first.promise; };
  read();
  await startedGet.promise;
  change({ archived: true });
  first.resolve(target);
  await first.promise;
  assert.equal(read(), undefined);
  const latest = { properties: [] };
  change({ database: latest });
  assert.equal(read(), latest);
  const started = Promise.withResolvers<void>();
  const stamp = Promise.withResolvers<typeof target>();
  api.noteStamp = () => { started.resolve(); return stamp.promise; };
  const refresh = poll();
  await started.promise;
  change({ database: target.database });
  stamp.reject(new Error("offline"));
  await refresh;
  assert.equal(read(), target.database);
});

test("relation polling evicts archived targets even when the body stamp is unchanged", async t => {
  const { api, read, loaded, poll } = relations(t);
  read();
  await loaded;
  assert.equal(read(), target.database);
  api.noteStamp = async () => ({ updated: target.updated, archived: true });
  await poll();
  assert.equal(read(), undefined);
});

test("archive and restore invalidate relations without a body edit in the collection", async t => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const { id, database } = e.notes.create({ kind: "database", title: "Target" });
  const { read, loaded, poll } = relations(t, id, {
    note: async (key: string) => e.notes.get(key),
    noteStamp: async (key: string) => e.notes.stamp(key),
    notesTreeStamp: async () => ({ stamp: e.notes.treeStamp() }),
    notes: async () => e.notes.list(),
  });
  read();
  await loaded;
  assert.deepEqual(read(), database);
  e.notes.setArchived(id, true);
  await poll();
  assert.equal(read(), undefined);
  e.notes.setArchived(id, false);
  await poll();
  assert.deepEqual(read(), database);
});
