import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import { rolldown } from "rolldown";

const require = createRequire(import.meta.url);
const bundle = await rolldown({
  input: fileURLToPath(new URL("../web/src/components/note-graph.tsx", import.meta.url)),
  external: id => id.startsWith("@/") || id.startsWith("react") || id === "lucide-react",
});
const { output } = await bundle.generate({ format: "cjs" });
await bundle.close();

for (const initiallyHidden of [false, true]) {
  test(`500-page graph pauses its clock and frames across visibility changes (initially hidden: ${initiallyHidden})`, async t => {
    const { window } = new JSDOM("<main/>", { url: "https://example.test/", pretendToBeVisual: true });
    const { document } = window;
    const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    t.after(() => {
      window.close();
      for (const key of Object.keys(globals)) {
        if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
        else Reflect.deleteProperty(globalThis, key);
      }
    });
    let hidden = initiallyHidden;
    Object.defineProperty(document, "hidden", { get: () => hidden });
    const visibility = (value: boolean) => act(() => {
      hidden = value;
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    const nodes = Array.from({ length: 500 }, (_, i) => ({
      id: String(i), kind: "page", title: "Page " + i, links: 0, tags: [], created: new Date(i * 1000).toISOString(),
    }));
    const shell = {
      api: { noteGraph: async () => ({ nodes, links: [] }) },
      useI18n: () => ({ t: String, fmtNumber: String }), fmtDate: String, cn: String,
      EXIT_MS: { drawer: 0 }, usePresence: () => ({ mounted: false }),
      SearchField: () => null, Play: () => null, Pause: () => null, Settings2: () => null, X: () => null,
    };
    const frames = new Map<number, FrameRequestCallback>();
    const intervals = new Map<number, () => void>();
    let seq = 0;
    let resize!: () => void;
    Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
      value: () => ({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }),
    });
    const exports = {} as { NoteGraphHost: ComponentType<{ initialOpen: boolean }> };
    const bindings = {
      exports, require: (id: string) => id.startsWith("react") ? require(id) : shell,
      location: window.location, localStorage: window.localStorage, getComputedStyle: window.getComputedStyle,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      devicePixelRatio: 1,
      ResizeObserver: class {
        constructor(fn: () => void) { resize = fn; }
        observe() {}
        disconnect() {}
      },
      requestAnimationFrame: (fn: FrameRequestCallback) => { frames.set(++seq, fn); return seq; },
      cancelAnimationFrame: (id: number) => frames.delete(id),
      setInterval: (fn: () => void, ms: number) => { assert.equal(ms, 60); intervals.set(++seq, fn); return seq; },
      clearInterval: (id: number) => intervals.delete(id),
    };
    Function(...Object.keys(bindings), output[0].code)(...Object.values(bindings));
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(document.querySelector("main")!);
    const advance = async (count: number) => {
      let ticks = 0;
      await act(() => {
        for (let i = 0; i < count; i++) for (const fn of intervals.values()) { ticks++; fn(); }
      });
      return ticks;
    };
    try {
      await act(async () => root.render(createElement(exports.NoteGraphHost, { initialOpen: true })));
      const slider = document.querySelector<HTMLInputElement>(".ng-lapse input")!;
      const toggle = () => act(() => document.querySelector<HTMLButtonElement>(".ng-lapse button")!.click());
      assert.equal(slider.max, "500");
      assert.equal(frames.size, initiallyHidden ? 0 : 1);
      await toggle();
      if (initiallyHidden) {
        assert.equal(await advance(10), 0);
        assert.equal(slider.value, "0");
        await visibility(false);
      }
      assert.equal(await advance(3), 3);
      assert.equal(slider.value, "3");
      await visibility(true);
      resize();
      assert.equal(await advance(10), 0);
      assert.equal(slider.value, "3");
      assert.equal(frames.size, 0);
      await visibility(false);
      assert.equal(frames.size, 1);
      assert.equal(slider.value, "3");
      assert.equal(await advance(1), 1);
      assert.equal(slider.value, "4");
      await toggle();
      await visibility(true);
      await visibility(false);
      assert.equal(await advance(10), 0);
      assert.equal(slider.value, "4");
      await toggle();
      assert.equal(intervals.size, 1);
    } finally {
      await act(() => root.unmount());
    }
    await visibility(true);
    await visibility(false);
    assert.equal(intervals.size, 0);
    assert.equal(frames.size, 0);
  });
}
