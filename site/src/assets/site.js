import katex from "../runtime/vendor/katex.js";
import math from "../runtime/mathexpr.js";
import { PRELUDE, GALLERY, SCHEDULERS, PREVIEW_THEMES } from "../data.js";
import { initMiniGames } from "./minigames.js";
import { initWorkspace, drawSpecimens } from "./showcase.js";
import { initArchitecture } from "./modularity.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SITE_ROOT = document.documentElement.dataset.siteRoot ?? "";
const PT = document.documentElement.lang?.toLowerCase().startsWith("pt");
const SITE_I18N = (() => {
  const el = $("#site-i18n");
  if (!el) return null;
  try { return JSON.parse(el.textContent || "null"); } catch { return null; }
})();
const SJ = SITE_I18N?.js ?? {};
const sf = (tpl, vars = {}) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

if (SITE_I18N?.repertoire) {
  const { groups = {}, entries = {} } = SITE_I18N.repertoire;
  for (const e of GALLERY) {
    if (groups[e.group]) e.group = groups[e.group];
    if (entries[e.type]) { e.label = entries[e.type][0]; e.desc = entries[e.type][1]; }
  }
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const tex = (s, display = false) => katex.renderToString(s, { throwOnError: false, displayMode: display, output: "html" });

function md(s) {
  return String(s ?? "")
    .split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\n\n)/)
    .map((p) => {
      if (p.startsWith("$$")) return tex(p.slice(2, -2), true);
      if (p.startsWith("$") && p.length > 2) return tex(p.slice(1, -1));
      if (p.startsWith("**")) return `<strong>${esc(p.slice(2, -2))}</strong>`;
      if (p.startsWith("*") && p.length > 2) return `<em>${esc(p.slice(1, -1))}</em>`;
      if (p.startsWith("`")) return `<code>${esc(p.slice(1, -1))}</code>`;
      if (p === "\n\n") return "<br>";
      return esc(p);
    })
    .join("");
}

function whenVisible(el, fn, margin = "0px 0px 25% 0px") {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < innerHeight * 1.25) { fn(); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (io.disconnect(), fn())), { rootMargin: margin });
  io.observe(el);
}

// ------------------------------------------------------------ chrome & theme
const ann = $("[data-announce]");
if (ann) {
  try { if (sessionStorage.getItem("etude.ann.hide") === "1") ann.hidden = true; } catch {}
  $("[data-announce-close]", ann)?.addEventListener("click", () => {
    ann.hidden = true;
    try { sessionStorage.setItem("etude.ann.hide", "1"); } catch {}
  });
}

// Live Light / Dark theme toggle with real-time card iframe sync
const THEME_VARS = ["--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--muted", "--muted-foreground", "--secondary", "--secondary-foreground", "--border", "--input", "--primary", "--primary-foreground", "--accent", "--accent-foreground", "--ring", "--destructive", "--success", "--warning", "--danger", "--highlight", "--again", "--hard", "--good", "--easy", "--new", "--learn", "--review", "--radius", "--font-sans", "--font-mono"];
const liveFrames = new Set();

function theme(seamless = false) {
  const cs = getComputedStyle(document.documentElement);
  const vars = {};
  for (const v of THEME_VARS) { const val = cs.getPropertyValue(v).trim(); if (val) vars[v] = val; }
  if (seamless && vars["--background"]) vars["--card"] = vars["--background"];
  const scheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  return { scheme, vars };
}

function broadcastTheme() {
  for (const f of liveFrames) {
    if (!f.isConnected) { liveFrames.delete(f); continue; }
    f.contentWindow?.postMessage({ etude: 1, type: "theme", theme: theme(f.dataset.seamless === "1") }, "*");
  }
}

function syncThemeControls() {
  const cur = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  $$("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
}

function commitTheme(next) {
  document.documentElement.dataset.theme = next;
  const meta = $("#meta-theme");
  if (meta) meta.content = next === "dark" ? "#0d0e10" : "#ffffff";
  try { localStorage.setItem("etude.site.theme", next); } catch {}
  syncThemeControls();
  broadcastTheme();
}

function applyTheme(next, triggerEl = null, ev = null) {
  const cur = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  if (next === cur) return;

  const btn = $("[data-theme-toggle]");
  if (btn) {
    btn.classList.add("is-spinning");
    setTimeout(() => btn.classList.remove("is-spinning"), 360);
  }

  if (reduced) {
    commitTheme(next);
    return;
  }

  if (typeof document.startViewTransition === "function") {
    let x = innerWidth - 48;
    let y = 32;
    if (ev && typeof ev.clientX === "number" && (ev.clientX || ev.clientY)) {
      x = ev.clientX;
      y = ev.clientY;
    } else if (triggerEl) {
      const r = triggerEl.getBoundingClientRect();
      if (r.width || r.height) {
        x = r.left + r.width / 2;
        y = r.top + r.height / 2;
      }
    }
    const endRadius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.classList.add("theme-vt");
    const vt = document.startViewTransition(() => {
      commitTheme(next);
      void document.documentElement.offsetWidth;
    });
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration: 540, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    vt.finished.finally(() => {
      document.documentElement.classList.remove("theme-vt");
    });
    return;
  }

  document.documentElement.classList.add("theme-fading");
  commitTheme(next);
  setTimeout(() => document.documentElement.classList.remove("theme-fading"), 360);
}

syncThemeControls();

$("[data-theme-toggle]")?.addEventListener("click", (e) => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", e.currentTarget, e);
});

$$("[data-theme-set]").forEach((b) => {
  b.addEventListener("click", (e) => applyTheme(b.dataset.themeSet === "dark" ? "dark" : "light", e.currentTarget, e));
});

// Mobile glass navigation drawer (slide-down sheet with ESC, backdrop click, focus trap, inert, scroll lock, resize cleanup)
{
  const toggle = $("[data-nav-toggle]");
  const drawer = $("[data-nav-drawer]");
  if (toggle && drawer) {
    const panel = $(".nav-drawer-panel", drawer);
    const openLabel = PT ? "Abrir menu" : "Open menu";
    const closeLabel = PT ? "Fechar menu" : "Close menu";
    const bgEls = () => $$("main, footer");
    const focusables = () =>
      panel
        ? [...panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
            .filter((el) => el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden")
        : [];
    const setOpen = (open, { restoreFocus = false } = {}) => {
      drawer.classList.toggle("is-open", open);
      drawer.setAttribute("aria-hidden", String(!open));
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? closeLabel : openLabel);
      document.documentElement.classList.toggle("nav-locked", open);
      bgEls().forEach((el) => { if ("inert" in el) el.inert = open; });
      if (open) {
        requestAnimationFrame(() => focusables()[0]?.focus());
      } else if (restoreFocus) {
        toggle.focus();
      }
    };
    toggle.addEventListener("click", () => setOpen(!drawer.classList.contains("is-open")));
    drawer.addEventListener("click", (e) => {
      if (e.target.closest("[data-nav-close]")) setOpen(false, { restoreFocus: true });
      else if (e.target.closest("[data-nav-link]")) setOpen(false);
    });
    addEventListener("keydown", (e) => {
      if (!drawer.classList.contains("is-open")) return;
      if (e.key === "Escape") {
        setOpen(false, { restoreFocus: true });
        return;
      }
      if (e.key === "Tab") {
        const list = focusables();
        if (!list.length) return;
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !panel?.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panel?.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    const mq = matchMedia("(min-width: 980px)");
    mq.addEventListener?.("change", (e) => { if (e.matches && drawer.classList.contains("is-open")) setOpen(false); });
  }
}

// Act 3 (#memory): 2-tab mobile switcher (Exam scheduling | Open-answer grading)
{
  const bar = $(".mem-mobile-tabs");
  const grid = $("#memory .memory-grid");
  if (bar && grid) {
    const tabs = $$("[data-mem-tab]", bar);
    const select = (id) => {
      grid.dataset.memActive = id;
      tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.memTab === id)));
      const panel = document.getElementById(id);
      if (panel) panel.classList.add("is-in");
      if (id === "exam") requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    };
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mem-tab]");
      if (b) select(b.dataset.memTab);
    });
  }
}

initWorkspace($("[data-workspace]"), PT, SCHEDULERS.drill, PREVIEW_THEMES);
drawSpecimens($("[data-gallery]"), PT, tex);

// Act 5B (#compare): 1-vs-1 mobile competitor picker + 4-row default disclosure + data-label fallback
{
  const wrap = $("#compare .cmp-table-wrap");
  const bar = $("#compare .cmp-mobile-tabs");
  const expandBtn = $("#compare [data-cmp-expand]");
  if (wrap) {
    const headers = $$("thead th", wrap).map((th) => th.textContent.trim());
    $$("tbody tr", wrap).forEach((tr) => {
      $$("td", tr).forEach((td, i) => {
        if (i > 0 && !td.hasAttribute("data-label") && headers[i]) td.setAttribute("data-label", headers[i]);
      });
    });
    if (bar) {
      const tabs = $$("[data-cmp-tab]", bar);
      bar.addEventListener("click", (e) => {
        const b = e.target.closest("[data-cmp-tab]");
        if (!b) return;
        const key = b.dataset.cmpTab;
        wrap.dataset.cmpActive = key;
        tabs.forEach((t) => t.setAttribute("aria-selected", String(t === b)));
      });
    }
    if (expandBtn) {
      const moreLabel = PT ? "Ver todos os 9 critérios" : "Show all 9 comparisons";
      const lessLabel = PT ? "Mostrar menos" : "Show fewer";
      expandBtn.addEventListener("click", () => {
        const expanded = wrap.dataset.cmpExpanded !== "true";
        wrap.dataset.cmpExpanded = String(expanded);
        expandBtn.setAttribute("aria-expanded", String(expanded));
        expandBtn.textContent = expanded ? lessLabel : moreLabel;
      });
    }
  }
}

// Compact mobile accordion footer (<= 640px; desktop/tablet stay open via CSS)
{
  const groups = $$(".footer .wrap > div:not(.footer-brand-col):not(.fine)");
  const mqMobile = matchMedia("(max-width: 640px)");
  groups.forEach((group) => {
    const h4 = group.querySelector("h4");
    const ul = group.querySelector("ul");
    if (!h4 || !ul || h4.querySelector(".footer-acc-btn")) return;
    const label = h4.textContent.trim();
    group.dataset.footerGroup = "false";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "footer-acc-btn";
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = `<span>${esc(label)}</span><span class="footer-acc-ic" aria-hidden="true"></span>`;
    h4.textContent = "";
    h4.appendChild(btn);
    btn.addEventListener("click", () => {
      if (!mqMobile.matches) return;
      const open = group.dataset.footerGroup !== "true";
      group.dataset.footerGroup = String(open);
      btn.setAttribute("aria-expanded", String(open));
    });
  });
}

// Center tapped pills purely horizontally inside scrollable rails (never scrolls the page vertically)
function scrollPillIntoView(el) {
  const parent = el?.parentElement;
  if (!parent || parent.scrollWidth <= parent.clientWidth + 4) return;
  const target = el.offsetLeft - (parent.clientWidth - el.offsetWidth) / 2;
  parent.scrollTo({ left: Math.max(0, target), behavior: reduced ? "auto" : "smooth" });
}
$("[data-minigames]")?.addEventListener("click", (e) => {
  const t = e.target.closest("[data-mg-tab]");
  if (t) scrollPillIntoView(t);
});

// GitHub star count
fetch("https://api.github.com/repos/Zibhelina/etude")
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    const n = d?.stargazers_count;
    const el = $("[data-stars]");
    if (el && n > 0) { el.textContent = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n); el.hidden = false; }
  })
  .catch(() => {});

// ----------------------------------------- HERO 60FPS PRODUCT VIDEO CONTROLLER
{
  const wrap = $("[data-hero-video-wrap]");
  const vid = wrap && $("[data-hero-video]", wrap);
  const deck = wrap && $(".hero-video-deck", wrap);
  const toggle = wrap && $("[data-hero-vid-toggle]", wrap);
  const scrub = wrap && $("[data-hero-vid-scrub]", wrap);
  const fill = wrap && $("[data-hero-vid-fill]", wrap);
  if (vid && deck) {
    const syncBtn = () => {
      const paused = vid.paused;
      deck.classList.toggle("paused", paused);
      if (!toggle) return;
      toggle.setAttribute("aria-label", paused ? (PT ? "Reproduzir vídeo" : "Play video") : (PT ? "Pausar vídeo" : "Pause video"));
      toggle.innerHTML = paused
        ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5.2v13.6a.8.8 0 0 0 1.22.68l10.8-6.8a.8.8 0 0 0 0-1.36L8.22 4.52A.8.8 0 0 0 7 5.2z"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>`;
    };
    const flip = () => { if (vid.paused) vid.play().catch(() => {}); else vid.pause(); };
    toggle?.addEventListener("click", (e) => { e.stopPropagation(); flip(); });
    vid.addEventListener("click", flip);
    vid.addEventListener("play", syncBtn);
    vid.addEventListener("pause", syncBtn);
    scrub?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!vid.duration) return;
      const r = scrub.getBoundingClientRect();
      vid.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * vid.duration;
    });
    const tick = () => {
      if (vid.duration && fill) {
        const pct = (vid.currentTime / vid.duration) * 100;
        fill.style.width = `${pct.toFixed(2)}%`;
        scrub?.setAttribute("aria-valuenow", String(Math.round(pct)));
      }
      requestAnimationFrame(tick);
    };
    if (reduced) vid.pause();
    syncBtn();
    requestAnimationFrame(tick);
  }
}

initMiniGames($("[data-minigames]"), PT);
initArchitecture($("[data-architecture]"), PT);

// --------------------------------------------------------- card runtime engine
const SANDBOX = "allow-scripts allow-same-origin";
function runScript(body, params, args, seed) {
  const bindings = params.map((p) => (p === "rng" ? `__makeRng(${seed >>> 0})` : `__args[${JSON.stringify(p)}]`)).join(", ");
  const src = `${PRELUDE}\nstd.math = __math;\nconst __fn = function (${params.join(", ")}) {\n${body}\n};\nreturn JSON.stringify(__fn(${bindings}) ?? null);`;
  return JSON.parse(new Function("__args", "__math", src)(args, math));
}
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function prepare(demo, seed, face = "main") {
  let fields = { ...demo.fields };
  if (typeof fields.generator === "string") {
    fields = { ...fields, ...runScript(fields.generator, ["rng"], {}, seed) };
    delete fields.generator;
  }
  if (demo.prepare) {
    const out = runScript(demo.prepare, ["fields", "face", "rng"], { fields, face }, hashString(`${seed}:${demo.id}:${face}`));
    return { view: out?.view ?? {}, key: out?.key ?? {}, fields };
  }
  const view = {}, key = {};
  for (const [k, v] of Object.entries(fields)) (demo.private.includes(k) ? key : view)[k] = v;
  return { view, key, fields };
}
const verdictOf = (s) => (s == null ? "ungraded" : s >= 0.999 ? "correct" : s <= 0.001 ? "incorrect" : "partial");
const suggest = (s) => (s == null ? null : s >= 0.95 ? 3 : s >= 0.5 ? 2 : 1);
const VERDICT = SJ.verdict ?? { correct: "Correct", partial: "Partly right", incorrect: "Not quite" };
const metricLine = (metrics, details) => metrics
  .map((m) => { const v = details?.[m.key]; return v == null ? null : `<b class="tabular">${Number(v).toFixed(m.digits ?? 0)}${m.unit === "%" ? "%" : m.unit ? ` ${m.unit}` : ""}</b> ${esc(m.label.toLowerCase().replace(m.unit === "s" ? /^seconds\s+/ : /^$/, ""))}`; })
  .filter(Boolean).join(" · ");

function frameSwapper(body, loader) {
  let timer = null, shown = null;
  return {
    add(frame) {
      clearTimeout(timer);
      for (const f of $$("iframe", body)) if (f !== shown) { liveFrames.delete(f); f.remove(); }
      if (shown) {
        liveFrames.delete(shown);
        shown.remove();
        shown = null;
      }
      body.appendChild(frame);
      liveFrames.add(frame);
      timer = setTimeout(() => loader?.classList.remove("hide"), 140);
    },
    mounted(frame) {
      clearTimeout(timer);
      if (shown && shown !== frame) { liveFrames.delete(shown); shown.remove(); }
      shown = frame;
      frame.classList.remove("loading");
      loader?.classList.add("hide");
    },
    clear() {
      clearTimeout(timer);
      for (const f of $$("iframe", body)) { liveFrames.delete(f); f.remove(); }
      shown = null;
    },
  };
}

const byType = new Map((GALLERY ?? []).map((e) => [e.type, e]));
const SUBJECTS = {
  chess: ["chess", "sprint", "typing"],
  math: ["math", "unit-circle", "plot", "numeric", "estimate"],
  music: ["chord", "staff", "interval"],
  maps: ["element", "country-map", "balance", "timeline", "color", "order"],
  code: ["code", "bug-hunt", "regex", "graph-walk", "bits", "flippy"],
  languages: ["draw", "cloze", "typed", "match", "free", "basic", "mcq"],
};
const subjectNames = SJ.subjects ?? { chess: "Chess & Speed", math: "Math", music: "Music", maps: "Maps & Science", code: "Code", languages: "Languages & Proofs" };
// Match the opening examples to the gallery artwork. Subsequent examples use fresh seeds.
const openingSeeds = { chord: 54, "unit-circle": 19 };

function createCardRunner(box, { seamless = false } = {}) {
  const chips = $("[data-ex-chips]", box), ratings = $(".ex-ratings", box);
  const body = $("[data-ex-body]", box) ?? $(".ex-body", box), loader = $("[data-ex-loader]", box) ?? $(".ex-loader", box);
  const checkBtn = $("[data-ex-check]", box), nextBtn = $("[data-ex-next]", box), verdictEl = $("[data-ex-verdict]", box) ?? $(".ex-verdict", box);
  const coarse = matchMedia("(pointer: coarse)").matches;
  const AGAIN = SJ.again ?? { variant: "Another example", shuffle: "Shuffle again", reset: "Start over" };
  const CHECK = SJ.check ?? { self: "Show answer", ai: "Show reference", default: "Check" };
  const swap = frameSwapper(body, loader);
  const variantIdx = new Map();
  let cur = null;
  let loadWatch = null;
  const stage = $(".ex-stage", box);
  const types = Object.values(SUBJECTS).flat().filter(t => byType.has(t));
  const picker = $(".ex-picker", box);
  const menu = $("#card-menu", box);

  function step(delta) {
    const at = types.indexOf(cur?.type);
    openType(types[(at + delta + types.length) % types.length]);
  }

  if (menu) {
    $(".ex-index", menu).innerHTML = Object.entries(SUBJECTS).map(([sub, group]) =>
      `<div role="tablist" aria-label="${esc(subjectNames[sub])}"><strong>${esc(subjectNames[sub])}</strong>` +
      group.filter(t => byType.has(t)).map(t =>
        `<button type="button" class="stage-tab" role="tab" data-ex-type="${t}" aria-selected="false">${esc(byType.get(t).label)}</button>`
      ).join("") + "</div>"
    ).join("");
    picker.addEventListener("click", () => {
      menu.showModal();
      $("[aria-selected=true]", menu)?.focus();
    });
    menu.addEventListener("click", e => {
      if (e.target === menu || e.target.closest("header button")) menu.close();
    });
    menu.addEventListener("keydown", e => {
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const tabs = $$(".stage-tab", menu);
      tabs[(tabs.indexOf(document.activeElement) + delta + tabs.length) % tabs.length].focus();
    });
    $$("[data-step]", box).forEach(b => b.addEventListener("click", () => step(Number(b.dataset.step))));
    ratings.addEventListener("click", e => {
      const rating = e.target.closest(".rate");
      if (rating?.dataset.r === "1") openType(cur.type, { fresh: true });
      else if (rating) step(1);
    });
    // Sympathetic waves respond to notes selected in the live frame.
    const waves = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    waves.setAttribute("class", "ex-waves");
    waves.setAttribute("aria-hidden", "true");
    waves.setAttribute("viewBox", "0 0 1200 300");
    waves.innerHTML = Array.from({ length: 26 }, (_, i) =>
      `<path d="M0 150 C120 ${i * 13 - 130} 145 ${440 - i * 10} 300 150 H900 C1055 ${i * 10 - 140} 1080 ${430 - i * 13} 1200 150"/>`
    ).join("");
    box.prepend(waves);
  }
  const shortcut = $("kbd", checkBtn);
  if (shortcut && !/Mac|iPhone|iPad/.test(navigator.platform)) shortcut.textContent = "Ctrl ↵";

  const post = (msg) => cur?.frame.contentWindow?.postMessage({ etude: 1, ...msg }, "*");

  function shortcutCheck() {
    if (cur.phase === "answer" && !checkBtn.hidden && !checkBtn.disabled) post({ type: "collect" });
    else if (cur.phase === "result") openType(cur.type, { fresh: true, focus: true });
  }

  // Pointer interaction can leave focus in the parent document.
  addEventListener("keydown", e => {
    if (!cur || e.repeat || e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    if (!box.open && ($("dialog[open]") || !menu || (!box.contains(e.target) && e.target !== document.body))) return;
    const bounds = cur.frame.getBoundingClientRect();
    if (bounds.top >= innerHeight || bounds.bottom <= 0) return;
    e.preventDefault();
    shortcutCheck();
  });

  function openType(type, { fresh = false, focus = false } = {}) {
    clearTimeout(loadWatch);
    const entry = byType.get(type);
    if (!entry) return;
    let k = variantIdx.get(type) ?? 0;
    if (fresh && entry.items.length > 1) k = (k + 1) % entry.items.length;
    variantIdx.set(type, k);
    const item = entry.items[k];
    const seed = (!fresh && openingSeeds[type]) || (Math.random() * 2 ** 32) >>> 0;
    $$("[data-ex-type]", box).forEach(b => b.setAttribute("aria-selected", String(b.dataset.exType === type)));
    if (menu) {
      const sub = Object.keys(SUBJECTS).find(k => SUBJECTS[k].includes(type));
      $("[data-current]", picker).innerHTML = `<b>${esc(subjectNames[sub])}</b> ${esc(entry.label)}`;
      $(".ex-count", box).textContent = `${String(types.indexOf(type) + 1).padStart(2, "0")} / ${types.length}`;
      ratings.hidden = true;
      box.dataset.card = type;
      box.classList.remove("has-notes");
    }
    if (verdictEl) verdictEl.innerHTML = "";
    if (checkBtn) {
      checkBtn.hidden = !!entry.auto;
      checkBtn.disabled = true;
      if (checkBtn.firstChild) checkBtn.firstChild.textContent = `${CHECK[entry.grader] ?? (CHECK.default ?? "Check")} `;
    }
    if (nextBtn) {
      nextBtn.innerHTML = `${entry.auto ? (SJ.playAgain ?? "Play again") : (AGAIN[entry.again] ?? SJ.anotherCard ?? "Another example")} <svg aria-hidden="true" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6.5 6.5 0 1 0 .2 4M16 3v5h-5"/></svg>`;
      nextBtn.classList.remove("btn-primary");
      nextBtn.classList.add("btn-ghost");
    }
    let prep;
    try { prep = prepare({ id: item.id, fields: item.fields, prepare: entry.prepare, private: entry.private }, seed, item.face ?? "main"); }
    catch (e) { if (verdictEl) verdictEl.textContent = sf(SJ.prepareError ?? "Couldn't load the card: {message}", { message: e.message }); return; }
    if (PT && SJ.prompts?.[item.id]) prep.view.prompt = SJ.prompts[item.id];
    if (PT && SJ.explanations[item.id]) prep.key.explanation = SJ.explanations[item.id];
    if (PT && SJ.references[item.id]) prep.key.reference = SJ.references[item.id];
    if (PT && type === "basic") Object.assign(prep.key, SJ.sky);
    if (PT && type === "country-map") {
      // The map uses the English region id while the answer label comes from the key.
      prep.key.country = SJ.cardUi[prep.key.country] ?? prep.key.country;
    }
    if (PT && type === "element" && prep.key.names) {
      const local = SJ.elementNames[item.fields.name];
      if (local) {
        prep.key.names.unshift(local);
        prep.key.tile.name = local;
      }
    }
    if (PT && type === "cloze") {
      for (const options of prep.key.answers) {
        if (options.includes("5")) options.push("cinco");
        if (options.includes("7")) options.push("sete");
      }
    }
    if (PT && type === "chord") {
      prep.view.name = prep.view.name.replace(/ (.+)$/, (_, quality) => " " + (SJ.qualities[quality] ?? quality));
      prep.key.explanation = prep.view.size === 3 ? SJ.triads : SJ.sevenths;
    }
    const old = cur?.frame;
    const frame = document.createElement("iframe");
    frame.title = sf(SJ.cardFrameTitle ?? "{name} card", { name: entry.label });
    frame.setAttribute("sandbox", SANDBOX);
    frame.dataset.seamless = seamless ? "1" : "0";
    frame.className = "loading";
    frame.style.height = old ? old.style.height : "400px";
    frame.src = `${SITE_ROOT}frames/gallery/${entry.type}.html`;
    cur = { type, entry, item, prep, frame, phase: "loading", ready: true, focus };
    frame.addEventListener("error", () => {
      if (cur?.frame !== frame) return;
      loader?.classList.add("hide");
      if (verdictEl) verdictEl.innerHTML = `<span class="v incorrect">${esc(PT ? "Não foi possível carregar o card." : "Couldn't load this card.")}</span>`;
    });
    loadWatch = setTimeout(() => {
      if (cur?.frame === frame && cur.phase === "loading") {
        if (verdictEl) verdictEl.innerHTML = `<span class="m">${esc(PT ? "Recarregando card…" : "Retrying card…")}</span>`;
        frame.src = `${SITE_ROOT}frames/gallery/${entry.type}.html?r=${Date.now()}`;
      }
    }, 6500);
    swap.add(frame);
  }

  function openSubject(sub) {
    const group = SUBJECTS[sub].filter(t => byType.has(t));
    if (!group.length) return;
    chips.innerHTML = group.map(t => `<button role="tab" type="button" class="ex-chip" data-ex-type="${t}">${esc(byType.get(t).label)}</button>`).join("");
    openType(sub === "math" ? "unit-circle" : group[0]);
  }

  function onSubmit(answer) {
    if (!cur || cur.phase !== "answer") return;
    cur.phase = "grading";
    if (checkBtn) checkBtn.disabled = true;
    const { entry, prep } = cur;
    let g = { score: null, verdict: "ungraded", grader: { kind: entry.grader } }, line;
    if (entry.grade) {
      const t0 = performance.now();
      try {
        const out = runScript(entry.grade, ["answer", "view", "key", "fields"], { answer, view: prep.view, key: prep.key, fields: prep.fields }) ?? {};
        const ms = Math.max(1, Math.round(performance.now() - t0));
        if (out.defer) line = `<span class="v">${esc(SJ.notGradedHere ?? "Graded by AI in the app")}</span><span class="m">${esc(SJ.notGradedHereDetail ?? "· full feedback inside Etude")}</span>`;
        else if (entry.quiet && entry.metrics) {
          g = { score: out.score ?? null, verdict: verdictOf(out.score), details: out.details, grader: { kind: "script", ms } };
          line = `<span class="v">${esc(SJ.runOver ?? "Run over")}</span><span class="m">${metricLine(entry.metrics, out.details)}</span>`;
        } else {
          const score = out.score == null ? null : Math.max(0, Math.min(1, Number(out.score)));
          g = { score, verdict: verdictOf(score), feedback: out.feedback, details: out.details, suggested: suggest(score), grader: { kind: "script", ms } };
          const pct = g.verdict === "partial" ? `<span class="m tabular">${Math.round(score * 100)}%</span>` : "";
          line = `<span class="v ${g.verdict}">${VERDICT[g.verdict] ?? (SJ.graded ?? "Checked")}</span>${pct}<span class="m">${sf(SJ.byCardScript ?? "· checked in {ms} ms", { ms })}</span>`;
        }
      } catch (err) {
        line = `<span class="v incorrect">${esc(SJ.graderError ?? "Check error")}</span><span class="m">${esc(err.message)}</span>`;
      }
    } else if (entry.grader === "ai") line = `<span class="v">${esc(SJ.gradedByAiApp ?? "Graded by AI in the app")}</span><span class="m">${esc(SJ.gradedByAiAppDetail ?? "· reference answer below")}</span>`;
    else line = `<span class="v">${esc(SJ.howWell ?? "How well did you know it?")}</span><span class="m">${esc(SJ.howWellDetail ?? "· in the app you rate Again, Hard, Good or Easy")}</span>`;
    cur.phase = "result";
    post({ type: "result", result: { grade: g, key: prep.key, answer } });
    if (verdictEl) verdictEl.innerHTML = line;
    if (checkBtn) checkBtn.hidden = true;
    if (ratings && g.score != null && !entry.quiet) {
      const labels = SJ.rating ?? { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
      ratings.innerHTML = `<span>${PT ? "Como foi?" : "How was it?"}</span>` + Object.entries(labels).map(([r, label]) =>
        `<button type="button" class="rate${Number(r) === g.suggested ? " suggested" : ""}" data-r="${r}">${label}</button>`
      ).join("");
      ratings.hidden = false;
    }
  }

  addEventListener("message", (e) => {
    if (!cur || e.source !== cur.frame.contentWindow) return;
    const msg = e.data;
    if (!msg || msg.etude !== 1) return;
    if (msg.type === "loaded") {
      if (cur.focus && !coarse) post({ type: "rep-focus" });
      post({ type: "init", view: cur.prep.view, mode: "answer", answer: null, result: null,
        locale: document.documentElement.lang, strings: SITE_I18N?.cardStrings, labels: SJ.cardUi, theme: theme(seamless) });
    } else if (msg.type === "mounted") {
      clearTimeout(loadWatch);
      cur.phase = "answer";
      swap.mounted(cur.frame);
      if (stage && !reduced) cur.frame.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 240 });
      if (checkBtn) checkBtn.disabled = !cur.ready;
    } else if (msg.type === "size" && typeof msg.height === "number") {
      const naturalH = Math.max(160, Math.min(msg.height + 4, 2400));
      cur.frame.style.height = `${naturalH}px`;
    } else if (msg.type === "ready-state") {
      cur.ready = !!msg.ready;
      if (cur.type === "chord") box.classList.toggle("has-notes", cur.ready);
      if (cur.phase === "answer" && checkBtn) checkBtn.disabled = !cur.ready;
    } else if (msg.type === "submit") {
      onSubmit(msg.answer);
    } else if (msg.type === "key" && msg.key === "Mod+Enter") {
      shortcutCheck();
    } else if (msg.type === "key" && msg.key === "Escape" && box.open) {
      box.close();
    } else if (msg.type === "error" && verdictEl) {
      verdictEl.textContent = sf(SJ.cardError ?? "Card error: {message}", { message: msg.message });
    }
  });

  checkBtn?.addEventListener("click", () => cur?.phase === "answer" && post({ type: "collect" }));
  nextBtn?.addEventListener("click", () => cur && openType(cur.type, { fresh: true, focus: false }));
  box.addEventListener("click", (e) => {
    const c = e.target.closest("[data-ex-type]");
    if (!c) return;
    if (menu) {
      menu.close();
      stage.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
    } else scrollPillIntoView(c);
    openType(c.dataset.exType);
  });

  return { openSubject, openType, clear: () => { clearTimeout(loadWatch); cur = null; swap.clear(); } };
}

const playground = $("[data-examples]");
if (playground && GALLERY?.length) {
  const runner = createCardRunner(playground, { seamless: true });
  whenVisible(playground, () => {
    if (!playground.dataset.card) runner.openType("chord");
  }, "0px 0px 80% 0px");
}

// Compare the recorded partial answer with the same proof including its missing step.
const ai = $("#ai-demo");
if (ai) {
  const toggle = $("[data-base-case]", ai);
  const sample = SJ.induction ?? {
    prompt: "Prove by induction for every $n \\ge 1$",
    step: "Assume the formula holds for $n$. Adding $n+1$ gives",
    add: "Add the base case",
    missing: "The induction step works. Where does the proof start?",
    complete: "You proved the first case and the step from $n$ to $n+1$. The formula holds for every $n \\ge 1$.",
  };
  $("[data-prompt]", ai).innerHTML = md(sample.prompt) + tex(String.raw`\sum_{k=1}^{n} k = \frac{n(n+1)}{2}`, true);
  $("[data-answer]", ai).innerHTML = md(sample.step) + tex(String.raw`\frac{n(n+1)}{2}+(n+1)=\frac{(n+1)(n+2)}{2}`, true);
  function grade(complete) {
    toggle.setAttribute("aria-pressed", String(complete));
    toggle.innerHTML = complete
      ? `<span>−</span> ${tex(String.raw`n=1,\quad 1=\frac{1\cdot 2}{2}`)}`
      : `<span>+</span> ${sample.add}`;
    toggle.setAttribute("aria-label", complete ? (PT ? "Remover o caso base" : "Remove the base case") : sample.add);
    const pct = complete ? "100%" : "50%";
    $("[data-verdict]", ai).textContent = complete ? VERDICT.correct : VERDICT.partial;
    $("[data-score]", ai).textContent = pct;
    $("[data-meter]", ai).style.width = pct;
    const feedback = $("[data-feedback]", ai);
    feedback.innerHTML = md(complete ? sample.complete : sample.missing);
    if (!reduced) feedback.animate([{ opacity: .3 }, { opacity: 1 }], 320);
  }
  toggle.addEventListener("click", () => grade(toggle.getAttribute("aria-pressed") !== "true"));
  grade(false);
}

// --------------------------------------------------- ACT 3: FSRS EXAM CURVE
let fsrsMod = null;
const loadFsrs = () => (fsrsMod ??= import("../vendor/ts-fsrs.js"));
const exam = $("#exam");
if (exam) {
  whenVisible(exam, async () => {
    const { fsrs, generatorParameters, createEmptyCard, Rating } = await loadFsrs();
    const f = fsrs(generatorParameters({ enable_fuzz: false, learning_steps: ["1m", "10m"], relearning_steps: ["10m"], request_retention: 0.9 }));
    const DAY = 864e5, H = 36e5;
    const cap = (due, now, deadline) => {
      const latest = new Date(deadline - 12 * H);
      if (due <= latest) return due;
      const half = new Date(now.getTime() + (deadline - now.getTime()) / 2);
      return latest > now ? (half < latest ? half : latest) : half;
    };
    const t0 = Date.UTC(2026, 10, 2, 17);
    function study(D, withDeadline) {
      const examAt = t0 + D * DAY - 8 * H;
      let now = new Date(t0), card = createEmptyCard(now);
      const reviews = [];
      for (let g = 0; g < 80; g++) {
        card = f.next(card, now, Rating.Good).card;
        reviews.push({ t: now.getTime(), card: { ...card } });
        if (withDeadline) card.due = cap(card.due, now, examAt);
        let next = card.due.getTime();
        if (next - now.getTime() >= H) next = t0 + Math.ceil((next - t0) / DAY - 1e-9) * DAY;
        if (next >= examAt) break;
        now = new Date(next);
      }
      return { reviews, examAt, recall: recall(reviews.at(-1), examAt) };
    }
    const slider = $("#days", exam), chart = $("[data-chart]", exam);
    const recall = (review, time) => f.forgetting_curve((time - review.t) / DAY, review.card.stability);
    const pct = r => r.toLocaleString(PT ? "pt-BR" : "en", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
    function draw(D, off, on) {
      const w = Math.round(chart.clientWidth);
      if (!w) return;
      const h = w < 400 ? 202 : 226, left = 40, right = w - 22, top = 40, bottom = h - 28;
      const x = t => left + (t - t0) / (on.examAt - t0) * (right - left);
      const y = r => top + (1 - r) / 0.16 * (bottom - top);
      const path = run => run.reviews.map((review, i) => {
        const end = run.reviews[i + 1]?.t ?? run.examAt;
        const steps = Math.ceil((x(end) - x(review.t)) / 4);
        return Array.from({ length: steps + 1 }, (_, j) => {
          const t = review.t + (end - review.t) * j / steps;
          return `${i || j ? "L" : "M"}${x(t).toFixed(2)},${y(recall(review, t)).toFixed(2)}`;
        }).join("");
      }).join("");
      let grid = "";
      for (let v = 84; v <= 100; v += 4) {
        const py = y(v / 100);
        grid += `<path class="grid" d="M${left} ${py} H${right}"/><text x="${left-8}" y="${py+4}" text-anchor="end">${v}%</text>`;
      }
      const step = D <= 14 ? 2 : D <= 30 ? 5 : 10;
      for (let d = 0; d < D; d += step) {
        const px = x(t0 + d * DAY);
        if (right - px > 38) grid += `<text x="${px}" y="${h - 6}" text-anchor="middle">${d || SJ.examDay0 || "day 0"}</text>`;
      }
      const line = path(on), lastX = x(on.reviews.at(-1).t);
      const dots = on.reviews.filter((r,i) => !i || r.t - on.reviews[i-1].t > H).map(r =>
        `<circle class="d-on" cx="${x(r.t)}" cy="${top}" r="4"/>`).join("");
      chart.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${SJ.recallPlot ?? "Predicted recall over time"}">
        <defs><linearGradient id="recall-fill" x2="0" y2="1"><stop stop-color="var(--brand)" stop-opacity=".24"/><stop offset="1" stop-color="var(--brand)" stop-opacity=".015"/></linearGradient></defs>
        ${grid}
        <path fill="url(#recall-fill)" d="${line}V${bottom}H${left}Z"/>
        <path class="examline" d="M${right} ${top}V${bottom}"/>
        <text x="${right}" y="${h-6}" text-anchor="middle" class="peak">${SJ.examLabel ?? "exam"}</text>
        <path class="c-off" d="${path(off)}"/>
        <circle class="d-off" cx="${right}" cy="${y(off.recall)}" r="3.5"/>
        <path class="c-on" d="${line}"/>${dots}
        <circle cx="${lastX}" cy="${top}" r="10" fill="var(--brand-soft)"/>
        <path d="M${lastX} ${top-6}v-16h-12" stroke="var(--brand)" fill="none"/>
        <text class="peak" x="${lastX-18}" y="22" text-anchor="end">${SJ.peak ?? "Last review"} · ${SJ.day ?? "day"} ${Math.round((on.reviews.at(-1).t - t0) / DAY)}</text>
      </svg>`;
    }
    let last = null;
    function render() {
      const D = Number(slider.value);
      slider.style.setProperty("--p", `${((D - Number(slider.min)) / (Number(slider.max) - Number(slider.min))) * 100}%`);
      $("[data-days]", exam).textContent = String(D);
      const off = study(D, false), on = study(D, true);
      last = [D, off, on];
      draw(...last);
      const nextDay = Math.ceil((off.reviews.at(-1).card.due.getTime() - t0) / DAY);
      const lastOn = Math.round((on.reviews.at(-1).t - t0) / DAY);
      $("[data-last-off]", exam).textContent = sf(SJ.examReviewsOff ?? "Standard · day {nextDay}", { nextDay });
      $("[data-last-on]", exam).textContent = sf(SJ.examReviewsOn ?? "Exam mode · day {lastOn}", { lastOn });
      $("[data-recall-off]", exam).textContent = pct(off.recall);
      $("[data-recall-on]", exam).textContent = pct(on.recall);
    }
    new ResizeObserver(() => last && draw(...last)).observe(chart);
    slider.addEventListener("input", render);
    render();
  }, "0px 0px 80% 0px");
}

// ------------------------- ACT 5: PAINTERLY GALLERY + LIVE GLASS PRACTICE MODAL
{
  const gal = $("[data-gallery]");
  const modal = $("[data-try-modal]");
  if (gal) {
    const rail = $("[data-gal-rail]", gal);
    const cards = $$(".gal-card", rail);
    const controls = $(".gallery-controls", gal);
    $("[data-gal-prev]", gal)?.addEventListener("click", () => rail.scrollBy({ left: -340, behavior: reduced ? "auto" : "smooth" }));
    $("[data-gal-next]", gal)?.addEventListener("click", () => rail.scrollBy({ left: 340, behavior: reduced ? "auto" : "smooth" }));

    // Mobile swipe progress dots (hidden on desktop >= 641px via CSS)
    if (controls && cards.length > 1) {
      const dotsWrap = document.createElement("div");
      dotsWrap.className = "gal-dots";
      dotsWrap.setAttribute("aria-label", PT ? "Progresso da galeria" : "Gallery progress");
      const dots = cards.map((card, idx) => {
        const d = document.createElement("button");
        d.type = "button";
        d.className = "gal-dot";
        d.setAttribute("aria-label", card.dataset.tryLabel || String(idx + 1));
        if (idx === 0) d.setAttribute("aria-current", "true");
        d.addEventListener("click", () => {
          rail.scrollTo({ left: card.offsetLeft - rail.offsetLeft, behavior: reduced ? "auto" : "smooth" });
        });
        dotsWrap.appendChild(d);
        return d;
      });
      controls.prepend(dotsWrap);
      let raf = 0;
      rail.addEventListener("scroll", () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const left = rail.scrollLeft;
          let best = 0, bestDist = Infinity;
          cards.forEach((c, i) => {
            const dist = Math.abs((c.offsetLeft - rail.offsetLeft) - left);
            if (dist < bestDist) { bestDist = dist; best = i; }
          });
          dots.forEach((d, i) => d.setAttribute("aria-current", String(i === best)));
        });
      }, { passive: true });
    }

    if (modal && GALLERY?.length) {
      const runner = createCardRunner(modal);
      const titleEl = $("[data-try-title]", modal);
      const closeModal = () => { if (modal.open) modal.close(); runner.clear(); };
      $("[data-try-close]", modal)?.addEventListener("click", closeModal);
      modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
      modal.addEventListener("close", () => runner.clear());

      $$("[data-try-subject]", gal).forEach((btn) =>
        btn.addEventListener("click", () => {
          if (titleEl) titleEl.textContent = btn.dataset.tryLabel || btn.dataset.trySubject;
          modal.showModal();
          runner.openSubject(btn.dataset.trySubject, { focus: false });
        })
      );
    }
  }
}

// --------------------- ACT 5: ETUDE MARKET (5 MODALITIES + UPGRADED THEMES)
{
  const box = $("[data-market]");
  if (box) {
    const grid = $("[data-market-grid]", box), count = $("[data-market-count]", box), tabs = $$("[data-kind]", box);
    const RAW = "https://raw.githubusercontent.com/Zibhelina/etude-market/main";
    let entries = [], kind = box.querySelector('[data-kind][aria-selected="true"]')?.dataset.kind ?? "deck";
    const SAFE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,32}|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([#a-zA-Z0-9,.%\s/+_-]+\)|color-mix\([#a-zA-Z0-9(),.%\s/+_-]+\))$/;
    const safeColor = (val, fallback) => {
      if (typeof val !== "string") return fallback;
      const s = val.trim();
      if (!s || s.length > 128) return fallback;
      if (/(?:url|expression|import|javascript|var)\s*\(/i.test(s) || /[<>;"'\\{}]/.test(s)) return fallback;
      return SAFE_COLOR_RE.test(s) ? s : fallback;
    };
    const v = (t, k, d) => safeColor(t?.vars?.[k], d);

    // Preview cards for the Courses modality (already built into Etude, arriving on Market soon)
    const COURSES_PREVIEW = PT ? [
      { id: "course-music", kind: "course", name: "Teoria Musical e Percepção", description: "12 aulas guiadas combinando notas interativas, piano ao vivo e revisões FSRS para intervalos, acordes e progressões.", cover: "assets/art/gallery-music.webp", tags: ["12 aulas", "música", "interativo"], soon: true },
      { id: "course-chem", kind: "course", name: "Química Orgânica · Espectroscopia", description: "Aulas estruturadas de IR e RMN com tabelas de referência, quadros e baralhos ligados à data da sua prova.", cover: "assets/art/gallery-med.webp", tags: ["8 aulas", "ciências", "FSRS"], soon: true },
      { id: "course-algo", kind: "course", name: "Algoritmos e Grafos na Prática", description: "Da busca em largura a árvores balanceadas — notas executáveis, visualização de grafos e desafios de código.", cover: "assets/art/gallery-code.webp", tags: ["14 aulas", "computação", "código"], soon: true },
    ] : [
      { id: "course-music", kind: "course", name: "Music Theory & Ear Training", description: "12 structured lessons pairing living notes, live piano drills, and spaced repetition across intervals, chords, and harmony.", cover: "assets/art/gallery-music.webp", tags: ["12 lessons", "music", "interactive"], soon: true },
      { id: "course-chem", kind: "course", name: "Organic Chem · Spectroscopy", description: "Guided IR & NMR lessons combining clean reference tables, diagrams, and exam-scheduled practice decks.", cover: "assets/art/gallery-med.webp", tags: ["8 lessons", "science", "FSRS"], soon: true },
      { id: "course-algo", kind: "course", name: "Algorithms & Graph Theory", description: "From BFS to balanced trees — living notes paired with visual graph walks and sandboxed coding cards.", cover: "assets/art/gallery-code.webp", tags: ["14 lessons", "computing", "code"], soon: true },
    ];

    // Upgraded Etude v3.5.5 Miniature Theme Thumbnail (real Library session card + 3 concentric rings + FSRS bar)
    const themeTile = (t) => {
      const bg = v(t, "--background", "#0c0d0f");
      const side = v(t, "--sidebar", bg);
      const card = v(t, "--card", "#16181c");
      const fg = v(t, "--foreground", "#f5f5f5");
      const muted = v(t, "--muted-foreground", "#8e94a0");
      const hl = v(t, "--highlight", v(t, "--primary", "#7db0b3"));
      const border = v(t, "--border", "rgba(255,255,255,0.1)");
      const cNew = esc(v(t, "--new", v(t, "--easy", "#64a8f0")));
      const cLearn = esc(v(t, "--learn", v(t, "--hard", "#e79658")));
      const cRev = esc(v(t, "--review", v(t, "--good", "#5bc295")));
      const s = `--t-bg:${bg};--t-side:${side};--t-card:${card};--t-fg:${fg};--t-muted:${muted};--t-hl:${hl};--t-border:${border}`;
      const rings = `<svg viewBox="0 0 46 46" width="44" height="44" style="flex:none" aria-hidden="true">
        <circle cx="23" cy="23" r="19" fill="none" stroke="${cNew}" stroke-opacity="0.2" stroke-width="3.6"/>
        <circle cx="23" cy="23" r="19" fill="none" stroke="${cNew}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="84 120" transform="rotate(-90 23 23)"/>
        <circle cx="23" cy="23" r="14" fill="none" stroke="${cLearn}" stroke-opacity="0.2" stroke-width="3.6"/>
        <circle cx="23" cy="23" r="14" fill="none" stroke="${cLearn}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="50 88" transform="rotate(-90 23 23)"/>
        <circle cx="23" cy="23" r="9" fill="none" stroke="${cRev}" stroke-opacity="0.2" stroke-width="3.6"/>
        <circle cx="23" cy="23" r="9" fill="none" stroke="${cRev}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="36 57" transform="rotate(-90 23 23)"/>
      </svg>`;
      const rates = ["--again", "--hard", "--good", "--easy"].map((k) => `<i style="background:${esc(v(t, k, "#888"))}"></i>`).join("");
      return `<div class="mk-theme" style="${esc(s)}" aria-hidden="true">
        <div class="rail"><span class="rail-dot"></span><i class="act"></i><i></i><i></i><i></i></div>
        <div class="pane">
          <div class="mini-card">
            <div class="mini-meta"><span class="mini-num">16</span><span class="mini-bar"></span><span class="mini-pill"></span></div>
            ${rings}
          </div>
          <div class="rates">${rates}</div>
        </div>
      </div>`;
    };

    const FEATURED_MARKET = ["piano-hero", "countries-of-the-world", "chess", "periodic-table", "piano", "flippy-bit", "etude-showcase", "morse-code-letters", "piano-chord", "chess-move", "typing-test", "morse-code", "pomodoro"];
    const rankOf = (id) => { const i = FEATURED_MARKET.indexOf(id); return i < 0 ? 99 : i; };
    const kindEyebrow = (k) => k === "type" ? (PT ? "Tipo de card" : "Card type") : k === "plugin" ? "Plugin" : k === "course" ? (PT ? "Curso" : "Course") : (PT ? "Baralho" : "Deck");
    const coverUrl = (u) => (/^https?:/.test(u) ? u : `${SITE_ROOT}${u}`);
    const titledCover = (e) => `<div class="mk-cover"><div class="mk-tcover"><img src="${esc(coverUrl(e.cover))}" alt="" loading="lazy">${e.soon ? `<span class="mk-badge-soon">${PT ? "Em breve no Market" : "Coming to Market"}</span>` : ""}<div class="mk-tcover-text" aria-hidden="true"><div class="mk-tcover-eyebrow">${esc(kindEyebrow(e.kind))}</div><div class="mk-tcover-name">${esc(e.name)}</div></div></div></div>`;
    const tile = (e) => `<article class="mk">${e.kind === "theme" ? themeTile(e.theme) : e.cover ? titledCover(e) : ""}<div class="mk-body"><h3 class="mk-name">${esc(e.name)}</h3><p class="mk-desc">${esc(e.description)}</p>${e.tags?.length ? `<div class="mk-tags">${e.tags.slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}</div></article>`;

    const render = () => {
      if (!grid) return;
      const list = kind === "course" ? (entries.filter((e) => e.kind === "course").length ? entries.filter((e) => e.kind === "course") : COURSES_PREVIEW) : entries.filter((e) => e.kind === kind);
      const shown = [...list].sort((a, b) => rankOf(a.id) - rankOf(b.id)).slice(0, 8);
      grid.innerHTML = shown.map(tile).join("");
      const c = (x) => entries.filter((e) => e.kind === x).length;
      if (count) {
        count.textContent = PT
          ? `${c("deck")} baralhos, ${c("type")} tipos de card, ${c("plugin")} plugin e ${c("theme")} temas — além de cursos estruturados integrados ao app.`
          : `${c("deck")} decks, ${c("type")} card types, ${c("plugin")} plugin and ${c("theme")} themes — plus structured courses built into Etude.`;
      }
      tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.kind === kind)));
    };
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) { kind = b.dataset.kind; scrollPillIntoView(b); render(); grid?.scrollTo({ left: 0, behavior: reduced ? "auto" : "smooth" }); } });
    whenVisible(box, async () => {
      try { entries = (await (await fetch(`${SITE_ROOT}assets/market/market.json`)).json()).entries; render(); } catch {}
      try {
        const live = await (await fetch(`${RAW}/index.json`, { cache: "no-cache" })).json();
        const known = new Map(entries.map((e) => [`${e.kind}:${e.id}`, e]));
        const next = live.entries.map((e) => {
          const local = known.get(`${e.kind}:${e.id}`);
          return {
            id: e.id, kind: e.kind, name: e.name, description: e.description, tags: e.tags ?? [],
            theme: e.kind === "theme" ? e.summary?.theme : undefined,
            cover: local?.cover ?? (e.cover ? `${RAW}/${e.cover}` : undefined),
          };
        });
        if (next.length && next.length !== entries.length) { entries = next; render(); }
      } catch {}
    });
  }
}

// -------------------------------------------------- ACT 6: BILLING SWITCHER & MOBILE TIER JUMP
{
  const bar = $("[data-billing]");
  if (bar) {
    const setMode = (mode) => {
      $$("[data-bill]", bar).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.bill === mode)));
      const y = mode === "yearly";
      $$("[data-price-y]").forEach((el) => (el.textContent = y ? el.dataset.priceY : el.dataset.priceM));
      $$("[data-unit-y]").forEach((el) => (el.textContent = y ? el.dataset.unitY : el.dataset.unitM));
      $$("[data-sub-y]").forEach((el) => (el.textContent = y ? el.dataset.subY : el.dataset.subM));
      $$("[data-plan-href-y]").forEach((el) => (el.href = y ? el.dataset.planHrefY : el.dataset.planHrefM));
    };
    const initial = bar.querySelector('[data-bill][aria-pressed="true"]')?.dataset.bill ?? "monthly";
    setMode(initial);
    bar.addEventListener("click", (e) => { const b = e.target.closest("[data-bill]"); if (b) setMode(b.dataset.bill); });
  }

  const jumpBar = $("[data-plans-jump]");
  const grid = $("#plans .plans-grid");
  if (jumpBar && grid) {
    const pills = $$("[data-plan-jump]", jumpBar);
    const cards = $$(".plan-card", grid);
    jumpBar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-plan-jump]");
      if (!b) return;
      const idx = Number(b.dataset.planJump);
      const card = cards[idx];
      if (!card) return;
      card.classList.add("is-in");
      grid.scrollTo({ left: card.offsetLeft - grid.offsetLeft, behavior: reduced ? "auto" : "smooth" });
      pills.forEach((p, i) => p.setAttribute("aria-selected", String(i === idx)));
    });
    let raf = 0;
    grid.addEventListener("scroll", () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const left = grid.scrollLeft;
        let best = 0, bestDist = Infinity;
        cards.forEach((c, i) => {
          c.classList.add("is-in");
          const dist = Math.abs((c.offsetLeft - grid.offsetLeft) - left);
          if (dist < bestDist) { bestDist = dist; best = i; }
        });
        pills.forEach((p, i) => p.setAttribute("aria-selected", String(i === best)));
      });
    }, { passive: true });
  }
}

// -------------------------------------------------- MODERN ETUDE VIDEO PLAYER (NATIVE STREAM + FAST 1.15s AUTO-HIDE)
$$("[data-yt-embed]").forEach((box) => {
  const id = box.dataset.ytEmbed;
  const videoWebm = box.dataset.videoWebm;
  const videoSrc = box.dataset.videoSrc;
  const title = box.dataset.ytTitle || "Etude video";
  const btn = $(".yt-facade", box);
  if ((!id && !videoSrc && !videoWebm) || !btn) return;

  const IC = {
    play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>`,
    replay: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
    vol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    mute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
    fs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`,
    fsExit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`,
    ext: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
  };
  const fmt = (sec) => {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };

  btn.addEventListener("click", () => {
    const resolveAsset = (p) => (!p ? "" : (p.startsWith("http") || p.startsWith("/") ? p : `${SITE_ROOT}${p.replace(/^\.\.\//, "")}`));
    const srcWebm = resolveAsset(videoWebm);
    const srcMp4 = resolveAsset(videoSrc);
    const sourcesHtml = [
      srcMp4 ? `<source src="${esc(srcMp4)}" type="video/mp4">` : "",
      srcWebm ? `<source src="${esc(srcWebm)}" type="video/webm">` : "",
    ].join("");
    const wrap = document.createElement("div");
    wrap.className = "yt-player";
    wrap.tabIndex = 0;
    wrap.innerHTML = `
      <video class="yt-video" playsinline preload="auto" aria-label="${esc(title)}">${sourcesHtml}</video>
      <div class="yt-hit" aria-hidden="true"></div>
      <div class="yt-flash" aria-hidden="true">${IC.play}</div>
      <div class="yt-hud">
        <div class="yt-scrub" role="slider" aria-label="${PT ? "Progresso do vídeo" : "Seek video"}" aria-valuemin="0" aria-valuemax="146" aria-valuenow="0">
          <div class="yt-track">
            <div class="yt-buf"></div>
            <div class="yt-fill"><span class="yt-knob"></span></div>
          </div>
          <span class="yt-tip">0:00</span>
        </div>
        <div class="yt-bar">
          <div class="yt-bar-l">
            <button type="button" class="yt-btn" data-yt-pp aria-label="${PT ? "Pausar" : "Pause"}">${IC.pause}</button>
            <div class="yt-vol-wrap">
              <button type="button" class="yt-btn" data-yt-mute aria-label="${PT ? "Silenciar" : "Mute"}">${IC.vol}</button>
              <input type="range" class="yt-vol" min="0" max="100" value="100" aria-label="${PT ? "Volume" : "Volume"}">
            </div>
            <span class="yt-time"><span data-yt-cur>0:00</span> / <span data-yt-dur>2:26</span></span>
          </div>
          <div class="yt-bar-r">
            <button type="button" class="yt-btn yt-rate" data-yt-rate title="${PT ? "Velocidade" : "Playback speed"}">1×</button>
            ${id ? `<a class="yt-btn" href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer" aria-label="${PT ? "Abrir no YouTube" : "Watch on YouTube"}" title="${PT ? "Abrir no YouTube" : "Watch on YouTube"}">${IC.ext}</a>` : ""}
            <button type="button" class="yt-btn" data-yt-fs aria-label="${PT ? "Tela cheia" : "Fullscreen"}">${IC.fs}</button>
          </div>
        </div>
      </div>`;
    box.replaceChildren(wrap);

    const video = $(".yt-video", wrap);
    const hit = $(".yt-hit", wrap);
    const flash = $(".yt-flash", wrap);
    const scrub = $(".yt-scrub", wrap);
    const fill = $(".yt-fill", wrap);
    const buf = $(".yt-buf", wrap);
    const tip = $(".yt-tip", wrap);
    const ppBtn = $("[data-yt-pp]", wrap);
    const muteBtn = $("[data-yt-mute]", wrap);
    const volSlider = $(".yt-vol", wrap);
    const curEl = $("[data-yt-cur]", wrap);
    const durEl = $("[data-yt-dur]", wrap);
    const rateBtn = $("[data-yt-rate]", wrap);
    const fsBtn = $("[data-yt-fs]", wrap);

    video.load();

    let dragging = false;
    let idleTimer = null;
    let flashTimer = null;
    let lastVol = 1;
    const RATES = [1, 1.25, 1.5, 2];
    let rateIdx = 0;

    const showFlash = (icon) => {
      flash.innerHTML = icon;
      flash.classList.add("is-pop");
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => flash.classList.remove("is-pop"), 280);
    };

    const wakeHud = (ms = 1150) => {
      wrap.classList.remove("is-idle");
      clearTimeout(idleTimer);
      if (!video.paused && !video.ended && !dragging) {
        idleTimer = setTimeout(() => wrap.classList.add("is-idle"), ms);
      }
    };

    const syncUI = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 146;
      const cur = video.currentTime || 0;
      ppBtn.innerHTML = video.ended ? IC.replay : (video.paused ? IC.play : IC.pause);
      ppBtn.setAttribute("aria-label", video.ended ? (PT ? "Assistir de novo" : "Replay") : (video.paused ? (PT ? "Reproduzir" : "Play") : (PT ? "Pausar" : "Pause")));
      muteBtn.innerHTML = (video.muted || video.volume === 0) ? IC.mute : IC.vol;
      volSlider.value = String(Math.round((video.muted ? 0 : video.volume) * 100));
      curEl.textContent = fmt(cur);
      durEl.textContent = fmt(dur);
      scrub.setAttribute("aria-valuemax", String(Math.round(dur)));
      scrub.setAttribute("aria-valuenow", String(Math.round(cur)));
      if (!dragging) fill.style.width = `${Math.min(100, Math.max(0, (cur / dur) * 100)).toFixed(2)}%`;
      if (video.buffered?.length && dur > 0) {
        const end = video.buffered.end(video.buffered.length - 1);
        buf.style.width = `${Math.min(100, Math.max(0, (end / dur) * 100)).toFixed(1)}%`;
      }
    };

    const togglePlay = () => {
      if (video.ended) {
        video.currentTime = 0;
        video.play().catch(() => {});
        showFlash(IC.play);
        wakeHud(900);
      } else if (video.paused) {
        video.play().catch(() => {});
        showFlash(IC.play);
        wakeHud(900);
      } else {
        video.pause();
        showFlash(IC.pause);
        clearTimeout(idleTimer);
        wrap.classList.remove("is-idle");
      }
      syncUI();
    };

    video.addEventListener("loadedmetadata", syncUI);
    video.addEventListener("timeupdate", syncUI);
    video.addEventListener("progress", syncUI);
    video.addEventListener("play", () => { syncUI(); wakeHud(1100); });
    video.addEventListener("pause", () => { syncUI(); clearTimeout(idleTimer); wrap.classList.remove("is-idle"); });
    video.addEventListener("ended", () => { syncUI(); clearTimeout(idleTimer); wrap.classList.remove("is-idle"); });
    video.addEventListener("volumechange", syncUI);

    // Snappy pointer auto-hide (1.15s still, 140ms on mouse leave!)
    wrap.addEventListener("pointermove", () => wakeHud(1150));
    wrap.addEventListener("pointerleave", () => {
      if (!video.paused && !video.ended && !dragging) {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => wrap.classList.add("is-idle"), 140);
      }
    });
    hit.addEventListener("click", togglePlay);
    hit.addEventListener("dblclick", () => fsBtn.click());
    ppBtn.addEventListener("click", togglePlay);

    muteBtn.addEventListener("click", () => {
      if (video.muted || video.volume === 0) {
        video.muted = false;
        video.volume = lastVol > 0.05 ? lastVol : 1;
      } else {
        lastVol = video.volume;
        video.muted = true;
      }
      syncUI();
      wakeHud(1200);
    });
    volSlider.addEventListener("input", () => {
      const v = Number(volSlider.value) / 100;
      video.volume = v;
      video.muted = v === 0;
      if (v > 0.05) lastVol = v;
      syncUI();
      wakeHud(1400);
    });
    rateBtn.addEventListener("click", () => {
      rateIdx = (rateIdx + 1) % RATES.length;
      const r = RATES[rateIdx];
      video.playbackRate = r;
      rateBtn.textContent = `${r}×`;
      wakeHud(1200);
    });
    fsBtn.addEventListener("click", () => {
      if (document.fullscreenElement === wrap) document.exitFullscreen?.();
      else wrap.requestFullscreen?.();
      wakeHud(1200);
    });
    document.addEventListener("fullscreenchange", () => {
      fsBtn.innerHTML = document.fullscreenElement === wrap ? IC.fsExit : IC.fs;
    });

    // Interactive scrubbing with live hover timestamp
    const posFromEvent = (ev) => {
      const r = scrub.getBoundingClientRect();
      return Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
    };
    const getDur = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 146);
    const updatePreview = (p) => {
      tip.textContent = fmt(p * getDur());
      tip.style.left = `${(p * 100).toFixed(2)}%`;
    };
    scrub.addEventListener("pointermove", (ev) => {
      const p = posFromEvent(ev);
      updatePreview(p);
      if (dragging) {
        const t = p * getDur();
        fill.style.width = `${(p * 100).toFixed(2)}%`;
        curEl.textContent = fmt(t);
      }
    });
    scrub.addEventListener("pointerdown", (ev) => {
      dragging = true;
      scrub.classList.add("is-dragging");
      scrub.setPointerCapture?.(ev.pointerId);
      const p = posFromEvent(ev);
      updatePreview(p);
      const t = p * getDur();
      fill.style.width = `${(p * 100).toFixed(2)}%`;
      curEl.textContent = fmt(t);
      clearTimeout(idleTimer);
    });
    const finishDrag = (ev) => {
      if (!dragging) return;
      dragging = false;
      scrub.classList.remove("is-dragging");
      const p = posFromEvent(ev);
      video.currentTime = p * getDur();
      syncUI();
      wakeHud(1150);
    };
    scrub.addEventListener("pointerup", finishDrag);
    scrub.addEventListener("pointercancel", finishDrag);

    // Keyboard shortcuts when player is focused
    wrap.addEventListener("keydown", (ev) => {
      const k = ev.key.toLowerCase();
      if (ev.key === " " || k === "k") { ev.preventDefault(); togglePlay(); }
      else if (ev.key === "ArrowRight") { ev.preventDefault(); video.currentTime = Math.min(getDur(), video.currentTime + 5); syncUI(); wakeHud(1200); }
      else if (ev.key === "ArrowLeft") { ev.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 5); syncUI(); wakeHud(1200); }
      else if (k === "l") { ev.preventDefault(); video.currentTime = Math.min(getDur(), video.currentTime + 10); syncUI(); wakeHud(1200); }
      else if (k === "j") { ev.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 10); syncUI(); wakeHud(1200); }
      else if (k === "m") { ev.preventDefault(); muteBtn.click(); }
      else if (k === "f") { ev.preventDefault(); fsBtn.click(); }
    });

    // Start playing immediately with user click gesture!
    video.play().catch(() => {});
    syncUI();
    wakeHud(1150);
  }, { once: true });
});

// -------------------------------------------------- SCROLL CHOREOGRAPHY, PARALLAX GLIDE & ACTIVE NAV
{
  const markReveal = (el, kind = "up", delayMs = 0) => {
    if (!el || el.hasAttribute("data-rv")) return;
    el.setAttribute("data-rv", kind);
    if (delayMs) el.style.setProperty("--rv-d", `${delayMs}ms`);
  };

  let sweepAbove = () => {};
  if (!reduced) {
    // 1. Tag editorial headings, stages, and staggered card groups across all acts (EN & PT-BR)
    $$(".section .sec-head-left, .arch-head, .market-head, .plans-footnote").forEach((el) => markReveal(el, "up", 0));
    $$(".ex-playground, .workspace, .mg-showcase, .arch-canvas, .market-panel, .cta .wrap").forEach((el) => markReveal(el, "stage", 70));
    $$(".gallery-controls").forEach((el) => markReveal(el, "up", 110));
    $$(".memory-grid > .mem-col").forEach((el, i) => markReveal(el, "stage", i * 110));
    $$(".tri-cols").forEach((grid) => $$(".tri-col", grid).forEach((el, i) => markReveal(el, "up", i * 85)));
    $$(".arch-pillars").forEach((grid) => $$(".arch-pillar", grid).forEach((el, i) => markReveal(el, "up", i * 85)));
    $$(".gallery-rail > .gal-card").forEach((el, i) => markReveal(el, "stage", Math.min(i, 5) * 65));
    $$(".plans-grid > .plan-card").forEach((el, i) => markReveal(el, "stage", i * 75));

    const pending = new Set($$("[data-rv]"));
    const revealNow = (el) => {
      el.classList.add("is-in");
      pending.delete(el);
    };

    // Pre-mark anything already visible or above current scroll so mid-page reloads never flash blank
    for (const el of [...pending]) {
      if (el.getBoundingClientRect().top < innerHeight * 0.96) revealNow(el);
    }

    document.documentElement.classList.add("has-reveal");

    let io = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting || e.boundingClientRect.top < innerHeight * 0.96) {
              revealNow(e.target);
              io.unobserve(e.target);
            }
          }
        },
        { threshold: 0.02, rootMargin: "0px 0px -3% 0px" }
      );
      for (const el of pending) io.observe(el);
    } else {
      for (const el of [...pending]) revealNow(el);
    }

    // Ironclad sweep on scroll & hash jumps so fast scrolls or reaching the bottom NEVER leave an element hidden
    sweepAbove = (nearBottom = false) => {
      if (!pending.size) return;
      const cutoff = window.innerHeight * 0.96;
      for (const el of [...pending]) {
        if (nearBottom || el.getBoundingClientRect().top < cutoff) {
          revealNow(el);
          io?.unobserve(el);
        }
      }
    };
    window.addEventListener("hashchange", () => setTimeout(() => sweepAbove(false), 80), { passive: true });
  }

  // 2. Reading progress hairline + subtle Hero painterly-frame scroll glide + active nav highlight
  const bar = document.createElement("div");
  bar.className = "scroll-progress";
  bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);

  const navEl = $("#nav");
  const heroFrame = $(".hero .painterly-frame");
  const navLinks = $$('.nav-links a[href^="#"]');
  const trackedSections = navLinks
    .map((a) => ({ link: a, sec: $(a.getAttribute("href")) }))
    .filter((x) => x.sec);

  let rafPending = false;
  const onScrollFrame = () => {
    rafPending = false;
    const y = window.scrollY;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const prog = Math.max(0, Math.min(1, y / maxScroll));

    sweepAbove(y >= maxScroll - 140);

    navEl?.classList.toggle("scrolled", y > 10);
    bar.style.transform = `scaleX(${prog.toFixed(4)})`;
    bar.classList.toggle("is-active", y > 40);

    if (heroFrame && !reduced && window.matchMedia("(min-width: 960px)").matches) {
      const t = Math.max(0, Math.min(1, y / 560));
      const sc = 1 - t * 0.028;
      const dy = -t * 10;
      heroFrame.style.transform = t > 0.001 ? `translate3d(0, ${dy.toFixed(1)}px, 0) scale(${sc.toFixed(4)})` : "";
    } else if (heroFrame) {
      heroFrame.style.transform = "";
    }

    // Highlight current section in desktop nav
    let activeLink = null;
    const probe = y + window.innerHeight * 0.34;
    for (const item of trackedSections) {
      const top = item.sec.offsetTop;
      if (probe >= top) activeLink = item.link;
    }
    for (const item of trackedSections) {
      if (item.link === activeLink) item.link.setAttribute("aria-current", "location");
      else item.link.removeAttribute("aria-current");
    }
  };

  const scheduleScroll = () => {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(onScrollFrame);
    }
  };

  window.addEventListener("scroll", scheduleScroll, { passive: true });
  window.addEventListener("resize", scheduleScroll, { passive: true });
  onScrollFrame();
}
