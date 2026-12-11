import { board } from "./board.js";

const ISLAND_SPRITE_META = [
  { file: "mst-island-0.webp", ratio: 311 / 360, glowX: -0.08, glowY: -0.34, scaleBias: 1.02 }, // 0: Stone Lighthouse Cove
  { file: "mst-island-1.webp", ratio: 300 / 360, glowX: 0.03, glowY: -0.1, scaleBias: 1.04 }, // 1: Wooden Windmill & Wheat Isle
  { file: "mst-island-2.webp", ratio: 248 / 360, glowX: 0.06, glowY: -0.06, scaleBias: 1.08 }, // 2: Terracotta Harbor Village
  { file: "mst-island-3.webp", ratio: 306 / 359, glowX: -0.04, glowY: -0.24, scaleBias: 1.0 }, // 3: Mossy Watchtower & Cherry Tree
  { file: "mst-island-4.webp", ratio: 256 / 360, glowX: 0.04, glowY: -0.28, scaleBias: 1.06 }, // 4: Sailboat Dock & Lantern Pier
  { file: "mst-island-5.webp", ratio: 300 / 360, glowX: 0.1, glowY: -0.28, scaleBias: 1.04 }, // 5: Cliffside Observatory Dome
];

// Verified planar levels with normalized coordinates (nx, ny in 0..1) and exact Kruskal optimal MST sums (14, 16, 18)
export const MST_LEVELS = [
  {
    id: 0,
    numeral: "I",
    titleEn: "I · Emerald Bay",
    titlePt: "I · Baía Esmeralda",
    optimal: 14,
    nodes: [
      { id: "A", nx: 0.12, ny: 0.5, sprite: 0, scale: 1.0, flip: false },
      { id: "B", nx: 0.37, ny: 0.21, sprite: 1, scale: 0.98, flip: false },
      { id: "C", nx: 0.37, ny: 0.79, sprite: 2, scale: 1.0, flip: false },
      { id: "D", nx: 0.64, ny: 0.21, sprite: 3, scale: 1.0, flip: false },
      { id: "E", nx: 0.64, ny: 0.79, sprite: 4, scale: 0.98, flip: false },
      { id: "F", nx: 0.88, ny: 0.5, sprite: 5, scale: 1.02, flip: false },
    ],
    edges: [
      { u: 0, v: 1, w: 3 },
      { u: 0, v: 2, w: 4 },
      { u: 1, v: 2, w: 5 },
      { u: 1, v: 3, w: 2 },
      { u: 1, v: 4, w: 7 },
      { u: 2, v: 4, w: 3 },
      { u: 3, v: 4, w: 6 },
      { u: 3, v: 5, w: 5 },
      { u: 4, v: 5, w: 2 },
    ],
  },
  {
    id: 1,
    numeral: "II",
    titleEn: "II · Lantern Strait",
    titlePt: "II · Estreito das Lanternas",
    optimal: 16,
    nodes: [
      { id: "A", nx: 0.13, ny: 0.48, sprite: 4, scale: 0.98, flip: false },
      { id: "B", nx: 0.35, ny: 0.19, sprite: 0, scale: 0.98, flip: false },
      { id: "C", nx: 0.72, ny: 0.2, sprite: 5, scale: 1.0, flip: false },
      { id: "D", nx: 0.5, ny: 0.51, sprite: 2, scale: 1.02, flip: false },
      { id: "E", nx: 0.32, ny: 0.82, sprite: 1, scale: 0.98, flip: false },
      { id: "F", nx: 0.86, ny: 0.69, sprite: 3, scale: 1.0, flip: false },
    ],
    edges: [
      { u: 0, v: 1, w: 5 },
      { u: 1, v: 2, w: 4 },
      { u: 2, v: 5, w: 6 },
      { u: 4, v: 5, w: 7 },
      { u: 0, v: 4, w: 2 },
      { u: 0, v: 3, w: 6 },
      { u: 1, v: 3, w: 4 },
      { u: 2, v: 3, w: 2 },
      { u: 3, v: 5, w: 3 },
      { u: 3, v: 4, w: 5 },
    ],
  },
  {
    id: 2,
    numeral: "III",
    titleEn: "III · Crown Atoll",
    titlePt: "III · Atol da Coroa",
    optimal: 18,
    nodes: [
      { id: "A", nx: 0.11, ny: 0.5, sprite: 0, scale: 0.95, flip: false },
      { id: "B", nx: 0.32, ny: 0.19, sprite: 1, scale: 0.94, flip: false },
      { id: "C", nx: 0.32, ny: 0.81, sprite: 2, scale: 0.96, flip: false },
      { id: "D", nx: 0.5, ny: 0.5, sprite: 5, scale: 1.02, flip: false },
      { id: "E", nx: 0.69, ny: 0.19, sprite: 3, scale: 0.95, flip: false },
      { id: "F", nx: 0.69, ny: 0.81, sprite: 4, scale: 0.95, flip: false },
      { id: "G", nx: 0.89, ny: 0.5, sprite: 0, scale: 0.95, flip: true },
    ],
    edges: [
      { u: 0, v: 1, w: 5 },
      { u: 0, v: 2, w: 3 },
      { u: 0, v: 3, w: 6 },
      { u: 1, v: 3, w: 2 },
      { u: 2, v: 3, w: 7 },
      { u: 1, v: 4, w: 4 },
      { u: 2, v: 5, w: 4 },
      { u: 3, v: 4, w: 5 },
      { u: 3, v: 5, w: 3 },
      { u: 4, v: 6, w: 2 },
      { u: 5, v: 6, w: 6 },
      { u: 3, v: 6, w: 7 },
    ],
  },
];

// ---- Pure Union-Find + Cycle Path Finder + Kruskal Solver ----
export function createUnionFind(n) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const rank = new Array(n).fill(0);
  function find(x) {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  }
  function union(a, b) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    if (rank[ra] < rank[rb]) parent[ra] = rb;
    else if (rank[ra] > rank[rb]) parent[rb] = ra;
    else {
      parent[rb] = ra;
      rank[ra]++;
    }
    return true;
  }
  function countComponents() {
    const roots = new Set();
    for (let i = 0; i < n; i++) roots.add(find(i));
    return roots.size;
  }
  return { find, union, countComponents };
}

export function computeKruskalMST(level) {
  const uf = createUnionFind(level.nodes.length);
  const sorted = level.edges.map((e, ei) => ({ ...e, ei })).sort((a, b) => a.w - b.w || a.ei - b.ei);
  const chosen = [];
  let weight = 0;
  for (const e of sorted) {
    if (uf.union(e.u, e.v)) {
      chosen.push(e.ei);
      weight += e.w;
    }
  }
  return { chosen, weight, connected: uf.countComponents() === 1 };
}

function findPath(n, edges, builtSet, start, goal) {
  const adj = Array.from({ length: n }, () => []);
  builtSet.forEach((ei) => {
    const e = edges[ei];
    adj[e.u].push({ to: e.v, ei });
    adj[e.v].push({ to: e.u, ei });
  });
  const visited = new Array(n).fill(false);
  const prev = new Array(n).fill(null);
  const q = [start];
  visited[start] = true;
  while (q.length) {
    const cur = q.shift();
    if (cur === goal) break;
    for (const nxt of adj[cur]) {
      if (!visited[nxt.to]) {
        visited[nxt.to] = true;
        prev[nxt.to] = { from: cur, ei: nxt.ei };
        q.push(nxt.to);
      }
    }
  }
  if (!visited[goal]) return null;
  const nodePath = [];
  const edgePath = [];
  let cur = goal;
  while (cur !== start) {
    nodePath.push(cur);
    const step = prev[cur];
    edgePath.push(step.ei);
    cur = step.from;
  }
  nodePath.push(start);
  nodePath.reverse();
  edgePath.reverse();
  return { nodePath, edgePath };
}

// ---- Cozy Procedural Web Audio Engine (Marimba, Wood-Block, Water Plop) ----
function createAudioEngine() {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playMarimba(freq, when, dur = 0.28, vol = 0.085) {
    const ac = ensureCtx();
    if (!ac) return;
    const t = when ?? ac.currentTime;
    const osc = ac.createOscillator();
    const overtone = ac.createOscillator();
    const gain = ac.createGain();
    const overGain = ac.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(freq * 4, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    overGain.gain.setValueAtTime(0.0001, t);
    overGain.gain.linearRampToValueAtTime(vol * 0.22, t + 0.005);
    overGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.065);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(ac.destination);

    osc.start(t);
    overtone.start(t);
    osc.stop(t + dur + 0.02);
    overtone.stop(t + 0.08);
  }

  function playWaterPlop(when, pitchUp = true) {
    const ac = ensureCtx();
    if (!ac) return;
    const t = when ?? ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    if (pitchUp) {
      osc.frequency.setValueAtTime(290, t);
      osc.frequency.exponentialRampToValueAtTime(590, t + 0.075);
    } else {
      osc.frequency.setValueAtTime(480, t);
      osc.frequency.exponentialRampToValueAtTime(230, t + 0.085);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.04, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.095);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  const PENTATONIC = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

  return {
    get muted() {
      return muted;
    },
    setMuted(v) {
      muted = !!v;
    },
    playBuild(stepIndex) {
      const ac = ensureCtx();
      if (!ac) return;
      const now = ac.currentTime;
      const note = PENTATONIC[Math.min(PENTATONIC.length - 1, Math.max(0, stepIndex))];
      playMarimba(note, now, 0.3, 0.085);
      playWaterPlop(now + 0.035, true);
    },
    playDismantle() {
      const ac = ensureCtx();
      if (!ac) return;
      const now = ac.currentTime;
      playMarimba(311.13, now, 0.16, 0.06);
      playWaterPlop(now + 0.02, false);
    },
    playCycleError() {
      const ac = ensureCtx();
      if (!ac) return;
      const now = ac.currentTime;
      [182, 138].forEach((freq, idx) => {
        const t = now + idx * 0.095;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.78, t + 0.1);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.085, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.12);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.14);
      });
    },
    playOverBudget() {
      const ac = ensureCtx();
      if (!ac) return;
      const now = ac.currentTime;
      playMarimba(440.0, now, 0.24, 0.065);
      playMarimba(493.88, now + 0.11, 0.34, 0.065);
    },
    playVictory() {
      const ac = ensureCtx();
      if (!ac) return;
      const now = ac.currentTime;
      const chord = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];
      chord.forEach((f, i) => {
        playMarimba(f, now + i * 0.075, 0.52, 0.072);
      });
    },
    close() {
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

// ---- Geometry Helpers ----
function quadPoint(ax, ay, cx, cy, bx, by, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * ax + 2 * mt * t * cx + t * t * bx,
    y: mt * mt * ay + 2 * mt * t * cy + t * t * by,
  };
}

function quadTangent(ax, ay, cx, cy, bx, by, t) {
  const dx = 2 * (1 - t) * (cx - ax) + 2 * t * (bx - cx);
  const dy = 2 * (1 - t) * (cy - ay) + 2 * t * (by - cy);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function computeEdgeCurve(a, b, trim) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const safeTrim = Math.min(trim, dist * 0.32);
  const ax = a.x + ux * safeTrim;
  const ay = a.y + uy * safeTrim;
  const bx = b.x - ux * safeTrim;
  const by = b.y - uy * safeTrim;
  let nx = -uy;
  let ny = ux;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const arch = Math.min(13, dist * 0.042);
  const cx = (ax + bx) * 0.5 + nx * arch;
  const cy = (ay + by) * 0.5 + ny * arch;
  const mid = quadPoint(ax, ay, cx, cy, bx, by, 0.5);
  return { ax, ay, bx, by, cx, cy, mid, dist, span: Math.max(18, dist - safeTrim * 2) };
}

function distToCurve(curve, px, py) {
  let best = Infinity;
  const steps = 12;
  let prev = { x: curve.ax, y: curve.ay };
  for (let i = 1; i <= steps; i++) {
    const cur = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, i / steps);
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const lenSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - prev.x) * dx + (py - prev.y) * dy) / lenSq));
    const d = Math.hypot(px - (prev.x + t * dx), py - (prev.y + t * dy));
    if (d < best) best = d;
    prev = cur;
  }
  return best;
}

function drawCover(ctx, img, w, h) {
  const iw = img.naturalWidth || 1440;
  const ih = img.naturalHeight || 810;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
}

// ---- Main ES Module Export ----
export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  if (!container) return () => {};

  const T = pt
    ? {
        undo: "Desfazer",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hintTap: "Toque nos custos para ligar todas as ilhas pelo menor valor.",
        cycleMsg: (chain, w) => `${chain} já liga as ilhas. A ponte de custo ${w} fecharia um ciclo.`,
        overMsg: (cost, opt) => `Custo de ${cost} para ligar as ilhas. Troque uma ponte para chegar a ${opt}.`,
        stampTitle: (opt) => `CUSTO MÍNIMO ★ · ${opt}`,
        stampSub: (n) => `Você conectou as ${n} ilhas.`,
        nextBtn: "Próximo mapa →",
        replayBtn: "Jogar de novo ↻",
      }
    : {
        undo: "Undo",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hintTap: "Tap a cost to add or remove a bridge. Connect every island.",
        cycleMsg: (chain, w) => `Cycle blocked · ${chain} already connects these islands. Saved ${w} timber.`,
        overMsg: (cost, opt) => `Connected for ${cost} timber. Swap out a bridge to reach ${opt}.`,
        stampTitle: (opt) => `OPTIMAL MST ★ · ${opt} TIMBER`,
        stampSub: (n) => `All ${n} islands linked at minimum cost.`,
        nextBtn: "Next Archipelago →",
        replayBtn: "Sail Again ↻",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  const root = board(
    container,
    "mst",
    MST_LEVELS,
    pt,
    T,
    `<span data-el="timber-ledger">${pt ? "Custo" : "Cost"} <b data-el="timber-val"></b></span>
    <span data-el="islands-ledger">${pt ? "Pontes" : "Bridges"} <b data-el="islands-val"></b></span>`,
    `<span>${T.hintTap}</span><span class="gm-mst-rule-tag"></span>`
  );
  const stageEl = root.querySelector('[data-el="stage"]');
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const titleEl = root.querySelector('[data-el="title"]');
  const timberLedgerEl = root.querySelector('[data-el="timber-ledger"]');
  const timberValEl = root.querySelector('[data-el="timber-val"]');
  const islandsLedgerEl = root.querySelector('[data-el="islands-ledger"]');
  const islandsValEl = root.querySelector('[data-el="islands-val"]');
  const bannerEl = root.querySelector('[data-el="banner"]');
  const bannerTextEl = root.querySelector('[data-el="banner-text"]');
  const victoryEl = root.querySelector('[data-el="victory"]');
  const stampTitleEl = root.querySelector('[data-el="stamp-title"]');
  const stampSubEl = root.querySelector('[data-el="stamp-sub"]');
  const nextBtn = root.querySelector('[data-action="next"]');
  const undoBtn = root.querySelector('[data-action="undo"]');
  const resetBtn = root.querySelector('[data-action="reset"]');
  const muteBtn = root.querySelector('[data-action="mute"]');
  const volOnIcon = root.querySelector('[data-el="vol-on"]');
  const volOffIcon = root.querySelector('[data-el="vol-off"]');
  const dotBtns = [...root.querySelectorAll("[data-lv]")];

  const audio = createAudioEngine();
  const rule = root.querySelector(".gm-mst-rule-tag");
  let bargain = -1;
  let celebration = 0;

  // ---- Responsive Canvas Sizing (True CSS px + capped DPR <= 2) ----
  let cw = 840;
  let ch = 494;
  let dpr = 1;
  let layoutNodes = [];
  let edgeCurves = [];

  // ---- Load All 7 Handcrafted Art Assets (Ocean + 6 Distinct Islands) ----
  const oceanImg = new Image();
  let oceanReady = false;
  oceanImg.onload = () => {
    oceanReady = true;
    renderFrame(performance.now() * 0.001);
  };
  oceanImg.src = `${base}mst-ocean.webp`;

  const islandSprites = ISLAND_SPRITE_META.map((meta) => {
    const img = new Image();
    const entry = { img, ready: false, meta };
    img.onload = () => {
      entry.ready = true;
      renderFrame(performance.now() * 0.001);
    };
    img.src = `${base}${meta.file}`;
    return entry;
  });

  // ---- Ambient Sea Life (normalized coords) ----
  const shimmers = Array.from({ length: 24 }, (_, i) => ({
    nx: 0.05 + ((i * 173) % 900) / 1000,
    ny: 0.06 + ((i * 97) % 880) / 1000,
    w: 10 + (i % 4) * 4,
    phase: i * 0.9,
    speed: 1.2 + (i % 5) * 0.25,
  }));

  const boats = [
    { nx: 0.5, ny: 0.36, rx: 0.05, ry: 0.045, phase: 0.3, speed: 0.22, tint: "#fff5df" },
    { nx: 0.23, ny: 0.72, rx: 0.042, ry: 0.04, phase: 2.1, speed: -0.18, tint: "#fde7c4" },
    { nx: 0.78, ny: 0.28, rx: 0.038, ry: 0.035, phase: 4.4, speed: 0.2, tint: "#fff7e8" },
  ];

  // ---- Game State ----
  let levelIdx = 0;
  const solvedLevels = new Set();
  let builtEdges = new Set();
  let history = [];
  let edgeProgress = [];
  let edgeHoverAmt = [];
  let hoverEdge = -1;
  let solved = false;
  let bannerTimer = 0;

  let particles = [];
  let ripples = [];
  let fireflies = [];
  let shakeMag = 0;
  let cycleFlash = null;
  let victoryGlow = 0;

  function currentLevel() {
    return MST_LEVELS[levelIdx];
  }

  function layoutScale() {
    const compact = cw < 520;
    const baseIslandW = compact ? Math.max(52, Math.min(78, cw * 0.174)) : Math.max(82, Math.min(132, cw * 0.155));
    const medR = compact ? 12.5 : 15.5;
    const trim = baseIslandW * 0.34;
    return { compact, baseIslandW, medR, trim };
  }

  function recomputeLayout() {
    const lv = currentLevel();
    const { compact, trim } = layoutScale();
    const padX = compact ? cw * 0.02 : cw * 0.026;
    const padTop = compact ? ch * 0.03 : ch * 0.055;
    const padBot = compact ? ch * 0.04 : ch * 0.055;
    const innerW = Math.max(120, cw - padX * 2);
    const innerH = Math.max(120, ch - padTop - padBot);

    layoutNodes = lv.nodes.map((n) => ({
      ...n,
      x: padX + n.nx * innerW,
      y: padTop + n.ny * innerH,
    }));
    edgeCurves = lv.edges.map((e) => computeEdgeCurve(layoutNodes[e.u], layoutNodes[e.v], trim));
  }

  function resizeCanvas() {
    const rect = { width: stageEl.clientWidth, height: stageEl.clientHeight };
    if (!rect.width || !rect.height) return;
    cw = rect.width;
    ch = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    recomputeLayout();
    renderFrame(performance.now() * 0.001);
  }

  function showBanner(kind, text, duration = 3.4) {
    bannerEl.dataset.kind = kind;
    bannerTextEl.textContent = text;
    bannerEl.dataset.visible = "true";
    bannerTimer = duration;
  }

  function hideBanner() {
    bannerEl.dataset.visible = "false";
    bannerTimer = 0;
  }

  function spawnSplash(x, y, count = 8, palette = ["#ffffff", "#d7f6f7", "#e8c488"]) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const spd = 24 + Math.random() * 52;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 16,
        gravity: 110,
        r: 1.8 + Math.random() * 2.2,
        color: palette[i % palette.length],
        life: 0.42 + Math.random() * 0.25,
        maxLife: 0.68,
      });
    }
  }

  function spawnRipple(x, y, color = "rgba(245, 252, 252, 0.72)", maxR = 34) {
    if (reducedMotion) return;
    ripples.push({ x, y, r: 6, maxR, color, life: 0.72, maxLife: 0.72 });
  }

  function spawnBridgeSplashes(curve, isRemove = false) {
    const pal = isRemove ? ["#f7f2e3", "#b8edf0", "#c99555"] : ["#ffffff", "#d5f4f5", "#e2b169", "#c88d48"];
    [0.2, 0.5, 0.8].forEach((t) => {
      const p = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      spawnSplash(p.x, p.y, isRemove ? 4 : 6, pal);
      spawnRipple(p.x, p.y, "rgba(240, 253, 252, 0.65)", 28);
    });
  }

  function spawnFirefly(node) {
    if (reducedMotion) return;
    const { baseIslandW } = layoutScale();
    const meta = ISLAND_SPRITE_META[node.sprite % ISLAND_SPRITE_META.length];
    const drawW = baseIslandW * node.scale * meta.scaleBias;
    const drawH = drawW * meta.ratio;
    const lx = node.x + (node.flip ? -meta.glowX : meta.glowX) * drawW;
    const ly = node.y - drawH * 0.1 + meta.glowY * drawH;
    fireflies.push({
      x: lx + (Math.random() - 0.5) * 8,
      y: ly + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 18,
      vy: -(20 + Math.random() * 30),
      wobble: Math.random() * Math.PI * 2,
      r: 2.0 + Math.random() * 1.9,
      life: 1.4 + Math.random() * 1.3,
      maxLife: 2.7,
    });
  }

  function evaluateNetwork(playSound = false) {
    const lv = currentLevel();
    const n = lv.nodes.length;
    const uf = createUnionFind(n);
    let totalCost = 0;
    builtEdges.forEach((ei) => {
      const e = lv.edges[ei];
      uf.union(e.u, e.v);
      totalCost += e.w;
    });

    const allConnected = uf.countComponents() === 1;
    // Kruskal chooses a minimum-cost edge crossing two current components.
    bargain = -1;
    lv.edges.forEach(({ u, v, w }, i) => {
      if (uf.find(u) !== uf.find(v) && (bargain < 0 || w < lv.edges[bargain].w)) bargain = i;
    });
    const hint = lv.edges[bargain];
    rule.textContent = hint ? `Kruskal → ${lv.nodes[hint.u].id}–${lv.nodes[hint.v].id} · ${hint.w}` : "";
    if (!allConnected) victoryGlow = celebration = 0;

    timberValEl.textContent = `${totalCost} / ${lv.optimal}`;
    islandsValEl.textContent = `${builtEdges.size} / ${n - 1}`;
    undoBtn.disabled = history.length === 0;
    resetBtn.disabled = builtEdges.size === 0;

    if (allConnected && totalCost === lv.optimal) {
      timberLedgerEl.dataset.state = "optimal";
      islandsLedgerEl.dataset.state = "optimal";
      if (!solved) {
        solved = true;
        solvedLevels.add(levelIdx);
        updateDots();
        hideBanner();
        victoryGlow = 1;
        celebration = 2.6;
        stampTitleEl.textContent = T.stampTitle(lv.optimal);
        stampSubEl.textContent = T.stampSub(n);
        nextBtn.textContent = levelIdx < MST_LEVELS.length - 1 ? T.nextBtn : T.replayBtn;
        victoryEl.dataset.visible = "true";
        layoutNodes.forEach((node) => {
          for (let k = 0; k < 6; k++) spawnFirefly(node);
        });
        if (playSound) audio.playVictory();
      }
    } else if (allConnected && totalCost > lv.optimal) {
      solved = false;
      victoryEl.dataset.visible = "false";
      timberLedgerEl.dataset.state = "over";
      islandsLedgerEl.dataset.state = "optimal";
      showBanner("over", T.overMsg(totalCost, lv.optimal), 6.0);
      if (playSound) audio.playOverBudget();
    } else {
      solved = false;
      victoryEl.dataset.visible = "false";
      timberLedgerEl.dataset.state = totalCost > lv.optimal ? "over" : "";
      islandsLedgerEl.dataset.state = "";
    }
  }

  function updateDots() {
    dotBtns.forEach((btn) => {
      const idx = Number(btn.dataset.lv);
      btn.dataset.active = String(idx === levelIdx);
      btn.setAttribute("aria-pressed", btn.dataset.active);
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function loadLevel(idx) {
    levelIdx = ((idx % MST_LEVELS.length) + MST_LEVELS.length) % MST_LEVELS.length;
    const lv = currentLevel();
    builtEdges = new Set();
    history = [];
    edgeProgress = lv.edges.map(() => 0);
    edgeHoverAmt = lv.edges.map(() => 0);
    hoverEdge = -1;
    solved = false;
    cycleFlash = null;
    victoryGlow = 0;
    particles = [];
    ripples = [];
    fireflies = [];
    titleEl.textContent = (pt ? lv.titlePt : lv.titleEn).split(" · ").at(-1);
    victoryEl.dataset.visible = "false";
    hideBanner();
    updateDots();
    recomputeLayout();
    evaluateNetwork(false);
    renderFrame(performance.now() * 0.001);
  }

  function handleEdgeTap(ei) {
    const lv = currentLevel();
    const edge = lv.edges[ei];
    const curve = edgeCurves[ei];

    if (builtEdges.has(ei)) {
      builtEdges.delete(ei);
      history.push({ type: "remove", ei });
      cycleFlash = null;
      hideBanner();
      spawnBridgeSplashes(curve, true);
      audio.playDismantle();
      evaluateNetwork(true);
      return;
    }

    const uf = createUnionFind(lv.nodes.length);
    builtEdges.forEach((bi) => {
      const e = lv.edges[bi];
      uf.union(e.u, e.v);
    });

    if (uf.find(edge.u) === uf.find(edge.v)) {
      const found = findPath(lv.nodes.length, lv.edges, builtEdges, edge.u, edge.v);
      const loopEdges = new Set(found ? found.edgePath : []);
      loopEdges.add(ei);
      const chainLabel = found
        ? found.nodePath.map((ni) => lv.nodes[ni].id).join("–")
        : `${lv.nodes[edge.u].id}–${lv.nodes[edge.v].id}`;

      cycleFlash = { rejectedEi: ei, loopEdges, path: found.nodePath, life: 2.4, maxLife: 2.4 };
      if (!reducedMotion) shakeMag = 4.0;
      spawnRipple(curve.mid.x, curve.mid.y, "rgba(235, 82, 58, 0.85)", 42);
      spawnSplash(curve.mid.x, curve.mid.y, 9, ["#ff6e54", "#ffb570", "#fff0db"]);
      audio.playCycleError();
      showBanner("cycle", T.cycleMsg(chainLabel, edge.w), 3.6);
      return;
    }

    builtEdges.add(ei);
    edgeProgress[ei] = reducedMotion ? 1 : 0.05;
    history.push({ type: "add", ei });
    cycleFlash = null;
    hideBanner();
    spawnBridgeSplashes(curve, false);
    // Warm harbor welcome ripple at both connected island shores
    const nU = layoutNodes[edge.u];
    const nV = layoutNodes[edge.v];
    if (nU) spawnRipple(nU.x, nU.y + 8, "rgba(255, 232, 166, 0.72)", 46);
    if (nV) spawnRipple(nV.x, nV.y + 8, "rgba(255, 232, 166, 0.72)", 46);
    audio.playBuild(builtEdges.size - 1);
    evaluateNetwork(true);
  }

  function undo() {
    if (!history.length) return;
    const last = history.pop();
    if (last.type === "add") {
      builtEdges.delete(last.ei);
      spawnBridgeSplashes(edgeCurves[last.ei], true);
      audio.playDismantle();
    } else {
      builtEdges.add(last.ei);
      edgeProgress[last.ei] = reducedMotion ? 1 : 0.05;
      spawnBridgeSplashes(edgeCurves[last.ei], false);
      audio.playBuild(builtEdges.size - 1);
    }
    cycleFlash = null;
    hideBanner();
    evaluateNetwork(false);
  }

  function resetLevel() {
    if (!builtEdges.size) return;
    builtEdges.forEach((ei) => spawnBridgeSplashes(edgeCurves[ei], true));
    builtEdges.clear();
    history = [];
    cycleFlash = null;
    solved = false;
    victoryGlow = 0;
    victoryEl.dataset.visible = "false";
    hideBanner();
    audio.playDismantle();
    evaluateNetwork(false);
  }

  function toggleMute() {
    const next = !audio.muted;
    audio.setMuted(next);
    muteBtn.dataset.muted = String(next);
    muteBtn.setAttribute("aria-label", next ? T.unmute : T.mute);
    muteBtn.setAttribute("title", next ? T.unmute : T.mute);
    volOnIcon.style.display = next ? "none" : "";
    volOffIcon.style.display = next ? "" : "none";
  }

  // ---- Pointer Hit-Testing (Guaranteed >= 44px touch targets on mobile) ----
  function canvasCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
    };
  }

  function pickEdge(px, py, isTouch = false) {
    const medHitR = isTouch ? 28 : 24; // >= 56px touch diameter on medallion!
    const lineHitR = isTouch ? 24 : 17; // >= 48px touch corridor along dashed route!
    let bestEi = -1;
    let bestScore = Infinity;
    for (let i = 0; i < edgeCurves.length; i++) {
      const c = edgeCurves[i];
      const dm = Math.hypot(px - c.mid.x, py - c.mid.y);
      if (dm <= medHitR && dm < bestScore) {
        bestScore = dm;
        bestEi = i;
        continue;
      }
      const dc = distToCurve(c, px, py);
      if (dc <= lineHitR && dc + 6 < bestScore) {
        bestScore = dc + 6;
        bestEi = i;
      }
    }
    return bestEi;
  }

  function onPointerMove(ev) {
    if (ev.pointerType === "touch") return;
    const { x, y } = canvasCoords(ev);
    const hit = pickEdge(x, y, false);
    hoverEdge = hit;
    canvas.style.cursor = hit >= 0 ? "pointer" : "default";
  }

  function onPointerLeave() {
    hoverEdge = -1;
    canvas.style.cursor = "default";
  }

  function onPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const isTouch = ev.pointerType === "touch";
    const { x, y } = canvasCoords(ev);
    const hit = pickEdge(x, y, isTouch);
    if (hit >= 0) {
      handleEdgeTap(hit);
    }
  }

  function onKeyDown(ev) {
    if (!root.contains(document.activeElement) || !inView) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if ((ev.key === "z" || ev.key === "Z") && (ev.metaKey || ev.ctrlKey || !ev.shiftKey)) {
      if (history.length) {
        ev.preventDefault();
        undo();
      }
    } else if (ev.key === "r" || ev.key === "R") {
      if (builtEdges.size) {
        ev.preventDefault();
        resetLevel();
      }
    } else if (ev.key === "m" || ev.key === "M") {
      toggleMute();
    }
  }

  const onUndoClick = () => undo();
  const onResetClick = () => resetLevel();
  const onMuteClick = () => toggleMute();
  const onNextClick = () => loadLevel(levelIdx + 1);
  const dotListeners = dotBtns.map((btn) => {
    const fn = () => loadLevel(Number(btn.dataset.lv));
    btn.addEventListener("click", fn);
    return { btn, fn };
  });

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("click", onPointerDown);
  undoBtn.addEventListener("click", onUndoClick);
  resetBtn.addEventListener("click", onResetClick);
  muteBtn.addEventListener("click", onMuteClick);
  nextBtn.addEventListener("click", onNextClick);
  window.addEventListener("keydown", onKeyDown);

  // ---- Drawing Routines (CSS pixels via DPR transform) ----
  function drawOceanBackdrop(time) {
    if (oceanReady) {
      drawCover(ctx, oceanImg, cw, ch);
    } else {
      const grad = ctx.createRadialGradient(cw * 0.5, ch * 0.5, 30, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.7);
      grad.addColorStop(0, "#3b9296");
      grad.addColorStop(1, "#1e616e");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
    }

    // Subtle warm cartographic vignette
    const vig = ctx.createRadialGradient(cw * 0.5, ch * 0.48, Math.min(cw, ch) * 0.28, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.68);
    vig.addColorStop(0, "rgba(255, 248, 224, 0.03)");
    vig.addColorStop(0.76, "rgba(8, 46, 56, 0.06)");
    vig.addColorStop(1, "rgba(6, 34, 44, 0.30)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cw, ch);

    // Subtle sunlit water glints
    if (!reducedMotion) {
      ctx.save();
      for (const s of shimmers) {
        const tw = 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
        const alpha = 0.06 + tw * 0.18;
        const sx = s.nx * cw + Math.sin(time * 0.45 + s.phase) * 4;
        const sy = s.ny * ch;
        ctx.strokeStyle = `rgba(235, 253, 250, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(sx - s.w * 0.5, sy);
        ctx.quadraticCurveTo(sx, sy - 2, sx + s.w * 0.5, sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Two drifting wave fields produce narrow caustic bands in the shallows.
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (let j = 0; j < 36; j++) {
      const x = ((j * 173 + time * 4) % (cw + 150)) - 100;
      const y = (j * 97) % ch;
      ctx.lineWidth = 1 + Math.cos(j + time) * 0.6;
      ctx.strokeStyle = "rgba(192,252,224,.22)";
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) {
        const dy = 3 * Math.sin(k * 0.7 + time + j) + 5 * Math.sin(k * 0.4 - time * 0.8);
        ctx.lineTo(x + k * 7, y + dy);
      }
      ctx.stroke();
    }
    const sun = ctx.createRadialGradient(cw * 0.8, 0, 2, cw * 0.8, 0, cw * 0.65);
    sun.addColorStop(0, "#ffe5a072");
    sun.addColorStop(1, "#9affd100");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }

  function drawGulls(time) {
    ctx.save();
    ctx.strokeStyle = "#fffae8";
    ctx.lineWidth = 1.6;
    ctx.shadowColor = "#113c45aa";
    ctx.shadowOffsetY = 3;
    for (let i = 0; i < 5; i++) {
      const x = ((time * 19 + i * 18) % (cw + 80)) - 40;
      const y = ch * 0.11 + Math.sin(x / 71) * 11 + Math.abs(2 - i) * 10;
      const wing = 2 + Math.sin(i + time * 4) * 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 6, y - wing);
      ctx.quadraticCurveTo(x - 2, y - 4, x, y);
      ctx.quadraticCurveTo(x + 2, y - 4, x + 6, y - wing);
      ctx.stroke();
    }
    ctx.restore();
  }

  function traceLoop() {
    const { path, life, maxLife } = cycleFlash;
    const progress = 1 - life / maxLife;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    const edges = [...cycleFlash.loopEdges];
    for (let i = 0; i < path.length; i++) {
      const a = layoutNodes[path[i]],
        b = layoutNodes[path[(i + 1) % path.length]];
      const c = edgeCurves[edges[i]];
      if (i === 0) ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.cx, c.cy, b.x, b.y);
    }
    ctx.closePath();
    ctx.lineWidth = 12;
    ctx.strokeStyle = "#d516414d";
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#bd1438";
    ctx.stroke();
    ctx.setLineDash([14, 16]);
    ctx.lineDashOffset = -progress * 184;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#ffe2d4";
    ctx.stroke();
    ctx.restore();
  }

  function drawSailboats(time) {
    if (reducedMotion) return;
    ctx.save();
    for (const b of boats) {
      const ang = time * b.speed + b.phase;
      const x = b.nx * cw + Math.cos(ang) * (b.rx * cw);
      const y = b.ny * ch + Math.sin(ang) * (b.ry * ch);
      const vx = -Math.sin(ang) * b.speed;
      const dir = vx >= 0 ? 1 : -1;
      const bob = Math.sin(time * 3.0 + b.phase) * 1.2;

      ctx.save();
      ctx.translate(x, y + bob);
      const sc = cw < 520 ? 0.82 : 1;
      ctx.scale(sc, sc);

      ctx.strokeStyle = "rgba(232, 252, 252, 0.34)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-dir * 6, 3);
      ctx.lineTo(-dir * 16, 0.8);
      ctx.moveTo(-dir * 6, 3.5);
      ctx.lineTo(-dir * 14, 5.8);
      ctx.stroke();

      ctx.fillStyle = "rgba(7, 45, 55, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 5, 6.8, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#7c4922";
      ctx.beginPath();
      ctx.moveTo(-dir * 6, 2.4);
      ctx.lineTo(dir * 7, 2.4);
      ctx.lineTo(dir * 4.2, 4.9);
      ctx.lineTo(-dir * 4.6, 4.9);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = b.tint;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.lineTo(0, -9.8);
      ctx.quadraticCurveTo(dir * 6, -3.6, dir * 5.2, 1.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawCandidateRoute(ei, curve, time) {
    const isHover = hoverEdge === ei;
    const isCycleRejected = cycleFlash && cycleFlash.rejectedEi === ei;
    const wobble =
      isCycleRejected && !reducedMotion
        ? Math.sin((1 - cycleFlash.life / cycleFlash.maxLife) * Math.PI * 8) * 3.8 * (cycleFlash.life / cycleFlash.maxLife)
        : 0;

    ctx.save();
    if (wobble) ctx.translate(wobble, wobble * 0.35);

    ctx.beginPath();
    ctx.moveTo(curve.ax, curve.ay + 2);
    ctx.quadraticCurveTo(curve.cx, curve.cy + 2, curve.bx, curve.by + 2);
    ctx.strokeStyle = "rgba(7, 45, 55, 0.34)";
    ctx.lineWidth = isHover ? 5.2 : 3.4;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = isHover && !reducedMotion ? -time * 22 : 0;
    ctx.stroke();

    if (isCycleRejected) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 9);
      ctx.beginPath();
      ctx.moveTo(curve.ax, curve.ay);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
      ctx.strokeStyle = `rgba(255, 90, 68, ${(0.42 * pulse).toFixed(3)})`;
      ctx.lineWidth = 13;
      ctx.setLineDash([]);
      ctx.stroke();
    } else if (isHover) {
      ctx.beginPath();
      ctx.moveTo(curve.ax, curve.ay);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
      ctx.strokeStyle = "rgba(255, 224, 130, 0.35)";
      ctx.lineWidth = 11;
      ctx.setLineDash([]);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(curve.ax, curve.ay);
    ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
    ctx.strokeStyle = isCycleRejected ? "#ff624a" : isHover ? "#ffe28a" : "rgba(250, 242, 220, 0.86)";
    ctx.lineWidth = isCycleRejected ? 3.3 : isHover ? 3.1 : 2.3;
    ctx.lineCap = "round";
    ctx.setLineDash([6, 7]);
    ctx.lineDashOffset = isHover && !reducedMotion ? -time * 22 : 0;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawTimberBridge(ei, curve, progress, time) {
    const isHover = hoverEdge === ei;
    const inCycle = cycleFlash && cycleFlash.loopEdges.has(ei);
    const cycleFrac = inCycle ? cycleFlash.life / cycleFlash.maxLife : 0;
    const wobble = inCycle && !reducedMotion ? Math.sin((1 - cycleFrac) * Math.PI * 8) * 3.4 * cycleFrac : 0;

    const p = Math.min(1, Math.max(0.02, progress));
    const eased = 1 - (1 - p) ** 2;

    const halfW = cw < 520 ? 6.8 : 8.2;
    const plankStep = cw < 520 ? 6.5 : 7.4;
    const totalPlanks = Math.max(4, Math.ceil(curve.span / plankStep));

    ctx.save();
    if (wobble) ctx.translate(wobble, wobble * 0.4);

    // Water reflection shadow
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) * eased;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const wave = reducedMotion ? 0 : Math.sin(time * 2.5 + i * 0.7) * 1.0;
      if (i === 0) ctx.moveTo(pt.x + 2.5, pt.y + 8 + wave);
      else ctx.lineTo(pt.x + 2.5, pt.y + 8 + wave);
    }
    ctx.strokeStyle = "rgba(6, 44, 54, 0.34)";
    ctx.lineWidth = halfW * 2.05;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    if (inCycle || isHover || victoryGlow > 0.02) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * eased;
        const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      if (inCycle) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 9);
        ctx.strokeStyle = `rgba(255, 86, 62, ${(0.62 * pulse * cycleFrac).toFixed(3)})`;
        ctx.lineWidth = halfW * 2 + 12;
      } else if (isHover) {
        ctx.strokeStyle = "rgba(255, 224, 146, 0.48)";
        ctx.lineWidth = halfW * 2 + 9;
      } else {
        const shimmer = 0.55 + 0.45 * Math.sin(time * 3.2 + ei);
        ctx.strokeStyle = `rgba(255, 226, 132, ${(0.28 * victoryGlow * shimmer).toFixed(3)})`;
        ctx.lineWidth = halfW * 2 + 9;
      }
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.restore();
    }

    // Stringer beams
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * eased;
        const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const nx = -tg.y * (halfW - 1.4) * side;
        const ny = tg.x * (halfW - 1.4) * side;
        if (i === 0) ctx.moveTo(pt.x + nx, pt.y + ny + 1.6);
        else ctx.lineTo(pt.x + nx, pt.y + ny + 1.6);
      }
      ctx.strokeStyle = "#4d2e14";
      ctx.lineWidth = 2.9;
      ctx.stroke();
    }

    // Individual wooden planks with tactile spring-pop drop-in wave
    const plankTones = ["#d6a465", "#c48e4f", "#ce995a", "#bc8546"];
    for (let i = 0; i <= totalPlanks; i++) {
      const t = i / totalPlanks;
      if (t > eased) break;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const ang = Math.atan2(tg.y, tg.x);
      // Tactile Townscaper-style elastic pop on the leading edge of newly placed planks
      const leadDist = Math.max(0, 1 - Math.abs(eased - t) * 4.5);
      const pop = p < 0.99 && !reducedMotion ? 1 + Math.sin(leadDist * Math.PI) * 0.24 : 1;

      ctx.save();
      const lift = reducedMotion ? 0 : 13 * Math.pow(Math.max(0, 1 - (p - t * 0.76) * 5), 2);
      ctx.translate(pt.x, pt.y - lift);
      ctx.rotate(ang + lift * 0.015);
      ctx.scale(pop, pop);
      ctx.fillStyle = inCycle ? "#e98a6f" : plankTones[i % plankTones.length];
      ctx.strokeStyle = "#533116";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.roundRect(-plankStep * 0.46, -halfW, plankStep * 0.92, halfW * 2, 1.1);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "rgba(255, 241, 206, 0.36)";
      ctx.fillRect(-1.5, -halfW + 1, 1.4, halfW * 2 - 2);
      ctx.restore();
    }

    // Timber handrails
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * eased;
        const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const nx = -tg.y * (halfW + 0.35) * side;
        const ny = tg.x * (halfW + 0.35) * side;
        if (i === 0) ctx.moveTo(pt.x + nx, pt.y + ny - 1.1);
        else ctx.lineTo(pt.x + nx, pt.y + ny - 1.1);
      }
      ctx.strokeStyle = inCycle ? "#b93322" : "#6c421d";
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.strokeStyle = inCycle ? "#ff9e86" : "#e8be7d";
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawWeightMedallion(ei, edge, curve, built, time) {
    const active = cycleFlash?.loopEdges.has(ei);
    const r = layoutScale().medR - (built ? 1.5 : 0);
    const scale = 1 + edgeHoverAmt[ei] * 0.14 + (built ? Math.sin(edgeProgress[ei] * Math.PI) * 0.22 : 0);
    ctx.save();
    ctx.translate(curve.mid.x, curve.mid.y);
    ctx.scale(scale, scale);
    if (bargain === ei && !cycleFlash) {
      ctx.beginPath();
      ctx.arc(0, 0, r + 5 + 2 * Math.sin(3 * time), 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff1ac";
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 2, r + 1, 0, Math.PI * 2);
    ctx.fillStyle = "#06344085";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = active ? "#be1739" : built ? "#165351" : "#fffae9";
    ctx.strokeStyle = built || active ? "#ffecae" : "#90653d";
    ctx.lineWidth = 1.6;
    ctx.fill();
    ctx.stroke();
    ctx.font = "700 14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = built || active ? "#fff" : "#393027";
    ctx.fillText(edge.w, 0, 0.5);
    ctx.restore();
  }

  function drawIsland(node, idx, isLinked, time) {
    const { baseIslandW, compact } = layoutScale();
    const spriteEntry = islandSprites[node.sprite % islandSprites.length];
    const meta = spriteEntry.meta;
    const drawW = baseIslandW * node.scale * meta.scaleBias;
    const drawH = drawW * meta.ratio;
    const spriteY = node.y - drawH * 0.14;
    const foamPulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 2.0 + idx * 1.4);

    ctx.save();

    // 1. Shallow reef & warm bathymetric contact shadow under island base
    const reefGrad = ctx.createRadialGradient(node.x, node.y + drawH * 0.1, drawW * 0.1, node.x, node.y + drawH * 0.1, drawW * 0.58);
    reefGrad.addColorStop(0, "rgba(10, 44, 52, 0.44)");
    reefGrad.addColorStop(0.62, "rgba(96, 214, 206, 0.20)");
    reefGrad.addColorStop(1, "rgba(96, 214, 206, 0)");
    ctx.fillStyle = reefGrad;
    ctx.beginPath();
    ctx.ellipse(node.x, node.y + drawH * 0.1, drawW * 0.56, drawH * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Soft animated coastal ripple rings around island shoreline
    for (let ring = 0; ring < 3; ring++) {
      const phase = reducedMotion ? (ring === 0 ? 0.38 : 0.72) : (time * 0.48 + idx * 0.37 + ring / 3) % 1;
      const rx = drawW * (0.39 + phase * 0.27);
      const ry = drawH * (0.22 + phase * 0.18);
      const alpha = Math.sin(phase * Math.PI) * 0.65;
      ctx.strokeStyle = `rgba(244, 253, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 3 - phase * 2;
      ctx.setLineDash([10, 7, 5, 8]);
      ctx.lineDashOffset = idx * 14 + ring * 18;
      ctx.beginPath();
      ctx.ellipse(node.x, node.y + drawH * 0.1, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 3. Distinct handcrafted alpha-keyed Ghibli island sprite
    if (spriteEntry.ready) {
      ctx.save();
      ctx.translate(node.x, spriteY);
      if (node.flip) ctx.scale(-1, 1);
      if (node.sprite === 1) {
        // Clip the stationary sails and mount the rotor on the painted mill.
        ctx.scale(drawW / 360, drawH / 300);
        ctx.translate(-180, -150);
        ctx.save();
        ctx.clip(new Path2D("M0 154H150L165 77L205 42L240 88L226 153H360V300H0Z"));
        ctx.drawImage(spriteEntry.img, 0, 0);
        ctx.restore();
        ctx.translate(172, 81);
        ctx.rotate(time * 0.74);
        for (let blade = 0; blade < 4; blade++) {
          ctx.rotate(Math.PI / 2);
          ctx.fillStyle = "#f6d89f";
          ctx.strokeStyle = "#704424";
          ctx.lineWidth = 4;
          ctx.fillRect(17, -6, 61, 16);
          ctx.strokeRect(17, -6, 61, 16);
          ctx.fillStyle = "#754624";
          ctx.fillRect(0, -7, 84, 5);
          ctx.fillRect(39, -6, 2, 16);
          ctx.fillRect(58, -6, 2, 16);
        }
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.drawImage(spriteEntry.img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = "#5c9e52";
      ctx.beginPath();
      ctx.ellipse(node.x, node.y, drawW * 0.36, drawH * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Warm island lantern halo (at custom architectural spot for each sprite)
    const lx = node.x + (node.flip ? -meta.glowX : meta.glowX) * drawW;
    const ly = spriteY + meta.glowY * drawH;
    const glowR = (isLinked ? 18 : 11) + foamPulse * 3.5 + victoryGlow * 9;
    const lanGrad = ctx.createRadialGradient(lx, ly, 1, lx, ly, glowR);
    lanGrad.addColorStop(0, isLinked || solved ? "rgba(255, 245, 190, 0.82)" : "rgba(255, 232, 160, 0.38)");
    lanGrad.addColorStop(0.45, isLinked || solved ? "rgba(255, 206, 94, 0.32)" : "rgba(255, 206, 94, 0.12)");
    lanGrad.addColorStop(1, "rgba(255, 206, 94, 0)");
    ctx.fillStyle = lanGrad;
    ctx.beginPath();
    ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
    ctx.fill();

    const by = node.y + drawH * 0.41;
    ctx.beginPath();
    ctx.roundRect(node.x - 11, by - 8, 22, 17, 5);
    ctx.fillStyle = isLinked ? "#075246" : "#103b42e0";
    ctx.fill();
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff7dc";
    ctx.fillText(node.id, node.x, by);
    ctx.restore();
  }

  function drawEffects() {
    ctx.save();
    for (const r of ripples) {
      const f = r.life / r.maxLife;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = f * 0.85;
      ctx.lineWidth = 2.0 * f + 0.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r, r.r * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    for (const p of particles) {
      const f = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = f;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.5 + 0.5 * f), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    for (const f of fireflies) {
      const frac = Math.max(0, f.life / f.maxLife);
      const alpha = Math.min(1, frac * 2.2) * (0.65 + 0.35 * Math.sin(f.wobble * 6));
      const glowR = f.r * 2.5;
      const g = ctx.createRadialGradient(f.x, f.y, 0.3, f.x, f.y, glowR);
      g.addColorStop(0, `rgba(255, 253, 228, ${alpha.toFixed(3)})`);
      g.addColorStop(0.38, `rgba(255, 212, 96, ${(alpha * 0.62).toFixed(3)})`);
      g.addColorStop(1, "rgba(255, 196, 68, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderFrame(time) {
    if (!cw || !ch) return;
    const lv = currentLevel();
    const linkedNodes = new Set();
    builtEdges.forEach((ei) => {
      linkedNodes.add(lv.edges[ei].u);
      linkedNodes.add(lv.edges[ei].v);
    });

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    if (shakeMag > 0.1 && !reducedMotion) {
      ctx.translate((Math.random() - 0.5) * shakeMag * 2, (Math.random() - 0.5) * shakeMag * 1.4);
    }

    if (reducedMotion) time = 0;
    drawOceanBackdrop(time);
    drawSailboats(time);

    for (let i = 0; i < lv.edges.length; i++) {
      if (!builtEdges.has(i)) drawCandidateRoute(i, edgeCurves[i], time);
    }
    for (let i = 0; i < lv.edges.length; i++) {
      if (builtEdges.has(i)) drawTimberBridge(i, edgeCurves[i], edgeProgress[i], time);
    }

    if (cycleFlash) traceLoop();
    const sortedIslands = layoutNodes.map((node, idx) => ({ node, idx })).sort((a, b) => a.node.y - b.node.y);
    for (const { node, idx } of sortedIslands) {
      drawIsland(node, idx, linkedNodes.has(idx), time);
    }

    for (let i = 0; i < lv.edges.length; i++) {
      drawWeightMedallion(i, lv.edges[i], edgeCurves[i], builtEdges.has(i), time);
    }

    drawGulls(time);
    drawEffects();
    ctx.restore();
  }

  // ---- IntersectionObserver + Visibility-Gated 60fps Loop ----
  let rafId = 0;
  let lastTs = performance.now();
  let fireflyAccum = 0;
  let inView = true;
  let destroyed = false;

  function tick(now) {
    rafId = 0;
    if (destroyed || !inView || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const time = now * 0.001;
    const lv = currentLevel();

    for (let i = 0; i < lv.edges.length; i++) {
      if (builtEdges.has(i)) {
        edgeProgress[i] = reducedMotion ? 1 : Math.min(1, edgeProgress[i] + dt * 2.45);
      } else {
        edgeProgress[i] = reducedMotion ? 0 : Math.max(0, edgeProgress[i] - dt * 6);
      }
      const targetHover = hoverEdge === i ? 1 : 0;
      edgeHoverAmt[i] += (targetHover - edgeHoverAmt[i]) * Math.min(1, dt * 14);
    }

    if (cycleFlash) {
      cycleFlash.life -= dt;
      if (cycleFlash.life <= 0) cycleFlash = null;
    }

    if (shakeMag > 0.05) {
      shakeMag *= Math.pow(0.0018, dt);
    } else {
      shakeMag = 0;
    }

    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) hideBanner();
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.life -= dt;
      const t = 1 - r.life / r.maxLife;
      r.r = 6 + (r.maxR - 6) * (1 - Math.pow(1 - t, 2));
      if (r.life <= 0) ripples.splice(i, 1);
    }

    if (solved) {
      if (celebration > 0 && !reducedMotion) {
        const beat = Math.floor(celebration * 4);
        celebration -= dt;
        if (Math.floor(celebration * 4) !== beat) {
          const node = layoutNodes[beat % lv.nodes.length];
          spawnRipple(node.x, node.y, "#fff0af", 70);
          spawnSplash(node.x, node.y - 16, 14, ["#ffcf72", "#fffaca", "#bcf5ea"]);
        }
      }
      victoryGlow = Math.min(1, victoryGlow + dt * 2.2);
      if (!reducedMotion) {
        fireflyAccum += dt;
        if (fireflyAccum > 0.18 && fireflies.length < 40) {
          fireflyAccum = 0;
          const n = layoutNodes[Math.floor(Math.random() * layoutNodes.length)];
          if (n) spawnFirefly(n);
        }
      }
    }

    for (let i = fireflies.length - 1; i >= 0; i--) {
      const f = fireflies[i];
      f.wobble += dt * 2.4;
      f.x += (f.vx + Math.sin(f.wobble) * 14) * dt;
      f.y += f.vy * dt;
      f.life -= dt;
      if (f.life <= 0) fireflies.splice(i, 1);
    }

    renderFrame(time);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || rafId || !inView || document.hidden) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resizeCanvas()) : null;
  if (ro) ro.observe(stageEl);

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            inView = entries.some((e) => e.isIntersecting);
            if (inView) startLoop();
            else stopLoop();
          },
          { threshold: 0.02 }
        )
      : null;
  if (io) io.observe(root);

  const onVisChange = () => {
    if (document.hidden) stopLoop();
    else if (inView) startLoop();
  };
  document.addEventListener("visibilitychange", onVisChange);

  loadLevel(0);
  resizeCanvas();
  startLoop();

  return function cleanup() {
    destroyed = true;
    stopLoop();
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    document.removeEventListener("visibilitychange", onVisChange);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("click", onPointerDown);
    undoBtn.removeEventListener("click", onUndoClick);
    resetBtn.removeEventListener("click", onResetClick);
    muteBtn.removeEventListener("click", onMuteClick);
    nextBtn.removeEventListener("click", onNextClick);
    dotListeners.forEach(({ btn, fn }) => btn.removeEventListener("click", fn));
    window.removeEventListener("keydown", onKeyDown);
    audio.close();
    container.innerHTML = "";
  };
}
