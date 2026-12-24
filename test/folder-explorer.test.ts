import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCrumbs, clampPeekWidth, columnPath, folderItems, folderPreferences, folderUpdatedMap, latestUpdated, PEEK_WIDTH_DEFAULT, PEEK_WIDTH_MAX, PEEK_WIDTH_MIN, readPeekWidth, saveFolderPreference, savePeekWidth, visitFolder } from "../web/src/pages/notes/folder-explorer-model.ts";

const pages = [
  { title: "Chapter 10", kind: "page", updated: "2026-01-10" },
  { title: "Chapter 2", kind: "page", updated: "2026-01-02" },
  { title: "Café", kind: "folder", updated: "2026-01-02" },
];
const order = (sort: Parameters<typeof folderItems>[1], query = "") =>
  folderItems(pages, sort, query, n => n.title, n => n.kind, "en").map(n => n.title);

test("folder sorts are natural, newest-first or grouped by kind and preserve Notebook order", () => {
  assert.deepEqual(order("name"), ["Café", "Chapter 2", "Chapter 10"]);
  assert.deepEqual(order("modified"), ["Chapter 10", "Café", "Chapter 2"]);
  assert.deepEqual(order("kind"), ["Café", "Chapter 2", "Chapter 10"]);
  assert.deepEqual(order("notebook"), ["Chapter 10", "Chapter 2", "Café"]);
});

test("folder filtering normalizes Unicode and trims whitespace before sorting", () => {
  assert.deepEqual(order("name", "  CAFe\u0301 "), ["Café"]);
  assert.deepEqual(order("name", "aPT"), ["Chapter 2", "Chapter 10"]);
  assert.deepEqual(order("notebook", "missing"), []);
  assert.deepEqual(order("notebook", "  "), order("notebook"));
});

const root = { id: "root", parentId: null, kind: "folder" };
const sub = { id: "sub", parentId: "root", kind: "folder" };
const deep = { id: "deep", parentId: "sub", kind: "folder" };
const page = { id: "page", parentId: "sub", kind: "page" };

test("breadcrumbs tolerate missing parents and terminate on cycles", () => {
  const rows = [deep, root, sub];
  assert.deepEqual(buildCrumbs(rows, "deep"), [root, sub, deep]);
  assert.deepEqual(buildCrumbs([sub], "sub"), [sub]);
  assert.deepEqual(buildCrumbs(new Map(rows.map(n => [n.id, n])), null), []);
  const cycle = { ...sub, parentId: "deep" };
  assert.deepEqual(buildCrumbs([cycle, deep], "deep"), [cycle, deep]);
});

test("Miller columns stop at filtered, moved, unloaded or non-folder entries", () => {
  const children = (n: typeof sub) => n.id === "sub" ? [deep, page] : [];
  assert.deepEqual(columnPath([sub], ["sub", "deep"], children), [sub, deep]);
  assert.deepEqual(columnPath([], ["sub", "deep"], children), []);
  assert.deepEqual(columnPath([sub], ["sub", "page"], children), [sub]);
  assert.deepEqual(columnPath([sub], ["sub", "deep"], () => []), [sub]);
  assert.deepEqual(columnPath([sub], ["deep"], children), []);
});

test("folder history preserves forward visits on refresh and truncates them on a new branch", () => {
  let history = visitFolder({ ids: ["a"], index: 0 }, "b");
  history = { ...history, index: 0 };
  assert.equal(visitFolder(history, "a"), history);
  assert.deepEqual(visitFolder(history, "c"), { ids: ["a", "c"], index: 1 });
  for (let i = 0; i < 80; i++) history = visitFolder(history, String(i));
  assert.equal(history.ids.length, 50);
  assert.equal(history.ids[history.index], "79");
});

test("folder preferences validate saved choices, respect explicit toggles and handle blocked storage", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
  assert.equal(folderPreferences(storage, 979).peek, false);
  assert.deepEqual(folderPreferences(storage, 980), { view: "cards", sort: "notebook", peek: false });
  saveFolderPreference(storage, "view", "columns");
  saveFolderPreference(storage, "sort", "kind");
  saveFolderPreference(storage, "peek", true);
  assert.deepEqual(folderPreferences(storage, 390), { view: "columns", sort: "kind", peek: true });
  saveFolderPreference(storage, "peek", false);
  assert.equal(folderPreferences(storage, 1440).peek, false);
  for (const k of data.keys()) data.set(k, "invalid");
  assert.deepEqual(folderPreferences(storage, 390), { view: "cards", sort: "notebook", peek: false });
  const denied = () => { throw Error("blocked"); };
  assert.equal(folderPreferences({ getItem: denied }, 1200).peek, false);
  assert.equal(saveFolderPreference({ setItem: denied }, "peek", false), false);
});

test("folderUpdatedMap propagates the newest descendant timestamp, handles cycles, and includes loaded direct children", () => {
  const items = [
    { id: "team", parentId: null, kind: "folder", updated: "2026-12-14T09:54:57.121Z" },
    { id: "design", parentId: "team", kind: "folder", updated: "2026-12-23T00:13:18.867Z" },
    { id: "assets", parentId: "design", kind: "folder", updated: "2026-12-23T01:00:00.000Z" },
    { id: "spec", parentId: "assets", kind: "page", updated: "2026-12-24T07:13:37.177Z" },
    { id: "old", parentId: "team", kind: "page", updated: "2026-12-10T00:00:00.000Z" },
    { id: "cycA", parentId: "cycB", kind: "folder", updated: "2026-01-01T00:00:00.000Z" },
    { id: "cycB", parentId: "cycA", kind: "folder", updated: "2026-02-01T00:00:00.000Z" },
  ];
  const map = folderUpdatedMap(items);
  assert.equal(map.get("team"), "2026-12-24T07:13:37.177Z");
  assert.equal(map.get("design"), "2026-12-24T07:13:37.177Z");
  assert.equal(map.get("assets"), "2026-12-24T07:13:37.177Z");
  assert.equal(map.get("old"), "2026-12-10T00:00:00.000Z");
  assert.equal(map.get("cycA"), "2026-02-01T00:00:00.000Z");
  assert.equal(map.get("cycB"), "2026-02-01T00:00:00.000Z");

  // Loaded direct children (e.g. collapsed disk subfolder) advance the folder timestamp.
  const disk = { id: "fs:root/dir", parentId: "fs:root", kind: "folder", updated: "2026-12-01T00:00:00.000Z" };
  const child = { id: "fs:root/dir/file.md", parentId: "fs:root/dir", kind: "file", updated: "2026-12-24T08:00:00.000Z" };
  assert.equal(latestUpdated(disk, map, [child]), "2026-12-24T08:00:00.000Z");

  // Modified sort respects recursive updated timestamp provider.
  const sorted = folderItems(
    [items[4], items[1]],
    "modified",
    "",
    n => n.id,
    n => n.kind,
    "en",
    n => latestUpdated(n, map),
  );
  assert.deepEqual(sorted.map(n => n.id), ["design", "old"]);
});

test("Quick Peek width clamps to bounds, respects container width, and persists safely", () => {
  assert.equal(clampPeekWidth(100), PEEK_WIDTH_MIN);
  assert.equal(clampPeekWidth(1200), PEEK_WIDTH_MAX);
  assert.equal(clampPeekWidth(520, 700), Math.floor(700 * 0.62));
  assert.equal(clampPeekWidth(Number.NaN), PEEK_WIDTH_DEFAULT);
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
  assert.equal(readPeekWidth(storage), PEEK_WIDTH_DEFAULT);
  assert.equal(savePeekWidth(storage, 440), true);
  assert.equal(readPeekWidth(storage), 440);
  data.set("etude.notes.folder.peekWidth", "oops");
  assert.equal(readPeekWidth(storage), PEEK_WIDTH_DEFAULT);
  const denied = () => { throw Error("blocked"); };
  assert.equal(readPeekWidth({ getItem: denied }), PEEK_WIDTH_DEFAULT);
  assert.equal(savePeekWidth({ setItem: denied }, 400), false);
});
