import { mountGame as mountPiano } from "./games/game-piano.js";
import { mountGame as mountAlgoBoss } from "./games/game-algo-boss.js";
import { mountGame as mountKanji } from "./games/game-kanji.js";

const MOUNTERS = {
  piano: mountPiano,
  algo: mountAlgoBoss,
  kanji: mountKanji,
};

const DEFAULT_KIND = "piano";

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
      t.tabIndex = on ? 0 : -1;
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
    cleanup();
    cleanup = () => {};
    activeKind = kind;
    pendingKind = kind;
    syncTabUI(kind);

    const teardown = MOUNTERS[kind](stage, { pt: PT, assetBase });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stage.firstElementChild.animate([{ opacity: 0.65 }, { opacity: 1 }], { duration: 240 });
    }
    if (typeof teardown === "function") cleanup = teardown;
  }

  tabs.forEach((t, i) => {
    t.addEventListener("keydown", (e) => {
      const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const next = tabs[(i + delta + tabs.length) % tabs.length];
      next.focus({ preventScroll: true });
      next.click();
    });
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
