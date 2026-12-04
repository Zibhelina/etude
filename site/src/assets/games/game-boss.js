// Game 3: THE DERIVATIVE HYDRA — Illustrated Dark-Fantasy Calculus Boss RPG
// Self-contained ES module: export function mountGame(container, { pt, assetBase }) -> cleanup()

const STYLE_ID = "gm-boss-style";

const CSS = `
.gm-boss-root {
  --bg-obsidian: #0a1015;
  --bg-stone: #111921;
  --bg-card: #131c24;
  --bg-card-hi: #192530;
  --gold: #d9a74a;
  --gold-bright: #f4d37e;
  --gold-dim: rgba(217, 167, 74, 0.34);
  --teal: #34e5c8;
  --teal-soft: rgba(52, 229, 200, 0.28);
  --crimson: #cf362d;
  --crimson-bright: #ff5b4d;
  --ink: #f3efe6;
  --ink-muted: #9eb0ba;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 14px;
  overflow: hidden;
  background: var(--bg-obsidian);
  border: 1px solid rgba(217, 167, 74, 0.36);
  box-shadow:
    0 20px 50px rgba(3, 8, 12, 0.65),
    inset 0 1px 0 rgba(244, 211, 126, 0.22);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  user-select: none;
  -webkit-user-select: none;
  line-height: 1.3;
}
.gm-boss-root *,
.gm-boss-root *::before,
.gm-boss-root *::after {
  box-sizing: border-box;
}

/* ---------- ARENA STAGE ---------- */
.gm-boss-root .gb-stage {
  position: relative;
  width: 100%;
  height: 356px;
  background: radial-gradient(circle at 50% 35%, #162a31 0%, #0a1015 85%);
  overflow: hidden;
}
.gm-boss-root .gb-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* ---------- TOP BOSS HUD ---------- */
.gm-boss-root .gb-top-hud {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  z-index: 6;
  pointer-events: none;
}

.gm-boss-root .gb-boss-plaque {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 590px;
  background: linear-gradient(180deg, rgba(16, 23, 30, 0.90) 0%, rgba(10, 15, 20, 0.93) 100%);
  border: 1px solid rgba(217, 167, 74, 0.48);
  border-radius: 8px;
  padding: 7px 12px 9px;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.62),
    inset 0 1px 0 rgba(244, 211, 126, 0.26),
    inset 0 0 16px rgba(52, 229, 200, 0.06);
  position: relative;
  backdrop-filter: blur(5px);
}
.gm-boss-root .gb-boss-plaque::before,
.gm-boss-root .gb-boss-plaque::after {
  content: "";
  position: absolute;
  top: 50%;
  width: 6px;
  height: 6px;
  background: var(--gold-bright);
  transform: translateY(-50%) rotate(45deg);
  box-shadow: 0 0 8px rgba(244, 211, 126, 0.7);
}
.gm-boss-root .gb-boss-plaque::before { left: -3.5px; }
.gm-boss-root .gb-boss-plaque::after { right: -3.5px; }

.gm-boss-root .gb-boss-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.gm-boss-root .gb-boss-name-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.gm-boss-root .gb-boss-crest {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  filter: drop-shadow(0 0 5px rgba(52, 229, 200, 0.75));
}
.gm-boss-root .gb-boss-name {
  font-family: Georgia, "Palatino Linotype", "Book Antiqua", Palatino, serif;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: var(--gold-bright);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9), 0 0 12px rgba(217, 167, 74, 0.25);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gm-boss-root .gb-boss-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.gm-boss-root .gb-streak-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  background: rgba(217, 167, 74, 0.16);
  border: 1px solid rgba(244, 211, 126, 0.55);
  color: var(--gold-bright);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  opacity: 0;
  transform: scale(0.88);
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.gm-boss-root .gb-streak-pill.is-active {
  opacity: 1;
  transform: scale(1);
  box-shadow: 0 0 12px rgba(244, 211, 126, 0.32);
}
.gm-boss-root .gb-hp-text {
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 11.5px;
  font-weight: 700;
  color: #f4e8d1;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
}

.gm-boss-root .gb-hp-track {
  position: relative;
  height: 12px;
  border-radius: 4px;
  background: linear-gradient(180deg, #070b0f 0%, #10171f 100%);
  border: 1px solid rgba(217, 167, 74, 0.36);
  overflow: hidden;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.88);
}
.gm-boss-root .gb-hp-ghost {
  position: absolute;
  inset: 0 auto 0 0;
  width: 100%;
  background: linear-gradient(90deg, #e7d9b8 0%, #ffffff 100%);
  box-shadow: 0 0 10px rgba(255, 255, 255, 0.55);
  transition: width 0.52s cubic-bezier(0.22, 1, 0.36, 1) 0.22s;
}
.gm-boss-root .gb-hp-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 100%;
  background: linear-gradient(90deg, #74161b 0%, #c12a25 48%, #ea5d34 92%, #ff9957 100%);
  box-shadow: 0 0 12px rgba(234, 93, 52, 0.45);
  transition: width 0.16s cubic-bezier(0.2, 0.9, 0.3, 1);
}
.gm-boss-root .gb-hp-fill::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 40%;
  background: linear-gradient(180deg, rgba(255, 240, 210, 0.35), rgba(255, 255, 255, 0));
}
.gm-boss-root .gb-hp-ticks {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(
    90deg,
    transparent 0,
    transparent calc(25% - 1px),
    rgba(6, 10, 14, 0.45) calc(25% - 1px),
    rgba(6, 10, 14, 0.45) 25%
  );
}

/* Right HUD: Hearts + Audio/Reset */
.gm-boss-root .gb-right-hud {
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: auto;
  flex: 0 0 auto;
}
.gm-boss-root .gb-btn-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.gm-boss-root .gb-hearts-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 34px;
  padding: 0 11px;
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(16, 23, 30, 0.90) 0%, rgba(10, 15, 20, 0.93) 100%);
  border: 1px solid rgba(217, 167, 74, 0.42);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(244, 211, 126, 0.18);
  backdrop-filter: blur(5px);
}
.gm-boss-root .gb-heart {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.28s ease, opacity 0.28s ease, filter 0.28s ease;
}
.gm-boss-root .gb-heart.is-full {
  color: #eb423c;
  filter: drop-shadow(0 0 6px rgba(235, 66, 60, 0.7));
}
.gm-boss-root .gb-heart.is-lost {
  color: #343d46;
  opacity: 0.55;
  transform: scale(0.84);
  filter: none;
}
.gm-boss-root .gb-hearts-pill.is-hurt {
  animation: gb-heart-shake 0.36s ease;
  border-color: rgba(255, 91, 77, 0.85);
}
@keyframes gb-heart-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-5px); }
  45% { transform: translateX(5px); }
  70% { transform: translateX(-3px); }
}

.gm-boss-root .gb-icon-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid rgba(217, 167, 74, 0.42);
  background: linear-gradient(180deg, rgba(18, 26, 34, 0.92) 0%, rgba(10, 15, 20, 0.95) 100%);
  color: var(--gold-bright);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: border-color 0.18s ease, background 0.18s ease, transform 0.14s ease, color 0.18s ease;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(5px);
}
.gm-boss-root .gb-icon-btn:hover {
  border-color: var(--gold-bright);
  background: rgba(30, 42, 54, 0.96);
  transform: translateY(-1px);
}
.gm-boss-root .gb-icon-btn:active {
  transform: translateY(0);
}
.gm-boss-root .gb-icon-btn.is-muted {
  color: #7c8d98;
  border-color: rgba(158, 176, 186, 0.28);
}

/* ---------- ARCANE CHALLENGE PLAQUE ---------- */
.gm-boss-root .gb-challenge-wrap {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  width: min(560px, calc(100% - 28px));
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.gm-boss-root .gb-challenge-wrap.is-hidden {
  opacity: 0;
  transform: translateX(-50%) translateY(10px);
}

.gm-boss-root .gb-intent-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 12px;
  border-radius: 999px;
  background: linear-gradient(180deg, #1b2732 0%, #10171f 100%);
  border: 1px solid rgba(217, 167, 74, 0.62);
  color: var(--gold-bright);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.7), 0 0 12px rgba(217, 167, 74, 0.22);
  margin-bottom: -10px;
  z-index: 2;
  white-space: nowrap;
}
.gm-boss-root .gb-intent-sword {
  width: 12px;
  height: 12px;
  color: var(--teal);
  filter: drop-shadow(0 0 4px rgba(52, 229, 200, 0.8));
}

.gm-boss-root .gb-scroll-plaque {
  position: relative;
  width: 100%;
  padding: 17px 22px 12px;
  border-radius: 10px;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(52, 229, 200, 0.13) 0%, rgba(12, 18, 24, 0) 68%),
    linear-gradient(180deg, rgba(14, 21, 28, 0.91) 0%, rgba(9, 14, 19, 0.95) 100%);
  border: 1px solid rgba(217, 167, 74, 0.56);
  box-shadow:
    0 12px 30px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(52, 229, 200, 0.12),
    inset 0 1px 0 rgba(244, 211, 126, 0.28);
  text-align: center;
  backdrop-filter: blur(7px);
}
/* Corner gold filigree accents */
.gm-boss-root .gb-corner {
  position: absolute;
  width: 11px;
  height: 11px;
  border-color: var(--gold-bright);
  border-style: solid;
  pointer-events: none;
  opacity: 0.85;
}
.gm-boss-root .gb-corner.tl { top: 4px; left: 4px; border-width: 1.5px 0 0 1.5px; border-radius: 3px 0 0 0; }
.gm-boss-root .gb-corner.tr { top: 4px; right: 4px; border-width: 1.5px 1.5px 0 0; border-radius: 0 3px 0 0; }
.gm-boss-root .gb-corner.bl { bottom: 4px; left: 4px; border-width: 0 0 1.5px 1.5px; border-radius: 0 0 0 3px; }
.gm-boss-root .gb-corner.br { bottom: 4px; right: 4px; border-width: 0 1.5px 1.5px 0; border-radius: 0 0 3px 0; }

.gm-boss-root .gb-prompt-math {
  font-family: Georgia, "Times New Roman", "Cambria Math", serif;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #fbf7ee;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92), 0 0 18px rgba(52, 229, 200, 0.22);
  line-height: 1.25;
}
.gm-boss-root .gb-prompt-math .gb-op {
  color: var(--teal);
  font-weight: 700;
  margin-right: 4px;
}
.gm-boss-root .gb-prompt-math .gb-bracket {
  color: var(--gold);
  font-weight: 400;
  padding: 0 3px;
}
.gm-boss-root .gb-prompt-math sup,
.gm-boss-root .gb-card-expr sup {
  font-size: 0.66em;
  line-height: 0;
  vertical-align: super;
  margin-left: 0.5px;
}
.gm-boss-root .gb-prompt-math sub {
  font-size: 0.58em;
  line-height: 0;
  vertical-align: sub;
  color: var(--gold-bright);
  margin: 0 3px 0 1px;
}

/* ---------- END-OF-BATTLE OVERLAY ---------- */
.gm-boss-root .gb-end-overlay {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: radial-gradient(circle at 50% 45%, rgba(10, 18, 24, 0.52) 0%, rgba(6, 10, 14, 0.84) 100%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.36s ease;
}
.gm-boss-root .gb-end-overlay.is-open {
  opacity: 1;
  pointer-events: auto;
}
.gm-boss-root .gb-end-card {
  width: min(410px, 100%);
  padding: 22px 24px 20px;
  border-radius: 12px;
  text-align: center;
  position: relative;
  background:
    radial-gradient(ellipse at 50% 0%, rgba(244, 211, 126, 0.16) 0%, rgba(12, 18, 24, 0) 68%),
    linear-gradient(180deg, rgba(17, 25, 33, 0.96) 0%, rgba(9, 14, 19, 0.98) 100%);
  border: 1px solid rgba(244, 211, 126, 0.62);
  box-shadow:
    0 20px 52px rgba(0, 0, 0, 0.85),
    0 0 36px rgba(217, 167, 74, 0.18),
    inset 0 1px 0 rgba(244, 211, 126, 0.35);
  transform: translateY(10px) scale(0.96);
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}
.gm-boss-root .gb-end-overlay.is-open .gb-end-card {
  transform: translateY(0) scale(1);
}
.gm-boss-root .gb-end-overlay.is-defeat .gb-end-card {
  border-color: rgba(207, 54, 45, 0.68);
  background:
    radial-gradient(ellipse at 50% 0%, rgba(207, 54, 45, 0.20) 0%, rgba(12, 18, 24, 0) 68%),
    linear-gradient(180deg, rgba(22, 15, 19, 0.96) 0%, rgba(10, 12, 16, 0.98) 100%);
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.85), 0 0 36px rgba(207, 54, 45, 0.22);
}
.gm-boss-root .gb-end-eyebrow {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--teal);
  margin-bottom: 4px;
}
.gm-boss-root .gb-end-overlay.is-defeat .gb-end-eyebrow {
  color: var(--crimson-bright);
}
.gm-boss-root .gb-end-title {
  font-family: Georgia, "Palatino Linotype", serif;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--gold-bright);
  text-shadow: 0 2px 14px rgba(217, 167, 74, 0.45);
  margin: 0 0 8px;
}
.gm-boss-root .gb-end-overlay.is-defeat .gb-end-title {
  color: #ffb8b2;
  text-shadow: 0 2px 14px rgba(207, 54, 45, 0.5);
}
.gm-boss-root .gb-end-stats {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 16px;
}
.gm-boss-root .gb-stat-chip {
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(217, 167, 74, 0.28);
  font-size: 12px;
  color: #e6dfd0;
  font-variant-numeric: tabular-nums;
}
.gm-boss-root .gb-replay-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 22px;
  border-radius: 8px;
  border: 1px solid var(--gold-bright);
  background: linear-gradient(180deg, #b8842e 0%, #83591a 100%);
  color: #fff9eb;
  font-family: Georgia, "Palatino Linotype", serif;
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 240, 195, 0.5);
  transition: transform 0.16s ease, filter 0.16s ease, box-shadow 0.16s ease;
}
.gm-boss-root .gb-replay-btn:hover {
  transform: translateY(-2px);
  filter: brightness(1.12);
  box-shadow: 0 10px 26px rgba(217, 167, 74, 0.35), inset 0 1px 0 rgba(255, 240, 195, 0.65);
}
.gm-boss-root .gb-replay-btn:active {
  transform: translateY(0);
}

/* ---------- ORNATE GOLD DIVIDER ---------- */
.gm-boss-root .gb-divider {
  position: relative;
  height: 2px;
  background: linear-gradient(90deg,
    rgba(217, 167, 74, 0.12) 0%,
    rgba(217, 167, 74, 0.72) 28%,
    rgba(244, 211, 126, 0.95) 50%,
    rgba(217, 167, 74, 0.72) 72%,
    rgba(217, 167, 74, 0.12) 100%);
}
.gm-boss-root .gb-divider::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 9px;
  height: 9px;
  background: var(--teal);
  border: 1.5px solid var(--gold-bright);
  transform: translate(-50%, -50%) rotate(45deg);
  box-shadow: 0 0 10px rgba(52, 229, 200, 0.8);
}

/* ---------- LOWER SPELL DECK & BATTLE LOG ---------- */
.gm-boss-root .gb-dock {
  background:
    radial-gradient(ellipse at 50% 0%, rgba(28, 48, 56, 0.42) 0%, rgba(9, 13, 18, 0) 65%),
    linear-gradient(180deg, #0d141b 0%, #080d12 100%);
  padding: 12px 14px 14px;
}

.gm-boss-root .gb-log-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 5px 11px;
  margin-bottom: 11px;
  border-radius: 6px;
  background: linear-gradient(90deg, rgba(18, 27, 35, 0.9) 0%, rgba(13, 19, 26, 0.84) 100%);
  border: 1px solid rgba(217, 167, 74, 0.22);
  border-left: 3px solid var(--gold);
  font-size: 12.5px;
  color: #d8d4c8;
  transition: border-color 0.22s ease, background 0.22s ease;
}
.gm-boss-root .gb-log-strip.is-hit {
  border-left-color: var(--teal);
  background: linear-gradient(90deg, rgba(16, 42, 42, 0.85) 0%, rgba(13, 21, 26, 0.88) 100%);
  color: #e4fff9;
}
.gm-boss-root .gb-log-strip.is-crit {
  border-left-color: var(--gold-bright);
  background: linear-gradient(90deg, rgba(48, 35, 16, 0.88) 0%, rgba(15, 20, 26, 0.9) 100%);
  color: #fff3cf;
}
.gm-boss-root .gb-log-strip.is-miss {
  border-left-color: var(--crimson-bright);
  background: linear-gradient(90deg, rgba(50, 18, 20, 0.88) 0%, rgba(16, 17, 22, 0.9) 100%);
  color: #ffd9d5;
}
.gm-boss-root .gb-log-tag {
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(217, 167, 74, 0.16);
  color: var(--gold-bright);
  flex: 0 0 auto;
}
.gm-boss-root .gb-log-strip.is-hit .gb-log-tag {
  background: rgba(52, 229, 200, 0.18);
  color: var(--teal);
}
.gm-boss-root .gb-log-strip.is-crit .gb-log-tag {
  background: rgba(244, 211, 126, 0.24);
  color: #ffe28c;
}
.gm-boss-root .gb-log-strip.is-miss .gb-log-tag {
  background: rgba(255, 91, 77, 0.22);
  color: #ff8e85;
}
.gm-boss-root .gb-log-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 4 Sculpted Dark-Fantasy Spell Cards */
.gm-boss-root .gb-cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.gm-boss-root .gb-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 112px;
  padding: 9px 10px 10px;
  border-radius: 9px;
  border: 1px solid rgba(217, 167, 74, 0.42);
  background:
    radial-gradient(ellipse at 50% 0%, rgba(52, 229, 200, 0.07) 0%, transparent 65%),
    linear-gradient(180deg, #17222c 0%, #10171f 62%, #0c1218 100%);
  color: var(--ink);
  cursor: pointer;
  text-align: center;
  box-shadow:
    0 6px 18px rgba(0, 0, 0, 0.48),
    inset 0 1px 0 rgba(244, 211, 126, 0.18),
    inset 0 0 0 1px rgba(255, 255, 255, 0.02);
  transition:
    transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    background 0.18s ease;
  outline: none;
}
.gm-boss-root .gb-card:hover:not(:disabled),
.gm-boss-root .gb-card:focus-visible:not(:disabled) {
  transform: translateY(-4px);
  border-color: var(--gold-bright);
  background:
    radial-gradient(ellipse at 50% 0%, rgba(244, 211, 126, 0.16) 0%, transparent 72%),
    linear-gradient(180deg, #1d2b38 0%, #131c26 100%);
  box-shadow:
    0 12px 26px rgba(0, 0, 0, 0.62),
    0 0 18px rgba(217, 167, 74, 0.28),
    inset 0 1px 0 rgba(255, 238, 185, 0.42);
}
.gm-boss-root .gb-card:active:not(:disabled) {
  transform: translateY(-1px) scale(0.99);
}
.gm-boss-root .gb-card:disabled {
  cursor: default;
}

.gm-boss-root .gb-card.is-correct {
  border-color: var(--teal);
  background:
    radial-gradient(ellipse at 50% 30%, rgba(52, 229, 200, 0.24) 0%, transparent 75%),
    linear-gradient(180deg, #133132 0%, #0d1d21 100%);
  box-shadow: 0 0 24px rgba(52, 229, 200, 0.42), inset 0 1px 0 rgba(160, 255, 238, 0.45);
  transform: translateY(-4px);
}
.gm-boss-root .gb-card.is-wrong {
  border-color: var(--crimson-bright);
  background:
    radial-gradient(ellipse at 50% 30%, rgba(235, 66, 60, 0.24) 0%, transparent 75%),
    linear-gradient(180deg, #321619 0%, #190e12 100%);
  box-shadow: 0 0 20px rgba(235, 66, 60, 0.42);
  animation: gb-card-shake 0.32s ease;
}
.gm-boss-root .gb-card.is-dim {
  opacity: 0.48;
}
@keyframes gb-card-shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-5px); }
  55% { transform: translateX(5px); }
  80% { transform: translateX(-2px); }
}

.gm-boss-root .gb-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-bottom: 4px;
}
.gm-boss-root .gb-card-glyph {
  width: 15px;
  height: 15px;
  color: var(--gold);
  opacity: 0.88;
  transition: color 0.18s ease, filter 0.18s ease;
}
.gm-boss-root .gb-card:hover:not(:disabled) .gb-card-glyph {
  color: var(--teal);
  filter: drop-shadow(0 0 5px rgba(52, 229, 200, 0.75));
}
.gm-boss-root .gb-card-key {
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 13, 18, 0.76);
  border: 1px solid rgba(217, 167, 74, 0.38);
  color: var(--gold-bright);
}

.gm-boss-root .gb-card-expr {
  font-family: Georgia, "Times New Roman", "Cambria Math", serif;
  font-size: 17px;
  font-weight: 700;
  color: #fbf7ee;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.75);
  padding: 6px 2px;
  line-height: 1.22;
  word-break: break-word;
}

.gm-boss-root .gb-card-foot {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: rgba(217, 167, 74, 0.65);
  transition: color 0.18s ease;
}
.gm-boss-root .gb-card:hover:not(:disabled) .gb-card-foot {
  color: var(--gold-bright);
}

/* ---------- RESPONSIVE MOBILE (<= 640px) ---------- */
@media (max-width: 640px) {
  .gm-boss-root .gb-stage {
    height: 282px;
  }
  .gm-boss-root .gb-top-hud {
    top: 8px;
    left: 8px;
    right: 8px;
    flex-direction: column;
    gap: 6px;
  }
  .gm-boss-root .gb-boss-plaque {
    width: 100%;
    max-width: none;
    padding: 6px 10px 7px;
  }
  .gm-boss-root .gb-boss-name {
    font-size: 11px;
    letter-spacing: 0.07em;
  }
  .gm-boss-root .gb-hp-text {
    font-size: 10.5px;
  }
  .gm-boss-root .gb-streak-pill {
    display: none;
  }
  .gm-boss-root .gb-hp-track {
    height: 10px;
  }
  .gm-boss-root .gb-right-hud {
    width: 100%;
    justify-content: space-between;
  }
  .gm-boss-root .gb-hearts-pill {
    height: 28px;
    padding: 0 9px;
    gap: 4px;
  }
  .gm-boss-root .gb-heart {
    width: 14px;
    height: 14px;
  }
  .gm-boss-root .gb-icon-btn {
    width: 28px;
    height: 28px;
  }
  .gm-boss-root .gb-challenge-wrap {
    bottom: 8px;
    width: calc(100% - 16px);
  }
  .gm-boss-root .gb-intent-badge {
    font-size: 9.5px;
    padding: 2px 10px;
    margin-bottom: -8px;
  }
  .gm-boss-root .gb-scroll-plaque {
    padding: 13px 12px 9px;
  }
  .gm-boss-root .gb-prompt-math {
    font-size: 17px;
  }
  .gm-boss-root .gb-dock {
    padding: 9px 9px 10px;
  }
  .gm-boss-root .gb-log-strip {
    font-size: 11.5px;
    padding: 5px 8px;
    margin-bottom: 8px;
    min-height: 28px;
  }
  .gm-boss-root .gb-log-text {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .gm-boss-root .gb-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .gm-boss-root .gb-card {
    min-height: 76px;
    padding: 7px 8px 8px;
  }
  .gm-boss-root .gb-card-expr {
    font-size: 15px;
    padding: 3px 0;
  }
  .gm-boss-root .gb-card-foot {
    display: none;
  }
  .gm-boss-root .gb-end-card {
    padding: 16px 16px 15px;
  }
  .gm-boss-root .gb-end-title {
    font-size: 18px;
  }
}
`;

// Curated Calculus Differentiation & Limits Deck (EN + PT-BR)
const QUESTIONS = [
  {
    intentEn: "Casting Chain Rule",
    intentPt: "Lançando Regra da Cadeia",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>sin(3x)<span class="gb-bracket">]</span>`,
    answer: `3 cos(3x)`,
    options: [`3 cos(3x)`, `cos(3x)`, `−3 cos(3x)`, `3 sin(3x)`],
    ruleEn: `Chain Rule: d/dx[sin(u)] = cos(u)·u' → 3 cos(3x)`,
    rulePt: `Regra da Cadeia: d/dx[sin(u)] = cos(u)·u' → 3 cos(3x)`,
  },
  {
    intentEn: "Casting Power Rule",
    intentPt: "Lançando Regra da Potência",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>x<sup>3</sup> − 4x<span class="gb-bracket">]</span>`,
    answer: `3x<sup>2</sup> − 4`,
    options: [`3x<sup>2</sup> − 4`, `3x<sup>2</sup> − 4x`, `x<sup>2</sup> − 4`, `3x<sup>3</sup> − 4`],
    ruleEn: `Power Rule: d/dx[xⁿ] = n·xⁿ⁻¹ → 3x² − 4`,
    rulePt: `Regra da Potência: d/dx[xⁿ] = n·xⁿ⁻¹ → 3x² − 4`,
  },
  {
    intentEn: "Casting Exponential Surge",
    intentPt: "Lançando Surto Exponencial",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>e<sup>2x</sup><span class="gb-bracket">]</span>`,
    answer: `2e<sup>2x</sup>`,
    options: [`2e<sup>2x</sup>`, `e<sup>2x</sup>`, `2xe<sup>2x−1</sup>`, `½ e<sup>2x</sup>`],
    ruleEn: `Exp + Chain Rule: d/dx[eᵘ] = eᵘ·u' → 2e²ˣ`,
    rulePt: `Exp + Cadeia: d/dx[eᵘ] = eᵘ·u' → 2e²ˣ`,
  },
  {
    intentEn: "Casting Logarithmic Hex",
    intentPt: "Lançando Feitiço Logarítmico",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>ln(5x)<span class="gb-bracket">]</span>`,
    answer: `1 / x`,
    options: [`1 / x`, `5 / x`, `1 / (5x)`, `ln(5)`],
    ruleEn: `d/dx[ln(5x)] = (1 / 5x)·5 = 1/x (the factor 5 cancels!)`,
    rulePt: `d/dx[ln(5x)] = (1 / 5x)·5 = 1/x (o fator 5 cancela!)`,
  },
  {
    intentEn: "Casting Product Rule",
    intentPt: "Lançando Regra do Produto",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>x · e<sup>x</sup><span class="gb-bracket">]</span>`,
    answer: `(x + 1)e<sup>x</sup>`,
    options: [`(x + 1)e<sup>x</sup>`, `x · e<sup>x</sup>`, `e<sup>x</sup>`, `x · e<sup>x−1</sup>`],
    ruleEn: `Product Rule: (x)'eˣ + x(eˣ)' = eˣ + xeˣ = (x + 1)eˣ`,
    rulePt: `Regra do Produto: (x)'eˣ + x(eˣ)' = eˣ + xeˣ = (x + 1)eˣ`,
  },
  {
    intentEn: "Casting Fundamental Limit",
    intentPt: "Lançando Limite Fundamental",
    promptHtml: `<span class="gb-op">lim</span><sub>x→0</sub><span class="gb-bracket">(</span>sin(x) / x<span class="gb-bracket">)</span>`,
    answer: `1`,
    options: [`1`, `0`, `∞`, `cos(x)`],
    ruleEn: `Fundamental Trig Limit (or L'Hôpital): cos(0) / 1 = 1`,
    rulePt: `Limite Trigonométrico Fundamental (ou L'Hôpital): cos(0) / 1 = 1`,
  },
  {
    intentEn: "Casting Nested Chain",
    intentPt: "Lançando Cadeia Composta",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>cos(x<sup>2</sup>)<span class="gb-bracket">]</span>`,
    answer: `−2x sin(x<sup>2</sup>)`,
    options: [`−2x sin(x<sup>2</sup>)`, `−sin(x<sup>2</sup>)`, `2x sin(x<sup>2</sup>)`, `−2x cos(x<sup>2</sup>)`],
    ruleEn: `Chain Rule: −sin(x²) · (x²)' = −2x sin(x²)`,
    rulePt: `Regra da Cadeia: −sin(x²) · (x²)' = −2x sin(x²)`,
  },
  {
    intentEn: "Casting Radical Power",
    intentPt: "Lançando Potência Radical",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>√x<span class="gb-bracket">]</span>`,
    answer: `1 / (2√x)`,
    options: [`1 / (2√x)`, `1 / √x`, `2√x`, `−1 / (2√x)`],
    ruleEn: `Rewrite √x = x¹ᐟ² → (1/2)x⁻¹ᐟ² = 1 / (2√x)`,
    rulePt: `Reescreva √x = x¹ᐟ² → (1/2)x⁻¹ᐟ² = 1 / (2√x)`,
  },
  {
    intentEn: "Casting Trig Strike",
    intentPt: "Lançando Golpe Trigonométrico",
    promptHtml: `<span class="gb-op">d/dx</span><span class="gb-bracket">[</span>tan(x)<span class="gb-bracket">]</span>`,
    answer: `sec<sup>2</sup>(x)`,
    options: [`sec<sup>2</sup>(x)`, `−sec<sup>2</sup>(x)`, `csc<sup>2</sup>(x)`, `sec(x) tan(x)`],
    ruleEn: `Quotient Rule on sin(x)/cos(x) gives 1/cos²(x) = sec²(x)`,
    rulePt: `Regra do Quociente em sin(x)/cos(x) dá 1/cos²(x) = sec²(x)`,
  },
  {
    intentEn: "Casting Asymptotic Ward",
    intentPt: "Lançando Barreira Assintótica",
    promptHtml: `<span class="gb-op">lim</span><sub>x→∞</sub><span class="gb-bracket">(</span>(3x<sup>2</sup> + 1) / (x<sup>2</sup> − 5)<span class="gb-bracket">)</span>`,
    answer: `3`,
    options: [`3`, `0`, `∞`, `−1 / 5`],
    ruleEn: `Equal highest power (x²): ratio of leading terms 3 / 1 = 3`,
    rulePt: `Mesmo maior grau (x²): razão dos coeficientes líderes 3 / 1 = 3`,
  },
];

// 4 bespoke arcane rune SVG glyphs for the 4 spell cards
const CARD_GLYPHS = [
  // Arcane Flame
  `<svg class="gb-card-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5c2.2 3.1 6 5.6 6 10.2a6 6 0 1 1-12 0c0-2.7 1.5-5.3 3.4-7.1.3 1.7 1.1 2.7 2.2 3.1-.4-2.2-.3-4.2.4-6.2Z"/></svg>`,
  // Storm Bolt
  `<svg class="gb-card-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z"/></svg>`,
  // Emerald Crystal
  `<svg class="gb-card-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 18.5 8.5 12 22 5.5 8.5 12 2Z"/><path d="M5.5 8.5h13M12 2v20"/></svg>`,
  // Astral Crescent
  `<svg class="gb-card-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.2 8.2 0 1 1 9.5 4a6.6 6.6 0 0 0 10.5 10.5Z"/><path d="M16 4v3M14.5 5.5h3"/></svg>`,
];

const HEART_SVG = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M12 21.35 10.55 20.03C5.4 15.36 2 12.27 2 8.5 2 5.41 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.08C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.41 22 8.5c0 3.77-3.4 6.86-8.55 11.53L12 21.35Z"/></svg>`;
const SOUND_ON_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.5 9.5 0 0 1 0 13"/></svg>`;
const SOUND_OFF_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`;
const RESET_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;
const SWORD_SVG = `<svg class="gb-intent-sword" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6"/><path d="m16 16 4 4"/><path d="m19 21 2-2"/></svg>`;
const CREST_SVG = `<svg class="gb-boss-crest" viewBox="0 0 24 24" fill="none"><path d="M12 1.5 17.5 8.5 12 22.5 6.5 8.5 12 1.5Z" fill="#34e5c8" stroke="#f4d37e" stroke-width="1.6"/><path d="M12 4.5 14.8 9 12 18.5 9.2 9 12 4.5Z" fill="#a8fff0" opacity="0.65"/></svg>`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.dataset.gm = "boss";
  st.textContent = CSS;
  document.head.appendChild(st);
}

function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createAudioEngine() {
  let ctx = null;
  let muted = false;
  let noiseBuf = null;

  function unlock() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuf && ctx) {
      const len = Math.floor(ctx.sampleRate * 0.45);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  function playHover() {
    if (muted || !ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.028);
    g.gain.setValueAtTime(0.016, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  function playSlash(isCrit) {
    const ac = unlock();
    if (!ac) return;
    const now = ac.currentTime;

    // 1. Filtered noise sword whoosh
    if (noiseBuf) {
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 2.1;
      bp.frequency.setValueAtTime(isCrit ? 3200 : 2400, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.19);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isCrit ? 0.10 : 0.085, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      src.connect(bp).connect(g).connect(ac.destination);
      src.start(now);
      src.stop(now + 0.22);
    }

    // 2. Metallic arcane steel ring
    const blade = ac.createOscillator();
    const bg = ac.createGain();
    blade.type = "sawtooth";
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2800, now);
    lp.frequency.exponentialRampToValueAtTime(480, now + 0.18);
    blade.frequency.setValueAtTime(isCrit ? 980 : 760, now);
    blade.frequency.exponentialRampToValueAtTime(220, now + 0.17);
    bg.gain.setValueAtTime(0.06, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    blade.connect(lp).connect(bg).connect(ac.destination);
    blade.start(now);
    blade.stop(now + 0.2);

    // 3. Crystal impact resonance (richer golden chord on CRIT)
    const notes = isCrit ? [587.33, 880, 1174.66, 1479.98] : [523.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = i % 2 === 0 ? "triangle" : "sine";
      const t = now + 0.025 + i * 0.028;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(isCrit ? 0.055 : 0.042, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (isCrit ? 0.42 : 0.24));
      osc.connect(g).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  function playMiss() {
    const ac = unlock();
    if (!ac) return;
    const now = ac.currentTime;

    // Heavy sub-bass boss impact thud
    const sub = ac.createOscillator();
    const sg = ac.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.34);
    sg.gain.setValueAtTime(0.11, now);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    sub.connect(sg).connect(ac.destination);
    sub.start(now);
    sub.stop(now + 0.4);

    // Gritty low Hydra roar
    const roar = ac.createOscillator();
    const lp = ac.createBiquadFilter();
    const rg = ac.createGain();
    roar.type = "sawtooth";
    roar.frequency.setValueAtTime(98, now);
    roar.frequency.linearRampToValueAtTime(64, now + 0.26);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.3);
    rg.gain.setValueAtTime(0.075, now);
    rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    roar.connect(lp).connect(rg).connect(ac.destination);
    roar.start(now);
    roar.stop(now + 0.34);
  }

  function playVictory() {
    const ac = unlock();
    if (!ac) return;
    const now = ac.currentTime;
    // Warm triumphant brass-like fanfare (D major arpeggio + fifth)
    const fanfare = [
      { f: 293.66, t: 0.0, d: 0.26 },
      { f: 369.99, t: 0.11, d: 0.26 },
      { f: 440.0, t: 0.22, d: 0.3 },
      { f: 587.33, t: 0.34, d: 0.72 },
      { f: 880.0, t: 0.38, d: 0.65 },
    ];
    fanfare.forEach(({ f, t, d }) => {
      const osc = ac.createOscillator();
      const lp = ac.createBiquadFilter();
      const g = ac.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, now + t);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1600, now + t);
      lp.frequency.exponentialRampToValueAtTime(700, now + t + d);
      g.gain.setValueAtTime(0.001, now + t);
      g.gain.linearRampToValueAtTime(0.052, now + t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + d);
      osc.connect(lp).connect(g).connect(ac.destination);
      osc.start(now + t);
      osc.stop(now + t + d + 0.04);
    });
  }

  function playDefeat() {
    const ac = unlock();
    if (!ac) return;
    const now = ac.currentTime;
    [220, 174.61, 146.83].forEach((f, idx) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      const t = now + idx * 0.18;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(g).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  return {
    unlock,
    playHover,
    playSlash,
    playMiss,
    playVictory,
    playDefeat,
    isMuted: () => muted,
    toggleMute() {
      muted = !muted;
      if (!muted) unlock();
      return muted;
    },
    destroy() {
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  if (!container) return () => {};
  ensureStyle();

  const T = pt
    ? {
        bossName: "A HIDRA DAS DERIVADAS · NV. 4",
        castSpell: "LANÇAR FEITIÇO",
        introTag: "BATALHA",
        introMsg: "Escolha a derivada certa (ou aperte 1–4) para golpear a Hidra!",
        hitTag: "GOLPE",
        critTag: "CRÍTICO!",
        missTag: "CONTRA-ATAQUE",
        critReady: (n) => `✦ COMBO ×${n}`,
        victoryEye: "SANTUÁRIO PURIFICADO",
        victoryTitle: "HIDRA DERROTADA ★",
        defeatEye: "A HIDRA PREVALECEU",
        defeatTitle: "DERROTADO NO SANTUÁRIO",
        replayWin: "Desafiar Novamente ↻",
        replayLose: "Tentar Novamente ↻",
        statAcc: (ok, tot) => `Precisão ${ok}/${tot}`,
        statStreak: (s) => `Melhor Combo ×${s}`,
        statHearts: (h) => `Vidas ${h}/3`,
        statBossLeft: (hp) => `HP da Hidra: ${hp}/100`,
        muteTitle: "Silenciar / ativar som",
        resetTitle: "Reiniciar batalha",
      }
    : {
        bossName: "THE DERIVATIVE HYDRA · LV. 4",
        castSpell: "CAST SPELL",
        introTag: "BATTLE",
        introMsg: "Strike with the exact derivative (or press keys 1–4) to cleave the Hydra!",
        hitTag: "STRIKE",
        critTag: "CRIT!",
        missTag: "COUNTER",
        critReady: (n) => `✦ STREAK ×${n}`,
        victoryEye: "SANCTUM CLEARED",
        victoryTitle: "HYDRA VANQUISHED ★",
        defeatEye: "THE HYDRA PREVAILS",
        defeatTitle: "FALLEN IN THE SANCTUM",
        replayWin: "Challenge Again ↻",
        replayLose: "Rise Again ↻",
        statAcc: (ok, tot) => `Accuracy ${ok}/${tot}`,
        statStreak: (s) => `Best Streak ×${s}`,
        statHearts: (h) => `Hearts ${h}/3`,
        statBossLeft: (hp) => `Hydra HP Left: ${hp}/100`,
        muteTitle: "Toggle combat audio",
        resetTitle: "Restart battle",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const audio = createAudioEngine();
  const timers = new Set();
  const later = (fn, ms) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const clearAllTimers = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  };

  container.innerHTML = `
    <div class="gm-boss-root" role="region" aria-label="${T.bossName}">
      <div class="gb-stage">
        <canvas class="gb-canvas" aria-hidden="true"></canvas>

        <div class="gb-top-hud">
          <div class="gb-boss-plaque">
            <div class="gb-boss-head">
              <div class="gb-boss-name-wrap">
                ${CREST_SVG}
                <span class="gb-boss-name">${T.bossName}</span>
              </div>
              <div class="gb-boss-meta">
                <span class="gb-streak-pill" data-gb-streak></span>
                <span class="gb-hp-text" data-gb-hp-text>100 / 100</span>
              </div>
            </div>
            <div class="gb-hp-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" data-gb-hp-bar>
              <div class="gb-hp-ghost" data-gb-hp-ghost style="width:100%"></div>
              <div class="gb-hp-fill" data-gb-hp-fill style="width:100%"></div>
              <div class="gb-hp-ticks"></div>
            </div>
          </div>

          <div class="gb-right-hud">
            <div class="gb-hearts-pill" data-gb-hearts aria-label="Player vitality"></div>
            <div class="gb-btn-group">
              <button type="button" class="gb-icon-btn" data-gb-mute title="${T.muteTitle}" aria-label="${T.muteTitle}">${SOUND_ON_SVG}</button>
              <button type="button" class="gb-icon-btn" data-gb-reset title="${T.resetTitle}" aria-label="${T.resetTitle}">${RESET_SVG}</button>
            </div>
          </div>
        </div>

        <div class="gb-challenge-wrap" data-gb-challenge>
          <div class="gb-intent-badge">
            ${SWORD_SVG}
            <span data-gb-intent></span>
          </div>
          <div class="gb-scroll-plaque">
            <span class="gb-corner tl"></span>
            <span class="gb-corner tr"></span>
            <span class="gb-corner bl"></span>
            <span class="gb-corner br"></span>
            <div class="gb-prompt-math" data-gb-prompt></div>
          </div>
        </div>

        <div class="gb-end-overlay" data-gb-end>
          <div class="gb-end-card">
            <span class="gb-corner tl"></span>
            <span class="gb-corner tr"></span>
            <span class="gb-corner bl"></span>
            <span class="gb-corner br"></span>
            <div class="gb-end-eyebrow" data-gb-end-eye></div>
            <h3 class="gb-end-title" data-gb-end-title></h3>
            <div class="gb-end-stats" data-gb-end-stats></div>
            <button type="button" class="gb-replay-btn" data-gb-replay></button>
          </div>
        </div>
      </div>

      <div class="gb-divider"></div>

      <div class="gb-dock">
        <div class="gb-log-strip" data-gb-log>
          <span class="gb-log-tag" data-gb-log-tag>${T.introTag}</span>
          <span class="gb-log-text" data-gb-log-text>${T.introMsg}</span>
        </div>
        <div class="gb-cards" data-gb-cards></div>
      </div>
    </div>
  `;

  const root = container.querySelector(".gm-boss-root");
  const stageEl = root.querySelector(".gb-stage");
  const canvas = root.querySelector(".gb-canvas");
  const ctx = canvas.getContext("2d");

  const hpTextEl = root.querySelector("[data-gb-hp-text]");
  const hpBarEl = root.querySelector("[data-gb-hp-bar]");
  const hpFillEl = root.querySelector("[data-gb-hp-fill]");
  const hpGhostEl = root.querySelector("[data-gb-hp-ghost]");
  const streakEl = root.querySelector("[data-gb-streak]");
  const heartsEl = root.querySelector("[data-gb-hearts]");
  const muteBtn = root.querySelector("[data-gb-mute]");
  const resetBtn = root.querySelector("[data-gb-reset]");
  const challengeWrap = root.querySelector("[data-gb-challenge]");
  const intentEl = root.querySelector("[data-gb-intent]");
  const promptEl = root.querySelector("[data-gb-prompt]");
  const logEl = root.querySelector("[data-gb-log]");
  const logTagEl = root.querySelector("[data-gb-log-tag]");
  const logTextEl = root.querySelector("[data-gb-log-text]");
  const cardsEl = root.querySelector("[data-gb-cards]");
  const endOverlay = root.querySelector("[data-gb-end]");
  const endEyeEl = root.querySelector("[data-gb-end-eye]");
  const endTitleEl = root.querySelector("[data-gb-end-title]");
  const endStatsEl = root.querySelector("[data-gb-end-stats]");
  const replayBtn = root.querySelector("[data-gb-replay]");

  // Load real illustrated assets
  const arenaImg = new Image();
  arenaImg.decoding = "async";
  arenaImg.src = `${base}boss-arena.webp`;

  const hydraImg = new Image();
  hydraImg.decoding = "async";
  hydraImg.src = `${base}boss-hydra.webp`;

  // Offscreen tinted silhouette buffer for pure-white impact flash with zero rectangular halo
  const flashCanvas = document.createElement("canvas");
  const flashCtx = flashCanvas.getContext("2d");
  let flashReady = false;

  hydraImg.addEventListener("load", () => {
    flashCanvas.width = hydraImg.naturalWidth || 920;
    flashCanvas.height = hydraImg.naturalHeight || 685;
    flashCtx.clearRect(0, 0, flashCanvas.width, flashCanvas.height);
    flashCtx.drawImage(hydraImg, 0, 0);
    flashCtx.globalCompositeOperation = "source-in";
    flashCtx.fillStyle = "#fffaf0";
    flashCtx.fillRect(0, 0, flashCanvas.width, flashCanvas.height);
    flashCtx.globalCompositeOperation = "source-over";
    flashReady = true;
  });

  // Game & VFX state
  const state = {
    hp: 100,
    maxHp: 100,
    hearts: 3,
    maxHearts: 3,
    streak: 0,
    bestStreak: 0,
    hits: 0,
    attempts: 0,
    deck: [],
    qIndex: 0,
    currentQ: null,
    currentOptions: [],
    locked: false,
    status: "playing", // "playing" | "victory" | "defeat"

    // Animation & VFX
    time: 0,
    hitStop: 0,
    camShake: 0,
    hydraFlash: 0,
    hydraRecoilX: 0,
    hydraRecoilRot: 0,
    hydraLunge: 0,
    hydraOpacity: 1,
    crimsonPulse: 0,
    goldPulse: 0,
    slashes: [],
    shockwaves: [],
    particles: [],
    popups: [],
    embers: [],
  };

  let viewW = 920;
  let viewH = 356;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeCanvas() {
    const rect = stageEl.getBoundingClientRect();
    viewW = Math.max(280, Math.round(rect.width || 920));
    viewH = Math.max(220, Math.round(rect.height || 356));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seedEmbers() {
    state.embers = Array.from({ length: 30 }, (_, i) => ({
      x: Math.random() * viewW,
      y: Math.random() * viewH,
      r: 1.1 + (i % 4) * 0.65,
      vy: -(12 + Math.random() * 22),
      vx: (Math.random() - 0.5) * 10,
      phase: Math.random() * Math.PI * 2,
      kind: i % 3 === 0 ? "gold" : "teal",
      alpha: 0.35 + Math.random() * 0.55,
    }));
  }

  function getHydraAnchor() {
    const compact = viewW <= 600;
    const h = compact ? Math.min(144, viewH * 0.50) : Math.min(188, viewH * 0.53);
    const ratio = hydraImg.naturalWidth && hydraImg.naturalHeight
      ? hydraImg.naturalWidth / hydraImg.naturalHeight
      : 920 / 685;
    const w = h * ratio;
    const cx = viewW * 0.5;
    const cy = compact ? viewH * 0.495 : viewH * 0.492;
    return { cx, cy, w, h };
  }

  function spawnCrystalSparks(cx, cy, count, isCrit) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 95 + Math.random() * (isCrit ? 290 : 220);
      const isGold = isCrit ? Math.random() < 0.62 : Math.random() < 0.35;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * 60,
        y: cy + (Math.random() - 0.5) * 44,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 3 + Math.random() * (isCrit ? 5.5 : 4.2),
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        life: 0.48 + Math.random() * 0.42,
        maxLife: 0.9,
        color: isGold ? (Math.random() < 0.5 ? "#ffe799" : "#e6a93c") : (Math.random() < 0.5 ? "#78ffea" : "#24d9be"),
        shape: Math.random() < 0.65 ? "shard" : "spark",
        gravity: 340,
      });
    }
  }

  function spawnCrimsonBurst(cx, cy) {
    for (let i = 0; i < 28; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 210;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * 50,
        y: cy + (Math.random() - 0.5) * 40,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 4.5,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 9,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        color: Math.random() < 0.55 ? "#ff5c4d" : "#f5a53c",
        shape: "shard",
        gravity: 120,
      });
    }
  }

  function spawnVictoryShower() {
    const { cx, cy } = getHydraAnchor();
    for (let i = 0; i < 82; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 250;
      const gold = Math.random() < 0.64;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * 140,
        y: cy + (Math.random() - 0.5) * 100,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 95,
        size: 3.2 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        life: 1.1 + Math.random() * 0.9,
        maxLife: 2.0,
        color: gold ? (Math.random() < 0.5 ? "#fff0b3" : "#e5ab3e") : "#5efce0",
        shape: "shard",
        gravity: 130,
      });
    }
  }

  function spawnSlash(isCrit) {
    const { cx, cy, w, h } = getHydraAnchor();
    const span = Math.max(w * 0.62, 130);
    state.slashes.push({
      cx,
      cy: cy - h * 0.04,
      len: span,
      angle: -0.58,
      life: 0.30,
      maxLife: 0.30,
      color: isCrit ? "#ffdf78" : "#5efce0",
      glow: isCrit ? "#f2a429" : "#1dd4b8",
      width: isCrit ? 12 : 9,
    });
    if (isCrit) {
      state.slashes.push({
        cx,
        cy: cy - h * 0.02,
        len: span * 0.94,
        angle: 0.62,
        life: 0.34,
        maxLife: 0.34,
        delay: 0.045,
        color: "#fff3b8",
        glow: "#f4b23c",
        width: 11,
      });
    }
    state.shockwaves.push({
      x: cx,
      y: cy - h * 0.04,
      r: 18,
      maxR: isCrit ? 170 : 122,
      life: 0.34,
      maxLife: 0.34,
      color: isCrit ? "rgba(244, 211, 126, 0.95)" : "rgba(52, 229, 200, 0.88)",
      lineWidth: isCrit ? 4.5 : 3,
    });
  }

  function spawnPopup(text, subtext, kind) {
    const { cx, cy, h } = getHydraAnchor();
    state.popups.push({
      text,
      subtext: subtext || "",
      kind, // "hit" | "crit" | "miss"
      x: cx + (Math.random() - 0.5) * 44,
      y: cy - h * 0.24,
      vy: kind === "crit" ? -68 : -54,
      life: kind === "crit" ? 1.15 : 0.96,
      maxLife: kind === "crit" ? 1.15 : 0.96,
    });
  }

  function renderHearts(hurtPulse = false) {
    let html = "";
    for (let i = 0; i < state.maxHearts; i++) {
      const full = i < state.hearts;
      html += `<span class="gb-heart ${full ? "is-full" : "is-lost"}" aria-hidden="true">${HEART_SVG}</span>`;
    }
    heartsEl.innerHTML = html;
    if (hurtPulse) {
      heartsEl.classList.remove("is-hurt");
      void heartsEl.offsetWidth;
      heartsEl.classList.add("is-hurt");
    }
  }

  function updateHpHud(instant = false) {
    const pct = Math.max(0, Math.min(100, (state.hp / state.maxHp) * 100));
    hpTextEl.textContent = `${state.hp} / ${state.maxHp}`;
    hpBarEl.setAttribute("aria-valuenow", String(state.hp));

    if (instant) {
      hpFillEl.style.transition = "none";
      hpGhostEl.style.transition = "none";
      hpFillEl.style.width = `${pct}%`;
      hpGhostEl.style.width = `${pct}%`;
      void hpFillEl.offsetWidth;
      hpFillEl.style.transition = "";
      hpGhostEl.style.transition = "";
    } else {
      hpFillEl.style.width = `${pct}%`;
      hpGhostEl.style.width = `${pct}%`;
    }

    if (state.streak >= 1) {
      streakEl.textContent = T.critReady(state.streak);
      streakEl.classList.add("is-active");
    } else {
      streakEl.classList.remove("is-active");
    }
  }

  function setLog(mode, tag, text) {
    logEl.className = "gb-log-strip" + (mode ? ` is-${mode}` : "");
    logTagEl.textContent = tag;
    logTextEl.textContent = text;
  }

  function buildDeck() {
    // Keep the iconic Chain Rule opener first so first impressions are instant,
    // then shuffle the remaining curated calculus spells for high replayability.
    const rest = shuffle(QUESTIONS.slice(1));
    state.deck = [QUESTIONS[0], ...rest];
    state.qIndex = 0;
  }

  function renderQuestion() {
    if (state.qIndex >= state.deck.length) {
      state.deck = shuffle(QUESTIONS);
      state.qIndex = 0;
    }
    const q = state.deck[state.qIndex];
    state.currentQ = q;
    state.currentOptions = shuffle(q.options);

    intentEl.textContent = pt ? q.intentPt : q.intentEn;
    promptEl.innerHTML = q.promptHtml;
    challengeWrap.classList.remove("is-hidden");

    cardsEl.innerHTML = state.currentOptions
      .map(
        (optHtml, i) => `
          <button type="button" class="gb-card" data-gb-opt="${i}">
            <span class="gb-corner tl"></span>
            <span class="gb-corner tr"></span>
            <span class="gb-corner bl"></span>
            <span class="gb-corner br"></span>
            <div class="gb-card-top">
              ${CARD_GLYPHS[i]}
              <span class="gb-card-key">${i + 1}</span>
            </div>
            <div class="gb-card-expr">${optHtml}</div>
            <div class="gb-card-foot">${T.castSpell}</div>
          </button>
        `
      )
      .join("");

    cardsEl.querySelectorAll(".gb-card").forEach((btn, idx) => {
      btn.addEventListener("mouseenter", () => audio.playHover());
      btn.addEventListener("click", () => handleAnswer(idx));
    });
  }

  function openEndScreen(won) {
    state.status = won ? "victory" : "defeat";
    challengeWrap.classList.add("is-hidden");
    endOverlay.classList.toggle("is-defeat", !won);
    endEyeEl.textContent = won ? T.victoryEye : T.defeatEye;
    endTitleEl.textContent = won ? T.victoryTitle : T.defeatTitle;
    replayBtn.textContent = won ? T.replayWin : T.replayLose;

    const chips = won
      ? [
          T.statAcc(state.hits, state.attempts),
          T.statStreak(state.bestStreak),
          T.statHearts(state.hearts),
        ]
      : [
          T.statBossLeft(state.hp),
          T.statAcc(state.hits, state.attempts),
          T.statStreak(state.bestStreak),
        ];
    endStatsEl.innerHTML = chips.map((c) => `<span class="gb-stat-chip">${c}</span>`).join("");

    later(() => {
      endOverlay.classList.add("is-open");
    }, won ? 460 : 280);
  }

  function handleAnswer(idx) {
    if (state.locked || state.status !== "playing") return;
    audio.unlock();

    const chosen = state.currentOptions[idx];
    const q = state.currentQ;
    if (!q || chosen === undefined) return;

    state.locked = true;
    state.attempts += 1;

    const buttons = [...cardsEl.querySelectorAll(".gb-card")];
    const isCorrect = chosen === q.answer;
    const ruleText = pt ? q.rulePt : q.ruleEn;
    const { cx, cy } = getHydraAnchor();

    buttons.forEach((b, i) => {
      b.disabled = true;
      if (state.currentOptions[i] === q.answer) {
        if (isCorrect && i === idx) b.classList.add("is-correct");
        else if (!isCorrect) b.classList.add("is-correct");
      } else if (i === idx && !isCorrect) {
        b.classList.add("is-wrong");
      } else {
        b.classList.add("is-dim");
      }
    });

    if (isCorrect) {
      state.hits += 1;
      state.streak += 1;
      if (state.streak > state.bestStreak) state.bestStreak = state.streak;

      const isCrit = state.streak >= 2;
      const dmg = isCrit ? 35 : 25;
      state.hp = Math.max(0, state.hp - dmg);

      // Combat juice: hit-stop, bright white Hydra flash, diagonal arcane slash, recoil, crystal sparks, floating damage!
      state.hitStop = isCrit ? 0.068 : 0.048;
      state.hydraFlash = 1.0;
      state.hydraRecoilX = (Math.random() < 0.5 ? -1 : 1) * (isCrit ? 22 : 15);
      state.hydraRecoilRot = (state.hydraRecoilX > 0 ? 1 : -1) * (isCrit ? 0.12 : 0.08);
      state.camShake = isCrit ? 11 : 7;
      state.goldPulse = isCrit ? 0.55 : 0.25;

      spawnSlash(isCrit);
      spawnCrystalSparks(cx, cy, isCrit ? 48 : 35, isCrit);
      spawnPopup(isCrit ? `CRIT! -${dmg}` : `-${dmg}`, "", isCrit ? "crit" : "hit");
      audio.playSlash(isCrit);
      updateHpHud(false);

      setLog(isCrit ? "crit" : "hit", isCrit ? T.critTag : T.hitTag, `-${dmg} HP · ${ruleText}`);

      if (state.hp <= 0) {
        spawnVictoryShower();
        audio.playVictory();
        openEndScreen(true);
        return;
      }

      later(() => {
        state.qIndex += 1;
        state.locked = false;
        renderQuestion();
      }, 640);
    } else {
      state.streak = 0;
      state.hearts = Math.max(0, state.hearts - 1);

      // Boss counterattack: Hydra lunges forward, crimson shockwave, camera shake, red vignette pulse
      state.hydraLunge = 1.0;
      state.camShake = 14;
      state.crimsonPulse = 0.92;
      state.shockwaves.push({
        x: cx,
        y: cy,
        r: 22,
        maxR: Math.max(viewW * 0.55, 240),
        life: 0.42,
        maxLife: 0.42,
        color: "rgba(255, 76, 62, 0.92)",
        lineWidth: 5,
      });
      spawnCrimsonBurst(cx, cy);
      spawnPopup("-1 ♥", "", "miss");
      audio.playMiss();
      renderHearts(true);
      updateHpHud(false);

      setLog("miss", T.missTag, `-1 ♥ · ${ruleText}`);

      if (state.hearts <= 0) {
        audio.playDefeat();
        openEndScreen(false);
        return;
      }

      later(() => {
        state.qIndex += 1;
        state.locked = false;
        renderQuestion();
      }, 1150);
    }
  }

  function resetBattle() {
    clearAllTimers();
    state.hp = state.maxHp;
    state.hearts = state.maxHearts;
    state.streak = 0;
    state.bestStreak = 0;
    state.hits = 0;
    state.attempts = 0;
    state.locked = false;
    state.status = "playing";
    state.hitStop = 0;
    state.camShake = 0;
    state.hydraFlash = 0;
    state.hydraRecoilX = 0;
    state.hydraRecoilRot = 0;
    state.hydraLunge = 0;
    state.hydraOpacity = 1;
    state.crimsonPulse = 0;
    state.goldPulse = 0;
    state.slashes = [];
    state.shockwaves = [];
    state.particles = [];
    state.popups = [];

    endOverlay.classList.remove("is-open", "is-defeat");
    buildDeck();
    renderHearts(false);
    updateHpHud(true);
    setLog("", T.introTag, T.introMsg);
    renderQuestion();
  }

  // ---------- 60FPS CANVAS RENDERING ----------
  function drawArenaBackdrop(t) {
    if (arenaImg.complete && arenaImg.naturalWidth > 0) {
      const iw = arenaImg.naturalWidth;
      const ih = arenaImg.naturalHeight;
      // Cover-fit with gentle camera drift
      const scale = Math.max((viewW + 24) / iw, (viewH + 24) / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (viewW - dw) * 0.5 + Math.sin(t * 0.42) * 3;
      const dy = (viewH - dh) * 0.46 + Math.cos(t * 0.35) * 2;
      ctx.drawImage(arenaImg, dx, dy, dw, dh);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, viewH);
      g.addColorStop(0, "#12252c");
      g.addColorStop(1, "#090f15");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // Subtle dark atmospheric mood grade so top HUD & Hydra pop with crisp contrast
    const topShade = ctx.createLinearGradient(0, 0, 0, viewH);
    topShade.addColorStop(0, "rgba(6, 11, 16, 0.52)");
    topShade.addColorStop(0.28, "rgba(8, 16, 22, 0.14)");
    topShade.addColorStop(0.76, "rgba(8, 13, 18, 0.24)");
    topShade.addColorStop(1, "rgba(6, 10, 14, 0.72)");
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, viewW, viewH);

    // Flickering emerald brazier firelight overlays matching left & right braziers in boss-arena.webp
    const flickerL = 0.20 + Math.sin(t * 7.3) * 0.035 + Math.sin(t * 13.1) * 0.02;
    const flickerR = 0.20 + Math.cos(t * 6.8 + 1.1) * 0.035 + Math.sin(t * 11.7) * 0.02;
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    const bxL = viewW * 0.155;
    const bxR = viewW * 0.86;
    const by = viewH * 0.36;
    const br = Math.min(viewW * 0.22, 165);

    const gL = ctx.createRadialGradient(bxL, by, 4, bxL, by, br);
    gL.addColorStop(0, `rgba(92, 255, 224, ${flickerL})`);
    gL.addColorStop(0.45, `rgba(34, 210, 182, ${flickerL * 0.48})`);
    gL.addColorStop(1, "rgba(34, 210, 182, 0)");
    ctx.fillStyle = gL;
    ctx.fillRect(bxL - br, by - br, br * 2, br * 2);

    const gR = ctx.createRadialGradient(bxR, by, 4, bxR, by, br);
    gR.addColorStop(0, `rgba(92, 255, 224, ${flickerR})`);
    gR.addColorStop(0.45, `rgba(34, 210, 182, ${flickerR * 0.48})`);
    gR.addColorStop(1, "rgba(34, 210, 182, 0)");
    ctx.fillStyle = gR;
    ctx.fillRect(bxR - br, by - br, br * 2, br * 2);

    ctx.restore();
  }

  function drawHydra(t) {
    if (state.hydraOpacity <= 0.01) return;
    const { cx, cy, w, h } = getHydraAnchor();
    const enraged = state.hp > 0 && state.hp <= 35;
    const bobSpeed = enraged ? 3.1 : 1.9;
    const bobY = Math.sin(t * bobSpeed) * (enraged ? 6.5 : 5.2);
    const breath = 1 + Math.sin(t * bobSpeed - 0.8) * 0.018;

    // Lunge curve during boss counterattack
    const lungeCurve = Math.sin(state.hydraLunge * Math.PI);
    const lungeScale = 1 + lungeCurve * 0.17;
    const lungeY = lungeCurve * 22;

    // Pulsing mineral-teal arcane rune shadow directly beneath the Hydra on the stone floor
    const shadowY = cy + h * 0.45;
    const shadowRx = w * 0.36 * (1 - bobY * 0.01);
    const shadowRy = Math.max(12, h * 0.09);

    ctx.save();
    ctx.globalAlpha = state.hydraOpacity;

    // Teal floor glow halo
    const aura = ctx.createRadialGradient(cx, shadowY, 4, cx, shadowY, shadowRx * 1.45);
    if (enraged) {
      aura.addColorStop(0, "rgba(255, 112, 72, 0.36)");
      aura.addColorStop(0.5, "rgba(52, 229, 200, 0.18)");
    } else {
      aura.addColorStop(0, "rgba(52, 229, 200, 0.34)");
      aura.addColorStop(0.55, "rgba(217, 167, 74, 0.14)");
    }
    aura.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(cx, shadowY, shadowRx * 1.45, shadowRy * 1.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ground contact shadow
    const shad = ctx.createRadialGradient(cx, shadowY, 2, cx, shadowY, shadowRx);
    shad.addColorStop(0, "rgba(3, 8, 12, 0.78)");
    shad.addColorStop(1, "rgba(3, 8, 12, 0)");
    ctx.fillStyle = shad;
    ctx.beginPath();
    ctx.ellipse(cx, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hydra Sprite transform
    ctx.translate(cx + state.hydraRecoilX, cy + bobY + lungeY);
    ctx.rotate(state.hydraRecoilRot);
    ctx.scale((2 - breath) * lungeScale, breath * lungeScale);

    if (hydraImg.complete && hydraImg.naturalWidth > 0) {
      // Soft atmospheric shadow so Hydra grounds cleanly into the sanctum
      ctx.shadowColor = enraged ? "rgba(235, 76, 52, 0.42)" : "rgba(4, 12, 16, 0.82)";
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 12;
      ctx.drawImage(hydraImg, -w * 0.5, -h * 0.5, w, h);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Crisp silhouette-masked white impact flash on hit
      if (state.hydraFlash > 0.02 && flashReady) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.92, state.hydraFlash * 0.92) * state.hydraOpacity;
        ctx.drawImage(flashCanvas, -w * 0.5, -h * 0.5, w, h);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  function drawCrescentBlade(half, curve, thickness) {
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    ctx.quadraticCurveTo(0, curve - thickness, half, 0);
    ctx.quadraticCurveTo(0, curve + thickness * 0.65, -half, 0);
    ctx.closePath();
    ctx.fill();
  }

  function drawSlashes() {
    for (const s of state.slashes) {
      if (s.delay && s.delay > 0) continue;
      const p = 1 - s.life / s.maxLife; // 0 -> 1
      const alpha = Math.max(0, 1 - Math.pow(p, 1.75));
      const grow = Math.min(1, p * 4.8);

      ctx.save();
      ctx.translate(s.cx, s.cy);
      ctx.rotate(s.angle);
      ctx.globalCompositeOperation = "screen";

      const half = s.len * 0.56 * grow;
      const curve = -28 * (1 - p * 0.3);
      const thick = s.width * (1.28 - p * 0.62);

      // Outer luminous energy bloom crescent
      ctx.fillStyle = s.glow;
      ctx.globalAlpha = alpha * 0.48;
      ctx.shadowColor = s.glow;
      ctx.shadowBlur = 18;
      drawCrescentBlade(half * 1.05, curve, thick * 1.85);

      // Colored razor blade arc
      ctx.fillStyle = s.color;
      ctx.globalAlpha = alpha * 0.94;
      ctx.shadowBlur = 8;
      drawCrescentBlade(half, curve, thick);

      // White-hot core needle slash
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = alpha;
      ctx.shadowBlur = 0;
      drawCrescentBlade(half * 0.92, curve * 0.96, Math.max(1.8, thick * 0.42));

      ctx.restore();
    }
  }

  function drawShockwaves() {
    for (const sw of state.shockwaves) {
      const p = 1 - sw.life / sw.maxLife;
      const alpha = Math.max(0, 1 - p);
      ctx.save();
      ctx.globalAlpha = alpha * 0.78;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = sw.lineWidth * (1 - p * 0.65);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEmbers(t) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (const e of state.embers) {
      const flicker = 0.55 + 0.45 * Math.sin(t * 3.8 + e.phase);
      ctx.globalAlpha = e.alpha * flicker;
      ctx.fillStyle = e.kind === "gold" ? "#f4d37e" : "#5efce0";
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    for (const ptc of state.particles) {
      const alpha = Math.max(0, Math.min(1, ptc.life / (ptc.maxLife * 0.55)));
      ctx.save();
      ctx.translate(ptc.x, ptc.y);
      ctx.rotate(ptc.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ptc.color;
      if (ptc.shape === "shard") {
        // Faceted diamond crystal shard
        const s = ptc.size;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.45);
        ctx.lineTo(s * 0.75, 0);
        ctx.lineTo(0, s * 1.45);
        ctx.lineTo(-s * 0.75, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, ptc.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPopups() {
    for (const pop of state.popups) {
      const progress = 1 - pop.life / pop.maxLife;
      const alpha = progress < 0.7 ? 1 : Math.max(0, (1 - progress) / 0.3);
      const scale = progress < 0.14
        ? 0.65 + (progress / 0.14) * 0.52
        : Math.max(1.0, 1.17 - (progress - 0.14) * 0.25);

      ctx.save();
      ctx.translate(pop.x, pop.y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const isCrit = pop.kind === "crit";
      const isMiss = pop.kind === "miss";
      ctx.font = isCrit
        ? `900 32px Georgia, "Palatino Linotype", serif`
        : `900 26px Georgia, "Palatino Linotype", serif`;

      ctx.lineJoin = "round";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(8, 12, 16, 0.94)";
      ctx.strokeText(pop.text, 0, 0);

      if (isCrit) {
        const grad = ctx.createLinearGradient(0, -18, 0, 16);
        grad.addColorStop(0, "#fff8d4");
        grad.addColorStop(0.5, "#ffd566");
        grad.addColorStop(1, "#f09424");
        ctx.fillStyle = grad;
        ctx.shadowColor = "rgba(244, 185, 66, 0.85)";
        ctx.shadowBlur = 16;
      } else if (isMiss) {
        ctx.fillStyle = "#ff685c";
        ctx.shadowColor = "rgba(235, 58, 48, 0.8)";
        ctx.shadowBlur = 14;
      } else {
        ctx.fillStyle = "#84ffee";
        ctx.shadowColor = "rgba(52, 229, 200, 0.72)";
        ctx.shadowBlur = 12;
      }
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  function drawVignetteAndFlashes() {
    // Atmospheric dark perimeter vignette
    const vig = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.45,
      Math.min(viewW, viewH) * 0.28,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.72
    );
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(4, 8, 12, 0.58)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);

    // Crimson counterattack pulse around edges
    if (state.crimsonPulse > 0.01) {
      const cg = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        Math.min(viewW, viewH) * 0.16,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.65
      );
      cg.addColorStop(0, `rgba(215, 36, 28, ${state.crimsonPulse * 0.12})`);
      cg.addColorStop(1, `rgba(215, 36, 28, ${state.crimsonPulse * 0.55})`);
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // Brief warm golden crit bloom
    if (state.goldPulse > 0.01) {
      const gg = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.45,
        10,
        viewW * 0.5,
        viewH * 0.45,
        Math.max(viewW, viewH) * 0.55
      );
      gg.addColorStop(0, `rgba(255, 224, 130, ${state.goldPulse * 0.24})`);
      gg.addColorStop(1, "rgba(255, 224, 130, 0)");
      ctx.fillStyle = gg;
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  let rafId = 0;
  let lastNow = performance.now();

  function tick(now) {
    rafId = window.requestAnimationFrame(tick);
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    // Hit-stop impact freeze: holds recoil & slash frame briefly for crunchy RPG feel
    let dt = rawDt;
    if (state.hitStop > 0) {
      state.hitStop = Math.max(0, state.hitStop - rawDt);
      dt = rawDt * 0.12;
    }
    state.time += dt;

    // Decay combat impulses
    state.camShake *= Math.pow(0.0015, rawDt);
    if (state.camShake < 0.15) state.camShake = 0;
    state.hydraFlash = Math.max(0, state.hydraFlash - rawDt * 4.4);
    state.hydraRecoilX *= Math.pow(0.0008, dt);
    state.hydraRecoilRot *= Math.pow(0.0008, dt);
    state.hydraLunge = Math.max(0, state.hydraLunge - rawDt * 2.7);
    state.crimsonPulse = Math.max(0, state.crimsonPulse - rawDt * 2.1);
    state.goldPulse = Math.max(0, state.goldPulse - rawDt * 2.8);

    if (state.status === "victory" && state.hydraOpacity > 0) {
      state.hydraOpacity = Math.max(0, state.hydraOpacity - rawDt * 1.45);
    }

    // Update ambient embers
    for (const e of state.embers) {
      e.y += e.vy * dt;
      e.x += (e.vx + Math.sin(state.time * 1.7 + e.phase) * 9) * dt;
      if (e.y < -8) {
        e.y = viewH + 8;
        e.x = Math.random() * viewW;
      }
      if (e.x < -10) e.x = viewW + 10;
      if (e.x > viewW + 10) e.x = -10;
    }

    // Update slashes
    for (let i = state.slashes.length - 1; i >= 0; i--) {
      const s = state.slashes[i];
      if (s.delay && s.delay > 0) {
        s.delay -= rawDt;
        continue;
      }
      s.life -= rawDt;
      if (s.life <= 0) state.slashes.splice(i, 1);
    }

    // Update shockwaves
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const sw = state.shockwaves[i];
      sw.life -= rawDt;
      const p = 1 - Math.max(0, sw.life) / sw.maxLife;
      sw.r = 18 + (sw.maxR - 18) * (1 - Math.pow(1 - p, 2.4));
      if (sw.life <= 0) state.shockwaves.splice(i, 1);
    }

    // Update particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(0.28, dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    // Update floating damage numbers
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.life -= rawDt;
      pop.y += pop.vy * rawDt;
      pop.vy *= Math.pow(0.25, rawDt);
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    // Draw frame
    ctx.save();
    ctx.clearRect(0, 0, viewW, viewH);

    if (state.camShake > 0) {
      const sx = (Math.random() - 0.5) * 2 * state.camShake;
      const sy = (Math.random() - 0.5) * 2 * state.camShake;
      ctx.translate(sx, sy);
    }

    drawArenaBackdrop(state.time);
    drawEmbers(state.time);
    drawShockwaves();
    drawHydra(state.time);
    drawSlashes();
    drawParticles();
    drawPopups();
    drawVignetteAndFlashes();

    ctx.restore();
  }

  // Event wiring
  const onMuteClick = () => {
    const isMuted = audio.toggleMute();
    muteBtn.innerHTML = isMuted ? SOUND_OFF_SVG : SOUND_ON_SVG;
    muteBtn.classList.toggle("is-muted", isMuted);
  };
  const onResetClick = () => {
    audio.unlock();
    resetBattle();
  };
  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (!root.isConnected || root.offsetParent === null) return;

    if (state.status !== "playing") {
      if (e.key === "Enter" || e.key === "r" || e.key === "R") {
        e.preventDefault();
        resetBattle();
      }
      return;
    }

    if (e.key >= "1" && e.key <= "4") {
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < state.currentOptions.length) {
        e.preventDefault();
        handleAnswer(idx);
      }
    }
  };

  muteBtn.addEventListener("click", onMuteClick);
  resetBtn.addEventListener("click", onResetClick);
  replayBtn.addEventListener("click", onResetClick);
  window.addEventListener("keydown", onKeyDown);

  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(stageEl);
  } else {
    window.addEventListener("resize", resizeCanvas);
  }

  resizeCanvas();
  seedEmbers();
  resetBattle();
  lastNow = performance.now();
  rafId = window.requestAnimationFrame(tick);

  return function cleanup() {
    window.cancelAnimationFrame(rafId);
    clearAllTimers();
    muteBtn.removeEventListener("click", onMuteClick);
    resetBtn.removeEventListener("click", onResetClick);
    replayBtn.removeEventListener("click", onResetClick);
    window.removeEventListener("keydown", onKeyDown);
    if (ro) {
      ro.disconnect();
    } else {
      window.removeEventListener("resize", resizeCanvas);
    }
    audio.destroy();
    container.innerHTML = "";
  };
}
