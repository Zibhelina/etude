const svg = (body, box = "0 0 24 24") =>
  `<svg viewBox="${box}" aria-hidden="true" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const path = (d) => svg(`<path d="${d}"/>`);

export function initWorkspace(root, pt, drill, themes) {
  if (!root) return;
  const t = (en, br) => (pt ? br : en);
  const base = document.documentElement.dataset.siteRoot ?? "";
  const preview = root.querySelector(".ws-window");
  const preset = root.querySelector("[data-preset]");
  const sidebar = root.querySelector("[data-sidebar]");
  const ai = root.querySelector("[data-ai-switch]");
  const panels = root.querySelectorAll("[data-panel]");
  const modes = [...root.querySelectorAll("[data-mode]")];

  // Real Etude v3.8+ sidebar routes (matching desktop Home / Library / Notebook / Agents / Agenda)
  const tools = [
    [t("Home", "Início"), "M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4v-9.5Z", "study"],
    [t("Library", "Biblioteca"), "M5 5v14m4-14v14m4-14 3.5 14m3-14v14", "study", "42"],
    [t("Notebook", "Caderno"), "M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h6m-6 4h4", "study"],
    [t("Agents", "Agentes"), "M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4m2-8 2 2m-4-2h4v4", "study"],
    [t("Browse", "Explorar"), "M4 7h11M4 12h7M4 17h5m11-2a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Zm-.5 3 2 2", "study"],
    [t("Stats", "Estatísticas"), "M5 20V11m5 9V5m5 15v-7m5 7V8", "study"],
    [t("Agenda", "Agenda"), "M4 6h16v14H4V6Zm4-3v4m8-4v4M4 11h16", "study"],
    [t("Archive", "Arquivo"), "M3 5h18v4H3V5Zm2 4v11h14V9m-9 4h4", "study"],
    [t("Card types", "Tipos de card"), "M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z", "make"],
    ["Market", "M4 9h16l-1.5-5h-13L4 9Zm2 0v11h12V9m-8 11v-6h4v6", "make"],
  ];

  const presets = [
    [t("Simple Flashcards", "Flashcards simples"), [0, 1, 4, 5, 9], "simple"],
    [t("Note-Taking", "Anotações"), [0, 2, 7], "notes"],
    [t("Calendar", "Agenda"), [0, 6, 2], "calendar"],
    [t("AI Agents", "Agentes de IA"), [0, 3, 2], "agents"],
    [t("Full Study", "Estudo completo"), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "full"],
  ];

  const upNext = [
    { code: "CB", name: t("Cell biology", "Biologia celular"), rev: 64, lrn: 12, nw: 14, due: 18 },
    { code: "FV", name: t("French vocabulary", "Vocabulário francês"), rev: 46, lrn: 10, nw: 12, due: 12 },
    { code: "MH", name: t("Modern history", "História moderna"), rev: 34, lrn: 0, nw: 16, due: 8 },
    { code: "OC", name: t("Organic chemistry", "Química orgânica"), rev: 18, lrn: 6, nw: 0, due: 4 },
  ];

  const files = [
    [
      t("Intervals.md", "Intervalos.md"),
      "# " +
        t("Intervals", "Intervalos") +
        "\n\n" +
        t("Count the semitones between two notes.", "Conte os semitons entre duas notas.") +
        "\n\n- C → E   ·  4\n- E → G   ·  3\n- C → G   ·  7",
    ],
    [
      "Piano.etude",
      t(
        "Piano · Notebook\n\nTriads\nC major   C  E  G\nC minor   C  E♭ G",
        "Piano · Caderno\n\nTríades\nDó maior   C  E   G\nDó menor   C  E♭  G"
      ),
    ],
    ["schedule.js", drill.slice(Math.max(0, drill.indexOf("const prev")))],
    [
      "etude.db",
      t(
        "SQLite · Decks, cards, and FSRS review log\n100% local on your machine · zero lock-in",
        "SQLite · Baralhos, cards e histórico FSRS\n100% local na sua máquina · sem amarras"
      ),
    ],
  ];

  let mode = "simple", file = 0;
  preset.innerHTML = presets.map(([label]) => `<option>${label}</option>`).join("");
  preview.innerHTML = `<div class="ws-desk">
    <aside class="ws-side">
      <div class="ws-brand">
        <span class="ws-wordmark"><img src="${base}favicon.svg" alt="">etude</span>
        <span class="ws-collapse" aria-hidden="true">${path("M4 5h16v14H4V5Zm5 0v14")}</span>
      </div>
      <div class="ws-nav"></div>
      <div class="ws-side-foot">
        <span class="ws-avatar" aria-hidden="true">${path("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-6 8a6 6 0 0 1 12 0")}</span>
        <span class="ws-acct"><b>${t("Local mode", "Modo local")}</b><small>${t("Sync is off", "Sync desligado")}</small></span>
      </div>
    </aside>
    <div class="ws-main">
      <div class="ws-tabs">
        <span class="ws-tab-pill"><span class="ws-tab-ico"></span><span class="ws-tab-name"></span><i aria-hidden="true">×</i></span>
        <span class="ws-tab-add" aria-hidden="true">+</span>
      </div>
      <div class="ws-sheet"></div>
    </div>
  </div>`;

  const sideNav = preview.querySelector(".ws-nav"),
    tabIco = preview.querySelector(".ws-tab-ico"),
    tabName = preview.querySelector(".ws-tab-name"),
    sheet = preview.querySelector(".ws-sheet");
  const swatches = root.querySelector(".ws-swatches");
  swatches.innerHTML =
    themes
      .map(
        ([name, bg, , , accent], i) =>
          `<button type="button" data-theme-index="${i}" style="--paint:${bg};--chip:${accent}" title="${name}" aria-label="${name}"></button>`
      )
      .join("") + "<small></small>";

  function paint(i) {
    const [name, bg, ink, rail, accent, card, muted, line, hover, stateNew, stateLearn, stateReview, onAccent] = themes[i];
    const vars = {
      bg,
      ink,
      rail,
      accent,
      "on-accent": onAccent || "#0c1112",
      card: card || bg,
      muted: muted || ink,
      line: line || "color-mix(in srgb, currentColor 12%, transparent)",
      hover: hover || "color-mix(in srgb, currentColor 8%, transparent)",
      new: stateNew || "#6da8e8",
      learn: stateLearn || "#e07b6e",
      review: stateReview || "#6bc28c",
    };
    for (const [key, value] of Object.entries(vars)) preview.style.setProperty("--ws-" + key, value);
    swatches.querySelectorAll("button").forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    swatches.querySelector("small").textContent = name;
  }

  function renderTicks() {
    return Array.from({ length: 18 }, (_, i) => `<i class="${i < 7 ? "on" : ""}"></i>`).join("");
  }

  function renderHome(kind) {
    const showFull = kind === "full";
    const rows = showFull ? upNext.slice(0, 3) : upNext;
    const playIco = `<svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M5 3.5 12.5 8 5 12.5V3.5Z"/></svg>`;
    const upNextHtml = `<div class="ws-sec">
      <div class="ws-sec-head"><b>${t("Up next", "A seguir")}</b><span>${t("Library", "Biblioteca")} ›</span></div>
      <div class="ws-deck-list">
        ${rows
          .map(
            (r) => `<div class="ws-deck-row">
              <span class="ws-mono-badge">${r.code}</span>
              <span class="ws-deck-title">${r.name}</span>
              <span class="ws-bar" aria-hidden="true">
                ${r.rev ? `<i class="b-rev" style="width:${r.rev}%"></i>` : ""}
                ${r.lrn ? `<i class="b-lrn" style="width:${r.lrn}%"></i>` : ""}
                ${r.nw ? `<i class="b-new" style="width:${r.nw}%"></i>` : ""}
              </span>
              <span class="ws-due-num">${r.due}</span>
            </div>`
          )
          .join("")}
      </div>
    </div>`;

    const agendaCol = `<div class="ws-sec">
      <div class="ws-sec-head"><b>${t("Next 7 days", "Próximos 7 dias")}</b><span>${t("Agenda", "Agenda")} ›</span></div>
      <div class="ws-timeline">
        <div class="ws-tl-row">
          <span class="ws-date-pill is-today"><small>${t("Fri", "Sex")}</small><b>11</b></span>
          <div class="ws-tl-body"><b>${t("Chemistry lab", "Lab de química")}</b><small>${t("Today · 16:30", "Hoje · 16:30")}</small></div>
        </div>
        <div class="ws-tl-row">
          <span class="ws-date-pill"><small>${t("Sun", "Dom")}</small><b>13</b></span>
          <div class="ws-tl-body"><b>${t("Cell biology midterm", "Prova de biologia")}</b><span class="ws-ready"><i style="width:62%"></i><small>${t("6 unseen", "6 novos")}</small></span></div>
        </div>
      </div>
    </div>`;

    const notesStrip = `<div class="ws-sec">
      <div class="ws-sec-head"><b>${t("Notes", "Notas")}</b><span>${t("Notebook", "Caderno")} ›</span></div>
      <div class="ws-notes-cards">
        <div class="ws-note-card">
          <b>${t("French verb patterns", "Verbos em francês")}</b>
          <p>${t("For regular -er verbs, drop the ending and add -e, -es…", "Em verbos -er, troque o final por -e, -es…")}</p>
        </div>
        <div class="ws-note-card is-canvas">
          <div class="ws-mini-canvas" aria-hidden="true">
            <svg viewBox="0 0 120 48" fill="none" stroke="currentColor" stroke-width="1.2">
              <rect x="8" y="14" width="28" height="16" rx="4" stroke="var(--ws-new)" fill="color-mix(in srgb,var(--ws-new) 16%,transparent)"/>
              <rect x="48" y="6" width="30" height="14" rx="4" opacity=".65"/>
              <circle cx="63" cy="34" r="7" stroke="var(--ws-learn)" fill="color-mix(in srgb,var(--ws-learn) 18%,transparent)"/>
              <path d="M36 22h12m30-9 18 9-18 12" opacity=".55"/>
              <path d="M98 15 108 22 98 29 88 22Z" opacity=".65"/>
            </svg>
          </div>
          <b>${t("The carbon cycle", "Ciclo do carbono")}</b>
        </div>
      </div>
    </div>`;

    return `<div class="ws-home-top">
      <span class="ws-today-label">${t("Friday, Dec 11", "Sexta, 11 dez")}</span>
      <div class="ws-quick-acts">
        <span>${t("Note", "Nota")} <kbd>N</kbd></span>
        <span>${t("Card", "Card")} <kbd>C</kbd></span>
        <span>${t("Ask", "Ask")} <kbd>⌘J</kbd></span>
      </div>
    </div>
    <div class="ws-hero-row">
      <div>
        <div class="ws-big-due"><b>42 ${t("cards", "cards")}</b><small>≈ 8 min</small></div>
        <div class="ws-counts">
          <span><i class="d-rev"></i><b>31</b> ${t("to review", "revisão")}</span>
          <span><i class="d-lrn"></i><b>4</b> ${t("learning", "aprend.")}</span>
          <span><i class="d-new"></i><b>7</b> ${t("new", "novos")}</span>
        </div>
      </div>
      <div class="ws-cta-col">
        <span class="ws-continue-btn">${playIco}${t("Continue session", "Continuar sessão")}<kbd>R</kbd></span>
        <div class="ws-progress-row"><span class="ws-ticks" aria-hidden="true">${renderTicks()}</span><small>18 ${t("today", "hoje")}</small></div>
      </div>
    </div>
    <div class="ws-home-grid${showFull ? " is-full" : ""}">
      ${upNextHtml}
      ${showFull ? agendaCol : ""}
    </div>
    ${showFull ? notesStrip : ""}`;
  }

  function renderNotesView() {
    return `<div class="ws-home-top">
      <span class="ws-today-label">${t("Notebook / Music theory", "Caderno / Teoria musical")}</span>
      <div class="ws-quick-acts"><span>${t("Markdown + Canvas", "Markdown + Canvas")}</span></div>
    </div>
    <div class="ws-page-title">
      <h3>${t("Intervals & triads", "Intervalos e tríades")}</h3>
      <p>${t("Count the semitones between notes, or sketch harmonic progressions on an infinite canvas.", "Conte os semitons entre notas ou desenhe progressões em um canvas infinito.")}</p>
    </div>
    <div class="ws-notes-cards is-two">
      <div class="ws-note-card">
        <b>${t("Major & minor thirds", "Terças maiores e menores")}</b>
        <div class="ws-mini-rows">
          <div><span>C → E</span><code>4 st</code></div>
          <div><span>E → G</span><code>3 st</code></div>
          <div><span>C → G</span><code>7 st</code></div>
        </div>
      </div>
      <div class="ws-note-card is-canvas">
        <div class="ws-mini-canvas" aria-hidden="true">
          <svg viewBox="0 0 120 48" fill="none" stroke="currentColor" stroke-width="1.2">
            <rect x="8" y="14" width="28" height="16" rx="4" stroke="var(--ws-new)" fill="color-mix(in srgb,var(--ws-new) 16%,transparent)"/>
            <rect x="48" y="6" width="30" height="14" rx="4" opacity=".65"/>
            <circle cx="63" cy="34" r="7" stroke="var(--ws-learn)" fill="color-mix(in srgb,var(--ws-learn) 18%,transparent)"/>
            <path d="M36 22h12m30-9 18 9-18 12" opacity=".55"/>
            <path d="M98 15 108 22 98 29 88 22Z" opacity=".65"/>
          </svg>
        </div>
        <b>${t("Chord map · Canvas", "Mapa de acordes · Canvas")}</b>
      </div>
    </div>`;
  }

  function renderCalendarView() {
    const events = [
      [t("Fri", "Sex"), "11", t("Chemistry lab", "Lab de química"), t("Today · 16:30 · Classes", "Hoje · 16:30 · Aulas"), true, null],
      [t("Sun", "Dom"), "13", t("Cell biology midterm", "Prova de biologia"), t("6 unseen cards", "6 cards não vistos"), false, 68],
      [t("Tue", "Ter"), "15", t("Outline history essay", "Roteiro do ensaio"), t("Board · Coursework", "Quadro · Curso"), false, null],
    ];
    return `<div class="ws-home-top">
      <span class="ws-today-label">${t("Agenda · Next 7 days", "Agenda · Próximos 7 dias")}</span>
      <div class="ws-quick-acts"><span>${t("Exam mode active", "Modo prova ativo")}</span></div>
    </div>
    <div class="ws-timeline is-expanded">
      ${events
        .map(
          ([dow, day, title, sub, isToday, readiness]) => `<div class="ws-tl-row">
            <span class="ws-date-pill${isToday ? " is-today" : ""}"><small>${dow}</small><b>${day}</b></span>
            <div class="ws-tl-body">
              <b>${title}</b>
              ${
                readiness
                  ? `<span class="ws-ready"><i style="width:${readiness}%"></i><small>${sub}</small></span>`
                  : `<small>${sub}</small>`
              }
            </div>
            ${readiness ? `<span class="ws-pill-btn">${t("Practice", "Praticar")} ↗</span>` : ""}
          </div>`
        )
        .join("")}
    </div>`;
  }

  function renderAskView() {
    return `<div class="ws-home-top">
      <span class="ws-today-label">${t("Ask Etude", "Perguntar ao Etude")}</span>
      <span class="ws-status-dot${ai.checked ? " on" : ""}">${ai.checked ? t("AI on", "IA ativa") : t("Off by default", "Desligada por padrão")}</span>
    </div>
    ${
      ai.checked
        ? `<div class="ws-ask-live">
            <div class="ws-composer">
              <span>${t("Ask about notes or decks…", "Pergunte sobre notas ou baralhos…")}</span>
              <kbd>Ctrl+J</kbd>
              <i class="ws-send" aria-hidden="true">↑</i>
            </div>
            <div class="ws-ask-chips">
              <span>${t("Make cards", "Criar cards")}</span>
              <span>${t("Quiz me", "Me testar")}</span>
              <span>${t("Visualize", "Visualizar")}</span>
            </div>
            <div class="ws-continue-chat">
              <small>${t("Continue conversation · Edited 3h ago", "Continuar conversa · Editada há 3h")}</small>
              <b>${t("How does active transport differ from facilitated diffusion?", "Qual a diferença entre transporte ativo e difusão facilitada?")}</b>
            </div>
          </div>`
        : `<div class="ws-empty-ai">
            ${path(tools[3][1])}
            <p>${t(
              "AI stays off until you enable it. All decks, notes, and offline cards run without an account.",
              "A IA fica desligada até você ativar. Seus baralhos, notas e cards offline funcionam sem conta."
            )}</p>
          </div>`
    }`;
  }

  function render() {
    const tree = mode === "files";
    const [, presetRoutes, presetKind] = presets[preset.selectedIndex];
    const routes = mode === "ai" ? [0, 3, 2, 1] : presetRoutes;
    const activeRoute = mode === "ai" ? 3 : presetKind === "notes" ? 2 : presetKind === "calendar" ? 6 : presetKind === "agents" ? 3 : 0;

    preview.classList.toggle("compact", !tree && !sidebar.checked);
    preview.classList.toggle("tree", tree);

    if (tree) {
      tabIco.innerHTML = path(tools[2][1]);
      tabName.textContent = files[file][0];
      sideNav.innerHTML = `<div class="ws-nav-lbl">${t("LOCAL VAULT", "PASTA LOCAL")}</div>` +
        files
          .map(([name], i) => `<button type="button" data-file="${i}" aria-pressed="${file === i}">${path(tools[2][1])}${name}</button>`)
          .join("");
      sheet.innerHTML = `<div class="ws-file-head"><code>~/Study/Piano/${files[file][0]}</code><span>AGPL-3.0</span></div><pre></pre>`;
      sheet.querySelector("pre").textContent = files[file][1];
    } else {
      tabIco.innerHTML = path(tools[activeRoute][1]);
      tabName.textContent = tools[activeRoute][0];
      const studyItems = routes.filter((idx) => tools[idx][2] === "study");
      const makeItems = routes.filter((idx) => tools[idx][2] === "make");
      const itemHtml = (idx) => {
        const [label, iconPath, , badge] = tools[idx];
        return `<span class="${idx === activeRoute ? "is-active" : ""}">${path(iconPath)}<em>${label}</em>${
          badge ? `<b class="ws-nav-badge">${badge}</b>` : ""
        }</span>`;
      };
      sideNav.innerHTML =
        `<div class="ws-nav-lbl">${t("STUDY", "ESTUDO")}</div>` +
        studyItems.map(itemHtml).join("") +
        (makeItems.length ? `<div class="ws-nav-lbl">${t("MAKE", "CRIAR")}</div>` + makeItems.map(itemHtml).join("") : "");

      if (mode === "ai" || presetKind === "agents") sheet.innerHTML = renderAskView();
      else if (presetKind === "notes") sheet.innerHTML = renderNotesView();
      else if (presetKind === "calendar") sheet.innerHTML = renderCalendarView();
      else sheet.innerHTML = renderHome(presetKind);
    }

    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      sheet.animate(
        [
          { opacity: 0.35, transform: "translateY(5px)" },
          { opacity: 1, transform: "none" },
        ],
        220
      );
    }
  }

  modes.forEach((btn) =>
    btn.addEventListener("click", () => {
      mode = btn.dataset.mode;
      modes.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      panels.forEach((el) => (el.hidden = el.dataset.panel !== mode));
      if (mode === "simple") sidebar.checked = true;
      render();
    })
  );
  swatches.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (button) paint(+button.dataset.themeIndex);
  });
  sideNav.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    file = +button.dataset.file;
    render();
    sideNav.querySelector(`[data-file="${file}"]`)?.focus({ preventScroll: true });
  });
  for (const input of [preset, sidebar, ai]) input.addEventListener("change", render);
  paint(document.documentElement.dataset.theme === "dark" ? 0 : 1);
  render();
}

export function drawSpecimens(root, pt, tex) {
  if (!root) return;
  const renderTex = typeof tex === "function" ? tex : (s) => s;
  const art = {
    math: `<g transform="translate(86 86)"><path opacity=".62" d="M-76 0H76m-76-74V74"/><circle r="60"/>
      <path stroke-dasharray="3 4" opacity=".82" d="M0-51.96H30V0"/><path d="M0 0L30-51.96M23 0A23 23 0 0 0 11.5-19.92" stroke-width="2"/>
      <circle cx="30" cy="-51.96" r="4.8" fill="currentColor"/></g>`,
    music: `<g transform="translate(25 40)">
      ${Array.from(
        { length: 7 },
        (_, i) =>
          `<rect x="${i * 30}" width="28" height="88" rx="4" fill="white" fill-opacity="${[0, 2, 4].includes(i) ? 0.96 : 0.25}"/>`
      ).join("")}
      ${[1, 2, 4, 5, 6].map((i) => `<rect x="${30 * i - 10}" width="18" height="49" rx="3" fill="#2a1c19" stroke="none"/>`).join("")}
      ${["C", "E", "G"].map((n, i) => `<text x="${i * 60 + 9}" y="76" style="fill:#402110">${n}</text>`).join("")}</g>`,
    maps: `<g transform="translate(82 10)"><rect width="96" height="96" rx="8" fill="#102a26" fill-opacity=".62"/><text x="10" y="22">26</text><text x="48" y="65" text-anchor="middle" style="font:500 42px Inter">Fe</text><text x="48" y="85" text-anchor="middle">55.845</text></g>`,
    code: `<g transform="translate(14 29)"><rect width="232" height="112" rx="10" fill="#0c151c" fill-opacity=".76" stroke-opacity=".4"/>
      ${[
        ["IV", 4],
        ["LVIII", 58],
        ["MCMXCIV", 1994],
      ]
        .map(
          ([s, n], i) =>
            `<text x="13" y="${31 + i * 30}">romanToInt("${s}")</text><text x="218" y="${
              31 + i * 30
            }" text-anchor="end" style="fill:#98efc2">${n} ✓</text>`
        )
        .join("")}</g>`,
    languages: `<g transform="translate(66 17)"><path stroke-dasharray="3 4" opacity=".7" d="M0 0h128v128H0zM64 0v128M0 64h128"/>
      <path stroke-width="6" d="M61 14Q65 17 64 26V109Q64 119 48 105 M15 52L48 46Q37 85 12 98 M104 27Q94 44 75 53 M65 35Q82 83 117 98"/>
      <text x="43" y="18">1</text><text x="6" y="42">2</text><text x="108" y="23">3</text><text x="97" y="69">4</text></g>`,
    chess: `<g transform="translate(27 17)">${Array.from(
      { length: 16 },
      (_, i) =>
        `<rect x="${(i % 4) * 33}" y="${Math.floor(i / 4) * 33}" width="33" height="33" stroke="none" fill="white" fill-opacity="${
          (i + Math.floor(i / 4)) % 2 ? 0.46 : 0.12
        }"/>`
    ).join("")}
      <path d="M82 116V49H50m9-7-9 7 9 7" stroke="#ffdf86" stroke-width="3"/>
      <g fill="#151820" stroke="#f8f1dc" stroke-width="1.2">
        <path transform="translate(115.5 16.5)" d="M0-14v8m-3-5h6M0-6C-10-14-16-4-8 4L-9 11H9L8 4C16-4 10-14 0-6ZM-8 5Q0 2 8 5M0-6V1"/>
        <path transform="translate(82.5 16.5)" d="M-10 11h20V7l-3-3v-8l3-3v-5H6v3H2v-3h-4v3h-4v-3h-4v5l3 3v8l-3 3ZM-7-4H7M-8 6H8"/>
        ${[82.5, 115.5]
          .map((x) => `<path transform="translate(${x} 49.5)" d="M-10 10H10Q10 4 5 1Q8-3 4-6C7-14-7-14-4-6Q-8-3-5 1Q-10 4-10 10Z"/>`)
          .join("")}
        <path transform="translate(82.5 115.5)" fill="#fffdf3" stroke="#252125" d="M-10 11H11Q14-10-2-11L-6-14V-8L-13 1L-10 5L-1 0Q0 4-9 8ZM-5-5l-1 1M-9 8H10"/>
      </g>
      <text x="150" y="65" style="font-size:24px">${pt ? "C" : "N"}f7#</text><text x="153" y="90">g5 → f7</text></g>`,
  };
  const formulas = {
    math: `<span class="spec-tex spec-tex-coord">${renderTex("\\left(\\tfrac{1}{2},\\,\\tfrac{\\sqrt{3}}{2}\\right)")}</span><span class="spec-tex spec-tex-deg">${renderTex("60^\\circ")}</span>`,
    maps: `<span class="spec-tex spec-tex-chem">${renderTex("4\\,\\mathrm{Fe} + 3\\,\\mathrm{O}_2 \\to 2\\,\\mathrm{Fe}_2\\mathrm{O}_3")}</span>`,
  };
  for (const button of root.querySelectorAll("[data-try-subject]")) {
    const key = button.dataset.trySubject;
    button.querySelector(".specimen").innerHTML = `<div class="specimen-stage">${svg(art[key], "0 0 260 166")}${formulas[key] ?? ""}</div>`;
  }
}
