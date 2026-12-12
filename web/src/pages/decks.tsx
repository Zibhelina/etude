import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpLeft, ArrowUpToLine, BarChart3, CalendarClock, ChevronRight, FastForward, FolderInput, GripVertical, Pencil, Play, Plus, Search, SlidersHorizontal, Smile, Upload, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, relative, type DeckNode } from "@/lib/api";
import { safeJsonParse } from "@/lib/http";
import { CoursesSection } from "@/components/library-courses";
import { navigate } from "@/lib/router";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { Page } from "@/components/page";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { usePhone } from "@/lib/phone";
import { PhoneDecks } from "@/components/phone-decks";
import { DeckContextMenu, type DeckMenuEntry, useDeckActions } from "@/components/deck-actions";
import { ChangeIconDialog, DeckBadge } from "@/components/deck-icon";
import { DonePanel, SessionCard, StreakCelebration, useMilestone } from "@/components/library-session";
import { HomeCoverShelf } from "@/components/home-primitives";
import { announceDataChange } from "@/lib/agent-events";
import type { HomeSummary } from "@/lib/home";
import { ArchivePage } from "@/pages/archive";
import { ArchiveLink, useArchiveCount } from "@/components/archive-link";
import { FINDER_KEY, openDeckFinder } from "@/components/deck-finder";
import { DeckCounts, ImportButton, NewDeckDialog, todayKicker, useImportPicker, useLibrary } from "@/pages/deck-helpers";
import { useI18n } from "@/lib/i18n";

export { DeckCounts, ImportButton, NewDeckDialog, todayKicker, useImportPicker, useLibrary } from "@/pages/deck-helpers";

/** Where a dragged deck would land: between rows (`line`) or inside a deck (`into`). */
type Drop = { kind: "line" | "into"; parent: string; index: number | undefined; y: number; depth: number };

const enc = encodeURIComponent;
const work = (d: DeckNode) => d.new + d.learning + d.review;
const ROW_INDENT = 20;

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
  if (archived) return <ArchivePage />;
  return phone ? <PhoneDecks /> : <DesktopDecks />;
}

function DesktopDecks() {
  const { t, fmtNumber } = useI18n();
  const archived = useArchiveCount();
  const { decks, courses, stats, reload } = useLibrary();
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

  const visible = useMemo(() => {
    const names = new Set(withDepth.map((d) => d.name));
    const kids = new Map<string, number>();
    for (const d of withDepth) {
      const parent = ancestorsOf(d.name).findLast((n) => names.has(n));
      if (parent) kids.set(parent, (kids.get(parent) ?? 0) + 1);
    }
    return withDepth
      .filter((d) => !ancestorsOf(d.name).some((n) => names.has(n) && collapsed.has(n)))
      .map((d) => ({ ...d, kids: kids.get(d.name) ?? 0, hasChildren: (kids.get(d.name) ?? 0) > 0 }));
  }, [withDepth, collapsed]);

  const top = withDepth.filter((d) => d.displayDepth === 0);
  const due = top.filter((d) => d.mode !== "watch").reduce((a, d) => a + work(d), 0);
  const totalCards = top.reduce((a, d) => a + d.cards, 0);
  const allDone = !!decks && decks.length > 0 && due === 0 && totalCards > 0;
  const milestone = useMilestone(stats, allDone);

  // ------------------------------------------------------------ moving
  // Drag a deck by its grip anywhere in the tree: onto a deck to put it inside, or between rows to
  // place it there (which can take it out to the top level). The rows don't reshuffle while you
  // drag; a line or a highlight shows where it will land. Arrow keys reorder among siblings,
  // Alt+← takes it out one level, Alt+→ puts it inside the deck above.
  const rows = useRef(new Map<string, HTMLDivElement>());
  const listRef = useRef<HTMLDivElement>(null);
  const dragPillRef = useRef<HTMLDivElement>(null);
  const dragPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const expandTimer = useRef<{ name: string; t: number } | null>(null);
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
  const dragStatus = drag?.drop && !isNoop(drag.name, drag.drop) ? { name: drag.name, drop: drag.drop } : null;
  const dragStatusPresence = usePresence(Boolean(dragStatus), EXIT_MS.bar);
  const shownDragStatus = useRetainedValue(dragStatus, dragStatusPresence.mounted);

  const dragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanup.current?.(), []);

  const startDrag = (name: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanup.current?.();
    const y0 = e.clientY;
    const x0 = e.clientX;
    const grip = e.currentTarget as HTMLElement;
    grip.setPointerCapture(e.pointerId);
    document.body.style.userSelect = "none";

    const zoom = listRef.current ? cssZoom(listRef.current) : 1;
    let others = visible.filter((d) => !(d.name === name || d.name.startsWith(name + "::")));
    let rects: { top: number; bottom: number }[] = [];
    const captureRects = () => {
      others = visible.filter((d) => !(d.name === name || d.name.startsWith(name + "::")));
      rects = others.map((d) => {
        const el = rows.current.get(d.name);
        if (!el) return { top: 0, bottom: 0 };
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      });
    };
    captureRects();

    let drop: Drop | null = null;
    let lastY = y0;
    let lastX = x0;
    let dirtyRects = false;
    let rafId = 0;

    dragPosRef.current = { x: x0 / zoom, y: y0 / zoom };

    const flush = () => {
      rafId = 0;
      if (dirtyRects) {
        dirtyRects = false;
        captureRects();
      }
      const pill = dragPillRef.current;
      if (pill) {
        pill.style.left = `${lastX / zoom}px`;
        pill.style.top = `${lastY / zoom}px`;
      }
      dragPosRef.current = { x: lastX / zoom, y: lastY / zoom };
      const nextDrop = dropAtCached(name, lastY, others, rects);
      // Hovering on a closed deck opens it after a moment, so you can drop deeper.
      if (nextDrop?.kind === "into" && collapsed.has(nextDrop.parent)) {
        if (expandTimer.current?.name !== nextDrop.parent) expandTimer.current = { name: nextDrop.parent, t: performance.now() };
        else if (performance.now() - expandTimer.current.t > 650) {
          toggle(nextDrop.parent);
          expandTimer.current = null;
          dirtyRects = true;
        }
      } else expandTimer.current = null;
      if (!sameDrop(drop, nextDrop)) {
        drop = nextDrop;
        setDrag((prev) => (prev ? { name: prev.name, drop: nextDrop } : prev));
      }
    };

    const schedule = () => {
      if (rafId === 0) rafId = requestAnimationFrame(flush);
    };

    const move = (ev: PointerEvent) => {
      lastY = ev.clientY;
      lastX = ev.clientX;
      schedule();
    };
    const onScroll = () => {
      dirtyRects = true;
      schedule();
    };
    // Near the top or bottom edge the page scrolls, so a deck can travel the whole list.
    const auto = setInterval(() => {
      const edge = 72, h = innerHeight;
      const v = lastY < edge ? -Math.ceil((edge - lastY) / 4) : lastY > h - edge ? Math.ceil((lastY - (h - edge)) / 4) : 0;
      if (v) {
        scrollBy(0, v);
        dirtyRects = true;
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
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", cancel);
      document.body.style.userSelect = "";
      expandTimer.current = null;
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    const end = () => {
      cleanup();
      setDrag(null);
      if (drop && !isNoop(name, drop) && !blocked(name, drop)) place(name, drop.parent, drop.index);
      else if (drop && blocked(name, drop)) {
        toast.error(
          drop.parent
            ? t("decks.list.clashInParentToast", { parent: leafOf(drop.parent), name: leafOf(name) })
            : t("decks.list.clashAtTopLevelToast", { name: leafOf(name) }),
        );
      }
    };
    const cancel = () => {
      cleanup();
      setDrag(null);
    };
    dragCleanup.current = cleanup;
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", cancel);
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

  // Top-level decks have a badge (their icon, or the count rings) unless set to None, so subdecks indent past it.
  const anyIcon = top.some((d) => d.icon !== "none");
  const indentStep = anyIcon ? ROW_INDENT : 18;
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

  return (
    <Page className="flex max-w-[52rem] flex-col min-h-[calc(100dvh-3rem)]">
      <LibraryHeader onImport={reload} onNew={() => setCreating(true)} hasDecks={!!decks?.length} />

      {decks && decks.length === 0 && courses.length === 0 && (
        <EmptyLibraryLaunchpad onImport={pickImport} onNewDeck={() => setCreating(true)} onChanged={reload} />
      )}
      {!decks && <div className="et-shimmer h-56 rounded-[24px]" />}

      {decks && decks.length > 0 && (
        <div className="@container" data-loaded-fade>
          {allDone ? <DonePanel decks={decks} stats={stats} /> : due > 0 ? <SessionCard decks={decks} stats={stats} /> : null}
        </div>
      )}

      {visible.length > 0 && (
        <section className="mt-10" aria-label={t("decks.common.decks")} data-loaded-fade>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="score-kicker font-semibold">{t("decks.common.decks")}</span>
            <span className="text-[13px] text-muted-foreground tabular">
              {t("decks.list.summary", {
                decks: t("decks.common.decksCount", { count: top.length, n: fmtNumber(top.length) }),
                cards: t("decks.common.cardsCount", { count: totalCards, n: fmtNumber(totalCards) }),
              })}
            </span>
          </div>
          <div ref={listRef} className="relative">
            {visible.map((d, idx) => {
              const name = leafOf(d.name);
              const w = work(d);
              const soon = d.displayDepth === 0 && d.deadline && new Date(d.deadline) > new Date();
              const watch = d.mode === "watch";
              const sub = d.displayDepth > 0;
              const prev = idx > 0 ? visible[idx - 1] : null;
              const topGap = !sub && idx > 0;
              const groupBreak = sub && prev && prev.displayDepth > d.displayDepth;
              const lifted = dragged(d.name);
              const target = drag?.drop?.kind === "into" && drag.drop.parent === d.name && !isNoop(drag.name, drag.drop);
              const targetBlocked = target && blocked(drag!.name, drag!.drop!);
              const open = d.hasChildren && !collapsed.has(d.name);
              const study = () => navigate(watch ? `/watch?deck=${enc(d.name)}` : d.home && d.home !== "queue" ? `/home?deck=${enc(d.name)}` : `/study?deck=${enc(d.name)}${w ? "" : "&ahead=1"}`);
              const note = d.kids
                ? t("decks.common.subdecksCount", { count: d.kids, n: fmtNumber(d.kids) })
                : sub && !watch
                  ? t("decks.common.cardsCount", { count: d.cards, n: fmtNumber(d.cards) })
                  : undefined;
              const menu = { name: d.name, archived: false, disabled: deckActions.busy, onArchive: () => deckActions.archive(d.name, true), onDelete: () => deckActions.requestDelete(d.name), extra: menuFor(d) };
              const hasBadge = !sub && d.icon !== "none";
              return (
                <DeckContextMenu key={d.id} {...menu}>
                  <div
                    ref={(el) => { if (el) rows.current.set(d.name, el); else rows.current.delete(d.name); }}
                    data-deck={d.name}
                    className={cn(
                      "lib-row group relative -mx-3 flex cursor-pointer items-center gap-2.5 rounded-[14px] pr-3 select-none",
                      hasBadge ? "min-h-[3.5rem] py-1.5" : sub ? "min-h-[2.5rem] py-1" : "min-h-[2.85rem] py-1.5",
                      topGap && "mt-1.5",
                      groupBreak && "mt-1",
                      !drag && "transition-colors duration-150",
                      lifted && "opacity-35",
                      target && !targetBlocked && "bg-primary/10 ring-[1.5px] ring-primary ring-inset",
                      targetBlocked && "bg-destructive/10 ring-1 ring-destructive/50 ring-inset",
                    )}
                    style={{ paddingLeft: 12 + d.displayDepth * indentStep }}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest("button,[role=menuitem]")) navigate(`/deck?name=${enc(d.name)}`); }}
                  >
                    <button
                      data-grip
                      className={cn(
                        "lib-grip absolute top-1/2 flex h-9 w-[22px] -translate-y-1/2 touch-none items-center justify-center rounded-md hover:!text-foreground",
                        drag?.name === d.name ? "cursor-grabbing text-foreground" : "cursor-grab text-muted-foreground/40",
                        (visible.length < 2 || (drag && drag.name !== d.name)) && "invisible",
                      )}
                      style={{ left: d.displayDepth * indentStep - 20 }}
                      onPointerDown={(e) => startDrag(d.name, e)}
                      onKeyDown={(e) => keyMove(d.name, e)}
                      aria-label={t("decks.list.gripAria", { name })}
                      title={t("decks.list.gripTitle")}
                    >
                      <GripVertical className="size-4" />
                    </button>
                    {anyKids && (
                      <button
                        className={cn("-mr-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors group-hover:text-foreground/80 hover:bg-foreground/[0.08] hover:!text-foreground", !d.hasChildren && "invisible")}
                        onClick={() => toggle(d.name)}
                        aria-label={open ? t("decks.list.collapseAria", { name }) : t("decks.list.expandAria", { name })}
                        aria-expanded={open}
                      >
                        <ChevronRight className={cn("size-4 transition-transform duration-200", open && "rotate-90")} />
                      </button>
                    )}
                    {!sub && <DeckBadge icon={d.icon} d={d} size={40} />}
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <button
                        data-deck-name
                        className={cn(
                          "min-w-0 truncate text-left transition-colors group-hover:text-foreground",
                          !sub
                            ? "text-[15.5px] font-semibold text-foreground"
                            : d.hasChildren
                              ? "text-[14px] font-medium text-foreground/95"
                              : "text-[13.5px] font-normal text-foreground/85",
                        )}
                        onClick={() => navigate(`/deck?name=${enc(d.name)}`)}
                      >
                        {d.displayDepth === 0 ? d.name : name}
                      </button>
                      {soon && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-highlight"><CalendarClock className="size-3.5" />{relative(d.deadline!)}</span>}
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-3.5">
                      {note && <span className="hidden text-[12px] whitespace-nowrap text-muted-foreground/75 tabular sm:inline">{note}</span>}
                      <DeckCounts d={d} className="shrink-0 justify-end" />
                      <button
                        className={cn("lib-play flex size-[34px] shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] active:scale-90 disabled:opacity-40", !w && !(watch && d.cards) && "dim")}
                        disabled={!d.cards}
                        onClick={study}
                        title={!watch && !w && d.cards ? t("decks.list.practiceAheadTitle") : undefined}
                        aria-label={watch ? t("decks.list.watchDeckAria", { name }) : w || !d.cards ? t("decks.list.practiceDeckAria", { name }) : t("decks.list.practiceAheadDeckAria", { name })}
                      >
                        {watch ? <Eye className="size-3.5" /> : w || !d.cards ? <Play className="size-3 translate-x-px fill-current" /> : <FastForward className="size-3.5" />}
                      </button>
                    </div>
                  </div>
                </DeckContextMenu>
              );
            })}
            {drag?.drop && !isNoop(drag.name, drag.drop) && drag.drop.kind === "line" && (
              <div
                aria-hidden
                className={cn("pointer-events-none absolute right-3 z-20 h-0.5 -translate-y-1/2 rounded-full", blocked(drag.name, drag.drop) ? "bg-destructive" : "bg-primary")}
                style={{ top: (drag.drop.y - listTop()) / zoomOf(), left: drag.drop.depth * indentStep + (anyKids ? 24 : 0) }}
              >
                <span className={cn("absolute -top-[3px] -left-1.5 size-2 rounded-full border-2 bg-background", blocked(drag.name, drag.drop) ? "border-destructive" : "border-primary")} />
              </div>
            )}
          </div>
        </section>
      )}
      <CoursesSection courses={courses} onChanged={reload} />
      {decks && (decks.length > 0 || courses.length > 0) && <ArchiveLink count={archived} className="mt-auto pt-10" />}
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

/** Focused, zero-dead-end Deck Launchpad when the user has 0 decks and 0 courses (Spec §6.2). */
const EMPTY_FREE_PICKS: HomeSummary["discovery"]["freeMarketDecks"] = [
  { slug: "countries-of-the-world", title: "Countries of the World", hook: "Interactive map", artKey: "countries", coverUrl: null, installed: false },
  { slug: "periodic-table", title: "Periodic Table", hook: "Symbols and groups", artKey: "periodic", coverUrl: null, installed: false },
  { slug: "morse-code-letters", title: "Morse Code", hook: "Listen and tap", artKey: "morse", coverUrl: null, installed: false },
];

function EmptyLibraryLaunchpad({ onImport, onNewDeck, onChanged }: { onImport(): void; onNewDeck(): void; onChanged(): void }) {
  const { t } = useI18n();
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [tourBusy, setTourBusy] = useState(false);

  const installPick = async (deck: HomeSummary["discovery"]["freeMarketDecks"][number]) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.info(t("home.market.offlineNotice"));
      return;
    }
    setInstallingSlug(deck.slug);
    try {
      const res = await api.marketInstall(deck.slug, "deck");
      announceDataChange();
      onChanged();
      const installedName = res.ids?.[0] ?? deck.title;
      toast.success(t("home.market.installedToast", { title: deck.title }), {
        action: { label: t("home.market.open"), onClick: () => navigate(`/deck?name=${enc(installedName)}`) },
      });
    } catch (e) {
      toast.error(t("home.market.installFailed"), { description: e instanceof Error ? e.message : undefined });
    } finally {
      setInstallingSlug(null);
    }
  };

  const launchShowcase = async () => {
    if (tourBusy) return;
    setTourBusy(true);
    try {
      const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
      await api.importPack(pack);
      announceDataChange();
      onChanged();
      navigate(`/watch?deck=${enc("Etude Showcase")}`);
    } catch (e) {
      toast.error(t("settings.onboarding.showcaseFailed"), { description: e instanceof Error ? e.message.slice(0, 240) : undefined });
    } finally {
      setTourBusy(false);
    }
  };

  return (
    <section className="py-6" aria-labelledby="decks-empty-heading" data-loaded-fade>
      <h2 id="decks-empty-heading" className="text-[24px] leading-[1.2] font-semibold tracking-[-0.025em] text-foreground">
        {t("decks.empty.title")}
      </h2>
      <p className="mt-2 max-w-[36rem] text-[15px] leading-relaxed text-muted-foreground">
        {t("decks.empty.body")}
      </p>

      <div className="mt-7">
        <HomeCoverShelf
          decks={EMPTY_FREE_PICKS}
          installingSlug={installingSlug}
          onSelect={(d) => void installPick(d)}
          columns={3}
        />
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-2.5">
        <Button onClick={() => navigate("/market?kind=deck&filter=free")} className="rounded-full px-5">
          {t("decks.empty.exploreFreeMarket")}
        </Button>
        <Button variant="outline" onClick={onImport} className="gap-2 rounded-full px-4">
          <Upload className="size-4" />
          {t("decks.empty.importAnki")}
        </Button>
        <Button variant="ghost" onClick={onNewDeck} className="gap-1.5 rounded-full px-4">
          <Plus className="size-4" />
          {t("decks.empty.newBlankDeck")}
        </Button>
      </div>

      <div className="mt-4">
        <button
          type="button"
          disabled={tourBusy}
          onClick={() => void launchShowcase()}
          className="text-[13.5px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {t("decks.empty.tryShowcase")}
        </button>
      </div>
    </section>
  );
}

/** Date, title, and the page's actions: search the decks, import, new deck. */
function LibraryHeader({ onImport, onNew, hasDecks }: { onImport(): void; onNew(): void; hasDecks: boolean }) {
  const { t } = useI18n();
  const pick = useImportPicker(onImport);
  return (
    <header className="mb-7 flex flex-wrap items-end gap-x-4 gap-y-3">
      {/* Keeps its width: on a narrow window the buttons go under the title instead of squeezing it. */}
      <div className="min-w-[11rem] flex-1">
        <div className="score-kicker font-semibold whitespace-nowrap">{todayKicker()}</div>
        <h1 className="lib-title mt-1.5 text-[2rem] leading-[1.1] font-semibold">{t("decks.common.library")}</h1>
      </div>
      <div className="flex items-center gap-2">
        {hasDecks && (
          <button className="flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" onClick={() => openDeckFinder()} aria-label={t("decks.finder.findDeckAria")} title={t("decks.list.findDeckTitle", { shortcut: FINDER_KEY })}>
            <Search className="size-[18px]" />
          </button>
        )}
        <button onClick={pick} className="lib-raised inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold"><Upload className="size-4" />{t("decks.common.import")}</button>
        <button onClick={onNew} className="lib-raised inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold"><Plus className="size-4" />{t("decks.common.newDeck")}</button>
      </div>
    </header>
  );
}
