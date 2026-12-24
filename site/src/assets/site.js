import katex from "../runtime/vendor/katex.js";
import math from "../runtime/mathexpr.js";
import { PRELUDE, GALLERY, SCHEDULERS, PREVIEW_THEMES } from "../data.js";

import { initMiniGames } from "./minigames.js";
import { initWorkspace, exercises } from "./showcase.js";
import { initArchitecture } from "./modularity.js";
import { createEtudeLogoFold } from "./etude-logo-fold.js";

const tutorialPanels = document.querySelectorAll(".tutorial-fold");
for (const panel of tutorialPanels) {
  const button = panel.querySelector("button");
  const expand = () => {
    for (const item of tutorialPanels) {
      item.classList.toggle("open", item === panel);
      item.querySelector("button").setAttribute("aria-expanded", String(item === panel));
    }
  };
  panel.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse" && !document.activeElement?.matches(".tutorial-fold a:focus-visible")) expand();
  });
  button.addEventListener("click", expand);
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) expand(); });
}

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
const compact = matchMedia("(max-width: 979px)");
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

// Obsidian / Snow / Cotton Paper themes with real-time card iframe sync
const THEME_META = { dark: "#141414", light: "#ffffff", paper: "#f6f2e9" };
const THEME_CYCLE = { dark: "light", light: "paper", paper: "dark" };
const currentTheme = () => Object.hasOwn(THEME_META, document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : "light";
const THEME_VARS = ["--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--muted", "--muted-foreground", "--secondary", "--secondary-foreground", "--border", "--input", "--primary", "--primary-foreground", "--accent", "--accent-foreground", "--ring", "--destructive", "--success", "--warning", "--danger", "--highlight", "--again", "--hard", "--good", "--easy", "--new", "--learn", "--review", "--radius", "--font-sans", "--font-mono"];
const liveFrames = new Set();

function theme(seamless = false) {
  const cs = getComputedStyle(document.documentElement);
  const vars = {};
  for (const v of THEME_VARS) { const val = cs.getPropertyValue(v).trim(); if (val) vars[v] = val; }
  if (seamless && vars["--background"]) vars["--card"] = vars["--background"];
  // Card frames only know two schemes; paper is a light one with its own variables.
  return { scheme: currentTheme() === "dark" ? "dark" : "light", vars };
}

function broadcastTheme() {
  for (const f of liveFrames) {
    if (!f.isConnected) { liveFrames.delete(f); continue; }
    f.contentWindow?.postMessage({ etude: 1, type: "theme", theme: theme(f.dataset.seamless === "1") }, "*");
  }
}

// Fill in a Paper option where the markup only has Light and Dark, and give the footer its own switcher.
function mountThemeControls() {
  const names = PT ? { light: "Claro", paper: "Papel", dark: "Escuro" } : { light: "Light", paper: "Paper", dark: "Dark" };
  const button = (id) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.themeSet = id;
    b.textContent = names[id];
    return b;
  };
  const fine = $(".footer .fine");
  if (fine && !$(".footer [data-theme-set]")) {
    const seg = document.createElement("span");
    seg.className = "footer-theme-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", PT ? "Tema de cores" : "Color theme");
    seg.append(button("light"), button("paper"), button("dark"));
    const langs = $(".footer-langs", fine);
    if (langs) langs.after(seg); else fine.prepend(seg);
  }
  for (const dark of $$('.nav-seg [data-theme-set="dark"]')) {
    const seg = dark.parentElement;
    if (!$('[data-theme-set="paper"]', seg)) dark.before(button("paper"));
    seg.style.gridTemplateColumns = "repeat(3, minmax(0, 1fr))";
  }
}

function syncThemeControls() {
  const cur = currentTheme();
  $$("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
}

let navLogoFold = null;
let themeTransition = null;
function commitTheme(next) {
  document.documentElement.dataset.theme = next;
  const meta = $("#meta-theme");
  if (meta) meta.content = THEME_META[next];
  try { localStorage.setItem("etude.site.theme", next); } catch {}
  syncThemeControls();
  broadcastTheme();
  navLogoFold?.setTheme(next === "dark" ? "dark" : "light");
}

function applyTheme(next, triggerEl = null, ev = null) {
  if (!Object.hasOwn(THEME_META, next) || next === currentTheme()) return;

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
    themeTransition = vt;
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration: 540, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    // A quick second click skips this transition; only the newest one may drop the class.
    vt.finished.finally(() => {
      if (themeTransition === vt) document.documentElement.classList.remove("theme-vt");
    });
    return;
  }

  document.documentElement.classList.add("theme-fading");
  commitTheme(next);
  setTimeout(() => document.documentElement.classList.remove("theme-fading"), 360);
}

// The inline head script may predate a theme, so restore the saved choice here too.
try {
  const saved = localStorage.getItem("etude.site.theme");
  if (Object.hasOwn(THEME_META, saved) && saved !== document.documentElement.dataset.theme) document.documentElement.dataset.theme = saved;
} catch {}
{
  const meta = $("#meta-theme");
  if (meta) meta.content = THEME_META[currentTheme()];
}
mountThemeControls();
syncThemeControls();

$("[data-theme-toggle]")?.addEventListener("click", (e) => {
  applyTheme(THEME_CYCLE[currentTheme()], e.currentTarget, e);
});

$$("[data-theme-set]").forEach((b) => {
  b.addEventListener("click", (e) => applyTheme(b.dataset.themeSet, e.currentTarget, e));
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
const SANDBOX = "allow-scripts";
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

const byType = new Map(GALLERY.map(e => [e.type, e]));
const SUBJECTS = {
  math: ["matrix-transform", "unit-circle", "plot", "math", "estimate", "numeric"],
  music: ["chord", "staff", "interval"],
  maps: ["anatomy-3d", "optics-lens", "country-map", "element", "balance", "timeline", "color", "order"],
  code: ["graph-walk", "flippy", "code", "regex", "bug-hunt", "bits"],
  languages: ["draw", "de-vocab-market", "pitch-contour", "cloze", "match", "free", "typed", "basic", "mcq"],
  chess: ["chess", "typing", "sprint"],
};
const labels = PT ? {
  "matrix-transform": "Transformação linear", "unit-circle": "Círculo", plot: "Gráficos", math: "Equações", estimate: "Estimativa", numeric: "Unidades",
  chord: "Acordes", staff: "Partitura", interval: "Intervalos",
  "optics-lens": "Óptica", "anatomy-3d": "Anatomia 3D", "country-map": "Mapa", element: "Elementos", balance: "Reações", timeline: "Cronologia", color: "Cores", order: "Ordem",
  "graph-walk": "Grafos", flippy: "Flippy Bit", code: "Funções", regex: "Regex", "bug-hunt": "Depuração", bits: "Bits",
  draw: "Desenho", "de-vocab-market": "Alemão", "pitch-contour": "Acento tonal", cloze: "Lacunas", match: "Pares", free: "Texto livre", typed: "Escrita", basic: "Revisão", mcq: "Alternativas",
  chess: "Xeque-mate", typing: "Digitação", sprint: "Cálculo mental",
} : {
  "matrix-transform": "Linear transform", "unit-circle": "Unit circle", plot: "Plotter", math: "Equations", estimate: "Estimate", numeric: "Units",
  chord: "Chords", staff: "Sight-reading", interval: "Intervals",
  "optics-lens": "Ray optics", "anatomy-3d": "Anatomy 3D", "country-map": "Map", element: "Elements", balance: "Reactions", timeline: "Timeline", color: "Color", order: "Order",
  "graph-walk": "Graph walk", flippy: "Flippy Bit", code: "Functions", regex: "Regex", "bug-hunt": "Bug hunt", bits: "Bits",
  draw: "Drawing", "de-vocab-market": "German", "pitch-contour": "Pitch accent", cloze: "Cloze", match: "Pairs", free: "Writing", typed: "Recall", basic: "Flip", mcq: "Quiz",
  chess: "Checkmate", typing: "Typing", sprint: "Mental math",
};
const openingSeeds = { chord: 54, "unit-circle": 19 };

function createCardRunner(box) {
  const chips = $("[data-ex-chips]", box), ratings = $(".ex-ratings", box);
  const body = $("[data-ex-body]", box), loader = $(".ex-loader", box), lab = $(".ex-lab", box);
  const checkBtn = $("[data-ex-check]", box), nextBtn = $("[data-ex-next]", box), verdictEl = $(".ex-verdict", box);
  const advance = $("[data-advance]", box);
  const AGAIN = SJ.again ?? { variant: "Another example", shuffle: "Shuffle again", reset: "Start over" };
  const CHECK = SJ.check ?? { self: "Show answer", ai: "Show reference", default: "Check" };
  const variantIdx = new Map();
  let cur = null, loadWatch, loadingDelay, types = [];

  function step(delta) {
    const at = types.indexOf(box.dataset.card);
    openType(types[(at + delta + types.length) % types.length]);
  }
  $$("[data-step]", box).forEach(b => b.addEventListener("click", () => step(Number(b.dataset.step))));
  advance.addEventListener("click", () => step(1));
  ratings.addEventListener("click", e => {
    const rating = e.target.closest(".rate");
    if (rating?.dataset.r === "1") openType(cur.type, { fresh: true });
    else if (rating) step(1);
  });
  chips.addEventListener("click", e => {
    const tab = e.target.closest("[data-ex-type]");
    if (tab && tab.dataset.exType !== cur?.type) openType(tab.dataset.exType);
  });
  chips.addEventListener("keydown", e => {
    const i = types.indexOf(box.dataset.card);
    const delta = { ArrowLeft: -1, ArrowRight: 1, Home: -i, End: types.length - 1 - i }[e.key];
    if (delta == null) return;
    e.preventDefault();
    if (delta) step(delta);
    $("[aria-selected=true]", chips).focus({ preventScroll: true });
  });
  const shortcut = $("kbd", checkBtn);
  if (shortcut && !/Mac|iPhone|iPad/.test(navigator.platform)) shortcut.textContent = "Ctrl ↵";
  const post = msg => cur?.frame?.contentWindow?.postMessage({ etude: 1, ...msg }, "*");

  function shortcutCheck() {
    if (!cur) return;
    if (cur.phase === "result") step(1);
    else if (cur.phase === "answer" && !checkBtn.hidden && !checkBtn.disabled) {
      if (cur.exercise) onSubmit();
      else post({ type: "collect" });
    }
  }
  box.addEventListener("keydown", e => {
    if (e.key === "Escape") $("[data-cover]", box).click();
    if (!cur || e.repeat || e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    shortcutCheck();
  });

  const syncLayout = () => post({ type: "demo-layout", compact: compact.matches });
  compact.addEventListener("change", syncLayout);

  function clear() {
    clearTimeout(loadWatch);
    clearTimeout(loadingDelay);
    if (cur?.frame) {
      liveFrames.delete(cur.frame);
      cur.frame.remove();
    }
    cur?.exercise?.destroy?.();
    cur = null;
    lab.hidden = true;
    lab.replaceChildren();
    loader.classList.add("hide");
  }

  function syncRailFade(el) {
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 2) { el.removeAttribute("data-fade"); return; }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < max - 2;
    const mode = left && right ? "both" : left ? "left" : right ? "right" : "";
    if (mode) el.dataset.fade = mode;
    else el.removeAttribute("data-fade");
  }
  const syncChipsFade = () => syncRailFade(chips);
  chips.addEventListener("scroll", syncChipsFade, { passive: true });
  new ResizeObserver(syncChipsFade).observe(chips);

  function openSubject(sub, name, { silent = false, initial } = {}) {
    types = SUBJECTS[sub];
    variantIdx.clear();
    $("[data-subject]", box).textContent = name;
    chips.scrollLeft = 0;
    chips.innerHTML = types.map(t =>
      `<button role="tab" type="button" class="ex-chip" id="tab-${t}" aria-controls="practice-card" data-ex-type="${t}">${labels[t]}</button>`
    ).join("");
    openType(initial ?? types[0], { silent });
    requestAnimationFrame(syncChipsFade);
  }

  async function openType(type, { fresh = false, silent = false } = {}) {
    const prevHeight = cur?.frame?.style.height;
    const focusTab = advance === document.activeElement || ratings.contains(document.activeElement);
    clear();
    const entry = byType.get(type);
    const custom = exercises[type];
    for (const tab of chips.children) {
      const selected = tab.dataset.exType === type;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) {
        body.setAttribute("aria-labelledby", tab.id);
        const left = tab.offsetLeft - chips.scrollLeft;
        if (chips.scrollWidth > chips.clientWidth && (left < 16 || left + tab.offsetWidth > chips.clientWidth - 16)) {
          chips.scrollLeft = tab.offsetLeft - (chips.clientWidth - tab.offsetWidth) / 2;
        }
        if (focusTab) tab.focus({ preventScroll: true });
      }
    }
    syncChipsFade();
    const pad = n => String(n).padStart(2, "0");
    $(".ex-count", box).textContent = `${pad(types.indexOf(type) + 1)} / ${pad(types.length)}`;
    ratings.hidden = advance.hidden = true;
    box.dataset.card = type;
    if (compact.matches) $("[data-subject]", box).textContent = labels[type];
    verdictEl.replaceChildren();
    checkBtn.hidden = !!entry?.auto;
    checkBtn.disabled = !custom;
    checkBtn.firstChild.textContent = `${CHECK[entry?.grader] ?? CHECK.default} `;
    const again = entry?.auto ? (SJ.playAgain ?? "Play again") : AGAIN[entry?.again ?? "variant"];
    nextBtn.innerHTML = `${esc(again)} <svg aria-hidden="true" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6.5 6.5 0 1 0 .2 4M16 3v5h-5"/></svg>`;
    if (entry?.data && !entry.items) {
      const pending = { type, phase: "loading" };
      cur = pending;
      loadingDelay = setTimeout(() => loader.classList.remove("hide"), 140);
      try {
        const response = await fetch(SITE_ROOT + entry.data);
        if (!response.ok) throw new Error(response.statusText);
        Object.assign(entry, await response.json());
      } catch {
        if (cur === pending) {
          clear();
          verdictEl.textContent = PT ? "Não foi possível carregar o card." : "Couldn't load this card.";
        }
        return;
      }
      if (cur !== pending) return;
      clear();
    }
    let k = variantIdx.get(type) ?? 0;
    if (fresh) k = (k + 1) % (custom?.count ?? entry.items.length);
    variantIdx.set(type, k);
    if (custom) {
      lab.hidden = false;
      cur = { type, phase: "answer", exercise: custom.mount(lab, k, PT) };
      if (!reduced && !silent) lab.animate([{ opacity: 0 }, { opacity: 1 }], 220);
      return;
    }
    const item = entry.items[k];
    const seed = (!fresh && openingSeeds[type]) || (Math.random() * 2 ** 32) >>> 0;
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
    const frame = document.createElement("iframe");
    frame.title = sf(SJ.cardFrameTitle ?? "{name} card", { name: entry.label });
    frame.setAttribute("sandbox", SANDBOX);
    frame.className = "loading";
    frame.style.height = prevHeight || "340px";
    frame.src = `${SITE_ROOT}frames/gallery/${entry.type}.html`;
    cur = { type, entry, item, prep, frame, phase: "loading", ready: true };
    frame.addEventListener("error", () => {
      if (cur?.frame !== frame) return;
      clearTimeout(loadingDelay);
      clearTimeout(loadWatch);
      loader.classList.add("hide");
      if (verdictEl) verdictEl.innerHTML = `<span class="v incorrect">${esc(PT ? "Não foi possível carregar o card." : "Couldn't load this card.")}</span>`;
    });
    loadWatch = setTimeout(() => {
      if (cur?.frame === frame && cur.phase === "loading") {
        if (verdictEl) verdictEl.innerHTML = `<span class="m">${esc(PT ? "Recarregando card…" : "Retrying card…")}</span>`;
        frame.src = `${SITE_ROOT}frames/gallery/${entry.type}.html?r=${Date.now()}`;
      }
    }, 6500);
    loadingDelay = setTimeout(() => loader.classList.remove("hide"), 140);
    liveFrames.add(frame);
    body.append(frame);
  }

  async function onSubmit(answer) {
    if (!cur || cur.phase !== "answer") return;
    cur.phase = "grading";
    if (checkBtn) checkBtn.disabled = true;
    const submitted = cur;
    const { entry, prep } = submitted;
    let g = { score: null, verdict: "ungraded", grader: { kind: entry?.grader } }, line;
    if (cur.exercise) {
      const score = cur.exercise.grade();
      g = { score, verdict: verdictOf(score), suggested: suggest(score) };
      line = `<span class="v ${g.verdict}">${VERDICT[g.verdict]}${g.verdict === "partial" ? " · " + Math.round(score * 100) + "%" : ""}</span>`;
    } else if (entry.grade) {
      const t0 = performance.now();
      try {
        const args = { answer, view: prep.view, key: prep.key, fields: prep.fields };
        const out = entry.type === "code"
          ? await (await import("./grade-code.js")).gradeCode(entry.grade, args)
          : runScript(entry.grade, ["answer", "view", "key", "fields"], args) ?? {};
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
        line = `<span class="v incorrect">${esc(SJ.graderError ?? "Check error")}</span><span class="m">${esc(err?.message ?? err)}</span>`;
      }
    } else if (entry.grader === "ai") line = `<span class="v">${esc(SJ.gradedByAiApp ?? "Graded by AI in the app")}</span><span class="m">${esc(SJ.gradedByAiAppDetail ?? "· reference answer below")}</span>`;
    else line = `<span class="v">${esc(SJ.howWell ?? "How well did you know it?")}</span><span class="m">${esc(SJ.howWellDetail ?? "· in the app you rate Again, Hard, Good or Easy")}</span>`;
    if (cur !== submitted) return;
    cur.phase = "result";
    if (cur.frame) post({ type: "result", result: { grade: g, key: prep.key, answer } });
    if (verdictEl) verdictEl.innerHTML = line;
    advance.hidden = false;
    if (document.activeElement === checkBtn) advance.focus({ preventScroll: true });
    checkBtn.hidden = true;
    if (!entry?.quiet) {
      const labels = SJ.rating ?? { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
      ratings.innerHTML = `<span>${PT ? "Como foi?" : "How was it?"}</span>` + Object.entries(labels).map(([r, label]) =>
        `<button type="button" class="rate${Number(r) === g.suggested ? " suggested" : ""}" data-r="${r}">${label}</button>`
      ).join("");
      ratings.hidden = false;
    }
  }

  addEventListener("message", (e) => {
    if (!cur?.frame || e.source !== cur.frame.contentWindow) return;
    const msg = e.data;
    if (!msg || msg.etude !== 1) return;
    if (msg.type === "loaded") {
      post({ type: "init", view: cur.prep.view, mode: "answer", answer: null, result: null,
        locale: document.documentElement.lang, strings: SITE_I18N?.cardStrings, labels: SJ.cardUi, theme: theme() });
    } else if (msg.type === "mounted") {
      clearTimeout(loadWatch);
      cur.phase = "answer";
      post({ type: "rep-focus" });
      clearTimeout(loadingDelay);
      if (compact.matches) syncLayout();
      cur.frame.classList.remove("loading");
      loader.classList.add("hide");
      verdictEl.replaceChildren();
      if (!reduced) cur.frame.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 240 });
      if (checkBtn) checkBtn.disabled = !cur.ready;
    } else if (msg.type === "size" && typeof msg.height === "number") {
      const naturalH = Math.max(160, Math.min(msg.height + 4, 2400));
      cur.frame.style.height = `${naturalH}px`;
    } else if (msg.type === "ready-state") {
      cur.ready = !!msg.ready;
      if (cur.phase === "answer" && checkBtn) checkBtn.disabled = !cur.ready;
    } else if (msg.type === "submit") {
      onSubmit(msg.answer);
    } else if (msg.type === "key" && msg.key === "Mod+Enter") {
      shortcutCheck();
    } else if (msg.type === "key" && msg.key === "Escape") {
      $("[data-cover]", box).click();
    } else if (msg.type === "error" && verdictEl) {
      verdictEl.textContent = sf(SJ.cardError ?? "Card error: {message}", { message: msg.message });
    }
  });

  checkBtn.addEventListener("click", shortcutCheck);
  nextBtn.addEventListener("click", () => cur && openType(cur.type, { fresh: true }));
  return { openSubject, clear };
}

// Open-answer grading examples
const ai = $("#ai-demo");
if (ai) {
  const copy = SJ.grading ?? {
    listening: "Listening to your answer…",
    checking: "Checking reasoning…",
    typing: "Typing · 3×",
    grading: "Grading…",
    regrading: "Regrading…",
    remove: "Remove",
    passed: "Passed",
    missing: "Missing",
    essay: {
      prompt: "Should historic city centers ban private cars? Defend a position in one paragraph.",
      answer: "Banning private cars from historic cores cuts noise and street-level emissions while turning narrow lanes back into walkable public space. Cities like Pontevedra and Ghent saw pedestrian foot traffic rise after replacing curbside parking with transit corridors.",
      add: "Add counterargument",
      addition: "Delivery windows at dawn and electric shuttles for residents address merchant access without reopening the center to through-traffic.",
      rubric: ["Clear thesis", "Concrete evidence", "Counterargument"],
      partial: "Strong thesis · 74%",
      complete: "Complete · 96%",
      feedback: "Clear claim and concrete examples. You didn't address the merchant and resident access trade-off.",
      revised: "Clear thesis, real urban evidence, and a practical answer to the main objection.",
    },
    proof: {
      prompt: "Prove by induction for every $n \\ge 1$",
      answer: "Assume the formula holds for $n$. Adding $n+1$ gives",
      add: "Add the base case",
      addition: "Base case: $n=1,\\; 1 = \\frac{1\\cdot 2}{2}$.",
      rubric: ["Inductive step", "Base case (n = 1)"],
      partial: "Partly right · 50%",
      complete: "Complete · 100%",
      feedback: "The induction step works. Where does the proof start?",
      revised: "You proved the first case and the step from $n$ to $n+1$. The formula holds for every $n \\ge 1$.",
    },
    concept: {
      prompt: "Why does left-sided heart failure cause shortness of breath when lying flat?",
      answer: "A weakened left ventricle fails to eject blood efficiently, so pressure backs up through the left atrium into the pulmonary veins. Elevated capillary hydrostatic pressure pushes fluid into the alveoli, impairing gas exchange.",
      add: "Add posture effect",
      addition: "Lying flat shifts pooled blood from the legs back into the thorax, abruptly raising venous return and pulmonary capillary pressure.",
      rubric: ["Backward pressure chain", "Alveolar fluid shift", "Effect of lying flat"],
      partial: "Partly right · 68%",
      complete: "Complete · 98%",
      feedback: "Right hemodynamic chain. Explain what changes specifically when the patient lies flat.",
      revised: "Complete mechanism from ventricular failure through venous redistribution to orthopnea.",
    },
  };

  const assessment = $("[data-assessment]", ai);
  const verdict = $("[data-verdict]", ai);
  const rubric = $("[data-rubric]", ai);
  const feedback = $("[data-feedback]", ai);
  const fix = $("[data-fix]", ai);
  const panels = $("[data-panels]", ai);
  const tabs = $$('[role="tab"]', ai);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  // Stack the panels and critiques in their own grid cells so the longest translation sizes each one.
  const examples = tabs.map((tab) => {
    const kind = tab.id.slice(4);
    const sample = copy[kind];
    const panel = $("template", panels).content.firstElementChild.cloneNode(true);
    panel.id = tab.getAttribute("aria-controls");
    panel.setAttribute("aria-labelledby", tab.id);
    const prompt = $("[data-prompt]", panel);
    const answer = $("[data-answer]", panel);
    const addition = $("[data-addition]", panel);
    const progress = $("[data-progress]", panel);
    prompt.innerHTML = md(sample.prompt);
    answer.innerHTML = md(sample.answer);
    addition.innerHTML = md(sample.addition);
    if (kind === "proof") {
      prompt.insertAdjacentHTML("beforeend", tex("\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}", true));
      answer.before(addition);
      answer.insertAdjacentHTML("afterend", tex("\\frac{n(n+1)}{2}+(n+1)=\\frac{(n+1)(n+2)}{2}", true));
    }
    panels.append(panel);
    const critiques = [sample.feedback, sample.revised].map((text) => {
      const p = document.createElement("p");
      p.innerHTML = md(text);
      feedback.append(p);
      return p;
    });
    return { kind, tab, panel, sample, answer, addition, progress, critiques };
  });

  let active = examples[0];
  let runId = 0, frame = 0, timer = 0;
  let observer, finishTyping;
  function cancel() {
    ++runId;
    observer?.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    finishTyping?.();
  }

  function select(example) {
    active = example;
    for (const { tab, panel } of examples) {
      const selected = tab === active.tab;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panel.inert = !selected;
    }
    rubric.innerHTML = active.sample.rubric.map((item) =>
      '<li><span aria-hidden="true"></span><span class="sr-only"></span>' + esc(item) + '</li>'
    ).join("");
  }

  function show(phase) {
    ai.dataset.phase = phase;
    const { sample, progress, critiques } = active;
    const complete = phase === "complete";
    const graded = complete || phase === "partial";
    const adding = complete || phase === "adding" || phase === "regrading";
    const checking = phase === "grading" || phase === "regrading";
    progress.textContent = graded || phase === "idle" ? "" : checking ? copy[phase] : copy.typing;
    verdict.textContent = graded ? sample[phase] : checking ? copy.checking : copy.listening;
    assessment.setAttribute("aria-busy", String(!graded));
    for (const [i, row] of [...rubric.children].entries()) {
      const missing = !complete && i === sample.rubric.length - 1;
      row.classList.toggle("is-missing", graded && missing);
      row.firstElementChild.textContent = !graded ? "" : missing ? "○" : "✓";
      row.lastElementChild.textContent = !graded ? "" : (missing ? copy.missing : copy.passed) + " ";
    }
    for (const p of feedback.children) p.inert = !graded || p !== critiques[complete ? 1 : 0];
    fix.disabled = !graded && !adding;
    fix.textContent = adding ? copy.remove : sample.add;
    fix.classList.toggle("is-remove", adding);
  }

  // Keep the hidden tail in flow and reveal each pre-rendered KaTeX expression as one unit.
  function type(target, duration, done) {
    const id = runId;
    const original = [...target.childNodes];
    const chunkSize = active.kind === "proof" ? 1 : 3;
    const typed = document.createElement("span");
    const caret = document.createElement("span");
    const tail = document.createElement("span");
    caret.className = "mem-a-caret";
    const steps = [];
    let weight = 0;
    for (const node of original) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        steps.push({ node, weight: weight += 4 });
        continue;
      }
      for (let i = 0; i < node.length; i += chunkSize) {
        const chunk = node.data.slice(i, i + chunkSize);
        steps.push({ node: document.createTextNode(chunk), weight: ++weight });
        if (/[.,]/.test(chunk)) weight += 2;
      }
    }
    tail.append(...steps.map((step) => step.node));
    target.replaceChildren(typed, caret, tail);
    finishTyping = () => {
      target.replaceChildren(...original);
      finishTyping = null;
    };
    const start = performance.now();
    let index = 0;
    function tick(now) {
      if (id !== runId) return;
      const elapsed = (now - start) / duration;
      while (index < steps.length && steps[index].weight <= elapsed * weight) {
        typed.append(steps[index++].node);
      }
      if (elapsed < 1) frame = requestAnimationFrame(tick);
      else {
        finishTyping();
        done();
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function later(ms, done) {
    const id = runId;
    timer = setTimeout(() => { if (id === runId) done(); }, ms);
  }

  function play(example = active) {
    cancel();
    select(example);
    if (motion.matches) return show("partial");
    show("typing");
    const { answer, kind } = active;
    const duration = { essay: 2320, proof: 1600, concept: 2040 };
    type(answer, duration[kind], () => {
      function grade() {
        show("grading");
        later(420, () => show("partial"));
      }
      if (kind === "proof") {
        show("equation");
        later(400, grade);
      } else grade();
    });
  }

  fix.addEventListener("click", () => {
    cancel();
    if (fix.classList.contains("is-remove")) return show("partial");
    if (motion.matches) return show("complete");
    show("adding");
    const { addition, kind } = active;
    type(addition, kind === "proof" ? 520 : 1160, () => {
      show("regrading");
      later(340, () => show("complete"));
    });
  });
  $("[data-replay]", ai).addEventListener("click", () => play());
  for (const [i, example] of examples.entries()) {
    example.tab.addEventListener("click", () => { if (example !== active) play(example); });
    example.tab.addEventListener("keydown", (event) => {
      const n = tabs.length;
      const next = { ArrowLeft: (i + n - 1) % n, ArrowRight: (i + 1) % n, Home: 0, End: n - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  }

  motion.addEventListener("change", () => {
    if (!motion.matches) return;
    cancel();
    show(fix.classList.contains("is-remove") ? "complete" : "partial");
  });
  select(active);
  if (motion.matches || !("IntersectionObserver" in window)) show("partial");
  else {
    show("idle");
    observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= 0.32) play();
    }, { threshold: 0.32 });
    observer.observe(ai);
  }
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
    const isShore = exam.classList.contains("mem-a-shore");
    const recall = (review, time) => f.forgetting_curve((time - review.t) / DAY, review.card.stability);
    const pct = r => r.toLocaleString(PT ? "pt-BR" : "en", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
    function draw(D, off, on) {
      const w = Math.round(chart.clientWidth);
      if (!w) return;
      if (isShore) {
        const h = Math.round(chart.clientHeight) || 176;
        const left = 42, right = w - 8, top = 30, bottom = h - 24;
        const x = t => left + (t - t0) / (on.examAt - t0) * (right - left);
        const y = r => top + (1 - r) / 0.12 * (bottom - top);
        const path = run => run.reviews.map((review, i) => {
          const end = run.reviews[i + 1]?.t ?? run.examAt;
          const steps = Math.max(1, Math.ceil((x(end) - x(review.t)) / 3));
          return Array.from({ length: steps + 1 }, (_, j) => {
            const t = review.t + (end - review.t) * j / steps;
            return `${i || j ? "L" : "M"}${x(t).toFixed(2)} ${y(recall(review, t)).toFixed(2)}`;
          }).join("");
        }).join("");
        const grid = [100, 94, 88].map(v => {
          const py = y(v / 100);
          return `<path d="M${left} ${py}H${right}" stroke="var(--border-strong)" stroke-dasharray="2 4"/><text x="${left - 10}" y="${py + 4}" text-anchor="end">${v}%</text>`;
        }).join("");
        const line = path(on), lastX = x(on.reviews.at(-1).t);
        const lastDay = Math.round((on.reviews.at(-1).t - t0) / DAY);
        const radius = Math.min(3.7, Math.max(2.2, (x(t0 + DAY) - left) * 0.4));
        const peaks = on.reviews.filter((r, i) => !i || r.t - on.reviews[i - 1].t > H).map(r =>
          `<circle cx="${x(r.t)}" cy="${top}" r="${radius}" fill="var(--brand)" stroke="var(--card)" stroke-width="1.5"/>`).join("");
        const showEnd = right - lastX >= 9;
        const distinct = Math.abs(y(off.recall) - y(on.recall)) >= 9;
        const examLblRaw = SJ.examLabel ?? (PT ? "Prova" : "Exam");
        const examLbl = examLblRaw.charAt(0).toUpperCase() + examLblRaw.slice(1);
        chart.setAttribute("viewBox", `0 0 ${w} ${h}`);
        chart.innerHTML = `<defs><linearGradient id="mem-a-water" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--brand)" stop-opacity=".18"/><stop offset="1" stop-color="var(--brand)" stop-opacity=".035"/></linearGradient></defs>
          ${grid}
          <path d="${line}V${bottom}H${left}Z" fill="url(#mem-a-water)"/>
          <path d="M${right} ${top}V${bottom}" stroke="var(--border-strong)" stroke-dasharray="2 4"/>
          <g fill="none" stroke-linejoin="round">
            <path d="${path(off)}" stroke="var(--muted-foreground)" stroke-dasharray="5 5" stroke-width="1.8"/>
            <path d="${line}" stroke="var(--brand)" stroke-width="2.5"/>
          </g>
          ${distinct ? `<circle cx="${right}" cy="${y(off.recall)}" r="3.6" fill="var(--card)" stroke="var(--muted-foreground)" stroke-width="1.8"/>` : ""}
          ${showEnd ? `<circle cx="${right}" cy="${y(on.recall)}" r="4" fill="var(--brand)"/>` : ""}
          <circle cx="${lastX}" cy="${top}" r="8.5" fill="var(--brand-soft)"/>
          ${peaks}
          <path d="M${lastX} ${top - 6}V10h-12" fill="none" stroke="var(--brand)"/>
          <text class="marker" x="${lastX - 18}" y="14" text-anchor="end">${SJ.peak ?? (PT ? "Última revisão" : "Last review")} · ${SJ.day ?? (PT ? "dia" : "day")} ${lastDay}</text>
          <text x="${left}" y="${h - 3}">${PT ? "Hoje" : "Today"}</text>
          <text x="${right}" y="${h - 3}" text-anchor="end">${examLbl}</text>`;
        return;
      }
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
      const ratio = (D - Number(slider.min)) / (Number(slider.max) - Number(slider.min));
      slider.style.setProperty("--p", `${ratio * 100}%`);
      slider.style.setProperty("--progress", `calc(${ratio * 100}% + ${9 - ratio * 18}px)`);
      $("[data-days]", exam).textContent = String(D);
      const off = study(D, false), on = study(D, true);
      last = [D, off, on];
      draw(...last);
      const nextDay = Math.ceil((off.reviews.at(-1).card.due.getTime() - t0) / DAY);
      const lastOn = Math.round((on.reviews.at(-1).t - t0) / DAY);
      const loff = $("[data-last-off]", exam), lon = $("[data-last-on]", exam);
      if (loff) loff.textContent = sf(SJ.examReviewsOff ?? "Standard · day {nextDay}", { nextDay });
      if (lon) lon.textContent = sf(SJ.examReviewsOn ?? "Exam mode · day {lastOn}", { lastOn });
      $("[data-recall-off]", exam).textContent = pct(off.recall);
      $("[data-recall-on]", exam).textContent = pct(on.recall);
      const sum = $("#schedule-summary", exam);
      if (sum) sum.textContent = `${pct(off.recall)} → ${pct(on.recall)}`;
    }
    new ResizeObserver(() => last && draw(...last)).observe(chart);
    slider.addEventListener("input", render);
    render();
  }, "0px 0px 80% 0px");
}

// Both faces share a grid cell. Animate the actual paper and stage around the same moving center.
function initPractice(gallery) {
  const cover = $(".mdisc-cover", gallery), stage = $("[data-examples]", gallery);
  const plate = $(".mdisc-plate", cover), paper = $("[data-disc-paper]", gallery), wash = $("[data-disc-wash]", gallery);
  const picks = $$("[data-disc-pick]", gallery);
  const runner = createCardRunner(stage);
  const prompts = PT ? {
    math: ["Transformação linear", "Arraste os vetores para girar o plano em 90°."],
    music: ["Acorde de Dó maior", "Toque as três notas em qualquer inversão."],
    maps: ["Anatomia humana em 3D", "Gire o crânio e toque no osso temporal."],
    code: ["Busca em largura", "Percorra os vértices do grafo na ordem certa."],
    languages: ["O kanji de água", "Escreva o caractere em quatro traços."],
    chess: ["Mate abafado", "Encontre o lance que dá xeque-mate."],
  } : {
    math: ["Linear transformation", "Drag the basis vectors to rotate the plane 90°."],
    music: ["C major chord", "Play the three notes in any inversion."],
    maps: ["3D human anatomy", "Rotate the skull and tap the temporal bone."],
    code: ["Breadth-first search", "Visit the nodes of the graph in order."],
    languages: ["The kanji for water", "Write the character in four strokes."],
    chess: ["Smothered mate", "Find the move that ends the game."],
  };
  const PLATES = PT
    ? { math: "Matemática", music: "Música", maps: "Mapas e ciências", code: "Código", languages: "Idiomas", chess: "Xadrez" }
    : { math: "Mathematics", music: "Music", maps: "Maps & Science", code: "Code", languages: "Languages", chess: "Chess" };
  let plateIndex = $(".mdisc-plate-index", plate);
  if (!plateIndex) {
    plateIndex = document.createElement("span");
    plateIndex.className = "mdisc-plate-index";
    wash.after(plateIndex);
  }
  plateIndex.setAttribute("aria-hidden", "true");

  const printUrl = (sub) => `${SITE_ROOT}assets/art/gallery-${({ maps: "med", languages: "lang" })[sub] ?? sub}.webp`;
  let printRequest = 0;
  async function loadPrint(sub) {
    const img = new Image();
    img.alt = "";
    img.src = printUrl(sub);
    await img.decode();
    return img;
  }
  // The old print stays up until the next one has decoded, and for good if it never loads.
  async function showPrint(sub, animate) {
    const request = ++printRequest;
    const img = await loadPrint(sub).catch(() => null);
    if (!img || request !== printRequest) return;
    if (!animate || live || !wash.childElementCount) { wash.replaceChildren(img); return; }
    wash.append(img);
    await img.animate([{ opacity: 0, scale: 1.018 }, { opacity: 1, scale: 1 }], { duration: 520, easing: "cubic-bezier(.22,1,.36,1)" }).finished;
    while (img.previousElementSibling) img.previousElementSibling.remove();
  }

  const pieces = { h8: "king", g8: "rook", g7: "pawn", h7: "pawn", g5: "knight" };
  const prints = {
    math: tex(String.raw`A=\begin{bmatrix}0&-1\\1&0\end{bmatrix}`),
    music: '<span class="mdisc-pair"><svg class="mdisc-clef"><use href="#mdisc-clef"/></svg>C – E – G</span>',
    maps: `<span class="mdisc-skull"><img src="${SITE_ROOT}assets/art/card-skull.webp" alt="" decoding="async"><span class="mdisc-skull-label"><i>Os temporale</i></span></span>`,
    code: `<svg viewBox="0 0 160 88" width="78%" stroke="currentColor" stroke-width="1.5">
      <path d="M80 14 40 44 14 74M40 44 63 74M80 14 120 44 100 74M120 44 146 74" fill="none"/>
      ${[[80,14],[40,44],[120,44],[14,74],[63,74],[100,74],[146,74]].map(([x,y],i) =>
        `<circle cx="${x}" cy="${y}" r="12" fill="${i ? "var(--mdisc-paper)" : "currentColor"}"/><text x="${x}" y="${y+4}" font-size="12" text-anchor="middle" stroke="none" fill="${i ? "currentColor" : "var(--mdisc-paper)"}">${"ABCDEFG"[i]}</text>`).join("")}
      </svg>`,
    languages: `<svg viewBox="0 0 100 100" class="mdisc-kanji" fill="none" stroke="currentColor">
      <path d="M0 50H100M50 0V100" stroke-dasharray="3 2" opacity=".35"/>
      <path d="M48 12Q51 12 51 18L51 82Q51 93 40 82M13 39Q21 40 36 35Q32 58 9 73M82 23Q77 32 60 43M54 33Q65 59 91 73" stroke-width="5" stroke-linecap="round"/>
      </svg>`,
    chess: `<span class="mdisc-board">${Array.from({length:16}, (_, i) => {
      const rank = 8 - Math.floor(i / 4), piece = pieces["efgh"[i % 4] + rank];
      return `<span class="${(rank+i)%2 ? "shade" : ""}">${piece ? `<svg class="piece"><use href="#mdisc-${piece}"/></svg>` : ""}</span>`;
    }).join("")}</span>`,
  };
  let active, live = false, turning = false, trigger;

  const list = $("[data-disc-types]", gallery);
  const subjectsRail = $(".mdisc-subjects", gallery);
  function syncPracticeRail(el) {
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 2) { el.removeAttribute("data-fade"); return; }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < max - 2;
    const mode = left && right ? "both" : left ? "left" : right ? "right" : "";
    if (mode) el.dataset.fade = mode;
    else el.removeAttribute("data-fade");
  }
  for (const rail of [subjectsRail, list]) {
    if (!rail) continue;
    rail.addEventListener("scroll", () => syncPracticeRail(rail), { passive: true });
    new ResizeObserver(() => syncPracticeRail(rail)).observe(rail);
  }
  function renderTypes() {
    const types = SUBJECTS[active];
    const options = compact.matches
      ? types.map(t => `<button type="button" data-open-card="${t}">${esc(labels[t])}</button>`).join("")
      : types.map(t => labels[t]).join(" · ");
    list.innerHTML = `<strong>${types.length} cards</strong> ${options}`;
    list.scrollLeft = 0;
    requestAnimationFrame(() => {
      syncPracticeRail(list);
      syncPracticeRail(subjectsRail);
    });
  }
  compact.addEventListener("change", () => {
    renderTypes();
    if (live) {
      const pick = picks.find(b => b.dataset.discPick === active);
      $("[data-subject]", stage).textContent = compact.matches ? labels[stage.dataset.card] : pick.textContent;
    }
  });
  list.addEventListener("click", e => {
    const button = e.target.closest("[data-open-card]");
    if (button) flip(true, button, button.dataset.openCard);
  });

  function select(pick) {
    const sub = pick.dataset.discPick;
    if (turning) return;
    if (active === sub) {
      if (live && stage.dataset.card !== SUBJECTS[sub][0]) runner.openSubject(sub, pick.textContent);
      return;
    }
    const animate = active && !reduced;
    active = sub;
    picks.forEach(b => b.setAttribute("aria-pressed", String(b === pick)));
    const name = pick.textContent;
    renderTypes();
    if (compact.matches) {
      const rail = $(".mdisc-subjects", gallery);
      rail.scrollTo({ left: pick.offsetLeft - (rail.clientWidth - pick.offsetWidth) / 2, behavior: reduced ? "auto" : "smooth" });
    }
    const metaEl = $("[data-disc-meta]", cover);
    const titleEl = $("[data-disc-title]", cover);
    const promptEl = $("[data-disc-prompt]", cover);
    if (metaEl) metaEl.textContent = `${name} · ${PT ? "Card em destaque" : "Featured card"}`;
    if (titleEl) titleEl.textContent = prompts[sub][0];
    if (promptEl) promptEl.textContent = prompts[sub][1];
    paper.innerHTML = `<span class="mdisc-face" aria-hidden="true">${prints[sub]}</span>`;
    plateIndex.textContent = `${PT ? "Prancha" : "Plate"} ${String(Object.keys(PLATES).indexOf(sub) + 1).padStart(2, "0")} · ${PLATES[sub]}`;
    showPrint(sub, animate);
    if (live) {
      runner.openSubject(sub, name);
      if (stage.getBoundingClientRect().top > innerHeight / 2) {
        stage.scrollIntoView({ block: "start", behavior: reduced ? "instant" : "smooth" });
      }
    }
    if (animate) {
      list.animate([{ opacity: 0 }, { opacity: 1 }], 260);
      if (!live) {
        $(".mdisc-face", paper)?.animate([{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "none" }], 320);
        $(".mdisc-caption", cover)?.animate([{ opacity: 0 }, { opacity: 1 }], 320);
        plateIndex.animate([{ opacity: 0 }, { opacity: 1 }], 320);
      }
    }
  }

  async function flip(open, from, initial) {
    if (turning || live === open) return;
    turning = true;
    const specimen = $(".mdisc-specimen", gallery);
    const startH = specimen.getBoundingClientRect().height;
    gallery.classList.add("is-turning");
    if (open) {
      trigger = from;
      stage.hidden = false;
      runner.openSubject(active, picks.find(b => b.dataset.discPick === active).textContent, { silent: true, initial });
    }
    cover.inert = stage.inert = true;
    cover.style.visibility = "";
    const target = open ? stage : cover;
    const endH = target.getBoundingClientRect().height;
    if (!reduced) {
      const a = paper.getBoundingClientRect(), b = stage.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const midPaperScale = Math.min(2.15, Math.max(1.35, (b.width / paper.offsetWidth) * 0.62));
      const midStageScale = Math.max(0.68, Math.min(0.86, (paper.offsetWidth / b.width) * 2.15));
      const timing = { duration: 540, easing: "cubic-bezier(.28,.08,.18,1)", fill: "both" };
      const turn = (x, y, angle, tilt, s) =>
        `perspective(1500px) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotateY(${angle}deg) rotate(${tilt}deg) scale(${s.toFixed(4)})`;
      const front = paper.animate(open ? [
        { transform: turn(0, 0, 0, -2, 1), opacity: 1 },
        { transform: turn(dx * 0.48, dy * 0.48, 86, -0.2, 1 + (midPaperScale - 1) * 0.96), opacity: 1, offset: .48 },
        { transform: turn(dx * 0.5, dy * 0.5, 90, 0, midPaperScale), opacity: 0, offset: .5 },
        { transform: turn(dx, dy, 180, 0, midPaperScale), opacity: 0 },
      ] : [
        { transform: turn(dx, dy, -180, 0, midPaperScale), opacity: 0 },
        { transform: turn(dx * 0.5, dy * 0.5, -90, 0, midPaperScale), opacity: 0, offset: .5 },
        { transform: turn(dx * 0.48, dy * 0.48, -86, -0.2, 1 + (midPaperScale - 1) * 0.96), opacity: 1, offset: .52 },
        { transform: turn(0, 0, 0, -2, 1), opacity: 1 },
      ], timing);
      const back = stage.animate(open ? [
        { transform: turn(-dx * 0.6, -dy * 0.6, -180, 0, midStageScale * 0.85), opacity: 0 },
        { transform: turn(-dx * 0.32, -dy * 0.32, -90, 0, midStageScale), opacity: 0, offset: .5 },
        { transform: turn(-dx * 0.28, -dy * 0.28, -86, 0, midStageScale + (1 - midStageScale) * 0.06), opacity: 1, offset: .52 },
        { transform: turn(0, 0, 0, 0, 1), opacity: 1 },
      ] : [
        { transform: turn(0, 0, 0, 0, 1), opacity: 1 },
        { transform: turn(-dx * 0.28, -dy * 0.28, 86, 0, midStageScale + (1 - midStageScale) * 0.06), opacity: 1, offset: .48 },
        { transform: turn(-dx * 0.32, -dy * 0.32, 90, 0, midStageScale), opacity: 0, offset: .5 },
        { transform: turn(-dx * 0.6, -dy * 0.6, 180, 0, midStageScale * 0.85), opacity: 0 },
      ], timing);
      const fade = [wash, plateIndex, $(".mdisc-caption", cover)].filter(Boolean).map(el => el.animate(open ? [
        { opacity: 1 }, { opacity: 0, offset: .55 }, { opacity: 0 },
      ] : [
        { opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1 },
      ], timing));
      fade.push($(".mdisc-cue", cover).animate(open ? [
        { opacity: 1 }, { opacity: 0, offset: .16 }, { opacity: 0 },
      ] : [
        { opacity: 0 }, { opacity: 0, offset: .76 }, { opacity: 1 },
      ], timing));
      const heightAnim = Math.abs(endH - startH) > 1
        ? specimen.animate(
            [{ height: `${startH}px` }, { height: `${endH}px` }],
            { duration: open ? 190 : 380, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" }
          )
        : null;
      if (open && heightAnim) heightAnim.finished.then(() => heightAnim.cancel()).catch(() => {});
      await Promise.allSettled([front.finished, back.finished, ...(heightAnim ? [heightAnim.finished] : [])]);
      // Commit final visibility BEFORE cancelling WAAPI animations so zero 1-frame flash occurs
      live = open;
      cover.style.visibility = live ? "hidden" : "";
      stage.hidden = !live;
      [front, back, ...fade, ...(heightAnim ? [heightAnim] : [])].forEach(anim => anim.cancel());
    } else {
      live = open;
      cover.style.visibility = live ? "hidden" : "";
      stage.hidden = !live;
    }
    gallery.classList.remove("is-turning");
    target.inert = false;
    if (!live) runner.clear();
    turning = false;
    if (live) {
      const box = stage.getBoundingClientRect();
      if (box.top < 68 || box.bottom > innerHeight) {
        stage.scrollIntoView({ block: box.height > innerHeight - 90 ? "start" : "nearest", behavior: reduced ? "instant" : "smooth" });
      }
    }
    const focus = live ? $("[aria-selected=true]", stage) : trigger;
    (focus?.isConnected ? focus : plate).focus({ preventScroll: true });
  }
  picks.forEach(pick => {
    pick.addEventListener("click", () => select(pick));
    for (const type of ["pointerenter", "focus"]) pick.addEventListener(type, () => loadPrint(pick.dataset.discPick).catch(() => {}), { passive: true });
  });
  select(picks[0]);
  if (reduced) $(".mdisc-market-link", gallery).addEventListener("click", e => {
    e.preventDefault();
    history.pushState(null, "", "#market");
    $("#market").scrollIntoView({ behavior: "instant" });
  });
  for (const b of [plate, $("[data-disc-try]", cover)].filter(Boolean)) b.addEventListener("click", () => flip(true, b));
  $("[data-cover]", stage).addEventListener("click", () => flip(false));
}
const practice = $("[data-disc]");
if (practice) initPractice(practice);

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
    const kindEyebrow = (k) => k === "type" ? (PT ? "Tipo de card" : "Card type") : k === "plugin" ? "Plugin" : k === "course" ? (PT ? "Curso" : "Course") : k === "theme" ? (PT ? "Tema" : "Theme") : (PT ? "Baralho" : "Deck");
    const coverUrl = (u) => (/^https?:/.test(u) ? u : `${SITE_ROOT}${u}`);
    const titledCover = (e) => `<div class="mk-cover"><div class="mk-tcover"><img src="${esc(coverUrl(e.cover))}" alt="" loading="lazy">${e.soon ? `<span class="mk-badge-soon">${PT ? "Em breve no Market" : "Coming to Market"}</span>` : ""}<div class="mk-tcover-text" aria-hidden="true"><div class="mk-tcover-eyebrow">${esc(kindEyebrow(e.kind))}</div><div class="mk-tcover-name">${esc(e.name)}</div></div></div></div>`;
    let shownEntries = [];
    const tile = (e, idx) => `<article class="mk" role="button" tabindex="0" data-mk-idx="${idx}" aria-label="${esc(e.name)} — ${PT ? "Ver detalhes no Market" : "Preview in Market"}">${e.kind === "theme" ? themeTile(e.theme) : e.cover ? titledCover(e) : ""}<div class="mk-body"><h3 class="mk-name">${esc(e.name)}</h3><p class="mk-desc">${esc(e.description)}</p>${e.tags?.length ? `<div class="mk-tags">${e.tags.slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}</div></article>`;

    // Market detail preview modal (faithful to Etude's native Market detail view: 88px icon hero, official seal, spec strip, gallery, chunked paragraphs + handoff)
    let mkDialog = null;
    let activeEntry = null;
    let modalStep = "detail";
    let descExpanded = false;
    let zoomSrc = null;
    let lastTrigger = null;

    const isVideoMedia = (p) => /\.(mp4|webm)$/i.test(p);
    const isPhoneMedia = (p) => /-phone\.[a-z0-9]+$/i.test(p);
    const mediaForViewport = (media) => {
      if (!Array.isArray(media) || !media.length) return [];
      const phone = innerWidth <= 640;
      const picked = media.filter((p) => isVideoMedia(p) || isPhoneMedia(p) === phone);
      return picked.some((p) => !isVideoMedia(p)) ? picked : media;
    };
    const mediaUrl = (p) => (/^https?:/.test(p) ? p : `${RAW}/${p}`);
    const splitParagraphs = (text) => {
      const out = [];
      for (const block of String(text || "").split(/\n\s*\n/)) {
        let cur = "";
        for (const s of block.trim().split(/(?<=\.)\s+(?=[A-ZÀ-Ú0-9])/)) {
          cur += (cur ? " " : "") + s;
          if (cur.length > 220) { out.push(cur); cur = ""; }
        }
        if (cur) out.push(cur);
      }
      return out;
    };
    const fmtSize = (b) => {
      if (!b || !Number.isFinite(b)) return null;
      if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
      return `${Math.max(1, Math.round(b / 1024))} KB`;
    };
    const fmtUpdated = (iso) => {
      if (!iso) return null;
      const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleDateString(PT ? "pt-BR" : "en-US", { month: "short", day: "numeric", year: "numeric" });
    };
    const officialSeal = (size = 18) => {
      const pts = Array.from({ length: 20 }, (_, i) => {
        const a = (Math.PI * i) / 10 - Math.PI / 2, rr = i % 2 ? 10.2 : 11.6;
        return `${(12 + rr * Math.cos(a)).toFixed(2)},${(12 + rr * Math.sin(a)).toFixed(2)}`;
      }).join(" ");
      return `<svg class="mk-seal" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><polygon points="${pts}" fill="#22c55e" stroke="#22c55e" stroke-width="1" stroke-linejoin="round"/><path d="M8.3 12.3l2.4 2.4 5-5.3" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    };

    const ensureDialog = () => {
      if (mkDialog) return mkDialog;
      mkDialog = document.createElement("dialog");
      mkDialog.className = "mk-modal";
      mkDialog.setAttribute("aria-modal", "true");
      document.body.append(mkDialog);
      mkDialog.addEventListener("click", (ev) => {
        if (ev.target === mkDialog) {
          if (zoomSrc) { zoomSrc = null; renderModal(); return; }
          closeModal();
          return;
        }
        if (ev.target.closest("[data-mk-zoom-close]")) { zoomSrc = null; renderModal(); return; }
        if (ev.target.closest("[data-mk-close]")) { closeModal(); return; }
        if (ev.target.closest("[data-mk-download]")) { modalStep = "handoff"; zoomSrc = null; renderModal(); return; }
        if (ev.target.closest("[data-mk-back]")) { modalStep = "detail"; renderModal(); return; }
        if (ev.target.closest("[data-mk-more]")) { descExpanded = !descExpanded; renderModal(); return; }
        const navBtn = ev.target.closest("[data-mk-gal-dir]");
        if (navBtn) {
          const track = $(".mk-gal-track", mkDialog);
          if (track) {
            const dir = Number(navBtn.dataset.mkGalDir);
            track.scrollBy({ left: dir * Math.max(260, track.clientWidth * 0.72), behavior: reduced ? "auto" : "smooth" });
          }
          return;
        }
        const shotBtn = ev.target.closest("[data-mk-zoom]");
        if (shotBtn) { zoomSrc = shotBtn.dataset.mkZoom; renderModal(); return; }
      });
      mkDialog.addEventListener("cancel", (ev) => {
        if (zoomSrc) { ev.preventDefault(); zoomSrc = null; renderModal(); }
      });
      mkDialog.addEventListener("close", () => {
        zoomSrc = null;
        document.documentElement.classList.remove("mk-modal-open");
        lastTrigger?.focus?.({ preventScroll: true });
      });
      return mkDialog;
    };

    const closeModal = () => {
      if (mkDialog?.open) mkDialog.close();
    };

    const renderThemeSwatches = (t) => {
      if (!t) return "";
      const keys = [
        [PT ? "Fundo" : "Background", v(t, "--background", "#0c0d0f")],
        [PT ? "Superfície" : "Surface", v(t, "--card", "#16181c")],
        [PT ? "Destaque" : "Accent", v(t, "--highlight", v(t, "--primary", "#7db0b3"))],
        [PT ? "Revisão" : "Review", v(t, "--review", v(t, "--good", "#5bc295"))],
        [PT ? "Aprendendo" : "Learning", v(t, "--learn", v(t, "--hard", "#e79658"))],
      ];
      return `<div class="mk-modal-swatches">${keys.map(([label, hex]) => `<span class="mk-swatch-chip"><i style="background:${esc(hex)}"></i>${esc(label)}</span>`).join("")}</div>`;
    };

    const syncGalArrows = () => {
      const track = $(".mk-gal-track", mkDialog);
      const prev = $("[data-mk-gal-dir='-1']", mkDialog);
      const next = $("[data-mk-gal-dir='1']", mkDialog);
      if (!track || !prev || !next) return;
      const update = () => {
        prev.disabled = track.scrollLeft <= 4;
        next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
      };
      track.addEventListener("scroll", update, { passive: true });
      requestAnimationFrame(update);
    };

    const renderModal = () => {
      if (!mkDialog || !activeEntry) return;
      const e = activeEntry;
      const closeIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
      const dlIcon = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
      const userIcon = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>`;
      const arrowIcon = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>`;
      const backIcon = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;
      const chevL = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;
      const chevR = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`;

      const isOfficial = Boolean(e.official || !e.author);
      const author = isOfficial ? "Etude" : e.author;
      const allParas = splitParagraphs(e.description);
      const hasMore = allParas.length > 3;
      const visibleParas = (hasMore && !descExpanded ? allParas.slice(0, 3) : allParas)
        .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
        .join("");
      const tagsHtml = e.tags?.length
        ? `<div class="mk-modal-tags">${e.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>`
        : "";

      const accountUrl = "https://sync.etude.study/account";
      const downloadUrl = "download.html";
      const webAppUrl = `${SITE_ROOT}app/`;

      if (modalStep === "handoff") {
        mkDialog.classList.add("is-compact");
        mkDialog.innerHTML = `
          <div class="mk-modal-card mk-modal-handoff">
            <div class="mk-modal-top-bar">
              <button type="button" class="mk-modal-back" data-mk-back>${backIcon}<span>${PT ? "Voltar aos detalhes" : "Back to preview"}</span></button>
              <button type="button" class="mk-modal-x is-inline" data-mk-close aria-label="${PT ? "Fechar" : "Close"}">${closeIcon}</button>
            </div>
            <div class="mk-handoff-body">
              <p class="mk-handoff-eyebrow">${esc(kindEyebrow(e.kind))} · ${esc(e.name)}</p>
              <h3 class="mk-handoff-title">${PT ? `Baixe ${esc(e.name)} no Etude` : `Get ${esc(e.name)} in Etude`}</h3>
              <p class="mk-handoff-lead">${PT ? "Crie sua conta grátis para instalar do Market e sincronizar entre dispositivos, ou baixe o app direto." : "Create a free Etude account to install from Market and sync across devices, or download the app directly."}</p>
              <div class="mk-handoff-actions">
                <a class="mk-handoff-choice is-primary" href="${accountUrl}" target="_blank" rel="noopener noreferrer">
                  <span class="mk-choice-ic">${userIcon}</span>
                  <span class="mk-choice-copy">
                    <strong>${PT ? "Criar conta grátis no Etude" : "Create free Etude account"}</strong>
                    <small>${PT ? "Instale baralhos do Market e sincronize em todos os seus aparelhos." : "Install Market decks and sync seamlessly across all your devices."}</small>
                  </span>
                  <span class="mk-choice-arrow">${arrowIcon}</span>
                </a>
                <a class="mk-handoff-choice" href="${downloadUrl}">
                  <span class="mk-choice-ic">${dlIcon}</span>
                  <span class="mk-choice-copy">
                    <strong>${PT ? "Baixar o app do Etude" : "Download the Etude app"}</strong>
                    <small>${PT ? "Grátis e offline para macOS, Windows, Linux, iOS e Android." : "Free and offline for macOS, Windows, Linux, iOS, and Android."}</small>
                  </span>
                  <span class="mk-choice-arrow">${arrowIcon}</span>
                </a>
              </div>
              <a class="mk-handoff-web" href="${webAppUrl}">${PT ? "Ou testar agora direto no navegador →" : "Or open directly in the Web App →"}</a>
            </div>
          </div>`;
        return;
      }

      mkDialog.classList.remove("is-compact");

      const heroIcon = e.kind === "theme"
        ? `<div class="mk-d-icon is-theme" style="--ic-bg:${esc(v(e.theme, "--background", "#111214"))};--ic-hl:${esc(v(e.theme, "--highlight", v(e.theme, "--primary", "#7db0b3")))}" aria-hidden="true"><i></i></div>`
        : e.cover
          ? `<img class="mk-d-icon" src="${esc(coverUrl(e.cover))}" alt="" decoding="async">`
          : "";

      const infoCells = [
        { label: PT ? "TIPO" : "TYPE", value: kindEyebrow(e.kind) },
        e.items != null ? { label: PT ? "CARDS" : "CARDS", value: e.items.toLocaleString(PT ? "pt-BR" : "en-US") } : null,
        fmtSize(e.bytes) ? { label: PT ? "TAMANHO" : "SIZE", value: fmtSize(e.bytes) } : null,
        fmtUpdated(e.updated) ? { label: PT ? "ATUALIZADO" : "UPDATED", value: fmtUpdated(e.updated) } : null,
        e.version != null ? { label: PT ? "VERSÃO" : "VERSION", value: `v${e.version}` } : null,
        { label: PT ? "IDADE" : "AGE", value: "13+" },
      ].filter(Boolean);

      const mediaList = mediaForViewport(e.media);
      const isPhoneGallery = mediaList.length > 0 && mediaList.every((p) => isVideoMedia(p) || isPhoneMedia(p));
      let galleryHtml = "";
      if (e.kind === "theme") {
        galleryHtml = `<div class="mk-modal-theme-stage">${themeTile(e.theme)}</div>${renderThemeSwatches(e.theme)}`;
      } else if (mediaList.length) {
        const slides = [];
        if (e.cover && !isPhoneGallery) {
          slides.push(`<div class="mk-gal-item is-cover">${titledCover(e)}</div>`);
        }
        mediaList.forEach((m, i) => {
          const url = mediaUrl(m);
          if (isVideoMedia(m)) {
            slides.push(`<div class="mk-gal-item${isPhoneGallery ? " is-phone" : ""}"><video src="${esc(url)}" autoplay loop muted playsinline preload="metadata"></video></div>`);
          } else {
            slides.push(`<button type="button" class="mk-gal-item${isPhoneGallery ? " is-phone" : ""}" data-mk-zoom="${esc(url)}" aria-label="${esc(e.name)} — ${PT ? `Captura ${i + 1}` : `Screenshot ${i + 1}`}">
              <img src="${esc(url)}" alt="" loading="${i < 2 ? "eager" : "lazy"}" decoding="async">
            </button>`);
          }
        });
        galleryHtml = `
          <div class="mk-gal-wrap">
            <div class="mk-gal-track${slides.length === 1 ? " is-single" : ""}${isPhoneGallery ? " is-phone" : ""}" tabindex="0" role="region" aria-label="${PT ? "Capturas de tela" : "Screenshots"}">${slides.join("")}</div>
            ${slides.length > 1 ? `<button type="button" class="mk-gal-nav is-prev" data-mk-gal-dir="-1" aria-label="${PT ? "Anterior" : "Previous"}">${chevL}</button><button type="button" class="mk-gal-nav is-next" data-mk-gal-dir="1" aria-label="${PT ? "Próxima" : "Next"}">${chevR}</button>` : ""}
          </div>`;
      } else if (e.cover) {
        galleryHtml = `<div class="mk-gal-single-art"><img src="${esc(coverUrl(e.cover))}" alt="" decoding="async"></div>`;
      }

      const aboutHeading = e.kind === "theme"
        ? (PT ? "Sobre este tema" : "About this theme")
        : e.kind === "plugin"
          ? (PT ? "Sobre este plugin" : "About this plugin")
          : e.kind === "type"
            ? (PT ? "Sobre este tipo de card" : "About this card type")
            : e.kind === "course"
              ? (PT ? "Sobre este curso" : "About this course")
              : (PT ? "Sobre este baralho" : "About this deck");

      const zoomHtml = zoomSrc
        ? `<div class="mk-zoom-layer" data-mk-zoom-close><button type="button" class="mk-modal-x" data-mk-zoom-close aria-label="${PT ? "Fechar ampliação" : "Close preview"}">${closeIcon}</button><img src="${esc(zoomSrc)}" alt=""></div>`
        : "";

      mkDialog.innerHTML = `
        <div class="mk-modal-card">
          <div class="mk-modal-top-bar">
            <button type="button" class="mk-modal-back" data-mk-close>${backIcon}<span>Market</span></button>
            <button type="button" class="mk-modal-x is-inline" data-mk-close aria-label="${PT ? "Fechar" : "Close"}">${closeIcon}</button>
          </div>
          <div class="mk-modal-scroll">
            <div class="mk-d-hero">
              ${heroIcon}
              <div class="mk-d-meta">
                <h3 class="mk-d-title"><span>${esc(e.name)}</span>${isOfficial ? officialSeal(20) : ""}</h3>
                <p class="mk-d-by">${PT ? "por" : "by"} ${isOfficial ? officialSeal(14) : ""}<span>${esc(author)}</span></p>
                <div class="mk-d-act">
                  <button type="button" class="mk-get-btn" data-mk-download>
                    ${dlIcon}
                    <span>${PT ? "Baixar" : "Get it"}</span>
                    <em class="mk-get-pill">${e.soon ? (PT ? "Em breve" : "Soon") : (PT ? "Grátis" : "Free")}</em>
                  </button>
                </div>
              </div>
            </div>
            <dl class="mk-d-info">${infoCells.map((c) => `<div><dt>${esc(c.label)}</dt><dd>${esc(c.value)}</dd></div>`).join("")}</dl>
            ${galleryHtml}
            <section class="mk-d-about">
              <h4>${aboutHeading}</h4>
              <div class="mk-modal-desc">${visibleParas}</div>
              ${hasMore ? `<button type="button" class="mk-more-btn" data-mk-more>${descExpanded ? (PT ? "Mostrar menos" : "Show less") : (PT ? "Ler descrição completa" : "Read more")}</button>` : ""}
              ${tagsHtml}
            </section>
          </div>
          ${zoomHtml}
        </div>`;
      syncGalArrows();
    };

    const openModal = (entry, triggerEl) => {
      if (!entry) return;
      activeEntry = entry;
      modalStep = "detail";
      descExpanded = false;
      zoomSrc = null;
      lastTrigger = triggerEl || document.activeElement;
      const dlg = ensureDialog();
      renderModal();
      document.documentElement.classList.add("mk-modal-open");
      if (!dlg.open) dlg.showModal();
      dlg.querySelector("[data-mk-close]")?.focus({ preventScroll: true });
    };

    const render = () => {
      if (!grid) return;
      const list = kind === "course" ? (entries.filter((e) => e.kind === "course").length ? entries.filter((e) => e.kind === "course") : COURSES_PREVIEW) : entries.filter((e) => e.kind === kind);
      shownEntries = [...list].sort((a, b) => rankOf(a.id) - rankOf(b.id)).slice(0, 8);
      grid.innerHTML = shownEntries.map(tile).join("");
      const c = (x) => entries.filter((e) => e.kind === x).length;
      if (count) {
        count.textContent = PT
          ? `${c("deck")} baralhos, ${c("type")} tipos de card, ${c("plugin")} plugin e ${c("theme")} temas — além de cursos estruturados integrados ao app.`
          : `${c("deck")} decks, ${c("type")} card types, ${c("plugin")} plugin and ${c("theme")} themes — plus structured courses built into Etude.`;
      }
      tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.kind === kind)));
    };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-kind]");
      if (b) {
        kind = b.dataset.kind;
        scrollPillIntoView(b);
        render();
        grid?.scrollTo({ left: 0, behavior: reduced ? "auto" : "smooth" });
        return;
      }
      const card = e.target.closest("[data-mk-idx]");
      if (card) openModal(shownEntries[Number(card.dataset.mkIdx)], card);
    });
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest("[data-mk-idx]");
      if (!card) return;
      e.preventDefault();
      openModal(shownEntries[Number(card.dataset.mkIdx)], card);
    });
    whenVisible(box, async () => {
      try { entries = (await (await fetch(`${SITE_ROOT}assets/market/market.json`)).json()).entries; render(); } catch {}
      try {
        const live = await (await fetch(`${RAW}/index.json`, { cache: "no-cache" })).json();
        const known = new Map(entries.map((e) => [`${e.kind}:${e.id}`, e]));
        const next = live.entries.map((e) => {
          const local = known.get(`${e.kind}:${e.id}`);
          return {
            id: e.id, kind: e.kind, name: e.name, description: e.description, tags: e.tags ?? [],
            author: local ? undefined : e.author,
            official: Boolean(local) || e.soldBy === "etude",
            items: e.summary?.items ?? e.items ?? local?.items,
            bytes: e.bytes ?? local?.bytes,
            updated: e.updated ?? local?.updated,
            version: e.version ?? local?.version,
            media: e.media?.length ? e.media : local?.media,
            theme: e.kind === "theme" ? (e.summary?.theme ?? local?.theme) : undefined,
            cover: local?.cover ?? (e.cover ? `${RAW}/${e.cover}` : undefined),
          };
        });
        if (next.length) { entries = next; render(); }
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
    if (btn.matches(":focus-visible")) {
      box.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "nearest" });
    }
    box.replaceChildren(wrap);
    wrap.focus({ preventScroll: true });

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
    const seekTo = (p) => {
      const t = Math.max(0, Math.min(getDur(), p * getDur()));
      fill.style.width = `${(Math.max(0, Math.min(1, p)) * 100).toFixed(2)}%`;
      curEl.textContent = fmt(t);
      if (Number.isFinite(t)) video.currentTime = t;
    };
    scrub.addEventListener("pointermove", (ev) => {
      const p = posFromEvent(ev);
      updatePreview(p);
      if (dragging) seekTo(p);
    });
    scrub.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      dragging = true;
      scrub.classList.add("is-dragging");
      scrub.setPointerCapture?.(ev.pointerId);
      const p = posFromEvent(ev);
      updatePreview(p);
      seekTo(p);
      wrap.focus({ preventScroll: true });
      clearTimeout(idleTimer);
    });
    const finishDrag = (ev) => {
      if (!dragging) return;
      dragging = false;
      scrub.classList.remove("is-dragging");
      const p = posFromEvent(ev);
      seekTo(p);
      syncUI();
      wakeHud(1150);
    };
    scrub.addEventListener("pointerup", finishDrag);
    scrub.addEventListener("pointercancel", finishDrag);

    // Keyboard shortcuts when player is focused
    wrap.addEventListener("keydown", (ev) => {
      if (ev.target === volSlider || (ev.target !== wrap && ev.key === " ")) return;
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

// Keep the import format with its label on a second line on phones.
{
  const trust = $(".hero-trust");
  if (trust) {
    const text = trust.textContent;
    const phone = matchMedia("(max-width: 459px), (max-width: 915px) and (orientation: landscape)");
    const wrap = () => { trust.textContent = phone.matches ? text.replace(/ · ([^·]+)$/, "\n$1") : text; };
    if (phone.matches) wrap();
    phone.addEventListener("change", wrap);
  }
}

// The nav stays transparent (and its Download button tucked away) while the hero is prominently in view, then turns
// into the solid bar as the page moves on. Leaving the hero also opens the folding origami crane logo beside "etude".
{
  const navEl = $("#nav");
  const heroArt = $(".hero-art");
  if (navEl && heroArt) {
    const logoSlot = $("[data-nav-logo]", navEl);
    if (logoSlot) {
      logoSlot.textContent = "";
      navLogoFold = createEtudeLogoFold(logoSlot, {
        mode: "intro",
        size: 27,
        speed: 1.35,
        theme: currentTheme() === "dark" ? "dark" : "light",
        autoplay: false,
        respectReducedMotion: true,
      });
      if (reduced) navLogoFold.seek(1);
    }
    let navRaf = 0;
    let overArt = null;
    let resetTimer = 0;
    const syncNavOverArt = () => {
      navRaf = 0;
      const box = heroArt.getBoundingClientRect();
      const passed = -box.top / Math.max(1, box.height);
      // Separate enter and leave points, so resting on the boundary can't flicker.
      const next = passed < (overArt === false ? 0.54 : 0.6) && box.bottom > navEl.offsetHeight + 24;
      if (next === overArt) return;
      overArt = next;
      navEl.classList.toggle("nav-over-art", overArt);
      if (!navLogoFold) return;
      if (resetTimer) { clearTimeout(resetTimer); resetTimer = 0; }
      if (overArt) {
        navLogoFold.pause();
        resetTimer = setTimeout(() => {
          resetTimer = 0;
          if (overArt && !reduced) navLogoFold.seek(0);
        }, 320);
      } else if (reduced) {
        navLogoFold.seek(1);
      } else {
        navLogoFold.replay();
      }
    };
    const scheduleNavSync = () => {
      if (!navRaf) navRaf = requestAnimationFrame(syncNavOverArt);
    };
    syncNavOverArt();
    window.addEventListener("scroll", scheduleNavSync, { passive: true });
    window.addEventListener("resize", scheduleNavSync, { passive: true });
  }
}

// Wire "Watch 2-min film" triggers in the Hero & Film section to scroll smoothly and start the tour player
$$("[data-watch-tour]").forEach((trigger) => {
  trigger.addEventListener("click", () => {
    const tour = $("#tour");
    const box = tour && $("[data-yt-embed]", tour);
    if (!tour || !box) return;
    const target = tour.offsetHeight > innerHeight ? box : tour;
    target.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
    const facade = $(".yt-facade", box);
    if (facade) {
      facade.click();
    } else {
      const video = $(".yt-video", box);
      if (video && video.paused) video.play().catch(() => {});
      $(".yt-player", box)?.focus({ preventScroll: true });
    }
  });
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
    $$(".section .sec-head-left, .mdisc-intro, .arch-head, .market-head, .plans-footnote, .film-copy, .art-band-copy, .cta-art-copy").forEach((el) => markReveal(el, "up", 0));
    $$(".film-media, .workspace, .mg-showcase, .arch-canvas, .market-panel, .cta .wrap").forEach((el) => markReveal(el, "stage", 70));
    $$(".memory-grid > .mem-col").forEach((el, i) => markReveal(el, "stage", i * 110));
    $$(".tri-cols").forEach((grid) => $$(".tri-col", grid).forEach((el, i) => markReveal(el, "up", i * 85)));
    $$(".arch-pillars").forEach((grid) => $$(".arch-pillar", grid).forEach((el, i) => markReveal(el, "up", i * 85)));
    $$(".plans-grid > .plan-card").forEach((el, i) => markReveal(el, "stage", i * 75));

    const pending = new Set($$("[data-rv]"));
    let io = null;
    const revealNow = (el) => {
      if (!pending.delete(el)) return;
      io?.unobserve(el);
      el.classList.add("is-in");
      // Hand the element back to its own styles (hover transitions, stacking) once it has settled.
      const delay = parseFloat(el.style.getPropertyValue("--rv-d")) || 0;
      setTimeout(() => {
        el.removeAttribute("data-rv");
        el.style.removeProperty("--rv-d");
      }, delay + 1000);
    };
    const revealAll = () => { for (const el of [...pending]) revealNow(el); };

    // Sweep on scroll, jumps and restores, so nothing in or above the viewport can stay hidden
    sweepAbove = (nearBottom = false) => {
      if (!pending.size) return;
      const cutoff = window.innerHeight * 0.96;
      for (const el of [...pending]) {
        if (nearBottom || el.getBoundingClientRect().top < cutoff) revealNow(el);
      }
    };

    // Reveal what's already visible before anything is hidden, so mid-page reloads never flash blank
    sweepAbove();

    if (typeof IntersectionObserver === "undefined") {
      revealAll();
    } else {
      try {
        io = new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (e.isIntersecting || e.boundingClientRect.top < innerHeight * 0.96) revealNow(e.target);
            }
          },
          { threshold: 0.02, rootMargin: "0px 0px -3% 0px" }
        );
        for (const el of pending) io.observe(el);
        document.documentElement.classList.add("has-reveal");
      } catch {
        revealAll();
      }
    }

    // Backstops for the ways into a section that don't scroll: hash jumps, bfcache, focus, print, late layout
    const sweepSoon = () => setTimeout(sweepAbove, 80);
    window.addEventListener("hashchange", sweepSoon);
    window.addEventListener("pageshow", sweepSoon);
    window.addEventListener("load", sweepSoon);
    setTimeout(sweepAbove, 1500);
    document.addEventListener("focusin", (e) => {
      const el = pending.size && e.target.closest?.("[data-rv]");
      if (el) revealNow(el);
    });
    window.addEventListener("beforeprint", () => {
      revealAll();
      document.documentElement.classList.remove("has-reveal");
    });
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
