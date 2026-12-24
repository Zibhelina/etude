import { PageTitle, SearchField } from "@/components/ui/workspace";
import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpLeft, ArrowUpToLine, BarChart3, CalendarClock, Check, ChevronRight, Eye, FastForward, FolderInput, GripVertical, LayoutGrid, List, Pencil, Play, Plus, SlidersHorizontal, Smile, Upload } from "lucide-react";
import { toast } from "sonner";
import { relative, type DeckNode, type LibraryStats, type Stats } from "@/lib/api";
import { safeJsonParse } from "@/lib/http";
import { CoursesSection } from "@/components/library-courses";
import { navigate } from "@/lib/router";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { Page } from "@/components/page";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { usePhone } from "@/lib/phone";
import { LazyPhoneDecks as PhoneDecks } from "@/lib/lazy-pages";
import { DeckContextMenu, type DeckMenuEntry, useDeckActions } from "@/components/deck-actions";
import { ChangeIconDialog, DeckIcon } from "@/components/deck-icon";
import { StreakCelebration, useMilestone } from "@/components/library-session";
import { ArchivePage } from "@/pages/archive";
import { DeckArt, DeckTally, EmptyDecks, NewDeckDialog, useDeckComposer, useImportPicker, useLibrary } from "@/pages/deck-helpers";
import { useI18n } from "@/lib/i18n";
import { useDeckWindow, WindowedDeck } from "./decks-window";
import { FlashcardsDesktopNav } from "@/components/flashcards-subpages";
import { studyRemainingCounts } from "@/lib/study-counts";
import { useDeckCoverShape } from "@/lib/deck-cover-shape";
import "./decks-ui.css";

export { DeckCounts, ImportButton, NewDeckDialog, todayKicker, useImportPicker, useLibrary } from "@/pages/deck-helpers";

/** Where a dragged deck would land: between rows (`line`) or inside a deck (`into`). */
type Drop = { kind: "line" | "into"; parent: string; index: number | undefined; y: number; depth: number };

const enc = encodeURIComponent;
const work = (d: DeckNode) => studyRemainingCounts(d).total;
const ROW_INDENT = 26;
const VIEW_KEY = "etude.decksView";

type View = "covers" | "list";
type Filter = "all" | "due" | "mastered";

/** Every card has been met and nothing is waiting. */
const mastered = (d: DeckNode) => d.mode !== "watch" && d.cards > 0 && !d.unseen && !work(d);

function studyPath(d: DeckNode) {
  if (d.mode === "watch") return `/watch?deck=${enc(d.name)}`;
  if (d.home && d.home !== "queue") return `/home?deck=${enc(d.name)}`;
  return `/study?deck=${enc(d.name)}${work(d) ? "" : "&ahead=1"}`;
}

/** Minutes for `cards`, from recent days of mostly rated answers; 12 s a card before there's enough history. */
function minutesFor(cards: number, stats: LibraryStats | Stats | null) {
  const days = (stats?.days ?? []).filter((x) => x.reviews > 0 && x.runs <= x.reviews * 0.1);
  const n = days.reduce((a, x) => a + x.reviews + x.runs, 0);
  const ms = days.reduce((a, x) => a + x.ms, 0);
  const seconds = n >= 15 && ms > 0 ? Math.min(45, Math.max(4, ms / n / 1000)) : 12;
  return Math.max(1, Math.round((cards * seconds) / 60));
}

function rich(template: string, node: React.ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

function ancestorsOf(name: string) {
  const parts = name.split("::");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("::"));
}

export function DecksPage({ archived = false }: { archived?: boolean }) {
  const phone = usePhone();
  return phone ? <Suspense fallback={null}><PhoneDecks archiveOpen={archived} /></Suspense> : <DesktopDecks archiveOpen={archived} />;
}

function DesktopDecks({ archiveOpen }: { archiveOpen: boolean }) {
  const { t, fmtNumber } = useI18n();
  const [coverShape, setCoverShape] = useDeckCoverShape();
  const { decks, courses, stats, reload, afterSave } = useLibrary();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const parsed = safeJsonParse<unknown>(localStorage.getItem("etude.collapsed"));
      return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
    } catch {
      return new Set();
    }
  });
  const [creating, setCreating] = useState(false);
  const [iconFor, setIconFor] = useState<DeckNode | null>(null);
  const deckActions = useDeckActions(reload);
  const pickImport = useImportPicker(reload);
  const { composer, start } = useDeckComposer(afterSave);
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === "covers" ? "covers" : "list"));
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };

  const toggle = (name: string) => {
    const next = new Set(collapsed);
    next.has(name) ? next.delete(name) : next.add(name);
    setCollapsed(next);
    localStorage.setItem("etude.collapsed", JSON.stringify([...next]));
  };

  const withDepth = useMemo(() => {
    if (!decks) return [];
    const names = new Set(decks.map((d) => d.name));
    return decks.map((d) => ({ ...d, displayDepth: ancestorsOf(d.name).filter((n) => names.has(n)).length }));
  }, [decks]);

  // Filters judge the top-level deck and keep its tree whole; a search keeps each match and the decks above it.
  const kept = useMemo(() => {
    if (filter === "all" && !q) return withDepth;
    const names = new Set(withDepth.map((d) => d.name));
    const roots = new Set(withDepth.filter((d) => d.displayDepth === 0 && (filter === "all" || (filter === "due" ? d.mode !== "watch" && work(d) > 0 : mastered(d)))).map((d) => d.name));
    const inRoots = withDepth.filter((d) => roots.has(ancestorsOf(d.name).find((n) => names.has(n)) ?? d.name));
    if (!q) return inRoots;
    const hits = new Set(inRoots.filter((d) => leafOf(d.name).toLowerCase().includes(q)).flatMap((d) => [...ancestorsOf(d.name), d.name]));
    return inRoots.filter((d) => hits.has(d.name));
  }, [withDepth, filter, q]);

  const visible = useMemo(() => {
    const names = new Set(kept.map((d) => d.name));
    const kids = new Map<string, number>();
    for (const d of kept) {
      const parent = ancestorsOf(d.name).findLast((n) => names.has(n));
      if (parent) kids.set(parent, (kids.get(parent) ?? 0) + 1);
    }
    return kept
      .filter((d) => q || !ancestorsOf(d.name).some((n) => names.has(n) && collapsed.has(n)))
      .map((d) => ({ ...d, kids: kids.get(d.name) ?? 0, hasChildren: (kids.get(d.name) ?? 0) > 0 }));
  }, [kept, collapsed, q]);

  // Direct subdecks per deck, counted once for every cover.
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of decks ?? []) {
      const parent = parentOf(d.name);
      if (parent && d.depth === parent.split("::").length) counts.set(parent, (counts.get(parent) ?? 0) + 1);
    }
    return counts;
  }, [decks]);

  // Reserve only the space needed for each mark and its widest visible count.
  const countTracks = useMemo(() => (["new", "learning", "review"] as const).map((key) => {
    const max = visible.reduce((n, d) => d.mode === "watch" ? n : Math.max(n, studyRemainingCounts(d)[key]), 0);
    return `max(46px, calc(24px + ${fmtNumber(max).length}ch))`;
  }).join(" "), [visible, fmtNumber]);

  const top = withDepth.filter((d) => d.displayDepth === 0);
  const shownTop = kept.filter((d) => d.displayDepth === 0);
  const due = top.filter((d) => d.mode !== "watch").reduce((a, d) => a + work(d), 0);
  const totalCards = top.reduce((a, d) => a + d.cards, 0);
  const allDone = !!decks && decks.length > 0 && due === 0 && totalCards > 0;
  const shownCards = shownTop.reduce((a, d) => a + d.cards, 0);
  const milestone = useMilestone(stats, allDone);

  // ------------------------------------------------------------ moving
  // Drag a deck by its grip anywhere in the tree: onto a deck to put it inside, or between rows to
  // place it there (which can take it out to the top level). The rows don't reshuffle while you
  // drag; a line or a highlight shows where it will land. Arrow keys reorder among siblings,
  // Alt+← takes it out one level, Alt+→ puts it inside the deck above.
  const rows = useRef(new Map<string, HTMLDivElement>());
  const observe = useDeckWindow(visible.length);
  const listRef = useRef<HTMLDivElement>(null);
  const dragPillRef = useRef<HTMLDivElement>(null);
  const dragPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [drag, setDrag] = useState<{ name: string; drop: Drop | null } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const all = decks ?? [];

  const sameDrop = (a: Drop | null, b: Drop | null) =>
    a === b ||
    (!!a &&
      !!b &&
      a.kind === b.kind &&
      a.parent === b.parent &&
      a.index === b.index &&
      a.depth === b.depth &&
      Math.round(a.y) === Math.round(b.y));

  const after = (focus?: string) => {
    reload().then(() => focus && requestAnimationFrame(() => rows.current.get(focus)?.querySelector<HTMLElement>("[data-grip]")?.focus()));
  };
  const place = async (name: string, parent: string, index: number | undefined, focus = false) => {
    // Opening the new parent so the moved deck stays in sight.
    if (parent && collapsed.has(parent)) toggle(parent);
    await moveDeck(all, name, parent, index, (n) => after(focus ? n : undefined));
  };

  /** Where a drop at y would put `name`, using pre-captured row rects so hit-testing triggers zero DOM reads per move. */
  const dropAtCached = (
    name: string,
    y: number,
    others: typeof visible,
    rects: { top: number; bottom: number }[],
  ): Drop | null => {
    if (!others.length) return null;
    const indexAmong = (parent: string, before: string | null) => {
      const sibs = childrenOf(all, parent).filter((n) => n !== name);
      return before === null ? sibs.length : Math.max(0, sibs.indexOf(before));
    };
    const lastRect = rects[rects.length - 1];
    if (y > lastRect.bottom) return { kind: "line", parent: "", index: indexAmong("", null), y: lastRect.bottom, depth: 0 };
    for (let i = 0; i < others.length; i++) {
      const d = others[i];
      const r = rects[i];
      if (y < r.top && i > 0) continue;
      if (y > r.bottom) continue;
      const h = r.bottom - r.top;
      const edge = Math.min(14, h * 0.28);
      if (y < r.top + edge) return { kind: "line", parent: parentOf(d.name), index: indexAmong(parentOf(d.name), d.name), y: r.top, depth: d.depth };
      if (y > r.bottom - edge) {
        // Below an open deck with children: first inside it. Otherwise right after it.
        const next = others[i + 1];
        if (next && next.depth > d.depth) return { kind: "line", parent: d.name, index: 0, y: r.bottom, depth: d.depth + 1 };
        const sibs = childrenOf(all, parentOf(d.name)).filter((n) => n !== name);
        return { kind: "line", parent: parentOf(d.name), index: sibs.indexOf(d.name) + 1, y: r.bottom, depth: d.depth };
      }
      return { kind: "into", parent: d.name, index: undefined, y: r.top, depth: d.depth + 1 };
    }
    return null;
  };
  const isNoop = (name: string, drop: Drop) => {
    if (drop.parent !== parentOf(name)) return false;
    return drop.kind === "into" || drop.index === childrenOf(all, drop.parent).indexOf(name);
  };
  const blocked = (name: string, drop: Drop) => drop.parent !== parentOf(name) && clashes(all, name, drop.parent);
  const dragActions = { dropAtCached, isNoop, blocked, place };
  const actionsRef = useRef(dragActions);
  actionsRef.current = dragActions;
  const dragStatus = drag?.drop && !isNoop(drag.name, drag.drop) ? { name: drag.name, drop: drag.drop } : null;
  const dragStatusPresence = usePresence(Boolean(dragStatus), EXIT_MS.bar);
  const shownDragStatus = useRetainedValue(dragStatus, dragStatusPresence.mounted);

  const dragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanup.current?.(), []);
  const hover = drag?.drop?.kind === "into" ? drag.drop.parent : null;
  useEffect(() => {
    if (!hover || !collapsed.has(hover)) return;
    const timer = setTimeout(() => toggle(hover), 650);
    return () => clearTimeout(timer);
  }, [hover, collapsed]);

  const startDrag = (name: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanup.current?.();
    const y0 = e.clientY;
    const x0 = e.clientX;
    const grip = e.currentTarget as HTMLElement;
    grip.setPointerCapture(e.pointerId);
    const previousSelection = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const list = listRef.current!;
    let scroller = list.parentElement;
    while (scroller && !/^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const scrollTop = () => window.scrollY + (scroller?.scrollTop ?? 0);
    let zoom = cssZoom(list);
    let bounds = list.getBoundingClientRect();
    let startScrollTop = scrollTop();
    let captured = visible;
    let others: typeof visible = [];
    let sourceTop = 0, sourceBottom = 0;
    let rects: { top: number; bottom: number }[] = [];
    const captureRects = () => {
      captured = visibleRef.current;
      others = [];
      rects = [];
      for (const d of captured) {
        const rect = rows.current.get(d.name)?.getBoundingClientRect();
        if (!rect) continue;
        if (d.name === name || d.name.startsWith(name + "::")) {
          if (d.name === name) sourceTop = rect.top;
          sourceBottom = rect.bottom;
        } else {
          others.push(d);
          rects.push(rect);
        }
      }
    };
    captureRects();
    // Translate the pointer into the captured coordinate system. The list also tracks outer pane scrolls.
    let windowScrolled = false;
    let layerOffset = 0;
    const hitTest = (y: number) => {
      const live = list.getBoundingClientRect();
      const next = visibleRef.current;
      const changed = captured !== next && (captured.length !== next.length ||
        captured.some((d, i) => d.name !== next[i].name || d.id !== next[i].id));
      captured = next;
      if (changed || live.width !== bounds.width || live.height !== bounds.height) {
        bounds = live;
        zoom = cssZoom(list);
        startScrollTop = scrollTop();
        captureRects();
        layerOffset = 0;
      }
      const delta = bounds.top - live.top || (scrollTop() - startScrollTop) * zoom || layerOffset;
      const point = y + delta;
      if (point >= sourceTop && point <= sourceBottom) return null;
      const hit = actionsRef.current.dropAtCached(name, point, others, rects);
      return hit && { ...hit, y: hit.y - delta };
    };

    let drop: Drop | null = null;
    let lastY = y0;
    let lastX = x0;
    let rafId = 0;

    dragPosRef.current = { x: x0 / zoom, y: y0 / zoom };

    const flush = () => {
      rafId = 0;
      // A boxless list has no viewport origin. Anchor it to the lifted subtree on outer scroll.
      if (windowScrolled && !bounds.height && scrollTop() === startScrollTop) {
        layerOffset = sourceTop - (rows.current.get(name)?.getBoundingClientRect().top ?? sourceTop);
      }
      windowScrolled = false;
      const nextDrop = hitTest(lastY);
      const pill = dragPillRef.current;
      if (pill) {
        pill.style.left = `${lastX / zoom}px`;
        pill.style.top = `${lastY / zoom}px`;
      }
      dragPosRef.current = { x: lastX / zoom, y: lastY / zoom };
      if (!sameDrop(drop, nextDrop)) {
        drop = nextDrop;
        setDrag((prev) => (prev ? { name: prev.name, drop: nextDrop } : prev));
      }
    };

    const schedule = () => {
      if (rafId === 0) rafId = requestAnimationFrame(flush);
    };

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      lastY = ev.clientY;
      lastX = ev.clientX;
      schedule();
    };
    const onScroll = (ev: Event) => {
      windowScrolled ||= ev.target === window;
      schedule();
    };
    // Near the top or bottom edge the page scrolls, so a deck can travel the whole list.
    const auto = setInterval(() => {
      const edge = 72, h = innerHeight;
      const v = lastY < edge ? -Math.ceil((edge - lastY) / 4) : lastY > h - edge ? Math.ceil((lastY - (h - edge)) / 4) : 0;
      if (v) {
        if (scroller) scroller.scrollTop += v;
        else window.scrollBy(0, v);
        schedule();
      }
    }, 16);
    const cleanup = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      clearInterval(auto);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", cancel);
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", cancel);
      grip.removeEventListener("lostpointercapture", cancel);
      document.body.style.userSelect = previousSelection;
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      // Pointerup can precede the scheduled frame or follow a hover expansion.
      drop = hitTest(ev.clientY);
      setDrag(null);
      const actions = actionsRef.current;
      if (drop && !actions.isNoop(name, drop) && !actions.blocked(name, drop)) actions.place(name, drop.parent, drop.index);
      else if (drop && actions.blocked(name, drop)) {
        toast.error(
          drop.parent
            ? t("decks.list.clashInParentToast", { parent: leafOf(drop.parent), name: leafOf(name) })
            : t("decks.list.clashAtTopLevelToast", { name: leafOf(name) }),
        );
      }
    };
    const cancel = (ev: Event) => {
      if ("pointerId" in ev && ev.pointerId !== e.pointerId) return;
      cleanup();
      setDrag(null);
    };
    dragCleanup.current = cleanup;
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("blur", cancel);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", cancel);
    grip.addEventListener("lostpointercapture", cancel);
    setDrag({ name, drop: null });
  };
  const keyMove = (name: string, e: React.KeyboardEvent) => {
    const parent = parentOf(name);
    const sibs = childrenOf(all, parent);
    const i = sibs.indexOf(name);
    if (e.altKey && e.key === "ArrowLeft" && parent) {
      e.preventDefault();
      const gp = parentOf(parent);
      place(name, gp, childrenOf(all, gp).indexOf(parent) + 1, true);
    } else if (e.altKey && e.key === "ArrowRight" && i > 0) {
      e.preventDefault();
      place(name, sibs[i - 1], undefined, true);
    } else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const to = i + (e.key === "ArrowUp" ? -1 : 1);
      if (to < 0 || to >= sibs.length) return;
      place(name, parent, to, true);
    }
  };
  const dragged = (n: string) => !!drag && (n === drag.name || n.startsWith(drag.name + "::"));
  const listTop = () => listRef.current?.getBoundingClientRect().top ?? 0;
  // Pointer and rect positions come zoomed; the drop line and the dragged label are placed in unzoomed CSS px.
  const zoomOf = () => (listRef.current ? cssZoom(listRef.current) : 1);

  // No deck has subdecks: no chevron column, so names start at the page margin.
  const anyKids = visible.some((d) => d.hasChildren);

  const menuFor = (d: DeckNode): DeckMenuEntry[] => [
    { icon: <Pencil />, label: t("decks.common.rename"), onSelect: () => navigate(`/deck?name=${enc(d.name)}&rename=1`) },
    { icon: <Smile />, label: t("decks.common.changeIconEllipsis"), onSelect: () => setIconFor(d) },
    { icon: <SlidersHorizontal />, label: t("decks.common.options"), onSelect: () => navigate(`/deck?name=${enc(d.name)}&tab=options`) },
    { icon: <BarChart3 />, label: t("decks.common.stats"), onSelect: () => navigate(`/stats?deck=${enc(d.name)}`) },
    { icon: <FolderInput />, label: t("decks.common.moveTo"), onSelect: () => setMoving(d.name) },
    ...(d.depth > 1 && !clashes(all, d.name, parentOf(parentOf(d.name)))
      ? [{ icon: <ArrowUpLeft />, label: t("decks.list.moveUpLevel"), onSelect: () => { const gp = parentOf(parentOf(d.name)); place(d.name, gp, childrenOf(all, gp).indexOf(parentOf(d.name)) + 1); } }]
      : []),
    ...(d.depth > 0 && !clashes(all, d.name, "") ? [{ icon: <ArrowUpToLine />, label: t("decks.common.makeOwnDeck"), onSelect: () => place(d.name, "", childrenOf(all, "").indexOf(d.name.split("::")[0]) + 1) }] : []),
  ];

  const contextMenu = (name: string) => {
    const deck = kept.find((d) => d.name === name);
    return deck && { name, onArchive: () => deckActions.archive(name, true), onDelete: () => deckActions.requestDelete(name), extra: menuFor(deck) };
  };
  const hasDecks = !!decks?.length;

  return (
    <Page className="dk-page dk-canvas is-library flex min-h-[calc(100dvh-3rem)] flex-col">
      <header className="dk-head">
        <div className="dk-head-row">
          <PageTitle>{t("decks.common.decks")}</PageTitle>
          {!decks && <div className="dk-actions" aria-hidden>{[220, 94, 117].map((w) => <span key={w} className="et-shimmer dk-bone is-pill" style={{ width: w, height: 36 }} />)}</div>}
          {hasDecks && (
            <div className="dk-actions">
              <SearchField
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape" && query) { e.preventDefault(); setQuery(""); } }}
                placeholder={findLabel(t)}
                aria-label={findLabel(t)}
                clear={query ? { label: t("decks.detail.clearSearch"), run: () => setQuery("") } : undefined}
              />
              <button type="button" className="dk-btn" onClick={pickImport}><Upload size={15} />{t("decks.common.import")}</button>
              <button type="button" className="dk-btn is-primary" onClick={() => setCreating(true)}><Plus size={15} />{t("decks.common.newDeck")}</button>
            </div>
          )}
        </div>
        <div className="dk-head-row">
          <FlashcardsDesktopNav current="decks" />
          {!decks && <div className="dk-controls" aria-hidden>{[170, 158].map((w) => <span key={w} className="et-shimmer dk-bone is-pill" style={{ width: w, height: 32 }} />)}</div>}
          {hasDecks && (
            <div className="dk-controls">
              <div className="dk-chips" role="group" aria-label={t("notes.database.filter")}>
                {([["all", "decks.common.all"], ["due", "decks.common.stateDue"], ["mastered", "stats.concepts.state.mastered"]] as const).map(([id, key]) => (
                  <button key={id} type="button" className="dk-chip" aria-pressed={filter === id} onClick={() => setFilter(id)}>{t(key)}</button>
                ))}
              </div>
              {view === "covers" && (
                <div className="dk-seg" role="group" aria-label="Cover shape">
                  <button type="button" aria-pressed={coverShape === "square"} onClick={() => setCoverShape("square")}>Square</button>
                  <button type="button" aria-pressed={coverShape === "card"} onClick={() => setCoverShape("card")}>Card</button>
                </div>
              )}
              <div className="dk-seg" role="group" aria-label={t("editor.common.view")}>
                <button type="button" aria-pressed={view === "covers"} onClick={() => setView("covers")}><LayoutGrid size={14} />{t("home.desktop.covers")}</button>
                <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={14} />{t("notes.folder.list")}</button>
              </div>
            </div>
          )}
        </div>
      </header>
      {composer}
      {decks?.length === 0 && <EmptyDecks onMake={() => start()} onNew={() => setCreating(true)} onImport={pickImport} />}
      {!decks && <DecksSkeleton view={view} label={t("decks.common.loading")} />}
      {hasDecks && !shownTop.length && (
        <p className="dk-none" role="status">{q ? t("decks.finder.noMatch", { query: query.trim() }) : filter === "due" ? t("decks.common.nothingDue") : t("decks.detail.noMatchesTitle")}</p>
      )}

      {view === "covers" && shownTop.length > 0 && (
        <DeckContextMenu disabled={deckActions.busy} menuFor={contextMenu}>
          <section className="dk-covers" data-shape={coverShape} aria-label={t("decks.common.decks")} data-loaded-fade>
            {shownTop.map((d) => <DeckCover key={d.id} d={d} subdecks={childCounts.get(d.name) ?? 0} stats={stats} shape={coverShape} />)}
          </section>
        </DeckContextMenu>
      )}

      {view === "list" && visible.length > 0 && (
        <section aria-label={t("decks.common.decks")} data-loaded-fade>
          <div className="dk-list-head">
            <h2>{t("decks.common.decks")}</h2>
            <span>
              {t("decks.list.summary", {
                decks: t("decks.common.decksCount", { count: shownTop.length, n: fmtNumber(shownTop.length) }),
                cards: t("decks.common.cardsCount", { count: shownCards, n: fmtNumber(shownCards) }),
              })}
            </span>
          </div>
          <DeckContextMenu disabled={deckActions.busy} menuFor={contextMenu}>
          <div ref={listRef} className="dk-tree" data-gutter={anyKids || undefined}>
            {visible.map((d, idx) => {
              const name = leafOf(d.name);
              const w = work(d);
              const watch = d.mode === "watch";
              const sub = d.displayDepth > 0;
              const soon = !sub && d.deadline && new Date(d.deadline) > new Date();
              const target = drag?.drop?.kind === "into" && drag.drop.parent === d.name && !isNoop(drag.name, drag.drop);
              const targetBlocked = target && blocked(drag!.name, drag!.drop!);
              const open = d.hasChildren && (!!q || !collapsed.has(d.name));
              const note = d.kids
                ? t("decks.common.subdecksCount", { count: d.kids, n: fmtNumber(d.kids) })
                : watch ? undefined : t("decks.common.cardsCount", { count: d.cards, n: fmtNumber(d.cards) });
              return (
                <WindowedDeck key={d.id} index={idx} name={d.name} rows={rows} observe={observe}>{(near, ref) => (
                  <div
                    ref={ref}
                    data-deck={d.name}
                    className={cn("lib-row dk-row group", sub && "is-child", dragged(d.name) && "is-lifted", target && (targetBlocked ? "is-blocked" : "is-target"))}
                    style={{ "--depth": d.displayDepth } as CSSProperties}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest("button,[role=menuitem]")) navigate(`/deck?name=${enc(d.name)}`); }}
                  >
                    <button
                      data-grip
                      className={cn("lib-grip dk-grip", drag?.name === d.name && "cursor-grabbing text-foreground", (visible.length < 2 || (drag && drag.name !== d.name)) && "invisible")}
                      onPointerDown={(e) => startDrag(d.name, e)}
                      onKeyDown={(e) => keyMove(d.name, e)}
                      aria-label={t("decks.list.gripAria", { name })}
                      title={t("decks.list.gripTitle")}
                    >
                      {near && <GripVertical className="size-4" />}
                    </button>
                    {anyKids && (d.hasChildren ? (
                      <button className="dk-chevron" disabled={!!q} onClick={() => toggle(d.name)} aria-label={open ? t("decks.list.collapseAria", { name }) : t("decks.list.expandAria", { name })} aria-expanded={open}>
                        {near && <ChevronRight size={15} />}
                      </button>
                    ) : <span className="dk-chevron" aria-hidden />)}
                    {near
                      ? <DeckThumb d={d} />
                      : (d.icon && d.icon !== "none") && <span className="dk-thumb" />}
                    <div className="dk-name">
                      <button data-deck-name onClick={() => navigate(`/deck?name=${enc(d.name)}`)}>{sub ? name : d.name}</button>
                      {near && note && <small className="max-sm:hidden">{note}</small>}
                      {soon && <span className="dk-soon"><CalendarClock size={13} />{relative(d.deadline!)}</span>}
                    </div>
                    {near && <DeckTally d={d} tracks={countTracks} />}
                    {d.cards > 0 ? (
                      <button
                        className={cn("lib-play dk-orb", !w && !watch && "dim")}
                        onClick={() => navigate(studyPath(d))}
                        title={!watch && !w ? t("decks.list.practiceAheadTitle") : undefined}
                        aria-label={watch ? t("decks.list.watchDeckAria", { name }) : w ? t("decks.list.practiceDeckAria", { name }) : t("decks.list.practiceAheadDeckAria", { name })}
                      >
                        {near && (watch ? <Eye size={14} /> : w ? <Play size={13} className="translate-x-px fill-current" /> : <FastForward size={14} />)}
                      </button>
                    ) : <span className="w-[34px] shrink-0" aria-hidden />}
                  </div>
                )}</WindowedDeck>
              );
            })}
            {drag?.drop && !isNoop(drag.name, drag.drop) && drag.drop.kind === "line" && (
              <div
                aria-hidden
                className={cn("dk-drop", blocked(drag.name, drag.drop) && "is-blocked")}
                style={{ top: (drag.drop.y - listTop()) / zoomOf(), left: drag.drop.depth * ROW_INDENT + (anyKids ? 34 : 0) }}
              />
            )}
          </div>
          </DeckContextMenu>
        </section>
      )}
      <CoursesSection courses={courses} onChanged={reload} />
      {/* Archived decks are neither due nor mastered, so they answer only to All. */}
      {decks && filter === "all" && <ArchivePage initiallyOpen={archiveOpen} decks={decks} onChanged={reload} hideIfEmpty query={q} />}
      {deckActions.deleteDialog}
      {drag && (
        <div
          ref={dragPillRef}
          aria-hidden
          className="et-glass-pill pointer-events-none fixed z-50 flex h-9 max-w-64 -translate-x-[17px] -translate-y-1/2 cursor-grabbing items-center gap-1.5 rounded-full pr-3.5 pl-2.5 text-sm font-medium"
          style={{ left: dragPosRef.current.x, top: dragPosRef.current.y }}
        >
          <GripVertical className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{leafOf(drag.name)}</span>
        </div>
      )}
      {dragStatusPresence.mounted && shownDragStatus && (
        <div className="pointer-events-none fixed bottom-[calc(var(--tabbar-h,0px)+1rem)] left-1/2 z-50 -translate-x-1/2">
          <div
            aria-live="polite"
            className={cn("et-bar et-glass-pill rounded-full px-4 py-1.5 text-xs whitespace-nowrap", blocked(shownDragStatus.name, shownDragStatus.drop) && "border-destructive/50 text-destructive")}
            style={{ "--et-bar-y": "6px" } as CSSProperties}
            {...dragStatusPresence.props}
          >
            {blocked(shownDragStatus.name, shownDragStatus.drop)
              ? shownDragStatus.drop.parent
                ? t("decks.list.dropClashInParent", { parent: leafOf(shownDragStatus.drop.parent), name: leafOf(shownDragStatus.name) })
                : t("decks.list.dropClashAtTopLevel", { name: leafOf(shownDragStatus.name) })
              : shownDragStatus.drop.parent === parentOf(shownDragStatus.name)
                ? t("decks.list.dropReorder")
                : shownDragStatus.drop.parent
                  ? rich(t("decks.list.dropInto", { parent: "\0" }), <span className="font-medium">{leafOf(shownDragStatus.drop.parent)}</span>)
                  : t("decks.list.dropToTopLevel")}
          </div>
        </div>
      )}
      <MoveDeckDialog deck={moving} decks={all} onOpenChange={(o) => !o && setMoving(null)} onMoved={(n) => after(n)} />
      <NewDeckDialog open={creating} onOpenChange={setCreating} onDone={reload} />
      <ChangeIconDialog deck={iconFor?.name ?? null} icon={iconFor?.icon ?? null} counts={iconFor} open={!!iconFor} onOpenChange={(o) => !o && setIconFor(null)} onSaved={() => reload()} />
      <StreakCelebration open={milestone.show && Boolean(stats)} stats={stats} onClose={milestone.close} />
    </Page>
  );
}

/** "Find a deck" without the finder's keyboard shortcut in brackets. */
function findLabel(t: ReturnType<typeof useI18n>["t"]) {
  return t("decks.list.findDeckTitle", { shortcut: "\0" }).replace(/\s*[(（]\0[)）]/, "");
}

/** List view stays coverless for clean scanning; only an explicit custom deck icon is shown. */
function DeckThumb({ d }: { d: DeckNode & { displayDepth: number } }) {
  if (!d.icon || d.icon === "none") return null;
  return <span className="dk-thumb"><DeckIcon icon={d.icon} size={28} /></span>;
}

function DeckCover({ d, subdecks, stats, shape }: { d: DeckNode; subdecks: number; stats: LibraryStats | Stats | null; shape: "square" | "card" }) {
  const { t, fmtNumber: fn } = useI18n();
  const w = work(d);
  const watch = d.mode === "watch";
  const soon = d.deadline && new Date(d.deadline) > new Date();
  const line = d.description?.split("\n").find((x) => x.trim())?.replace(/[*_`#>$]/g, "").trim() || (subdecks ? t("decks.common.subdecksCount", { count: subdecks, n: fn(subdecks) }) : "");
  const action = watch ? t("decks.common.watch") : w ? t("home.returning.studyDeck") : t("decks.common.practiceAhead");
  return (
    <article className="dk-cover" data-deck={d.name}>
      <div className="dk-aura" aria-hidden><DeckArt skin={d.config?.skin} skinBundle={d.config?.skinBundle} slot={shape} name={d.name} /></div>
      <div className="dk-cover-card">
        <button type="button" className="dk-cover-open" onClick={() => navigate(`/deck?name=${enc(d.name)}`)}>
          <DeckArt skin={d.config?.skin} skinBundle={d.config?.skinBundle} slot={shape} name={d.name} />
          <span className="dk-scrim" aria-hidden />
          <span className="dk-cover-top">
            <span className="dk-glass">{t("decks.common.cardsCount", { count: d.cards, n: fn(d.cards) })}</span>
            {soon && <span className="dk-glass"><CalendarClock size={12} />{relative(d.deadline!)}</span>}
          </span>
          <span className="dk-cover-foot">
            <span><b>{d.name}</b>{line && <span>{line}</span>}</span>
            <span className="dk-cover-meta">
              <DeckTally d={d} />
              {w > 0 && !watch ? <span>{t("decks.session.aboutMinutes", { n: fn(minutesFor(w, stats)) })}</span>
                : mastered(d) && <span><Check size={13} />{t("stats.concepts.state.mastered")}</span>}
            </span>
          </span>
        </button>
        {d.cards > 0 && (
          <button type="button" className="dk-cover-study" onClick={() => navigate(studyPath(d))} aria-label={`${action} · ${d.name}`}>
            {watch ? <Eye size={12} /> : w ? <Play size={12} className="fill-current" /> : <FastForward size={12} />}{action}
          </button>
        )}
      </div>
    </article>
  );
}

/** The chosen view's own silhouette, so nothing moves when the decks arrive. */
function DecksSkeleton({ view, label }: { view: View; label: string }) {
  if (view === "covers") {
    return (
      <div className="dk-covers" role="status" aria-busy="true" aria-label={label}>
        {[[54, 78], [62, 68], [46, 72], [52, 64], [48, 70], [60, 74]].map(([title, line], i) => (
          <div key={i} className="et-sk-plate dk-sk-cover">
            <span className="et-shimmer dk-bone is-pill" style={{ width: 68, height: 22 }} />
            <div>
              <span className="et-shimmer dk-bone" style={{ width: `${title}%`, height: 17 }} />
              <span className="et-shimmer dk-bone" style={{ width: `${line}%`, height: 12 }} />
              <span className="et-shimmer dk-bone is-pill" style={{ width: 94, height: 12 }} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div className="dk-list-head"><span className="et-shimmer dk-bone" style={{ width: 52, height: 11 }} /><span className="et-shimmer dk-bone" style={{ width: 118, height: 12 }} /></div>
      {[[0, 150], [1, 118], [1, 164], [0, 132], [0, 176], [0, 108], [0, 144]].map(([depth, width], i) => (
        <div key={i} className="dk-sk-row" style={{ "--depth": depth } as CSSProperties}>
          <span className="et-shimmer dk-bone" style={{ width: 32, height: 32, borderRadius: 8 }} />
          <span className="et-shimmer dk-bone" style={{ width }} />
          <span className="et-shimmer dk-bone is-pill ml-auto" style={{ width: 118, height: 12 }} />
          <span className="et-shimmer dk-bone is-orb" />
        </div>
      ))}
    </div>
  );
}
