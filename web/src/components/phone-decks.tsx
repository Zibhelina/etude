// The Library on a phone. One level at a time instead of an indented tree: the top level here, a deck's
// subdecks on its own page. Today's session leads; every row is one tap to open and a press-and-hold
// for everything else. Edit shows the handles to reorder and each deck's ⋯ menu.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ArrowUpLeft, ArrowUpToLine, BarChart3, Check, ChevronDown, ChevronRight, Eye, FastForward, FolderInput, FolderPlus, GripVertical, Pencil, Play, Plus, Smile, Trash2, Upload } from "lucide-react";
import { api, relative, type DeckNode } from "@/lib/api";
import { toast } from "sonner";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { useLongPress } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { clearOpenedFromMore, clearPhoneReturnTarget, markOpenedFromHub, setPhoneNavDir } from "@/lib/phone-nav";
import type { HomeSummary } from "@/lib/home";
import { HomeCoverShelf } from "@/components/phone-home-primitives";
import { announceDataChange } from "@/lib/agent-events";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { PhoneSearch, PhoneListSkeleton, PhoneLoadError } from "@/components/phone-decks-sheets";
import { ActionSheet, Mark, PhoneAskButton, PhoneIconButton, PhoneTitle, type SheetAction } from "@/components/phone-shell";
import { NewDeckDialog, useDeckComposer, useImportPicker, useLibrary } from "@/pages/deck-helpers";
import { DeckMenu, type DeckMenuEntry, useDeckActions } from "@/components/deck-actions";
import { ArchivePage } from "@/pages/archive";
import { ChangeIconDialog, DeckBadge } from "@/components/deck-icon";
import { DonePanel, SessionCard, StreakCelebration, useMilestone } from "@/components/library-session";
import { CoursesSection } from "@/components/library-courses";
import { useDeckWindow, WindowedDeck } from "@/pages/decks-window";
import { editorialSkinUrl, resolveDeckCover } from "@/lib/deck-skins";
import { useEtudeSrc } from "@/lib/local-url";
import { studyRemainingCounts } from "@/lib/study-counts";
import "@/pages/phone-decks-rework.css";

const PHONE_DECKS_TABS = [
  { id: "decks", to: "/", labelKey: "shell.nav.library" },
  { id: "browse", to: "/browse", labelKey: "shell.nav.browse" },
  { id: "stats", to: "/stats", labelKey: "shell.nav.stats" },
] as const;

export function PhoneDecksTabs({
  active,
  inset,
  className,
}: {
  active: "decks" | "browse" | "stats";
  inset?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("decks.common.decks")}
      data-flashcards-subpages
      data-flashcards-subnav
      className={cn("pdr-strip", inset && "is-inset", className)}
    >
      {PHONE_DECKS_TABS.map(({ id, to, labelKey }) => {
        const isCurrent = active === id;
        return (
          <button
            key={id}
            type="button"
            className="pdr-strip-btn"
            data-flashcards-subpage={to}
            data-active={isCurrent ? "true" : undefined}
            aria-current={isCurrent ? "page" : undefined}
            onClick={() => {
              clearOpenedFromMore();
              clearPhoneReturnTarget();
              if (!isCurrent) {
                haptic("selection");
                navigate(to);
              }
            }}
          >
            {t(labelKey)}
          </button>
        );
      })}
    </nav>
  );
}

const enc = encodeURIComponent;
const work = (d: DeckNode) => studyRemainingCounts(d).total;

export function practiceUrl(d: DeckNode) {
  if (d.mode === "watch") return `/watch?deck=${enc(d.name)}`;
  if (d.home && d.home !== "queue") return `/home?deck=${enc(d.name)}`;
  return `/study?deck=${enc(d.name)}${work(d) ? "" : "&ahead=1"}`;
}

const PHONE_EMPTY_FREE_PICKS: HomeSummary["discovery"]["freeMarketDecks"] = [
  { slug: "countries-of-the-world", title: "Countries of the World", hook: "Interactive map", artKey: "countries", coverUrl: null, installed: false },
  { slug: "periodic-table", title: "Periodic Table", hook: "Symbols and groups", artKey: "periodic", coverUrl: null, installed: false },
  { slug: "morse-code-letters", title: "Morse Code", hook: "Listen and tap", artKey: "morse", coverUrl: null, installed: false },
];

export function PhoneDecks({ archiveOpen }: { archiveOpen: boolean }) {
  const { t, fmtNumber: fn } = useI18n();
  const { decks, courses, stats, error, reload, afterSave } = useLibrary({ inlineError: true });
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [tourBusy, setTourBusy] = useState(false);
  const pickFile = useImportPicker(reload);
  const { composer, start } = useDeckComposer(afterSave);

  useEffect(() => {
    clearOpenedFromMore();
    clearPhoneReturnTarget();
  }, []);

  const installFreePick = async (deck: HomeSummary["discovery"]["freeMarketDecks"][number]) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.info(t("home.market.offlineNotice"));
      return;
    }
    haptic("medium");
    setInstallingSlug(deck.slug);
    try {
      const res = await api.marketInstall(deck.slug, "deck");
      announceDataChange();
      reload();
      const installedName = res.ids?.[0] ?? deck.title;
      haptic("success");
      toast.success(t("home.market.installedToast", { title: deck.title }), {
        action: {
          label: t("home.market.open"),
          onClick: () => {
            setPhoneNavDir("push");
            navigate(`/deck?name=${enc(installedName)}`);
          },
        },
      });
    } catch (e) {
      haptic("error");
      toast.error(t("home.market.installFailed"), { description: e instanceof Error ? e.message : undefined });
    } finally {
      setInstallingSlug(null);
    }
  };

  const launchShowcase = async () => {
    if (tourBusy) return;
    haptic("medium");
    setTourBusy(true);
    try {
      const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
      await api.importPack(pack);
      announceDataChange();
      reload();
      markOpenedFromHub("/");
      setPhoneNavDir("push");
      navigate(`/watch?deck=${enc("Etude Showcase")}`);
    } catch (e) {
      toast.error(t("settings.onboarding.showcaseFailed"), { description: e instanceof Error ? e.message.slice(0, 240) : undefined });
    } finally {
      setTourBusy(false);
    }
  };

  const all = decks ?? [];
  const names = new Set(all.map((d) => d.name));
  const subCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of decks ?? []) counts.set(parentOf(d.name), (counts.get(parentOf(d.name)) ?? 0) + 1);
    return counts;
  }, [decks]);
  const top = all.filter((d) => !names.has(parentOf(d.name)));
  const due = top.filter((d) => d.mode !== "watch").reduce((a, d) => a + work(d), 0);
  const cards = top.reduce((a, d) => a + d.cards, 0);
  const allDone = !!decks && decks.length > 0 && due === 0 && cards > 0;
  const milestone = useMilestone(stats, allDone);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? all.filter((d) => words.every((w) => d.name.toLowerCase().includes(w))) : null;

  return (
    <div className="flex min-h-dvh flex-col pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <PhoneTitle
        title={t("decks.common.decks")}
        className="lib-phone-title pb-2"
        actions={
          <>
            {all.length > 0 && (
              <PhoneIconButton label={t("decks.phone.addAria")} onClick={() => setAdding(true)}>
                <Plus strokeWidth={1.9} />
              </PhoneIconButton>
            )}
            <PhoneAskButton />
          </>
        }
      />
      <PhoneDecksTabs active="decks" inset />
      {composer}

      {top.length > 0 && (
        <div className="px-5 pt-2 pb-4">
          <PhoneSearch value={query} onChange={setQuery} label={t("shell.context.findDeck")} clearLabel={t("editor.common.clearSearch")} />
        </div>
      )}
      {hits && (hits.length ? (
        <div className="px-5" role="list" aria-label={t("decks.common.decks")}>
          {hits.map((d, i) => (
            <div key={d.name} role="listitem">
              <DeckRow d={d} decks={all} near subs={subCounts.get(d.name) ?? 0} first={i === 0} crumb onHold={() => {}} />
            </div>
          ))}
        </div>
      ) : (
        <p role="status" className="px-5 pt-10 text-center text-[14px] text-muted-foreground">{t("decks.detail.noMatchesTitle")}</p>
      ))}

      {!hits && decks && top.length > 0 && (
        <div className="@container mx-5">{allDone ? <DonePanel decks={all} stats={stats} phone /> : due > 0 ? <SessionCard decks={all} stats={stats} phone /> : null}</div>
      )}

      {decks && decks.length === 0 && courses.length === 0 && (
        <section className="pt-2 pb-4" aria-labelledby="phone-decks-empty-heading" data-phone-decks-empty>
          <div className="px-5">
            <h2 id="phone-decks-empty-heading" className="text-[23px] leading-[1.18] font-semibold tracking-[-0.025em] text-foreground">
              {t("decks.empty.title")}
            </h2>
            <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">
              {t("decks.empty.body")}
            </p>
          </div>

          <div className="mt-5">
            <HomeCoverShelf
              decks={PHONE_EMPTY_FREE_PICKS}
              installingSlug={installingSlug}
              onSelect={(d) => void installFreePick(d)}
              mobile
            />
          </div>

          <div className="mt-6 flex flex-col gap-2.5 px-5">
            <button
              type="button"
              onClick={() => {
                haptic("light");
                start();
              }}
              className="lib-primary h-12 rounded-[var(--et-r-md)] text-[15.5px] font-semibold"
            >
              {t("deckEntry.make")}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic("light");
                markOpenedFromHub("/");
                setPhoneNavDir("push");
                navigate("/market?kind=deck&filter=free");
              }}
              className="pdr-btn min-h-12"
            >
              {t("decks.empty.exploreFreeMarket")}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic("light");
                pickFile();
              }}
              className="pdr-btn min-h-12"
            >
              <Upload className="size-4" />
              {t("decks.empty.importAnki")}
            </button>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => {
                  haptic("light");
                  setCreating(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-[14px] font-medium text-foreground/85 active:opacity-70"
              >
                <Plus className="size-4" />
                {t("decks.empty.newBlankDeck")}
              </button>
              <button
                type="button"
                disabled={tourBusy}
                onClick={() => void launchShowcase()}
                className="inline-flex min-h-[44px] items-center px-2 text-[14px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
              >
                {t("decks.empty.tryShowcase")}
              </button>
            </div>
          </div>
        </section>
      )}

      {!decks && error && (
        <div className="px-5"><PhoneLoadError title={t("decks.phone.loadErrorTitle")} message={error} onRetry={() => void reload()} /></div>
      )}
      {!decks && !error && (
        <div className="pdr-loading m-reveal px-5 pt-3">
          <div aria-hidden className="flex items-center justify-between gap-6 pb-7">
            <div className="flex flex-1 flex-col gap-2.5">
              <span className="m-shimmer h-8 w-32 rounded-[var(--et-r-micro)]" />
              <span className="m-shimmer h-3.5 w-44 rounded-[var(--et-r-micro)]" />
            </div>
            <span className="m-shimmer h-[42px] w-28 rounded-[var(--et-r-md)]" />
          </div>
          <PhoneListSkeleton rows={6} thumb label={t("decks.common.loading")} />
        </div>
      )}

      {!hits && top.length > 0 && (
        <DeckList
          decks={all}
          parent=""
          label={t("decks.common.decks")}
          aside={t("decks.phone.decksAside", {
            decks: t("decks.common.decksCount", { count: top.length, n: fn(top.length) }),
            cards: t("decks.common.cardsCount", { count: cards, n: fn(cards) }),
          })}
          onChanged={reload}
        />
      )}
      {!hits && <CoursesSection courses={courses} phone onChanged={reload} />}
      {!hits && decks && (
        <ArchivePage initiallyOpen={archiveOpen} decks={decks} onChanged={reload} hideIfEmpty className="mx-5 mt-3 pt-4" />
      )}

      <ActionSheet
        open={adding}
        onClose={() => setAdding(false)}
        title={t("decks.phone.addSheetTitle")}
        groups={[[
          { label: t("decks.common.newDeck"), icon: FolderPlus, onClick: () => setTimeout(() => setCreating(true), 40) },
          { label: t("decks.common.importFile"), icon: Upload, hint: ".json · .html · .apkg", onClick: pickFile },
        ]]}
      />
      <NewDeckDialog open={creating} onOpenChange={setCreating} onDone={reload} />
      {milestone.show && stats && <StreakCelebration stats={stats} onClose={milestone.close} />}
    </div>
  );
}

// Count midpoints strictly above the dragged center, excluding the original slot.
function dropIndex(mids: number[], from: number, dy: number) {
  const y = mids[from] + dy;
  let lo = 0, hi = mids.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (mids[mid] < y) lo = mid + 1;
    else hi = mid;
  }
  return lo > from ? lo - 1 : lo;
}

/**
 * The children of `parent`, one level. Rows open the deck; hold for the actions sheet. Edit shows a
 * handle to drag them into a new order and each deck's ⋯ menu.
 * Used here for the top level and by the deck page for subdecks.
 */
export function DeckList({ decks, parent, label, aside, onChanged }: { decks: DeckNode[]; parent: string; label?: string; aside?: string; onChanged(): void }) {
  const { t, fmtNumber: fn } = useI18n();
  const [sheet, setSheet] = useState<DeckNode | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [iconFor, setIconFor] = useState<DeckNode | null>(null);
  const [editing, setEditing] = useState(false);
  const [lifted, setLifted] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(readExpanded);
  const toggle = (name: string) => {
    const next = new Set(expanded);
    next.has(name) ? next.delete(name) : next.add(name);
    setExpanded(next);
    try { localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const rows = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ decks: DeckNode[]; cleanup(): void } | null>(null);
  const deckActions = useDeckActions(onChanged);
  const { kids, subCounts } = useMemo(() => {
    const names = new Set(decks.map((d) => d.name));
    const subCounts = new Map<string, number>();
    const kids = decks.filter((d) => {
      const owner = parentOf(d.name);
      subCounts.set(owner, (subCounts.get(owner) ?? 0) + 1);
      return parent ? owner === parent : !names.has(owner);
    });
    return { kids, subCounts };
  }, [decks, parent]);
  const observe = useDeckWindow(kids.length);
  useEffect(() => { if (!kids.length) setEditing(false); }, [kids.length]);
  useLayoutEffect(() => () => drag.current?.cleanup(), [parent, editing]);
  useLayoutEffect(() => {
    const active = drag.current;
    if (!active) return;
    // Counts can refresh mid-drag. Only a structural change invalidates the captured order.
    if (decks.length !== active.decks.length || decks.some((deck, i) => {
      const before = active.decks[i];
      return deck.id !== before.id || deck.name !== before.name || deck.depth !== before.depth || deck.archived !== before.archived;
    })) active.cleanup();
  }, [decks]);
  if (!kids.length) return null;
  const place = (name: string, to: string, index: number | undefined) => moveDeck(decks, name, to, index, () => onChanged());

  const extra = (d: DeckNode): DeckMenuEntry[] => [
    { icon: <Pencil />, label: t("decks.common.rename"), onSelect: () => navigate(`/deck?name=${enc(d.name)}&rename=1`) },
    { icon: <Smile />, label: t("decks.common.changeIconEllipsis"), onSelect: () => setIconFor(d) },
    { icon: <FolderInput />, label: t("decks.common.moveTo"), onSelect: () => setMoving(d.name) },
  ];
  const actions = (d: DeckNode): SheetAction[][] => {
    const sibs = childrenOf(decks, parentOf(d.name));
    const i = sibs.indexOf(d.name);
    const w = work(d);
    const watch = d.mode === "watch";
    const first: SheetAction[] = !d.cards || d.archived ? [] : watch
      ? [{ label: t("decks.phone.watchTour"), icon: Eye, onClick: () => navigate(practiceUrl(d)), disabled: !d.cards }]
      : [
          w ? { label: t("decks.common.practice"), icon: Play, hint: fn(w), onClick: () => navigate(practiceUrl(d)) } : null,
          { label: t("decks.common.practiceAhead"), icon: FastForward, onClick: () => navigate(`/study?deck=${enc(d.name)}&ahead=1`), disabled: !d.cards },
        ].filter(Boolean) as SheetAction[];
    const gp = parentOf(parentOf(d.name));
    return [
      ...(first.length ? [first] : []),
      [
        { label: t("decks.common.rename"), icon: Pencil, onClick: () => navigate(`/deck?name=${enc(d.name)}&rename=1`) },
        { label: t("decks.common.changeIcon"), icon: Smile, onClick: () => setIconFor(d) },
        { label: t("decks.common.stats"), icon: BarChart3, onClick: () => navigate(`/stats?deck=${enc(d.name)}`) },
        { label: t("decks.common.moveTo"), icon: FolderInput, onClick: () => setMoving(d.name) },
        ...(i > 0 ? [{ label: t("decks.phone.moveUp"), icon: ArrowUp, onClick: () => place(d.name, parentOf(d.name), i - 1) }] : []),
        ...(i < sibs.length - 1 ? [{ label: t("decks.phone.moveDown"), icon: ArrowDown, onClick: () => place(d.name, parentOf(d.name), i + 1) }] : []),
        ...(d.depth > 1 && !clashes(decks, d.name, gp) ? [{ label: t("decks.phone.outOneLevel"), icon: ArrowUpLeft, onClick: () => place(d.name, gp, childrenOf(decks, gp).indexOf(parentOf(d.name)) + 1) }] : []),
        ...(d.depth > 0 && !clashes(decks, d.name, "") ? [{ label: t("decks.common.makeOwnDeck"), icon: ArrowUpToLine, onClick: () => place(d.name, "", childrenOf(decks, "").indexOf(d.name.split("::")[0]) + 1) }] : []),
      ],
      [
        d.archived
          ? { label: t("decks.common.restore"), icon: ArchiveRestore, onClick: () => { void deckActions.archive(d.name, false); }, disabled: deckActions.busy }
          : { label: t("decks.common.archiveAction"), icon: Archive, onClick: () => { void deckActions.archive(d.name, true); }, disabled: deckActions.busy },
        { label: t("decks.common.deleteEllipsis"), icon: Trash2, tone: "danger", onClick: () => { void deckActions.requestDelete(d.name); }, disabled: deckActions.busy },
      ],
    ];
  };

  // Edit: drag a row by its handle; the others make room, and letting go puts it there (with Undo).
  const startDrag = (from: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (drag.current) return;
    const { currentTarget: grip, pointerId, clientY: startY } = e;
    grip.setPointerCapture(pointerId);
    const name = kids[from].name;
    const elements = kids.map(d => rows.current.get(d.name)!);
    const list = elements[from].parentElement!;
    const bounds = list.getBoundingClientRect();
    const resized = (rect: DOMRect) => rect.width !== bounds.width || rect.height !== bounds.height;
    const rects = elements.map(el => el.getBoundingClientRect());
    const height = rects[from].height;
    const mids = rects.map(r => r.top + r.height / 2);
    // Track the list itself so scrolling any ancestor keeps the row under the pointer.
    let scrollDelta = 0;
    let scrolled = false;
    let clientY = startY;
    let frame: number | null = null;
    let to = from;

    // Only the lifted row and siblings crossed since the last frame need new transforms.
    const paint = (dy: number, next: number) => {
      elements[from].style.transform = dy ? `translateY(${dy}px)` : "";
      if (next === to) return;
      for (let i = Math.min(to, next); i <= Math.max(to, next); i++) {
        if (i === from) continue;
        const shift = i > from && i <= next ? -height : i < from && i >= next ? height : 0;
        elements[i].style.transform = shift ? `translateY(${shift}px)` : "";
      }
      to = next;
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        if (scrolled) scrollDelta = bounds.top - list.getBoundingClientRect().top;
        scrolled = false;
        const dy = clientY - startY + scrollDelta;
        paint(dy, dropIndex(mids, from, dy));
      });
    };
    const onScroll = () => {
      scrolled = true;
      schedule();
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      clientY = ev.clientY;
      schedule();
    };
    const cleanup = () => {
      observer?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", cancel);
      grip.removeEventListener("lostpointercapture", cancel);
      if (grip.hasPointerCapture?.(pointerId)) grip.releasePointerCapture(pointerId);
      paint(0, from);
      drag.current = null;
      setLifted(null);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const rect = list.getBoundingClientRect();
      if (resized(rect)) return cleanup();
      const target = dropIndex(mids, from, ev.clientY - startY + bounds.top - rect.top);
      cleanup();
      if (target !== from) place(name, parent, target);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) cleanup();
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (resized(list.getBoundingClientRect())) cleanup();
    });
    observer?.observe(list);
    drag.current = { decks, cleanup };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", cancel);
    grip.addEventListener("lostpointercapture", cancel);
    setLifted(name);
  };
  const anyIcon = kids.some((d) => d.icon && d.icon !== "none");

  return (
    <section className="mt-4">
      {(label || aside) && (
        <div className="flex items-center justify-between gap-3 px-5 pb-1.5">
          <span className="text-[14px] font-medium text-muted-foreground tabular">{aside ?? label}</span>
          <button
            type="button"
            onClick={() => {
              haptic("selection");
              setEditing(!editing);
            }}
            className="-my-2 flex min-h-[44px] items-center px-1 text-[14px] font-semibold text-foreground"
            aria-pressed={editing}
          >
            {editing ? t("decks.common.done") : t("decks.common.edit")}
          </button>
        </div>
      )}
      <div className={cn("mx-5", editing && "lib-coarse")}>
        {kids.map((d, i) => (
          <WindowedDeck key={d.id} index={i} name={d.name} rows={rows} observe={observe}>{(near, ref) => (
          <div
            ref={ref}
            className={cn("relative", lifted === d.name ? "z-10" : lifted && "transition-transform duration-150")}
          >
            <DeckRow
              d={d}
              decks={decks}
              near={near}
              subs={subCounts.get(d.name) ?? 0}
              first={i === 0}
              iconGap={anyIcon}
              lifted={lifted === d.name}
              editing={editing}
              expanded={expanded.has(d.name)}
              onToggle={editing || !subCounts.get(d.name) ? undefined : () => toggle(d.name)}
              onHold={() => { swallowNextClick(); setSheet(d); }}
              grip={editing && kids.length > 1 ? (
                <button
                  className="flex h-12 w-9 shrink-0 touch-none items-center justify-center text-muted-foreground"
                  onPointerDown={(e) => startDrag(i, e)}
                  aria-label={t("decks.phone.gripAria", { name: leafOf(d.name) })}
                >
                  <GripVertical className="size-5" />
                </button>
              ) : null}
              menu={editing ? <DeckMenu name={d.name} archived={d.archived} disabled={deckActions.busy} onArchive={() => deckActions.archive(d.name, !d.archived)} onDelete={() => deckActions.requestDelete(d.name)} extra={extra(d)} /> : null}
            />
            {!editing && near && expanded.has(d.name) && <SubdeckRows decks={decks} parent={d.name} />}
          </div>
          )}</WindowedDeck>
        ))}
      </div>
      <ActionSheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        title={sheet ? leafOf(sheet.name) : ""}
        description={sheet ? summary(sheet) : ""}
        groups={sheet ? actions(sheet) : []}
      />
      <MoveDeckDialog deck={moving} decks={decks} onOpenChange={(o) => !o && setMoving(null)} onMoved={() => onChanged()} />
      <ChangeIconDialog deck={iconFor?.name ?? null} icon={iconFor?.icon ?? null} counts={iconFor} open={!!iconFor} onOpenChange={(o) => !o && setIconFor(null)} onSaved={() => onChanged()} />
      {deckActions.deleteDialog}
    </section>
  );
}

const EXPANDED_KEY = "etude.phone.expandedDecks";
function readExpanded(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** The decks directly inside an opened row. Deeper levels stay on the deck's own page. */
function SubdeckRows({ decks, parent }: { decks: DeckNode[]; parent: string }) {
  return (
    <div className="pdr-subrows">
      {decks.filter((d) => parentOf(d.name) === parent).map((d) => (
        <button
          key={d.id}
          type="button"
          className="pdr-row-hl"
          aria-label={tr("decks.phone.rowAria", { name: leafOf(d.name), summary: summary(d) })}
          onClick={() => {
            haptic("light");
            setPhoneNavDir("push");
            navigate(`/deck?name=${enc(d.name)}`);
          }}
        >
          <span className="min-w-0 flex-1 truncate">{leafOf(d.name)}</span>
          <RowMarks d={d} />
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/65" aria-hidden />
        </button>
      ))}
    </div>
  );
}

function RowMarks({ d }: { d: DeckNode }) {
  const rem = studyRemainingCounts(d);
  return (
    <span className="pdr-row-marks">
      {rem.new > 0 && <span className="text-new"><Mark kind="new" /><b>{fmtNumber(rem.new)}</b></span>}
      {rem.learning > 0 && <span className="text-learn"><Mark kind="learn" /><b>{fmtNumber(rem.learning)}</b></span>}
      {rem.review > 0 && <span className="text-review"><Mark kind="due" /><b>{fmtNumber(rem.review)}</b></span>}
    </span>
  );
}

/** The finger that held a row lifts over the sheet that just opened; that lift isn't a tap on it. */
function swallowNextClick() {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 700);
}

function summary(d: DeckNode) {
  if (d.mode === "watch") return tr("decks.phone.summaryTour", { count: d.cards, n: fmtNumber(d.cards) });
  const w = work(d);
  if (w) return tr("decks.phone.summaryToPractice", { count: d.cards, n: fmtNumber(d.cards), due: fmtNumber(w) });
  if (d.nextDue) return tr("decks.phone.summaryNextDue", { count: d.cards, n: fmtNumber(d.cards), when: relative(d.nextDue) });
  return tr("decks.common.cardsCount", { count: d.cards, n: fmtNumber(d.cards) });
}

const deckNames = new WeakMap<readonly DeckNode[], Map<string, DeckNode>>();
/** A deck and the decks above it: all that its cover can come from. */
function lineage(name: string, decks: readonly DeckNode[]): DeckNode[] {
  let named = deckNames.get(decks);
  if (!named) deckNames.set(decks, named = new Map(decks.map((d) => [d.name, d])));
  const parts = name.trim().split("::");
  return parts.flatMap((_, i) => named.get(parts.slice(0, i + 1).join("::")) ?? []);
}

function DeckCoverThumb({ d, decks, near }: { d: DeckNode; decks?: readonly DeckNode[]; near: boolean }) {
  const resolvedRaw = resolveDeckCover(d.name, decks && lineage(d.name, decks));
  const resolvedSrc = useEtudeSrc(near ? resolvedRaw : undefined);
  const fallback = editorialSkinUrl(d.name);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  useEffect(() => {
    setFailedSrc(null);
  }, [resolvedRaw]);
  const src = resolvedSrc && failedSrc !== resolvedSrc ? resolvedSrc : fallback;
  if (!near) return <span className="pdr-deck-thumb-ph" aria-hidden="true" />;
  if (!src) return <DeckBadge icon={d.icon} d={d} size={48} />;
  return (
    <span className="pdr-deck-thumb" aria-hidden="true">
      <img
        src={src}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => {
          if (resolvedSrc && src === resolvedSrc && fallback) setFailedSrc(resolvedSrc);
        }}
      />
    </span>
  );
}

function DeckRow({ d, decks, subs, near, expanded, onToggle, onHold, menu, grip, first, iconGap, lifted, editing, crumb }: {
  d: DeckNode;
  decks?: readonly DeckNode[];
  near: boolean;
  subs: number;
  expanded?: boolean;
  /** Shows or hides the subdecks under the row. */
  onToggle?(): void;
  onHold(): void;
  menu?: React.ReactNode;
  grip?: React.ReactNode;
  first?: boolean;
  iconGap?: boolean;
  lifted?: boolean;
  editing?: boolean;
  /** Search results: show the deck it sits in. */
  crumb?: boolean;
}) {
  const { t, fmtNumber: fn } = useI18n();
  const { handlers, held } = useLongPress(onHold);
  const rem = studyRemainingCounts(d);
  const w = rem.total;
  const watch = d.mode === "watch";
  const soon = d.deadline && new Date(d.deadline) > new Date();
  const icon = d.depth === 0 || crumb;
  const metaText = [
    subs ? t("decks.common.subdecksCount", { count: subs, n: fn(subs) }) : null,
    t("decks.common.cardsCount", { count: d.cards, n: fn(d.cards) }),
  ].filter(Boolean).join(" · ");
  void iconGap;
  return (
    <div
      className={cn("relative flex min-h-[4.5rem] items-center gap-2.5 select-none transition-colors [-webkit-touch-callout:none]", !lifted && "pdr-row-hl", lifted && "-mx-3 rounded-xl bg-card px-3 shadow-lg ring-1 ring-border")}
      {...(editing ? {} : handlers)}
    >
      {!first && !lifted && <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-[var(--phone-rule,var(--et-hairline))]" />}
      {grip}
      <button
        className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-3 text-left"
        onClick={() => {
          if (!held() && !editing) {
            haptic("light");
            setPhoneNavDir("push");
            navigate(`/deck?name=${enc(d.name)}`);
          }
        }}
        aria-label={t("decks.phone.rowAria", { name: leafOf(d.name), summary: summary(d) })}
      >
        {icon && <DeckCoverThumb d={d} decks={decks} near={near} />}
        <span className="min-w-0 flex-1">
          {crumb && parentOf(d.name) && <span className="block truncate text-[12.5px] text-muted-foreground">{parentOf(d.name).split("::").join(" › ")}</span>}
          <span className={cn("block truncate text-[15.5px] leading-snug text-foreground", d.depth === 0 ? "font-semibold" : "font-medium")}>{leafOf(d.name)}</span>
          <span className="mt-1 flex items-center gap-2 text-[13px] text-muted-foreground tabular">
            <span className="min-w-0 truncate">{metaText}</span>
            {soon && <span className="shrink-0 text-[12.5px] text-foreground/80">{relative(d.deadline!)}</span>}
          </span>
        </span>
      </button>
      {menu ? (
        <div className="shrink-0" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>{menu}</div>
      ) : d.cards > 0 && !d.archived ? (
        <button
          onClick={() => {
            if (!held()) {
              haptic("medium");
              navigate(practiceUrl(d));
            }
          }}
          aria-label={watch ? t("decks.list.watchDeckAria", { name: leafOf(d.name) }) : w ? t("decks.list.practiceDeckAria", { name: leafOf(d.name) }) : t("decks.list.practiceAheadDeckAria", { name: leafOf(d.name) })}
          className={cn("lib-play pdr-deck-row-play flex shrink-0 items-center justify-end gap-1.5 transition-opacity", !w && !watch && "dim")}
        >
          {near && (
            <>
              {watch ? (
                <Eye className="size-4 text-muted-foreground" />
              ) : w > 0 ? (
                <RowMarks d={d} />
              ) : (
                <Check className="size-4 text-muted-foreground" />
              )}
              {!onToggle && <ChevronRight className="size-4 text-muted-foreground/65" />}
            </>
          )}
        </button>
      ) : onToggle ? null : (
        <span className="flex h-11 w-6 shrink-0 items-center justify-end"><ChevronRight className="size-4 text-muted-foreground/65" /></span>
      )}
      {onToggle && (
        <button
          type="button"
          className="-mr-2.5 grid h-11 w-9 shrink-0 place-items-center text-muted-foreground"
          aria-expanded={expanded}
          aria-label={`${leafOf(d.name)}, ${t("decks.common.subdecksCount", { count: subs, n: fn(subs) })}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            haptic("selection");
            onToggle();
          }}
        >
          <ChevronDown className={cn("size-4 motion-safe:transition-transform motion-safe:duration-200", expanded && "rotate-180")} />
        </button>
      )}
    </div>
  );
}
