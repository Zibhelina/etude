// Per-tab scroll and viewport persistence for Notebook panes. Captures scroll offsets
// (plus a top-visible prose block anchor for pages) before switching tabs, and restores
// synchronously before paint with a short settling guard that yields immediately to user input.

export type ScrollOffset = { top: number; left: number };

export type ContentAnchor = {
  /** Top-level child index inside `.note-prose`. */
  index: number;
  /** Distance from scroll viewport top (below sticky topbar) to block top, in screen px. */
  offset: number;
  /** Tag + leading text fingerprint so external edits above don't anchor to the wrong block. */
  sig: string;
};

export type TabScrollSnapshot = {
  top: number;
  left: number;
  anchor?: ContentAnchor | null;
  inner?: Record<string, ScrollOffset>;
};

export type FileViewState = {
  top: number;
  left: number;
  topPos?: number;
  topOffset?: number;
  anchor?: number;
  head?: number;
};

export type PdfViewState = {
  top: number;
  left: number;
  zoom: number;
  at: number;
};

export type CanvasViewState = {
  scrollX: number;
  scrollY: number;
  zoom: number;
};

const MAX_ENTRIES = 160;
const SETTLE_QUIET_MS = 220;
const SETTLE_MAX_MS = 950;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

function putLru<T>(map: Map<string, T>, key: string, value: T, max = MAX_ENTRIES) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function renameId(id: string, fromId: string, toId: string): string {
  if (id === fromId) return toId;
  if (id.startsWith(`${fromId}/`)) return toId + id.slice(fromId.length);
  return id;
}

function renameTabPart(key: string, fromId: string, toId: string): string {
  const sep = key.indexOf("\0");
  if (sep < 0) return renameId(key, fromId, toId);
  const head = key.slice(0, sep);
  const tail = key.slice(sep);
  const next = renameId(head, fromId, toId);
  return next === head ? key : next + tail;
}

function renameMapKeys<T>(map: Map<string, T>, fromId: string, toId: string, panePrefixed: boolean) {
  const updates: [string, string, T][] = [];
  for (const [k, v] of map) {
    if (panePrefixed) {
      const sep = k.indexOf("\0");
      if (sep < 0) continue;
      const pane = k.slice(0, sep);
      const rest = k.slice(sep + 1);
      const nextRest = renameTabPart(rest, fromId, toId);
      if (nextRest !== rest) updates.push([k, `${pane}\0${nextRest}`, v]);
    } else {
      const next = renameTabPart(k, fromId, toId);
      if (next !== k) updates.push([k, next, v]);
    }
  }
  for (const [oldKey] of updates) map.delete(oldKey);
  for (const [, newKey, val] of updates) putLru(map, newKey, val);
}

function clearMapForTab<T>(map: Map<string, T>, tabId: string, panePrefixed: boolean) {
  for (const k of [...map.keys()]) {
    let rest = k;
    if (panePrefixed) {
      const sep = k.indexOf("\0");
      if (sep < 0) continue;
      rest = k.slice(sep + 1);
    }
    if (rest === tabId || rest.startsWith(`${tabId}\0`) || rest.startsWith(`${tabId}/`)) map.delete(k);
  }
}

function canonicalScreenRoute(route: string): string {
  try {
    const u = new URL(route, "http://x");
    const p = u.pathname;
    const sp = u.searchParams;
    const pick = (keys: string[]) => {
      const q = new URLSearchParams();
      for (const k of keys) {
        const v = sp.get(k);
        if (v !== null) q.set(k, v);
      }
      const qs = q.toString();
      return qs ? `${p}?${qs}` : p;
    };
    if (p === "/deck") return pick(["name", "tab"]);
    if (p === "/home" || p === "/stats") return pick(["deck"]);
    if (p === "/course") return pick(["id"]);
    if (p === "/watch") return pick(["deck", "q"]);
    if (p === "/study") return pick(["deck", "q", "card", "ahead", "placement"]);
    if (p.startsWith("/types")) return "/types";
    if (p === "/agenda" || p === "/calendar") return "/agenda";
    return p;
  } catch {
    return route;
  }
}

/** Stable key for a tab's scroll entry; screen tabs canonicalize routes so in-place query updates (?item=, ?q=) don't reset scroll. */
export function tabScrollKey(tabId: string, screenRoute?: string | null): string {
  return tabId.startsWith("screen:") ? `${tabId}\0${canonicalScreenRoute(screenRoute ?? "/")}` : tabId;
}

export class TabScrollStore {
  private byPane = new Map<string, TabScrollSnapshot>();
  private byTab = new Map<string, TabScrollSnapshot>();
  private fileByPane = new Map<string, FileViewState>();
  private fileByTab = new Map<string, FileViewState>();
  private pdfByPane = new Map<string, PdfViewState>();
  private pdfByTab = new Map<string, PdfViewState>();
  private canvasByPane = new Map<string, CanvasViewState>();
  private canvasByTab = new Map<string, CanvasViewState>();

  save(pane: string, key: string, snap: TabScrollSnapshot) {
    putLru(this.byPane, `${pane}\0${key}`, snap);
    putLru(this.byTab, key, snap);
  }

  get(pane: string, key: string): TabScrollSnapshot | undefined {
    return this.byPane.get(`${pane}\0${key}`) ?? this.byTab.get(key);
  }

  saveFile(pane: string | null, id: string, state: FileViewState) {
    if (pane) putLru(this.fileByPane, `${pane}\0${id}`, state);
    putLru(this.fileByTab, id, state);
  }

  getFile(pane: string | null, id: string): FileViewState | undefined {
    return (pane ? this.fileByPane.get(`${pane}\0${id}`) : undefined) ?? this.fileByTab.get(id);
  }

  savePdf(pane: string | null, id: string, state: PdfViewState) {
    if (pane) putLru(this.pdfByPane, `${pane}\0${id}`, state);
    putLru(this.pdfByTab, id, state);
  }

  getPdf(pane: string | null, id: string): PdfViewState | undefined {
    return (pane ? this.pdfByPane.get(`${pane}\0${id}`) : undefined) ?? this.pdfByTab.get(id);
  }

  saveCanvas(pane: string | null, id: string, state: CanvasViewState) {
    if (pane) putLru(this.canvasByPane, `${pane}\0${id}`, state);
    putLru(this.canvasByTab, id, state);
  }

  getCanvas(pane: string | null, id: string): CanvasViewState | undefined {
    return (pane ? this.canvasByPane.get(`${pane}\0${id}`) : undefined) ?? this.canvasByTab.get(id);
  }

  clear(_pane: string, tabId: string) {
    // A tab lives in only one pane at a time, so clear across all panes to prevent stale entries after move/split + close.
    clearMapForTab(this.byPane, tabId, true);
    clearMapForTab(this.byTab, tabId, false);
    clearMapForTab(this.fileByPane, tabId, true);
    clearMapForTab(this.fileByTab, tabId, false);
    clearMapForTab(this.pdfByPane, tabId, true);
    clearMapForTab(this.pdfByTab, tabId, false);
    clearMapForTab(this.canvasByPane, tabId, true);
    clearMapForTab(this.canvasByTab, tabId, false);
  }

  rename(fromId: string, toId: string) {
    if (!fromId || fromId === toId) return;
    renameMapKeys(this.byPane, fromId, toId, true);
    renameMapKeys(this.byTab, fromId, toId, false);
    renameMapKeys(this.fileByPane, fromId, toId, true);
    renameMapKeys(this.fileByTab, fromId, toId, false);
    renameMapKeys(this.pdfByPane, fromId, toId, true);
    renameMapKeys(this.pdfByTab, fromId, toId, false);
    renameMapKeys(this.canvasByPane, fromId, toId, true);
    renameMapKeys(this.canvasByTab, fromId, toId, false);
  }
}

export const tabScroll = new TabScrollStore();

// ---------------------------------------------------------------- DOM scroll helpers

export function isInternalScrollView(paneEl: HTMLElement): boolean {
  return Boolean(paneEl.querySelector(":scope > .note-canvas-page:not(.is-hidden), :scope > .screen-study, :scope > .screen-fill"));
}

export function primaryScroller(paneEl: HTMLElement, multi: boolean): HTMLElement | Window | null {
  if (multi) return paneEl.closest<HTMLElement>(".note-pane-box");
  return typeof window !== "undefined" ? window : null;
}

export function readScroll(scroller: HTMLElement | Window): ScrollOffset {
  if (typeof window !== "undefined" && scroller === window) {
    return { top: window.scrollY || 0, left: window.scrollX || 0 };
  }
  const el = scroller as HTMLElement;
  return { top: el.scrollTop || 0, left: el.scrollLeft || 0 };
}

export function writeScroll(scroller: HTMLElement | Window, top: number, left: number) {
  const t = Math.max(0, Math.round(top));
  const l = Math.max(0, Math.round(left));
  if (typeof window !== "undefined" && scroller === window) {
    try {
      window.scrollTo({ top: t, left: l, behavior: "instant" as ScrollBehavior });
    } catch {
      window.scrollTo(l, t);
    }
    return;
  }
  const el = scroller as HTMLElement;
  try {
    if (typeof el.scrollTo === "function") el.scrollTo({ top: t, left: l, behavior: "instant" as ScrollBehavior });
    else {
      el.scrollTop = t;
      el.scrollLeft = l;
    }
  } catch {
    el.scrollTop = t;
    el.scrollLeft = l;
  }
}

function scrollHeightOf(scroller: HTMLElement | Window): number {
  if (typeof window !== "undefined" && scroller === window) {
    return document.documentElement?.scrollHeight ?? 0;
  }
  return (scroller as HTMLElement).scrollHeight;
}

function maxScrollTop(scroller: HTMLElement | Window): number {
  if (typeof window !== "undefined" && scroller === window) {
    return Math.max(0, scrollHeightOf(scroller) - window.innerHeight);
  }
  const el = scroller as HTMLElement;
  return Math.max(0, el.scrollHeight - el.clientHeight);
}

function viewportBounds(paneEl: HTMLElement, scroller: HTMLElement | Window): { top: number; bottom: number } {
  const isWin = typeof window !== "undefined" && scroller === window;
  const baseTop = isWin ? 0 : (scroller as HTMLElement).getBoundingClientRect().top;
  const bottom = isWin ? window.innerHeight : (scroller as HTMLElement).getBoundingClientRect().bottom;
  const bar = paneEl.querySelector<HTMLElement>(":scope > :not(.is-hidden) > .note-topbar, :scope > .note-topbar");
  const barBottom = bar ? bar.getBoundingClientRect().bottom : baseTop;
  return { top: Math.max(baseTop, barBottom), bottom };
}

export function blockSignature(el: Element): string {
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
  return `${el.tagName}:${text}`;
}

export function captureProseAnchor(paneEl: HTMLElement, scroller: HTMLElement | Window): ContentAnchor | null {
  const prose = paneEl.querySelector<HTMLElement>(":scope > .note-page:not(.is-hidden) .note-prose");
  if (!prose || !prose.children.length) return null;
  const { top: vTop, bottom: vBottom } = viewportBounds(paneEl, scroller);
  const children = prose.children;
  const len = children.length;
  // Binary search for the first block with non-zero height whose bottom extends below vTop + 4.
  let lo = 0;
  let hi = len - 1;
  let firstCandidate = len;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const r = children[mid].getBoundingClientRect();
    if (r.height <= 0) {
      let probe = mid + 1;
      let pr: DOMRect | null = null;
      while (probe <= hi) {
        const cand = children[probe].getBoundingClientRect();
        if (cand.height > 0) {
          pr = cand;
          break;
        }
        probe++;
      }
      if (!pr) {
        hi = mid - 1;
      } else if (pr.bottom <= vTop + 4) {
        lo = probe + 1;
      } else {
        firstCandidate = probe;
        hi = mid - 1;
      }
      continue;
    }
    if (r.bottom <= vTop + 4) {
      lo = mid + 1;
    } else {
      firstCandidate = mid;
      hi = mid - 1;
    }
  }
  if (firstCandidate >= len) return null;
  const el = children[firstCandidate];
  const r = el.getBoundingClientRect();
  if (r.height <= 0 || r.top > vBottom) return null;
  return { index: firstCandidate, offset: Math.round(r.top - vTop), sig: blockSignature(el) };
}

function findInnerScrollers(paneEl: HTMLElement): [string, HTMLElement][] {
  const out: [string, HTMLElement][] = [];
  const study = paneEl.querySelector<HTMLElement>(":scope > .screen-study [data-study-scroll]");
  if (study) out.push(["study", study]);
  const browse = paneEl.querySelector<HTMLElement>(":scope > .screen-fill .browse-tw");
  if (browse) out.push(["browse", browse]);
  const inspector = paneEl.querySelector<HTMLElement>(":scope > .screen-fill #browse-inspector");
  if (inspector) out.push(["browse-inspector", inspector]);
  const board = paneEl.querySelector<HTMLElement>(":scope > .kb-page .kb-board");
  if (board) {
    out.push(["kb-board", board]);
    const cols = board.querySelectorAll<HTMLElement>("[data-kcol]");
    cols.forEach((col, idx) => {
      const list = col.querySelector<HTMLElement>(".kb-list");
      if (list) out.push([`kb-col:${col.dataset.kcol ?? idx}`, list]);
    });
  }
  return out;
}

export function capturePaneScroll(paneEl: HTMLElement, multi: boolean, includeAnchor = true): TabScrollSnapshot | null {
  if (paneEl.querySelector(":scope > [data-note-loading], :scope > [data-note-load-error]")) return null;
  const internal = isInternalScrollView(paneEl);
  const innerEntries = findInnerScrollers(paneEl);
  let inner: Record<string, ScrollOffset> | undefined;
  for (const [k, el] of innerEntries) {
    const off = readScroll(el);
    if (off.top > 0 || off.left > 0) {
      inner ??= {};
      inner[k] = off;
    }
  }
  if (internal) {
    if (!innerEntries.length) return null;
    return { top: 0, left: 0, ...(inner ? { inner } : {}) };
  }
  const scroller = primaryScroller(paneEl, multi);
  if (!scroller) return null;
  const { top, left } = readScroll(scroller);
  const anchor = includeAnchor && top > 0 ? captureProseAnchor(paneEl, scroller) : null;
  return { top, left, ...(anchor ? { anchor } : {}), ...(inner ? { inner } : {}) };
}

export function applyPaneScroll(paneEl: HTMLElement, multi: boolean, snap: TabScrollSnapshot | undefined): { satisfied: boolean } {
  const scroller = primaryScroller(paneEl, multi);
  const internal = isInternalScrollView(paneEl);
  let satisfied = true;

  if (!snap) {
    if (scroller && (!internal || multi)) writeScroll(scroller, 0, 0);
    return { satisfied: true };
  }

  if (scroller && !internal) {
    let targetTop = snap.top;
    if (snap.anchor && snap.top > 0) {
      const prose = paneEl.querySelector<HTMLElement>(":scope > .note-page:not(.is-hidden) .note-prose");
      const child = prose?.children[snap.anchor.index] as HTMLElement | undefined;
      if (child && blockSignature(child) === snap.anchor.sig) {
        const rect = child.getBoundingClientRect();
        if (rect.height > 0) {
          const { top: vTop } = viewportBounds(paneEl, scroller);
          const cur = readScroll(scroller);
          targetTop = cur.top + (rect.top - (vTop + snap.anchor.offset));
        }
      }
    }
    writeScroll(scroller, targetTop, snap.left);
    if (targetTop > 0) {
      const reached = readScroll(scroller).top;
      const cap = maxScrollTop(scroller);
      if (cap < targetTop - 4 || Math.abs(reached - Math.min(targetTop, cap)) > 4) satisfied = false;
    }
  } else if (scroller && multi) {
    writeScroll(scroller, 0, 0);
  }

  if (snap.inner) {
    const innerMap = new Map(findInnerScrollers(paneEl));
    for (const [k, off] of Object.entries(snap.inner)) {
      const el = innerMap.get(k);
      if (!el) {
        satisfied = false;
        continue;
      }
      writeScroll(el, off.top, off.left);
      if (off.top > 0 && maxScrollTop(el) < off.top - 4) satisfied = false;
    }
  }

  return { satisfied };
}

function isUserScrollKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return SCROLL_KEYS.has(e.key);
}

/**
 * Restores a pane's saved scroll immediately (before paint) and keeps it locked across
 * microtask NodeView mounts and late image/embed/async resizes until settled or the user interacts.
 */
export function startScrollRestore(opts: {
  paneEl: HTMLElement;
  multi: boolean;
  snap: TabScrollSnapshot | undefined;
  onDone: () => void;
}): () => void {
  const { paneEl, multi, snap, onDone } = opts;
  const scroller = primaryScroller(paneEl, multi);
  let active = true;
  let quietTimer: number | null = null;
  let maxTimer: number | null = null;
  let rafId = 0;
  let mo: MutationObserver | null = null;
  let ro: ResizeObserver | null = null;
  let lastApplied: ScrollOffset | null = null;
  let lastAppliedCap = 0;
  let lastScrollHeight = scroller ? scrollHeightOf(scroller) : 0;

  const finish = () => {
    if (!active) return;
    active = false;
    if (quietTimer !== null) window.clearTimeout(quietTimer);
    if (maxTimer !== null) window.clearTimeout(maxTimer);
    if (rafId) cancelAnimationFrame(rafId);
    mo?.disconnect();
    ro?.disconnect();
    window.removeEventListener("wheel", onUserIntent, true);
    window.removeEventListener("touchstart", onUserIntent, true);
    window.removeEventListener("touchmove", onUserIntent, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    scroller?.removeEventListener("scroll", onScrollerScroll);
    onDone();
  };

  const inThisPane = (target: EventTarget | null): boolean => {
    if (!multi || !scroller || scroller === window) return true;
    return target instanceof Node && (scroller as HTMLElement).contains(target);
  };
  const onUserIntent = (e: Event) => {
    if (inThisPane(e.target)) finish();
  };
  const onPointerDown = (e: PointerEvent) => {
    const t = e.target as Element | null;
    if (t?.closest?.(".note-topbar")) return;
    if (inThisPane(t)) finish();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isUserScrollKey(e)) return;
    if (multi && scroller && scroller !== window) {
      const activeEl = document.activeElement;
      if (activeEl && activeEl !== document.body && !(scroller as HTMLElement).contains(activeEl)) return;
    }
    finish();
  };
  const onScrollerScroll = () => {
    if (!active || !scroller || !lastApplied) return;
    const sh = scrollHeightOf(scroller);
    // Ignore scroll adjustments caused by content resizing (e.g. embeds/overflow-anchor) or layout clamps.
    if (sh !== lastScrollHeight) return;
    const cur = readScroll(scroller);
    const cap = maxScrollTop(scroller);
    if (cap < lastAppliedCap - 4 && cur.top <= cap + 2) return;
    if (Math.abs(cur.top - lastApplied.top) > 12 || Math.abs(cur.left - lastApplied.left) > 12) finish();
  };

  window.addEventListener("wheel", onUserIntent, { capture: true, passive: true });
  window.addEventListener("touchstart", onUserIntent, { capture: true, passive: true });
  window.addEventListener("touchmove", onUserIntent, { capture: true, passive: true });
  window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  window.addEventListener("keydown", onKeyDown, { capture: true, passive: true });
  scroller?.addEventListener("scroll", onScrollerScroll, { passive: true });

  const hasTarget = !!snap && (snap.top > 0 || snap.left > 0 || !!snap.inner);
  const runApply = () => {
    const res = applyPaneScroll(paneEl, multi, snap);
    if (scroller && !isInternalScrollView(paneEl)) {
      lastApplied = readScroll(scroller);
      lastAppliedCap = maxScrollTop(scroller);
      lastScrollHeight = scrollHeightOf(scroller);
    }
    return res;
  };
  const initial = runApply();

  if (!hasTarget) {
    // Release after one frame so any browser-queued scroll clamp event from the outgoing tab is ignored.
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      finish();
    });
    return finish;
  }

  const scheduleQuiet = (satisfied: boolean) => {
    if (quietTimer !== null) window.clearTimeout(quietTimer);
    if (satisfied) quietTimer = window.setTimeout(finish, SETTLE_QUIET_MS);
  };

  const reapply = () => {
    if (!active) return;
    const res = runApply();
    scheduleQuiet(res.satisfied);
  };

  if (typeof MutationObserver !== "undefined") {
    mo = new MutationObserver((records) => {
      if (records.some((r) => !(r.target instanceof Element && r.target.closest(".is-hidden, .note-topbar")))) {
        reapply();
      }
    });
    mo.observe(paneEl, { childList: true, subtree: true });
  }
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => reapply());
    for (const child of paneEl.children) {
      if (child instanceof HTMLElement && !child.classList.contains("is-hidden") && !child.classList.contains("pane-zoom-pill")) {
        ro.observe(child);
      }
    }
    const prose = paneEl.querySelector<HTMLElement>(":scope > .note-page:not(.is-hidden) .note-prose");
    if (prose) ro.observe(prose);
  }

  rafId = requestAnimationFrame(() => {
    rafId = 0;
    reapply();
  });
  scheduleQuiet(initial.satisfied);
  maxTimer = window.setTimeout(finish, SETTLE_MAX_MS);

  return finish;
}

export type ElementScrollRestoreHandle = {
  cancel(): void;
  /** Re-apply target synchronously while updating internal guard state (e.g. from CodeMirror requestMeasure). */
  sync(): void;
};

/**
 * Restores an internal scroll element (e.g. CodeMirror `.cm-scroller` or PDF `.note-pdf-full`)
 * across async measurement/image passes, cancelling immediately on user scroll intent.
 */
export function startElementScrollRestore(
  el: HTMLElement,
  target: ScrollOffset | (() => ScrollOffset),
  onDone?: () => void,
): ElementScrollRestoreHandle {
  const resolveTarget = typeof target === "function" ? target : () => target;
  let active = true;
  let quietTimer: number | null = null;
  let maxTimer: number | null = null;
  let rafId = 0;
  let ro: ResizeObserver | null = null;
  let lastApplied: ScrollOffset | null = null;
  let lastAppliedCap = 0;
  let lastScrollHeight = el.scrollHeight;

  const finish = () => {
    if (!active) return;
    active = false;
    if (quietTimer !== null) window.clearTimeout(quietTimer);
    if (maxTimer !== null) window.clearTimeout(maxTimer);
    if (rafId) cancelAnimationFrame(rafId);
    ro?.disconnect();
    el.removeEventListener("wheel", onUserIntent, true);
    el.removeEventListener("touchstart", onUserIntent, true);
    el.removeEventListener("touchmove", onUserIntent, true);
    el.removeEventListener("pointerdown", onUserIntent, true);
    el.removeEventListener("scroll", onElScroll);
    window.removeEventListener("keydown", onKeyDown, true);
    onDone?.();
  };

  const onUserIntent = () => finish();
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isUserScrollKey(e)) return;
    const activeEl = document.activeElement;
    if (activeEl && activeEl !== document.body && !el.contains(activeEl)) return;
    finish();
  };
  const onElScroll = () => {
    if (!active || !lastApplied) return;
    const cur = readScroll(el);
    const cap = maxScrollTop(el);
    // Ignore internal height recalculations (e.g. virtualized editor measurements) and layout clamps.
    if (el.scrollHeight !== lastScrollHeight) return;
    if (cap < lastAppliedCap - 4 && cur.top <= cap + 2) return;
    if (Math.abs(cur.top - lastApplied.top) > 12 || Math.abs(cur.left - lastApplied.left) > 12) finish();
  };

  el.addEventListener("wheel", onUserIntent, { capture: true, passive: true });
  el.addEventListener("touchstart", onUserIntent, { capture: true, passive: true });
  el.addEventListener("touchmove", onUserIntent, { capture: true, passive: true });
  el.addEventListener("pointerdown", onUserIntent, { capture: true, passive: true });
  el.addEventListener("scroll", onElScroll, { passive: true });
  window.addEventListener("keydown", onKeyDown, { capture: true, passive: true });

  const apply = () => {
    if (!active) return;
    const next = resolveTarget();
    writeScroll(el, next.top, next.left);
    lastApplied = readScroll(el);
    lastAppliedCap = maxScrollTop(el);
    lastScrollHeight = el.scrollHeight;
    const satisfied = next.top <= 0 || lastAppliedCap >= next.top - 4;
    if (quietTimer !== null) window.clearTimeout(quietTimer);
    if (satisfied) quietTimer = window.setTimeout(finish, SETTLE_QUIET_MS);
  };

  apply();
  const initialTarget = resolveTarget();
  if (initialTarget.top <= 0 && initialTarget.left <= 0) {
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      finish();
    });
    return { cancel: finish, sync: apply };
  }

  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => apply());
    ro.observe(el);
    if (el.firstElementChild instanceof HTMLElement) ro.observe(el.firstElementChild);
  }
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    apply();
  });
  maxTimer = window.setTimeout(finish, SETTLE_MAX_MS);

  return { cancel: finish, sync: apply };
}
