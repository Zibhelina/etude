// Card runtime. Loaded inside every card's sandboxed frame; gives the type's script the `etude` API.
// The frame has an opaque origin: it can only talk to the app through postMessage.
import { marked } from "./vendor/marked.js";
import katex from "./vendor/katex.js";
import math from "./mathexpr.js";
import { cardAudio, markFrontAudio, selectCardAudio } from "./audio.js";
import { installDock, installStickyPrompt } from "./dock.js";
import { applyCardI18n } from "./i18n.js";

// Sound: etude.play(), and in Chromium every <audio> routed through Web Audio (see audio.js for why).
const audio = cardAudio(window);

// Editors and syntax highlighting live in a separate kit, loaded the first time a card needs them.
let kitPromise = null;
// A frame with no server behind it (the web edition and the phone apps) gets it from the app instead:
// the frame shim (src/browser/frame-shim.js) sets globalThis.__etudeKit.
const kit = () => (kitPromise ??= globalThis.__etudeKit ? globalThis.__etudeKit() : import(new URL("./kit/kit.js", import.meta.url).href));

const parent = window.parent;
const send = (type, data = {}) => parent.postMessage({ etude: 1, type, ...data }, "*");

// ---------- markdown with math ----------

const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$\w])\$(?!\s)(?:\\.|[^$\n\\])+?(?<!\s)\$(?!\d))/g;

function ensureKatexFonts() {
  globalThis.__etudeEnsureKatexFonts?.().catch(() => {});
}

function renderMath(src, display) {
  ensureKatexFonts();
  try {
    const html = katex.renderToString(src, { displayMode: display, throwOnError: false, strict: "ignore", output: "html" });
    // Keep the TeX source for dock/sticky prompts while stripping cloze blank markers so cloze/card.js won't corrupt the attribute.
    const texAttr = String(src ?? "").replace(/\{\\text\{ETUDEBLANK[A-Z]+X\}\}|ETUDEBLANK[A-Z]+X/g, "___");
    return html.replace('<span class="katex">', () => `<span class="katex" data-etude-tex="${escapeHtml(texAttr)}">`);
  } catch {
    return escapeHtml(src);
  }
}

/** Markdown to HTML. Math is cut out before markdown runs so underscores and stars inside it survive. */
// Code spans and fenced blocks keep their dollar signs: they are set aside before math is found.
const CODE = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n\2[ \t]*(?=\n|$)|$)|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\4(?!`)/g;

function md(text, { inline = false } = {}) {
  const stash = [];
  const code = [];
  const guarded = String(text ?? "").replace(CODE, (m) => `\u0001${code.push(m) - 1}\u0001`);
  const src = guarded.replace(MATH, (m) => {
    let display = false;
    let body = m;
    if (m.startsWith("$$")) (display = true), (body = m.slice(2, -2));
    else if (m.startsWith("\\[")) (display = true), (body = m.slice(2, -2));
    else if (m.startsWith("\\(")) body = m.slice(2, -2);
    else body = m.slice(1, -1);
    stash.push(renderMath(body.trim(), display));
    return `\u0000${stash.length - 1}\u0000`;
  });
  const restored = src.replace(/\u0001(\d+)\u0001/g, (_, i) => code[Number(i)]);
  const html = inline ? marked.parseInline(restored, { gfm: true }) : marked.parse(restored, { gfm: true, breaks: false });
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[Number(i)]);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function formatCardString(entry, locale, params) {
  let template;
  if (typeof entry === "string") template = entry;
  else if (entry && typeof entry === "object") {
    const n = Number.isFinite(params?.count) ? params.count : Number.isFinite(params?.n) ? params.n : Object.values(params ?? {}).find(Number.isFinite) ?? 0;
    if (n === 0 && typeof entry.zero === "string") template = entry.zero;
    else {
      const tag = locale === "en-XA" ? "en" : (locale || "en");
      let cat = "other";
      try { cat = new Intl.PluralRules(tag).select(n); } catch {}
      template = entry[cat] ?? entry.other ?? Object.values(entry).find((v) => typeof v === "string") ?? "";
    }
  } else return null;
  if (!params) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name) => (Object.hasOwn(params, name) ? String(params[name] ?? "") : whole));
}

/** `{{md:field}}` renders markdown, `{{field}}` inserts escaped text, `{{#field}}…{{/field}}` keeps a block only when the field is set. */
function expand(template, data) {
  const get = (path) => path.split(".").reduce((o, k) => (o != null && Object.hasOwn(o, k) ? o[k] : undefined), data);
  return String(template ?? "")
    .replace(/\{\{#([\w.]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k, body) => {
      const v = get(k);
      return v == null || v === "" || v === false || (Array.isArray(v) && !v.length) ? "" : body;
    })
    .replace(/\{\{(?:(md|mdi):)?([\w.]+)\}\}/g, (_, mode, k) =>
      mode === "md" ? md(get(k)) : mode === "mdi" ? md(get(k), { inline: true }) : escapeHtml(get(k)),
    );
}

// ---------- the API a card script receives ----------

function createApi(init, assets = { type: "", files: {} }) {
  let getter = null;
  const assetNames = Object.keys(assets.files ?? {}).sort();
  let resultHandlers = [];
  let localeHandlers = [];
  let screenHandlers = [];
  let progressHandlers = [];
  let midiStateHandlers = [];
  let midiMsgHandlers = [];
  const pendingMidi = new Map();
  let midiSeq = 0;
  let midiInputs = [];
  let currentLocale = typeof init.locale === "string" && init.locale ? init.locale : "en";
  let cardStrings = init.strings && typeof init.strings === "object" ? init.strings : {};
  let stringLocales = init.stringLocales && typeof init.stringLocales === "object" ? init.stringLocales : {};
  const pendingRecords = new Map();
  let recordSeq = 0;
  let submitted = false;
  let ready = true;
  const api = {
    view: init.view ?? {},
    mode: init.mode ?? "answer", // "answer" | "result" | "preview"
    answer: init.answer ?? null,
    result: init.result ?? null,
    get locale() {
      return currentLocale;
    },
    t(key, fallbackOrParams, maybeParams) {
      const hasFallback = typeof fallbackOrParams === "string";
      const fallback = hasFallback ? fallbackOrParams : key;
      const params = hasFallback ? maybeParams : fallbackOrParams;
      const entry = Object.hasOwn(cardStrings, key) ? cardStrings[key] : undefined;
      if (entry !== undefined) {
        const formatted = formatCardString(entry, stringLocales[key] || currentLocale, params);
        if (formatted != null) return formatted;
      }
      return formatCardString(fallback, currentLocale, params) ?? fallback;
    },
    _locale(locale, strings, locales) {
      if (typeof locale === "string" && locale) currentLocale = locale;
      if (strings && typeof strings === "object") cardStrings = strings;
      stringLocales = locales && typeof locales === "object" ? locales : {};
      document.documentElement.lang = currentLocale === "en-XA" ? "en" : currentLocale;
      applyCardI18n(api.root, api.t);
      for (const fn of localeHandlers) fn(currentLocale);
    },
    /** Scheduler-computed progress for this card (`cards.sched_state`), replayed from its attempt log. */
    progress: init.progress ?? null,
    /** Called whenever `etude.record()` updates `etude.progress`. */
    onProgress(fn) {
      progressHandlers.push(fn);
    },
    /**
     * Records a practice/game run into the card's attempt log and folds the scheduler state,
     * updating `etude.progress` without leaving the card.
     */
    record(run, opts = {}) {
      const req = ++recordSeq;
      return new Promise((resolve, reject) => {
        const durationMs = typeof opts?.durationMs === "number" && Number.isFinite(opts.durationMs) ? Math.max(0, Math.round(opts.durationMs)) : undefined;
        send("record", { req, answer: run, durationMs });
        pendingRecords.set(req, { resolve, reject });
      });
    },
    _recordResult(req, ok, value, error) {
      const w = pendingRecords.get(req);
      if (!w) return;
      pendingRecords.delete(req);
      if (!ok) return w.reject(new Error(String(error ?? "couldn't record run")));
      w.resolve(value);
      if (value && typeof value === "object" && "progress" in value) {
        api.progress = value.progress;
        for (const fn of progressHandlers) {
          try { fn(api.progress, value); } catch (err) { send("error", { message: String(err?.message ?? err) }); }
        }
      }
    },
    root: document.getElementById("card"),
    /** Names of the files the card type ships with. */
    assets: assetNames,
    /** Absolute URL of one of the type's asset files, for `fetch()`, `<img src>` and the like. */
    asset(name) {
      const hash = Object.hasOwn(assets.files ?? {}, name) ? assets.files[name] : undefined;
      if (hash === undefined) throw new Error(`unknown asset "${name}" (this type has ${assetNames.length ? assetNames.map((n) => `"${n}"`).join(", ") : "no assets"})`);
      return new URL(`type-assets/${encodeURIComponent(assets.type)}/${encodeURIComponent(name)}?h=${hash}`, document.baseURI).href;
    },
    md,
    mdInline: (s) => md(s, { inline: true }),
    /** LaTeX to HTML. */
    tex: (src, display = false) => renderMath(String(src ?? ""), display),
    escape: escapeHtml,
    /** Math answers: parse, print as LaTeX, check equivalence (same as `std.math` in server scripts). */
    math,
    /** Syntax-highlighted HTML for any language CodeMirror knows. */
    async highlight(code, language) {
      return (await kit()).highlight(String(code ?? ""), String(language ?? ""));
    },
    /** Display name of a language id ("py" → "Python"). */
    async languageName(language) {
      return (await kit()).languageName(String(language ?? ""));
    },
    /** A code editor in `el`: `{ value, language, placeholder, readOnly, minLines, onChange }`. */
    async codeEditor(el, opts = {}) {
      return (await kit()).createCodeEditor(el, opts);
    },
    /** A markdown editor with live preview (math, code, formatting) in `el`, like Obsidian's. */
    async markdownEditor(el, opts = {}) {
      ensureKatexFonts();
      return (await kit()).createMarkdownEditor(el, { katex, ...opts });
    },
    /** Plays a sound (a URL, e.g. from `etude.asset()`), stopping the one played before: `{ stop(), finished }`. */
    play: (url) => audio.play(url),
    /** Non-sysex Web MIDI bridged from the host page so sandboxed cards can read MIDI keyboards. */
    midi: {
      get inputs() {
        return [...midiInputs];
      },
      connect() {
        const req = ++midiSeq;
        return new Promise((resolve) => {
          pendingMidi.set(req, resolve);
          send("midi-connect", { req });
        });
      },
      disconnect() {
        send("midi-disconnect");
      },
      onState(fn) {
        midiStateHandlers.push(fn);
        return () => {
          const i = midiStateHandlers.indexOf(fn);
          if (i >= 0) midiStateHandlers.splice(i, 1);
        };
      },
      onMessage(fn) {
        midiMsgHandlers.push(fn);
        return () => {
          const i = midiMsgHandlers.indexOf(fn);
          if (i >= 0) midiMsgHandlers.splice(i, 1);
        };
      },
    },
    _midiState(msg) {
      const inputs = Array.isArray(msg.inputs) ? msg.inputs.map(String) : [];
      midiInputs = inputs;
      const state = { ok: !!msg.ok, supported: msg.supported !== false, inputs, error: msg.error ? String(msg.error) : undefined };
      if (msg.req != null && pendingMidi.has(msg.req)) {
        const resolve = pendingMidi.get(msg.req);
        pendingMidi.delete(msg.req);
        resolve(state);
      }
      for (const fn of midiStateHandlers) {
        try {
          fn(state);
        } catch {}
      }
    },
    _midiMessage(msg) {
      if (!Array.isArray(msg.data)) return;
      const ev = { data: new Uint8Array(msg.data), input: String(msg.input ?? "") };
      for (const fn of midiMsgHandlers) {
        try {
          fn(ev);
        } catch {}
      }
    },
    /** Tell the app how to read the current answer when the learner presses Submit. */
    getAnswer(fn) {
      getter = fn;
    },
    /** Submit now, optionally with an explicit answer. */
    submit(value) {
      if (submitted || api.mode !== "answer") return;
      const answer = value !== undefined ? value : getter ? getter() : null;
      send("submit", { answer });
      submitted = true;
    },
    /** Enable or disable the app's Submit button (e.g. until every blank is filled). */
    setReady(value) {
      ready = !!value;
      send("ready-state", { ready });
    },
    /** Called with `{ grade, key, answer }` once the answer has been graded. */
    onResult(fn) {
      resultHandlers.push(fn);
      if (api.result) fn(api.result);
    },
    /** Called when the device language changes. */
    onLocale(fn) {
      localeHandlers.push(fn);
    },
    /** What this card type saved for itself with `setPref` (a chosen character, a sound switch), shared by all its cards. */
    prefs: { ...(init.prefs ?? {}) },
    /** Saves a preference for this card type: a short key (letters, digits, `_ . -`) and a JSON value; `null` removes it. */
    setPref(key, value) {
      if (typeof key !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(key)) throw new Error("a preference key is 1 to 64 letters, digits, '_', '.' or '-'");
      const v = value === undefined ? null : JSON.parse(JSON.stringify(value));
      if (v === null) delete api.prefs[key];
      else api.prefs[key] = v;
      send("set-pref", { key, value: v });
    },
    /** Available CSS pixels (null when scrolling) and the host's fullscreen state. */
    screen: { height: init.screen?.height ?? null, canFullscreen: !!init.screen?.canFullscreen, fullscreen: false },
    /** Request from a click in a fitScreen game. onScreen reports the actual transition, including Escape. */
    setFullscreen(active) {
      if (api.screen.canFullscreen) send("fullscreen", { active: !!active });
    },
    /** Called with `etude.screen` whenever it changes (focus mode on or off, the window resized). */
    onScreen(fn) {
      screenHandlers.push(fn);
    },
    /** Asks the app to leave focus mode: a game's own way out, where the app shows no button over it. */
    leaveFocus() {
      send("leave-focus");
    },
    /** Opens the app's "Report a problem with this card" (cards from Market decks only; elsewhere it does nothing). `kind`: "content", "translation" or "bug". */
    reportProblem(kind) {
      send("report-problem", { kind: kind === "translation" || kind === "bug" ? kind : "content" });
    },
    /** Records an anonymous deck interaction event (action token + optional numeric/boolean/token props). */
    track(action, props) {
      if (typeof action !== "string" || !/^[a-z0-9][a-z0-9_.:/-]{0,63}$/i.test(action.trim())) return;
      send("track", { action: action.trim().toLowerCase(), props: props && typeof props === "object" && !Array.isArray(props) ? props : undefined });
    },
    _screen(height, fullscreen) {
      api.screen = { ...api.screen, height: typeof height === "number" && height > 0 ? Math.round(height) : null, fullscreen: !!fullscreen };
      setScreenVar(api.screen.height);
      for (const fn of screenHandlers) fn(api.screen);
    },
    /** Set to false and the app won't animate this card from its answer to its result (see morph() below). */
    morph: true,
    /** Shortcut helpers. */
    $(sel) {
      return api.root.querySelector(sel);
    },
    $$(sel) {
      return [...api.root.querySelectorAll(sel)];
    },
    html(strings, ...values) {
      return strings.reduce((out, s, i) => out + s + (i < values.length ? escapeHtml(values[i]) : ""), "");
    },
  };
  // `anyway`: the learner pressed Check in the app's field with nothing to say (see dock.js): an empty answer.
  api._collect = (anyway = false) => {
    if (ready || anyway) api.submit();
  };
  api._result = (result) => {
    api.mode = "result";
    api.result = result;
    document.body.dataset.mode = "result";
    for (const fn of resultHandlers) fn(result);
  };
  return api;
}

// ---------- code blocks ----------

/** Highlights fenced code blocks (`pre > code.language-*`) wherever they appear in the card, now or later. */
function watchCodeBlocks(root) {
  let queued = false;
  const run = () => {
    queued = false;
    if (!root.querySelector("pre > code[class*='language-']:not([data-hl])")) return;
    kit().then((k) => k.highlightBlocks(root)).catch(() => {});
  };
  const schedule = () => {
    if (!queued) (queued = true), queueMicrotask(run);
  };
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
  schedule();
}

// ---------- the answer → result morph ----------
// When a graded card turns into its result, every piece that stays glides from where it was to where
// it is now, new pieces fade up one after another, and pieces that went away fade out where they were.
// It reads only the card's DOM, so any type gets it. A type can opt out with `etude.morph = false`, or mark
// parts: `data-morph="atom"` moves an element as one piece (scaled), `data-morph="unit"` moves it as one
// piece without scaling (a map sheet that changes height), `data-morph="skip"` leaves a subtree alone.

const MORPH_ATOM = "img, canvas, svg, input, textarea, select, video, audio, .katex, kbd, .cm-editor, [data-morph='atom'], [data-morph='unit']";
const MORPH_KEEP = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "color", "text-align", "text-transform", "white-space", "background-color", "border", "border-radius", "padding", "box-shadow", "opacity", "display", "align-items", "justify-content", "gap", "text-decoration"];
const MORPH_EASE = "cubic-bezier(.2,.8,.2,1)";
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const motionReduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Every visible leaf of the card (a text block or an atom), with where it is and how it looks. A block that
 *  holds atoms (a sentence with blanks in it) isn't a leaf: its atoms and inline pieces are, so they can move
 *  and appear on their own. */
function morphLeaves(root) {
  const out = [];
  const seen = {};
  const inline = (x) => /^inline/.test(getComputedStyle(x).display) && !x.matches(MORPH_ATOM);
  const walk = (el, top) => {
    if (out.length > 500 || el.matches("script, style, template, [data-morph='skip']")) return;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const cs = getComputedStyle(el);
    const atom = el.matches(MORPH_ATOM);
    const text = !atom && (!top || !/^inline/.test(cs.display)) && el.textContent.trim() && [...el.children].every(inline) && !el.querySelector(MORPH_ATOM);
    if (atom || text) {
      let key = el.tagName + "|" + (el.tagName === "IMG" ? el.src.slice(-60) : el.id || squash(el.textContent).slice(0, 90));
      seen[key] = (seen[key] ?? 0) + 1;
      key += "#" + seen[key];
      const keep = {};
      for (const p of MORPH_KEEP) keep[p] = cs.getPropertyValue(p);
      out.push({ el, key, r: { left: r.left, top: r.top, width: r.width, height: r.height }, fs: parseFloat(cs.fontSize) || 16, cs: keep, field: el.matches("input, textarea, select"), unit: el.matches("[data-morph='unit']"), text: squash(el.textContent) });
      return;
    }
    for (const c of el.children) walk(c, false);
  };
  for (const c of root.children) walk(c, true);
  return out;
}

/** The leaves in a form that can be posted to another frame (Watch hands a card over to its answered copy). */
const serializeLeaves = (leaves) => leaves.map(({ el, ...o }) => ({ ...o, html: o.field ? "" : el.outerHTML.slice(0, 20000) }));

/** Animates from `before` (leaves taken before the change) to what the card shows now. Returns whether something left. */
function morph(before, root) {
  if (!before?.length || motionReduced()) return null;
  const old = new Map(before.map((o) => [o.key, o]));
  const now = morphLeaves(root);
  const used = new Set();
  const nowKeys = new Set(now.map((o) => o.key));
  const nowText = squash(root.textContent);
  const gone = (o) => !nowKeys.has(o.key) && !o.field && !(o.text && nowText.includes(o.text));
  const leaving = before.some(gone);
  // New pieces wait for leaving ones to clear (170 ms), then rise in reading order, 70 ms apart.
  const base = leaving ? 170 : 70;
  const sr = root.getBoundingClientRect();
  let n = 0;
  now.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).forEach((o) => {
    const p = old.get(o.key);
    if (p) {
      used.add(o.key);
      const dx = p.r.left - o.r.left;
      const dy = p.r.top - o.r.top;
      const sx = p.r.width / (o.r.width || 1);
      const sy = p.r.height / (o.r.height || 1);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02) return;
      if (o.unit) {
        o.el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 460, easing: MORPH_EASE });
        return;
      }
      const atom = o.el.matches(MORPH_ATOM);
      const fr = p.fs / (parseFloat(getComputedStyle(o.el).fontSize) || 16);
      const sc = atom ? (Math.abs(sx - 1) > 0.04 || Math.abs(sy - 1) > 0.04 ? `${sx} ${sy}` : "1") : Math.abs(fr - 1) > 0.03 ? String(fr) : "1";
      const origin = o.el.style.transformOrigin;
      o.el.style.transformOrigin = "0 0";
      const a = o.el.animate([{ translate: `${dx}px ${dy}px`, scale: sc }, { translate: "0 0", scale: "1" }], { duration: 460, easing: MORPH_EASE });
      const restore = () => { o.el.style.transformOrigin = origin; };
      a.finished.then(restore, restore);
    } else {
      if (o.r.top + o.r.height < sr.top - 40 || o.r.top > sr.top + sr.height + 40) return;
      const delay = base + Math.min(n++, 8) * 70;
      o.el.animate([{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { duration: 420, delay, easing: MORPH_EASE, fill: "backwards" });
    }
  });
  // What went away fades out where it was, as a styled copy (fields and text still on the card get none).
  const host = document.body;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  const hr = host.getBoundingClientRect();
  for (const o of before) {
    if (used.has(o.key) || !gone(o)) continue;
    let g;
    if (o.el) g = o.el.cloneNode(true);
    else {
      const t = document.createElement("template");
      t.innerHTML = o.html ?? "";
      g = t.content.firstElementChild;
    }
    if (!g) continue;
    for (const x of [g, ...g.querySelectorAll("[id], [autofocus], [data-autofocus]")]) {
      x.removeAttribute("id");
      x.removeAttribute("autofocus");
      x.removeAttribute("data-autofocus");
    }
    for (const k in o.cs) g.style.setProperty(k, o.cs[k]);
    Object.assign(g.style, { position: "absolute", left: `${o.r.left - hr.left}px`, top: `${o.r.top - hr.top}px`, width: `${o.r.width}px`, height: `${o.r.height}px`, margin: "0", pointerEvents: "none", zIndex: "25", boxSizing: "border-box", transform: "none", animation: "none", transition: "none" });
    g.setAttribute("aria-hidden", "true");
    g.dataset.morphGhost = "";
    host.appendChild(g);
    g.animate([{ opacity: Number(o.cs.opacity) || 1 }, { opacity: 0 }], { duration: 150, easing: "ease-in", fill: "forwards" }).onfinish = () => g.remove();
  }
  return { leaving };
}

// ---------- boot ----------

function applyTheme(theme) {
  if (!theme) return;
  const css = Object.entries(theme.vars ?? {})
    .map(([k, v]) => `${k}: ${v};`)
    .join(" ");
  const extra = typeof theme.extraCss === "string" && theme.extraCss ? `\n${theme.extraCss}` : "";
  document.getElementById("etude-theme").textContent = `:root { ${css} color-scheme: ${theme.scheme ?? "dark"}; }${extra}`;
}

// --etude-screen-height: the screen height the card can fill, or unset when the page scrolls.
function setScreenVar(height) {
  if (height) document.documentElement.style.setProperty("--etude-screen-height", `${height}px`);
  else document.documentElement.style.removeProperty("--etude-screen-height");
}

function observeSize() {
  const report = () => {
    send("size", { height: Math.ceil(document.body.getBoundingClientRect().height) });
    tellField(false);
  };
  new ResizeObserver(report).observe(document.body);
  report();
}

// The inputs an answer is typed into (the others are pickers: checkboxes, ranges, dates).
const TEXT_INPUTS = ["text", "number", "search", "tel", "url", "email", "password"];
const typesIn = (el) =>
  (el instanceof HTMLTextAreaElement && !el.readOnly) || (el instanceof HTMLInputElement && TEXT_INPUTS.includes(el.type) && !el.readOnly) || (el instanceof HTMLElement && el.isContentEditable);

// ---------- the field being typed in stays on screen ----------
// The frame is as tall as its card and the page around it scrolls, so the app is what brings a field on
// screen, above the on-screen keyboard and the bars over the page (web/src/lib/field-on-screen.ts). The
// frame tells it where the focused field is: when it gets the focus, to show it, and when the card's
// layout or scrolling moves it, to know.
let field = null;
// The field kept the focus while the window lost it (another window, the app around the card).
let away = false;

function tellField(reveal) {
  if (!field) return;
  const r = field.getBoundingClientRect();
  send("field", { top: r.top, bottom: r.bottom, left: r.left, right: r.right, reveal });
}

// What focus() does unless told not to, short of the page: boxes in the card that scroll bring the field
// into their view. Not the frame's own document: the frame grows to its card, so it only scrolls until then.
function scrollToField(el) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.bottom > b.bottom) box.scrollTop += Math.min(r.bottom - b.bottom, r.top - b.top);
    else if (r.top < b.top) box.scrollTop -= b.top - r.top;
  }
}

function watchFields() {
  document.addEventListener("focusin", (e) => {
    // Coming back from another window to the same field leaves the page where the reader left it.
    const back = away && e.target === field;
    away = false;
    field = typesIn(e.target) ? e.target : null;
    if (!field) return send("field", {});
    if (!back) scrollToField(field);
    tellField(!back);
  });
  // Leaving for another window keeps the field (focus comes back to it); a blur inside the card drops it.
  document.addEventListener("focusout", () =>
    setTimeout(() => {
      if (!field) return;
      if (document.activeElement === field) away = !document.hasFocus();
      else {
        field = null;
        send("field", {});
      }
    }),
  );
  addEventListener("scroll", () => tellField(false), { capture: true, passive: true });
}

function focusCard(root) {
  if (!root) return;
  if (parent !== window && navigator.userActivation && !navigator.userActivation.hasBeenActive && !document.hasFocus()) return;
  for (const selector of ["[autofocus], [data-autofocus]", "input, textarea, [contenteditable]", "button"]) {
    for (const el of root.querySelectorAll(selector)) {
      if (el.matches(":disabled, [readonly]") || el.closest("[inert]") || !el.getClientRects().length || getComputedStyle(el).visibility !== "visible") continue;
      if (el.hasAttribute("contenteditable") && !el.isContentEditable) continue;
      if (!selector.startsWith("[autofocus]") && el instanceof HTMLInputElement && !TEXT_INPUTS.includes(el.type)) continue;
      // A field doesn't scroll the page to itself: the app places it (watchFields), when there is one.
      el.focus(parent !== window && typesIn(el) ? { preventScroll: true } : undefined);
      if (document.activeElement === el) return;
    }
  }
}

function isEmptyField(el) {
  if (el.isContentEditable) return !el.textContent;
  return "value" in el && !el.value;
}

function forwardKeys() {
  window.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const typing = e.target instanceof HTMLElement && (e.target.matches("input, textarea, select, [contenteditable]") || e.target.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) send("key", { key: "Mod+Enter" });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z" && (document.body.dataset.mode === "result" || !typing)) {
      if (document.body.dataset.mode === "result") {
        e.preventDefault();
        if (!e.repeat) send("key", { key: "Undo" });
      } else if (!e.repeat) {
        setTimeout(() => {
          if (!e.defaultPrevented) send("key", { key: "Undo" });
        }, 0);
      }
      return;
    }
    if (e.key === "Escape") {
      // Escape in a field or editor only leaves the field, so a long answer isn't lost by accident.
      if (typing) {
        e.target.blur();
        return;
      }
      // A popup inside the card may use Escape; forward it only when nothing did.
      setTimeout(() => {
        if (!e.defaultPrevented) send("key", { key: "Escape" });
      }, 0);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Arrows move between cards on pages that browse (Watch); a card that uses them (a map, a board) calls preventDefault.
    // In a field they only leave it while it's empty, so a half-typed answer keeps its caret keys.
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (!typing || isEmptyField(e.target))) {
      setTimeout(() => {
        if (!e.defaultPrevented) send("key", { key: e.key });
      }, 0);
      return;
    }
    if (typing) return;
    const result = document.body.dataset.mode === "result";
    if (e.repeat) {
      if (e.key === " ") e.preventDefault();
      return;
    }
    const keys = result ? ["1", "2", "3", "4", " ", "Enter", "u", "U", "r", "R", "=", "-", "@", "!"] : [" ", "Enter", "u", "U", "r", "R", "=", "-", "@", "!"];
    if (!keys.includes(e.key)) return;
    // Let the card's own handlers run first; forward only keys the card didn't use.
    setTimeout(() => {
      if (!e.defaultPrevented) send("key", { key: e.key });
    }, 0);
  });
}

/** Splits `<template data-on="result">` blocks out of the source so they render only once the key is known. */
function splitResultBlocks(src) {
  const blocks = [];
  const html = src.replace(/<template\s+data-on=["']result["']\s*>([\s\S]*?)<\/template>/g, (_, body) => {
    blocks.push(body);
    return `<div data-result-slot="${blocks.length - 1}"></div>`;
  });
  return { html, blocks };
}

export function boot(main, templateHtml, assets) {
  document.documentElement.lang ||= "en";
  audio.install();
  let api = null;
  // On a phone the app may show the card's one text field at the bottom of the screen instead (dock.js).
  let dock = null;
  let stickyPrompt = null;
  let blocks = [];
  const fillResultSlots = (data) => {
    for (const slot of api.root.querySelectorAll("[data-result-slot]")) {
      const i = Number(slot.dataset.resultSlot);
      slot.outerHTML = expand(blocks[i] ?? "", data);
    }
  };
  // Media can follow the collection when syncing, so a card may open before its files arrive. While files are on
  // their way (the app says so), a collection image that isn't here yet shows a card saying so instead of a broken
  // image, and the images and sounds that failed ask again when files arrive.
  let mediaPending = false;
  let audioPlayToken = 0;
  let frontAudioSrcs = [];
  const stopCardAudio = () => {
    audioPlayToken++;
    audio.stop?.();
    for (const el of document.querySelectorAll("audio")) {
      try {
        el.pause();
        el.currentTime = 0;
      } catch {}
    }
  };
  const playCardAudio = async (opts = {}) => {
    if (api?.mode === "preview") return;
    const scope = opts.scope === "answer" ? "answer" : "all";
    const root = document.querySelector("#card") ?? document.body;
    const els = selectCardAudio(root, {
      scope,
      frontSrcs: frontAudioSrcs,
      skipSrcs: Array.isArray(opts.skipSrcs) ? opts.skipSrcs : undefined,
    });
    if (!els.length) return;
    stopCardAudio();
    const token = audioPlayToken;
    for (const el of els) {
      if (token !== audioPlayToken) return;
      try {
        el.currentTime = 0;
      } catch {}
      const outcome = await new Promise((resolve) => {
        const cleanup = () => {
          el.removeEventListener("ended", onEnd);
          el.removeEventListener("error", onErr);
          el.removeEventListener("pause", onPause);
        };
        const onEnd = () => { cleanup(); resolve("ended"); };
        const onErr = () => { cleanup(); resolve("error"); };
        const onPause = () => { if (!el.ended) { cleanup(); resolve("paused"); } };
        el.addEventListener("ended", onEnd, { once: true });
        el.addEventListener("error", onErr, { once: true });
        el.addEventListener("pause", onPause);
        Promise.resolve(el.play())
          .then(() => {
            if (token !== audioPlayToken) {
              try {
                el.pause();
                el.currentTime = 0;
              } catch {}
              cleanup();
              resolve("stopped");
            }
          })
          .catch(() => {
            cleanup();
            resolve("error");
          });
      });
      if (token !== audioPlayToken || outcome === "paused" || outcome === "stopped") return;
    }
  };
  const AWAITING = "data-etude-awaiting";
  const ownMedia = (u) => {
    try {
      const media = new URL("media/", document.baseURI), h = new URL(u, document.baseURI);
      return h.origin === media.origin && h.pathname.startsWith(media.pathname);
    } catch {
      return false;
    }
  };
  // The collection URL an image failed to load. The serverless build keeps it in data-etude-src (frame-shim.js).
  const missedUrl = (img) => {
    const url = img.getAttribute("data-etude-src") ?? img.getAttribute("src");
    return url && !/^(data|blob):/.test(url) && ownMedia(url) ? url : null;
  };
  const onItsWay = (img) => {
    const w = Number(img.getAttribute("width")) || (img.clientWidth > 48 ? img.clientWidth : 240);
    const h = Number(img.getAttribute("height")) || (img.clientHeight > 48 ? img.clientHeight : Math.round(w * 0.625));
    const ink = getComputedStyle(img.parentElement ?? document.body).color || "rgb(128, 128, 128)";
    const small = Math.min(w, h), size = Math.max(10, Math.min(15, Math.round(small / 7))), icon = Math.max(12, Math.min(28, Math.round(small / 4)));
    const title = api ? api.t("card.runtime.imageOnItsWay", "Image on its way") : "Image on its way";
    const sub = api ? api.t("card.runtime.stillSyncing", "Still syncing") : "Still syncing";
    const words = h >= icon + size * 3.4 && title.length * size * 0.56 <= w - 16;
    const top = words ? (h - (icon + size * 3)) / 2 : (h - icon) / 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="8" fill="${ink}" fill-opacity=".06" stroke="${ink}" stroke-opacity=".3" stroke-dasharray="5 4"/>` +
      `<g transform="translate(${(w - icon) / 2} ${top}) scale(${icon / 24})" fill="none" stroke="${ink}" stroke-opacity=".7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">` +
      `<path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></g>` +
      (words
        ? `<g font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" text-anchor="middle" fill="${ink}">` +
          `<text x="${w / 2}" y="${top + icon + size * 1.6}" font-size="${size}" font-weight="600" fill-opacity=".85">${escapeHtml(title)}</text>` +
          `<text x="${w / 2}" y="${top + icon + size * 2.9}" font-size="${Math.round(size * 0.85)}" fill-opacity=".55">${escapeHtml(sub)}</text></g>`
        : "") +
      `</svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  };
  const awaitImage = (img, url) => {
    img.removeAttribute("data-etude-src");
    img.setAttribute(AWAITING, url);
    img.src = onItsWay(img);
  };
  addEventListener("error", (e) => {
    const img = e.target;
    if (!mediaPending || !(img instanceof HTMLImageElement) || img.hasAttribute(AWAITING)) return;
    const url = missedUrl(img);
    if (url) awaitImage(img, url);
  }, true);
  const again = (url) => {
    const u = new URL(url, document.baseURI);
    u.searchParams.set("etude-retry", String(Date.now()));
    return u.href;
  };
  const retryMedia = () => {
    for (const img of document.querySelectorAll(`img[${AWAITING}]`)) {
      const url = img.getAttribute(AWAITING);
      img.removeAttribute(AWAITING);
      img.src = again(url);
    }
    for (const img of document.querySelectorAll("img[src]")) {
      if (!img.complete || img.naturalWidth > 0 || !ownMedia(img.src)) continue;
      img.src = again(img.src);
    }
    for (const el of document.querySelectorAll("audio, video")) {
      if (!el.error && el.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE) continue;
      const src = el.currentSrc || el.getAttribute("src") || el.querySelector("source[src]")?.getAttribute("src");
      if (src && ownMedia(src)) el.load();
    }
  };
  const setMediaPending = (pending) => {
    mediaPending = pending;
    // Files stopped coming: each waiting image tries once more, and one still missing shows as missing.
    if (!pending) return retryMedia();
    for (const img of document.querySelectorAll("img")) {
      if (img.hasAttribute(AWAITING)) continue;
      const url = missedUrl(img);
      if (url && (img.hasAttribute("data-etude-src") || (img.complete && img.naturalWidth === 0))) awaitImage(img, url);
    }
  };
  window.addEventListener("message", async (e) => {
    if (e.source !== parent) return;
    const msg = e.data;
    if (!msg || msg.etude !== 1) return;
    if (msg.type === "init") {
      mediaPending = !!msg.mediaPending;
      applyTheme(msg.theme);
      document.documentElement.lang = msg.locale === "en-XA" ? "en" : (msg.locale || "en");
      document.body.dataset.mode = msg.mode ?? "answer";
      const split = splitResultBlocks(templateHtml);
      blocks = split.blocks;
      api = createApi(msg, assets);
      setScreenVar(api.screen.height);
      // Parse inertly: an `autofocus` attribute inserted into this cross-origin frame makes Chrome log
      // an error and does nothing. focusCard() honours it as data-autofocus instead.
      const tpl = document.createElement("template");
      tpl.innerHTML = expand(split.html, api.view);
      for (const el of tpl.content.querySelectorAll("[autofocus]")) {
        el.removeAttribute("autofocus");
        el.setAttribute("data-autofocus", "");
      }
      // Gallery thumbnails are non-interactive: silence all audio (etude.play, <audio>, Web Audio, speech) before the card runs.
      if (api.mode === "preview") {
        audio.mute();
        for (const el of tpl.content.querySelectorAll("[autoplay]")) {
          el.removeAttribute("autoplay");
          el.muted = true;
        }
      }
      api.root.replaceChildren(tpl.content);
      applyCardI18n(api.root, api.t);
      watchCodeBlocks(api.root);
      frontAudioSrcs = [];
      window.__etudeFrontAudioSrcs = frontAudioSrcs;
      const showResult = api._result;
      api._result = (result, opts = {}) => {
        if (api.mode !== "result") {
          frontAudioSrcs = markFrontAudio(api.root);
          window.__etudeFrontAudioSrcs = frontAudioSrcs;
        }
        dock?.stop();
        // Leaves before the result goes on, so the change can be animated (see morph()).
        const before = opts.morph !== false && api.morph !== false && !motionReduced() ? morphLeaves(api.root) : null;
        if (result?.preview) document.body.dataset.preview = "1";
        fillResultSlots({ ...api.view, ...(result?.key ?? {}), grade: result?.grade });
        applyCardI18n(api.root, api.t);
        showResult(result);
        if (before && api.morph !== false) {
          const m = morph(before, api.root);
          if (m) send("morph", { leaving: m.leaving });
        }
        stickyPrompt?.check();
      };
      if (msg.result?.preview) document.body.dataset.preview = "1";
      if (msg.result) {
        fillResultSlots({ ...api.view, ...(msg.result.key ?? {}), grade: msg.result.grade });
        applyCardI18n(api.root, api.t);
      }
      stickyPrompt?.stop();
      stickyPrompt = null;
      if (msg.dock && api.mode === "answer") dock = installDock(api, send);
      if (api.mode !== "preview") stickyPrompt = installStickyPrompt(api, send);
      try {
        await main(api);
      } catch (err) {
        api.root.insertAdjacentHTML("beforeend", `<pre class="e-error">${escapeHtml(err?.stack ?? err)}</pre>`);
        send("error", { message: String(err?.message ?? err) });
      }
      if (!msg.result && (msg.mode ?? "answer") !== "result") {
        frontAudioSrcs = markFrontAudio(api.root);
        window.__etudeFrontAudioSrcs = frontAudioSrcs;
        send("audio-srcs", { srcs: frontAudioSrcs });
      }
      dock?.check();
      stickyPrompt?.check();
      observeSize();
      // Handed over from another frame showing the same card (Watch filling in an example answer):
      // animate from where that frame's pieces were.
      if (Array.isArray(msg.morphFrom) && api.morph !== false) morph(msg.morphFrom, api.root);
      send("mounted");
      // A preview (a gallery thumbnail, the inspector's card) never takes the focus: it would scroll the page to itself.
      // Nor does one whose field the app shows: the next thing to focus would be some button in the card.
      if (msg.mode !== "result" && msg.mode !== "preview" && msg.focus !== false && !dock?.docked) focusCard(api.root);
    } else if (msg.type === "collect") api?._collect(msg.anyway === true && !!dock?.docked);
    else if (msg.type === "result") api?._result(msg.result, { morph: msg.morph });
    else if (msg.type === "snapshot") send("snapshot", { req: msg.req, leaves: api && api.morph !== false && !motionReduced() ? serializeLeaves(morphLeaves(api.root)) : null });
    else if (msg.type === "theme") applyTheme(msg.theme);
    else if (msg.type === "locale") api?._locale(msg.locale, msg.strings, msg.stringLocales);
    else if (msg.type === "screen") api?._screen(msg.height, msg.fullscreen);
    else if (msg.type === "focus") {
      if (!dock?.docked) focusCard(api?.root);
    } else if (msg.type === "dock-input") dock?.setValue(msg.value);
    else if (msg.type === "dock-stage") dock?.stage(typeof msg.height === "number" ? msg.height : null);
    else if (msg.type === "record-result") api?._recordResult(msg.req, !!msg.ok, msg.result, msg.error);
    else if (msg.type === "midi-state") api?._midiState(msg);
    else if (msg.type === "midi-message") api?._midiMessage(msg);
    else if (msg.type === "media") retryMedia();
    else if (msg.type === "media-state") setMediaPending(!!msg.pending);
    else if (msg.type === "audio") {
      if (msg.action === "stop") stopCardAudio();
      else if (msg.action === "play" || msg.action === "replay") void playCardAudio({ scope: msg.scope, skipSrcs: msg.skipSrcs });
    }
  });
  forwardKeys();
  watchFields();
  send("loaded");
}

/**
 * Boots a sandboxed Deck Home frame (`home.html` / `home.css` / `home.js`).
 * Receives read-only deck summary (`deck`, `subdecks`, `cards`, `stats`) and sends
 * `openDeck`, `openCard`, `study`, and `setPref` back to the host.
 */
export function bootHome(main, templateHtml, assets) {
  let api = null;
  let updateHandlers = [];
  const assetNames = Object.keys(assets?.files ?? {}).sort();
  function createHomeApi(init) {
    const root = document.getElementById("home");
    const h = {
      deck: init.deck ?? null,
      subdecks: init.subdecks ?? [],
      cards: init.cards ?? [],
      stats: init.stats ?? {},
      prefs: { ...(init.prefs ?? {}) },
      root,
      assets: assetNames,
      asset(name) {
        const hash = Object.hasOwn(assets?.files ?? {}, name) ? assets.files[name] : undefined;
        if (hash === undefined) throw new Error(`unknown asset "${name}"`);
        return new URL(`type-assets/${encodeURIComponent(assets.type)}/${encodeURIComponent(name)}?h=${hash}`, document.baseURI).href;
      },
      md,
      mdInline: (s) => md(s, { inline: true }),
      tex: (src, display = false) => renderMath(String(src ?? ""), display),
      escape: escapeHtml,
      play: (url) => audio.play(url),
      setPref(key, value) {
        if (typeof key !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(key)) throw new Error("a preference key is 1 to 64 letters, digits, '_', '.' or '-'");
        const v = value === undefined ? null : JSON.parse(JSON.stringify(value));
        if (v === null) delete h.prefs[key];
        else h.prefs[key] = v;
        send("set-pref", { key, value: v });
      },
      openDeck(name) {
        if (typeof name !== "string" || !name.trim()) return;
        send("open-deck", { deck: name });
      },
      openCard(cardId) {
        const id = Number(cardId);
        if (!Number.isInteger(id) || id <= 0) return;
        send("open-card", { cardId: id });
      },
      study(opts = {}) {
        send("study", { deck: typeof opts?.deck === "string" ? opts.deck : undefined, q: typeof opts?.q === "string" ? opts.q : undefined, ahead: opts?.ahead === true });
      },
      track(action, props) {
        if (typeof action !== "string" || !/^[a-z0-9][a-z0-9_.:/-]{0,63}$/i.test(action.trim())) return;
        send("track", { action: action.trim().toLowerCase(), props: props && typeof props === "object" && !Array.isArray(props) ? props : undefined });
      },
      onUpdate(fn) {
        updateHandlers.push(fn);
      },
      $(sel) {
        return root.querySelector(sel);
      },
      $$(sel) {
        return [...root.querySelectorAll(sel)];
      },
      html(strings, ...values) {
        return strings.reduce((out, s, i) => out + s + (i < values.length ? escapeHtml(values[i]) : ""), "");
      },
    };
    return h;
  }
  window.addEventListener("message", async (e) => {
    if (e.source !== parent) return;
    const msg = e.data;
    if (!msg || msg.etude !== 1) return;
    if (msg.type === "init") {
      applyTheme(msg.theme);
      updateHandlers = [];
      api = createHomeApi(msg);
      const tpl = document.createElement("template");
      tpl.innerHTML = expand(templateHtml, { deck: api.deck ?? {}, stats: api.stats ?? {} });
      api.root.replaceChildren(tpl.content);
      watchCodeBlocks(api.root);
      try {
        await main(api);
      } catch (err) {
        api.root.insertAdjacentHTML("beforeend", `<pre class="e-error">${escapeHtml(err?.stack ?? err)}</pre>`);
        send("error", { message: String(err?.message ?? err) });
      }
      observeSize();
      send("mounted");
    } else if (msg.type === "update" && api) {
      api.deck = msg.deck ?? api.deck;
      api.subdecks = msg.subdecks ?? api.subdecks;
      api.cards = msg.cards ?? api.cards;
      api.stats = msg.stats ?? api.stats;
      for (const fn of updateHandlers) fn({ deck: api.deck, subdecks: api.subdecks, cards: api.cards, stats: api.stats });
    } else if (msg.type === "theme") {
      applyTheme(msg.theme);
    }
  });
  send("loaded");
}

export { md, escapeHtml, expand };
