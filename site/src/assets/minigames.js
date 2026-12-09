// Live playable bespoke indie mini-games for Act 4 ("Turn your studies into mini-games.")
// Each game is a self-contained, zero-MCQ tactile ES module under ./games/:
//   1. game-mst.js    — ARCHIPELAGO MST (Studio Ghibli maritime Kruskal bridge puzzle)
//   2. game-optics.js — PRISM OBSERVATORY (antique brass & slate reflection + prism puzzle)
//   3. game-glider.js — ORIGAMI GLIDER (Alto's Odyssey twilight Calculus curve & tangent sculpting)

import { mountGame as mountMST } from "./games/game-mst.js";
import { mountGame as mountOptics } from "./games/game-optics.js";
import { mountGame as mountGlider } from "./games/game-glider.js";

const MOUNTERS = {
  mst: mountMST,
  optics: mountOptics,
  glider: mountGlider,
};

const DEFAULT_KIND = "mst";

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
  let pendingKind = MOUNTERS[DEFAULT_KIND] ? DEFAULT_KIND : Object.keys(MOUNTERS)[0];
  let mounted = false;
  let mountObserver = null;

  function syncTabUI(kind) {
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
  }

  function mountKind(kind) {
    if (!MOUNTERS[kind] || activeKind === kind) return;
    mounted = true;
    if (mountObserver) {
      mountObserver.disconnect();
      mountObserver = null;
    }
    try {
      cleanup();
    } catch {}
    cleanup = () => {};
    activeKind = kind;
    pendingKind = kind;
    syncTabUI(kind);

    const teardown = MOUNTERS[kind](stage, { pt: PT, assetBase });
    if (typeof teardown === "function") cleanup = teardown;
  }

  tabs.forEach((t) => {
    t.addEventListener("click", () => {
      const kind = t.dataset.mgTab;
      if (MOUNTERS[kind]) mountKind(kind);
    });
  });

  // Sync initial selected tab & caption immediately without running canvas/RAF above the fold
  syncTabUI(pendingKind);

  // Lazy-mount via IntersectionObserver (200px pre-warm) so initial mobile page load is instant
  if (typeof IntersectionObserver !== "undefined") {
    mountObserver = new IntersectionObserver(
      (entries) => {
        if (!mounted && entries.some((e) => e.isIntersecting)) {
          mountKind(pendingKind);
        }
      },
      { rootMargin: "200px 0px" }
    );
    mountObserver.observe(root);
  } else {
    mountKind(pendingKind);
  }
}
