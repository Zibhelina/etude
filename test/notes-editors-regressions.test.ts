import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EditorSelection, EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Schema } from "@tiptap/pm/model";
import { EditorState as PMEditorState, NodeSelection } from "@tiptap/pm/state";
import { NoteSaver, type SaveRequestOptions } from "../web/src/lib/note-saver.ts";
import { runFrameHtml } from "../src/core/run-frame.ts";
import { stampScriptNonce } from "../web/src/lib/frame-nonce.ts";
const importWeb = (spec: string): Promise<any> => import(spec);

// Register a minimal ESM hook so tests can import Vite-aliased (`@/`) and TSX web modules directly in Node.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const webSrc = resolve(repoRoot, "web/src");
const rolldown = await import("rolldown/experimental");

if (typeof (globalThis as any).location === "undefined") {
  (globalThis as any).location = {
    pathname: "/notes",
    search: "",
    hash: "",
    origin: "http://127.0.0.1:4610",
    href: "http://127.0.0.1:4610/notes",
  };
}
if (typeof (globalThis as any).window === "undefined") {
  (globalThis as any).window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    location: (globalThis as any).location,
  };
}

function resolveWebFile(base: string): string | null {
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const p = base + ext;
    if (existsSync(p) && statSync(p).isFile()) return pathToFileURL(p).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.includes("?url")) return { url: 'data:text/javascript,export default "";', shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const hit = resolveWebFile(resolve(webSrc, specifier.slice(2)));
      if (hit) return { url: hit, shortCircuit: true };
    }
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const hit = resolveWebFile(resolve(dirname(fileURLToPath(context.parentURL)), specifier));
      if (hit) return { url: hit, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (url.endsWith(".json")) {
      return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
    }
    if (url.startsWith("file:") && (url.endsWith(".tsx") || (url.endsWith(".ts") && fileURLToPath(url).startsWith(webSrc)))) {
      const filePath = fileURLToPath(url);
      const raw = readFileSync(filePath, "utf8")
        .replace(/\bimport\.meta\.env\b/g, "({})")
        .replace(/\bimport\.meta\.glob(?:\s*<[^>]*>)?\s*\(/g, "(() => ({}))(");
      const out = rolldown.transformSync(filePath, raw, {
        lang: filePath.endsWith(".tsx") ? "tsx" : "ts",
        jsx: { runtime: "automatic" },
      });
      return { format: "module", source: out.code, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const {
  clearLatestBoard,
  kanbanChanged,
  latestBoard,
  markBoardSaved,
  syncLatestBoard,
} = await importWeb("../web/src/editor/kanban-events.ts");
const mediaPasteMod = await importWeb("../web/src/lib/media-paste.ts");
const markdownFileMod = await importWeb("../web/src/editor/markdown-file.ts");
const noteEmbedMod = await importWeb("../web/src/editor/note-embed.tsx");
const noteLinkMod = await importWeb("../web/src/editor/note-link.tsx");
const noteMathMod = await importWeb("../web/src/editor/note-math.tsx");
const noteBlockselMod = await importWeb("../web/src/editor/note-blocksel.ts");

type FakeNote = { id: string; updated: string; title?: string; doc?: string; scene?: string };
type FakePatch = { title?: string; doc?: string; scene?: string };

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
function fakeTransfer(opts: { files?: File[]; data?: Record<string, string> }): DataTransfer {
  const map = opts.data ?? {};
  return {
    files: (opts.files ?? []) as unknown as FileList,
    getData: (type: string) => map[type] ?? "",
  } as DataTransfer;
}
function makeBoard(cardTitle: string) {
  return {
    columns: [{ id: "c1", name: "Todo", color: "blue" as const, limit: null, done: false, cards: ["k1"] }],
    cards: {
      k1: {
        id: "k1",
        title: cardTitle,
        labels: [],
        due: null,
        cover: null,
        doc: { type: "doc" as const, content: [] },
        created: "2026-01-01T00:00:00Z",
        updated: "2026-01-01T00:00:00Z",
      },
    },
    labels: [],
    archived: [],
  };
}

// ------------------------------------------------------------------ P0-11

test("P0-11: NoteSaver.queue(patch, targetId) routes non-active targets to handover without overwriting active target", async () => {
  const calls: { id: string; patch: FakePatch }[] = [];
  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 60,
    save: async (id, patch) => {
      calls.push({ id, patch: { ...patch } });
      return { id, updated: `u-${calls.length}`, ...patch };
    },
  });

  saver.setTarget("canvas-a");
  // Switch to canvas-b and start editing canvas-b (debounced).
  saver.setTarget("canvas-b");
  saver.queue({ scene: "scene-b" }, "canvas-b");

  // Async media upload from canvas-a completes after switching to canvas-b.
  saver.queue({ scene: "scene-a-with-image" }, "canvas-a");

  await wait(15);
  // canvas-a flushes immediately via handover; canvas-b stays debounced and untouched by canvas-a.
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { id: "canvas-a", patch: { scene: "scene-a-with-image" } });
  assert.equal(saver.has("canvas-a"), false);
  assert.equal(saver.has("canvas-b"), true);

  await wait(80);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { id: "canvas-b", patch: { scene: "scene-b" } });
  assert.equal(saver.busy(), false);

  // Also works when currentId is null (e.g., switched to a Start tab before async upload resolved).
  saver.setTarget(null);
  saver.queue({ scene: "scene-a-late" }, "canvas-a");
  await wait(15);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2], { id: "canvas-a", patch: { scene: "scene-a-late" } });
});

// ------------------------------------------------------------------ P1-34

test("P1-34: NoteSaver.flush merges failed handover patch into newer queued patch and never retries stale patch after success", async () => {
  const firstAttempt = deferred<FakeNote>();
  const calls: { id: string; patch: FakePatch; opts?: SaveRequestOptions }[] = [];
  let attempt = 0;

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    retryMs: 20,
    maxRetries: 3,
    save: async (id, patch, opts) => {
      attempt++;
      calls.push({ id, patch: { ...patch }, opts });
      if (attempt === 1) return await firstAttempt.promise;
      return { id, updated: `u${attempt}`, ...patch };
    },
  });

  saver.setTarget("n1");
  saver.queue({ title: "Kept Title", doc: "v1" }, "n1");
  // Switch away so n1 starts flushing as handover.
  saver.setTarget("n2");
  assert.equal(calls.length, 1);

  // While p1 is in-flight, a newer patch p2 arrives for n1.
  saver.queue({ doc: "v2" }, "n1");

  // p1 fails transiently (503). It must merge into p2 instead of pushing a stale retry behind p2.
  firstAttempt.reject(httpError(503, "transient"));
  await wait(80);

  assert.equal(calls.length, 2, "must not fire a 3rd stale retry after merged p2 succeeded");
  assert.deepEqual(calls[1].patch, { title: "Kept Title", doc: "v2" });
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
  assert.equal(saver.has("n1"), false);
});

test("P1-34: failed patch for noteA merges into newer noteA patch arriving while noteB is saving", async () => {
  const n1Fail = deferred<FakeNote>();
  const n2Gate = deferred<FakeNote>();
  const calls: { id: string; patch: FakePatch }[] = [];

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    retryMs: 20,
    maxRetries: 3,
    save: async (id, patch) => {
      calls.push({ id, patch: { ...patch } });
      if (calls.length === 1) return await n1Fail.promise;
      if (id === "n2") return await n2Gate.promise;
      return { id, updated: `u${calls.length}`, ...patch };
    },
  });

  saver.setTarget("n1");
  saver.queue({ title: "T1", doc: "v1" }, "n1");
  saver.setTarget("n2"); // starts n1 handover
  saver.queue({ doc: "b1" }, "n2");
  saver.setTarget("n3"); // pushes n2 into handover behind n1

  // n1 fails while handover only has n2 (no newer n1 yet) -> goes into failed list.
  n1Fail.reject(httpError(503, "blip"));
  await wait(10);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].id, "n2");
  assert.equal(saver.has("n1"), true, "n1 stays tracked while waiting in failedInFlush");

  // While n2 is saving, a newer edit for n1 arrives.
  saver.queue({ doc: "v2" }, "n1");
  n2Gate.resolve({ id: "n2", updated: "ub1", doc: "b1" });

  await wait(80);
  assert.equal(calls.length, 3, "only merged n1 write should run; no stale v1 retry");
  assert.deepEqual(calls[2], { id: "n1", patch: { title: "T1", doc: "v2" } });
  assert.equal(saver.state, "saved");
  assert.equal(saver.busy(), false);
});

// ------------------------------------------------------------------ P1-35

test("P1-35: NoteSaver.has and hasKey inside onSaved reflect only truly newer pending edits", async () => {
  const gate = deferred<FakeNote>();
  const observations: { id: string; has: boolean; hasDoc: boolean; hasTitle: boolean }[] = [];
  let n = 0;

  const saver = new NoteSaver<FakeNote, FakePatch>({
    debounceMs: 25,
    save: async (id, patch) => {
      n++;
      if (n === 1) return await gate.promise;
      return { id, updated: `u${n}`, ...patch };
    },
    onSaved: (note) => {
      observations.push({
        id: note.id,
        has: saver.has(note.id),
        hasDoc: saver.hasKey(note.id, "doc"),
        hasTitle: saver.hasKey(note.id, "title"),
      });
    },
  });

  saver.setTarget("p1");
  saver.queue({ doc: "v1" }, "p1");
  const fl = saver.flush();
  // Newer doc edit arrives while v1 is in-flight.
  saver.queue({ doc: "v2" }, "p1");

  gate.resolve({ id: "p1", updated: "u1", doc: "v1" });
  await fl;
  assert.deepEqual(observations[0], { id: "p1", has: true, hasDoc: true, hasTitle: false });

  await wait(50);
  assert.deepEqual(observations[1], { id: "p1", has: false, hasDoc: false, hasTitle: false });
});

// ------------------------------------------------------------------ P1-37

test("P1-37: kanban-events LATEST respects server freshness and dirty state", () => {
  clearLatestBoard();
  const b1 = makeBoard("Local v1");
  const b2 = makeBoard("Server v2");
  const b0 = makeBoard("Stale v0");

  // Local edit on top of T1 -> dirty, so mounting with server T1 still sees local unsaved edit.
  kanbanChanged("kb1", b1, "portal-1", { updated: "2026-01-01T00:01:00Z", dirty: true });
  assert.equal(latestBoard("kb1", "2026-01-01T00:01:00Z")?.cards.k1.title, "Local v1");

  // Once saved at T2, LATEST becomes clean at T2.
  markBoardSaved("kb1", "2026-01-01T00:02:00Z", b1);
  assert.equal(latestBoard("kb1", "2026-01-01T00:02:00Z")?.cards.k1.title, "Local v1");

  // Server moves ahead externally to T3 -> latestBoard must NOT return stale T2 board!
  assert.equal(latestBoard("kb1", "2026-01-01T00:03:00Z"), undefined);

  // syncLatestBoard updates LATEST when server fetches T3, and rejects older T0.
  assert.equal(syncLatestBoard("kb1", b2, "2026-01-01T00:03:00Z"), true);
  assert.equal(latestBoard("kb1", "2026-01-01T00:03:00Z")?.cards.k1.title, "Server v2");
  assert.equal(syncLatestBoard("kb1", b0, "2026-01-01T00:00:30Z"), false);
  assert.equal(latestBoard("kb1", "2026-01-01T00:03:00Z")?.cards.k1.title, "Server v2");

  // Active dirty edit on T3 is not clobbered by a re-fetch of T3, but IS superseded by strictly newer T4.
  kanbanChanged("kb1", b1, "view-1", { updated: "2026-01-01T00:03:00Z", dirty: true });
  assert.equal(syncLatestBoard("kb1", b2, "2026-01-01T00:03:00Z"), false);
  assert.equal(latestBoard("kb1", "2026-01-01T00:03:00Z")?.cards.k1.title, "Local v1");
  assert.equal(latestBoard("kb1", "2026-01-01T00:04:00Z"), undefined);
  assert.equal(syncLatestBoard("kb1", b2, "2026-01-01T00:04:00Z"), true);
  assert.equal(latestBoard("kb1", "2026-01-01T00:04:00Z")?.cards.k1.title, "Server v2");

  clearLatestBoard();
});

// ------------------------------------------------------------------ P1-38

test("P1-38: serverless code runner stamps CSP nonce onto runFrameHtml", () => {
  const stamped = stampScriptNonce(runFrameHtml(null), "NONCE_ABC123");
  assert.match(stamped, /<script nonce="NONCE_ABC123">/);
  const src = readFileSync(resolve(webSrc, "editor/note-run.ts"), "utf8");
  assert.match(src, /stampScriptNonce\(runFrameHtml\(null\),\s*currentFrameNonce\(\)\)/);
});

// ------------------------------------------------------------------ P1-39

test("P1-39: markdown-file richMarkdownDrawing never throws RangeError on empty-alias wiki links", () => {
  const { noteSyntax, richMarkdownDrawing } = markdownFileMod;
  const samples = [
    "before [[foo|]] after",
    "before [[|]] after",
    "before [[foo|   ]] after",
    "before [[ | ]] after",
    "before [[foo|bar]] and [[plain]] after",
    "- [x]",
  ];
  const draw = richMarkdownDrawing({});
  for (const text of samples) {
    const state = EditorState.create({
      doc: text,
      extensions: [markdown({ base: markdownLanguage, extensions: [noteSyntax] })],
    });
    const tree = ensureSyntaxTree(state, state.doc.length, 100)!;
    const decos: any[] = [];
    const cx = {
      state,
      doc: state.doc,
      push: (...d: any[]) => decos.push(...d),
      touches: () => false,
      lineActive: () => false,
      focused: false,
    };
    assert.doesNotThrow(() => {
      tree.iterate({
        enter(node) {
          return draw(node, cx);
        },
      });
    }, `must not throw on: ${text}`);
    for (const r of decos) {
      if (r.value.spec?.class && !r.value.spec?.widget) {
        assert.ok(r.to > r.from, `empty mark range [${r.from}, ${r.to}] for: ${text}`);
      }
    }
  }
  // Specifically verify `[[foo|]]` keeps `foo` visible as a wiki link mark (range 0..8 -> visible 2..5).
  const state = EditorState.create({
    doc: "[[foo|]]",
    extensions: [markdown({ base: markdownLanguage, extensions: [noteSyntax] })],
  });
  const decos: any[] = [];
  ensureSyntaxTree(state, state.doc.length, 100)!.iterate({
    enter(node) {
      return draw(node, {
        state,
        doc: state.doc,
        push: (...d: any[]) => decos.push(...d),
        touches: () => false,
        lineActive: () => false,
        focused: false,
      });
    },
  });
  const wikiMark = decos.find((d) => String(d.value.spec?.class ?? "").includes("cm-md-wiki"));
  assert.ok(wikiMark, "expected fallback wiki mark for [[foo|]]");
  assert.equal(state.doc.sliceString(wikiMark.from, wikiMark.to), "foo");
});

// ------------------------------------------------------------------ P2-28

test("P2-28: htmlDoc / injectHtmlHead never injects CSP inside HTML comments or after script/body", () => {
  const { htmlDoc, injectHtmlHead } = noteEmbedMod;
  const marker = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">';

  // 1. Comment containing fake <head> before real <head>
  const commented = "<!doctype html><!-- <head> --><html><head><script>run()</script></head><body>ok</body></html>";
  const out1 = htmlDoc(commented);
  assert.match(out1, /<!-- <head> -->/);
  const commentEnd = out1.indexOf("-->");
  const cspIdx1 = out1.indexOf('http-equiv="Content-Security-Policy"');
  const scriptIdx1 = out1.indexOf("<script>run()</script>");
  assert.ok(cspIdx1 > commentEnd, "CSP must not be injected inside HTML comment");
  assert.ok(cspIdx1 < scriptIdx1, "CSP must appear before user <script>");

  // 2. Comment containing fake <head> with NO real <head>
  const noHead = "<!doctype html><html><!-- <head> --><body><script>run()</script></body></html>";
  const out2 = injectHtmlHead(noHead, marker)!;
  assert.ok(out2.indexOf(marker) > out2.indexOf("<html>"));
  assert.ok(out2.indexOf(marker) < out2.indexOf("<!-- <head> -->"));
  assert.ok(out2.indexOf(marker) < out2.indexOf("<body>"));

  // 3. <script> containing "<head>" before real <head>
  const scriptFirst = '<!doctype html><html><script>const x = "<head>";</script><head></head></html>';
  const out3 = injectHtmlHead(scriptFirst, marker)!;
  assert.ok(out3.indexOf(marker) < out3.indexOf("<script>"), "CSP must come before leading <script>");

  // 4. <img onerror> before fake <head>
  const imgFirst = "<!doctype html><html><img src=x onerror=evil()><head></head></html>";
  const out4 = injectHtmlHead(imgFirst, marker)!;
  assert.ok(out4.indexOf(marker) < out4.indexOf("<img"), "CSP must come before leading <img>");

  // 5. HTML5 short comment <!--> and quoted `>` in <head> attribute
  const tricky = '<!doctype html><!--><html><head data-x=">"><script>ok()</script></head></html>';
  const out5 = injectHtmlHead(tricky, marker)!;
  assert.equal(out5, `<!doctype html><!--><html><head data-x=">">${marker}<script>ok()</script></head></html>`);

  // 6. Comment bypass with no <html> and no real <head> falls back cleanly with CSP outside comment
  const bareDoc = "<!doctype html><!-- <head> --><body><script>run()</script></body>";
  const out6 = htmlDoc(bareDoc);
  assert.ok(out6.indexOf('http-equiv="Content-Security-Policy"') < out6.indexOf("<!-- <head> -->"));
});

// ------------------------------------------------------------------ P2-52 & P3-20

test("P2-52 & P3-20: markdown Mod-b / Mod-i toggle cleanly off and math preview uses outer padding", () => {
  const { markdownEditKeys } = markdownFileMod;
  const bindings = (markdownEditKeys as any).value as { key: string; run: (view: any) => boolean }[];
  const boldRun = bindings.find((b) => b.key === "Mod-b")!.run;
  const italicRun = bindings.find((b) => b.key === "Mod-i")!.run;

  const makeView = (doc: string, from: number, to: number, readOnly = false) => {
    let state = EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [EditorState.readOnly.of(readOnly)],
    });
    return {
      get state() {
        return state;
      },
      dispatch(spec: any) {
        state = state.update(spec).state;
      },
    };
  };

  // Toggle bold on & off
  const v = makeView("hello", 0, 5);
  assert.equal(boldRun(v), true);
  assert.equal(v.state.doc.toString(), "**hello**");
  assert.equal(boldRun(v), true);
  assert.equal(v.state.doc.toString(), "hello");

  // Toggle italic on & off
  assert.equal(italicRun(v), true);
  assert.equal(v.state.doc.toString(), "*hello*");
  assert.equal(italicRun(v), true);
  assert.equal(v.state.doc.toString(), "hello");

  // Bold + italic nesting: Mod-i on **hello** adds *, then removes only * leaving **hello**
  assert.equal(boldRun(v), true);
  assert.equal(v.state.doc.toString(), "**hello**");
  assert.equal(italicRun(v), true);
  assert.equal(v.state.doc.toString(), "***hello***");
  assert.equal(italicRun(v), true);
  assert.equal(v.state.doc.toString(), "**hello**");
  assert.equal(boldRun(v), true);
  assert.equal(v.state.doc.toString(), "hello");

  // Selecting including markers toggles off too
  const v2 = makeView("**hello**", 0, 9);
  assert.equal(boldRun(v2), true);
  assert.equal(v2.state.doc.toString(), "hello");

  // Read-only editor refuses mutation
  const vRo = makeView("hello", 0, 5, true);
  assert.equal(boldRun(vRo), false);
  assert.equal(vRo.state.doc.toString(), "hello");

  // Verify markdown-editor.ts doesn't shadow Prec.high(markdownEditKeys) and has zero vertical margin on .cm-md-math-preview
  const mdEditorSrc = readFileSync(resolve(webSrc, "editor/markdown-editor.ts"), "utf8");
  assert.doesNotMatch(mdEditorSrc, /Prec\.high\(keymap\.of\(\[\{\s*key:\s*"Mod-b"/);
  assert.match(mdEditorSrc, /"\.cm-md-math-preview":\s*\{\s*margin:\s*"0"/);
  assert.match(mdEditorSrc, /"\.cm-md-math-preview-box":\s*\{\s*padding:/);
});

// ------------------------------------------------------------------ P2-55

test("P2-55: readMediaPaste returns null cleanly on malformed base64 data: and invalid file: URLs", () => {
  const { readMediaPaste } = mediaPasteMod;

  // Malformed base64 in plain text
  assert.equal(
    readMediaPaste(fakeTransfer({ data: { "text/plain": "data:image/png;base64,!!!not-valid-base64!!!" } })),
    null,
  );
  // Malformed base64 in HTML img src
  assert.equal(
    readMediaPaste(fakeTransfer({ data: { "text/html": '<img src="data:image/png;base64,%%%bad%%%">' } })),
    null,
  );
  // Malformed file: URL (plain text, uri-list, uppercase FILE:, HTML)
  assert.equal(
    readMediaPaste(fakeTransfer({ data: { "text/plain": "file://[invalid-host/pic.png" } })),
    null,
  );
  assert.equal(
    readMediaPaste(fakeTransfer({ data: { "text/uri-list": "FILE://[bad/pic.png" } })),
    null,
  );
  assert.equal(
    readMediaPaste(fakeTransfer({ data: { "text/html": '<img src="file://[invalid/pic.png">' } })),
    null,
  );

  // Valid base64 data URL still works
  const okData = readMediaPaste(
    fakeTransfer({ data: { "text/plain": "data:image/png;base64,iVBORw0KGgo=" } }),
  );
  assert.ok(okData && okData.sources.length === 1 && "file" in okData.sources[0]);

  // Valid file: URL (both lowercase and uppercase scheme) still works
  const okFile = readMediaPaste(fakeTransfer({ data: { "text/plain": "file:///tmp/diagram.png" } }));
  assert.deepEqual(okFile, { sources: [{ path: "file:///tmp/diagram.png" }] });
  const okUpper = readMediaPaste(fakeTransfer({ data: { "text/plain": "FILE:///tmp/diagram.png" } }));
  assert.deepEqual(okUpper, { sources: [{ path: "FILE:///tmp/diagram.png" }] });
});

// ------------------------------------------------------------------ P3-17

test("P3-17: NoteLink preserves label in renderHTML, parseHTML, and renderText", () => {
  const { NoteLink } = noteLinkMod;
  const cfg = NoteLink.config;

  const htmlWithLabel = cfg.renderHTML!.call(
    NoteLink as any,
    { node: { attrs: { id: "p1", title: "Target", label: "Alias" } } as any, HTMLAttributes: {} },
  ) as any[];
  assert.equal(htmlWithLabel[1]["data-label"], "Alias");
  assert.equal(htmlWithLabel[2], "Alias");

  const htmlNoLabel = cfg.renderHTML!.call(
    NoteLink as any,
    { node: { attrs: { id: "p1", title: "Target", label: null } } as any, HTMLAttributes: {} },
  ) as any[];
  assert.equal(htmlNoLabel[1]["data-label"], undefined);
  assert.equal(htmlNoLabel[2], "Target");

  const rule = cfg.parseHTML!.call(NoteLink as any)[0];
  const parsedWithLabel = rule.getAttrs!({
    dataset: { id: "p1", title: "Target", label: "Alias" },
    textContent: "Alias",
  } as any);
  assert.deepEqual(parsedWithLabel, { id: "p1", title: "Target", label: "Alias" });

  const parsedNoLabel = rule.getAttrs!({
    dataset: { id: "p1", title: "Target" },
    textContent: "Target",
  } as any);
  assert.deepEqual(parsedNoLabel, { id: "p1", title: "Target", label: null });

  assert.equal(
    cfg.renderText!.call(NoteLink as any, { node: { attrs: { title: "Target", label: "Alias" } } as any }),
    "[[Target|Alias]]",
  );
  assert.equal(
    cfg.renderText!.call(NoteLink as any, { node: { attrs: { title: "Target", label: null } } as any }),
    "[[Target]]",
  );
});

// ------------------------------------------------------------------ P3-18

test("P3-18: MathBlock input rule only triggers inside a paragraph", () => {
  const { MathBlock } = noteMathMod;
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      heading: { group: "block", content: "text*" },
      mathBlock: { group: "block", atom: true, attrs: { latex: { default: "" } } },
      text: { group: "inline" },
    },
  });
  const rules = MathBlock.config.addInputRules!.call({ type: schema.nodes.mathBlock } as any);
  const handler = rules[0].handler;

  // Inside heading: must return null and leave doc unchanged.
  const headingState = PMEditorState.create({
    schema,
    doc: schema.node("doc", null, [schema.node("heading", null, [schema.text("$$ ")])]),
  });
  const headingRes = handler({ state: headingState, range: { from: 1, to: 4 }, match: ["$$ "] as any } as any);
  assert.equal(headingRes, null);

  // Inside paragraph: replaces paragraph with mathBlock.
  const paraState = PMEditorState.create({
    schema,
    doc: schema.node("doc", null, [schema.node("paragraph", null, [schema.text("$$ ")])]),
  });
  const tr = paraState.tr;
  const fakeState = { doc: paraState.doc, tr };
  handler({ state: fakeState as any, range: { from: 1, to: 4 }, match: ["$$ "] as any } as any);
  assert.equal(tr.doc.firstChild?.type.name, "mathBlock");
});

// ------------------------------------------------------------------ P3-19

test("P3-19: BlockSelection move preserves NodeSelection on atom blocks", () => {
  const { BlockSelection } = noteBlockselMod;
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      divider: { group: "block", atom: true, selectable: true },
      text: { group: "inline" },
    },
  });
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("first")]),
    schema.node("divider"),
    schema.node("paragraph", null, [schema.text("last")]),
  ]);
  // Positions: paragraph("first") is 0..7, divider is 7..8, paragraph("last") is 8..14.
  let state = PMEditorState.create({
    schema,
    doc,
    selection: NodeSelection.create(doc, 7),
  });
  const fakeEditor = {
    get state() {
      return state;
    },
    view: {
      dispatch(tr: any) {
        state = state.apply(tr);
      },
    },
  };
  const shortcuts = BlockSelection.config.addKeyboardShortcuts!.call({ editor: fakeEditor } as any);

  // Move atom block up: divider moves to pos 0 and remains NodeSelection at 0.
  assert.equal((shortcuts["Mod-Shift-ArrowUp"] as any)(), true);
  assert.equal(state.doc.child(0).type.name, "divider");
  assert.ok(state.selection instanceof NodeSelection, "selection must stay NodeSelection after moving up");
  assert.equal(state.selection.from, 0);

  // Move atom block back down: divider returns to pos 7 and remains NodeSelection at 7.
  assert.equal((shortcuts["Mod-Shift-ArrowDown"] as any)(), true);
  assert.equal(state.doc.child(1).type.name, "divider");
  assert.ok(state.selection instanceof NodeSelection, "selection must stay NodeSelection after moving down");
  assert.equal(state.selection.from, 7);
});

// ------------------------------------------------------------------ UI/Editor source contract invariants

test("Editor & Notes UI regression guards stay intact across allowlisted files", () => {
  const read = (rel: string) => readFileSync(resolve(webSrc, rel), "utf8");

  // P1-31 & P2-50: BubbleMenu, ColumnsBar, focusEnd, TableControls, CalloutView, CardView, CardsView
  const noteEditor = read("editor/note-editor.tsx");
  assert.match(noteEditor, /e\.isEditable\s*&&\s*view\.hasFocus\(\)/);
  assert.match(noteEditor, /e\.state\.doc\.textBetween\(from,\s*to\)\.length\s*>\s*0/);
  assert.match(noteEditor, /function focusEnd\(editor: Editor\)\s*\{\s*if \(!editor\.isEditable\) return;/);
  assert.match(noteEditor, /\{editable && <TableControls editor=\{editor\} \/>\}/);

  const tableUi = read("editor/note-table-ui.tsx");
  assert.match(tableUi, /table\.type\.name !== "table"/);
  assert.match(tableUi, /TextSelection\.near\(editor\.state\.doc\.resolve\(cell \+ 1\)\)/);
  assert.match(tableUi, /pointercancel/);

  const resize = read("editor/note-resize.tsx") + read("editor/database/pointer-drag.ts");
  assert.match(resize, /pointercancel/);
  assert.match(resize, /useEffect\(\(\) => \(\) => cleanupRef\.current\?\.\(\), \[\]\)/);

  const callout = read("editor/note-callout.tsx");
  assert.match(callout, /editor\.isEditable/);

  const card = read("editor/note-card.tsx");
  assert.match(card, /answersText/);
  assert.match(card, /editor\.isEditable/);

  const cards = read("editor/note-cards.tsx");
  assert.match(cards, /editor\.isEditable/);

  // P2-49: HtmlView flushes unsaved draft on unmount and Done
  const embed = read("editor/note-embed.tsx");
  assert.match(embed, /dirtyRef\.current/);
  assert.match(embed, /flushDraft\(false\)/);

  // P2-48: Portal, Canvas, Kanban serialize saves with keepalive and restore pending on error
  for (const rel of ["editor/note-portal.tsx", "editor/note-canvas.tsx", "editor/note-kanban.tsx"]) {
    const s = read(rel);
    assert.match(s, /inFlight\.current/, `${rel} must serialize saves via inFlight`);
    assert.match(s, /keepalive:\s*true/, `${rel} must flush with keepalive`);
    assert.match(s, /pagehide/, `${rel} must flush on pagehide`);
    assert.match(s, /beforeunload/, `${rel} must flush on beforeunload`);
  }

  // P2-54: Kanban flushes dropAnim before new drag
  const kanban = read("editor/kanban-board.tsx");
  assert.match(kanban, /anim\.finish\(\)/);

  // P2-53 & P1-36: PageView syncs title/icon/look and NotePane tracks editGen + routes onIcon/onLook via queueSave
  const views = read("pages/notes/page-view.tsx") + read("pages/notes/kanban-view.tsx");
  assert.match(views, /setTitleText\(onDisk \? \(note\.local\?\.pageTitle \?\? ""\) : note\.title\)/);
  assert.match(views, /setIcon\(note\.icon\)/);
  assert.match(views, /setLook\(note\.look \?\? \{\}\)/);
  assert.match(views, /latestBoard\(note\.id,\s*note\.updated\)/);

  const notes = read("pages/notes/note-pane.tsx") + read("pages/notes/use-pane-document.ts");
  assert.match(notes, /editGen\.current/);
  assert.match(notes, /saver\.queue\(patch,\s*id\)/);
  assert.match(notes, /queueSave\(shown\.id,\s*\{\s*icon\s*\}\)/);
  assert.match(notes, /queueSave\(shown\.id,\s*\{\s*look:\s*next\s*\}\)/);
});
