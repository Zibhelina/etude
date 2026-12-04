// Orbital subject-medallion controller for #practice
// Smooth 60fps superelliptical orbit of 10 tactile subject/card-type medallions around the centered live card,
// synced bidirectionally with the Etude card runner and docked subject/type switcher.

const MEDALLIONS = [
  {
    subject: "maps",
    type: "country-map",
    shape: "circle",
    en: { title: "World Map", sub: "Geography" },
    pt: { title: "Mapa-Múndi", sub: "Geografia" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="9.2" stroke="var(--ic-ink)" stroke-width="1.5"/>
      <ellipse cx="14" cy="14" rx="4.3" ry="9.2" stroke="var(--ic-muted)" stroke-width="1.25"/>
      <path d="M5.2 14h17.6" stroke="var(--ic-muted)" stroke-width="1.2"/>
      <path d="M7.2 9.6c2.1.8 4.4 1.2 6.8 1.2s4.7-.4 6.8-1.2" stroke="var(--ic-muted)" stroke-width="1.15"/>
      <path d="M7.2 18.4c2.1-.8 4.4-1.2 6.8-1.2s4.7.4 6.8 1.2" stroke="var(--ic-muted)" stroke-width="1.15"/>
      <circle cx="17.4" cy="11.2" r="2.3" fill="var(--ic-teal)"/>
    </svg>`,
  },
  {
    subject: "maps",
    type: "element",
    shape: "squircle",
    en: { title: "Periodic Table", sub: "Science" },
    pt: { title: "Tabela Periódica", sub: "Ciências" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="4.6" y="4.6" width="18.8" height="18.8" rx="4" fill="color-mix(in oklab, var(--ic-amber) 11%, transparent)" stroke="var(--ic-amber)" stroke-width="1.45"/>
      <text x="7.4" y="10.4" fill="var(--ic-amber)" font-family="var(--font-mono)" font-size="4.9" font-weight="650">79</text>
      <text x="14" y="19.6" text-anchor="middle" fill="var(--ic-ink)" font-family="var(--font-sans)" font-size="9.6" font-weight="700" letter-spacing="-0.4">Au</text>
    </svg>`,
  },
  {
    subject: "math",
    type: "unit-circle",
    shape: "circle",
    en: { title: "Unit Circle", sub: "Trigonometry" },
    pt: { title: "Círculo Trigonométrico", sub: "Matemática" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M4.5 14h19M14 4.5v19" stroke="var(--ic-muted)" stroke-width="1.15" stroke-linecap="round"/>
      <circle cx="14" cy="14" r="7.4" stroke="var(--ic-ink)" stroke-width="1.45"/>
      <path d="M14 14l5.7-4.8" stroke="var(--ic-blue)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M17.8 14a3.8 3.8 0 0 0-.9-2.45" stroke="var(--ic-blue)" stroke-width="1.35" stroke-linecap="round"/>
      <circle cx="19.7" cy="9.2" r="2.1" fill="var(--ic-blue)"/>
    </svg>`,
  },
  {
    subject: "math",
    type: "math",
    shape: "squircle",
    en: { title: "Equations", sub: "Calculus" },
    pt: { title: "Equações", sub: "Cálculo" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M14.3 6.2c-1.55 0-2.2 1.15-2.45 3.1l-.9 9.4c-.25 1.95-.9 3.1-2.45 3.1-.75 0-1.25-.35-1.45-.8" stroke="var(--ic-indigo)" stroke-width="1.95" stroke-linecap="round"/>
      <path d="M14.3 6.2c.75 0 1.25.35 1.45.8" stroke="var(--ic-indigo)" stroke-width="1.95" stroke-linecap="round"/>
      <path d="M15.4 13.1l4.4 5.2M19.8 13.1l-4.4 5.2" stroke="var(--ic-ink)" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="21.5" cy="11.2" r="1.25" fill="var(--ic-muted)"/>
    </svg>`,
  },
  {
    subject: "music",
    type: "staff",
    shape: "circle",
    en: { title: "Musical Staff", sub: "Sight-reading" },
    pt: { title: "Pauta Musical", sub: "Música" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M4.5 9.2h19M4.5 12.6h19M4.5 16h19M4.5 19.4h19" stroke="var(--ic-muted)" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M11.6 17.6V9.2l8.4-1.8v8.1" stroke="var(--ic-ink)" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
      <ellipse cx="9.6" cy="17.8" rx="2.35" ry="1.75" transform="rotate(-18 9.6 17.8)" fill="var(--ic-rose)"/>
      <ellipse cx="18" cy="15.8" rx="2.35" ry="1.75" transform="rotate(-18 18 15.8)" fill="var(--ic-rose)"/>
    </svg>`,
  },
  {
    subject: "music",
    type: "chord",
    shape: "squircle",
    en: { title: "Piano Chords", sub: "Music" },
    pt: { title: "Acordes no Piano", sub: "Música" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="4.6" y="7" width="18.8" height="14" rx="2.6" stroke="var(--ic-ink)" stroke-width="1.45"/>
      <rect x="14.1" y="7.7" width="4.5" height="12.6" fill="color-mix(in oklab, var(--ic-teal) 26%, transparent)"/>
      <path d="M9.3 7.5v13M14 7.5v13M18.7 7.5v13" stroke="var(--ic-muted)" stroke-width="1.1"/>
      <rect x="7.8" y="7.3" width="3" height="7.6" rx="1" fill="var(--ic-ink)"/>
      <rect x="12.5" y="7.3" width="3" height="7.6" rx="1" fill="var(--ic-ink)"/>
      <rect x="17.2" y="7.3" width="3" height="7.6" rx="1" fill="var(--ic-ink)"/>
    </svg>`,
  },
  {
    subject: "chess",
    type: "chess",
    shape: "circle",
    en: { title: "Chess Tactics", sub: "Puzzles" },
    pt: { title: "Tática de Xadrez", sub: "Xadrez" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M8.4 21.5h11.2M9.4 19.3h9.2c-.3-2.4-.9-4.5-.1-6.9.7-2.2.5-4.7-1.1-6.1-.8-.7-1.9-1-3-1l-.9-1.5-1 1.7c-1.8.6-3.3 2.1-4.3 4.1-.3.6-.1 1.3.5 1.6l1.3.6c.7.3 1.4.1 1.9-.4l.8-.8c.2 1.8-.9 3.5-2.3 4.8-1 1-1.3 2.4-1 3.9Z" stroke="var(--ic-ink)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="var(--ic-soft)"/>
      <circle cx="12.2" cy="8.5" r="0.9" fill="var(--ic-ink)"/>
    </svg>`,
  },
  {
    subject: "code",
    type: "code",
    shape: "squircle",
    en: { title: "Live Code", sub: "Sandbox" },
    pt: { title: "Código ao Vivo", sub: "Código" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M10.2 9.4L5.6 14l4.6 4.6" stroke="var(--ic-ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M17.8 9.4L22.4 14l-4.6 4.6" stroke="var(--ic-ink)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M15.6 7.8l-3.2 12.4" stroke="var(--ic-emerald)" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`,
  },
  {
    subject: "code",
    type: "graph-walk",
    shape: "circle",
    en: { title: "Graph Walk", sub: "Algorithms" },
    pt: { title: "Busca em Grafos", sub: "Algoritmos" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M8.8 18.2l10.2-1.8M8.8 18.2l2.6-8.4M19 16.4l1.2-7" stroke="var(--ic-muted)" stroke-width="1.35" stroke-linecap="round"/>
      <path d="M11.4 9.8l8.8-.4" stroke="var(--ic-ocean)" stroke-width="1.9" stroke-linecap="round"/>
      <circle cx="8.8" cy="18.2" r="2.2" fill="var(--card)" stroke="var(--ic-ink)" stroke-width="1.45"/>
      <circle cx="19" cy="16.4" r="2.2" fill="var(--card)" stroke="var(--ic-ink)" stroke-width="1.45"/>
      <circle cx="11.4" cy="9.8" r="2.35" fill="var(--ic-ocean)"/>
      <circle cx="20.2" cy="9.4" r="2.2" fill="var(--card)" stroke="var(--ic-ocean)" stroke-width="1.65"/>
    </svg>`,
  },
  {
    subject: "languages",
    type: "draw",
    shape: "squircle",
    en: { title: "Kanji Drawing", sub: "Languages" },
    pt: { title: "Traços de Kanji", sub: "Idiomas" },
    icon: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="4.8" y="4.8" width="18.4" height="18.4" rx="3.2" stroke="var(--ic-muted)" stroke-width="1" stroke-dasharray="2.2 2.2"/>
      <path d="M14 5.5v17M5.5 14h17" stroke="var(--ic-soft)" stroke-width="0.9"/>
      <path d="M14 7.3v13.1c0 .7-.4 1-1.3.7l-1.1-.4" stroke="var(--ic-vermilion)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M7.6 12.2h3.5c-.5 2.7-1.9 5.3-4 7" stroke="var(--ic-ink)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M20 9.8c-1.1 1.4-2.5 2.5-4.1 3.3M15.1 12.7c1.4 2.7 3.2 4.9 5.6 6.5" stroke="var(--ic-ink)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
];

const ICON_PAUSE = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.8" width="3.1" height="10.4" rx="1"/><rect x="9.4" y="2.8" width="3.1" height="10.4" rx="1"/></svg>`;
const ICON_PLAY = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.6 3.1v9.8a.65.65 0 0 0 1 .55l7.4-4.9a.65.65 0 0 0 0-1.1L5.6 2.55a.65.65 0 0 0-1 .55Z"/></svg>`;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = (t) => t * t * (3 - 2 * t);

// Soft superellipse (Lamé curve) so 8 medallions frame both flanks and peek gracefully past the card's corners
const SUPER_EXP = 0.8;
const superPoint = (theta, rx, ry) => {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    x: rx * Math.sign(c) * Math.pow(Math.abs(c), SUPER_EXP),
    y: ry * Math.sign(s) * Math.pow(Math.abs(s), SUPER_EXP),
  };
};

const superPathD = (cx, cy, rx, ry, steps = 96) => {
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const p = superPoint(t, rx, ry);
    d += `${i === 0 ? "M" : "L"}${(cx + p.x).toFixed(1)},${(cy + p.y).toFixed(1)}`;
  }
  return `${d}Z`;
};

export function initOrbit(box, runner, PT = false) {
  if (!box || !runner || box.dataset.orbitInit === "1") return;
  const stage = box.querySelector(".ex-stage");
  if (!stage) return;

  box.dataset.orbitInit = "1";
  box.classList.add("is-orbital");

  // Wrap .ex-stage cleanly inside .orb-arena without recreating .ex-stage or breaking runner references
  const arena = document.createElement("div");
  arena.className = "orb-arena";
  stage.parentNode.insertBefore(arena, stage);
  arena.appendChild(stage);

  // Subtle superelliptical hairline track
  const trackSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  trackSvg.setAttribute("class", "orb-track");
  trackSvg.setAttribute("aria-hidden", "true");
  const trackPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  trackSvg.appendChild(trackPath);
  arena.insertBefore(trackSvg, stage);

  // Orbiting medallions container (strictly behind .ex-stage via z-index)
  const ring = document.createElement("div");
  ring.className = "orb-ring";
  ring.setAttribute("role", "group");
  ring.setAttribute("aria-label", PT ? "Atalhos interativos de cards" : "Interactive card shortcuts");
  arena.insertBefore(ring, stage);

  // Floating tooltip layer (sits above card so tooltips never clip)
  const tooltip = document.createElement("div");
  tooltip.className = "orb-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.setAttribute("aria-hidden", "true");
  arena.appendChild(tooltip);

  // Notion-style bottom-right pause/play control
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let isPaused = reducedMotion;

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "orb-toggle";
  const syncToggleUI = () => {
    toggleBtn.innerHTML = isPaused ? ICON_PLAY : ICON_PAUSE;
    toggleBtn.setAttribute("aria-pressed", String(isPaused));
    const label = isPaused
      ? (PT ? "Retomar órbita" : "Resume orbit")
      : (PT ? "Pausar órbita" : "Pause orbit");
    toggleBtn.setAttribute("aria-label", label);
    toggleBtn.title = label;
  };
  syncToggleUI();
  arena.appendChild(toggleBtn);

  // Build 10 sculpted medallion buttons
  // Initial phase π/10 + 0.05 places 4 crisp medallions on each flank (including 2 corner peeks) at t=0
  const INIT_PHASE = Math.PI / MEDALLIONS.length + 0.05;
  const nodes = MEDALLIONS.map((item, idx) => {
    const copy = PT ? item.pt : item.en;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "orb-medallion";
    btn.dataset.shape = item.shape;
    btn.dataset.orbSubject = item.subject;
    btn.dataset.orbType = item.type;
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", `${copy.title} — ${copy.sub}`);
    btn.innerHTML = item.icon;
    ring.appendChild(btn);
    return {
      item,
      copy,
      btn,
      idx,
      basePhase: (idx / MEDALLIONS.length) * Math.PI * 2 + INIT_PHASE,
      x: 0,
      y: 0,
      outside: 100,
    };
  });

  // Track active subject/type from DOM so medallions always stay synced with .ex-rail & runner
  let activeType = "country-map";
  const syncActiveState = () => {
    const selChip = box.querySelector('[data-ex-chips] [aria-selected="true"]');
    if (selChip?.dataset.exType) activeType = selChip.dataset.exType;
    for (const n of nodes) {
      n.btn.setAttribute("aria-pressed", String(n.item.type === activeType));
    }
  };

  const chipsEl = box.querySelector("[data-ex-chips]");
  if (chipsEl) {
    const mo = new MutationObserver(syncActiveState);
    mo.observe(chipsEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
  }
  syncActiveState();

  // Geometry measurement (cached and updated on resize / card height changes)
  const mqDesktop = window.matchMedia("(min-width: 960px)");
  let geom = { w: 1080, h: 520, cardHalfW: 296, cardHalfH: 235, rx: 472, ry: 228 };

  const measure = () => {
    if (!mqDesktop.matches) return;
    const ar = arena.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    if (ar.width < 100 || sr.height < 100) return;

    const halfW = ar.width / 2;
    const cardHalfW = sr.width / 2;
    const cardHalfH = sr.height / 2;

    // Horizontal semi-axis: wide enough so 4 medallions frame each flank cleanly without clipping .wrap
    const maxRx = Math.max(cardHalfW + 58, halfW - 36);
    const idealRx = Math.max(cardHalfW + 104, halfW * 0.885);
    const rx = Math.min(maxRx, idealRx);

    // Vertical semi-axis: keeps upper/lower medallions framing corners & tucking cleanly behind card edges
    const ry = clamp(cardHalfH * 0.94, 170, Math.min(cardHalfH + 6, 268));

    geom = { w: ar.width, h: ar.height, cardHalfW, cardHalfH, rx, ry };

    trackSvg.setAttribute("viewBox", `0 0 ${ar.width} ${ar.height}`);
    trackPath.setAttribute("d", superPathD(ar.width / 2, ar.height / 2, rx, ry));
  };

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(measure);
    ro.observe(arena);
    ro.observe(stage);
  }
  window.addEventListener("resize", measure, { passive: true });
  measure();

  // Hover & Tooltip management
  let hoveredNode = null;
  let focusedNode = null;

  const updateTooltip = () => {
    const target = hoveredNode || focusedNode;
    if (!target || !mqDesktop.matches || target.outside < -12) {
      tooltip.classList.remove("is-visible");
      tooltip.setAttribute("aria-hidden", "true");
      return;
    }
    tooltip.innerHTML = `<span>${target.copy.title}</span><span class="orb-tooltip-sub">· ${target.copy.sub}</span>`;
    tooltip.style.transform = `translate(calc(-50% + ${target.x.toFixed(1)}px), calc(-100% + ${(target.y - 40).toFixed(1)}px))`;
    tooltip.classList.add("is-visible");
    tooltip.setAttribute("aria-hidden", "false");
  };

  // Click a medallion -> immediately flip live card + sync subject & chips
  const selectMedallion = (node, { freshIfSame = true } = {}) => {
    const { subject, type } = node.item;
    const currentSub = box.querySelector('[data-subject][aria-selected="true"]')?.dataset.subject;
    if (type === activeType && currentSub === subject) {
      if (freshIfSame) runner.openType(type, { fresh: true, focus: false, flip: true });
    } else if (currentSub === subject) {
      runner.openType(type, { focus: false, flip: true });
    } else {
      runner.openSubject(subject, { focus: false, flip: true });
      const firstChip = box.querySelector("[data-ex-chips] [data-ex-type]")?.dataset.exType;
      if (firstChip !== type) {
        runner.openType(type, { focus: false, flip: false });
      }
    }
    activeType = type;
    syncActiveState();
  };

  // Polite auto-showcase diversity flipper: gently flips to diverse card types when user watches idle,
  // and IMMEDIATELY yields whenever the user hovers, focuses, clicks, or pauses.
  const SHOWCASE_ORDER = [
    "country-map",
    "chord",
    "chess",
    "unit-circle",
    "code",
    "draw",
    "element",
    "staff",
    "graph-walk",
    "math",
  ];
  const AUTO_IDLE_MS = 8200;
  const MANUAL_COOLDOWN_MS = 16000;
  let stageHover = false;
  let autoTimer = null;

  const stopAuto = () => {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  };

  const scheduleAuto = (delay = AUTO_IDLE_MS) => {
    stopAuto();
    if (reducedMotion || isPaused) return;
    autoTimer = setTimeout(() => {
      autoTimer = null;
      const activeInCard = stage.contains(document.activeElement);
      if (isPaused || !inView || stageHover || activeInCard || document.hidden || runner.isBusy?.()) {
        scheduleAuto(AUTO_IDLE_MS);
        return;
      }
      const curIdx = SHOWCASE_ORDER.indexOf(activeType);
      const nextType = SHOWCASE_ORDER[(curIdx + 1) % SHOWCASE_ORDER.length];
      const nextNode = nodes.find((n) => n.item.type === nextType);
      if (nextNode) selectMedallion(nextNode, { freshIfSame: false });
      scheduleAuto(AUTO_IDLE_MS);
    }, delay);
  };

  stage.addEventListener("pointerenter", () => {
    stageHover = true;
    stopAuto();
  });
  stage.addEventListener("pointerleave", () => {
    stageHover = false;
    scheduleAuto(AUTO_IDLE_MS);
  });
  box.addEventListener("pointerdown", () => scheduleAuto(MANUAL_COOLDOWN_MS), { capture: true });
  box.addEventListener("keydown", () => scheduleAuto(MANUAL_COOLDOWN_MS), { capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAuto();
    else scheduleAuto(AUTO_IDLE_MS);
  });

  for (const n of nodes) {
    n.btn.addEventListener("pointerenter", () => {
      hoveredNode = n;
      updateTooltip();
    });
    n.btn.addEventListener("pointerleave", () => {
      if (hoveredNode === n) hoveredNode = null;
      updateTooltip();
    });
    n.btn.addEventListener("focus", () => {
      focusedNode = n;
      updateTooltip();
    });
    n.btn.addEventListener("blur", () => {
      if (focusedNode === n) focusedNode = null;
      updateTooltip();
    });
    n.btn.addEventListener("click", () => {
      selectMedallion(n);
      scheduleAuto(MANUAL_COOLDOWN_MS);
    });
  }

  toggleBtn.addEventListener("click", () => {
    isPaused = !isPaused;
    syncToggleUI();
    if (isPaused) stopAuto();
    else scheduleAuto(AUTO_IDLE_MS);
  });

  // Pause orbital motion & auto-showcase subtly when off-screen
  let inView = true;
  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          inView = e.isIntersecting;
          if (inView) scheduleAuto(AUTO_IDLE_MS);
          else stopAuto();
        }
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(arena);
  }
  scheduleAuto(AUTO_IDLE_MS);

  // Smooth 60fps orbital animation loop
  const BASE_RAD_PER_SEC = 0.085; // ~74s serene full revolution
  let angle = 0;
  let speedScale = isPaused ? 0 : 1;
  let lastTs = 0;

  const renderPositions = () => {
    const { cardHalfW, cardHalfH, rx, ry } = geom;

    for (const n of nodes) {
      const theta = n.basePhase + angle;
      const { x, y } = superPoint(theta, rx, ry);
      n.x = x;
      n.y = y;

      // Signed clearance outside the central card rectangle
      const dx = Math.abs(x) - cardHalfW;
      const dy = Math.abs(y) - cardHalfH;
      const outside = Math.max(dx, dy);
      n.outside = outside;

      // Smoothly recede only when gliding behind the card's top/bottom edges
      const visT = smoothstep(clamp((outside + 32) / 56, 0, 1));
      const isHovered = hoveredNode === n || focusedNode === n;
      const isActive = n.item.type === activeType;

      let scale = 0.82 + 0.18 * visT;
      if (isActive && outside > -4) scale *= 1.07;
      if (isHovered && outside > -12) scale *= 1.1;

      const opacity = visT <= 0.01 ? 0 : 0.18 + 0.82 * visT;

      n.btn.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
      n.btn.style.opacity = opacity.toFixed(3);
      n.btn.style.pointerEvents = outside > -12 ? "auto" : "none";
      n.btn.style.zIndex = isHovered ? "3" : isActive ? "2" : "1";
    }

    if (hoveredNode || focusedNode) updateTooltip();
  };

  const tick = (ts) => {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (mqDesktop.matches && inView) {
      const targetSpeed = isPaused ? 0 : (hoveredNode || focusedNode) ? 0.14 : 1;
      speedScale += (targetSpeed - speedScale) * Math.min(1, dt * 7);
      if (Math.abs(speedScale) > 0.0005) {
        angle = (angle + BASE_RAD_PER_SEC * speedScale * dt) % (Math.PI * 2);
      }
      renderPositions();
    }

    requestAnimationFrame(tick);
  };

  // Paint initial frame immediately so first render has exact positions
  measure();
  renderPositions();
  requestAnimationFrame(tick);
}
