// Shared chrome for subpages (Sync, Support, Legal)
const nav = document.getElementById("nav");
const onScroll = () => nav?.classList.toggle("scrolled", scrollY > 10);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const PT = document.documentElement.lang?.toLowerCase().startsWith("pt");
const SITE_ROOT = document.documentElement.dataset.siteRoot ?? "";
const LOCALE_ROOT = document.documentElement.dataset.localeRoot ?? "";

function syncThemeControls() {
  const cur = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
}

function commitTheme(next) {
  document.documentElement.dataset.theme = next;
  const meta = document.getElementById("meta-theme");
  if (meta) meta.content = next === "dark" ? "#0d0e10" : "#ffffff";
  try { localStorage.setItem("etude.site.theme", next); } catch {}
  syncThemeControls();
}

function applyTheme(next, triggerEl = null, ev = null) {
  const cur = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  if (next === cur) return;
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
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration: 540, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    vt.finished.finally(() => document.documentElement.classList.remove("theme-vt"));
    return;
  }
  commitTheme(next);
}

document.querySelector("[data-theme-toggle]")?.addEventListener("click", (e) => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", e.currentTarget, e);
});

// Hydrate & wire mobile glass navigation drawer
{
  const toggle = document.querySelector("[data-nav-toggle]");
  const drawer = document.querySelector("[data-nav-drawer]");
  if (toggle && drawer) {
    if (!drawer.firstElementChild) {
      const links = [...document.querySelectorAll(".nav-links a")]
        .map((a) => `<a href="${a.getAttribute("href")}" data-nav-link><span>${a.textContent}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></a>`)
        .join("");
      const footerLangs = [...document.querySelectorAll(".footer-langs a")];
      const langLinks = footerLangs.length
        ? footerLangs.map((a) => `<a href="${a.getAttribute("href")}" hreflang="${a.getAttribute("hreflang") || ""}" lang="${a.getAttribute("lang") || ""}"${a.getAttribute("aria-current") ? ' aria-current="page"' : ""} onclick="${a.getAttribute("onclick") || ""}">${(a.getAttribute("lang") || "").toLowerCase().startsWith("pt") ? "PT-BR" : "EN"}</a>`).join("")
        : `<a href="${SITE_ROOT || "./"}" aria-current="page">EN</a>`;
      const appHref = document.querySelector(".nav-open")?.getAttribute("href") || `${SITE_ROOT}app/`;
      const dlHref = document.querySelector('.nav-end a[href*="download"]')?.getAttribute("href") || "download.html";
      drawer.innerHTML = `<div class="nav-drawer-backdrop" data-nav-close></div>
        <div class="nav-drawer-panel" role="dialog" aria-modal="true" aria-label="${PT ? "Menu de navegação" : "Navigation menu"}">
          <nav class="nav-drawer-links" aria-label="${PT ? "Seções" : "Sections"}">${links}</nav>
          <div class="nav-drawer-prefs">
            <div class="nav-drawer-pref">
              <span class="nav-drawer-label">${PT ? "Aparência" : "Appearance"}</span>
              <div class="nav-seg" role="group" aria-label="${PT ? "Tema de cores" : "Color theme"}">
                <button type="button" data-theme-set="light" aria-pressed="false">${PT ? "Claro" : "Light"}</button>
                <button type="button" data-theme-set="dark" aria-pressed="true">${PT ? "Escuro" : "Dark"}</button>
              </div>
            </div>
            <div class="nav-drawer-pref">
              <span class="nav-drawer-label">${PT ? "Idioma" : "Language"}</span>
              <div class="nav-seg" aria-label="${PT ? "Idioma" : "Language"}">${langLinks}</div>
            </div>
          </div>
          <div class="nav-drawer-actions">
            <a class="btn btn-primary btn-lg" href="${dlHref}">${PT ? "Baixar grátis" : "Download free"}</a>
            <a class="btn btn-lg" href="${appHref}">${PT ? "Testar no navegador" : "Try web app"}</a>
          </div>
          <div class="nav-drawer-meta">
            <a href="${LOCALE_ROOT}compare">${PT ? "Comparar" : "Compare"}</a>
            <a href="${LOCALE_ROOT}sync">Sync</a>
            <a href="${LOCALE_ROOT}support">${PT ? "Suporte" : "Support"}</a>
            <a href="https://github.com/Zibhelina/etude">GitHub</a>
          </div>
        </div>`;
    }
    syncThemeControls();
    drawer.querySelectorAll("[data-theme-set]").forEach((b) => {
      b.addEventListener("click", () => applyTheme(b.dataset.themeSet === "dark" ? "dark" : "light"));
    });
    const openLabel = PT ? "Abrir menu" : "Open menu";
    const closeLabel = PT ? "Fechar menu" : "Close menu";
    const setOpen = (open, { restoreFocus = false } = {}) => {
      drawer.classList.toggle("is-open", open);
      drawer.setAttribute("aria-hidden", String(!open));
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? closeLabel : openLabel);
      document.documentElement.classList.toggle("nav-locked", open);
      if (!open && restoreFocus) toggle.focus();
    };
    toggle.addEventListener("click", () => setOpen(!drawer.classList.contains("is-open")));
    drawer.addEventListener("click", (e) => {
      if (e.target.closest("[data-nav-close], [data-nav-link]")) setOpen(false);
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer.classList.contains("is-open")) setOpen(false, { restoreFocus: true });
    });
    matchMedia("(min-width: 980px)").addEventListener?.("change", (e) => {
      if (e.matches && drawer.classList.contains("is-open")) setOpen(false);
    });
  }
}
