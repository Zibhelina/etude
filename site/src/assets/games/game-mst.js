// ARCHIPELAGO MST — Hand-Painted Maritime Cartography Puzzle (Kruskal's Minimum Spanning Tree)
// Self-contained ES module: export function mountGame(container, { pt, assetBase }) -> cleanup()

const STYLE_ID = "gm-mst-style";

const CSS = `
.gm-mst-root {
  --parchment-top: #f7efdc;
  --parchment-bot: #e9d9b7;
  --ink: #2c1e12;
  --ink-muted: #6c553b;
  --brass: #b88433;
  --brass-dark: #7d5418;
  --emerald: #26734d;
  --coral: #c94732;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(180deg, #1b4a56 0%, #0e3d4a 100%);
  border: 2px solid #9d7132;
  box-shadow:
    0 14px 36px rgba(15, 32, 38, 0.26),
    inset 0 1px 0 rgba(255, 241, 206, 0.45);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--ink);
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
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
    0 3px 10px rgba(8, 36, 44, 0.22);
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
  gap: 8px;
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
  gap: 4px;
}

.gm-mst-dot {
  appearance: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(125, 84, 24, 0.45);
  background: rgba(255, 250, 238, 0.78);
  color: var(--ink-muted);
  font-family: "Fraunces", Georgia, serif;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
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
  content: "★";
  position: absolute;
  top: -2px;
  right: -2px;
  color: #ffe28a;
  font-size: 9px;
  line-height: 1;
}
.gm-mst-dot[data-solved="true"]:not([data-active="true"])::after {
  color: #b77e1d;
}

/* --- Brass Ledger & Controls --- */
.gm-mst-hud {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-right: 4px;
}

.gm-mst-ledger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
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
  min-height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1.5px solid rgba(133, 90, 29, 0.55);
  background: linear-gradient(180deg, #fcf6e7 0%, #ead8b2 100%);
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  touch-action: manipulation;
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
  min-width: 32px;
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
  aspect-ratio: 16 / 9.4;
  background: #256e78;
  overflow: hidden;
  line-height: 0;
}

.gm-mst-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: default;
  touch-action: manipulation;
}

/* --- Floating Cartographer Banner (Cycle Warning / Over-Budget) --- */
.gm-mst-banner {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translate(-50%, 14px);
  max-width: calc(100% - 24px);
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
  width: min(490px, calc(100% - 22px));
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
  min-height: 38px;
  padding: 8px 14px;
  border-radius: 10px;
  border: 1.5px solid #6b4310;
  background: linear-gradient(180deg, #d79e3f 0%, #a56e1d 100%);
  color: #fffbf0;
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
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
  line-height: 1.35;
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

/* --- Responsive Mobile Craft (390px phone+) --- */
@media (max-width: 560px) {
  .gm-mst-ribbon {
    padding: 8px 10px;
    gap: 6px;
  }
  .gm-mst-ribbon::before,
  .gm-mst-ribbon::after {
    display: none;
  }
  .gm-mst-brand {
    padding-left: 0;
    width: 100%;
    gap: 7px;
  }
  .gm-mst-crest {
    width: 26px;
    height: 26px;
  }
  .gm-mst-kicker {
    display: none;
  }
  .gm-mst-title-group {
    flex: 1 1 auto;
  }
  .gm-mst-level-row {
    width: 100%;
    justify-content: space-between;
  }
  .gm-mst-level-title {
    font-size: 14.5px;
  }
  .gm-mst-dot {
    width: 32px;
    height: 32px;
    min-width: 32px;
    min-height: 32px;
    font-size: 11px;
  }
  .gm-mst-hud {
    width: 100%;
    justify-content: space-between;
    padding-right: 0;
    gap: 5px;
  }
  .gm-mst-ledger {
    padding: 5px 8px;
    font-size: 11.5px;
    gap: 4px;
  }
  .gm-mst-ledger-sub {
    display: none;
  }
  .gm-mst-ledger-val {
    font-size: 13px;
  }
  .gm-mst-btn {
    min-height: 36px;
    min-width: 36px;
    padding: 0 9px;
  }
  .gm-mst-btn-icon {
    min-width: 36px;
  }
  .gm-mst-btn-label {
    display: none;
  }
  .gm-mst-stage {
    aspect-ratio: 4 / 4.25;
    min-height: 360px;
  }
  .gm-mst-banner {
    bottom: 8px;
    padding: 7px 11px;
    font-size: 11.5px;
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
    min-height: 44px;
    font-size: 13px;
  }
  .gm-mst-footer {
    padding: 7px 10px;
    font-size: 11px;
  }
  .gm-mst-rule-tag {
    display: none;
  }
}
`;

// 6 handcrafted alpha-keyed Ghibli island sprites with custom warm-light anchor points (normalized to sprite box)
const ISLAND_SPRITE_META = [
  { file: "mst-island-0.webp", ratio: 311 / 360, glowX: -0.08, glowY: -0.34, scaleBias: 1.02 }, // 0: Stone Lighthouse Cove
  { file: "mst-island-1.webp", ratio: 300 / 360, glowX: 0.03, glowY: -0.10, scaleBias: 1.04 },  // 1: Wooden Windmill & Wheat Isle
  { file: "mst-island-2.webp", ratio: 248 / 360, glowX: 0.06, glowY: -0.06, scaleBias: 1.08 },  // 2: Terracotta Harbor Village
  { file: "mst-island-3.webp", ratio: 306 / 359, glowX: -0.04, glowY: -0.24, scaleBias: 1.00 }, // 3: Mossy Watchtower & Cherry Tree
  { file: "mst-island-4.webp", ratio: 256 / 360, glowX: 0.04, glowY: -0.28, scaleBias: 1.06 },  // 4: Sailboat Dock & Lantern Pier
  { file: "mst-island-5.webp", ratio: 300 / 360, glowX: 0.10, glowY: -0.28, scaleBias: 1.04 },  // 5: Cliffside Observatory Dome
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
      { id: "A", nx: 0.12, ny: 0.50, sprite: 0, scale: 1.00, flip: false },
      { id: "B", nx: 0.37, ny: 0.21, sprite: 1, scale: 0.98, flip: false },
      { id: "C", nx: 0.37, ny: 0.79, sprite: 2, scale: 1.00, flip: false },
      { id: "D", nx: 0.64, ny: 0.21, sprite: 3, scale: 1.00, flip: false },
      { id: "E", nx: 0.64, ny: 0.79, sprite: 4, scale: 0.98, flip: false },
      { id: "F", nx: 0.88, ny: 0.50, sprite: 5, scale: 1.02, flip: false },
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
      { id: "C", nx: 0.72, ny: 0.20, sprite: 5, scale: 1.00, flip: false },
      { id: "D", nx: 0.50, ny: 0.51, sprite: 2, scale: 1.02, flip: false },
      { id: "E", nx: 0.32, ny: 0.82, sprite: 1, scale: 0.98, flip: false },
      { id: "F", nx: 0.86, ny: 0.69, sprite: 3, scale: 1.00, flip: false },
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
      { id: "A", nx: 0.11, ny: 0.50, sprite: 0, scale: 0.95, flip: false },
      { id: "B", nx: 0.32, ny: 0.19, sprite: 1, scale: 0.94, flip: false },
      { id: "C", nx: 0.32, ny: 0.81, sprite: 2, scale: 0.96, flip: false },
      { id: "D", nx: 0.50, ny: 0.50, sprite: 5, scale: 1.02, flip: false },
      { id: "E", nx: 0.69, ny: 0.19, sprite: 3, scale: 0.95, flip: false },
      { id: "F", nx: 0.69, ny: 0.81, sprite: 4, scale: 0.95, flip: false },
      { id: "G", nx: 0.89, ny: 0.50, sprite: 0, scale: 0.95, flip: true },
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
  const sorted = level.edges
    .map((e, ei) => ({ ...e, ei }))
    .sort((a, b) => a.w - b.w || a.ei - b.ei);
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
        hintTap: "Toque em qualquer rota pontilhada para construir uma ponte. Toque de novo para remover.",
        ruleTag: "Regra de Kruskal: menor custo, zero ciclos",
        cycleMsg: (chain, w) => `Ciclo bloqueado! ${chain} já estão ligadas — economize ${w} madeiras!`,
        overMsg: (cost, opt) => `Todas as ilhas ligadas (${cost} madeiras), mas o ótimo é ${opt}! Toque numa ponte cara para trocar.`,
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
        hintTap: "Tap any dotted sea route to build a timber bridge. Tap again to dismantle.",
        ruleTag: "Kruskal's rule: cheapest spans, zero cycles",
        cycleMsg: (chain, w) => `Cycle! ${chain} are already linked — save ${w} timber!`,
        overMsg: (cost, opt) => `All islands linked (${cost} timber), but optimal MST is ${opt}! Tap a pricey bridge to swap.`,
        stampTitle: (opt) => `OPTIMAL MST ★ · ${opt} TIMBER`,
        stampSub: (n) => `All ${n} islands linked at minimum Kruskal cost!`,
        nextBtn: "Next Archipelago →",
        replayBtn: "Sail Again ↻",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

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
                ${MST_LEVELS.map(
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

          <button type="button" class="gm-mst-btn" data-action="undo" aria-label="${T.undo}" title="${T.undo}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>
            </svg>
            <span class="gm-mst-btn-label">${T.undo}</span>
          </button>

          <button type="button" class="gm-mst-btn" data-action="reset" aria-label="${T.reset}" title="${T.reset}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>
            </svg>
            <span class="gm-mst-btn-label">${T.reset}</span>
          </button>

          <button type="button" class="gm-mst-btn gm-mst-btn-icon" data-action="mute" aria-label="${T.mute}" title="${T.mute}">
            <svg data-el="vol-on" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/>
            </svg>
            <svg data-el="vol-off" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="display:none">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>
            </svg>
          </button>
        </div>
      </header>

      <div class="gm-mst-stage" data-el="stage">
        <canvas class="gm-mst-canvas"></canvas>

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
          <span>${T.hintTap}</span>
        </span>
        <span class="gm-mst-rule-tag">${T.ruleTag}</span>
      </footer>
    </div>
  `;

  const root = container.querySelector("[data-gm-mst]");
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
  const dotBtns = [...root.querySelectorAll(".gm-mst-dot")];

  const audio = createAudioEngine();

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
    nx: 0.05 + (((i * 173) % 900) / 1000),
    ny: 0.06 + (((i * 97) % 880) / 1000),
    w: 10 + (i % 4) * 4,
    phase: i * 0.9,
    speed: 1.2 + (i % 5) * 0.25,
  }));

  const boats = [
    { nx: 0.50, ny: 0.36, rx: 0.05, ry: 0.045, phase: 0.3, speed: 0.22, tint: "#fff5df" },
    { nx: 0.23, ny: 0.72, rx: 0.042, ry: 0.04, phase: 2.1, speed: -0.18, tint: "#fde7c4" },
    { nx: 0.78, ny: 0.28, rx: 0.038, ry: 0.035, phase: 4.4, speed: 0.20, tint: "#fff7e8" },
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
    const baseIslandW = compact
      ? Math.max(58, Math.min(76, cw * 0.19))
      : Math.max(82, Math.min(116, cw * 0.125));
    const medR = compact ? 16.5 : 17.5;
    const trim = baseIslandW * 0.34;
    return { compact, baseIslandW, medR, trim };
  }

  function recomputeLayout() {
    const lv = currentLevel();
    const { compact, trim } = layoutScale();
    const padX = compact ? Math.max(24, cw * 0.06) : Math.max(38, cw * 0.055);
    const padTop = compact ? Math.max(34, ch * 0.09) : Math.max(36, ch * 0.08);
    const padBot = compact ? Math.max(46, ch * 0.12) : Math.max(46, ch * 0.10);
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
    const rect = stageEl.getBoundingClientRect();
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
    const pal = isRemove
      ? ["#f7f2e3", "#b8edf0", "#c99555"]
      : ["#ffffff", "#d5f4f5", "#e2b169", "#c88d48"];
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

    const comps = uf.countComponents();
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
    titleEl.textContent = pt ? lv.titlePt : lv.titleEn;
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

      cycleFlash = { rejectedEi: ei, loopEdges, life: 1.25, maxLife: 1.25 };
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
    if (!document.body.contains(root) || !inView) return;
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

    // Fine antique brass nautical chart inner border
    ctx.save();
    ctx.strokeStyle = "rgba(242, 217, 157, 0.30)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(9.5, 9.5, cw - 19, ch - 19);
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
    const wobble = isCycleRejected && !reducedMotion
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
      const pulse = 0.55 + 0.45 * Math.sin(time * 26);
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
    ctx.strokeStyle = isCycleRejected
      ? "#ff624a"
      : isHover
      ? "#ffe28a"
      : "rgba(250, 242, 220, 0.86)";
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
    const eased = 1 - Math.pow(1 - p, 3);

    const halfW = cw < 520 ? 6.8 : 8.2;
    const plankStep = cw < 520 ? 6.5 : 7.4;
    const totalPlanks = Math.max(4, Math.floor((curve.span * eased) / plankStep));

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
        const pulse = 0.55 + 0.45 * Math.sin(time * 26);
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
      const frac = i / Math.max(1, totalPlanks);
      const t = frac * eased;
      const pt = quadPoint(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const tg = quadTangent(curve.ax, curve.ay, curve.cx, curve.cy, curve.bx, curve.by, t);
      const ang = Math.atan2(tg.y, tg.x);
      // Tactile Townscaper-style elastic pop on the leading edge of newly placed planks
      const leadDist = Math.max(0, 1 - Math.abs(eased - t) * 4.5);
      const pop = p < 0.99 && !reducedMotion ? 1 + Math.sin(leadDist * Math.PI) * 0.24 : 1;

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(ang);
      ctx.scale(pop, pop);
      ctx.fillStyle = inCycle ? "#e98a6f" : plankTones[i % plankTones.length];
      ctx.strokeStyle = "#533116";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.roundRect(-2.4, -halfW, 4.8, halfW * 2, 1.1);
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

  function drawWeightMedallion(ei, edge, curve, isBuilt) {
    const { medR } = layoutScale();
    const hoverAmt = edgeHoverAmt[ei];
    const inCycle = cycleFlash && cycleFlash.loopEdges.has(ei);
    const cycleFrac = inCycle ? cycleFlash.life / cycleFlash.maxLife : 0;
    const wobble = inCycle && !reducedMotion ? Math.sin((1 - cycleFrac) * Math.PI * 8) * 3.4 * cycleFrac : 0;

    const baseR = isBuilt ? medR - 1.8 : medR;
    const scale = 1 + hoverAmt * 0.14;
    const cx = curve.mid.x + wobble;
    const cy = curve.mid.y + wobble * 0.35;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    ctx.fillStyle = "rgba(8, 38, 46, 0.38)";
    ctx.beginPath();
    ctx.arc(0, 2.8, baseR + 1.1, 0, Math.PI * 2);
    ctx.fill();

    if (hoverAmt > 0.02) {
      ctx.fillStyle = isBuilt
        ? `rgba(244, 152, 114, ${(0.34 * hoverAmt).toFixed(3)})`
        : `rgba(255, 224, 134, ${(0.42 * hoverAmt).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, baseR + 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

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

    const innerR = baseR - 2.4;
    const faceGrad = ctx.createRadialGradient(-3, -3, 1.5, 0, 0, innerR);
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

    ctx.strokeStyle = isBuilt ? "rgba(246, 225, 165, 0.55)" : "rgba(150, 102, 36, 0.38)";
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, innerR - 2.0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = `700 ${isBuilt ? 13.5 : 15}px "Fraunces", "Palatino Linotype", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = inCycle ? "#4b0d06" : isBuilt ? "#fff9e8" : "#2b1c10";
    ctx.fillText(String(edge.w), 0, 0.7);

    if (isBuilt && !solved && hoverAmt > 0.25) {
      ctx.save();
      ctx.globalAlpha = hoverAmt;
      ctx.fillStyle = "#c4422c";
      ctx.strokeStyle = "#fff4df";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(baseR * 0.72, -baseR * 0.72, 5.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#fff9ee";
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(baseR * 0.72 - 2.1, -baseR * 0.72 - 2.1);
      ctx.lineTo(baseR * 0.72 + 2.1, -baseR * 0.72 + 2.1);
      ctx.moveTo(baseR * 0.72 + 2.1, -baseR * 0.72 - 2.1);
      ctx.lineTo(baseR * 0.72 - 2.1, -baseR * 0.72 + 2.1);
      ctx.stroke();
      ctx.restore();
    }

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
    const reefGrad = ctx.createRadialGradient(node.x, node.y + drawH * 0.10, drawW * 0.10, node.x, node.y + drawH * 0.10, drawW * 0.58);
    reefGrad.addColorStop(0, "rgba(10, 44, 52, 0.44)");
    reefGrad.addColorStop(0.62, "rgba(96, 214, 206, 0.20)");
    reefGrad.addColorStop(1, "rgba(96, 214, 206, 0)");
    ctx.fillStyle = reefGrad;
    ctx.beginPath();
    ctx.ellipse(node.x, node.y + drawH * 0.10, drawW * 0.56, drawH * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Soft animated coastal ripple rings around island shoreline
    for (let ring = 0; ring < 2; ring++) {
      const phase = reducedMotion ? (ring === 0 ? 0.38 : 0.72) : (time * 0.48 + idx * 0.37 + ring * 0.5) % 1;
      const rx = drawW * (0.42 + phase * 0.13);
      const ry = drawH * (0.26 + phase * 0.09);
      const alpha = Math.sin(phase * Math.PI) * 0.42;
      ctx.strokeStyle = `rgba(244, 253, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.8 - phase * 0.8;
      ctx.setLineDash([10, 7, 5, 8]);
      ctx.lineDashOffset = idx * 14 + ring * 18;
      ctx.beginPath();
      ctx.ellipse(node.x, node.y + drawH * 0.10, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 3. Distinct handcrafted alpha-keyed Ghibli island sprite
    if (spriteEntry.ready) {
      ctx.save();
      ctx.translate(node.x, spriteY);
      if (node.flip) ctx.scale(-1, 1);
      ctx.shadowColor = "rgba(10, 36, 46, 0.44)";
      ctx.shadowBlur = compact ? 7 : 11;
      ctx.shadowOffsetY = compact ? 4 : 6;
      ctx.drawImage(spriteEntry.img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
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

    // 5. Cream-and-Brass Harbor Nameplate Badge
    const bx = node.x;
    const by = node.y + drawH * 0.38;
    const bw = compact ? 24 : 27;
    const bh = compact ? 18 : 20;

    ctx.save();
    ctx.translate(bx, by);
    ctx.fillStyle = "rgba(7, 36, 44, 0.42)";
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, -bh * 0.5 + 2.2, bw, bh, 6);
    ctx.fill();

    const plaqueGrad = ctx.createLinearGradient(0, -bh * 0.5, 0, bh * 0.5);
    plaqueGrad.addColorStop(0, isLinked ? "#f7fbe8" : "#fdf7e7");
    plaqueGrad.addColorStop(1, isLinked ? "#d9eed4" : "#ead7ae");
    ctx.fillStyle = plaqueGrad;
    ctx.strokeStyle = isLinked ? "#2c7c52" : "#9c6c24";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 ${compact ? 11.5 : 12.5}px "Fraunces", "Palatino Linotype", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isLinked ? "#184c32" : "#2c1d10";
    ctx.fillText(node.id, 0, 0.6);
    ctx.restore();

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

    drawOceanBackdrop(time);
    drawSailboats(time);

    for (let i = 0; i < lv.edges.length; i++) {
      if (!builtEdges.has(i)) drawCandidateRoute(i, edgeCurves[i], time);
    }
    for (let i = 0; i < lv.edges.length; i++) {
      if (builtEdges.has(i)) drawTimberBridge(i, edgeCurves[i], edgeProgress[i], time);
    }

    const sortedIslands = layoutNodes
      .map((node, idx) => ({ node, idx }))
      .sort((a, b) => a.node.y - b.node.y);
    for (const { node, idx } of sortedIslands) {
      drawIsland(node, idx, linkedNodes.has(idx), time);
    }

    for (let i = 0; i < lv.edges.length; i++) {
      drawWeightMedallion(i, lv.edges[i], edgeCurves[i], builtEdges.has(i));
    }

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
        edgeProgress[i] = reducedMotion ? 1 : Math.min(1, edgeProgress[i] + dt * 3.8);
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
