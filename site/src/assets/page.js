// Shared chrome for subpages (Sync, Support, Legal)
const nav = document.getElementById("nav");
const onScroll = () => nav?.classList.toggle("scrolled", scrollY > 10);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const PT = document.documentElement.lang?.toLowerCase().startsWith("pt");
const SITE_ROOT = document.documentElement.dataset.siteRoot ?? "";
const LOCALE_ROOT = document.documentElement.dataset.localeRoot ?? "";

// Obsidian / Snow / Cotton Paper themes
const THEME_META = { dark: "#141414", light: "#ffffff", paper: "#f6f2e9" };
const THEME_CYCLE = { dark: "light", light: "paper", paper: "dark" };
const currentTheme = () => Object.hasOwn(THEME_META, document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : "light";
let themeTransition = null;

function syncThemeControls() {
  const cur = currentTheme();
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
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
  const fine = document.querySelector(".footer .fine");
  if (fine && !document.querySelector(".footer [data-theme-set]")) {
    const seg = document.createElement("span");
    seg.className = "footer-theme-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", PT ? "Tema de cores" : "Color theme");
    seg.append(button("light"), button("paper"), button("dark"));
    const langs = fine.querySelector(".footer-langs");
    if (langs) langs.after(seg); else fine.prepend(seg);
  }
  for (const dark of document.querySelectorAll('.nav-seg [data-theme-set="dark"]')) {
    const seg = dark.parentElement;
    if (!seg.querySelector('[data-theme-set="paper"]')) dark.before(button("paper"));
    seg.style.gridTemplateColumns = "repeat(3, minmax(0, 1fr))";
  }
}

function commitTheme(next) {
  document.documentElement.dataset.theme = next;
  const meta = document.getElementById("meta-theme");
  if (meta) meta.content = THEME_META[next];
  try { localStorage.setItem("etude.site.theme", next); } catch {}
  syncThemeControls();
}

function applyTheme(next, triggerEl = null, ev = null) {
  if (!Object.hasOwn(THEME_META, next) || next === currentTheme()) return;
  const btn = document.querySelector("[data-theme-toggle]");
  if (btn) { btn.classList.add("is-spinning"); setTimeout(() => btn.classList.remove("is-spinning"), 360); }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (!reduced && typeof document.startViewTransition === "function") {
    let x = innerWidth - 48, y = 32;
    if (ev && typeof ev.clientX === "number" && (ev.clientX || ev.clientY)) { x = ev.clientX; y = ev.clientY; }
    else if (triggerEl) { const r = triggerEl.getBoundingClientRect(); if (r.width || r.height) { x = r.left + r.width / 2; y = r.top + r.height / 2; } }
    const endRadius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.classList.add("theme-vt");
    const vt = document.startViewTransition(() => { commitTheme(next); void document.documentElement.offsetWidth; });
    themeTransition = vt;
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration: 540, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    // A quick second click skips this transition; only the newest one may drop the class.
    vt.finished.finally(() => { if (themeTransition === vt) document.documentElement.classList.remove("theme-vt"); });
    return;
  }
  commitTheme(next);
}

// The inline head script may predate a theme, so restore the saved choice here too.
try {
  const saved = localStorage.getItem("etude.site.theme");
  if (Object.hasOwn(THEME_META, saved) && saved !== document.documentElement.dataset.theme) document.documentElement.dataset.theme = saved;
} catch {}
{
  const meta = document.getElementById("meta-theme");
  if (meta) meta.content = THEME_META[currentTheme()];
}

document.querySelector("[data-theme-toggle]")?.addEventListener("click", (e) => {
  applyTheme(THEME_CYCLE[currentTheme()], e.currentTarget, e);
});

// Hydrate & wire mobile glass navigation drawer
{
  const toggle = document.querySelector("[data-nav-toggle]");
  const drawer = document.querySelector("[data-nav-drawer]");
  if (toggle && drawer) {
    if (!drawer.firstElementChild) {
      const escAttr = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const links = [...document.querySelectorAll(".nav-links a")]
        .map((a) => `<a href="${escAttr(a.getAttribute("href") || "")}" data-nav-link><span>${escAttr(a.textContent || "")}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></a>`)
        .join("");
      const footerLangs = [...document.querySelectorAll(".footer-langs a")];
      const langLinks = footerLangs.length
        ? footerLangs.map((a) => {
          const oc = a.getAttribute("onclick");
          const ocAttr = oc ? ` onclick="${escAttr(oc)}"` : "";
          return `<a href="${escAttr(a.getAttribute("href") || "")}" hreflang="${escAttr(a.getAttribute("hreflang") || "")}" lang="${escAttr(a.getAttribute("lang") || "")}"${a.getAttribute("aria-current") ? ' aria-current="page"' : ""}${ocAttr}>${(a.getAttribute("lang") || "").toLowerCase().startsWith("pt") ? "PT-BR" : "EN"}</a>`;
        }).join("")
        : `<a href="${escAttr(SITE_ROOT || "./")}" aria-current="page">EN</a>`;
      const appHref = escAttr(document.querySelector(".nav-open")?.getAttribute("href") || `${SITE_ROOT}app/`);
      const dlHref = escAttr(document.querySelector('.nav-end a[href*="download"]')?.getAttribute("href") || "download.html");
      drawer.innerHTML = `<div class="nav-drawer-backdrop" data-nav-close></div>
        <div class="nav-drawer-panel" role="dialog" aria-modal="true" aria-label="${PT ? "Menu de navegação" : "Navigation menu"}">
          <nav class="nav-drawer-links" aria-label="${PT ? "Seções" : "Sections"}">${links}</nav>
          <div class="nav-drawer-prefs">
            <div class="nav-drawer-pref">
              <span class="nav-drawer-label">${PT ? "Aparência" : "Appearance"}</span>
              <div class="nav-seg" role="group" aria-label="${PT ? "Tema de cores" : "Color theme"}">
                <button type="button" data-theme-set="light" aria-pressed="false">${PT ? "Claro" : "Light"}</button>
                <button type="button" data-theme-set="paper" aria-pressed="false">${PT ? "Papel" : "Paper"}</button>
                <button type="button" data-theme-set="dark" aria-pressed="true">${PT ? "Escuro" : "Dark"}</button>
              </div>
            </div>
            <div class="nav-drawer-pref">
              <span class="nav-drawer-label">${PT ? "Idioma" : "Language"}</span>
              <div class="nav-seg" aria-label="${PT ? "Idioma" : "Language"}">${langLinks}</div>
            </div>
          </div>
          <div class="nav-drawer-actions">
            <a class="btn btn-primary btn-lg cta-dl" href="${dlHref}"><span class="cta-desk">${PT ? "Baixar grátis" : "Download free"}</span><span class="cta-mob">${PT ? "App desktop" : "Desktop app"}</span></a>
            <a class="btn btn-lg cta-web" href="${appHref}"><span class="cta-desk">${PT ? "Testar no navegador" : "Try web app"}</span><span class="cta-mob">${PT ? "Abrir no navegador" : "Open web app"}</span></a>
          </div>
          <div class="nav-drawer-meta">
            <a href="${LOCALE_ROOT}compare">${PT ? "Comparar" : "Compare"}</a>
            <a href="${LOCALE_ROOT}sync">Sync</a>
            <a href="${LOCALE_ROOT}support">${PT ? "Suporte" : "Support"}</a>
            <a href="https://ko-fi.com/jhca" target="_blank" rel="noopener noreferrer">${PT ? "Doar" : "Donate"}</a>
            <a href="https://github.com/Zibhelina/etude">GitHub</a>
          </div>
        </div>`;
    }
    const panel = drawer.querySelector(".nav-drawer-panel");
    const openLabel = PT ? "Abrir menu" : "Open menu";
    const closeLabel = PT ? "Fechar menu" : "Close menu";
    const bgEls = () => [...document.querySelectorAll("main, footer, .docs-shell, .docs-mobile-bar")];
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
    matchMedia("(min-width: 980px)").addEventListener?.("change", (e) => {
      if (e.matches && drawer.classList.contains("is-open")) setOpen(false);
    });
  }
}

// Wire every theme switcher (drawer and footer) once the drawer has been hydrated
mountThemeControls();
syncThemeControls();
document.querySelectorAll("[data-theme-set]").forEach((b) => {
  b.addEventListener("click", (e) => applyTheme(b.dataset.themeSet, e.currentTarget, e));
});

// /sync billing toggle + ?bill=monthly|yearly URL query sync
{
  const bar = document.querySelector("[data-billing]");
  if (bar) {
    const setMode = (mode, { updateUrl = true } = {}) => {
      const m = mode === "monthly" ? "monthly" : "yearly";
      const y = m === "yearly";
      bar.querySelectorAll("[data-bill]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.bill === m)));
      document.querySelectorAll("[data-price-y]").forEach((el) => (el.textContent = y ? el.dataset.priceY : el.dataset.priceM));
      document.querySelectorAll("[data-unit-y]").forEach((el) => (el.textContent = y ? el.dataset.unitY : el.dataset.unitM));
      document.querySelectorAll("[data-sub-y]").forEach((el) => (el.textContent = y ? el.dataset.subY : el.dataset.subM));
      document.querySelectorAll("[data-plan-href-y]").forEach((el) => (el.href = y ? el.dataset.planHrefY : el.dataset.planHrefM));
      if (updateUrl) {
        try {
          const url = new URL(location.href);
          url.searchParams.set("bill", m);
          history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
        } catch {}
      }
    };
    const param = new URLSearchParams(location.search).get("bill");
    setMode(param === "monthly" ? "monthly" : "yearly", { updateUrl: false });
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-bill]");
      if (b) setMode(b.dataset.bill, { updateUrl: true });
    });
  }
}

// /sync responsive E2E disclosure: open on desktop (>= 641px), collapsed by default on mobile (<= 640px)
{
  const detailsList = [...document.querySelectorAll("details.pg-more-details")];
  if (detailsList.length) {
    const mqDesk = matchMedia("(min-width: 641px)");
    const syncDetails = () => {
      detailsList.forEach((d) => { d.open = mqDesk.matches; });
    };
    syncDetails();
    mqDesk.addEventListener?.("change", syncDetails);
  }
}

// Compact mobile accordion footer (<= 640px; desktop/tablet stay open via CSS)
{
  const groups = [...document.querySelectorAll(".footer .wrap > div:not(.footer-brand-col):not(.fine)")];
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
    const textSpan = document.createElement("span");
    textSpan.textContent = label;
    const icSpan = document.createElement("span");
    icSpan.className = "footer-acc-ic";
    icSpan.setAttribute("aria-hidden", "true");
    btn.append(textSpan, icSpan);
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
