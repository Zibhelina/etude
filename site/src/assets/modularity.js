// Etude Open Architecture & Modularity interactive diagram (#architecture, [data-architecture])
// Crisp Notion-inspired 3-zone flow with live SVG dotted conduits, subtle animated signal dots,
// bidirectional hover/click inspection, full EN + PT-BR copy, and reduced-motion respect.

const SVG_NS = "http://www.w3.org/2000/svg";

const ICONS = {
  harnesses: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="3"/><path d="m8 10 2.5 2L8 14"/><path d="M13 14h3.5"/><path d="M8 21h8"/><path d="M12 18v3"/></svg>`,
  files: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2-2h4.2l2 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/><path d="M8.5 13h7"/><path d="M8.5 16h4.5"/></svg>`,
  cards: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m9.5 10-2 2 2 2"/><path d="m14.5 10 2 2-2 2"/><path d="m12.8 9.2-1.6 5.6"/></svg>`,
  scheduling: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19h18"/><path d="M4.5 16c2.2-6.5 5.4-10 8.8-10 2.4 0 3.7 1.8 6.2 6.8"/><circle cx="13.3" cy="6" r="1.7" fill="currentColor" stroke="none"/></svg>`,
  market: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="M4 7.5 12 12l8-4.5"/><path d="M12 12v9"/></svg>`,
  notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8.5L19 8v12.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z"/><path d="M14 3.5V8h4.5"/><path d="M8.5 12.5h7"/><path d="M8.5 16h5"/></svg>`,
  webcards: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17"/><circle cx="6.8" cy="7" r="0.8" fill="currentColor" stroke="none"/><circle cx="9.6" cy="7" r="0.8" fill="currentColor" stroke="none"/><path d="M8 14h8"/></svg>`,
  memory: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
  agents: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="2.2"/><circle cx="18" cy="6.5" r="2.2"/><circle cx="18" cy="17.5" r="2.2"/><path d="M8 11.1 15.9 7.4"/><path d="M8 12.9l7.9 3.7"/></svg>`,
  check: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.2 3 3 6-6.2"/></svg>`,
};

function getCopy(PT) {
  if (PT) {
    return {
      heading: "Arquitetura aberta. Feito para estender.",
      ariaDiagram: "Diagrama interativo da arquitetura modular do Etude",
      pillars: [
        {
          title: "Qualquer agente de IA conectado",
          body: "Conecte Claude Code, Codex, Gemini CLI, Hermes ou modelos locais via MCP e ACP, sem aprisionamento.",
        },
        {
          title: "Arquivos locais e cards em HTML",
          body: "Suas notas ficam em Markdown e PDFs reais no disco; os flashcards rodam em HTML/JS isolado, quase sem limites.",
        },
        {
          title: "Agendamento e plugins modulares",
          body: "Ajuste o FSRS v5, sobreponha datas de prova ou crie fluxos de revisão e tipos de card sob medida.",
        },
      ],
      nodes: [
        {
          id: "harnesses",
          icon: "harnesses",
          tint: "var(--chart-1)",
          title: "Agentes de IA",
          sub: "MCP · ACP · Claude · Codex · Local",
          targets: ["agents"],
          route: "Agentes de IA → MCP / ACP",
          tag: "MCP · ACP",
          preview: "claude · codex · gemini · hermes → ferramentas MCP/ACP",
        },
        {
          id: "files",
          icon: "files",
          tint: "var(--chart-3)",
          title: "Arquivos locais",
          sub: "Markdown · PDFs · Canvas · SQLite",
          targets: ["notes"],
          route: "Arquivos locais → Disco + SQLite",
          tag: "DISCO LOCAL",
          preview: "~/vault/*.md + *.pdf + canvas → disco local e SQLite",
        },
        {
          id: "cards",
          icon: "cards",
          tint: "var(--chart-4)",
          title: "Cards em HTML / JS",
          sub: "28+ nativos · crie qualquer card web",
          targets: ["cards"],
          route: "Cards HTML/JS → Sandbox Web",
          tag: "CARDS WEB",
          preview: "card.html + grade.js → runtime web isolado em sandbox",
        },
        {
          id: "scheduling",
          icon: "scheduling",
          tint: "var(--success)",
          title: "Agendamento FSRS",
          sub: "FSRS v5 · Datas de prova · Hooks",
          targets: ["memory"],
          route: "Agendamento → Camada de Memória",
          tag: "FSRS v5",
          preview: "fsrs5(w, S, D) + exam_deadline(14d) → hooks próprios",
        },
        {
          id: "market",
          icon: "market",
          tint: "var(--chart-2)",
          title: "Market e pacotes Anki",
          sub: "Importar .apkg · Temas · Plugins",
          targets: ["cards", "notes"],
          route: "Market e .apkg → Cards + Notas",
          tag: "ECOSSISTEMA",
          preview: "import(\"deck.apkg\") + theme.json + plugin.js",
        },
      ],
      footnote: "Open source AGPL-3.0 · Offline-first · Sem aprisionamento",
      osTitle: "Seu Workspace Etude",
      osDefaultRoute: "Local-first · SQLite + Disco",
      defaultTag: "ARQUITETURA",
      defaultPreview: "Passe o mouse ou clique em uma camada para inspecionar",
      modules: [
        {
          id: "notes",
          icon: "notes",
          tint: "var(--chart-3)",
          title: "Notas e arquivos reais",
          desc: "Markdown, canvases e PDFs reais gravados localmente no seu disco.",
          code: "notes.md · canvas · slides.pdf",
          bars: [58, 30, 18],
          sources: ["files", "market"],
          route: "Notas e arquivos → Disco local",
          tag: "DISCO LOCAL",
          preview: "~/vault/*.md + *.pdf + canvas → edição em qualquer editor",
        },
        {
          id: "cards",
          icon: "webcards",
          tint: "var(--chart-4)",
          title: "Cards web sem limites",
          desc: "HTML, CSS e JS isolados: pianos, tabuleiros, mapas, código e simulações.",
          code: "card.html + grade.js → sandbox",
          bars: [66, 26, 22],
          sources: ["cards", "market"],
          route: "Cards web → Runtime isolado",
          tag: "CARDS WEB",
          preview: "card.html + grade.js → pianos, mapas, provas e código",
        },
        {
          id: "memory",
          icon: "memory",
          tint: "var(--success)",
          title: "Camada de memória adaptativa",
          desc: "Agendador FSRS v5 com compressão por data de prova e hooks próprios.",
          code: "fsrs5(w, S, D) · exam_cap(14d)",
          bars: [52, 36, 20],
          sources: ["scheduling"],
          route: "Memória adaptativa → FSRS v5",
          tag: "FSRS v5",
          preview: "fsrs5(w, S, D) + exam_deadline(14d) → revisão sob medida",
        },
        {
          id: "agents",
          icon: "agents",
          tint: "var(--chart-1)",
          title: "Agentes de IA conectados",
          desc: "Leem notas, ensinam, corrigem provas e geram minigames via MCP/ACP.",
          code: "mcp://etude/notes · acp://ask",
          bars: [62, 28, 24],
          sources: ["harnesses"],
          route: "Agentes de IA → MCP / ACP",
          tag: "MCP · ACP",
          preview: "claude · codex · gemini · hermes → ferramentas MCP/ACP",
        },
      ],
    };
  }

  return {
    heading: "Built modular. Ready for anything.",
    ariaDiagram: "Interactive diagram of Etude's modular open architecture",
    pillars: [
      {
        title: "Any AI harness, linked in",
        body: "Plug in Claude Code, Codex, Gemini CLI, Hermes, or local models over MCP & ACP without lock-in.",
      },
      {
        title: "Plain local files & open web cards",
        body: "Notes stay real Markdown and PDFs on disk; flashcards are sandboxed HTML/JS with almost zero limits.",
      },
      {
        title: "Composable scheduling & plugins",
        body: "Swap parameters on FSRS v5, layer exam deadlines, or script custom review flows and card types.",
      },
    ],
    nodes: [
      {
        id: "harnesses",
        icon: "harnesses",
        tint: "var(--chart-1)",
        title: "AI Harnesses",
        sub: "MCP · ACP · Claude · Codex · Local",
        targets: ["agents"],
        route: "AI Harnesses → MCP / ACP",
        tag: "MCP · ACP",
        preview: "claude · codex · gemini · hermes → MCP & ACP tools",
      },
      {
        id: "files",
        icon: "files",
        tint: "var(--chart-3)",
        title: "Local Vault Files",
        sub: "Markdown · PDFs · Canvas · SQLite",
        targets: ["notes"],
        route: "Local Vault Files → Disk + SQLite",
        tag: "LOCAL DISK",
        preview: "~/vault/*.md + *.pdf + canvas → local disk & SQLite",
      },
      {
        id: "cards",
        icon: "cards",
        tint: "var(--chart-4)",
        title: "HTML / JS Cards",
        sub: "28+ built-in · build any web card",
        targets: ["cards"],
        route: "HTML / JS Cards → Playable Sandbox",
        tag: "WEB CARDS",
        preview: "card.html + grade.js → sandboxed web card runtime",
      },
      {
        id: "scheduling",
        icon: "scheduling",
        tint: "var(--success)",
        title: "Custom Scheduling",
        sub: "FSRS v5 · Exam deadlines · Hooks",
        targets: ["memory"],
        route: "Custom Scheduling → Memory Layer",
        tag: "FSRS v5",
        preview: "fsrs5(w, S, D) + exam_deadline(14d) → custom hooks",
      },
      {
        id: "market",
        icon: "market",
        tint: "var(--chart-2)",
        title: "Market & Anki Packs",
        sub: ".apkg import · Themes · Plugins",
        targets: ["cards", "notes"],
        route: "Market & .apkg → Cards + Notes",
        tag: "ECOSYSTEM",
        preview: "import(\"deck.apkg\") + theme.json + plugin.js",
      },
    ],
    footnote: "Open-source AGPL-3.0 · Offline-first · Zero lock-in",
    osTitle: "Your Etude Workspace",
    osDefaultRoute: "Local-first · SQLite + Disk",
    defaultTag: "ARCHITECTURE",
    defaultPreview: "Hover or select any layer to trace its workspace link",
    modules: [
      {
        id: "notes",
        icon: "notes",
        tint: "var(--chart-3)",
        title: "Living Notes & Files",
        desc: "Real Markdown, canvases, and PDFs stored locally on disk.",
        code: "notes.md · canvas · slides.pdf",
        bars: [58, 30, 18],
        sources: ["files", "market"],
        route: "Living Notes → Local Disk",
        tag: "LOCAL DISK",
        preview: "~/vault/*.md + *.pdf + canvas → editable in any tool",
      },
      {
        id: "cards",
        icon: "webcards",
        tint: "var(--chart-4)",
        title: "Unrestricted Web Cards",
        desc: "Sandboxed HTML, CSS & JS: pianos, boards, maps, code, sims.",
        code: "card.html + grade.js → sandbox",
        bars: [66, 26, 22],
        sources: ["cards", "market"],
        route: "Web Cards → Sandboxed Runtime",
        tag: "WEB CARDS",
        preview: "card.html + grade.js → pianos, boards, maps & code",
      },
      {
        id: "memory",
        icon: "memory",
        tint: "var(--success)",
        title: "Adaptive Memory Layer",
        desc: "FSRS v5 scheduler with deadline compression and custom hooks.",
        code: "fsrs5(w, S, D) · exam_cap(14d)",
        bars: [52, 36, 20],
        sources: ["scheduling"],
        route: "Adaptive Memory → FSRS v5",
        tag: "FSRS v5",
        preview: "fsrs5(w, S, D) + exam_deadline(14d) → custom retention",
      },
      {
        id: "agents",
        icon: "agents",
        tint: "var(--chart-1)",
        title: "Connected AI Agents",
        desc: "Read, teach, grade proofs, and generate mini-games via MCP/ACP.",
        code: "mcp://etude/notes · acp://ask",
        bars: [62, 28, 24],
        sources: ["harnesses"],
        route: "Connected AI → MCP / ACP",
        tag: "MCP · ACP",
        preview: "claude · codex · gemini · hermes → MCP & ACP tools",
      },
    ],
  };
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function initArchitecture(root, PT = false) {
  if (!root) return;

  const copy = getCopy(Boolean(PT));
  const siteRoot = document.documentElement.dataset.siteRoot ?? "";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hubSrc = `${siteRoot}favicon.svg`;

  const nodeById = new Map(copy.nodes.map((n, idx) => [n.id, { ...n, idx }]));
  const modById = new Map(copy.modules.map((m, idx) => [m.id, { ...m, idx }]));

  root.innerHTML = `
    <div class="wrap">
      <div class="arch-head">
        <h2 class="sec-h2 arch-h2">${esc(copy.heading)}</h2>
        <div class="arch-pillars">
          ${copy.pillars
            .map(
              (p) => `
            <div class="arch-pillar">
              <h3>${esc(p.title)}</h3>
              <p>${esc(p.body)}</p>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="arch-stage" data-arch-stage role="region" aria-label="${esc(copy.ariaDiagram)}">
        <svg class="arch-wires" data-arch-wires aria-hidden="true"></svg>

        <div class="arch-inputs" role="group" aria-label="${PT ? "Camadas modulares" : "Modular layers"}">
          ${copy.nodes
            .map(
              (n) => `
            <button
              type="button"
              class="arch-node"
              data-arch-node="${esc(n.id)}"
              aria-pressed="false"
              style="--node-tint:${esc(n.tint)}"
            >
              <span class="arch-node-ic">${ICONS[n.icon]}</span>
              <span class="arch-node-copy">
                <span class="arch-node-title">${esc(n.title)}</span>
                <span class="arch-node-sub">${esc(n.sub)}</span>
              </span>
              <span class="arch-node-check" aria-hidden="true">${ICONS.check}</span>
            </button>`
            )
            .join("")}
        </div>

        <div class="arch-hub-col" aria-hidden="true">
          <svg class="arch-vbridge" viewBox="0 0 24 120" preserveAspectRatio="none">
            <line x1="12" y1="0" x2="12" y2="120" />
          </svg>
          <div class="arch-hub" data-arch-hub>
            <img class="arch-hub-mark" src="${esc(hubSrc)}" alt="" width="44" height="44" decoding="async">
          </div>
        </div>

        <div class="arch-os" data-arch-os>
          <div class="arch-os-head">
            <h3 class="arch-os-title">${esc(copy.osTitle)}</h3>
            <span class="arch-os-route" data-arch-route>${esc(copy.osDefaultRoute)}</span>
          </div>

          <div class="arch-os-grid" role="group" aria-label="${esc(copy.osTitle)}">
            ${copy.modules
              .map(
                (m) => `
              <button
                type="button"
                class="arch-mod"
                data-arch-mod="${esc(m.id)}"
                aria-pressed="false"
                style="--mod-tint:${esc(m.tint)}"
              >
                <div>
                  <div class="arch-mod-head">
                    <span class="arch-mod-ic">${ICONS[m.icon]}</span>
                    <span class="arch-mod-title">${esc(m.title)}</span>
                  </div>
                  <p class="arch-mod-desc">${esc(m.desc)}</p>
                </div>
                <div class="arch-mod-wire">
                  <span class="arch-mod-bars" aria-hidden="true">
                    <i style="width:${m.bars[0]}%"></i>
                    <i style="width:${m.bars[1]}%"></i>
                    <i style="width:${m.bars[2]}%"></i>
                  </span>
                  <span class="arch-mod-code">${esc(m.code)}</span>
                </div>
              </button>`
              )
              .join("")}
          </div>

          <div class="arch-preview" aria-live="polite">
            <span class="arch-preview-tag" data-arch-tag>${esc(copy.defaultTag)}</span>
            <span class="arch-preview-text" data-arch-preview>${esc(copy.defaultPreview)}</span>
          </div>
        </div>

        <div class="arch-footnote">
          <span class="arch-foot-badges" aria-hidden="true">
            <span class="arch-foot-badge">MD</span>
            <span class="arch-foot-badge">JS</span>
            <span class="arch-foot-badge">SQL</span>
            <span class="arch-foot-badge">MCP</span>
          </span>
          <span class="arch-foot-text">${esc(copy.footnote)}</span>
        </div>
      </div>
    </div>
  `;

  const stage = root.querySelector("[data-arch-stage]");
  const svg = root.querySelector("[data-arch-wires]");
  const hubEl = root.querySelector("[data-arch-hub]");
  const osEl = root.querySelector("[data-arch-os]");
  const routeEl = root.querySelector("[data-arch-route]");
  const tagEl = root.querySelector("[data-arch-tag]");
  const previewEl = root.querySelector("[data-arch-preview]");
  const nodeEls = [...root.querySelectorAll("[data-arch-node]")];
  const modEls = [...root.querySelectorAll("[data-arch-mod]")];

  // Port mapping: 4 evenly balanced outgoing ports on .arch-os left edge
  const OUT_FRACS = [0.17, 0.39, 0.61, 0.83];
  const MOD_ORDER = ["notes", "cards", "memory", "agents"];

  // Wire element references rebuilt on resize
  const wireRefs = {
    inBase: new Map(),
    inHi: new Map(),
    inPort: new Map(),
    inDot: new Map(),
    outBase: new Map(),
    outHi: new Map(),
    outPort: new Map(),
    outDot: new Map(),
  };

  let pinned = null; // { kind: 'node' | 'mod', id: string } | null
  let hovered = null; // { kind: 'node' | 'mod', id: string } | null

  function activeSelection() {
    return hovered ?? pinned;
  }

  function applyState() {
    const sel = activeSelection();
    const activeNodes = new Set();
    const activeMods = new Set();

    if (sel?.kind === "node") {
      const n = nodeById.get(sel.id);
      if (n) {
        activeNodes.add(n.id);
        n.targets.forEach((t) => activeMods.add(t));
        routeEl.textContent = n.route;
        tagEl.textContent = n.tag;
        previewEl.textContent = n.preview;
      }
    } else if (sel?.kind === "mod") {
      const m = modById.get(sel.id);
      if (m) {
        activeMods.add(m.id);
        m.sources.forEach((s) => activeNodes.add(s));
        routeEl.textContent = m.route;
        tagEl.textContent = m.tag;
        previewEl.textContent = m.preview;
      }
    } else {
      routeEl.textContent = copy.osDefaultRoute;
      tagEl.textContent = copy.defaultTag;
      previewEl.textContent = copy.defaultPreview;
    }

    const hasActive = activeNodes.size > 0 || activeMods.size > 0;
    stage.classList.toggle("has-active", hasActive);

    nodeEls.forEach((el) => {
      const id = el.dataset.archNode;
      el.classList.toggle("is-active", activeNodes.has(id));
      el.setAttribute("aria-pressed", String(pinned?.kind === "node" && pinned.id === id));
    });

    modEls.forEach((el) => {
      const id = el.dataset.archMod;
      el.classList.toggle("is-active", activeMods.has(id));
      el.setAttribute("aria-pressed", String(pinned?.kind === "mod" && pinned.id === id));
    });

    for (const [id, el] of wireRefs.inBase) el.classList.toggle("is-active", activeNodes.has(id));
    for (const [id, el] of wireRefs.inHi) el.classList.toggle("is-active", activeNodes.has(id));
    for (const [id, el] of wireRefs.inPort) el.classList.toggle("is-active", activeNodes.has(id));
    for (const [id, el] of wireRefs.inDot) el.classList.toggle("is-active", activeNodes.has(id));

    for (const [id, el] of wireRefs.outBase) el.classList.toggle("is-active", activeMods.has(id));
    for (const [id, el] of wireRefs.outHi) el.classList.toggle("is-active", activeMods.has(id));
    for (const [id, el] of wireRefs.outPort) el.classList.toggle("is-active", activeMods.has(id));
    for (const [id, el] of wireRefs.outDot) el.classList.toggle("is-active", activeMods.has(id));
  }

  function addMotionDot(parent, pathId, color, durSec, beginSec, cls, radius = 3.2) {
    const circle = svgEl("circle", {
      r: radius,
      fill: color,
      class: `arch-signal-dot ${cls}`,
    });
    if (!reduced) {
      const anim = svgEl("animateMotion", {
        dur: `${durSec}s`,
        begin: `${beginSec}s`,
        repeatCount: "indefinite",
        calcMode: "linear",
      });
      const mpath = svgEl("mpath", {});
      mpath.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", `#${pathId}`);
      mpath.setAttribute("href", `#${pathId}`);
      anim.appendChild(mpath);
      circle.appendChild(anim);
    }
    parent.appendChild(circle);
    return circle;
  }

  function drawWires() {
    if (getComputedStyle(svg).display === "none") return;

    const sr = stage.getBoundingClientRect();
    if (sr.width < 10 || sr.height < 10) return;

    const hr = hubEl.getBoundingClientRect();
    const or = osEl.getBoundingClientRect();

    const hx = hr.left - sr.left + hr.width / 2;
    const hy = hr.top - sr.top + hr.height / 2;
    const osX = or.left - sr.left - 1;
    const osTop = or.top - sr.top;

    svg.setAttribute("viewBox", `0 0 ${sr.width.toFixed(1)} ${sr.height.toFixed(1)}`);
    svg.replaceChildren();

    wireRefs.inBase.clear();
    wireRefs.inHi.clear();
    wireRefs.inPort.clear();
    wireRefs.inDot.clear();
    wireRefs.outBase.clear();
    wireRefs.outHi.clear();
    wireRefs.outPort.clear();
    wireRefs.outDot.clear();

    const defs = svgEl("defs");
    const gBase = svgEl("g");
    const gHi = svgEl("g");
    const gPorts = svgEl("g");
    const gDots = svgEl("g");
    svg.append(defs, gBase, gHi, gPorts, gDots);

    // 5 Incoming conduits: left node right-edge -> Hub center
    nodeEls.forEach((el, idx) => {
      const id = el.dataset.archNode;
      const nr = el.getBoundingClientRect();
      const x1 = nr.right - sr.left + 1;
      const y1 = nr.top - sr.top + nr.height / 2;
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${hx.toFixed(1)} ${hy.toFixed(1)}`;
      const pid = `arch-in-path-${idx}`;

      defs.appendChild(svgEl("path", { id: pid, d }));

      const base = svgEl("path", { d, class: "arch-wire-base" });
      const hi = svgEl("path", { d, class: "arch-wire-hi" });
      const port = svgEl("circle", { cx: x1.toFixed(1), cy: y1.toFixed(1), r: 3.1, class: "arch-port-dot" });

      gBase.appendChild(base);
      gHi.appendChild(hi);
      gPorts.appendChild(port);

      wireRefs.inBase.set(id, base);
      wireRefs.inHi.set(id, hi);
      wireRefs.inPort.set(id, port);

      if (!reduced) {
        const focusDot = addMotionDot(gDots, pid, "var(--brand)", 2.1, -0.4 * idx, "is-focus", 3.4);
        wireRefs.inDot.set(id, focusDot);
      }
    });

    // 4 Outgoing conduits: Hub center -> right Workspace OS left-edge ports
    MOD_ORDER.forEach((modId, idx) => {
      const py = osTop + or.height * OUT_FRACS[idx];
      const d = `M ${hx.toFixed(1)} ${hy.toFixed(1)} L ${osX.toFixed(1)} ${py.toFixed(1)}`;
      const pid = `arch-out-path-${idx}`;

      defs.appendChild(svgEl("path", { id: pid, d }));

      const base = svgEl("path", { d, class: "arch-wire-base" });
      const hi = svgEl("path", { d, class: "arch-wire-hi" });
      const port = svgEl("circle", { cx: osX.toFixed(1), cy: py.toFixed(1), r: 3.1, class: "arch-port-dot" });

      gBase.appendChild(base);
      gHi.appendChild(hi);
      gPorts.appendChild(port);

      wireRefs.outBase.set(modId, base);
      wireRefs.outHi.set(modId, hi);
      wireRefs.outPort.set(modId, port);

      if (!reduced) {
        const focusDot = addMotionDot(gDots, pid, "var(--brand)", 2.1, -0.35 * idx, "is-focus", 3.4);
        wireRefs.outDot.set(modId, focusDot);
      }
    });

    // Subtle idle ambient signal dots (Notion's quiet drifting blue/ochre/jade dots)
    if (!reduced) {
      addMotionDot(gDots, "arch-in-path-1", "var(--arch-dot-2)", 5.4, -1.2, "is-idle", 3.2);
      addMotionDot(gDots, "arch-in-path-3", "var(--arch-dot-1)", 6.1, -3.4, "is-idle", 3.2);
      addMotionDot(gDots, "arch-out-path-0", "var(--arch-dot-3)", 5.0, -2.1, "is-idle", 3.2);
      addMotionDot(gDots, "arch-out-path-2", "var(--arch-dot-4)", 5.8, -0.6, "is-idle", 3.2);
    }

    applyState();
  }

  // Wire up pointer + keyboard interactions
  nodeEls.forEach((el) => {
    const id = el.dataset.archNode;
    el.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      hovered = { kind: "node", id };
      applyState();
    });
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return;
      if (hovered?.kind === "node" && hovered.id === id) {
        hovered = null;
        applyState();
      }
    });
    el.addEventListener("focus", () => {
      hovered = { kind: "node", id };
      applyState();
    });
    el.addEventListener("blur", () => {
      if (hovered?.kind === "node" && hovered.id === id) {
        hovered = null;
        applyState();
      }
    });
    el.addEventListener("click", () => {
      pinned = pinned?.kind === "node" && pinned.id === id ? null : { kind: "node", id };
      hovered = null;
      applyState();
    });
  });

  modEls.forEach((el) => {
    const id = el.dataset.archMod;
    el.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      hovered = { kind: "mod", id };
      applyState();
    });
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return;
      if (hovered?.kind === "mod" && hovered.id === id) {
        hovered = null;
        applyState();
      }
    });
    el.addEventListener("focus", () => {
      hovered = { kind: "mod", id };
      applyState();
    });
    el.addEventListener("blur", () => {
      if (hovered?.kind === "mod" && hovered.id === id) {
        hovered = null;
        applyState();
      }
    });
    el.addEventListener("click", () => {
      pinned = pinned?.kind === "mod" && pinned.id === id ? null : { kind: "mod", id };
      hovered = null;
      applyState();
    });
  });

  stage.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (pinned || hovered)) {
      pinned = null;
      hovered = null;
      applyState();
    }
  });

  // Initial geometry + resilient resize tracking
  let raf = 0;
  const scheduleDraw = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      drawWires();
    });
  };

  const ro = new ResizeObserver(scheduleDraw);
  ro.observe(stage);
  ro.observe(osEl);
  window.addEventListener("resize", scheduleDraw, { passive: true });

  scheduleDraw();
  document.fonts?.ready?.then(scheduleDraw);
}
