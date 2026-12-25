// Etude Explain interactive player, category filter, deep-link hash & live manifest sync.
const root = document.querySelector("[data-explain-root]");
if (root) {
  const PT = document.documentElement.lang?.toLowerCase().startsWith("pt");
  const MEDIA_ORIGIN = root.dataset.mediaOrigin || "https://sync.etude.study/explain-media";
  const modal = document.getElementById("ex-modal");
  const sheet = modal?.querySelector(".ex-modal-sheet");
  const player = document.getElementById("ex-player");
  const titleEl = document.getElementById("ex-modal-title");
  const subEl = document.getElementById("ex-modal-sub");
  const descEl = document.getElementById("ex-modal-desc");
  const dlEl = document.getElementById("ex-download");
  const practiceEl = document.getElementById("ex-practice");
  const prevBtn = document.getElementById("ex-prev");
  const nextBtn = document.getElementById("ex-next");

  let activeList = [];
  let activeIndex = -1;

  const fmtDur = (sec) => {
    if (!Number.isFinite(sec) || sec <= 0) return "";
    const s = Math.round(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  };

  const fmtMb = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
  };

  const getPlayableCards = () =>
    [...root.querySelectorAll(".ex-card:not(.ex-card-pending)")].filter((el) => {
      const sec = el.closest("[data-section]");
      return !sec || !sec.hidden;
    });

  function openCard(card, pushHash = true) {
    if (!card || !modal || !player) return;
    const src = card.dataset.src;
    if (!src) return;
    activeList = getPlayableCards();
    activeIndex = activeList.indexOf(card);
    const isVert = card.dataset.aspect === "9:16";
    sheet?.classList.toggle("is-vertical", isVert);
    titleEl.textContent = card.dataset.title || "";
    const sizeTxt = card.dataset.sizeMb ? ` · ${card.dataset.sizeMb}` : "";
    subEl.textContent = (card.dataset.subtitle || "") + sizeTxt;
    descEl.textContent = card.dataset.summary || "";
    dlEl.href = src;
    dlEl.setAttribute("download", `${card.dataset.videoId || "etude-video"}.mp4`);
    if (card.dataset.appCourse) {
      practiceEl.hidden = false;
    } else {
      practiceEl.hidden = true;
    }
    prevBtn.disabled = activeIndex <= 0;
    nextBtn.disabled = activeIndex < 0 || activeIndex >= activeList.length - 1;

    player.pause();
    player.poster = card.dataset.poster || "";
    if (player.src !== src) {
      player.src = src;
      player.load();
    }
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    player.play().catch(() => {});
    if (pushHash && card.dataset.videoId) {
      try {
        history.replaceState(null, "", `#watch=${encodeURIComponent(card.dataset.videoId)}`);
      } catch {
        // Sandboxed or restricted history environments may reject replaceState; hash sync is optional.
      }
    }
  }

  function closeModal() {
    if (!modal || modal.hidden) return;
    player?.pause();
    modal.hidden = true;
    document.body.style.overflow = "";
    if (location.hash.startsWith("#watch=")) {
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch {
        // Sandboxed or restricted history environments may reject replaceState; hash cleanup is optional.
      }
    }
  }

  root.addEventListener("click", (ev) => {
    const closeBtn = ev.target.closest("[data-ex-close]");
    if (closeBtn) {
      closeModal();
      return;
    }
    const tab = ev.target.closest(".ex-tab");
    if (tab) {
      const f = tab.dataset.filter || "all";
      root.querySelectorAll(".ex-tab").forEach((t) => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
      });
      root.querySelectorAll("[data-section]").forEach((sec) => {
        const kind = sec.dataset.section;
        sec.hidden = f !== "all" && kind !== f;
      });
      return;
    }
    const trigger = ev.target.closest(".ex-play-trigger");
    if (trigger) {
      const card = trigger.closest(".ex-card:not(.ex-card-pending)");
      if (card) openCard(card);
    }
  });

  prevBtn?.addEventListener("click", () => {
    if (activeIndex > 0) openCard(activeList[activeIndex - 1]);
  });

  nextBtn?.addEventListener("click", () => {
    if (activeIndex >= 0 && activeIndex + 1 < activeList.length) openCard(activeList[activeIndex + 1]);
  });

  document.addEventListener("keydown", (ev) => {
    if (modal?.hidden) return;
    if (ev.key === "Escape") closeModal();
    if (ev.key === "ArrowLeft" && activeIndex > 0) openCard(activeList[activeIndex - 1]);
    if (ev.key === "ArrowRight" && activeIndex + 1 < activeList.length) openCard(activeList[activeIndex + 1]);
  });

  // Live manifest sync: populates exact durations/sizes AND upgrades newly finished episodes live.
  const PLAY_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.8-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/></svg>`;
  const DL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;

  function applyManifest(m) {
    if (!m) return;
    const base = m.mediaOrigin || MEDIA_ORIGIN;
    let readyLectures = 0;

    for (const c of m.courses || []) {
      let cReady = 0;
      const cTitle = PT ? (c.titlePt || c.title) : c.title;
      for (const ep of c.episodes || []) {
        const card = root.querySelector(`[data-video-id="${CSS.escape(ep.id)}"]`);
        if (ep.ready && ep.video) {
          cReady++;
          readyLectures++;
          const vidUrl = `${base}/${ep.video}`;
          const posterUrl = ep.thumb ? `${base}/${ep.thumb}` : "";
          if (card && card.classList.contains("ex-card-pending")) {
            card.classList.remove("ex-card-pending");
            card.dataset.kind = "lecture";
            card.dataset.aspect = "16:9";
            card.dataset.src = vidUrl;
            card.dataset.poster = posterUrl;
            card.dataset.title = ep.title;
            card.dataset.subtitle = `${cTitle} · EP ${String(ep.epNum).padStart(2, "0")}`;
            card.dataset.summary = ep.summary || "";
            if (c.appCourse) card.dataset.appCourse = c.appCourse;
            const oldThumb = card.querySelector(".ex-thumb");
            if (oldThumb) {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "ex-thumb ex-thumb-169 ex-play-trigger";
              btn.setAttribute("aria-label", `${PT ? "Assistir " : "Watch "}${ep.title}`);
              btn.innerHTML = `${posterUrl ? `<img src="${posterUrl}" alt="" loading="lazy" decoding="async">` : ""}<span class="ex-play-pill">${PLAY_SVG}</span><span class="ex-dur" data-dur-for="${ep.id}">${fmtDur(ep.duration)}</span>`;
              oldThumb.replaceWith(btn);
            }
            const metaRow = card.querySelector(".ex-meta-row");
            if (metaRow && !metaRow.querySelector(".ex-dl-link")) {
              const a = document.createElement("a");
              a.className = "ex-dl-link";
              a.href = vidUrl;
              a.setAttribute("download", `${ep.id}.mp4`);
              a.innerHTML = `${DL_SVG}<span>MP4</span>`;
              metaRow.append(a);
            }
            const h3 = card.querySelector("h3");
            if (h3 && !h3.querySelector("button")) {
              const b = document.createElement("button");
              b.type = "button";
              b.className = "ex-title-btn ex-play-trigger";
              b.textContent = h3.textContent || ep.title;
              h3.textContent = "";
              h3.append(b);
            }
          }
          if (card) {
            if (ep.size) card.dataset.sizeMb = fmtMb(ep.size);
            const durEl = card.querySelector(`[data-dur-for="${CSS.escape(ep.id)}"]`);
            if (durEl && ep.duration) durEl.textContent = fmtDur(ep.duration);
          }
        }
      }
      const statusEl = root.querySelector(`[data-course-status="${CSS.escape(c.id)}"]`);
      const total = (c.episodes || []).length;
      if (statusEl && total) {
        statusEl.textContent = cReady === total
          ? (PT ? `${total}/${total} completo` : `${total}/${total} complete`)
          : (PT ? `${cReady} de ${total} no ar` : `${cReady} of ${total} live`);
      }
    }

    for (const item of [...(m.shorts || []), ...(m.promos || [])]) {
      const card = root.querySelector(`[data-video-id="${CSS.escape(item.id)}"]`);
      if (!card) continue;
      if (item.size) card.dataset.sizeMb = fmtMb(item.size);
      const durEl = card.querySelector(`[data-dur-for="${CSS.escape(item.id)}"]`);
      if (durEl && item.duration) durEl.textContent = fmtDur(item.duration);
    }

    const shortsCount = (m.shorts || []).length;
    const promosCount = (m.promos || []).length;
    const setCount = (k, v) => {
      const el = root.querySelector(`[data-count="${k}"]`);
      if (el) el.textContent = String(v);
    };
    setCount("courses", readyLectures);
    setCount("shorts", shortsCount);
    setCount("promos", promosCount);
    setCount("all", readyLectures + shortsCount + promosCount);
  }

  fetch(`${MEDIA_ORIGIN}/manifest.json`, { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => {
      applyManifest(m);
      if (location.hash.startsWith("#watch=")) {
        const id = decodeURIComponent(location.hash.slice("#watch=".length));
        const target = root.querySelector(`.ex-card:not(.ex-card-pending)[data-video-id="${CSS.escape(id)}"]`);
        if (target) openCard(target, false);
      }
    })
    .catch(() => {});

  // Also open hash immediately if already ready statically
  if (location.hash.startsWith("#watch=")) {
    const id = decodeURIComponent(location.hash.slice("#watch=".length));
    const target = root.querySelector(`.ex-card:not(.ex-card-pending)[data-video-id="${CSS.escape(id)}"]`);
    if (target) openCard(target, false);
  }
}
