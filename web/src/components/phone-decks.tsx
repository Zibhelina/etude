// The Library on a phone. One level at a time instead of an indented tree: the top level here, a deck's
// subdecks on its own page. Today's session leads; every row is one tap to open and a press-and-hold
// for everything else. Edit shows the handles to reorder and each deck's ⋯ menu.
import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ArrowUpLeft, ArrowUpToLine, BarChart3, ChevronRight, Eye, FastForward, FolderInput, FolderPlus, GripVertical, Pencil, Play, Plus, Search, Smile, Trash2, Upload, X } from "lucide-react";
import { relative, type DeckNode } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { useLongPress } from "@/lib/phone";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { ActionSheet, PhoneIconButton, PhoneTitle, type SheetAction } from "@/components/phone-shell";
import { DeckCounts, NewDeckDialog, todayKicker, useImportPicker, useLibrary } from "@/pages/deck-helpers";
import { DeckMenu, type DeckMenuEntry, useDeckActions } from "@/components/deck-actions";
import { ArchiveLink, useArchiveCount } from "@/components/archive-link";
import { ChangeIconDialog, DeckBadge } from "@/components/deck-icon";
import { DonePanel, SessionCard, StreakCelebration, useMilestone } from "@/components/library-session";
import { CoursesSection } from "@/components/library-courses";

const enc = encodeURIComponent;
const work = (d: DeckNode) => d.new + d.learning + d.review;

export function practiceUrl(d: DeckNode) {
  if (d.mode === "watch") return `/watch?deck=${enc(d.name)}`;
  if (d.home && d.home !== "queue") return `/home?deck=${enc(d.name)}`;
  return `/study?deck=${enc(d.name)}${work(d) ? "" : "&ahead=1"}`;
}

export function PhoneDecks() {
  const { t, fmtNumber: fn } = useI18n();
  const { decks, courses, stats, reload } = useLibrary();
  const archivedCount = useArchiveCount();
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  const pickFile = useImportPicker(reload);

  const all = decks ?? [];
  const names = new Set(all.map((d) => d.name));
  const top = all.filter((d) => !names.has(parentOf(d.name)));
  const due = top.filter((d) => d.mode !== "watch").reduce((a, d) => a + work(d), 0);
  const cards = top.reduce((a, d) => a + d.cards, 0);
  const allDone = !!decks && decks.length > 0 && due === 0 && cards > 0;
  const milestone = useMilestone(stats, allDone);

  return (
    <div className="flex min-h-[calc(100dvh-var(--tabbar-h,0px)-2.5rem)] flex-col pb-4">
      <PhoneTitle
        kicker={todayKicker()}
        title={t("decks.common.library")}
        className="lib-phone-title pb-4"
        actions={
          <>
            {all.length > 0 && <PhoneIconButton label={t("decks.phone.browseCardsAria")} onClick={() => navigate("/browse")}><Search /></PhoneIconButton>}
            <PhoneIconButton label={t("decks.phone.addAria")} onClick={() => setAdding(true)}><Plus /></PhoneIconButton>
          </>
        }
      />

      {decks && top.length > 0 && (
        <div className="@container mx-5">{allDone ? <DonePanel decks={all} stats={stats} phone /> : due > 0 ? <SessionCard decks={all} stats={stats} phone /> : null}</div>
      )}

      {decks && decks.length === 0 && courses.length === 0 && (
        <div className="mx-5 mt-4 rounded-3xl border border-dashed px-6 py-12 text-center">
          <div className="lib-title text-2xl font-semibold">{t("decks.phone.emptyTitle")}</div>
          <p className="mx-auto mt-2 max-w-64 text-[14px] text-muted-foreground">{t("decks.phone.emptyBody")}</p>
          <div className="mt-6 flex flex-col gap-2">
            <button onClick={() => setCreating(true)} className="lib-primary h-12 rounded-xl text-[15px] font-semibold">{t("decks.common.newDeck")}</button>
            <button onClick={pickFile} className="h-12 rounded-xl border bg-card text-[15px]">{t("decks.common.importFile")}</button>
          </div>
        </div>
      )}

      {!decks && <div className="mx-5 mt-2 h-44 animate-pulse rounded-2xl bg-muted/50" />}

      {top.length > 0 && (
        <DeckList
          decks={all}
          parent=""
          label={t("decks.common.decks")}
          aside={t("decks.phone.decksAside", {
            decks: fn(top.length),
            cards: t("decks.common.cardsCount", { count: cards, n: fn(cards) }),
          })}
          onChanged={reload}
        />
      )}
      <CoursesSection courses={courses} phone onChanged={reload} />
      {decks && (decks.length > 0 || courses.length > 0) && (
        <div className="mx-5 mt-auto pt-8"><ArchiveLink count={archivedCount} /></div>
      )}

      <ActionSheet
        open={adding}
        onClose={() => setAdding(false)}
        title={t("decks.phone.addSheetTitle")}
        groups={[[
          { label: t("decks.common.newDeck"), icon: FolderPlus, onClick: () => setCreating(true) },
          { label: t("decks.common.importFile"), icon: Upload, hint: ".json · .html · .apkg", onClick: pickFile },
        ]]}
      />
      <NewDeckDialog open={creating} onOpenChange={setCreating} onDone={reload} />
      {milestone.show && stats && <StreakCelebration stats={stats} onClose={milestone.close} />}
    </div>
  );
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
  const [drag, setDrag] = useState<{ name: string; dy: number; to: number } | null>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const dragCleanup = useRef<(() => void) | null>(null);
  const deckActions = useDeckActions(onChanged);
  const names = new Set(decks.map((d) => d.name));
  const kids = parent ? decks.filter((d) => parentOf(d.name) === parent) : decks.filter((d) => !names.has(parentOf(d.name)));
  useEffect(() => { if (!kids.length) setEditing(false); }, [kids.length]);
  useEffect(() => () => dragCleanup.current?.(), []);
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
    const first: SheetAction[] = watch
      ? [{ label: t("decks.phone.watchTour"), icon: Eye, onClick: () => navigate(practiceUrl(d)), disabled: !d.cards }]
      : [
          w ? { label: t("decks.common.practice"), icon: Play, hint: fn(w), onClick: () => navigate(practiceUrl(d)) } : null,
          { label: t("decks.common.practiceAhead"), icon: FastForward, onClick: () => navigate(`/study?deck=${enc(d.name)}&ahead=1`), disabled: !d.cards },
        ].filter(Boolean) as SheetAction[];
    const gp = parentOf(parentOf(d.name));
    return [
      first,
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
  const startDrag = (name: string, e: React.PointerEvent) => {
    e.preventDefault();
    dragCleanup.current?.();
    const grip = e.currentTarget as HTMLElement;
    grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY;
    const from = kids.findIndex((d) => d.name === name);
    const mids = kids.map((d) => { const r = rows.current.get(d.name)!.getBoundingClientRect(); return r.top + r.height / 2; });
    const h = rows.current.get(name)!.getBoundingClientRect().height;
    let to = from;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - y0;
      const y = mids[from] + dy;
      to = mids.filter((m, i) => i !== from && m < y).length;
      setDrag({ name, dy, to });
    };
    const cleanup = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", cancel);
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    const end = () => {
      cleanup();
      setDrag(null);
      if (to !== from) place(name, parent, to);
    };
    const cancel = () => {
      cleanup();
      setDrag(null);
    };
    dragCleanup.current = cleanup;
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", cancel);
    setDrag({ name, dy: 0, to: from });
    void h;
  };
  const shift = (i: number) => {
    if (!drag) return 0;
    const from = kids.findIndex((d) => d.name === drag.name);
    const h = rows.current.get(drag.name)?.getBoundingClientRect().height ?? 64;
    if (i === from) return drag.dy;
    if (from < drag.to && i > from && i <= drag.to) return -h;
    if (from > drag.to && i < from && i >= drag.to) return h;
    return 0;
  };
  const anyIcon = kids.some((d) => d.icon && d.icon !== "none");

  return (
    <section className="mt-8">
      {label && (
        <div className="flex items-baseline justify-between gap-3 px-5 pb-1">
          <span className="score-kicker font-semibold">{label}</span>
          <span className="flex items-baseline gap-3">
            {aside && <span className="text-[13px] text-muted-foreground tabular">{aside}</span>}
            <button onClick={() => setEditing(!editing)} className="-my-2 h-9 px-1 text-[15px] font-semibold text-primary" aria-pressed={editing}>{editing ? t("decks.common.done") : t("decks.common.edit")}</button>
          </span>
        </div>
      )}
      <div className={cn("px-3", editing && "lib-coarse")}>
        {kids.map((d, i) => (
          <div
            key={d.id}
            ref={(el) => { if (el) rows.current.set(d.name, el); else rows.current.delete(d.name); }}
            className={cn("relative", drag && drag.name === d.name ? "z-10" : drag && "transition-transform duration-150")}
            style={drag ? { transform: `translateY(${shift(i)}px)` } : undefined}
          >
            <DeckRow
              d={d}
              decks={decks}
              first={i === 0}
              iconGap={anyIcon}
              lifted={drag?.name === d.name}
              editing={editing}
              onHold={() => { swallowNextClick(); setSheet(d); }}
              grip={editing && kids.length > 1 ? (
                <button
                  className="flex h-12 w-9 shrink-0 touch-none items-center justify-center text-muted-foreground"
                  onPointerDown={(e) => startDrag(d.name, e)}
                  aria-label={t("decks.phone.gripAria", { name: leafOf(d.name) })}
                >
                  <GripVertical className="size-5" />
                </button>
              ) : null}
              menu={editing ? <DeckMenu name={d.name} archived={d.archived} disabled={deckActions.busy} onArchive={() => deckActions.archive(d.name, !d.archived)} onDelete={() => deckActions.requestDelete(d.name)} extra={extra(d)} /> : null}
            />
          </div>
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

function DeckRow({ d, decks, onHold, menu, grip, first, iconGap, lifted, editing, crumb }: {
  d: DeckNode;
  decks: DeckNode[];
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
  const subs = childrenOf(decks, d.name).length;
  const w = work(d);
  const watch = d.mode === "watch";
  const soon = d.deadline && new Date(d.deadline) > new Date();
  const icon = (d.depth === 0 || crumb) && d.icon !== "none";
  return (
    <div
      className={cn("relative flex min-h-[4.5rem] items-center gap-3.5 rounded-xl px-2 select-none [-webkit-touch-callout:none] active:bg-accent/60", lifted && "bg-card shadow-lg ring-1 ring-border", crumb && "mx-3")}
      {...(editing ? {} : handlers)}
    >
      {!first && !lifted && <span aria-hidden className="absolute top-0 right-2 h-px bg-border" style={{ left: icon || iconGap ? (grip ? 104 : 66) : grip ? 48 : 10 }} />}
      {grip}
      <button
        className="flex min-w-0 flex-1 items-center gap-3.5 self-stretch py-3 text-left"
        onClick={() => { if (!held() && !editing) navigate(`/deck?name=${enc(d.name)}`); }}
        aria-label={t("decks.phone.rowAria", { name: leafOf(d.name), summary: summary(d) })}
      >
        {icon ? <DeckBadge icon={d.icon} d={d} size={44} /> : null}
        <span className="min-w-0 flex-1">
          {crumb && parentOf(d.name) && <span className="block truncate text-[12.5px] text-muted-foreground">{parentOf(d.name).split("::").join(" › ")}</span>}
          <span className={cn("block truncate text-[16px] leading-snug", d.depth === 0 ? "font-semibold" : "font-medium")}>{leafOf(d.name)}</span>
          <span className="mt-1 flex items-center gap-3">
            <DeckCounts d={d} note={subs ? t("decks.common.subdecksCount", { count: subs, n: fn(subs) }) : undefined} className="text-[13px]" />
            {soon && <span className="shrink-0 text-[12.5px] text-highlight">{relative(d.deadline!)}</span>}
          </span>
        </span>
      </button>
      {menu ? (
        <div className="shrink-0" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>{menu}</div>
      ) : d.cards > 0 && !d.archived ? (
        <button
          onClick={() => { if (!held()) navigate(practiceUrl(d)); }}
          aria-label={watch ? t("decks.list.watchDeckAria", { name: leafOf(d.name) }) : w ? t("decks.list.practiceDeckAria", { name: leafOf(d.name) }) : t("decks.list.practiceAheadDeckAria", { name: leafOf(d.name) })}
          className={cn("lib-play flex size-[42px] shrink-0 items-center justify-center rounded-full transition-transform active:scale-90", !w && !watch && "dim")}
        >
          {watch ? <Eye className="size-[18px]" /> : w ? <Play className="size-4 translate-x-px fill-current" /> : <FastForward className="size-4" />}
        </button>
      ) : (
        <span className="flex size-[42px] shrink-0 items-center justify-center"><ChevronRight className="size-4 text-muted-foreground" /></span>
      )}
    </div>
  );
}
