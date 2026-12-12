import katex from "../runtime/vendor/katex.js";

const svg = (body, box = "0 0 24 24") =>
  `<svg viewBox="${box}" aria-hidden="true" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const path = (d) => svg(`<path d="${d}"/>`);

export function initWorkspace(root, pt) {
  if (!root) return;
  const t = (en, br) => (pt ? br : en);
  const base = document.documentElement.dataset.siteRoot ?? "";
  const $ = (selector) => root.querySelector(selector);
  const stage = $(".stage");
  if (!stage) return;
  const host = document.documentElement;

  const iconPaths = {
    folder: "M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z",
    note: "M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h6m-6 4h4",
    db: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
    back: "M20 12H4m7-7-7 7 7 7",
    ext: "M7 17 17 7M9 7h8v8",
  };
  const icon = (name) =>
    `<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconPaths[name]}"/></svg>`;
  const esc = (s) =>
    String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  const presets = [
    { id: "study", name: t("Full Study", "Estudo completo"), short: t("Full", "Completo"), caption: t("Morning Desk · Home, decks, calendar & notes", "Morning Desk · Início, baralhos, agenda e notas") },
    { id: "flashcards", name: "Flashcards", short: t("Flashcards", "Cards"), caption: t("Library · Just spaced repetition, browse, stats & Market", "Biblioteca · Só repetição espaçada, busca, estatísticas e Market") },
    { id: "notes", name: t("Note-Taking", "Anotações"), short: t("Notes", "Notas"), caption: t("Notebook · Local Markdown, KaTeX math & canvases on disk", "Caderno · Markdown local, matemática KaTeX e quadros no disco") },
    { id: "calendar", name: t("Agenda", "Agenda"), short: "Agenda", caption: t("Calendar · Study blocks, exam deadlines & due cards", "Calendário · Blocos de estudo, datas de prova e revisões") },
    { id: "agents", name: t("AI Agents", "Agentes de IA"), short: t("Agents", "IA"), caption: t("Ask Etude · Built-in & local AI agents over MCP/ACP", "Perguntar · Agentes nativos e locais via MCP/ACP") },
  ];

  // 7 calm, eye-friendly editorial themes matching the real captures in assets/shots/
  const themes = [
    { id: "midnight", name: "Midnight", scheme: "dark", sample: "#111214", tint: "#7db0b3", vars: { base: "#111214", rail: "#15171a", paper: "#181a1e", ink: "#f2f4f5", dim: "#969fa6", key: "#7db0b3", on: "#121617" } },
    { id: "espresso", name: "Espresso", scheme: "dark", sample: "#171412", tint: "#c7946d", vars: { base: "#171412", rail: "#13100e", paper: "#1f1b18", ink: "#efe8de", dim: "#a89d90", key: "#c7946d", on: "#171412" } },
    { id: "pine", name: "Pine", scheme: "dark", sample: "#111715", tint: "#7fa893", vars: { base: "#111715", rail: "#0e1412", paper: "#17201d", ink: "#e8f0ec", dim: "#92a69c", key: "#7fa893", on: "#111715" } },
    { id: "nord", name: "Nord", scheme: "dark", sample: "#181c24", tint: "#83a2c4", vars: { base: "#181c24", rail: "#141820", paper: "#1f242f", ink: "#eaeff6", dim: "#96a3b8", key: "#83a2c4", on: "#181c24" } },
    { id: "alabaster", name: "Alabaster", scheme: "light", sample: "#f8f7f3", tint: "#2f6f6d", vars: { base: "#f8f7f3", rail: "#f2f0ea", paper: "#fffefa", ink: "#191e1e", dim: "#5d6766", key: "#2f6f6d", on: "#fffefa" } },
    { id: "paper", name: "Paper", scheme: "light", sample: "#ebe4d6", tint: "#2c6662", vars: { base: "#ebe4d6", rail: "#e3dbc9", paper: "#f3ede0", ink: "#221e19", dim: "#675f55", key: "#2c6662", on: "#faf7f0" } },
    { id: "mist", name: "Mist", scheme: "light", sample: "#eef2f4", tint: "#4c6b88", vars: { base: "#eef2f4", rail: "#e6ecf0", paper: "#f7f9fa", ink: "#18222b", dim: "#576878", key: "#4c6b88", on: "#f7f9fa" } },
  ];

  const vaultFiles = [
    {
      name: "Mechanics.md",
      kind: "note",
      size: "2.4 KB",
      lines: [
        ["#", " Energy, Work & Small-Angle Pendulums"],
        ["", ""],
        ["", "When no non-conservative work acts ($W_{\\text{nc}} = 0$):"],
        ["$$", " E = \\tfrac{1}{2}mv^2 + mgh $$"],
        ["", ""],
        ["##", " Key Takeaways"],
        ["-", " Small-angle period: $T = 2\\pi\\sqrt{L/g}$"],
        ["-", " Independent of bob mass $m$."],
        ["", ""],
        ["[[", "Physics::Mechanics]] · linked deck"],
      ],
    },
    {
      name: "Dijkstra.md",
      kind: "note",
      size: "1.6 KB",
      lines: [
        ["#", " Dijkstra & Shortest Paths"],
        ["", ""],
        ["", "Maintains tentative distances $d[v]$ in a min-heap."],
        ["-", " Binary heap runtime: $O((V + E)\\log V)$"],
        ["-", " Requires non-negative edge weights."],
        ["", ""],
        ["[[", "Algorithms]] · 6 review cards linked"],
      ],
    },
    {
      name: "etude.db",
      kind: "db",
      size: "184 KB",
      rows: [
        ["Physics::Mechanics", "8 cards", "FSRS-6 · 94.2%", "due in 2d"],
        ["Networks::Delay", "4 cards", "Exam mode · 16d", "99.8% target"],
        ["Algorithms", "6 cards", "FSRS-6 · 91.5%", "all reviewed"],
        ["Spanish::Verbs", "10 cards", "FSRS-6 · 89.8%", "due tomorrow"],
      ],
    },
  ];

  const siteTheme = () => host.dataset.theme === "light" ? 4 : 0;
  const state = {
    preset: 0, // Full Study (Morning Desk) first — shows the real modern Home immediately
    theme: siteTheme(),
    customTheme: false,
    files: false,
    file: 0,
  };

  const preloaded = new Set();
  const preload = (src) => {
    if (!src || preloaded.has(src)) return;
    preloaded.add(src);
    const img = new Image();
    img.src = src;
  };

  function shotPath(presetIdx, themeIdx) {
    const p = presets[presetIdx];
    const th = themes[themeIdx];
    const dir = `${base}assets/shots`;
    if (th.id === "midnight") return `${dir}/ws-${p.id}-dark.webp`;
    if (th.id === "paper" && p.id === "study") return `${dir}/ws-theme-paper.webp`;
    return `${dir}/ws-${p.id}-${th.id}.webp`;
  }

  // Replace stage interior with clean real-screenshot frame + mobile expand control + existing local vault inspector
  const expandLabel = t("Expand", "Ampliar");
  const closeLabel = t("Close preview", "Fechar prévia");
  const zoomInLabel = t("Zoom 2×", "Zoom 2×");
  const zoomOutLabel = t("Fit screen", "Ajustar tela");
  stage.innerHTML = `
    <div class="ws-shot-wrap">
      <img class="ws-real-shot ws-shot-prev" alt="" width="2048" height="1248" decoding="async" hidden>
      <img class="ws-real-shot ws-shot-next" alt="" width="2048" height="1248" decoding="async" hidden>
      <button type="button" class="ws-expand-btn" data-act="expand" aria-label="${expandLabel}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
        <span>${expandLabel}</span>
      </button>
    </div>
    <div class="vault" hidden></div>
  `;
  const shotWrap = $(".ws-shot-wrap");
  let front = $(".ws-shot-next");
  let back = $(".ws-shot-prev");
  let swapId = 0;
  const vault = $(".vault");

  function applyThemeVars(th) {
    const v = th.vars;
    for (const [k, val] of Object.entries(v)) stage.style.setProperty(`--${k}`, val);
    stage.dataset.scheme = th.scheme;
  }

  const closeup = matchMedia("(max-width: 700px)");
  const lbMedia = matchMedia("(max-width: 979px)");
  let lightbox = null;
  let lbImg = null;
  let lbTitle = null;
  let lbZoomBtn = null;
  let lbStage = null;
  let lbZoomed = false;
  let lbOpener = null;

  function setLightboxZoom(on) {
    lbZoomed = on;
    if (!lightbox || !lbStage || !lbZoomBtn) return;
    lightbox.classList.toggle("is-zoomed", on);
    lbZoomBtn.textContent = on ? zoomOutLabel : zoomInLabel;
    lbZoomBtn.setAttribute("aria-pressed", String(on));
    if (on) {
      requestAnimationFrame(() => {
        lbStage.scrollLeft = Math.max(0, (lbStage.scrollWidth - lbStage.clientWidth) / 2);
        lbStage.scrollTop = Math.max(0, (lbStage.scrollHeight - lbStage.clientHeight) / 2);
      });
    } else {
      lbStage.scrollLeft = 0;
      lbStage.scrollTop = 0;
    }
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    lightbox.classList.remove("is-open", "is-zoomed");
    document.documentElement.classList.remove("ws-lb-open");
    lbZoomed = false;
    if (lbOpener && closeup.matches && typeof lbOpener.focus === "function") lbOpener.focus({ preventScroll: true });
    lbOpener = null;
  }

  lbMedia.addEventListener("change", () => {
    if (!lbMedia.matches) closeLightbox();
  });

  function ensureLightbox() {
    if (lightbox) return lightbox;
    lightbox = document.createElement("div");
    lightbox.className = "ws-lightbox";
    lightbox.hidden = true;
    lightbox.setAttribute("role", "dialog");
    lightbox.setAttribute("aria-modal", "true");
    lightbox.setAttribute("aria-label", t("Workspace preview", "Prévia do espaço de trabalho"));
    lightbox.innerHTML = `
      <div class="ws-lb-bar">
        <span class="ws-lb-title"></span>
        <div class="ws-lb-actions">
          <button type="button" class="ws-lb-zoom" aria-pressed="false">${zoomInLabel}</button>
          <button type="button" class="ws-lb-close" aria-label="${closeLabel}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div class="ws-lb-stage">
        <img class="ws-lb-img" alt="" width="2048" height="1248" decoding="async">
      </div>
      <p class="ws-lb-hint">${t("Tap image to zoom · Rotate phone for full width", "Toque para dar zoom · Gire o celular para tela cheia")}</p>
    `;
    document.body.appendChild(lightbox);
    lbImg = lightbox.querySelector(".ws-lb-img");
    lbTitle = lightbox.querySelector(".ws-lb-title");
    lbZoomBtn = lightbox.querySelector(".ws-lb-zoom");
    lbStage = lightbox.querySelector(".ws-lb-stage");
    lightbox.querySelector(".ws-lb-close").addEventListener("click", closeLightbox);
    lbZoomBtn.addEventListener("click", () => setLightboxZoom(!lbZoomed));
    lbImg.addEventListener("click", (e) => {
      e.stopPropagation();
      setLightboxZoom(!lbZoomed);
    });
    lbStage.addEventListener("click", (e) => {
      if (e.target === lbStage) closeLightbox();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && lightbox && !lightbox.hidden) closeLightbox();
    });
    return lightbox;
  }

  function openLightbox(opener) {
    if (!closeup.matches || state.files) return;
    ensureLightbox();
    const p = presets[state.preset];
    const th = themes[state.theme];
    lbOpener = opener || null;
    lbTitle.textContent = `${p.name} · ${th.name}`;
    lbImg.src = shotPath(state.preset, state.theme);
    lbImg.alt = front.alt || `${p.name} — Etude (${th.name})`;
    lightbox.hidden = false;
    setLightboxZoom(false);
    document.documentElement.classList.add("ws-lb-open");
    requestAnimationFrame(() => { if (!lightbox.hidden) lightbox.classList.add("is-open"); });
    lightbox.querySelector(".ws-lb-close").focus({ preventScroll: true });
  }

  shotWrap.addEventListener("click", (e) => {
    if (!closeup.matches || state.files) return;
    if (e.target.closest("[data-act='expand']")) return;
    openLightbox(shotWrap.querySelector(".ws-expand-btn"));
  });

  async function showShot(preset, theme) {
    const id = ++swapId;
    const src = shotPath(preset, theme);
    if (front.getAttribute("src") === src) {
      applyThemeVars(themes[theme]);
      return;
    }

    // Finish the visible sweep before reusing its underlay for a new decode.
    const [wipe] = front.getAnimations();
    if (wipe) {
      wipe.playbackRate = 6;
      await wipe.finished.catch(() => {});
      if (id !== swapId) return;
    }
    back.hidden = true;
    back.src = src;
    try {
      await back.decode();
    } catch {
      // A newer request can interrupt decode. Keep the last good frame on failure.
      if (id === swapId) $("[data-ws-status]").textContent = t("Preview unavailable", "Prévia indisponível");
      return;
    }
    if (id !== swapId) return;

    const p = presets[preset];
    const th = themes[theme];
    applyThemeVars(th);
    front.alt = "";
    front.className = "ws-real-shot ws-shot-prev";
    back.alt = `${p.name} — Etude (${th.name}): ${p.caption}`;
    back.className = "ws-real-shot ws-shot-next";
    back.hidden = false;
    [front, back] = [back, front];
  }

  function updateRail() {
    const bar = $(".presets");
    const active = bar?.querySelector('[aria-pressed="true"]');
    if (!bar || !active) return;
    if (closeup.matches && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
    }
    bar.style.setProperty("--active-x", `${active.offsetLeft}px`);
    bar.style.setProperty("--active-size", `${active.offsetWidth}px`);
  }

  const step = 360 / themes.length;
  const wrapTheme = (index) => (index + themes.length) % themes.length;
  let rotationDeg = state.theme * step;
  const swatches = $(".swatches");
  const spinLabel = t("Next theme", "Próximo tema");

  $(".presets").innerHTML = presets.map((p, i) =>
    `<button type="button" data-act="preset:${i}"><span class="long">${esc(p.name)}</span><span class="short">${esc(p.short)}</span></button>`
  ).join("");
  swatches.innerHTML = `
    <button type="button" class="ws-dial" data-act="spin" title="${spinLabel}" aria-keyshortcuts="ArrowLeft ArrowRight">
      <span class="ws-wheel" aria-hidden="true">
        <svg class="ws-rotor" viewBox="0 0 48 48" fill="none" stroke-width="5.5" stroke-linecap="round">
          ${themes.map((th, i) => `<circle cx="24" cy="24" r="16.5" pathLength="${themes.length}" stroke="${th.tint}"
            stroke-dasharray=".5 ${themes.length - .5}" stroke-dashoffset=".25" transform="rotate(${-90 - i * step} 24 24)"/>`).join("")}
        </svg>
        <span class="ws-core"></span>
      </span>
      <span class="ws-readout">
        <span class="ws-names">${themes.map(th => `<span>${th.name}</span>`).join("")}</span>
        ${path("M20 5v6h-6M20 11a8 8 0 1 0-2 6")}
      </span>
    </button>
    <div class="ws-ticks">
      ${themes.map((th, i) => `<button type="button" data-act="theme:${i}" aria-label="${th.name}" title="${th.name}" style="--tint:${th.tint}"></button>`).join("")}
    </div>`;
  $(".tools").innerHTML =
    `<button type="button" class="inline" data-act="files">${icon("folder")}<span>${t("Files", "Arquivos")}</span></button>` +
    `<a class="inline ws-open-app" href="${base}app/"><span>${t("Open app", "Abrir app")}</span>${icon("ext")}</a>`;

  const dial = $(".ws-dial");
  const presetButtons = $(".presets").children;
  const ticks = $(".ws-ticks").children;
  const names = $(".ws-names").children;

  function updateControls() {
    const th = themes[state.theme];
    dial.style.setProperty("--dial-rot", `${rotationDeg}deg`);
    dial.style.setProperty("--sample", th.sample);
    dial.style.setProperty("--tint", th.tint);
    dial.setAttribute("aria-label", `${th.name} · ${spinLabel}`);
    themes.forEach((_, i) => {
      const active = i === state.theme;
      names[i].toggleAttribute("data-ws-theme-name", active);
      names[i].setAttribute("aria-hidden", !active);
      ticks[i].setAttribute("aria-pressed", active);
      ticks[i].tabIndex = active ? 0 : -1;
    });
    presets.forEach((_, i) => presetButtons[i].setAttribute("aria-pressed", i === state.preset));
    $(".tools button").setAttribute("aria-pressed", state.files);
    requestAnimationFrame(updateRail);
  }

  function selectTheme(index, custom = true) {
    // Keep a cumulative angle so the last-to-first step is always clockwise.
    const delta = wrapTheme(index - state.theme);
    rotationDeg += (delta > themes.length / 2 ? delta - themes.length : delta) * step;
    state.theme = index;
    if (custom) {
      state.customTheme = true;
      state.files = false;
    }
    render(custom);
  }

  function renderVault() {
    const f = vaultFiles[state.file];
    const body = f.rows
      ? `<div class="database"><table><thead><tr><th>${t("Deck", "Baralho")}</th><th>${t("Cards", "Cards")}</th><th>${t("Scheduler", "Agendador")}</th><th>${t("Status", "Estado")}</th></tr></thead><tbody>${f.rows
          .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`
      : `<pre class="source">${f.lines
          .map(([tok, rest]) => `<span>${tok ? `<b>${esc(tok)}</b>` : ""}${esc(rest)}</span>`)
          .join("")}</pre>`;
    vault.innerHTML = `
      <div class="bar">
        <div class="path">${icon("folder")}<span>~/Study/</span></div>
        <button type="button" class="inline minor" data-act="files">${icon("back")}<span>${t("Back to app", "Voltar ao app")}</span></button>
      </div>
      <div class="browser">
        <div class="tree">${vaultFiles
          .map(
            (item, i) =>
              `<button type="button" class="file" data-act="file:${i}" aria-current="${i === state.file ? "true" : "false"}">${icon(item.kind)}<span>${esc(item.name)}</span></button>`
          )
          .join("")}</div>
        <div class="inspect">
          <div class="row"><h3>${esc(f.name)}</h3><span class="minor">${esc(f.size)} · ${t("Plain local file on disk", "Arquivo local no disco")}</span></div>
          ${body}
        </div>
      </div>`;
  }

  function render(announce = false) {
    const p = presets[state.preset];
    const th = themes[state.theme];
    updateControls();
    shotWrap.hidden = state.files;
    vault.hidden = !state.files;
    if (state.files) {
      ++swapId;
      applyThemeVars(th);
      renderVault();
    } else {
      showShot(state.preset, state.theme);
    }

    if (announce) {
      const status = $("[data-ws-status]");
      if (status) status.textContent = `${p.name} · ${th.name}`;
    }
  }

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const [cmd, arg] = btn.dataset.act.split(":");
    const idx = Number(arg);
    if (cmd === "preset") {
      state.preset = idx;
      state.files = false;
      render(true);
    } else if (cmd === "spin") {
      selectTheme(wrapTheme(state.theme + 1));
    } else if (cmd === "theme") {
      selectTheme(idx);
    } else if (cmd === "files") {
      state.files = !state.files;
      render(true);
    } else if (cmd === "file") {
      state.file = idx;
      render();
    } else if (cmd === "expand") {
      openLightbox(btn);
    }
  });

  // Preload hovered preset/theme screenshot for instant switching
  function preloadControl(e) {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const [cmd, arg] = btn.dataset.act.split(":");
    if (cmd === "preset") preload(shotPath(Number(arg), state.theme));
    if (cmd === "theme") preload(shotPath(state.preset, Number(arg)));
    if (cmd === "spin") preload(shotPath(state.preset, wrapTheme(state.theme + 1)));
  }
  root.addEventListener("pointerover", preloadControl);
  root.addEventListener("focusin", preloadControl);

  swatches.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    selectTheme(wrapTheme(state.theme + (e.key === "ArrowRight" ? 1 : -1)));
    if (e.target !== dial) ticks[state.theme].focus({ preventScroll: true });
  });

  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.files) {
      state.files = false;
      render(true);
    }
  });

  new MutationObserver(() => {
    if (!state.customTheme) selectTheme(siteTheme(), false);
  }).observe(host, { attributes: true, attributeFilter: ["data-theme"] });

  new ResizeObserver(updateRail).observe($(".presets"));
  document.fonts?.ready.then(updateRail);
  applyThemeVars(themes[state.theme]);
  render();
}

// Practice exercises share the runner's navigation, grading and review controls.
function mountPlot(root, pt, model) {
  const host = root.querySelector(".lab-plot");
  let view, disposed = false;
  import("./etudim-cards.js").then(({ mount }) => {
    if (!disposed) view = mount(host, model);
  }).catch(() => {
    if (!disposed) host.textContent = pt ? "Visualização indisponível. Use os controles abaixo." : "Plot unavailable. Use the controls below.";
  });
  return {
    update() { view?.update(); },
    destroy() { disposed = true; view?.destroy(); },
  };
}

const transformations = [
  ["Rotate 90° counterclockwise", "Gire 90° no sentido anti-horário", [0, 1, -1, 0]],
  ["Shear horizontally", "Aplique um cisalhamento horizontal", [1, 0, 1, 1]],
  ["Reflect across y = x", "Reflita em relação a y = x", [0, 1, 1, 0]],
  ["Scale and shear", "Aplique escala e cisalhamento", [2, 0, -1, 1]],
];
function matrixTransform(root, index, pt) {
  const task = transformations[index], target = task[2];
  const vectors = [[1, 0], [0, 1]];
  const hats = [String.raw`\hat{\imath}`, String.raw`\hat{\jmath}`].map(tex => katex.renderToString(tex));
  const display = new Intl.NumberFormat(pt ? "pt-BR" : "en", { maximumFractionDigits: 2 });
  const fmt = n => display.format(Math.abs(n) < .005 ? 0 : n).replace("-", "−");
  root.innerHTML = `
    <div class="lab-task"><strong>${task[pt ? 1 : 0]}</strong>
      <span class="matrix-target"><i>A</i> = <span>${[0,2,1,3].map(i => `<b>${fmt(target[i])}</b>`).join("")}</span></span>
    </div>
    <div class="lab-plot" role="img" aria-label="${pt ? "Plano cartesiano" : "Coordinate plane"}"></div>
    <div class="lab-data">
      ${hats.map((v,i) => `<button type="button" data-basis="${i}" style="--vector:var(--${i ? "plot-gold" : "brand"})">${v}<span></span></button>`).join("")}
      <output>det(<i>A</i>) = <span></span></output>
    </div>
    <p class="lab-help">${pt ? "Arraste as pontas" : "Drag the tips"}<span class="lab-keys">${pt ? " ou selecione um vetor e use as setas" : " or select a vector and use the arrow keys"}</span>.</p>`;
  const handles = [...root.querySelectorAll("[data-basis]")];
  const det = root.querySelector("output span");
  let selected = 0;
  function draw() {
    const [[a,b],[c,d]] = vectors;
    det.textContent = fmt(a*d - b*c);
    vectors.forEach(([x,y], i) => {
      handles[i].lastElementChild.textContent = `(${fmt(x)}, ${fmt(y)})`;
      handles[i].setAttribute("aria-pressed", String(selected === i));
    });
  }
  function set(x, y, snap) {
    const bound = (n, max) => Math.min(max, Math.max(-max, snap ? Math.round(n) : n));
    vectors[selected] = [bound(x, 3), bound(y, 2)];
    draw();
    plot.update();
  }
  const plot = mountPlot(root, pt, {
    vectors, hats, set,
    select(i) { selected = i; handles[i].focus({ preventScroll: true }); },
    get selected() { return selected; },
    snap() { set(...vectors[selected], true); },
  });
  handles.forEach((btn,i) => {
    btn.onclick = () => { selected = i; draw(); };
    btn.onkeydown = e => {
      const delta = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,1], ArrowDown:[0,-1] }[e.key];
      if (!delta) return;
      e.preventDefault();
      selected = i;
      set(vectors[i][0] + delta[0], vectors[i][1] + delta[1], true);
    };
  });
  draw();
  return { destroy: plot.destroy, grade() {
    set(...vectors[selected], true);
    handles.forEach(btn => btn.disabled = true);
    const matches = vectors.map(([x,y],i) => x === target[i*2] && y === target[i*2+1]);
    root.querySelector(".lab-help").textContent = matches.every(Boolean)
      ? (pt ? "Cada vetor corresponde a uma coluna da matriz." : "Each vector matches its column in the matrix.")
      : `${pt ? "Colunas da matriz" : "Target columns"} · î (${target[0]}, ${target[1]})   ĵ (${target[2]}, ${target[3]})`;
    return matches.filter(Boolean).length / 2;
  }};
}

const magnifications = [-1, -2, 2, -0.5, 3];
function opticsLens(root, index, pt) {
  const goal = magnifications[index], f = 10;
  const display = new Intl.NumberFormat(pt ? "pt-BR" : "en", { maximumFractionDigits: 2 });
  const fmt = n => display.format(n).replace("-", "−");
  const image = m => m > 0 ? "virtual" : "real";
  const label = pt ? "Distância do objeto" : "Object distance";
  root.innerHTML = `
    <div class="lab-task"><strong>${pt ? "Forme uma imagem" : "Form a"} ${image(goal)}${pt ? "" : " image"}</strong><b><i>m</i> = ${fmt(goal)}×</b></div>
    <div class="lab-plot bench" role="img" aria-label="${pt ? "Lente convergente" : "Converging lens"}"></div>
    <div class="lab-data"><span><i>f</i> = 10 cm</span><output><i>d</i><sub>i</sub> = <span data-distance></span></output><output><i>m</i> = <span data-zoom></span></output></div>
    <label class="lens-rail">${label}<input type="range" min="4" max="31" step="0.1" value="25" dir="rtl"><output></output></label>
    <p class="lab-help"></p>`;
  const slider = root.querySelector("input"), help = root.querySelector(".lab-help");
  const model = { f, limit: 33.5, slider, draw };
  const plot = mountPlot(root, pt, model);
  function draw() {
    const d = slider.valueAsNumber;
    const di = d === f ? Infinity : f * d / (d - f);
    const m = -di / d;
    Object.assign(model, { d, di, m });
    plot.update();
    root.querySelector(".lens-rail output").textContent = fmt(d) + " cm";
    root.querySelector("[data-distance]").textContent = isFinite(di) ? fmt(di) + " cm" : "∞";
    root.querySelector("[data-zoom]").textContent = isFinite(m) ? fmt(m) + "×" : "—";
    help.textContent = !isFinite(di) ? (pt ? "Raios paralelos · imagem no infinito" : "Parallel rays · image at infinity")
      : `${pt ? "Imagem " + image(m) : (m > 0 ? "Virtual" : "Real") + " image"} · ${Math.abs(di) > model.limit
        ? (pt ? "fora da escala" : "outside the bench")
        : (pt ? "Arraste a seta ou ajuste a distância." : "Drag the arrow or adjust the distance.")}`;
  }
  slider.oninput = draw;
  draw();
  return { destroy: plot.destroy, grade() {
    slider.disabled = true;
    const correct = Math.abs(model.m - goal) <= .05;
    help.textContent = (correct ? "1/f = 1/dₒ + 1/dᵢ" : (pt ? "Distância ideal" : "Target distance")) +
      ` · dₒ = ${fmt(f*(1 - 1/goal))} cm`;
    return Number(correct);
  }};
}

// Include が so a drop after the final mora can be heard and graded.
const accents = [
  ["箸", "はし", "Chopsticks", "Hashis", "100"],
  ["橋", "はし", "Bridge", "Ponte", "010"],
  ["雨", "あめ", "Rain", "Chuva", "100"],
  ["飴", "あめ", "Candy", "Bala", "011"],
  ["日本語", "にほんご", "Japanese", "Japonês", "01111"],
  ["心", "こころ", "Heart", "Coração", "0100", "0110"],
];
function pitchContour(root, index, pt) {
  const [kanji, kana, en, br, ...answers] = accents[index];
  const morae = [...kana, "が"];
  const notes = morae.map((_,i) => Number(i < 2));
  const pitch = high => high ? (pt ? "Agudo" : "High") : (pt ? "Grave" : "Low");
  root.innerHTML = `
    <div class="lab-task"><strong><span lang="ja">${kanji}</span> · ${pt ? br : en}</strong>
      <button class="lab-listen" type="button">${path("M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6m3-9q6 6 0 12")}${pt ? "Ouvir" : "Listen"}</button>
    </div>
    <div class="pitch-grid">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path stroke="var(--border-strong)" d="M0 25H100M0 75H100" vector-effect="non-scaling-stroke" stroke-dasharray="4 5"/>
        <path data-contour stroke="var(--brand)" stroke-width="3" vector-effect="non-scaling-stroke" fill="none"/>
      </svg>
      ${morae.map(m => `<button type="button"><span lang="ja">${m}</span><small></small></button>`).join("")}
    </div>
    <p class="lab-help">${pt ? "Alterne o tom de cada mora, incluindo a partícula が." : "Toggle each mora high or low, including the particle が."}</p>`;
  const buttons = [...root.querySelectorAll(".pitch-grid button")];
  const listen = root.querySelector(".lab-listen");
  const help = root.querySelector(".lab-help");
  function draw() {
    const width = 100 / notes.length;
    let curve = "";
    notes.forEach((n, i) => {
      const btn = buttons[i], x = width * (i + .5), y = n ? 25 : 75;
      const prev = notes[i-1] ? 25 : 75;
      curve += i ? `C${x-width/2} ${prev} ${x-width/2} ${y} ${x} ${y}` : `M${x} ${y}`;
      btn.setAttribute("aria-pressed", String(!!n));
      btn.setAttribute("aria-label", `${i+1} · ${morae[i]} · ${pitch(n)}`);
      btn.querySelector("small").textContent = pitch(n);
      btn.classList.toggle("downstep", !!n && notes[i+1] === 0);
    });
    root.querySelector("[data-contour]").setAttribute("d", curve);
  }
  let audio, voice;
  function stop() {
    voice?.stop();
    voice = null;
    buttons.forEach(btn => btn.classList.remove("sounding"));
  }
  listen.onclick = async () => {
    try {
      audio ??= new AudioContext();
      await audio.resume();
      if (!listen.isConnected) return;
      stop();
      const osc = voice = audio.createOscillator(), gain = audio.createGain();
      osc.setPeriodicWave(audio.createPeriodicWave(new Float32Array(5), new Float32Array([0,1,.38,.14,.06])));
      osc.connect(gain).connect(audio.destination);
      const t = audio.currentTime + .02, beat = .32;
      notes.forEach((n,i) => {
        const at = t + beat*i;
        osc.frequency.setValueAtTime(notes[Math.max(0,i-1)] ? 246 : 174, at);
        osc.frequency.exponentialRampToValueAtTime(n ? 246 : 174, at+.06);
        gain.gain.setValueAtTime(.001, at);
        gain.gain.linearRampToValueAtTime(.18, at+.04);
        gain.gain.linearRampToValueAtTime(.13, at+.25);
        gain.gain.exponentialRampToValueAtTime(.001, at+beat-.005);
      });
      osc.start(t);
      osc.stop(t + notes.length * beat);
      const highlight = () => {
        if (voice !== osc) return;
        const current = Math.floor((audio.currentTime - t) / beat);
        buttons.forEach((btn,i) => btn.classList.toggle("sounding", i === current));
        if (current < notes.length) requestAnimationFrame(highlight);
      };
      highlight();
    } catch {
      help.textContent = pt ? "Áudio indisponível neste navegador." : "Audio is unavailable in this browser.";
    }
  };
  buttons.forEach((btn,i) => btn.onclick = () => {
    stop();
    notes[i] = 1 - notes[i];
    draw();
  });
  draw();
  return {
    grade() {
      buttons.forEach(btn => btn.disabled = true);
      const correct = answers.includes(notes.join(""));
      if (!correct) {
        stop();
        notes.splice(0, notes.length, ...Array.from(answers[0], Number));
        draw();
      }
      help.textContent = (pt ? "Resposta" : "Answer") + " · " + morae.map((m,i) => m + " " + pitch(notes[i])).join(" · ");
      return Number(correct);
    },
    destroy() { stop(); audio?.close(); },
  };
}

export const exercises = {
  "matrix-transform": { count: transformations.length, mount: matrixTransform },
  "optics-lens": { count: magnifications.length, mount: opticsLens },
  "pitch-contour": { count: accents.length, mount: pitchContour },
};
