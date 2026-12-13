import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { transformSync } from "rolldown/experimental";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import { NoteTaskItem } from "../web/src/editor/note-task-item.ts";
import { NoteSaver } from "../web/src/lib/note-saver.ts";
import { merge3 } from "../src/core/doc-merge.ts";

const noop = () => {};
const dom = new JSDOM("<!doctype html><main></main>", { url: "https://example.test/" });
const { window } = dom;
Object.assign(globalThis, {
  window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true,
  getComputedStyle: window.getComputedStyle, requestAnimationFrame: noop, cancelAnimationFrame: noop,
});
test.after(() => window.close());

// Exercise the UI callbacks with controlled transports, without starting a browser or a collection.
function webFunction(file: string, name: string, end: string, deps: Record<string, unknown> = {}) {
  const source = readFileSync(new URL("../web/src/" + file, import.meta.url), "utf8");
  const start = source.indexOf("function " + name + "(");
  const stop = source.indexOf(end, start);
  assert.ok(start >= 0 && stop > start, name);
  const code = source.slice(start - (source.slice(start - 6, start) === "async " ? 6 : 0), stop);
  const js = transformSync(file, code, { lang: "tsx", jsx: { runtime: "classic" } }).code;
  const bindings = { React, ...Object.fromEntries(Object.entries(React).filter(([k]) => k.startsWith("use"))), ...deps };
  return Function(...Object.keys(bindings), js + "\nreturn " + name)(...Object.values(bindings));
}

type Patch = { content?: string; doc?: string; scene?: string };
test("syncing the selected note URL on return from another screen preserves the restored viewport", () => {
  const viewport = {
    scrollX: 0, scrollY: 5304,
    scrollTo({ top }: { top: number }) { this.scrollY = top; },
  };
  const sync = webFunction("pages/notes.tsx", "syncNotebookUrl", "const IMAGE =", {
    window: viewport, navigate: (path: string) => {
      assert.equal(path, "/notes?id=a%2Fb");
      viewport.scrollY = 0;
    },
  });
  sync("a/b");
  assert.equal(viewport.scrollY, 5304);
});

test("a full flush during a failed write's handover still saves the last keystroke", async () => {
  const first = Promise.withResolvers<null>();
  const second = Promise.withResolvers<null>();
  const writes: unknown[] = [];
  const saver = new NoteSaver<never, Patch>({
    save: (id, patch, options) => {
      writes.push([id, patch.content, !!options?.keepalive]);
      return writes.length === 1 ? first.promise : second.promise;
    },
  });
  saver.setTarget("a");
  saver.queue({ content: "old" });
  const writing = saver.flush();
  saver.queue({ content: "background" }, "b");
  first.reject(new Error("offline"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  saver.queue({ content: "new" });
  const closing = saver.dispose();
  second.resolve(null);
  await Promise.all([writing, closing]);
  assert.deepEqual(writes, [["a", "old", false], ["b", "background", false], ["a", "new", true]]);
  assert.equal(saver.busy(), false);
});

test("edits during a conflict read survive a tab switch and a three-way file merge", async () => {
  const reading = Promise.withResolvers<void>();
  const fetched = Promise.withResolvers<string>();
  let written = "";
  const saver = new NoteSaver<never, Patch>({
    save: async () => { throw Object.assign(new Error("changed"), { status: 409 }); },
    getHooks: () => ({
      fileConflict: async (_, patch, absorbLatest) => {
        reading.resolve();
        const external = await fetched.promise;
        absorbLatest();
        written = merge3(["old", "middle", "end"], patch.content!.split("\n"), external.split("\n")).result.join("\n");
        return null;
      },
    }),
  });
  saver.setTarget("file");
  saver.queue({ content: "edited\nmiddle\nend" });
  const job = saver.flush();
  await reading.promise;
  saver.queue({ content: "latest\nmiddle\nend" });
  saver.setTarget("next");
  fetched.resolve("old\nmiddle\nexternal");
  await job;
  assert.equal(written, "latest\nmiddle\nexternal");
  assert.equal(saver.busy(), false);
});

test("an image finishing after pane teardown saves only the latest canvas snapshot", async () => {
  const writes: unknown[] = [];
  const saver = new NoteSaver<never, Patch>({
    save: async (id, patch, opts) => { writes.push([id, patch.scene, opts?.keepalive]); return null; },
  });
  saver.setTarget("board");
  const upload = Promise.withResolvers<string>();
  const useSceneSaver = webFunction("editor/canvas-board.tsx", "useSceneSaver", "export interface CanvasBoardProps", {
    uploading: new Map(), storePicture: () => upload.promise,
  });
  const root = createRoot(window.document.querySelector("main")!);
  let change: (scene: unknown) => void;
  function Board() {
    change = useSceneSaver(null, (scene: any) => saver.queue({ scene: scene.elements[0].version }, "board"), "board");
    return null;
  }
  await act(() => root.render(React.createElement(Board)));
  const files = { pic: { dataURL: "data:,pic", mimeType: "image/png" } };
  const draw = (version: number) => change({ elements: [{ type: "image", id: "x", fileId: "pic", version }], appState: {}, files });
  draw(1);
  await Promise.resolve();
  draw(2);
  await act(() => root.unmount());
  await saver.dispose();
  saver.queue({ content: "stale" }, "board");
  upload.resolve("pic.png");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, [["board", 2, true]]);
});

test("an unrelated canvas edit survives a failed image upload without retrying on mouse movement", async () => {
  const writes: object[] = [];
  let attempts = 0;
  const useSceneSaver = webFunction("editor/canvas-board.tsx", "useSceneSaver", "export interface CanvasBoardProps", {
    uploading: new Map(), storePicture: async () => { attempts++; throw new Error("offline"); },
    toast: { error: noop }, t: String,
  });
  const root = createRoot(window.document.querySelector("main")!);
  let change!: (scene: object) => void;
  function Board() {
    change = useSceneSaver(null, (scene: any) => writes.push(scene.elements[0]), "b");
    return null;
  }
  await act(() => root.render(React.createElement(Board)));
  const box = { id: "a", type: "rectangle", version: 2 };
  const scene = { elements: [box, { id: "x", type: "image", fileId: "pic" }], appState: {}, files: { pic: { dataURL: "data:,x" } } };
  change(scene);
  await new Promise<void>((resolve) => setImmediate(resolve));
  change(scene);
  await act(() => root.unmount());
  assert.equal(attempts, 1);
  assert.deepEqual(writes, [box]);
});

test("closing an HTML block before the preview timer fires keeps the final edit", async () => {
  const root = createRoot(window.document.querySelector("main")!);
  let edit!: (html: string) => void;
  const Html = webFunction("editor/note-embed.tsx", "HtmlView", "export function videoPlayer", {
    NodeViewWrapper: "div", Code2: "i", RotateCw: "i", FullButton: () => null, WidgetFrame: () => null,
    useI18n: () => ({ t: String }), useResizable: () => ({}), useWidgetRoom: () => ({}), cn: noop, STARTER: "",
    AnyCodeEditor: (props: any) => { edit = props.onChange; return null; },
  });
  const attrs = { html: "" };
  await act(() => root.render(React.createElement(Html, {
    node: { attrs }, editor: { isEditable: true }, updateAttributes: (patch: object) => Object.assign(attrs, patch),
  })));
  await act(() => { edit("<p>last</p>"); root.unmount(); });
  assert.equal(attrs.html, "<p>last</p>");
});

test("a PDF page releases its offscreen bitmap, retains searchable text and repaints on return", async () => {
  const main = window.document.querySelector("main")!;
  const root = createRoot(main);
  let visibility!: (v: boolean) => void;
  const Page = webFunction("editor/note-embed.tsx", "PdfPage", "const pdfMetaCache", {
    IntersectionObserver: class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { visibility = (v) => cb([{ isIntersecting: v }]); }
      observe() {}
      disconnect() {}
    },
  });
  const doc = { getPage: async () => ({
    getViewport: () => ({ width: 42, height: 60 }), render: () => ({ promise: Promise.resolve() }), streamTextContent: noop,
  }) };
  const pdfjs = { TextLayer: class {
    constructor({ container }: { container: HTMLElement }) { container.textContent = "page"; }
    async render() {}
  } };
  await act(() => root.render(React.createElement(Page, { doc, pdfjs, n: 1, scale: 1, ratio: 1.4 })));
  try {
    await act(async () => visibility(true));
    const first = main.querySelector("canvas")!;
    assert.equal(first.width, 42);
    await act(async () => visibility(false));
    assert.equal(first.width, 0);
    assert.equal(main.querySelector("canvas"), null);
    assert.equal(main.textContent, "page");
    await act(async () => visibility(true));
    assert.equal(main.querySelector("canvas")!.width, 42);
  } finally {
    await act(() => root.unmount());
  }
});

test("task controls reflect partial and read-only state after editing", async () => {
  const editor = new Editor({
    element: window.document.body.appendChild(window.document.createElement("div")),
    extensions: [StarterKit, TaskList, NoteTaskItem],
    content: { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", content: [{ type: "paragraph" }] }] }] },
  });
  try {
    const box = editor.view.dom.querySelector("input")!;
    box.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, altKey: true }));
    await Promise.resolve();
    assert.equal(box.indeterminate, true);
    box.click();
    assert.equal(box.checked, true);
    editor.setEditable(false);
    box.click();
    assert.equal(box.getAttribute("aria-checked"), "true");
    assert.equal(box.checked, true);
  } finally {
    editor.destroy();
  }
});

test("dropping several images preserves order and respects a mid-upload read-only change", async () => {
  const insertImages = webFunction("editor/note-editor.tsx", "insertImages", "import { Bold", {
    api: { uploadMedia: async (file: File) => ({ url: file.name }) },
  });
  const drawn: string[] = [];
  const editor = {
    isEditable: true, state: { doc: { content: { size: 1 } } },
    chain: () => ({
      focus() { return this; },
      insertContentAt(i: number, nodes: any) {
        drawn.splice(i, 0, ...[nodes].flat().map((node) => node.attrs.src));
        return { run: noop };
      },
    }),
  };
  const files = [{ name: "1.png" }, { name: "2.png" }];
  await insertImages(editor, files, 0);
  const pending = insertImages(editor, files.slice(1), 0);
  editor.isEditable = false;
  await pending;
  assert.deepEqual(drawn, ["1.png", "2.png"]);
});

test("archive undo retains later edits and does not duplicate manually restored cards", () => {
  const restore = webFunction("editor/kanban-board.tsx", "restoreArchive", "export interface KanbanFilter", { clone: structuredClone });
  const original = { id: "a", cards: ["1", "2"] };
  const edited = { columns: [{ id: "b", cards: ["1", "3"] }], archived: ["2", "4"] };
  const next = restore(edited, original, 0);
  assert.deepEqual(next.columns, [{ id: "a", cards: ["2"] }, ...edited.columns]);
  assert.deepEqual(next.archived, ["4"]);
  assert.equal(restore(next, original, 0, "1"), next);
  assert.deepEqual(restore(edited, { id: "b", cards: ["1", "2"] }, 0, "2").columns[0].cards, ["1", "2", "3"]);
});
