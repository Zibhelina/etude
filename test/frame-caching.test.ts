// Frame HTTP caching, serverless KaTeX font lazy-loading, worker & main-thread frame/asset caching,
// and study card-transition pipeline overlap.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { cardFrame, deckHomeFrame } from "../src/server/frame.ts";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

async function open(t: TestContext) {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  return e;
}

test("server: /frame/:type sends immutable cache only when ?v= matches def.updated", async (t) => {
  const e = await open(t);
  const app = createApp(e, { webDist: null });

  const def = e.type("basic");
  assert.ok(def.updated, "built-in type has updated timestamp");

  const versioned = await app.request(`/frame/basic?v=${encodeURIComponent(def.updated)}`);
  assert.equal(versioned.status, 200);
  assert.equal(versioned.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.equal(versioned.headers.get("content-security-policy"), "sandbox allow-scripts");

  const bare = await app.request("/frame/basic");
  assert.equal(bare.status, 200);
  assert.equal(bare.headers.get("cache-control"), "no-cache");

  const stale = await app.request("/frame/basic?v=1999-01-01T00:00:00.000Z");
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("cache-control"), "no-cache");

  // Editing the type moves def.updated: the old versioned URL falls back to no-cache, the new one is immutable.
  await new Promise((r) => setTimeout(r, 5));
  e.saveType({ ...def, name: "Basic Edited" });
  const updatedDef = e.type("basic");
  assert.notEqual(updatedDef.updated, def.updated);

  const oldUrl = await app.request(`/frame/basic?v=${encodeURIComponent(def.updated)}`);
  assert.equal(oldUrl.headers.get("cache-control"), "no-cache");

  const newUrl = await app.request(`/frame/basic?v=${encodeURIComponent(updatedDef.updated)}`);
  assert.equal(newUrl.headers.get("cache-control"), "private, max-age=31536000, immutable");
});

test("server: /runtime/:file sends ETag and returns 304 on matching If-None-Match", async (t) => {
  const e = await open(t);
  const app = createApp(e, { webDist: null });

  const res = await app.request("/runtime/runtime.js");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("cache-control"), "no-cache");
  const etag = res.headers.get("etag");
  assert.ok(etag && /^W\/"[0-9a-f]+-[0-9a-f]+"$/.test(etag), `expected weak ETag, got ${etag}`);
  const text = await res.text();
  assert.ok(text.length > 1000);

  const notMod = await app.request("/runtime/runtime.js", { headers: { "if-none-match": etag } });
  assert.equal(notMod.status, 304);
  assert.equal(notMod.headers.get("etag"), etag);
  assert.equal(await notMod.text(), "");

  // Also matches when listed among multiple ETags or with weak prefix stripped.
  const multi = await app.request("/runtime/runtime.js", { headers: { "if-none-match": `"other", ${etag.slice(2)}` } });
  assert.equal(multi.status, 304);

  const mismatch = await app.request("/runtime/runtime.js", { headers: { "if-none-match": 'W/"0-0"' } });
  assert.equal(mismatch.status, 200);
  assert.equal((await mismatch.text()).length, text.length);
});

test("serverless build: frame.css strips KaTeX @font-face rules into katex-fonts.css and localFrame omits them by default", async () => {
  const genFrameCss = new URL("../src/browser/gen/frame.css", import.meta.url);
  const genKatexFonts = new URL("../src/browser/gen/katex-fonts.css", import.meta.url);

  if (existsSync(genFrameCss) && existsSync(genKatexFonts)) {
    const frameCss = readFileSync(genFrameCss, "utf8");
    const katexFonts = readFileSync(genKatexFonts, "utf8");
    assert.doesNotMatch(frameCss, /@font-face/, "base frame.css must not inline @font-face rules");
    assert.doesNotMatch(frameCss, /data:font\/woff2/, "base frame.css must not inline woff2 data URLs");
    assert.doesNotMatch(frameCss, /url\(fonts/, "base frame.css must not have relative font URLs");
    assert.ok(frameCss.length < 40_000, `frame.css should stay compact, got ${frameCss.length} bytes`);

    const faces = katexFonts.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    assert.equal(faces.length, 20, "all 20 KaTeX @font-face declarations live in katex-fonts.css");
    assert.doesNotMatch(katexFonts, /url\(fonts/, "katex-fonts.css must inline all fonts as data URLs");
    assert.ok(katexFonts.includes("data:font/woff2;base64,"), "katex-fonts.css carries base64 woff2 data URLs");
  }

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.endsWith("?raw")) {
        const clean = specifier.slice(0, -4);
        return { url: new URL(clean, context.parentURL).href + "?raw", shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.endsWith("?raw")) {
        const filePath = fileURLToPath(url.slice(0, -4));
        const text = existsSync(filePath)
          ? readFileSync(filePath, "utf8")
          : filePath.endsWith("katex-fonts.css")
            ? "@font-face{font-family:KaTeX_Main;src:url(data:font/woff2;base64,AAAA) format(\"woff2\")}"
            : `/* stub:${filePath.split("/").pop()} */`;
        return { format: "module", source: `export default ${JSON.stringify(text)};`, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });

  try {
    const mod = (await import(new URL("../src/browser/frame-local.ts?cache-test=1", import.meta.url).href)) as {
      KATEX_FONTS_CSS: string;
      localFrame: (html: string, opts?: { inlineKatexFonts?: boolean }) => string;
    };

    const cardHtml = cardFrame(
      {
        id: "nomath",
        name: "No Math",
        fields: [{ name: "front", kind: "text" }],
        template: { html: "<div>{{front}}</div>", css: "", js: "" },
        grader: { kind: "self" },
      } as any,
      "http://127.0.0.1:4610/",
    );
    const localCard = mod.localFrame(cardHtml);
    assert.doesNotMatch(localCard, /id="etude-katex-fonts"/, "card frames do not inline KaTeX fonts");
    assert.doesNotMatch(localCard, /data:font\/woff2/, "card frames omit base64 KaTeX fonts");

    const homeHtml = deckHomeFrame({ html: "<div>home</div>", css: "", js: "" }, "http://127.0.0.1:4610/");
    const localHome = mod.localFrame(homeHtml, { inlineKatexFonts: true });
    assert.match(localHome, /<style id="etude-katex-fonts">/, "deck-home frames can inline KaTeX fonts");
    assert.ok(localHome.includes(mod.KATEX_FONTS_CSS));
  } finally {
    hooks.deregister();
  }
});

test("serverless frame-shim + runtime: KaTeX fonts load lazily only when math is rendered", async () => {
  const shimSrc = read("src/browser/frame-shim.js");
  const katexCssStub = '@font-face{font-family:KaTeX_Main;src:url(data:font/woff2;base64,AAAA) format("woff2")}';
  const requests: { req: number; url: string }[] = [];

  const dom = new JSDOM(`<!doctype html><html><head><base href="http://127.0.0.1:4610/"></head><body><div id="card"></div></body></html>`, {
    url: "http://127.0.0.1:4610/",
    runScripts: "outside-only",
  });
  const win = dom.window as any;
  win.fetch = globalThis.fetch;
  win.Response = globalThis.Response;
  win.TextDecoder = globalThis.TextDecoder;
  const fakeParent = {
    postMessage(msg: any) {
      if (msg?.etude === 1 && msg?.type === "get") {
        requests.push({ req: msg.req, url: msg.url });
        queueMicrotask(() => {
          const body = new TextEncoder().encode(katexCssStub).buffer;
          const ev = new win.MessageEvent("message", {
            data: { etude: 1, type: "bytes", req: msg.req, status: 200, contentType: "text/css; charset=utf-8", body },
            source: fakeParent,
          });
          win.dispatchEvent(ev);
        });
      }
    },
  };
  Object.defineProperty(win, "parent", { value: fakeParent, configurable: true });
  win.eval(shimSrc);

  assert.equal(typeof win.__etudeEnsureKatexFonts, "function");
  assert.equal(requests.length, 0, "no font request before math is rendered");
  assert.equal(win.document.getElementById("etude-katex-fonts"), null);

  // If the built serverless runtime is present, verify end-to-end with real EtudeRuntime.md().
  const genRuntime = new URL("../src/browser/gen/frame-runtime.js", import.meta.url);
  if (existsSync(genRuntime)) {
    win.eval(readFileSync(genRuntime, "utf8"));
    const plain = win.EtudeRuntime.md("Hello **world**");
    assert.match(plain, /<strong>world<\/strong>/);
    assert.equal(requests.length, 0, "non-math markdown must not request KaTeX fonts");

    const mathHtml = win.EtudeRuntime.md("Solve $x^2 + 1 = 0$");
    assert.match(mathHtml, /class="katex"/);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(requests.length, 1, "math rendering triggers lazy KaTeX font load");
    assert.equal(requests[0].url, "http://127.0.0.1:4610/runtime/katex-fonts.css");
    const styleEl = win.document.getElementById("etude-katex-fonts");
    assert.ok(styleEl, "katex font style tag is injected");
    assert.equal(styleEl.textContent, katexCssStub);

    // Subsequent math in the same frame does not re-fetch fonts.
    win.EtudeRuntime.md("And $$y = mx + b$$");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(requests.length, 1, "does not re-fetch KaTeX fonts once injected");
  } else {
    // Fallback when running on a clean checkout before build-frame.mjs runs.
    await win.__etudeEnsureKatexFonts();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "http://127.0.0.1:4610/runtime/katex-fonts.css");
    const styleEl = win.document.getElementById("etude-katex-fonts");
    assert.ok(styleEl, "katex font style tag is injected");
    assert.equal(styleEl.textContent, katexCssStub);
    await win.__etudeEnsureKatexFonts();
    assert.equal(requests.length, 1, "does not re-fetch KaTeX fonts once injected");
  }

  // Verify runtime.js invokes __etudeEnsureKatexFonts in renderMath and markdownEditor.
  const runtimeSrc = read("runtime/runtime.js");
  assert.match(runtimeSrc, /function ensureKatexFonts\(\)\s*\{\s*globalThis\.__etudeEnsureKatexFonts\?\.\(\)\.catch\(\(\) => \{\}\);/);
  assert.match(runtimeSrc, /function renderMath\(src, display\)\s*\{\s*ensureKatexFonts\(\);/);
  assert.match(runtimeSrc, /async markdownEditor\(el, opts = \{\}\)\s*\{\s*ensureKatexFonts\(\);/);
});

test("card-frame.tsx, worker-core.ts, and study.tsx caching & overlap invariants", () => {
  const cardFrameSrc = read("web/src/components/card-frame.tsx");
  assert.match(cardFrameSrc, /const LOCAL_HTML_CACHE_MAX = 32;/);
  assert.match(cardFrameSrc, /const localHtmlSync = new Map<string, string>\(\);/);
  assert.match(cardFrameSrc, /const TYPE_ASSET_CACHE_MAX_BYTES = 32 \* 1024 \* 1024;/);
  assert.match(cardFrameSrc, /bytes\.slice\(\)\.buffer/, "must clone ArrayBuffer before transfer");
  assert.match(cardFrameSrc, /path === "\/runtime\/katex-fonts\.css"/);
  assert.doesNotMatch(cardFrameSrc, /\[local, props\.src, props\.frameKey\]/, "localHtml effect must not reset on frameKey when src is unchanged");

  const workerSrc = read("src/browser/worker-core.ts");
  assert.match(workerSrc, /const LOCAL_FRAME_CACHE_MAX = 16;/);
  assert.match(workerSrc, /path === "\/runtime\/katex-fonts\.css"/);
  assert.match(workerSrc, /localFrame\(new TextDecoder\(\)\.decode\(body\), \{ inlineKatexFonts: true \}\)/);

  const studySrc = read("web/src/pages/study.tsx");
  assert.match(studySrc, /const loadReqId = useRef\(0\);/);
  assert.match(studySrc, /const next = fetchNext\([\s\S]*await Promise\.all\(\[next, motion \? sleep\(NEXT_AFTER_MS\) : null\]\)/);
});
