// Download page: picks the visitor's OS and shows the matching commands.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const I18N = (() => {
  const el = $("#site-i18n");
  if (!el) return {};
  try { return JSON.parse(el.textContent || "{}").download ?? {}; } catch { return {}; }
})();

const nav = $("#nav");
const onScroll = () => nav?.classList.toggle("scrolled", scrollY > 10);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const PT = document.documentElement.lang?.toLowerCase().startsWith("pt");
const SITE_ROOT = document.documentElement.dataset.siteRoot ?? "";

const THEMES = ["light", "paper", "dark"];
const THEME_COLORS = { dark: "#141414", light: "#ffffff", paper: "#f6f2e9" };
const curTheme = () => {
  const t = document.documentElement.dataset.theme;
  return THEMES.includes(t) ? t : "dark";
};

let themeTransition = null;

function syncThemeControls() {
  const cur = curTheme();
  $$("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
}

function mountThemeControls() {
  const names = PT ? { light: "Claro", paper: "Papel", dark: "Escuro" } : { light: "Light", paper: "Paper", dark: "Dark" };
  const mk = (id) => {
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
    seg.append(mk("light"), mk("paper"), mk("dark"));
    const langs = $(".footer-langs", fine);
    if (langs) langs.after(seg); else fine.prepend(seg);
  }
}

function commitTheme(next) {
  const valid = THEMES.includes(next) ? next : "dark";
  document.documentElement.dataset.theme = valid;
  const meta = $("#meta-theme");
  if (meta) meta.content = THEME_COLORS[valid];
  try { localStorage.setItem("etude.site.theme", valid); } catch {}
  syncThemeControls();
}

function applyTheme(next, triggerEl = null, ev = null) {
  const valid = THEMES.includes(next) ? next : "dark";
  const cur = curTheme();
  if (valid === cur) return;
  const btn = $("[data-theme-toggle]");
  if (btn) { btn.classList.add("is-spinning"); setTimeout(() => btn.classList.remove("is-spinning"), 360); }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (!reduced && typeof document.startViewTransition === "function") {
    let x = innerWidth - 48, y = 32;
    if (ev && typeof ev.clientX === "number" && (ev.clientX || ev.clientY)) { x = ev.clientX; y = ev.clientY; }
    else if (triggerEl) { const r = triggerEl.getBoundingClientRect(); if (r.width || r.height) { x = r.left + r.width / 2; y = r.top + r.height / 2; } }
    const endRadius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.classList.add("theme-vt");
    const vt = document.startViewTransition(() => { commitTheme(valid); void document.documentElement.offsetWidth; });
    themeTransition = vt;
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration: 540, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
    vt.finished.finally(() => { if (themeTransition === vt) document.documentElement.classList.remove("theme-vt"); });
    return;
  }
  commitTheme(valid);
}

$("[data-theme-toggle]")?.addEventListener("click", (e) => {
  const cur = curTheme();
  const next = cur === "dark" ? "light" : cur === "light" ? "paper" : "dark";
  applyTheme(next, e.currentTarget, e);
});

{
  const toggle = $("[data-nav-toggle]");
  const drawer = $("[data-nav-drawer]");
  if (toggle && drawer) {
    if (!drawer.firstElementChild) {
      const escAttr = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const links = $$(".nav-links a")
        .map((a) => `<a href="${escAttr(a.getAttribute("href") || "")}" data-nav-link><span>${escAttr(a.textContent || "")}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></a>`)
        .join("");
      const footerLangs = $$(".footer-langs a");
      const langLinks = footerLangs.length
        ? footerLangs.map((a) => {
          const oc = a.getAttribute("onclick");
          const ocAttr = oc ? ` onclick="${escAttr(oc)}"` : "";
          return `<a href="${escAttr(a.getAttribute("href") || "")}" hreflang="${escAttr(a.getAttribute("hreflang") || "")}" lang="${escAttr(a.getAttribute("lang") || "")}"${a.getAttribute("aria-current") ? ' aria-current="page"' : ""}${ocAttr}>${(a.getAttribute("lang") || "").toLowerCase().startsWith("pt") ? "PT-BR" : "EN"}</a>`;
        }).join("")
        : `<a href="${escAttr(SITE_ROOT || "./")}" aria-current="page">EN</a>`;
      const appHref = escAttr($(".nav-open")?.getAttribute("href") || `${SITE_ROOT}app/`);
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
            <a class="btn btn-primary btn-lg cta-dl" href="download.html"><span class="cta-desk">${PT ? "Baixar grátis" : "Download free"}</span><span class="cta-mob">${PT ? "App desktop" : "Desktop app"}</span></a>
            <a class="btn btn-lg cta-web" href="${appHref}"><span class="cta-desk">${PT ? "Testar no navegador" : "Try web app"}</span><span class="cta-mob">${PT ? "Abrir no navegador" : "Open web app"}</span></a>
          </div>
          <div class="nav-drawer-meta">
            <a href="compare">${PT ? "Comparar" : "Compare"}</a>
            <a href="sync">Sync</a>
            <a href="support">${PT ? "Suporte" : "Support"}</a>
            <a href="https://ko-fi.com/jhca" target="_blank" rel="noopener noreferrer">${PT ? "Doar" : "Donate"}</a>
            <a href="https://github.com/Zibhelina/etude">GitHub</a>
          </div>
        </div>`;
    }
    mountThemeControls();
    syncThemeControls();
    $$("[data-theme-set]").forEach((b) => {
      b.addEventListener("click", (e) => applyTheme(b.dataset.themeSet || "dark", b, e));
    });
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
    matchMedia("(min-width: 980px)").addEventListener?.("change", (e) => {
      if (e.matches && drawer.classList.contains("is-open")) setOpen(false);
    });
  }
}

const revealer = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), revealer.unobserve(e.target))), { rootMargin: "0px 0px -8% 0px" });
$$("[data-reveal]").forEach((el) => revealer.observe(el));

const nodeVersion = PT ? "node --version   # v24 ou mais recente" : "node --version   # v24 or newer";
const OS = {
  mac: {
    note: I18N.macNote ?? "With Homebrew, or the installer from <a href=\"https://nodejs.org/en/download\">nodejs.org</a>.",
    cmd: ["brew install node", nodeVersion],
    ps: "$ ",
    home: "~/.etude/etude.db",
    env: "~/.etude/.env",
  },
  windows: {
    note: I18N.windowsNote ?? "In PowerShell with winget, or the installer from <a href=\"https://nodejs.org/en/download\">nodejs.org</a>. You'll also want <a href=\"https://git-scm.com/download/win\">Git</a>.",
    cmd: ["winget install OpenJS.NodeJS Git.Git", nodeVersion],
    ps: "> ",
    home: "%USERPROFILE%\\.etude\\etude.db",
    env: "%USERPROFILE%\\.etude\\.env",
  },
  linux: {
    note: I18N.linuxNote ?? "With your package manager, or a version manager like <a href=\"https://mise.jdx.dev\">mise</a> or <a href=\"https://github.com/nvm-sh/nvm\">nvm</a> if your distribution ships an older Node.",
    cmd: ["mise use -g node@24", nodeVersion],
    ps: "$ ",
    home: "~/.etude/etude.db",
    env: "~/.etude/.env",
  },
};

function detect() {
  // Phones and tablets have no desktop app: the browser edition is the one that runs there.
  const ua = navigator.userAgent || "";
  if (
    navigator.userAgentData?.mobile ||
    /iPhone|iPad|iPod|Android|Mobile/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    matchMedia?.("(pointer: coarse) and (max-width: 640px)")?.matches
  ) return "web";
  return detectComputer();
}

function detectComputer() {
  const p = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "").toLowerCase();
  if (p.includes("win")) return "windows";
  if (p.includes("linux") || p.includes("x11") || p.includes("cros")) return "linux";
  return "mac";
}

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function show(os) {
  // The browser tab has no install steps; the terminal block keeps the last computer's commands.
  const o = OS[os] ?? OS[detectComputer()];
  $$("[data-os]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.os === os)));
  $("[data-node-note]").innerHTML = o.note;
  const pre = $("[data-node-cmd]");
  pre.innerHTML = o.cmd.map((c) => {
    const [cmd, comment] = c.split(/(\s+#.*)/, 2);
    return `<span class="ps">${o.ps}</span>${esc(cmd)}${comment ? `<span class="c">${esc(comment)}</span>` : ""}`;
  }).join("\n");
  pre.nextElementSibling.dataset.copyText = o.cmd[0];
  $$("[data-ps]").forEach((s) => (s.textContent = o.ps));
  $("[data-home]").textContent = o.home;
  $("[data-env]").textContent = o.env;
  const panel = $("[data-panel]");
  panel.dataset.show = os;
  panel.classList.remove("os-panel"); void panel.offsetWidth; panel.classList.add("os-panel");
  history.replaceState(null, "", `#${os}`);
}
$$("[data-os]").forEach((b) => b.addEventListener("click", () => show(b.dataset.os)));

// The terminal steps open on request.
$$("[data-term-toggle]").forEach((b) =>
  b.addEventListener("click", () => {
    const open = $("[data-panel]").classList.toggle("show-term");
    $$("[data-term-toggle]").forEach((t) => t.setAttribute("aria-expanded", String(open)));
  }),
);

// Mac: Intel Macs get the Intel build as the main button when the browser can tell.
async function macChip() {
  if (!/Macintosh|Mac OS X/.test(navigator.userAgent)) return "arm";
  try {
    const h = await navigator.userAgentData?.getHighEntropyValues?.(["architecture"]);
    if (h?.architecture) return h.architecture === "x86" ? "intel" : "arm";
  } catch {}
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "";
    if (/apple m\d|apple gpu/i.test(r)) return "arm";
    if (/intel|amd|radeon|nvidia/i.test(r)) return "intel";
  } catch {}
  return "arm";
}
macChip().then((chip) => {
  if (chip !== "intel") return;
  const main = $("[data-mac-main]"), alt = $("[data-mac-alt]");
  [main.href, alt.href] = [alt.href, main.href];
  $("[data-mac-label]").textContent = I18N.macIntelLabel ?? "Download for Intel Mac";
  alt.textContent = I18N.macSiliconAlt ?? "Mac with Apple Silicon (M1 or newer)?";
});
const requested = location.hash.slice(1);
show(Object.hasOwn(OS, requested) || requested === "web" ? requested : detect());

// Every command block gets a copy button.
const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
for (const c of $$(".cmd")) {
  if (c.querySelector(".copy-btn")) continue;
  const pre = c.querySelector("pre");
  c.insertAdjacentHTML("beforeend", `<button class="copy-btn" type="button" aria-label="${I18N.copyAria ?? "Copy"}">${COPY_ICON}</button>`);
  const out = pre.querySelector(".out");
  if (out) c.lastElementChild.dataset.copyText = pre.textContent.replace(out.textContent, "").replace(/^[>$] /gm, "").trim();
}
for (const b of $$(".cmd .copy-btn")) {
  b.addEventListener("click", async () => {
    const text = b.dataset.copyText ?? b.previousElementSibling.textContent.replace(/^[>$] /gm, "");
    try { await navigator.clipboard.writeText(text); } catch { return; }
    b.classList.add("done");
    setTimeout(() => b.classList.remove("done"), 1400);
  });
}

// Send desktop download link to computer (Web Share API with clipboard fallback)
{
  const shareBtn = $("[data-share-desktop]");
  const statusEl = $("[data-share-status]");
  if (shareBtn) {
    const shareUrl = PT ? "https://etude.study/pt-BR/download.html" : "https://etude.study/download.html";
    const shareTitle = PT ? "Etude — Flashcards grátis e notas locais" : "Etude — Free flashcards & local notes";
    const shareText = PT ? "Instale o Etude no seu computador:" : "Install Etude on your computer:";
    const copiedMsg = PT ? "Link copiado — cole no seu computador" : "Link copied — paste it on your computer";
    const copyFallback = (text) => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch {}
      ta.remove();
      return ok;
    };
    let statusTimer = null;
    const showStatus = (msg) => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.classList.add("is-visible");
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => statusEl.classList.remove("is-visible"), 4500);
    };
    shareBtn.addEventListener("click", async () => {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
          return;
        } catch (err) {
          if (err?.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(shareUrl);
        showStatus(copiedMsg);
        return;
      } catch {}
      if (copyFallback(shareUrl)) showStatus(copiedMsg);
    });
  }
}

// Post-download gentle support notice when a desktop installer link is clicked
{
  const thanks = $("[data-dl-thanks]");
  if (thanks) {
    $$('.easy-dl a[href*="releases/latest/download"]').forEach((link) => {
      link.addEventListener("click", () => {
        link.closest(".easy-dl")?.after(thanks);
        thanks.hidden = false;
      });
    });
  }
}

// Mobile disclosure fold for desktop requirements, source & CLI tools
{
  const foldBtn = $("[data-dl-fold]");
  const bodySec = $("[data-dl-extras]");
  if (foldBtn && bodySec) {
    foldBtn.addEventListener("click", () => {
      const open = bodySec.dataset.dlExtras !== "true";
      bodySec.dataset.dlExtras = String(open);
      foldBtn.setAttribute("aria-expanded", String(open));
      if (open) {
        $$(".more-ways [data-reveal]", bodySec).forEach((el) => el.classList.add("in"));
      }
    });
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
