// Etude Documentation Portal interactivity:
// - Instant Cmd/Ctrl+K (and / + ?q=) client-side full-text search
// - Copy page as Markdown + contextual AI menu (View .md, ChatGPT, Claude, llms-full.txt)
// - Code block one-click copy buttons
// - Right-rail TOC IntersectionObserver scroll-spy
// - Mobile docs sidebar drawer

const DOCS_ROOT = document.documentElement.dataset.docsRoot ?? "./";
const MD_URL = document.documentElement.dataset.mdUrl ?? "";
const CANONICAL_URL = document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? location.href;

// 1. Mobile docs sidebar drawer
{
  const openBtn = document.querySelector("[data-docs-menu-open]");
  const closeBtn = document.querySelector("[data-docs-menu-close]");
  const sidebar = document.getElementById("docs-sidebar");
  const backdrop = document.getElementById("docs-sidebar-backdrop");
  if (sidebar && backdrop) {
    const setOpen = (open) => {
      sidebar.classList.toggle("is-open", open);
      backdrop.classList.toggle("is-open", open);
      openBtn?.setAttribute("aria-expanded", String(open));
      document.documentElement.classList.toggle("nav-locked", open);
    };
    openBtn?.addEventListener("click", () => setOpen(!sidebar.classList.contains("is-open")));
    closeBtn?.addEventListener("click", () => setOpen(false));
    backdrop.addEventListener("click", () => setOpen(false));
    sidebar.addEventListener("click", (e) => {
      if (e.target.closest("a")) setOpen(false);
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sidebar.classList.contains("is-open")) setOpen(false);
    });
    matchMedia("(min-width: 900px)").addEventListener?.("change", (e) => {
      if (e.matches && sidebar.classList.contains("is-open")) setOpen(false);
    });
  }
}

// 2. Copy code buttons
{
  const CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  document.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const code = btn.closest(".docs-code")?.querySelector("pre code")?.textContent ?? "";
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        btn.classList.add("is-copied");
        btn.innerHTML = `${CHECK_SVG}<span>Copied</span>`;
        setTimeout(() => {
          btn.classList.remove("is-copied");
          btn.innerHTML = `${COPY_SVG}<span>Copy</span>`;
        }, 1600);
      } catch {}
    });
  });
}

// 3. Page Actions split button (Copy page as Markdown + contextual AI dropdown)
{
  const copyBtn = document.querySelector("[data-copy-page]");
  const copyLabel = copyBtn?.innerHTML;
  let copyTimer;
  const moreBtn = document.querySelector("[data-page-menu-toggle]");
  const menu = document.getElementById("docs-action-menu");
  let cachedMd = null;

  async function loadPageMarkdown() {
    if (cachedMd !== null) return cachedMd;
    if (!MD_URL) return "";
    const res = await fetch(MD_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    cachedMd = await res.text();
    return cachedMd;
  }

  async function copyPageMarkdown() {
    if (!copyBtn) return;
    try {
      const md = await loadPageMarkdown();
      await navigator.clipboard.writeText(md);
      clearTimeout(copyTimer);
      copyBtn.classList.add("is-copied");
      copyBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span>Copied</span>`;
      copyTimer = setTimeout(() => {
        copyBtn.classList.remove("is-copied");
        copyBtn.innerHTML = copyLabel;
      }, 1800);
    } catch {
      if (MD_URL) window.open(MD_URL, "_blank", "noopener");
    }
  }

  copyBtn?.addEventListener("click", copyPageMarkdown);
  menu?.querySelector("[data-copy-page-item]")?.addEventListener("click", () => {
    menu.hidden = true;
    moreBtn?.setAttribute("aria-expanded", "false");
    copyPageMarkdown();
  });

  if (moreBtn && menu) {
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const next = menu.hidden;
      menu.hidden = !next;
      moreBtn.setAttribute("aria-expanded", String(next));
    });
    document.addEventListener("click", (e) => {
      if (!menu.hidden && !e.target.closest(".docs-actions")) {
        menu.hidden = true;
        moreBtn.setAttribute("aria-expanded", "false");
      }
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !menu.hidden) {
        menu.hidden = true;
        moreBtn.setAttribute("aria-expanded", "false");
        moreBtn.focus();
      }
    });
  }

  // Wire ChatGPT and Claude deep links with the canonical Markdown URL
  const absMdUrl = MD_URL ? new URL(MD_URL, location.href).href : CANONICAL_URL;
  const promptText = `Read the Etude documentation at ${absMdUrl} and answer my questions about it accurately.`;
  const chatGptLink = document.querySelector("[data-open-chatgpt]");
  const claudeLink = document.querySelector("[data-open-claude]");
  if (chatGptLink) chatGptLink.setAttribute("href", `https://chatgpt.com/?hints=search&q=${encodeURIComponent(promptText)}`);
  if (claudeLink) claudeLink.setAttribute("href", `https://claude.ai/new?q=${encodeURIComponent(promptText)}`);
}

// 4. Right-rail TOC scroll-spy
{
  const tocLinks = [...document.querySelectorAll(".docs-toc-list a")];
  if (tocLinks.length) {
    const headings = tocLinks
      .map((a) => ({ a, el: document.getElementById(a.getAttribute("href")?.slice(1) ?? "") }))
      .filter((x) => x.el);
    if (headings.length) {
      const setActive = (id) => {
        for (const { a, el } of headings) a.classList.toggle("is-active", el.id === id);
      };
      const io = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible[0]) setActive(visible[0].target.id);
        },
        { rootMargin: "-80px 0px -70% 0px", threshold: [0, 1] },
      );
      for (const { el } of headings) io.observe(el);
      setActive(headings[0].el.id);
    }
  }
}

// 5. Instant Client-Side Docs Search (Cmd/Ctrl+K, /, and ?q=...)
{
  const modal = document.getElementById("docs-search-modal");
  const input = document.getElementById("docs-search-input");
  const resultsEl = document.getElementById("docs-search-results");
  const triggers = [...document.querySelectorAll("[data-docs-search-open]")];
  const closeEls = [...document.querySelectorAll("[data-docs-search-close]")];

  let indexPromise = null;
  let items = [];
  let activeIdx = 0;

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(`${DOCS_ROOT}search-index.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((index) => {
          if (Array.isArray(index)) return index;
          indexPromise = null;
          return [];
        });
    }
    return indexPromise;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function highlight(text, terms) {
    const raw = String(text ?? "");
    const clean = [...new Set((terms || []).filter((t) => typeof t === "string" && t.length >= 2))]
      .sort((a, b) => b.length - a.length);
    if (!clean.length) return escapeHtml(raw);
    const re = new RegExp(clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
    let out = "";
    let last = 0;
    for (const m of raw.matchAll(re)) {
      const idx = m.index ?? 0;
      if (idx > last) out += escapeHtml(raw.slice(last, idx));
      out += `<mark>${escapeHtml(m[0])}</mark>`;
      last = idx + m[0].length;
    }
    if (last < raw.length) out += escapeHtml(raw.slice(last));
    return out;
  }

  function scoreDoc(doc, q, terms) {
    const title = doc.title.toLowerCase();
    const desc = (doc.description || "").toLowerCase();
    const sec = (doc.section || "").toLowerCase();
    const body = (doc.body || "").toLowerCase();
    const headings = (doc.headings || []).map((h) => ({ t: h.text.toLowerCase(), raw: h.text, id: h.id }));

    let score = 0;
    let matchedHeading = null;
    if (title === q) score += 120;
    else if (title.startsWith(q)) score += 80;
    else if (title.includes(q)) score += 55;

    for (const h of headings) {
      if (h.t === q) { score += 90; matchedHeading = matchedHeading || h; }
      else if (h.t.includes(q)) { score += 45; matchedHeading = matchedHeading || h; }
    }

    let matchedTerms = 0;
    for (const term of terms) {
      let hit = false;
      if (title.includes(term)) { score += 28; hit = true; }
      if (sec.includes(term)) { score += 10; hit = true; }
      if (desc.includes(term)) { score += 16; hit = true; }
      const hHit = headings.find((h) => h.t.includes(term));
      if (hHit) { score += 22; hit = true; if (!matchedHeading) matchedHeading = hHit; }
      if (body.includes(term)) { score += 8; hit = true; }
      if (hit) matchedTerms++;
    }
    if (matchedTerms < terms.length) return null;

    // Extract contextual snippet around first term match in body
    let snippet = doc.description || "";
    const firstPos = terms.map((t) => body.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
    if (firstPos !== undefined && doc.body) {
      const start = Math.max(0, firstPos - 48);
      const end = Math.min(doc.body.length, start + 150);
      snippet = (start > 0 ? "…" : "") + doc.body.slice(start, end).trim() + (end < doc.body.length ? "…" : "");
    }
    return { doc, score, matchedHeading, snippet };
  }

  function renderResults(rawQuery) {
    if (!resultsEl) return;
    const q = rawQuery.trim().toLowerCase();
    if (!q) {
      const defaults = items.filter((d) => !d.slug.startsWith("cli/")).slice(0, 8);
      activeIdx = 0;
      resultsEl.innerHTML = defaults
        .map((d, i) => `<a class="docs-search-item" href="${DOCS_ROOT}${d.href}" role="option" aria-selected="${i === 0}">
          <span class="docs-search-item-head"><span class="docs-search-item-title">${escapeHtml(d.title)}</span><span class="docs-search-item-sec">${escapeHtml(d.section)}</span></span>
          <span class="docs-search-item-snip">${escapeHtml(d.description || "")}</span>
        </a>`)
        .join("");
      return;
    }
    const terms = q.split(/\s+/).filter(Boolean);
    const ranked = items
      .map((d) => scoreDoc(d, q, terms))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 14);
    activeIdx = 0;
    if (!ranked.length) {
      resultsEl.innerHTML = `<div class="docs-search-empty">No matching documentation for “${escapeHtml(rawQuery)}”.</div>`;
      return;
    }
    resultsEl.innerHTML = ranked
      .map(({ doc, matchedHeading, snippet }, i) => {
        const href = `${DOCS_ROOT}${doc.href}${matchedHeading ? `#${matchedHeading.id}` : ""}`;
        const label = matchedHeading && matchedHeading.raw.toLowerCase() !== doc.title.toLowerCase()
          ? `${highlight(doc.title, terms)} · ${highlight(matchedHeading.raw, terms)}`
          : highlight(doc.title, terms);
        return `<a class="docs-search-item" href="${href}" role="option" aria-selected="${i === 0}">
          <span class="docs-search-item-head"><span class="docs-search-item-title">${label}</span><span class="docs-search-item-sec">${escapeHtml(doc.section)}</span></span>
          <span class="docs-search-item-snip">${highlight(snippet, terms)}</span>
        </a>`;
      })
      .join("");
  }

  async function openSearch(initialQuery = "") {
    if (!modal || !input) return;
    modal.hidden = false;
    document.documentElement.classList.add("nav-locked");
    input.value = initialQuery;
    input.focus();
    input.select();
    if (!items.length) {
      if (resultsEl) resultsEl.innerHTML = `<div class="docs-search-empty">Loading search index…</div>`;
      items = await loadIndex();
    }
    renderResults(input.value);
  }

  function closeSearch() {
    if (!modal) return;
    modal.hidden = true;
    document.documentElement.classList.remove("nav-locked");
  }

  function moveSelection(delta) {
    const opts = [...(resultsEl?.querySelectorAll(".docs-search-item") ?? [])];
    if (!opts.length) return;
    activeIdx = (activeIdx + delta + opts.length) % opts.length;
    opts.forEach((el, i) => {
      el.setAttribute("aria-selected", String(i === activeIdx));
      if (i === activeIdx) el.scrollIntoView({ block: "nearest" });
    });
  }

  triggers.forEach((btn) => btn.addEventListener("click", () => openSearch("")));
  closeEls.forEach((el) => el.addEventListener("click", closeSearch));
  resultsEl?.addEventListener("click", (e) => {
    if (e.target.closest(".docs-search-item")) closeSearch();
  });
  input?.addEventListener("input", () => renderResults(input.value));
  input?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveSelection(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveSelection(-1); }
    else if (e.key === "Enter") {
      const sel = resultsEl?.querySelector('.docs-search-item[aria-selected="true"]');
      if (sel) { e.preventDefault(); sel.click(); }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSearch();
    }
  });

  addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (modal?.hidden) openSearch("");
      else closeSearch();
    } else if (e.key === "/" && modal?.hidden && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? "")) {
      e.preventDefault();
      openSearch("");
    } else if (e.key === "Escape" && modal && !modal.hidden) {
      closeSearch();
    }
  });

  // Support WebSite SearchAction (?q=...) directly on load
  const initialQ = new URLSearchParams(location.search).get("q");
  if (initialQ) openSearch(initialQ);
}
