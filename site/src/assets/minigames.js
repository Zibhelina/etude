// Live playable bespoke indie mini-games for Act 4 ("Turn your studies into mini-games.")
// Each game is a self-contained art-directed module under ./games/:
//   1. game-arcade.js — BIG-O INVADERS (16-bit CRT space-invaders arcade cabinet)
//   2. game-mst.js    — ARCHIPELAGO MST (cozy maritime cartography Kruskal bridge puzzle)
//   3. game-boss.js   — THE DERIVATIVE HYDRA (dark-fantasy RPG boss fight)

import { mountGame as mountArcade } from "./games/game-arcade.js";
import { mountGame as mountMST } from "./games/game-mst.js";
import { mountGame as mountBoss } from "./games/game-boss.js";

const MOUNTERS = {
  arcade: mountArcade,
  mst: mountMST,
  boss: mountBoss,
};

export function initMiniGames(root, PT = false) {
  if (!root) return;
  const stage = root.querySelector("[data-mg-stage]");
  const mobileCap = root.querySelector("[data-mg-mobile-caption]");
  const tabs = [...root.querySelectorAll("[data-mg-tab]")];
  if (!stage) return;

  const siteRoot = document.documentElement.dataset.siteRoot ?? "";
  const assetBase = `${siteRoot}assets/games/`;

  let cleanup = () => {};
  let activeKind = null;

  function select(kind) {
    if (!MOUNTERS[kind] || activeKind === kind) return;
    try { cleanup(); } catch {}
    cleanup = () => {};
    activeKind = kind;

    tabs.forEach((t) => {
      const on = t.dataset.mgTab === kind;
      t.setAttribute("aria-selected", String(on));
      if (on && mobileCap) {
        const prompt = t.querySelector(".mg-tab-prompt")?.textContent ?? "";
        const src = t.querySelector(".mg-tab-src")?.textContent ?? "";
        mobileCap.textContent = prompt;
        if (src) {
          const span = document.createElement("span");
          span.textContent = src;
          mobileCap.append(" ", span);
        }
      }
    });

    const teardown = MOUNTERS[kind](stage, { pt: PT, assetBase });
    if (typeof teardown === "function") cleanup = teardown;
  }

  tabs.forEach((t) => t.addEventListener("click", () => select(t.dataset.mgTab)));
  select("arcade");
}
