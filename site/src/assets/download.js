// Download page: picks the visitor's OS and shows the matching commands.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const I18N = (() => {
  const el = $("#site-i18n");
  if (!el) return {};
  try { return JSON.parse(el.textContent || "{}").download ?? {}; } catch { return {}; }
})();

const nav = $("#nav");
const onScroll = () => nav.classList.toggle("scrolled", scrollY > 8);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const revealer = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), revealer.unobserve(e.target))), { rootMargin: "0px 0px -8% 0px" });
$$("[data-reveal]").forEach((el) => revealer.observe(el));

const OS = {
  mac: {
    note: I18N.macNote ?? "With Homebrew, or the installer from <a href=\"https://nodejs.org/en/download\">nodejs.org</a>.",
    cmd: ["brew install node", "node --version   # v24 or newer"],
    ps: "$ ",
    home: "~/.etude/etude.db",
    env: "~/.etude/.env",
  },
  windows: {
    note: I18N.windowsNote ?? "In PowerShell with winget, or the installer from <a href=\"https://nodejs.org/en/download\">nodejs.org</a>. You'll also want <a href=\"https://git-scm.com/download/win\">Git</a>.",
    cmd: ["winget install OpenJS.NodeJS Git.Git", "node --version   # v24 or newer"],
    ps: "> ",
    home: "%USERPROFILE%\\.etude\\etude.db",
    env: "%USERPROFILE%\\.etude\\.env",
  },
  linux: {
    note: I18N.linuxNote ?? "With your package manager, or a version manager like <a href=\"https://mise.jdx.dev\">mise</a> or <a href=\"https://github.com/nvm-sh/nvm\">nvm</a> if your distribution ships an older Node.",
    cmd: ["mise use -g node@24", "node --version   # v24 or newer"],
    ps: "$ ",
    home: "~/.etude/etude.db",
    env: "~/.etude/.env",
  },
};

function detect() {
  // Phones and tablets have no desktop app: the browser edition is the one that runs there.
  if (navigator.userAgentData?.mobile || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "web";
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
    const [cmd, comment] = c.split(/(?=\s+#)/);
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
show(OS[location.hash.slice(1)] || location.hash === "#web" ? location.hash.slice(1) : detect());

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
