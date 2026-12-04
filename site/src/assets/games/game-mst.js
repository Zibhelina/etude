// ARCHIPELAGO MST — Cozy Hand-Painted Maritime Cartography Puzzle (Kruskal's Minimum Spanning Tree)
// Self-contained ES module: export function mountGame(container, { pt, assetBase }) -> cleanup()

const STYLE_ID = "gm-mst-style";

const CSS = `
.gm-mst-root {
  --parchment-top: #f7efdc;
  --parchment-bot: #e9d9b7;
  --parchment-card: #faf3e3;
  --ink: #2c1e12;
  --ink-muted: #6c553b;
  --brass: #b88433;
  --brass-hi: #e7c171;
  --brass-dark: #7d5418;
  --sea-deep: #0c4d5b;
  --sea-mid: #167a8a;
  --emerald: #26734d;
  --coral: #c94732;
  --wood: #5e3b1e;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(180deg, #1b424d 0%, #0d3b47 100%);
  border: 2px solid #9d7132;
  box-shadow:
    0 14px 36px rgba(15, 32, 38, 0.28),
    inset 0 1px 0 rgba(255, 241, 206, 0.45);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--ink);
  user-select: none;
  -webkit-user-select: none;
}

.gm-mst-root *, .gm-mst-root *::before, .gm-mst-root *::after {
  box-sizing: border-box;
}

/* --- Top Nautical Parchment & Brass Ribbon --- */
.gm-mst-ribbon {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 9px 14px;
  background:
    radial-gradient(ellipse at 18% 0%, rgba(255, 252, 242, 0.85), transparent 60%),
    linear-gradient(180deg, var(--parchment-top) 0%, var(--parchment-bot) 100%);
  border-bottom: 2px solid var(--brass);
  box-shadow:
    inset 0 -1px 0 rgba(255, 247, 224, 0.7),
    0 3px 10px rgba(8, 36, 44, 0.24);
  z-index: 3;
}

.gm-mst-ribbon::before,
.gm-mst-ribbon::after {
  content: "";
  position: absolute;
  top: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  transform: translateY(-50%);
  background: radial-gradient(circle at 35% 35%, #f5dc99, #8d5f1d);
  box-shadow: 0 1px 1px rgba(44, 30, 18, 0.35);
  pointer-events: none;
}
.gm-mst-ribbon::before { left: 5px; }
.gm-mst-ribbon::after { right: 5px; }

.gm-mst-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding-left: 4px;
}

.gm-mst-crest {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: radial-gradient(circle at 32% 28%, #f8e1a2 0%, #c68e35 65%, #7e5316 100%);
  border: 1.5px solid #6b4512;
  box-shadow: inset 0 1px 2px rgba(255, 250, 232, 0.75), 0 2px 4px rgba(44, 30, 18, 0.25);
  display: grid;
  place-items: center;
  color: #3a230b;
}

.gm-mst-title-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.gm-mst-kicker {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: var(--brass-dark);
  line-height: 1.1;
}

.gm-mst-level-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.gm-mst-level-title {
  margin: 0;
  font-family: "Fraunces", "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink);
  line-height: 1.15;
  white-space: nowrap;
}

.gm-mst-level-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.gm-mst-dot {
  appearance: none;
  border: 1px solid rgba(125, 84, 24, 0.45);
  background: rgba(255, 250, 238, 0.7);
  color: var(--ink-muted);
  font-family: "Fraunces", Georgia, serif;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 999px;
  cursor: pointer;
  transition: transform 0.14s ease, background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.gm-mst-dot:hover {
  background: #fff8e6;
  border-color: var(--brass);
  transform: translateY(-1px);
}

.gm-mst-dot[data-active="true"] {
  background: linear-gradient(180deg, #cf983e 0%, #9b6a1e 100%);
  color: #fffaf0;
  border-color: #6b4512;
  box-shadow: inset 0 1px 0 rgba(255, 243, 209, 0.55);
}

.gm-mst-dot[data-solved="true"]::after {
  content: " ★";
  color: #ffe28a;
  font-size: 9px;
}
.gm-mst-dot[data-solved="true"]:not([data-active="true"])::after {
  color: #b77e1d;
}

/* --- Brass Ledger & Controls --- */
.gm-mst-hud {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  padding-right: 4px;
}

.gm-mst-ledger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 9px;
  background: linear-gradient(180deg, #fdf8eb 0%, #f1e3c4 100%);
  border: 1.5px solid rgba(145, 99, 32, 0.58);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 1px 2px rgba(44, 30, 18, 0.12);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.gm-mst-ledger-icon {
  display: inline-flex;
  align-items: center;
  color: var(--brass-dark);
}

.gm-mst-ledger-val {
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-weight: 700;
  font-size: 13.5px;
  color: var(--ink);
}

.gm-mst-ledger-sub {
  font-size: 11px;
  color: var(--ink-muted);
  font-weight: 600;
}

.gm-mst-ledger[data-state="optimal"] {
  background: linear-gradient(180deg, #e7f6ec 0%, #cdebd7 100%);
  border-color: #2f8558;
}
.gm-mst-ledger[data-state="optimal"] .gm-mst-ledger-val,
.gm-mst-ledger[data-state="optimal"] .gm-mst-ledger-icon {
  color: #1f6440;
}

.gm-mst-ledger[data-state="over"] {
  background: linear-gradient(180deg, #fdece5 0%, #f8d4c8 100%);
  border-color: #c94732;
}
.gm-mst-ledger[data-state="over"] .gm-mst-ledger-val,
.gm-mst-ledger[data-state="over"] .gm-mst-ledger-icon {
  color: #a9321e;
}

.gm-mst-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1.5px solid rgba(133, 90, 29, 0.55);
  background: linear-gradient(180deg, #fcf6e7 0%, #ead8b2 100%);
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.78), 0 1px 2px rgba(44, 30, 18, 0.14);
  transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}

.gm-mst-btn:hover:not(:disabled) {
  background: linear-gradient(180deg, #fffaf0 0%, #f3e4c2 100%);
  border-color: var(--brass-dark);
  transform: translateY(-1px);
}

.gm-mst-btn:active:not(:disabled) {
  transform: translateY(0);
}

.gm-mst-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.gm-mst-btn-icon {
  width: 30px;
  padding: 0;
}

.gm-mst-btn[data-muted="true"] {
  color: var(--ink-muted);
  background: linear-gradient(180deg, #efe5cf 0%, #dfd0af 100%);
}

/* --- Canvas Stage --- */
.gm-mst-stage {
  position: relative;
  width: 100%;
  background: #106c7a;
  overflow: hidden;
  line-height: 0;
}

.gm-mst-canvas {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 960 / 480;
  cursor: default;
  touch-action: manipulation;
}

/* --- Floating Cartographer Banner (Cycle Warning / Over-Budget) --- */
.gm-mst-banner {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translate(-50%, 14px);
  max-width: calc(100% - 28px);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 11px;
  background: linear-gradient(180deg, #fdf6e6 0%, #f0e0be 100%);
  border: 1.5px solid var(--brass);
  box-shadow: 0 8px 24px rgba(10, 34, 42, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.85);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease, transform 0.22s cubic-bezier(0.2, 0.9, 0.25, 1);
  z-index: 4;
}

.gm-mst-banner[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0);
}

.gm-mst-banner[data-kind="cycle"] {
  background: linear-gradient(180deg, #fff2ed 0%, #fad8cc 100%);
  border-color: #c94732;
  color: #6a1d10;
}

.gm-mst-banner[data-kind="over"] {
  background: linear-gradient(180deg, #fff7e6 0%, #f7e3b5 100%);
  border-color: #b7791f;
  color: #55350a;
}

.gm-mst-banner-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--brass);
}
.gm-mst-banner[data-kind="cycle"] .gm-mst-banner-dot {
  background: #d8432b;
  box-shadow: 0 0 0 3px rgba(216, 67, 43, 0.22);
}
.gm-mst-banner[data-kind="over"] .gm-mst-banner-dot {
  background: #c78117;
  box-shadow: 0 0 0 3px rgba(199, 129, 23, 0.22);
}

/* --- Sculpted Victory Wax-Seal Stamp --- */
.gm-mst-victory {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translate(-50%, 18px) scale(0.94);
  width: min(490px, calc(100% - 24px));
  padding: 10px 15px;
  border-radius: 13px;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(255, 252, 238, 0.95), transparent 70%),
    linear-gradient(180deg, #fbf3de 0%, #ecd9ae 100%);
  border: 2px solid #b57f28;
  box-shadow:
    0 14px 34px rgba(8, 30, 38, 0.48),
    0 0 0 3px rgba(246, 217, 140, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.3s ease, transform 0.34s cubic-bezier(0.2, 0.95, 0.28, 1.05);
  z-index: 5;
  line-height: 1.3;
}

.gm-mst-victory[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0) scale(1);
  pointer-events: auto;
}

.gm-mst-stamp-badge {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.gm-mst-stamp-seal {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #1f5e3e;
  text-transform: uppercase;
}

.gm-mst-stamp-star {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #ffe696, #c68824);
  color: #4b2d06;
  font-size: 11px;
  box-shadow: 0 1px 3px rgba(44, 30, 18, 0.28);
  flex: 0 0 auto;
}

.gm-mst-stamp-sub {
  font-size: 12px;
  color: #5b432a;
  font-weight: 500;
}

.gm-mst-next-btn {
  appearance: none;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 14px;
  border-radius: 10px;
  border: 1.5px solid #6b4310;
  background: linear-gradient(180deg, #d79e3f 0%, #a56e1d 100%);
  color: #fffbf0;
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 241, 198, 0.65), 0 3px 8px rgba(44, 30, 18, 0.28);
  transition: transform 0.14s ease, filter 0.14s ease;
  white-space: nowrap;
}

.gm-mst-next-btn:hover {
  filter: brightness(1.07);
  transform: translateY(-1px);
}

/* --- Subtle Cartographer's Footer Strip --- */
.gm-mst-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  background: linear-gradient(180deg, #efe2c4 0%, #e4d2ac 100%);
  border-top: 1.5px solid rgba(154, 108, 41, 0.55);
  font-size: 11.5px;
  color: var(--ink-muted);
}

.gm-mst-hint {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-weight: 500;
}

.gm-mst-hint-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(255, 250, 238, 0.85);
  border: 1px solid rgba(145, 99, 32, 0.4);
  font-family: "Fraunces", Georgia, serif;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--ink);
  flex: 0 0 auto;
}

.gm-mst-rule-tag {
  font-family: "Fraunces", Georgia, serif;
  font-style: italic;
  font-size: 11.5px;
  color: #6b4e2b;
  white-space: nowrap;
}

/* --- Responsive Mobile Craft (360px+) --- */
@media (max-width: 640px) {
  .gm-mst-ribbon {
    padding: 8px 10px;
    gap: 6px 8px;
  }
  .gm-mst-ribbon::before,
  .gm-mst-ribbon::after {
    display: none;
  }
  .gm-mst-brand {
    padding-left: 0;
    width: 100%;
    justify-content: flex-start;
  }
  .gm-mst-title-group {
    flex: 1 1 auto;
  }
  .gm-mst-level-row {
    width: 100%;
    justify-content: space-between;
  }
  .gm-mst-crest {
    width: 26px;
    height: 26px;
  }
  .gm-mst-level-title {
    font-size: 14.5px;
  }
  .gm-mst-hud {
    width: 100%;
    justify-content: space-between;
    padding-right: 0;
    gap: 5px;
  }
  .gm-mst-ledger {
    padding: 3px 7px;
    font-size: 11px;
    gap: 4px;
  }
  .gm-mst-ledger-val {
    font-size: 12.5px;
  }
  .gm-mst-btn {
    height: 27px;
    padding: 0 7px;
    font-size: 11px;
  }
  .gm-mst-btn-icon {
    width: 27px;
  }
  .gm-mst-btn-label {
    display: none;
  }
  .gm-mst-stage {
    background: #106c7a;
  }
  .gm-mst-banner {
    bottom: 8px;
    padding: 6px 10px;
    font-size: 11px;
  }
  .gm-mst-victory {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    bottom: 8px;
    padding: 10px 12px;
  }
  .gm-mst-next-btn {
    justify-content: center;
    padding: 8px 12px;
    font-size: 12px;
  }
  .gm-mst-footer {
    padding: 6px 10px;
    font-size: 10.5px;
  }
  .gm-mst-rule-tag {
    display: none;
  }
}
`;

// Verified planar levels with exact Kruskal optimal MST sums (14, 16, 18)
const LEVELS = [
  {
    id: 0,
    numeral: "I",
    titleEn: "I · Emerald Bay",
    titlePt: "I · Baía Esmeralda",
    optimal: 14,
    nodes: [
      { id: "A", x: 142, y: 240, scale: 1.00, flip: false },
      { id: "B", x: 345, y: 114, scale: 0.96, flip: true },
      { id: "C", x: 355, y: 366, scale: 0.98, flip: false },
      { id: "D", x: 605, y: 114, scale: 1.02, flip: false },
      { id: "E", x: 605, y: 366, scale: 0.95, flip: true },
      { id: "F", x: 818, y: 240, scale: 1.03, flip: true },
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
    titleEn: "II · Lantern Atoll",
    titlePt: "II · Atol das Lanternas",
    optimal: 16,
    nodes: [
      { id: "A", x: 142, y: 234, scale: 0.98, flip: false },
      { id: "B", x: 340, y: 108, scale: 0.94, flip: true },
      { id: "C", x: 670, y: 114, scale: 1.00, flip: false },
      { id: "D", x: 485, y: 248, scale: 1.05, flip: true },
      { id: "E", x: 325, y: 380, scale: 0.96, flip: false },
      { id: "F", x: 804, y: 318, scale: 1.01, flip: true },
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
    titleEn: "III · Starlight Sound",
    titlePt: "III · Estreito das Estrelas",
    optimal: 18,
    nodes: [
      { id: "A", x: 128, y: 242, scale: 0.95, flip: false },
      { id: "B", x: 310, y: 108, scale: 0.93, flip: true },
      { id: "C", x: 310, y: 376, scale: 0.96, flip: false },
      { id: "D", x: 488, y: 242, scale: 1.03, flip: false },
      { id: "E", x: 668, y: 108, scale: 0.95, flip: true },
      { id: "F", x: 668, y: 376, scale: 0.94, flip: false },
      { id: "G", x: 834, y: 242, scale: 0.98, flip: true },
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

// ---- Union-Find + Cycle Path Finder ----
function createUnionFind(n) {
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
    gain.gain.linearRampToValueAtTime(0.042, t + 0.01);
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

function computeEdgeCurve(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  // Trim endpoints cleanly at island sandy shoreline
  const trim = 44;
  const ax = a.x + ux * trim;
  const ay = a.y + uy * trim;
  const bx = b.x - ux * trim;
  const by = b.y - uy * trim;
  // Gentle upward-biased suspension bow
  let nx = -uy;
  let ny = ux;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const arch = Math.min(14, dist * 0.042);
  const cx = (ax + bx) * 0.5 + nx * arch;
  const cy = (ay + by) * 0.5 + ny * arch;
  const mid = quadPoint(ax, ay, cx, cy, bx, by, 0.5);
  return { ax, ay, bx, by, cx, cy, mid, dist, span: Math.max(20, dist - trim * 2) };
}

function distToCurve(curve, px, py) {
  // Fast sampled distance to quadratic Bezier (sufficient for hit testing)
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

// ---- Main ES Module Export ----
export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  if (!container) return () => {};

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.dataset.gm = "mst";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const T = pt
    ? {
        kicker: "Arquipélago · Kruskal MST",
        optimal: "ótimo",
        timber: "madeiras",
        islands: "ilhas",
        undo: "Desfazer",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hintClick: "Clique numa rota pontilhada para construir uma ponte. Clique numa ponte para desmontar.",
        ruleTag: "Regra de Kruskal: menor custo, zero ciclos",
        cycleMsg: (chain, w) => `Ciclo bloqueado! ${chain} já estão ligadas — economize ${w} madeiras!`,
        overMsg: (cost, opt) => `Todas as ilhas ligadas (${cost} madeiras), mas o ótimo é ${opt}! Clique numa ponte cara para trocar.`,
        stampTitle: (opt) => `AGM ÓTIMA ★ · ${opt} MADEIRAS`,
        stampSub: (n) => `${n} ilhas ligadas pelo menor custo de Kruskal!`,
        nextBtn: "Próximo Arquipélago →",
        replayBtn: "Navegar de Novo ↻",
      }
    : {
        kicker: "Archipelago · Kruskal MST",
        optimal: "optimal",
        timber: "timber",
        islands: "islands",
        undo: "Undo",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hintClick: "Click any dotted sea route to build a timber bridge. Click a built bridge to dismantle.",
        ruleTag: "Kruskal's rule: cheapest spans, zero cycles",
        cycleMsg: (chain, w) => `Cycle! ${chain} are already linked — save ${w} timber!`,
        overMsg: (cost, opt) => `All islands linked (${cost} timber), but optimal MST is ${opt}! Click a pricey bridge to swap.`,
        stampTitle: (opt) => `OPTIMAL MST ★ · ${opt} TIMBER`,
        stampSub: (n) => `All ${n} islands linked at minimum Kruskal cost!`,
        nextBtn: "Next Archipelago →",
        replayBtn: "Sail Again ↻",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;

  // Render Bespoke Nautical Cartography Chrome
  container.innerHTML = `
    <div class="gm-mst-root" data-gm-mst>
      <header class="gm-mst-ribbon">
        <div class="gm-mst-brand">
          <div class="gm-mst-crest" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="1.5" opacity="0.65"/>
              <path d="M12 2.5L14.2 9.8L21.5 12L14.2 14.2L12 21.5L9.8 14.2L2.5 12L9.8 9.8L12 2.5Z" fill="currentColor"/>
              <circle cx="12" cy="12" r="2.2" fill="#f7e3a8"/>
            </svg>
          </div>
          <div class="gm-mst-title-group">
            <span class="gm-mst-kicker">${T.kicker}</span>
            <div class="gm-mst-level-row">
              <h3 class="gm-mst-level-title" data-el="title"></h3>
              <div class="gm-mst-level-dots" data-el="dots" role="tablist">
                ${LEVELS.map(
                  (lv, i) =>
                    `<button type="button" class="gm-mst-dot" data-lv="${i}" aria-label="${pt ? lv.titlePt : lv.titleEn}">${lv.numeral}</button>`
                ).join("")}
              </div>
            </div>
          </div>
        </div>

        <div class="gm-mst-hud">
          <div class="gm-mst-ledger" data-el="timber-ledger" title="${T.timber}">
            <span class="gm-mst-ledger-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M4 7h16M4 12h16M4 17h16M7 5v14M17 5v14"/>
              </svg>
            </span>
            <span class="gm-mst-ledger-val" data-el="timber-val">0 / 14</span>
            <span class="gm-mst-ledger-sub">${T.optimal}</span>
          </div>

          <div class="gm-mst-ledger" data-el="islands-ledger" title="${T.islands}">
            <span class="gm-mst-ledger-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="5" r="2.5"/>
                <path d="M12 7.5v12M5 13c0 4.5 3.1 7 7 7s7-2.5 7-7"/>
                <path d="M8 10h8"/>
              </svg>
            </span>
            <span class="gm-mst-ledger-val" data-el="islands-val">0 / 6</span>
          </div>

          <button type="button" class="gm-mst-btn" data-action="undo" title="${T.undo} (Z)">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>
            </svg>
            <span class="gm-mst-btn-label">${T.undo}</span>
          </button>

          <button type="button" class="gm-mst-btn" data-action="reset" title="${T.reset} (R)">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>
            </svg>
            <span class="gm-mst-btn-label">${T.reset}</span>
          </button>

          <button type="button" class="gm-mst-btn gm-mst-btn-icon" data-action="mute" aria-label="${T.mute}" title="${T.mute} (M)">
            <svg data-el="vol-on" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/>
            </svg>
            <svg data-el="vol-off" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="display:none">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>
            </svg>
          </button>
        </div>
      </header>

      <div class="gm-mst-stage">
        <canvas class="gm-mst-canvas" width="960" height="480"></canvas>

        <div class="gm-mst-banner" data-el="banner" role="status" aria-live="polite">
          <span class="gm-mst-banner-dot"></span>
          <span data-el="banner-text"></span>
        </div>

        <div class="gm-mst-victory" data-el="victory" role="status" aria-live="polite">
          <div class="gm-mst-stamp-badge">
            <div class="gm-mst-stamp-seal">
              <span class="gm-mst-stamp-star">★</span>
              <span data-el="stamp-title"></span>
            </div>
            <div class="gm-mst-stamp-sub" data-el="stamp-sub"></div>
          </div>
          <button type="button" class="gm-mst-next-btn" data-action="next"></button>
        </div>
      </div>

      <footer class="gm-mst-footer">
        <span class="gm-mst-hint">
          <span class="gm-mst-hint-key">★</span>
          <span>${T.hintClick}</span>
        </span>
        <span class="gm-mst-rule-tag">${T.ruleTag}</span>
      </footer>
    </div>
  `;

  const root = container.querySelector("[data-gm-mst]");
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
  const dotBtns = [...root.querySelectorAll(".gm-mst-dot")];

  const W = 960;
  const H = 480;
  const audio = createAudioEngine();

  // ---- Load Real Art Assets ----
  const oceanImg = new Image();
  let oceanReady = false;
  oceanImg.onload = () => {
    oceanReady = true;
  };
  oceanImg.src = `${base}mst-ocean.webp`;

  const islandImg = new Image();
  let islandReady = false;
  islandImg.onload = () => {
    islandReady = true;
  };
  islandImg.src = `${base}mst-island.webp`;

  // ---- Ambient Sea Life (Shimmer, Clouds, Miniature Sailboats) ----
  const shimmers = Array.from({ length: 28 }, (_, i) => ({
    x: 45 + ((i * 173) % (W - 90)),
    y: 42 + ((i * 97) % (H - 84)),
    w: 12 + (i % 4) * 5,
    phase: i * 0.9,
    speed: 1.2 + (i % 5) * 0.28,
  }));

  const clouds = [
    { x: 140, y: 78, s: 1.05, vx: 6.5, alpha: 0.11 },
    { x: 560, y: 185, s: 1.32, vx: 4.8, alpha: 0.09 },
    { x: 830, y: 390, s: 0.95, vx: 5.7, alpha: 0.10 },
  ];

  const boats = [
    { cx: 478, cy: 178, rx: 46, ry: 22, phase: 0.3, speed: 0.22, tint: "#fff5df" },
    { cx: 230, cy: 365, rx: 38, ry: 18, phase: 2.1, speed: -0.18, tint: "#fde7c4" },
    { cx: 745, cy: 132, rx: 34, ry: 16, phase: 4.4, speed: 0.20, tint: "#fff7e8" },
  ];

  // ---- Game State ----
  let levelIdx = 0;
  const solvedLevels = new Set();
  let builtEdges = new Set(); // edge indices
  let history = []; // stack of { type: 'add'|'remove', ei }
  let edgeCurves = [];
  let edgeProgress = []; // 0..1 animation progress per edge
  let edgeHoverAmt = []; // 0..1 smooth hover scale
  let hoverEdge = -1;
  let solved = false;
  let bannerTimer = 0;

  // Visual FX state
  let particles = [];
  let ripples = [];
  let fireflies = [];
  let shakeMag = 0;
  let cycleFlash = null; // { rejectedEi, loopEdges: Set, life, maxLife }
  let victoryGlow = 0;

  function currentLevel() {
    return LEVELS[levelIdx];
  }

  function showBanner(kind, text, duration = 3.2) {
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
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const spd = 28 + Math.random() * 58;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 18,
        gravity: 115,
        r: 2 + Math.random() * 2.4,
        color: palette[i % palette.length],
        life: 0.45 + Math.random() * 0.28,
        maxLife: 0.72,
      });
    }
  }

  function spawnRipple(x, y, color = "rgba(245, 252, 252, 0.72)", maxR = 38) {
    ripples.push({ x, y, r: 6, maxR, color, life: 0.75, maxLife: 0.75 });
  }

  function spawnBridgeSplashes(curve, isRemove = false) {
    const pal = isRemove
      ? ["#f7f2e3", "#b8edf0", "#c99555"]
      : ["#ffffff", "#d5f4f5", "#e2b169", "#c88d48"];
    [0.2, 0.5, 0.8].forEach((t) => {
      const p = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      spawnSplash(p.x, p.y, isRemove ? 5 : 7, pal);
      spawnRipple(p.x, p.y, "rgba(240, 253, 252, 0.68)", 32);
    });
  }

  function spawnFirefly(node) {
    const drawW = 114 * node.scale;
    const drawH = drawW * (343 / 420);
    const lx = node.x + (node.flip ? -0.205 : 0.205) * drawW;
    const ly = node.y - 14 - 0.355 * drawH;
    fireflies.push({
      x: lx + (Math.random() - 0.5) * 8,
      y: ly + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 20,
      vy: -(24 + Math.random() * 34),
      wobble: Math.random() * Math.PI * 2,
      r: 2.2 + Math.random() * 2.1,
      life: 1.5 + Math.random() * 1.4,
      maxLife: 2.8,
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

    const comps = uf.countComponents();
    // United count: 0 when no bridges, else (n - comps + 1) which reaches n iff single spanning tree
    const linked = builtEdges.size === 0 ? 0 : n - comps + 1;
    const allConnected = comps === 1;

    timberValEl.textContent = `${totalCost} / ${lv.optimal}`;
    islandsValEl.textContent = `${linked} / ${n}`;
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
        stampTitleEl.textContent = T.stampTitle(lv.optimal);
        stampSubEl.textContent = T.stampSub(n);
        nextBtn.textContent = levelIdx < LEVELS.length - 1 ? T.nextBtn : T.replayBtn;
        victoryEl.dataset.visible = "true";
        lv.nodes.forEach((node) => {
          for (let k = 0; k < 7; k++) spawnFirefly(node);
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
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function loadLevel(idx) {
    levelIdx = ((idx % LEVELS.length) + LEVELS.length) % LEVELS.length;
    const lv = currentLevel();
    builtEdges = new Set();
    history = [];
    edgeCurves = lv.edges.map((e) => computeEdgeCurve(lv.nodes[e.u], lv.nodes[e.v]));
    edgeProgress = lv.edges.map(() => 0);
    edgeHoverAmt = lv.edges.map(() => 0);
    hoverEdge = -1;
    solved = false;
    cycleFlash = null;
    victoryGlow = 0;
    particles = [];
    ripples = [];
    fireflies = [];
    titleEl.textContent = pt ? lv.titlePt : lv.titleEn;
    victoryEl.dataset.visible = "false";
    hideBanner();
    updateDots();
    evaluateNetwork(false);
  }

  function handleEdgeClick(ei) {
    const lv = currentLevel();
    const edge = lv.edges[ei];
    const curve = edgeCurves[ei];

    // Clicking a built bridge dismantles it cleanly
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

    // Union-Find Cycle Check before building
    const uf = createUnionFind(lv.nodes.length);
    builtEdges.forEach((bi) => {
      const e = lv.edges[bi];
      uf.union(e.u, e.v);
    });

    if (uf.find(edge.u) === uf.find(edge.v)) {
      // Redundant cycle detected! Find exact existing path
      const found = findPath(lv.nodes.length, lv.edges, builtEdges, edge.u, edge.v);
      const loopEdges = new Set(found ? found.edgePath : []);
      loopEdges.add(ei);
      const chainLabel = found
        ? found.nodePath.map((ni) => lv.nodes[ni].id).join("–")
        : `${lv.nodes[edge.u].id}–${lv.nodes[edge.v].id}`;

      cycleFlash = { rejectedEi: ei, loopEdges, life: 1.25, maxLife: 1.25 };
      shakeMag = 4.6;
      spawnRipple(curve.mid.x, curve.mid.y, "rgba(235, 82, 58, 0.85)", 48);
      spawnSplash(curve.mid.x, curve.mid.y, 10, ["#ff6e54", "#ffb570", "#fff0db"]);
      audio.playCycleError();
      showBanner("cycle", T.cycleMsg(chainLabel, edge.w), 3.6);
      return;
    }

    // Valid Kruskal step — build timber suspension bridge!
    builtEdges.add(ei);
    edgeProgress[ei] = 0.04;
    history.push({ type: "add", ei });
    cycleFlash = null;
    hideBanner();
    spawnBridgeSplashes(curve, false);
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
      edgeProgress[last.ei] = 0.04;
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
    muteBtn.setAttribute("title", `${next ? T.unmute : T.mute} (M)`);
    volOnIcon.style.display = next ? "none" : "";
    volOffIcon.style.display = next ? "" : "none";
  }

  // ---- Pointer Hit-Testing ----
  function canvasCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * W,
      y: ((ev.clientY - rect.top) / rect.height) * H,
    };
  }

  function pickEdge(px, py) {
    let bestEi = -1;
    let bestScore = Infinity;
    for (let i = 0; i < edgeCurves.length; i++) {
      const c = edgeCurves[i];
      const dm = Math.hypot(px - c.mid.x, py - c.mid.y);
      if (dm <= 25 && dm < bestScore) {
        bestScore = dm;
        bestEi = i;
        continue;
      }
      const dc = distToCurve(c, px, py);
      if (dc <= 17 && dc + 6 < bestScore) {
        bestScore = dc + 6;
        bestEi = i;
      }
    }
    return bestEi;
  }

  function onPointerMove(ev) {
    const { x, y } = canvasCoords(ev);
    const hit = pickEdge(x, y);
    hoverEdge = hit;
    canvas.style.cursor = hit >= 0 ? "pointer" : "default";
  }

  function onPointerLeave() {
    hoverEdge = -1;
    canvas.style.cursor = "default";
  }

  function onPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const { x, y } = canvasCoords(ev);
    const hit = pickEdge(x, y);
    if (hit >= 0) {
      handleEdgeClick(hit);
    }
  }

  function onKeyDown(ev) {
    if (!document.body.contains(root)) return;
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
  canvas.addEventListener("pointerdown", onPointerDown);
  undoBtn.addEventListener("click", onUndoClick);
  resetBtn.addEventListener("click", onResetClick);
  muteBtn.addEventListener("click", onMuteClick);
  nextBtn.addEventListener("click", onNextClick);
  window.addEventListener("keydown", onKeyDown);

  // ---- Canvas Drawing Routines ----
  function drawOceanBackdrop(time) {
    if (oceanReady) {
      // Gently crop into the open central turquoise bay & golden compass rose (1440x810 -> 892x446)
      const sw = oceanImg.naturalWidth * 0.62;
      const sh = oceanImg.naturalHeight * 0.55;
      const sx = (oceanImg.naturalWidth - sw) * 0.5;
      const sy = (oceanImg.naturalHeight - sh) * 0.5 + oceanImg.naturalHeight * 0.008;
      ctx.drawImage(oceanImg, sx, sy, sw, sh, 0, 0, W, H);
    } else {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, W * 0.65);
      grad.addColorStop(0, "#178998");
      grad.addColorStop(1, "#0d5c6c");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle sunlit center sheen + warm antique cartographic vignette
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, 170, W * 0.5, H * 0.5, W * 0.62);
    vig.addColorStop(0, "rgba(255, 248, 224, 0.04)");
    vig.addColorStop(0.75, "rgba(8, 46, 56, 0.06)");
    vig.addColorStop(1, "rgba(6, 36, 46, 0.34)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // Subtle animated turquoise-white water glints
    ctx.save();
    for (const s of shimmers) {
      const tw = 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
      const alpha = 0.08 + tw * 0.22;
      const dx = Math.sin(time * 0.5 + s.phase) * 5;
      ctx.strokeStyle = `rgba(232, 253, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(s.x + dx - s.w * 0.5, s.y);
      ctx.quadraticCurveTo(s.x + dx, s.y - 2.2, s.x + dx + s.w * 0.5, s.y);
      ctx.stroke();
    }
    ctx.restore();

    // Fine antique brass nautical chart inner border
    ctx.save();
    ctx.strokeStyle = "rgba(242, 217, 157, 0.32)";
    ctx.lineWidth = 1.25;
    ctx.strokeRect(11.5, 11.5, W - 23, H - 23);
    // Tiny degree ticks on the frame
    ctx.strokeStyle = "rgba(242, 217, 157, 0.25)";
    for (let x = 60; x < W - 40; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 11.5);
      ctx.lineTo(x, 16.5);
      ctx.moveTo(x, H - 11.5);
      ctx.lineTo(x, H - 16.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSailboats(time) {
    ctx.save();
    for (const b of boats) {
      const ang = time * b.speed + b.phase;
      const x = b.cx + Math.cos(ang) * b.rx;
      const y = b.cy + Math.sin(ang) * b.ry;
      const vx = -Math.sin(ang) * b.rx * b.speed;
      const dir = vx >= 0 ? 1 : -1;
      const bob = Math.sin(time * 3.1 + b.phase) * 1.4;

      ctx.save();
      ctx.translate(x, y + bob);
      // Soft V-wake ripple
      ctx.strokeStyle = "rgba(232, 252, 252, 0.36)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-dir * 7, 3);
      ctx.lineTo(-dir * 18, 0.5);
      ctx.moveTo(-dir * 7, 3.5);
      ctx.lineTo(-dir * 16, 6.2);
      ctx.stroke();

      // Hull shadow
      ctx.fillStyle = "rgba(7, 45, 55, 0.32)";
      ctx.beginPath();
      ctx.ellipse(0, 5, 7.5, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wooden hull
      ctx.fillStyle = "#7c4922";
      ctx.beginPath();
      ctx.moveTo(-dir * 6.5, 2.5);
      ctx.lineTo(dir * 7.5, 2.5);
      ctx.lineTo(dir * 4.5, 5.2);
      ctx.lineTo(-dir * 5, 5.2);
      ctx.closePath();
      ctx.fill();

      // Main crisp cream sail
      ctx.fillStyle = b.tint;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.lineTo(0, -10.5);
      ctx.quadraticCurveTo(dir * 6.5, -4, dir * 5.8, 1.8);
      ctx.closePath();
      ctx.fill();

      // Secondary jib sail
      ctx.fillStyle = "rgba(248, 232, 198, 0.9)";
      ctx.beginPath();
      ctx.moveTo(-dir * 0.8, 2);
      ctx.lineTo(-dir * 0.8, -7.2);
      ctx.lineTo(-dir * 4.8, 1.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawCandidateRoute(ei, curve, time) {
    const isHover = hoverEdge === ei;
    const isCycleRejected = cycleFlash && cycleFlash.rejectedEi === ei;
    const wobble = isCycleRejected
      ? Math.sin((1 - cycleFlash.life / cycleFlash.maxLife) * Math.PI * 8) * 4.2 * (cycleFlash.life / cycleFlash.maxLife)
      : 0;

    ctx.save();
    if (wobble) ctx.translate(wobble, wobble * 0.35);

    // Subtle dark shadow beneath sightline for crisp contrast on turquoise sea
    ctx.beginPath();
    ctx.moveTo(curve.ax, curve.ay + 2);
    ctx.quadraticCurveTo(curve.cx, curve.cy + 2, curve.bx, curve.by + 2);
    ctx.strokeStyle = "rgba(7, 45, 55, 0.35)";
    ctx.lineWidth = isHover ? 5.5 : 3.5;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = isHover ? -time * 24 : 0;
    ctx.stroke();

    // Hover golden aura or Cycle coral alert pulse
    if (isCycleRejected) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 26);
      ctx.beginPath();
      ctx.moveTo(curve.ax, curve.ay);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
      ctx.strokeStyle = `rgba(255, 90, 68, ${0.42 * pulse})`;
      ctx.lineWidth = 14;
      ctx.setLineDash([]);
      ctx.stroke();
    } else if (isHover) {
      ctx.beginPath();
      ctx.moveTo(curve.ax, curve.ay);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
      ctx.strokeStyle = "rgba(255, 224, 130, 0.35)";
      ctx.lineWidth = 12;
      ctx.setLineDash([]);
      ctx.stroke();
    }

    // Antique nautical dotted ink-and-cream sightline
    ctx.beginPath();
    ctx.moveTo(curve.ax, curve.ay);
    ctx.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
    ctx.strokeStyle = isCycleRejected
      ? "#ff624a"
      : isHover
      ? "#ffe28a"
      : "rgba(249, 239, 214, 0.82)";
    ctx.lineWidth = isCycleRejected ? 3.4 : isHover ? 3.2 : 2.3;
    ctx.lineCap = "round";
    ctx.setLineDash([6, 7]);
    ctx.lineDashOffset = isHover ? -time * 24 : 0;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawTimberBridge(ei, curve, progress, time) {
    const isHover = hoverEdge === ei;
    const inCycle = cycleFlash && cycleFlash.loopEdges.has(ei);
    const cycleFrac = inCycle ? cycleFlash.life / cycleFlash.maxLife : 0;
    const wobble = inCycle ? Math.sin((1 - cycleFrac) * Math.PI * 8) * 3.8 * cycleFrac : 0;

    // Ease-out spring build progress
    const p = Math.min(1, Math.max(0.02, progress));
    const eased = 1 - Math.pow(1 - p, 3);

    const halfW = 8.4; // half-width of wooden bridge deck
    const plankStep = 7.4;
    const totalPlanks = Math.max(4, Math.floor((curve.span * eased) / plankStep));

    ctx.save();
    if (wobble) ctx.translate(wobble, wobble * 0.4);

    // 1. Water reflection / cast shadow underneath bridge
    ctx.save();
    ctx.beginPath();
    const shadowSteps = 14;
    for (let i = 0; i <= shadowSteps; i++) {
      const t = (i / shadowSteps) * eased;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const wave = Math.sin(time * 2.6 + i * 0.7) * 1.1;
      if (i === 0) ctx.moveTo(pt.x + 3, pt.y + 9 + wave);
      else ctx.lineTo(pt.x + 3, pt.y + 9 + wave);
    }
    ctx.strokeStyle = "rgba(6, 44, 54, 0.36)";
    ctx.lineWidth = halfW * 2.1;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // Optional golden victory shimmer OR fiery coral cycle halo OR hover rim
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
        const pulse = 0.55 + 0.45 * Math.sin(time * 26);
        ctx.strokeStyle = `rgba(255, 86, 62, ${(0.62 * pulse * cycleFrac).toFixed(3)})`;
        ctx.lineWidth = halfW * 2 + 13;
      } else if (isHover) {
        ctx.strokeStyle = "rgba(255, 224, 146, 0.48)";
        ctx.lineWidth = halfW * 2 + 10;
      } else {
        const shimmer = 0.55 + 0.45 * Math.sin(time * 3.2 + ei);
        ctx.strokeStyle = `rgba(255, 226, 132, ${(0.28 * victoryGlow * shimmer).toFixed(3)})`;
        ctx.lineWidth = halfW * 2 + 10;
      }
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.restore();
    }

    // 2. Twin dark walnut undercarriage stringer beams
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * eased;
        const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const nx = -tg.y * (halfW - 1.5) * side;
        const ny = tg.x * (halfW - 1.5) * side;
        if (i === 0) ctx.moveTo(pt.x + nx, pt.y + ny + 1.8);
        else ctx.lineTo(pt.x + nx, pt.y + ny + 1.8);
      }
      ctx.strokeStyle = "#4d2e14";
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }

    // 3. Individual hand-painted wooden deck planks
    const plankTones = ["#d6a465", "#c48e4f", "#ce995a", "#bc8546"];
    for (let i = 0; i <= totalPlanks; i++) {
      const t = (i / Math.max(1, totalPlanks)) * eased;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const ang = Math.atan2(tg.y, tg.x);

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(ang);
      ctx.fillStyle = inCycle ? "#e98a6f" : plankTones[i % plankTones.length];
      ctx.strokeStyle = "#533116";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(-2.6, -halfW, 5.2, halfW * 2, 1.2);
      ctx.fill();
      ctx.stroke();

      // Sunlit top bevel highlight on each wooden plank
      ctx.fillStyle = "rgba(255, 241, 206, 0.34)";
      ctx.fillRect(-1.7, -halfW + 1, 1.5, halfW * 2 - 2);
      ctx.restore();
    }

    // 4. Twin timber rope handrails & wooden posts
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * eased;
        const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
        const nx = -tg.y * (halfW + 0.4) * side;
        const ny = tg.x * (halfW + 0.4) * side;
        if (i === 0) ctx.moveTo(pt.x + nx, pt.y + ny - 1.2);
        else ctx.lineTo(pt.x + nx, pt.y + ny - 1.2);
      }
      ctx.strokeStyle = inCycle ? "#b93322" : "#6c421d";
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.strokeStyle = inCycle ? "#ff9e86" : "#e8be7d";
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Wooden pier posts along the rails
    const postCount = Math.max(2, Math.round((curve.span * eased) / 42));
    for (let i = 0; i <= postCount; i++) {
      const t = (i / postCount) * eased;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      for (const side of [-1, 1]) {
        const px = pt.x - tg.y * (halfW + 0.6) * side;
        const py = pt.y + tg.x * (halfW + 0.6) * side - 1.4;
        ctx.fillStyle = "#5a3517";
        ctx.beginPath();
        ctx.arc(px, py, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e8c488";
        ctx.beginPath();
        ctx.arc(px - 0.5, py - 0.5, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawWeightMedallion(ei, edge, curve, isBuilt, time) {
    const hoverAmt = edgeHoverAmt[ei];
    const inCycle = cycleFlash && cycleFlash.loopEdges.has(ei);
    const cycleFrac = inCycle ? cycleFlash.life / cycleFlash.maxLife : 0;
    const wobble = inCycle ? Math.sin((1 - cycleFrac) * Math.PI * 8) * 3.8 * cycleFrac : 0;

    const baseR = isBuilt ? 15.5 : 17.8;
    const scale = 1 + hoverAmt * 0.16;
    const cx = curve.mid.x + wobble;
    const cy = curve.mid.y + wobble * 0.35;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Warm drop shadow on water / bridge
    ctx.fillStyle = "rgba(8, 38, 46, 0.38)";
    ctx.beginPath();
    ctx.arc(0, 3.2, baseR + 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Hover halo
    if (hoverAmt > 0.02) {
      ctx.fillStyle = isBuilt
        ? `rgba(244, 152, 114, ${(0.34 * hoverAmt).toFixed(3)})`
        : `rgba(255, 224, 134, ${(0.42 * hoverAmt).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, baseR + 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer antique brass ring
    const ringGrad = ctx.createLinearGradient(-baseR, -baseR, baseR, baseR);
    if (inCycle) {
      ringGrad.addColorStop(0, "#ff9782");
      ringGrad.addColorStop(1, "#a72716");
    } else if (isBuilt) {
      ringGrad.addColorStop(0, "#f5db96");
      ringGrad.addColorStop(1, "#8f6019");
    } else {
      ringGrad.addColorStop(0, "#e9c473");
      ringGrad.addColorStop(1, "#875c1d");
    }
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, Math.PI * 2);
    ctx.fill();

    // Inner wax-seal / emerald-enamel disk
    const innerR = baseR - 2.6;
    const faceGrad = ctx.createRadialGradient(-3, -4, 2, 0, 0, innerR);
    if (inCycle) {
      faceGrad.addColorStop(0, "#ffe4dc");
      faceGrad.addColorStop(1, "#e8644c");
    } else if (isBuilt) {
      faceGrad.addColorStop(0, "#3d9467");
      faceGrad.addColorStop(1, "#1e5c3c");
    } else {
      faceGrad.addColorStop(0, "#fffdf5");
      faceGrad.addColorStop(1, "#ecdcb9");
    }
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle engraved inner ring
    ctx.strokeStyle = isBuilt
      ? "rgba(246, 225, 165, 0.55)"
      : "rgba(150, 102, 36, 0.38)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, innerR - 2.1, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp Serif Weight Numeral
    ctx.font = `700 ${isBuilt ? 14.5 : 16}px "Fraunces", "Palatino Linotype", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = inCycle ? "#4b0d06" : isBuilt ? "#fff9e8" : "#2b1c10";
    ctx.fillText(String(edge.w), 0, 0.8);

    // Subtle dismantle badge on hovered built bridge (hidden during victory celebration)
    if (isBuilt && !solved && hoverAmt > 0.25) {
      ctx.save();
      ctx.globalAlpha = hoverAmt;
      ctx.fillStyle = "#c4422c";
      ctx.strokeStyle = "#fff4df";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(baseR * 0.72, -baseR * 0.72, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#fff9ee";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(baseR * 0.72 - 2.3, -baseR * 0.72 - 2.3);
      ctx.lineTo(baseR * 0.72 + 2.3, -baseR * 0.72 + 2.3);
      ctx.moveTo(baseR * 0.72 + 2.3, -baseR * 0.72 - 2.3);
      ctx.lineTo(baseR * 0.72 - 2.3, -baseR * 0.72 + 2.3);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawIsland(node, idx, isLinked, time) {
    const drawW = 114 * node.scale;
    const drawH = drawW * (343 / 420);
    const spriteY = node.y - 14;
    const foamPulse = 0.5 + 0.5 * Math.sin(time * 2.1 + idx * 1.4);

    ctx.save();

    // 1. Soft turquoise shallow reef & bathymetric water shadow under island
    const reefGrad = ctx.createRadialGradient(node.x, node.y + 8, 12, node.x, node.y + 8, drawW * 0.58);
    reefGrad.addColorStop(0, "rgba(7, 46, 56, 0.44)");
    reefGrad.addColorStop(0.65, "rgba(62, 206, 198, 0.22)");
    reefGrad.addColorStop(1, "rgba(62, 206, 198, 0)");
    ctx.fillStyle = reefGrad;
    ctx.beginPath();
    ctx.ellipse(node.x, node.y + 10, drawW * 0.58, drawH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Animated white coastal surf foam rings breathing gently around shoreline
    for (let ring = 0; ring < 2; ring++) {
      const phase = (time * 0.55 + idx * 0.37 + ring * 0.5) % 1;
      const rx = drawW * (0.43 + phase * 0.13);
      const ry = drawH * (0.30 + phase * 0.10);
      const alpha = Math.sin(phase * Math.PI) * 0.42;
      ctx.strokeStyle = `rgba(244, 253, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.0 - phase * 0.9;
      ctx.setLineDash([12, 8, 6, 9]);
      ctx.lineDashOffset = idx * 14 + ring * 18;
      ctx.beginPath();
      ctx.ellipse(node.x, node.y + 8, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 3. Real hand-painted alpha-matted island sprite (mst-island.webp)
    if (islandReady) {
      ctx.save();
      ctx.translate(node.x, spriteY);
      if (node.flip) ctx.scale(-1, 1);
      ctx.shadowColor = "rgba(7, 42, 52, 0.42)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 5;
      ctx.drawImage(islandImg, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = "#5c9e52";
      ctx.beginPath();
      ctx.ellipse(node.x, node.y, 40, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Warm glowing lighthouse lantern halo right over the glass dome
    const lx = node.x + (node.flip ? -0.205 : 0.205) * drawW;
    const ly = spriteY - 0.355 * drawH;
    const glowR = (isLinked ? 21 : 14) + foamPulse * 4 + victoryGlow * 10;
    const lanGrad = ctx.createRadialGradient(lx, ly, 1, lx, ly, glowR);
    lanGrad.addColorStop(0, isLinked || solved ? "rgba(255, 245, 190, 0.85)" : "rgba(255, 232, 160, 0.48)");
    lanGrad.addColorStop(0.45, isLinked || solved ? "rgba(255, 206, 94, 0.36)" : "rgba(255, 206, 94, 0.14)");
    lanGrad.addColorStop(1, "rgba(255, 206, 94, 0)");
    ctx.fillStyle = lanGrad;
    ctx.beginPath();
    ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
    ctx.fill();

    // 5. Crisp Cream-and-Brass Harbor Nameplate Badge tucked cleanly at shore
    const bx = node.x;
    const by = node.y + 39 * node.scale;
    const bw = 28;
    const bh = 21;

    ctx.save();
    ctx.translate(bx, by);
    // Drop shadow
    ctx.fillStyle = "rgba(7, 36, 44, 0.42)";
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, -bh * 0.5 + 2.4, bw, bh, 7);
    ctx.fill();

    // Parchment plaque fill
    const plaqueGrad = ctx.createLinearGradient(0, -bh * 0.5, 0, bh * 0.5);
    plaqueGrad.addColorStop(0, isLinked ? "#f7fbe8" : "#fdf7e7");
    plaqueGrad.addColorStop(1, isLinked ? "#d9eed4" : "#ead7ae");
    ctx.fillStyle = plaqueGrad;
    ctx.strokeStyle = isLinked ? "#2c7c52" : "#9c6c24";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 7);
    ctx.fill();
    ctx.stroke();

    // Brass rivets on left & right of nameplate
    ctx.fillStyle = isLinked ? "#2c7c52" : "#b88433";
    ctx.beginPath();
    ctx.arc(-bw * 0.5 + 4, 0, 1.4, 0, Math.PI * 2);
    ctx.arc(bw * 0.5 - 4, 0, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Bold Harbor Letter
    ctx.font = '700 13px "Fraunces", "Palatino Linotype", Georgia, serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isLinked ? "#184c32" : "#2c1d10";
    ctx.fillText(node.id, 0, 0.8);
    ctx.restore();

    ctx.restore();
  }

  function drawClouds() {
    ctx.save();
    for (const c of clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.s, c.s);
      ctx.fillStyle = `rgba(255, 252, 244, ${c.alpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.arc(24, -6, 22, 0, Math.PI * 2);
      ctx.arc(46, 2, 19, 0, Math.PI * 2);
      ctx.arc(-22, 4, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawEffects() {
    // Water ripples
    ctx.save();
    for (const r of ripples) {
      const f = r.life / r.maxLife;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = f * 0.85;
      ctx.lineWidth = 2.2 * f + 0.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r, r.r * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Splash & wood particles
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

    // Golden victory lantern fireflies (crisp Ghibli-style golden sparks)
    ctx.save();
    for (const f of fireflies) {
      const frac = Math.max(0, f.life / f.maxLife);
      const alpha = Math.min(1, frac * 2.2) * (0.65 + 0.35 * Math.sin(f.wobble * 6));
      const glowR = f.r * 2.6;
      const g = ctx.createRadialGradient(f.x, f.y, 0.3, f.x, f.y, glowR);
      g.addColorStop(0, `rgba(255, 253, 228, ${alpha.toFixed(3)})`);
      g.addColorStop(0.38, `rgba(255, 212, 96, ${(alpha * 0.62).toFixed(3)})`);
      g.addColorStop(1, "rgba(255, 196, 68, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 254, 240, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, Math.max(1.1, f.r * 0.48), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- Main 60fps Loop ----
  let rafId = 0;
  let lastTs = performance.now();
  let fireflyAccum = 0;

  function tick(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    const time = now * 0.001;
    const lv = currentLevel();

    // Update animations
    for (let i = 0; i < lv.edges.length; i++) {
      if (builtEdges.has(i)) {
        edgeProgress[i] = Math.min(1, edgeProgress[i] + dt * 3.8);
      } else {
        edgeProgress[i] = Math.max(0, edgeProgress[i] - dt * 6);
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

    for (const c of clouds) {
      c.x += c.vx * dt;
      if (c.x > W + 90) c.x = -90;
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
      victoryGlow = Math.min(1, victoryGlow + dt * 2.2);
      fireflyAccum += dt;
      if (fireflyAccum > 0.16 && fireflies.length < 48) {
        fireflyAccum = 0;
        const n = lv.nodes[Math.floor(Math.random() * lv.nodes.length)];
        spawnFirefly(n);
      }
    }

    for (let i = fireflies.length - 1; i >= 0; i--) {
      const f = fireflies[i];
      f.wobble += dt * 2.4;
      f.x += (f.vx + Math.sin(f.wobble) * 16) * dt;
      f.y += f.vy * dt;
      f.life -= dt;
      if (f.life <= 0) fireflies.splice(i, 1);
    }

    // Determine which islands touch at least one built bridge
    const linkedNodes = new Set();
    builtEdges.forEach((ei) => {
      linkedNodes.add(lv.edges[ei].u);
      linkedNodes.add(lv.edges[ei].v);
    });

    // ---- Render Scene ----
    ctx.save();
    if (shakeMag > 0.1) {
      ctx.translate((Math.random() - 0.5) * shakeMag * 2, (Math.random() - 0.5) * shakeMag * 1.4);
    }

    drawOceanBackdrop(time);
    drawSailboats(time);

    // Candidate dotted routes (underneath built bridges & islands)
    for (let i = 0; i < lv.edges.length; i++) {
      if (!builtEdges.has(i)) {
        drawCandidateRoute(i, edgeCurves[i], time);
      }
    }

    // Built wooden suspension bridges
    for (let i = 0; i < lv.edges.length; i++) {
      if (builtEdges.has(i)) {
        drawTimberBridge(i, edgeCurves[i], edgeProgress[i], time);
      }
    }

    // Playable islands sorted top-to-bottom for authentic painter's depth
    const sortedIslands = lv.nodes
      .map((node, idx) => ({ node, idx }))
      .sort((a, b) => a.node.y - b.node.y);
    for (const { node, idx } of sortedIslands) {
      drawIsland(node, idx, linkedNodes.has(idx), time);
    }

    // Ivory-and-brass weight medallions (crisp & readable above bridges)
    for (let i = 0; i < lv.edges.length; i++) {
      drawWeightMedallion(i, lv.edges[i], edgeCurves[i], builtEdges.has(i), time);
    }

    drawEffects();
    drawClouds();

    ctx.restore();

    rafId = requestAnimationFrame(tick);
  }

  // Boot Level 1
  loadLevel(0);
  rafId = requestAnimationFrame(tick);

  // Clean unmount contract
  return function cleanup() {
    cancelAnimationFrame(rafId);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("pointerdown", onPointerDown);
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
